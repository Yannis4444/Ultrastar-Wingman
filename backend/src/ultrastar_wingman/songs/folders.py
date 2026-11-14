"""What a song folder is on disk: the one rule the library scan, deleting a song and the
USDX launcher's copy share.

The rule follows Ultrastar Deluxe, which reads its song folders recursively and takes every
`.txt` at every depth as a song — the folder it was pointed at included (`USongs.pas`,
`CollectDirectories` and `CollectSongFiles`; read, not run). Wingman keeps one song per
folder, so where USDX shows several `.txt` of one folder as several songs, Wingman lists the
first one in alphabetical order that parses as a song — and a folder that is a song may still
hold further song folders below it.

Two things are left out. One is what Windows itself calls a protected operating system folder —
hidden *and* system, `$RECYCLE.BIN` and `System Volume Information` on a drive root. A dot
name is deliberately not hidden: a USDB download is named after its artist, and
`.38 Special - Hold On Loosely (123)` is a song folder like any other. The other is
`COPY_DIR_NAME`, at any depth (`is_copy_dir`): the copy of a song the USDX launcher makes for
as long as it plays is a song only while a sing runs, and a scan in that time would list it
and the next one take it away again.

A `.txt` is read whole only up to `WHOLE_READ_BYTES`, which no song file comes near; past
that, only its first `HEAD_BYTES` are read unless they name a song (`_read_candidate`).

Every function here blocks: callers in async paths go through `asyncio.to_thread`.
"""

import logging
import os
import stat
import sys
from collections.abc import Iterable
from dataclasses import dataclass
from pathlib import Path

from .txt import SongTxt, SongTxtError, decode_quietly, names_a_song, parse_song_txt

logger = logging.getLogger(__name__)

TXT_SUFFIX = ".txt"

# Where the USDX launcher (`karaoke.usdx`) copies a song while it plays, inside USDX's songs
# directory — which is a scanned root more often than not. Declared here rather than there
# because this module is the leaf the launcher imports.
COPY_DIR_NAME = "ULTRASTAR_WINGMAN_SONG_COPY"

# A song file is a few kilobytes, a long duet saved as UTF-16 a few hundred: one above a
# mebibyte is a log or an export somebody left in the library. Of such a file only the head
# is read, and the rest only when the head names a title or an artist — the headers stand
# at the top of a song file, before the first note, so a real song still is one.
WHOLE_READ_BYTES = 1024 * 1024
HEAD_BYTES = 64 * 1024


@dataclass(frozen=True)
class Folder:
    """One folder as the walk found it: its resolved path and its visible `.txt` files,
    sorted."""

    path: Path
    txt_files: tuple[Path, ...]


@dataclass(frozen=True)
class Walk:
    """Every folder below the roots (the roots themselves included), and the folders that
    could not be read — whose songs are therefore unknown rather than gone."""

    folders: list[Folder]
    unreadable: list[Path]


def walk(roots: Iterable[Path]) -> Walk:
    """Every folder at any depth below the roots, each one once.

    The guard is the set of *resolved* paths, checked before a folder is listed: a junction
    or a symbolic link back up the tree, a root that lies inside another root and a folder
    two links lead to are all walked exactly once. Links are followed — a library spread over
    two drives by a junction is still one library — and a folder reached through one is
    reported under its real path. A folder that cannot be listed is one warning and the walk
    goes on. Only the entries that are links are resolved; every other folder's path is its
    resolved parent plus the name the listing gave, which is already what `resolve()` would
    answer and costs no system call.
    """
    folders: list[Folder] = []
    unreadable: list[Path] = []
    seen: set[Path] = set()
    for root in roots:
        try:
            resolved = root.resolve()
            is_directory = resolved.is_dir()
        except (OSError, RuntimeError) as error:
            logger.warning("Could not read the song folder %s: %s", root, error)
            continue
        if not is_directory:
            logger.warning("configured song directory does not exist: %s", root)
            continue
        stack = [resolved]
        while stack:
            directory = stack.pop()
            if directory in seen:
                continue
            seen.add(directory)
            try:
                entries = _entries(directory)
            except OSError as error:
                logger.warning("Could not read the folder %s: %s", directory, error)
                unreadable.append(directory)
                continue
            folders.append(Folder(path=directory, txt_files=_txt_files(entries)))
            # Reversed onto the stack, so the folders come off it in alphabetical order.
            for entry in sorted(_subdirectories(entries), key=_name, reverse=True):
                child = _resolved_child(directory, entry)
                if child is not None and child not in seen:
                    stack.append(child)
    return Walk(folders=folders, unreadable=unreadable)


def folder(directory: Path) -> Folder:
    """One folder, not walked: what `scanner.scan_song_directory` reads after a download.
    `directory` must already be resolved. Raises `OSError` when it cannot be listed."""
    return Folder(path=directory, txt_files=_txt_files(_entries(directory)))


