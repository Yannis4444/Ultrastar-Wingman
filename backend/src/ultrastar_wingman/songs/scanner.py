"""Library scan: configured directories in, `songs` rows out.

One scan at a time (a second request gets a 409). All file system work happens in
a worker thread; nothing is ever written into a song directory — the old app
dropped a `wingman.json` cache into every folder, which is exactly the kind of
side effect that makes a library un-reproducible.

The directories are walked at every depth (`folders.walk`): any folder holding a
song txt is one song, wherever it lies below a root — the root itself included, as
Ultrastar Deluxe reads it.

A scan runs at startup, when somebody presses rescan, and by itself after one of the two
folder settings changed (`scan_changed_folders`). Only the first two take songs that are no
longer found out of the library; the last one adds, updates and follows moves.

A song taken out is remembered (`RemovedSong`, `remember`), and every scan gives it its old id
back when it finds it again (`_returns`): an unplugged drive, or a folder taken out of the
settings and put back, costs a song none of its history (the owner's decision of 2026-12-24).
"""

import asyncio
import contextlib
import logging
import re
from collections import Counter
from collections.abc import Coroutine
from dataclasses import dataclass
from functools import partial
from pathlib import Path
from typing import Any

import mutagen
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from ..events import SongsScanFinished, SongsScanStarted, event_bus
from ..settings import SettingsService
from . import folders
from .fingerprint import fingerprint
from .model import LOCAL_SOURCE, RemovedSong, Song, song_id
from .txt import SongTxt

logger = logging.getLogger(__name__)

SONGS_DIRECTORY = "songs.directory"
ADDITIONAL_DIRECTORIES = "songs.additional_directories"
# A changed value of either is followed by a scan (`api.update_setting`).
DIRECTORY_KEYS = frozenset({SONGS_DIRECTORY, ADDITIONAL_DIRECTORIES})

# Old wingman.json ids: "USDB-1234" is usable, "USDB-None" and raw numbers are not.
_LEGACY_USDB_ID = re.compile(r"USDB-(\d+)")

_scan_lock = asyncio.Lock()


class ScanBusyError(RuntimeError):
    def __init__(self) -> None:
        super().__init__("a library scan is already running")


class NotASongDirectoryError(ValueError):
    def __init__(self, directory: Path) -> None:
        super().__init__(f"'{directory}' does not contain a readable song txt")
        self.directory = directory


@dataclass(frozen=True)
class ScanResult:
    added: int
    removed: int
    updated: int
    total: int


_scan_task: asyncio.Task[ScanResult] | None = None
# The folders changed while a scan ran, which may have read them before: once more after it.
_scan_again = False


@dataclass(frozen=True)
class ScannedSong:
    """One song directory as found on disk. Paths are absolute."""

    directory: Path
    txt_file: Path
    txt: SongTxt
    cover_file: Path | None
    audio_file: Path | None
    video_file: Path | None
    duration_seconds: int | None
    usdb_id: int | None


class WingmanMetadata(BaseModel):
    """The old app's `wingman.json`, read for its USDB id only."""

    model_config = ConfigDict(extra="ignore")

    usdb_id: int | str | None = None
    id: str | None = None


async def scan_library(session_factory: async_sessionmaker[AsyncSession]) -> ScanResult:
    """Reconcile the DB with the configured song directories, taking the songs that are no
    longer found out of the library. Raises `ScanBusyError` while another scan is running."""
    if _scan_lock.locked():
        raise ScanBusyError
    # No await between the check and the acquire, so this cannot race on one event loop.
    return await _scan(session_factory, remove=True)


async def _scan(session_factory: async_sessionmaker[AsyncSession], *, remove: bool) -> ScanResult:
    async with _scan_lock:
        result = ScanResult(added=0, removed=0, updated=0, total=0)
        await event_bus.broadcast(SongsScanStarted())
        try:
            async with session_factory() as session:
                roots = await configured_roots(session)
                scanned, unreadable = await asyncio.to_thread(_scan_roots, roots)
                result = await _reconcile(session, scanned, unreadable, remove=remove)
            logger.info(
                "Song library scanned: %d added, %d removed, %d updated, %d songs in all",
                result.added,
                result.removed,
                result.updated,
                result.total,
            )
            return result
        finally:
            # Always announce the end, even on failure — the UI must not spin forever.
            await event_bus.broadcast(
                SongsScanFinished(
                    added=result.added,
                    removed=result.removed,
                    updated=result.updated,
                    total=result.total,
                )
            )


async def scan_song_directory(
    session: AsyncSession,
    directory: Path,
    source: str | None = None,
    source_song_id: str | None = None,
) -> str:
    """Scan one song directory into the DB (added if new, refreshed if known) and return
    its song id. Used after a download, so the new song shows up without a full rescan.

    `source` and `source_song_id` are the provenance the *source* knows — a fresh
    download has no `wingman.json` to read a USDB id from, so without them the song
    would get a `local:` id and no longer match its source song. Raises
    `NotASongDirectoryError` when the directory holds no readable song txt.
    """
    # The same lock a full scan takes: a scan reconciles against the directories it saw
    # before this song existed, so running in between would delete the row again.
    async with _scan_lock:
        scanned = await asyncio.to_thread(_scan_resolved_directory, directory)
        if scanned is None:
            raise NotASongDirectoryError(directory)

        row: Song | None = None
        if source is not None and source_song_id is not None:
            row = await session.get(Song, f"{source}:{source_song_id}")
        if row is None:
            row = (
                await session.scalars(select(Song).where(Song.directory == str(scanned.directory)))
            ).first()
        if row is None:
            taken = set(await session.scalars(select(Song.id)))
            identifier = (
                _unique_id(scanned.usdb_id, taken)
                if source is None or source_song_id is None
                else f"{source}:{source_song_id}"
            )
            row = _new_row(identifier, scanned)
            session.add(row)
            # The id is in use again, so nothing else may come back under it.
            remembered = await session.get(RemovedSong, identifier)
            if remembered is not None:
                await session.delete(remembered)
        else:
            # A re-download may land in a differently named directory than the previous one.
            row.directory = str(scanned.directory)
            _apply_values(row, scanned)
        await session.commit()
        logger.debug("registered song '%s' from %s", row.id, scanned.directory)
        return row.id


def library_lock() -> asyncio.Lock:
    """The lock that says "the library is being reconciled right now".

    Held by both scan entry points, and by anything else that adds or removes a song
    directory behind the scanner's back (`songs.service.delete_song`): a scan that walked
    the directories before such a change would otherwise put the row back afterwards.
    Read through the module global on every call, because the tests swap it per event loop.
    """
    return _scan_lock


def start_scan(session_factory: async_sessionmaker[AsyncSession]) -> bool:
    """Kick off a scan in the background. False when one is already running."""
    if _scan_task is not None and not _scan_task.done():
        return False
    _run(scan_library(session_factory), session_factory)
    return True


def scan_changed_folders(session_factory: async_sessionmaker[AsyncSession]) -> None:
    """A folder setting was written with another value: scan in the background (the owner's
    decision of 2026-12-24). While a scan is running nothing is started beside it; one more
    follows when it ends, however many changes came in meanwhile.

    Nobody pressed this scan, so it never takes a song out of the library. The page saves each
    field by itself and a path as it is typed: between two edits, or after a typing mistake, a
    whole library can be out of sight for a moment, and the song list must not empty itself in
    the middle of a party. Rescan on the Songs tab and the next start remove what is no longer
    found.
    """
    global _scan_again
    if _scan_task is not None and not _scan_task.done():
        _scan_again = True
        return
    _run_changed_folders(session_factory)


def _run_changed_folders(session_factory: async_sessionmaker[AsyncSession]) -> None:
    # Waits for the lock instead of refusing: a download registering its song holds it for a
    # moment, and there is nobody to press again.
    _run(_scan(session_factory, remove=False), session_factory)