def first_song(txt_files: Iterable[Path]) -> tuple[Path, SongTxt] | None:
    """The first file that parses as a song, and what it says.

    A file that does not parse is passed over, so a `license.txt` sorting before the song
    neither hides it nor costs a warning: only a file that names a title or an artist
    (`txt.names_a_song`) and still fails is worth one. The same goes for an encoding that had
    to be assumed: said for a song, never for a binary blob somebody named `.txt`.
    """
    for txt_file in txt_files:
        try:
            raw = _read_candidate(txt_file)
        except OSError as error:
            logger.warning("Skipped the song %s: %s", txt_file, error)
            continue
        if raw is None:
            logger.debug("%s is too large for a song txt and names no song at its top", txt_file)
            continue
        text, assumption = decode_quietly(raw)
        try:
            song = parse_song_txt(text)
        except (SongTxtError, ValueError) as error:
            if names_a_song(text):
                _say_assumption(txt_file, assumption)
                logger.warning("Skipped the song %s: %s", txt_file, error)
            else:
                logger.debug("%s is not a song txt: %s", txt_file, error)
            continue
        _say_assumption(txt_file, assumption)
        return txt_file, song
    return None


def find_other_song(directory: Path, besides: Path | None = None) -> Path | None:
    """A song file in `directory` or anywhere below it other than `besides`, or `None`.

    What a delete and the launcher's copy ask before they take a whole folder: a second song
    file beside the song's own (which Ultrastar Deluxe shows as a song of its own) or a song
    folder nested below it would go along. The same system-folder rule as the walk; links inside
    `directory` are not followed, because `shutil.rmtree` does not follow them either, so
    whatever they point at is never at risk. A folder below that cannot be listed is passed
    over — the removal fails on it all the same.
    """
    own = None if besides is None else os.path.normcase(besides)
    stack = [directory]
    while stack:
        current = stack.pop()
        try:
            entries = _entries(current)
        except OSError as error:
            logger.debug("could not read %s: %s", current, error)
            continue
        candidates = [path for path in _txt_files(entries) if os.path.normcase(path) != own]
        found = first_song(candidates)
        if found is not None:
            return found[0]
        stack.extend(Path(entry.path) for entry in _subdirectories(entries) if not _is_link(entry))
    return None


def is_copy_dir(name: str) -> bool:
    """Whether a folder of this name is the USDX launcher's copy. Compared as the file system
    compares names — in any case on Windows, where the launcher's path names a folder spelled
    `ultrastar_wingman_song_copy` just as surely."""
    return os.path.normcase(name) == os.path.normcase(COPY_DIR_NAME)


def _read_candidate(txt_file: Path) -> bytes | None:
    """The file's bytes, or `None` for one above `WHOLE_READ_BYTES` whose first `HEAD_BYTES`
    name no song. The head is decoded rather than searched for `#TITLE`, so a UTF-16 song
    passes the test as surely as a UTF-8 one."""
    with txt_file.open("rb") as file:
        if os.fstat(file.fileno()).st_size <= WHOLE_READ_BYTES:
            return file.read()
        head = file.read(HEAD_BYTES)
        if not names_a_song(decode_quietly(head)[0]):
            return None
        return head + file.read()


def _say_assumption(txt_file: Path, assumption: str | None) -> None:
    if assumption is not None:
        logger.warning("%s: %s", txt_file, assumption)


def _entries(directory: Path) -> list[os.DirEntry[str]]:
    with os.scandir(directory) as iterator:
        return [
            entry for entry in iterator if not is_copy_dir(entry.name) and not _is_hidden(entry)
        ]


def _txt_files(entries: Iterable[os.DirEntry[str]]) -> tuple[Path, ...]:
    # Sorted as paths, which is what the scanner always sorted by (and which is
    # case-insensitive on Windows); the suffix in any case, as USDX compares it.
    return tuple(
        sorted(
            Path(entry.path)
            for entry in entries
            if entry.name.casefold().endswith(TXT_SUFFIX) and _is_file(entry)
        )
    )


def _subdirectories(entries: Iterable[os.DirEntry[str]]) -> list[os.DirEntry[str]]:
    return [entry for entry in entries if _is_directory(entry)]


def _resolved_child(directory: Path, entry: os.DirEntry[str]) -> Path | None:
    if not _is_link(entry):
        return directory / entry.name
    try:
        return Path(entry.path).resolve()
    except (OSError, RuntimeError) as error:
        logger.warning("Could not follow the link %s: %s", entry.path, error)
        return None


def _name(entry: os.DirEntry[str]) -> Path:
    # A path, so the order is the one the scanner sorted directories by before.
    return Path(entry.name)


def _is_hidden(entry: os.DirEntry[str]) -> bool:
    """A protected operating system entry on Windows: hidden *and* system, which is what
    Explorer keeps out of sight even with hidden files shown (`$RECYCLE.BIN`, `System Volume
    Information`). A folder the host merely hid is still read, as it always was. Free on
    Windows: the attributes come with the listing."""
    if sys.platform != "win32":
        return False
    try:
        attributes = entry.stat(follow_symlinks=False).st_file_attributes
    except OSError:
        return False
    protected = stat.FILE_ATTRIBUTE_HIDDEN | stat.FILE_ATTRIBUTE_SYSTEM
    return attributes & protected == protected


def _is_directory(entry: os.DirEntry[str]) -> bool:
    try:
        return entry.is_dir()
    except OSError:
        return False


def _is_file(entry: os.DirEntry[str]) -> bool:
    try:
        return entry.is_file()
    except OSError:
        return False


def _is_link(entry: os.DirEntry[str]) -> bool:
    """A symbolic link or, on Windows, a junction — the two ways a folder can be somewhere
    else than where it is listed."""
    try:
        return entry.is_symlink() or entry.is_junction()
    except OSError:
        return True