def _run(
    scan: Coroutine[Any, Any, ScanResult],
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    global _scan_task, _scan_again
    _scan_again = False
    _scan_task = asyncio.create_task(scan)
    _scan_task.add_done_callback(partial(_ended, session_factory))


def _ended(
    session_factory: async_sessionmaker[AsyncSession], task: asyncio.Task[ScanResult]
) -> None:
    _log_failure(task)
    # `stop_scan` lets go of the task first: nothing follows a shutdown.
    if _scan_again and task is _scan_task:
        _run_changed_folders(session_factory)


async def stop_scan() -> None:
    """Cancel a running scan (shutdown), so it cannot outlive the database engine."""
    global _scan_task, _scan_again
    task, _scan_task = _scan_task, None
    _scan_again = False
    if task is None or task.done():
        return
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task


def _log_failure(task: asyncio.Task[ScanResult]) -> None:
    if task.cancelled():
        return
    error = task.exception()
    if error is not None:
        logger.error("library scan failed", exc_info=error)


async def configured_roots(session: AsyncSession) -> list[Path]:
    settings = SettingsService(session)
    values = [str(await settings.get(SONGS_DIRECTORY))]
    values += str(await settings.get(ADDITIONAL_DIRECTORIES)).splitlines()
    return [Path(value.strip()) for value in values if value.strip()]


async def _reconcile(
    session: AsyncSession, scanned: list[ScannedSong], unreadable: list[Path], *, remove: bool
) -> ScanResult:
    """`remove` is whether a row whose folder was not found goes; without it only one whose
    song moved is touched, and the others stay as they are. `unreadable` are the folders the
    walk could not list: the rows below them are left exactly as they are, because "could not
    look" is not "gone" — a folder that is locked for one scan must not cost the list its songs.

    A new folder is, in this order, a listed song that moved (`_moves`), a removed song that
    came back (`_returns`), or a new song. A remembered song whose id a row holds by the end is
    forgotten: it is back, or somebody else has its id."""
    existing = {row.directory: row for row in await session.scalars(select(Song))}
    taken_ids = {row.id for row in existing.values()}
    added = updated = removed = 0
    found_directories = {str(song.directory) for song in scanned}
    vanished = [
        row
        for directory, row in existing.items()
        if directory not in found_directories and not _below_any(directory, unreadable)
    ]
    new = [song for song in scanned if str(song.directory) not in existing]
    # Only a song with several vanished rows needs the disk asked, which is next to none.
    keys = Counter(_row_key(row) for row in vanished)
    wanted = {_song_key(song) for song in new}
    unclear = [
        row.txt_file for row in vanished if keys[(key := _row_key(row))] > 1 and key in wanted
    ]
    still_there = await asyncio.to_thread(_files_on_disk, unclear) if unclear else frozenset()
    moved = _moves(vanished, new, still_there)
    remembered = list(await session.scalars(select(RemovedSong).order_by(RemovedSong.removed_at)))
    returned = _returns(
        [song for song in remembered if song.id not in taken_ids],
        [song for song in new if str(song.directory) not in moved],
    )
    # Before any new id is handed out: a `wingman.json` elsewhere may name one of these.
    taken_ids |= {song.id for song in returned.values()}

    for song in scanned:
        directory = str(song.directory)
        row = existing.get(directory)
        if row is None and directory in moved:
            row = moved[directory]
            logger.debug("song '%s' moved from %s to %s", row.id, row.directory, directory)
            row.directory = directory
            _apply_values(row, song)
            updated += 1
        elif directory in returned:
            session.add(_returned_row(returned[directory], song))
            added += 1
        elif row is None:
            identifier = _unique_id(song.usdb_id, taken_ids)
            taken_ids.add(identifier)
            session.add(_new_row(identifier, song))
            added += 1
        elif _apply_values(row, song):
            updated += 1

    for remembered_song in remembered:
        if remembered_song.id in taken_ids:
            await session.delete(remembered_song)

    if remove:
        moved_ids = {row.id for row in moved.values()}
        gone = [row for row in vanished if row.id not in moved_ids]
        await remember(session, gone)
        for row in gone:
            await session.delete(row)
        removed = len(gone)

    await session.commit()
    if returned:
        logger.info("Songs back in the library with their history: %d", len(returned))
    # The library's size and not the walk's: a row that was kept is still a song in it.
    total = len(existing) + added - removed
    return ScanResult(added=added, removed=removed, updated=updated, total=total)


def _moves(
    vanished: list[Song], new: list[ScannedSong], still_there: frozenset[str]
) -> dict[str, Song]:
    """The new folders that are a vanished row's song moved elsewhere, by new directory.

    A song moved into a subfolder (or the whole library onto another drive) keeps its folder
    name, its txt name and what the txt says, and nothing else about it is the same — the
    row is matched by its directory, which is exactly what moved. Those three together are
    the key, and only a key that names exactly one vanished row and exactly one new folder
    is a move: two copies of one song, or two rows that could be either, stay what they
    would have been without this, an addition and a removal — the latter only in a scan that
    removes; after a changed folder the old row stays listed beside the new one until then.

    Of several vanished rows, those whose txt is `still_there` (a second copy in a folder that
    is no longer configured) did not move, so the one left over is the song that did. A single
    row is not asked, so a library that was *copied* to another drive keeps its history too —
    but only while no second row of the song is left over. Beside one, the original counts as
    still there like any copy: the new folder is a new song, or goes to the second row when that
    one's files are gone, and the original leaves the list with the next scan that removes.

    Without all this a moved song came back under a fresh id — a `usdb:` one included, its old
    id still being taken while the new row was added — without any score, wish and favorite
    hanging off the old one.
    """
    songs = Counter(_song_key(song) for song in new)
    rows: dict[tuple[str, str, str], list[Song]] = {}
    for row in vanished:
        rows.setdefault(_row_key(row), []).append(row)
    by_key: dict[tuple[str, str, str], Song] = {}
    for key, candidates in rows.items():
        if len(candidates) > 1:
            candidates = [row for row in candidates if row.txt_file not in still_there]
        if len(candidates) == 1:
            by_key[key] = candidates[0]
    return {
        str(song.directory): by_key[key]
        for song in new
        if (key := _song_key(song)) in by_key and songs[key] == 1
    }


def _returns(remembered: list[RemovedSong], new: list[ScannedSong]) -> dict[str, RemovedSong]:
    """The new folders that are a removed song found again, by new directory.

    First by place: the same folder and the same txt name is that song, whatever the txt says
    by now, as it is for a listed one. Then, among what is left, by what tells a move
    (`_moves`): the same folder name, txt name, artist and title, and only one to one — a
    drive that came back under another letter, or a library moved while it was not listed.

    What this deliberately does not solve, and a new song each time: two copies of one song
    listed together (an id is one song's, so one of them has it; of two removed copies found in
    new places neither can be told), and a song whose place changed together with its folder
    name, its txt name, its artist or its title while it was away.
    """
    places = {_place(song): song for song in remembered}
    found = {
        str(song.directory): places[place]
        for song in new
        if (place := (str(song.directory), song.txt_file.name.casefold())) in places
    }
    used = {song.id for song in found.values()}
    left = [song for song in remembered if song.id not in used]
    unplaced = [song for song in new if str(song.directory) not in found]
    candidates = Counter(_row_key(song) for song in left)
    songs = Counter(_song_key(song) for song in unplaced)
    by_key = {key: song for song in left if candidates[key := _row_key(song)] == 1}
    return found | {
        str(song.directory): by_key[key]
        for song in unplaced
        if (key := _song_key(song)) in by_key and songs[key] == 1
    }


async def remember(session: AsyncSession, rows: list[Song]) -> None:
    """Keep the ids of songs whose rows are about to go while their files were not removed, for
    `_returns`. The caller holds `library_lock`, deletes the rows and commits."""
    if not rows:
        return
    await forget(session, rows)
    session.add_all(
        RemovedSong(
            id=row.id,
            directory=row.directory,
            txt_file=row.txt_file,
            fingerprint=row.fingerprint,
            audio_file=row.audio_file,
            replay_gain_db=row.replay_gain_db,
            replay_gain_peak=row.replay_gain_peak,
            created_at=row.created_at,
        )
        for row in rows
    )


async def forget(session: AsyncSession, rows: list[Song]) -> None:
    """Drop what is remembered under these songs' ids or for the places they are at: the song
    that was there last is the one that is there again, or, once Wingman deleted its folder,
    none is."""
    ids = {row.id for row in rows}
    places = {_place(row) for row in rows}
    for song in await session.scalars(select(RemovedSong)):
        if song.id in ids or _place(song) in places:
            await session.delete(song)
    # Now and not with the caller's commit, which would insert before it deletes.
    await session.flush()


def _place(row: Song | RemovedSong) -> tuple[str, str]:
    return row.directory, Path(row.txt_file).name.casefold()


def _files_on_disk(paths: list[str]) -> frozenset[str]:
    """Blocking. Which of the files are where they were recorded; one that cannot be asked
    about is not. A path that leads elsewhere by now, through a junction left at the old place
    or because only the case of a folder changed, is the moved file and not one that stayed."""
    found = set()
    for path in paths:
        with contextlib.suppress(OSError):
            if Path(path).is_file() and str(Path(path).resolve()) == path:
                found.add(path)
    return frozenset(found)


def _row_key(row: Song | RemovedSong) -> tuple[str, str, str]:
    return (
        Path(row.directory).name.casefold(),
        Path(row.txt_file).name.casefold(),
        row.fingerprint,
    )


def _song_key(song: ScannedSong) -> tuple[str, str, str]:
    return (
        song.directory.name.casefold(),
        song.txt_file.name.casefold(),
        fingerprint(song.txt.artist, song.txt.title),
    )


def _below_any(directory: str, parents: list[Path]) -> bool:
    path = Path(directory)
    return any(path.is_relative_to(parent) for parent in parents)


def _unique_id(usdb_id: int | None, taken: set[str]) -> str:
    identifier = song_id(usdb_id)
    if identifier not in taken:
        return identifier
    # Two directories claiming the same USDB id (a duplicated download) must not collide.
    logger.warning("song id '%s' is already taken, falling back to a local id", identifier)
    return song_id(None)


def _new_row(identifier: str, scanned: ScannedSong) -> Song:
    source, _, source_id = identifier.partition(":")
    row = Song(
        id=identifier,
        source=source,
        # A local song has no source id; the uuid in its song id is not one.
        source_id=None if source == LOCAL_SOURCE else source_id,
        directory=str(scanned.directory),
    )
    _apply_values(row, scanned)
    return row


def _returned_row(remembered: RemovedSong, scanned: ScannedSong) -> Song:
    """The row of a removed song found again: the files as they are now, under the id and the
    first-found time it had. The ReplayGain only while it is the same audio file's, by name as
    in `_apply_values`."""
    row = _new_row(remembered.id, scanned)
    row.created_at = remembered.created_at
    if _file_name(remembered.audio_file) == _file_name(scanned.audio_file):
        row.replay_gain_db = remembered.replay_gain_db
        row.replay_gain_peak = remembered.replay_gain_peak
    return row


def _apply_values(row: Song, scanned: ScannedSong) -> bool:
    """Set the columns a rescan may change. True when something actually changed."""
    values = _mutable_values(scanned)
    if _file_name(row.audio_file) != _file_name(scanned.audio_file):
        # The ReplayGain columns are not the scan's to fill (reading a tag is an ffmpeg run
        # per song), so they stay as they were — unless the txt now names another audio
        # file, whose loudness is not the one they say. By name and not by path: a library
        # moved to another drive is still the same files.
        values |= {"replay_gain_db": None, "replay_gain_peak": None}
    if all(getattr(row, name) == value for name, value in values.items()):
        return False
    for name, value in values.items():
        setattr(row, name, value)
    return True


def _mutable_values(scanned: ScannedSong) -> dict[str, object]:
    # `created_at` is deliberately not here: it is when the library first found the song
    # (the song list's *Recently added*), and a rescan must never move it.
    txt = scanned.txt
    return {
        "title": txt.title,
        "artist": txt.artist,
        "fingerprint": fingerprint(txt.artist, txt.title),
        "txt_file": str(scanned.txt_file),
        "cover_file": _as_str(scanned.cover_file),
        "audio_file": _as_str(scanned.audio_file),
        "video_file": _as_str(scanned.video_file),
        "duration_seconds": scanned.duration_seconds,
        "preview_start_seconds": txt.preview_start,
        "language": txt.language,
        "genre": txt.genre,
        "year": txt.year,
        "edition": txt.edition,
        "creator": txt.creator,
        "is_duet": txt.is_duet,
    }


def _as_str(path: Path | None) -> str | None:
    return None if path is None else str(path)


def _file_name(path: str | Path | None) -> str | None:
    return None if path is None else Path(path).name


def _scan_roots(roots: list[Path]) -> tuple[list[ScannedSong], list[Path]]:
    """Blocking: every folder at any depth below every root — the root itself included — is
    one candidate song (`folders.walk`). Answers the songs and the folders that could not be
    read."""
    walked = folders.walk(roots)
    songs = [
        song
        for folder in walked.folders
        if (song := _scan_directory(folder.path, folder.txt_files)) is not None
    ]
    return songs, walked.unreadable


def _scan_resolved_directory(directory: Path) -> ScannedSong | None:
    """Blocking. `resolve()` touches the file system, so it belongs in the worker thread."""
    resolved = directory.resolve()
    try:
        folder = folders.folder(resolved)
    except OSError as error:
        logger.warning("Could not read the folder %s: %s", resolved, error)
        return None
    return _scan_directory(resolved, folder.txt_files)


def _scan_directory(directory: Path, txt_files: tuple[Path, ...]) -> ScannedSong | None:
    found = folders.first_song(txt_files)
    if found is None:
        return None
    txt_file, txt = found
    audio_file = _song_file(directory, txt.audio)
    return ScannedSong(
        directory=directory,
        txt_file=txt_file,
        txt=txt,
        cover_file=_song_file(directory, txt.cover),
        audio_file=audio_file,
        video_file=_song_file(directory, txt.video),
        duration_seconds=played_seconds(
            None if audio_file is None else audio_duration_seconds(audio_file), txt
        ),
        usdb_id=_usdb_id(directory),
    )


def _song_file(directory: Path, name: str | None) -> Path | None:
    """Resolve a file tag against the song directory. Tags come from an external file, so a
    name that escapes the directory (`../../secrets`) is refused, not resolved."""
    if not name:
        return None
    candidate = (directory / name.strip()).resolve()
    if not candidate.is_relative_to(directory):
        logger.warning("song file '%s' points outside of %s", name, directory)
        return None
    if candidate.is_file():
        return candidate
    # Libraries copied from Windows to Linux keep tags like "Song.MP3" for "song.mp3".
    wanted = candidate.name.casefold()
    for entry in directory.iterdir():
        if entry.name.casefold() == wanted and entry.is_file():
            return entry
    logger.debug("song file '%s' is missing in %s", name, directory)
    return None


def audio_duration_seconds(path: Path) -> float | None:
    """Best effort: an unreadable or exotic audio file simply has no known duration."""
    try:
        audio = mutagen.File(path)
        return None if audio is None else float(audio.info.length)
    except Exception:
        logger.debug("could not read the duration of %s", path, exc_info=True)
        return None


def played_seconds(audio_seconds: float | None, txt: SongTxt) -> int | None:
    """How long USDX plays this song — *not* how long the audio file is.

    USDX starts at `#START` and stops at `#END` instead of playing the file end to end,
    and USDB files use both liberally (a sixth of a real 525-song library). Reporting the
    raw file length overstated the total by 12 s on a typical song and by more than four
    minutes on the worst one, so the progress bar and the "x / y" on Home were wrong.
    """
    end = audio_seconds
    if txt.end is not None:
        # `#END` past the end of the file is a no-op — the audio runs out first. Without a
        # readable audio file it is the only length there is, and still a real one.
        end = txt.end if end is None else min(end, txt.end)
    if end is None:
        return None
    played = round(end - (txt.start or 0.0))
    # A window that ends before it starts is a broken header, not a zero-second song.
    return played if played > 0 else None


def _usdb_id(directory: Path) -> int | None:
    """USDB id from the old app's `wingman.json`, if it has a usable one."""
    path = directory / "wingman.json"
    if not path.is_file():
        return None
    try:
        metadata = WingmanMetadata.model_validate_json(path.read_bytes())
    except (ValidationError, OSError) as error:
        logger.warning("ignoring %s: %s", path, error)
        return None
    if isinstance(metadata.usdb_id, int):
        return metadata.usdb_id
    if isinstance(metadata.usdb_id, str) and metadata.usdb_id.isdigit():
        return int(metadata.usdb_id)
    legacy = _LEGACY_USDB_ID.fullmatch(metadata.id or "")
    return None if legacy is None else int(legacy.group(1))
