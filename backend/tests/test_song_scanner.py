import asyncio
import json
import logging
import os
import shutil
import subprocess
import sys
import wave
from dataclasses import replace
from datetime import UTC, datetime, timedelta
from itertools import permutations
from pathlib import Path

import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from conftest import make_link
from ultrastar_wingman.settings import SettingsService
from ultrastar_wingman.songs import folders, scanner
from ultrastar_wingman.songs.fingerprint import fingerprint
from ultrastar_wingman.songs.model import RemovedSong, Song
from ultrastar_wingman.songs.scanner import (
    NotASongDirectoryError,
    ScanBusyError,
    ScannedSong,
    scan_library,
    scan_song_directory,
)
from ultrastar_wingman.songs.txt import decode, parse_song_txt


def make_song_dir(
    root: Path,
    name: str,
    *,
    title: str = "Song",
    artist: str = "Artist",
    tags: str = "",
    files: tuple[str, ...] = (),
    wingman_json: dict[str, object] | None = None,
) -> Path:
    directory = root / name
    directory.mkdir(parents=True, exist_ok=True)
    (directory / f"{name}.txt").write_text(
        f"#TITLE:{title}\n#ARTIST:{artist}\n{tags}: 0 4 0 la\nE\n", encoding="utf-8"
    )
    for file_name in files:
        (directory / file_name).write_bytes(b"x")
    if wingman_json is not None:
        (directory / "wingman.json").write_text(json.dumps(wingman_json), encoding="utf-8")
    return directory


def make_wav(path: Path, seconds: float) -> None:
    """Two seconds of silence at 500 Hz mono 8 bit is ~1 KB — enough for mutagen."""
    with wave.open(str(path), "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(1)
        audio.setframerate(500)
        audio.writeframes(b"\x80" * int(500 * seconds))


async def configure(session: AsyncSession, directory: Path | None, additional: str = "") -> None:
    settings = SettingsService(session)
    await settings.set("songs.directory", "" if directory is None else str(directory))
    await settings.set("songs.additional_directories", additional)


async def songs_in_db(session: AsyncSession) -> list[Song]:
    return list(await session.scalars(select(Song).order_by(Song.directory)))


async def test_scan_adds_every_song_directory(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    make_song_dir(
        library,
        "first",
        title="Uptown Funk",
        artist="Mark Ronson feat. Bruno Mars",
        tags="#COVER:cover.jpg\n#AUDIO:song.mp3\n#VIDEO:clip.mp4\n#LANGUAGE:English\n"
        "#GENRE:Funk\n#YEAR:2014\n#EDITION:Party\n#CREATOR:someone\n",
        files=("cover.jpg", "song.mp3", "clip.mp4"),
    )
    make_song_dir(library, "second", title="Mamma Mia", artist="ABBA")
    # A directory without a txt is not a song.
    (library / "not a song").mkdir()
    await configure(session, library)

    result = await scan_library(session_factory)

    assert (result.added, result.removed, result.updated, result.total) == (2, 0, 0, 2)
    first, second = await songs_in_db(session)
    assert (first.title, first.artist) == ("Uptown Funk", "Mark Ronson feat. Bruno Mars")
    assert first.fingerprint == "brunomars&markronson|uptownfunk"
    assert first.directory == str(library / "first")
    assert first.txt_file == str(library / "first" / "first.txt")
    assert first.cover_file == str(library / "first" / "cover.jpg")
    assert first.audio_file == str(library / "first" / "song.mp3")
    assert first.video_file == str(library / "first" / "clip.mp4")
    assert (first.language, first.genre, first.year) == ("English", "Funk", 2014)
    assert (first.edition, first.creator) == ("Party", "someone")
    assert second.title == "Mamma Mia"
    assert second.cover_file is None


async def test_the_preview_start_comes_off_the_txt(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    make_song_dir(library, "named", tags="#PREVIEWSTART:30\n")
    make_song_dir(library, "plain")
    await configure(session, library)

    await scan_library(session_factory)

    named, plain = await songs_in_db(session)
    assert named.preview_start_seconds == 30.0
    # The helper writes no GAP or BPM, so there is nothing to place the first word with.
    assert plain.preview_start_seconds is None


async def test_a_rescan_keeps_the_replay_gain_of_the_same_audio_file(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """The gain is the audio file's, and reading it is not the scan's job: a rescan leaves
    it — and a txt pointing at another file makes it that file's, so it goes."""
    library = tmp_path / "songs"
    kept = make_song_dir(library, "kept", tags="#MP3:song.mp3\n", files=("song.mp3",))
    swapped = make_song_dir(
        library, "swapped", tags="#MP3:song.mp3\n", files=("song.mp3", "other.ogg")
    )
    await configure(session, library)
    await scan_library(session_factory)
    for row in await songs_in_db(session):
        row.replay_gain_db, row.replay_gain_peak = -6.5, 0.9
    await session.commit()
    # A changed title is a change the rescan writes, and must not take the gain with it.
    (kept / "kept.txt").write_text(
        "#TITLE:Renamed\n#ARTIST:Artist\n#MP3:song.mp3\n: 0 4 0 la\nE\n", encoding="utf-8"
    )
    (swapped / "swapped.txt").write_text(
        "#TITLE:Song\n#ARTIST:Artist\n#MP3:other.ogg\n: 0 4 0 la\nE\n", encoding="utf-8"
    )

    result = await scan_library(session_factory)

    assert result.updated == 2
    first, second = await songs_in_db(session)
    for row in (first, second):
        await session.refresh(row)
    assert (first.title, first.replay_gain_db, first.replay_gain_peak) == ("Renamed", -6.5, 0.9)
    assert second.audio_file == str(swapped / "other.ogg")
    assert (second.replay_gain_db, second.replay_gain_peak) == (None, None)


# Headers that name the parts, and the body lines that make them parts of a duet.
NAMED_DUET = "#DUETSINGERP1:Her\n#DUETSINGERP2:Him\nP1\n: 0 4 0 la\nP2\n"


async def test_the_duet_flag_comes_off_the_txt(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    make_song_dir(library, "duet", tags=NAMED_DUET)
    make_song_dir(library, "solo")
    await configure(session, library)

    await scan_library(session_factory)

    duet, solo = await songs_in_db(session)
    assert duet.is_duet is True
    assert solo.is_duet is False
    assert (duet.duet_singer_1, duet.duet_singer_2) == ("Her", "Him")
    assert (solo.duet_singer_1, solo.duet_singer_2) == (None, None)


async def test_a_rescan_fills_the_singer_names_and_follows_an_edit(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """0042 adds the two columns empty, and the next scan fills them from the same txt."""
    library = tmp_path / "songs"
    make_song_dir(library, "duet", tags=NAMED_DUET)
    await configure(session, library)
    await scan_library(session_factory)
    async with session_factory() as other:
        (row,) = await songs_in_db(other)
        row.duet_singer_1 = row.duet_singer_2 = None
        await other.commit()

    assert (await scan_library(session_factory)).updated == 1

    session.expire_all()
    (duet,) = await songs_in_db(session)
    assert (duet.duet_singer_1, duet.duet_singer_2) == ("Her", "Him")

    # The headers go, the body still makes it a duet: the names go with them.
    make_song_dir(library, "duet", tags="P1\n: 0 4 0 la\nP2\n")
    await scan_library(session_factory)

    session.expire_all()
    (duet,) = await songs_in_db(session)
    assert (duet.is_duet, duet.duet_singer_1, duet.duet_singer_2) == (True, None, None)


async def test_a_rescan_fills_the_duet_flag_the_migration_only_placeheld(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """The upgrade path, without a data migration.

    `0016` adds `is_duet` with a server default of 0, so every song already in the table
    reads "not a duet" whatever its `.txt` says. Nothing on disk changes at the upgrade —
    which is exactly the case the "an edited txt is followed" test does *not* cover — so
    this one puts the column back to the migration's placeholder and asserts that the very
    next scan reads the real value out of the file again.
    """
    library = tmp_path / "songs"
    make_song_dir(library, "duet", tags=NAMED_DUET)
    make_song_dir(library, "solo")
    await configure(session, library)
    await scan_library(session_factory)
    async with session_factory() as other:
        for row in await songs_in_db(other):
            row.is_duet = False
        await other.commit()

    result = await scan_library(session_factory)

    # No file moved and nothing was added: the duet alone is rewritten.
    assert (result.added, result.removed, result.updated) == (0, 0, 1)
    async with session_factory() as other:
        duet, solo = await songs_in_db(other)
        assert duet.is_duet is True
        assert solo.is_duet is False


async def test_a_rescan_reparses_every_txt_and_follows_an_edit(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """The scanner keeps no mtime or size cache, which is what lets a column added to the
    parser fill itself on the next start rather than needing a data migration."""
    library = tmp_path / "songs"
    make_song_dir(library, "song")
    await configure(session, library)
    await scan_library(session_factory)
    (before,) = await songs_in_db(session)
    assert before.is_duet is False
    # Only the body changes: same directory, same title, same artist, same file size class.
    make_song_dir(library, "song", tags="P1\n: 0 4 0 la\nP2\n")

    result = await scan_library(session_factory)

    assert (result.added, result.updated) == (0, 1)
    session.expire_all()
    (after,) = await songs_in_db(session)
    assert after.is_duet is True


async def test_songs_without_a_source_get_unique_local_ids(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    # Regression: the old app gave every source-less song the literal id "USDB-None".
    library = tmp_path / "songs"
    make_song_dir(library, "one")
    make_song_dir(library, "two")
    await configure(session, library)

    await scan_library(session_factory)

    ids = {song.id for song in await songs_in_db(session)}
    assert len(ids) == 2
    assert all(identifier.startswith("local:") for identifier in ids)
    assert all(song.source == "local" for song in await songs_in_db(session))
    assert all(song.source_id is None for song in await songs_in_db(session))


@pytest.mark.parametrize(
    ("wingman_json", "expected_id"),
    [
        ({"usdb_id": "1234", "id": "USDB-1234"}, "usdb:1234"),
        ({"usdb_id": 1234}, "usdb:1234"),
        # Old ids of the form USDB-<n> are usable even without a usdb_id field.
        ({"id": "USDB-4711"}, "usdb:4711"),
        # The old app's bugs: an always-truthy f-string and str(None).
        ({"id": "USDB-None", "usdb_id": ""}, None),
        ({"usdb_id": "None"}, None),
        # A raw number as the id says nothing about the source.
        ({"id": "1234"}, None),
        ({}, None),
    ],
)
async def test_wingman_json_migration(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    wingman_json: dict[str, object],
    expected_id: str | None,
) -> None:
    library = tmp_path / "songs"
    make_song_dir(library, "song", wingman_json=wingman_json)
    await configure(session, library)

    await scan_library(session_factory)

    (song,) = await songs_in_db(session)
    if expected_id is None:
        assert song.id.startswith("local:")
        assert (song.source, song.source_id) == ("local", None)
    else:
        assert song.id == expected_id
        assert (song.source, song.source_id) == ("usdb", expected_id.removeprefix("usdb:"))


async def test_two_directories_with_the_same_usdb_id_do_not_collide(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    # A duplicated download must not abort the scan on a primary key conflict.
    library = tmp_path / "songs"
    make_song_dir(library, "copy one", wingman_json={"usdb_id": 1234})
    make_song_dir(library, "copy two", wingman_json={"usdb_id": 1234})
    await configure(session, library)

    result = await scan_library(session_factory)

    assert result.added == 2
    ids = sorted(song.id for song in await songs_in_db(session))
    assert ids[0].startswith("local:")
    assert ids[1] == "usdb:1234"

    # The same holds across scans: a third copy cannot claim the taken id either.
    make_song_dir(library, "copy three", wingman_json={"usdb_id": 1234})
    assert (await scan_library(session_factory)).added == 1
    session.expire_all()
    assert len({song.id for song in await songs_in_db(session)}) == 3


async def test_a_broken_wingman_json_is_ignored(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    directory = make_song_dir(library, "song")
    (directory / "wingman.json").write_text("{not json", encoding="utf-8")
    await configure(session, library)

    await scan_library(session_factory)

    (song,) = await songs_in_db(session)
    assert song.id.startswith("local:")


async def test_rescan_updates_changed_songs_and_keeps_their_id(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    make_song_dir(library, "song", title="Old Title")
    await configure(session, library)
    await scan_library(session_factory)
    (before,) = await songs_in_db(session)

    make_song_dir(
        library,
        "song",
        title="New Title",
        artist="New Artist",
        tags="#COVER:cover.jpg\n",
        files=("cover.jpg",),
    )
    result = await scan_library(session_factory)

    assert (result.added, result.removed, result.updated, result.total) == (0, 0, 1, 1)
    session.expire_all()
    (after,) = await songs_in_db(session)
    assert after.id == before.id
    assert (after.title, after.artist) == ("New Title", "New Artist")
    assert after.fingerprint == "newartist|newtitle"
    assert after.cover_file == str(library / "song" / "cover.jpg")


async def test_a_rescan_keeps_when_the_library_first_found_a_song(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """`created_at` is what the song list's *Recently added* sorts on: the first scan's
    time, which neither an unchanged rescan nor one that rewrites every other column
    may move."""
    library = tmp_path / "songs"
    make_song_dir(library, "song", title="Old Title")
    await configure(session, library)
    await scan_library(session_factory)
    (before,) = await songs_in_db(session)
    first_seen = before.created_at
    assert first_seen is not None

    await scan_library(session_factory)
    make_song_dir(library, "song", title="New Title", artist="New Artist")
    result = await scan_library(session_factory)

    assert result.updated == 1
    session.expire_all()
    (after,) = await songs_in_db(session)
    assert after.title == "New Title"
    assert after.created_at == first_seen


async def test_an_unchanged_library_reports_no_changes(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    make_song_dir(library, "song")
    await configure(session, library)
    await scan_library(session_factory)

    result = await scan_library(session_factory)

    assert (result.added, result.removed, result.updated, result.total) == (0, 0, 0, 1)


async def test_a_vanished_directory_is_removed(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    make_song_dir(library, "gone")
    make_song_dir(library, "stays")
    await configure(session, library)
    await scan_library(session_factory)

    for path in sorted((library / "gone").iterdir()):
        path.unlink()
    (library / "gone").rmdir()
    result = await scan_library(session_factory)

    assert (result.added, result.removed, result.updated, result.total) == (0, 1, 0, 1)
    assert [song.directory for song in await songs_in_db(session)] == [str(library / "stays")]


async def test_additional_directories_are_scanned_too(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library, extra = tmp_path / "songs", tmp_path / "extra"
    make_song_dir(library, "main")
    make_song_dir(extra, "side")
    # One path per line, blank lines and a missing directory must not break the scan.
    await configure(session, library, additional=f"\n{extra}\n  \n{tmp_path / 'nowhere'}\n")

    result = await scan_library(session_factory)

    assert result.total == 2
    assert [song.directory for song in await songs_in_db(session)] == [
        str(extra / "side"),
        str(library / "main"),
    ]


async def test_unset_directories_scan_to_nothing(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    # This is what happens on a fresh install at startup: no settings, no crash.
    result = await scan_library(session_factory)
    assert (result.added, result.removed, result.updated, result.total) == (0, 0, 0, 0)


async def test_audio_duration_is_read_from_the_audio_file(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    directory = make_song_dir(library, "with audio", tags="#MP3:song.wav\n")
    make_wav(directory / "song.wav", seconds=2)
    make_song_dir(library, "silent", tags="#MP3:missing.mp3\n")
    make_song_dir(library, "not audio", tags="#MP3:cover.jpg\n", files=("cover.jpg",))
    await configure(session, library)

    await scan_library(session_factory)

    durations = {song.directory: song.duration_seconds for song in await songs_in_db(session)}
    assert durations[str(library / "with audio")] == 2
    # A missing file has no path at all, an unreadable one no duration.
    assert durations[str(library / "silent")] is None
    assert durations[str(library / "not audio")] is None


async def test_the_duration_is_what_usdx_plays_not_the_file_length(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    # USDX skips to #START and stops at #END, so a four second file plays for two.
    windowed = make_song_dir(library, "windowed", tags="#MP3:song.wav\n#START:1\n#END:3000\n")
    make_wav(windowed / "song.wav", seconds=4)
    # An #END past the end of the file changes nothing: the audio runs out first.
    late_end = make_song_dir(library, "late end", tags="#MP3:song.wav\n#END:99000\n")
    make_wav(late_end / "song.wav", seconds=2)
    # Without a readable audio file the window is the only length there is.
    make_song_dir(library, "window only", tags="#MP3:missing.mp3\n#END:5000\n")
    # A window that ends before it starts is a broken header, not a zero second song.
    broken = make_song_dir(library, "broken", tags="#MP3:song.wav\n#START:5\n#END:1000\n")
    make_wav(broken / "song.wav", seconds=2)
    await configure(session, library)

    await scan_library(session_factory)

    durations = {song.directory: song.duration_seconds for song in await songs_in_db(session)}
    assert durations[str(library / "windowed")] == 2
    assert durations[str(library / "late end")] == 2
    assert durations[str(library / "window only")] == 5
    assert durations[str(library / "broken")] is None


async def test_file_tags_may_not_escape_the_song_directory(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    (tmp_path / "secret.jpg").write_bytes(b"x")
    make_song_dir(library, "song", tags="#COVER:../../secret.jpg\n")
    await configure(session, library)

    await scan_library(session_factory)

    (song,) = await songs_in_db(session)
    assert song.cover_file is None


async def test_file_tags_match_case_insensitively(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    # Libraries copied from Windows keep tags like "Song.MP3" for a file named "song.mp3".
    library = tmp_path / "songs"
    make_song_dir(library, "song", tags="#MP3:SONG.mp3\n", files=("song.mp3",))
    await configure(session, library)

    await scan_library(session_factory)

    (song,) = await songs_in_db(session)
    assert song.audio_file == str(library / "song" / "song.mp3")


async def test_only_one_scan_runs_at_a_time(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with scanner._scan_lock:
        with pytest.raises(ScanBusyError):
            await scan_library(session_factory)


async def test_scan_announces_start_and_result(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    broadcast_events: list[dict[str, object]],
) -> None:
    library = tmp_path / "songs"
    make_song_dir(library, "song")
    await configure(session, library)

    await scan_library(session_factory)

    assert broadcast_events == [
        {"event": "songs.scan_started"},
        {
            "event": "songs.scan_finished",
            "added": 1,
            "removed": 0,
            "updated": 0,
            "total": 1,
        },
    ]


async def test_single_directory_scan_refuses_a_directory_without_a_txt(
    session: AsyncSession, tmp_path: Path
) -> None:
    empty = tmp_path / "not a song"
    empty.mkdir()

    with pytest.raises(NotASongDirectoryError):
        await scan_song_directory(session, empty)


async def test_single_directory_scan_waits_for_a_running_scan(
    session: AsyncSession, tmp_path: Path
) -> None:
    """A full scan reconciles against the directories it saw before this song existed —
    registering in between would have the scan delete the row right after."""
    directory = make_song_dir(tmp_path / "songs", "song")

    async with scanner._scan_lock:
        registration = asyncio.create_task(scan_song_directory(session, directory))
        # One event loop pass is enough for the task to reach the lock.
        await asyncio.sleep(0)
        assert not registration.done()

    assert (await asyncio.wait_for(registration, timeout=10)).startswith("local:")


def hide(path: Path, *attributes: str) -> None:
    """Windows attributes (`+h` hidden, `+s` system), the way `attrib` sets them."""
    subprocess.run(["attrib", *attributes, str(path)], check=True, capture_output=True)


def write_txt(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


async def test_songs_are_found_at_any_depth(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """The improvement itself: a library sorted into genre and artist folders."""
    library = tmp_path / "songs"
    make_song_dir(library, "direct", title="Direct")
    make_song_dir(library / "Rock", "Artist - Title", title="One deep")
    make_song_dir(library / "Pop" / "ABBA" / "1976", "ABBA - Fernando", title="Three deep")
    await configure(session, library)

    result = await scan_library(session_factory)

    assert (result.added, result.total) == (3, 3)
    by_title = {song.title: song for song in await songs_in_db(session)}
    deep = by_title["Three deep"]
    assert deep.directory == str(library / "Pop" / "ABBA" / "1976" / "ABBA - Fernando")
    assert deep.txt_file == str(Path(deep.directory) / "ABBA - Fernando.txt")
    assert by_title["One deep"].directory == str(library / "Rock" / "Artist - Title")
    # The genre and artist folders hold no txt, so they are no songs of their own.
    assert len(by_title) == 3


async def test_a_song_folder_may_hold_further_songs_below_it(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """Ultrastar Deluxe takes every txt at every depth, so a folder being a song does not
    stop the walk: the song below it is a song in USDX too."""
    library = tmp_path / "songs"
    outer = make_song_dir(library, "Outer", title="Outer")
    make_song_dir(outer, "Inner", title="Inner")
    await configure(session, library)

    await scan_library(session_factory)

    assert sorted(song.title for song in await songs_in_db(session)) == ["Inner", "Outer"]


async def test_a_song_lying_loose_in_a_root_is_the_roots_song(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """USDX reads the folder it is pointed at as well as every folder below it."""
    library = tmp_path / "songs"
    write_txt(library / "loose.txt", "#TITLE:Loose\n#ARTIST:Somebody\n")
    make_song_dir(library, "song", title="In its folder")
    await configure(session, library)

    await scan_library(session_factory)

    by_title = {song.title: song for song in await songs_in_db(session)}
    assert by_title["Loose"].directory == str(library)
    assert by_title["In its folder"].directory == str(library / "song")


async def test_the_first_txt_that_is_a_song_is_the_song(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A `license.txt` sorting before the song file used to hide the song and cost a warning
    on every scan; it is passed over in silence now. Of two song files the first one in
    alphabetical order stays the song, as it always was."""
    library = tmp_path / "songs"
    write_txt(library / "song" / "a license.txt", "Licensed under whatever.\n")
    write_txt(library / "song" / "b song.txt", "#TITLE:First\n#ARTIST:Artist\n")
    write_txt(library / "song" / "c song.txt", "#TITLE:Second\n#ARTIST:Artist\n")
    write_txt(library / "genre" / "readme.txt", "What this folder is for.\n")
    await configure(session, library)

    with caplog.at_level(logging.WARNING):
        await scan_library(session_factory)

    (song,) = await songs_in_db(session)
    assert song.title == "First"
    assert song.txt_file == str(library / "song" / "b song.txt")
    assert caplog.records == []


async def test_a_broken_song_txt_is_still_a_warning(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A file that names a title but no artist was meant to be a song: that is worth saying."""
    library = tmp_path / "songs"
    write_txt(library / "half" / "half.txt", "#TITLE:Only a title\n")
    await configure(session, library)

    with caplog.at_level(logging.WARNING):
        result = await scan_library(session_factory)

    assert result.total == 0
    assert [record.getMessage() for record in caplog.records] == [
        f"Skipped the song {library / 'half' / 'half.txt'}: song txt without a TITLE and ARTIST tag"
    ]


# A `.txt` no detector recognizes: every byte value, again and again.
BINARY_BLOB = bytes(range(256)) * 64


async def test_a_txt_that_is_no_song_is_silent_about_its_encoding(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Every txt at every depth is read now, and a binary blob named `.txt` would otherwise
    say on every scan that its encoding was guessed."""
    library = tmp_path / "songs"
    make_song_dir(library, "song", title="Song")
    (library / "song" / "a blob.txt").write_bytes(BINARY_BLOB)
    (library / "blob.txt").write_bytes(BINARY_BLOB)
    await configure(session, library)

    with caplog.at_level(logging.WARNING):
        await scan_library(session_factory)

    assert [song.title for song in await songs_in_db(session)] == ["Song"]
    assert caplog.records == []


async def test_a_song_whose_encoding_is_guessed_still_says_so(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    library = tmp_path / "songs"
    song_txt = library / "song" / "song.txt"
    song_txt.parent.mkdir(parents=True)
    song_txt.write_bytes(b"#TITLE:Junk\n#ARTIST:Bytes\n".ljust(100, b"\x81") + b"\x00\x9d\x8d" * 50)
    await configure(session, library)

    with caplog.at_level(logging.WARNING):
        await scan_library(session_factory)

    assert [song.title for song in await songs_in_db(session)] == ["Junk"]
    assert [record.getMessage() for record in caplog.records] == [
        f"{song_txt}: could not detect the encoding of a song txt, assuming cp1252"
    ]


async def test_a_large_txt_is_read_only_as_far_as_its_head(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A log of several megabytes left in the library sorts before the song: its head names
    no song, so the rest is never read and the song behind it is still the song."""
    library = tmp_path / "songs"
    write_txt(library / "song" / "a server.txt", "12:00:00 a line of a log\n" * 100_000)
    write_txt(library / "song" / "b song.txt", "#TITLE:Behind the log\n#ARTIST:Artist\n")
    log = library / "song" / "a server.txt"
    assert log.stat().st_size > folders.WHOLE_READ_BYTES
    await configure(session, library)

    with caplog.at_level(logging.DEBUG, logger=folders.__name__):
        await scan_library(session_factory)

    (song,) = await songs_in_db(session)
    assert song.title == "Behind the log"
    assert [
        record.getMessage() for record in caplog.records if record.name == folders.__name__
    ] == [f"{log} is too large for a song txt and names no song at its top"]


# A body that takes every large song below past `folders.WHOLE_READ_BYTES`.
LARGE_BODY = ": 0 4 0 lä\n" * 100_000 + "E\n"
LARGE_DUET_BODY = ("P1\n" + ": 0 4 0 la\n" * 1_000 + "P2\n" + ": 0 4 0 lo\n" * 1_000) * 50


@pytest.mark.parametrize(
    "raw",
    [
        pytest.param(f"#TITLE:Bïg\n#ARTIST:Artist\n{LARGE_BODY}".encode(), id="utf-8"),
        pytest.param(
            f"#TITLE:Bïg\n#ARTIST:Artist\n{LARGE_BODY}".encode("utf-8-sig"), id="utf-8 bom"
        ),
        pytest.param(f"#TITLE:Bïg\n#ARTIST:Artist\n{LARGE_BODY}".encode("utf-16"), id="utf-16"),
        pytest.param(f"#TITLE:Bïg\r\n#ARTIST:Artist\r\n{LARGE_BODY}".encode("cp1252"), id="cp1252"),
        pytest.param(
            f"\n\n\n#TITLE:Bïg\n#ARTIST:Artist\n#P1:A\n#P2:B\n{LARGE_DUET_BODY}".encode(),
            id="duet after blank lines",
        ),
    ],
)
async def test_a_large_song_txt_is_still_a_song(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
    raw: bytes,
) -> None:
    """Its headers stand at the top, inside the head, so the guard reads it whole — in UTF-16
    too, whose `#TITLE` is no byte string a search for it would find — by the full scan, a
    rescan and the scan of one folder after a download alike, and without a word. Whole means
    exactly what reading the file whole without the guard says, decoding included."""
    library = tmp_path / "songs"
    song_txt = library / "big" / "song.txt"
    song_txt.parent.mkdir(parents=True)
    song_txt.write_bytes(raw)
    assert len(raw) > folders.WHOLE_READ_BYTES
    expected = parse_song_txt(decode(raw))
    await configure(session, library)

    with caplog.at_level(logging.WARNING):
        await scan_library(session_factory)
        again = await scan_library(session_factory)
        song_id = await scan_song_directory(session, library / "big")

    assert folders.first_song([song_txt]) == (song_txt, expected)
    (song,) = await songs_in_db(session)
    assert (song.title, song.artist, song.id) == (expected.title, "Artist", song_id)
    assert (again.added, again.removed, again.updated, again.total) == (0, 0, 0, 1)
    assert caplog.records == []


def test_the_copy_is_known_by_its_name_as_the_file_system_compares_names() -> None:
    assert folders.is_copy_dir(folders.COPY_DIR_NAME)
    assert folders.is_copy_dir(folders.COPY_DIR_NAME.lower()) is (sys.platform == "win32")
    assert not folders.is_copy_dir(f"{folders.COPY_DIR_NAME} (2)")


async def test_the_launchers_copy_is_no_part_of_the_library(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """While a sing runs, USDX's songs directory — a scanned root, as often as not — holds
    the song's copy. A scan then would list it and the next one take it away again."""
    library = tmp_path / "songs"
    make_song_dir(library, "song", title="Song")
    await configure(session, library)
    await scan_library(session_factory)

    make_song_dir(library, folders.COPY_DIR_NAME, title="The copy")
    make_song_dir(library / "Rock", folders.COPY_DIR_NAME, title="A deeper copy")
    # The launcher's path names this folder too where names are compared in any case.
    lower = make_song_dir(library / "Pop" / "deep", folders.COPY_DIR_NAME.lower(), title="Lower")
    during = await scan_library(session_factory)
    shutil.rmtree(library / folders.COPY_DIR_NAME)
    after = await scan_library(session_factory)

    windows = sys.platform == "win32"
    assert [(result.added, result.removed, result.updated) for result in (during, after)] == [
        (0 if windows else 1, 0, 0),
        (0, 0, 0),
    ]
    titles = [song.title for song in await songs_in_db(session)]
    assert sorted(titles) == (["Song"] if windows else ["Lower", "Song"])
    other = folders.find_other_song(library, besides=library / "song" / "song.txt")
    assert other == (None if windows else lower / f"{lower.name}.txt")


async def test_a_dot_name_and_a_hidden_folder_are_songs_like_any_other(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """A USDB download is named after its artist, and `.38 Special` starts with a dot. The
    download registers the folder; skipping dot names in the walk would have the next
    startup scan delete the row again. A folder the host hid is read as it always was."""
    library = tmp_path / "songs"
    make_song_dir(library, ".38 Special - Hold On Loosely (123)", title="Hold On Loosely")
    if sys.platform == "win32":
        hide(make_song_dir(library, "hidden", title="Hidden"), "+h")
    await configure(session, library)

    await scan_library(session_factory)

    titles = {song.title for song in await songs_in_db(session)}
    assert "Hold On Loosely" in titles
    assert ("Hidden" in titles) is (sys.platform == "win32")


@pytest.mark.skipif(sys.platform != "win32", reason="a Windows attribute")
async def test_a_protected_operating_system_folder_is_left_out(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """Hidden *and* system — `$RECYCLE.BIN`, `System Volume Information` on a drive root:
    what Explorer keeps out of sight even with hidden files shown."""
    library = tmp_path / "songs"
    hide(make_song_dir(library, "$RECYCLE.BIN", title="Deleted"), "+h", "+s")
    make_song_dir(library, "song", title="Visible")
    await configure(session, library)

    await scan_library(session_factory)

    assert [song.title for song in await songs_in_db(session)] == ["Visible"]


async def test_a_link_back_up_the_tree_is_walked_once(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """A junction pointing at the library from inside it would walk forever without the
    guard; with it every folder is listed once."""
    library = tmp_path / "songs"
    make_song_dir(library / "Rock", "song")
    make_link(library / "Rock" / "back to the top", library)
    await configure(session, library)

    result = await scan_library(session_factory)

    assert result.total == 1
    assert [song.directory for song in await songs_in_db(session)] == [
        str(library / "Rock" / "song")
    ]


async def test_a_folder_reached_twice_is_one_song_under_its_real_path(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """A link to a song folder elsewhere is followed — a library spread over two drives is
    still one library — and the song is recorded where it really is, once."""
    library, elsewhere = tmp_path / "songs", tmp_path / "elsewhere"
    real = make_song_dir(elsewhere, "song")
    library.mkdir()
    make_link(library / "a link", real)
    make_link(library / "another link", real)
    await configure(session, library, additional=str(elsewhere))

    result = await scan_library(session_factory)

    assert result.total == 1
    assert [song.directory for song in await songs_in_db(session)] == [str(real)]


async def test_a_root_inside_another_root_is_not_scanned_twice(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    make_song_dir(library / "Rock", "song")
    make_song_dir(library, "other")
    await configure(session, library, additional=str(library / "Rock"))

    result = await scan_library(session_factory)

    assert result.total == 2
    assert len(await songs_in_db(session)) == 2


async def test_an_unreadable_folder_costs_one_warning_and_keeps_its_songs(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A folder that cannot be listed this time says nothing about whether its songs are
    still there, so their rows — ids, scores and all — stay as they were, and the rest of
    the library is scanned as usual."""
    library = tmp_path / "songs"
    locked = make_song_dir(library / "Locked", "song", title="Behind the lock")
    make_song_dir(library, "open", title="Open")
    await configure(session, library)
    await scan_library(session_factory)
    before = {song.title: song.id for song in await songs_in_db(session)}
    make_song_dir(library, "new", title="New")

    listing = folders._entries
    locked_folder = locked.parent.resolve()

    def refuse(directory: Path) -> list[os.DirEntry[str]]:
        if directory == locked_folder:
            raise PermissionError(13, "Access is denied")
        return listing(directory)

    monkeypatch.setattr(folders, "_entries", refuse)

    with caplog.at_level(logging.WARNING):
        result = await scan_library(session_factory)

    assert (result.added, result.removed) == (1, 0)
    assert [record.getMessage() for record in caplog.records] == [
        f"Could not read the folder {locked_folder}: [Errno 13] Access is denied"
    ]
    session.expire_all()
    after = {song.title: song.id for song in await songs_in_db(session)}
    assert after["Behind the lock"] == before["Behind the lock"]
    assert set(after) == {"Behind the lock", "Open", "New"}


async def test_a_song_moved_into_a_subfolder_keeps_its_id(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """Sorting a library into folders must not cost a song its id, and with it every score,
    wish and favorite hanging off it — a downloaded `usdb:` song, whose id lives only on its
    row, included."""
    library = tmp_path / "songs"
    downloaded = make_song_dir(library, "Downloaded - Song", title="Downloaded")
    async with session_factory() as other:
        await scan_song_directory(other, downloaded, source="usdb", source_song_id="77")
    local = make_song_dir(library, "Local - Song", title="Local")
    await configure(session, library)
    await scan_library(session_factory)
    before = {song.title: song.id for song in await songs_in_db(session)}
    assert before["Downloaded"] == "usdb:77"

    move(local, library / "Rock" / local.name)
    move(downloaded, library / "Pop" / "2020" / downloaded.name)
    result = await scan_library(session_factory)

    assert (result.added, result.removed, result.updated) == (0, 0, 2)
    session.expire_all()
    after = {song.title: song for song in await songs_in_db(session)}
    assert {title: song.id for title, song in after.items()} == before
    assert after["Downloaded"].directory == str(library / "Pop" / "2020" / downloaded.name)
    assert after["Local"].txt_file == str(library / "Rock" / local.name / f"{local.name}.txt")


async def test_a_copied_song_is_a_new_song_and_the_original_keeps_its_id(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    original = make_song_dir(library, "Artist - Song")
    await configure(session, library)
    await scan_library(session_factory)
    (before,) = await songs_in_db(session)
    make_song_dir(library / "Copies", "Artist - Song")

    result = await scan_library(session_factory)

    assert (result.added, result.removed) == (1, 0)
    session.expire_all()
    rows = {song.directory: song.id for song in await songs_in_db(session)}
    assert rows[str(original)] == before.id
    assert rows[str(library / "Copies" / "Artist - Song")] != before.id


async def test_two_copies_that_moved_are_paired_one_to_one(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """Which new folder is which old row cannot be told, and either way no history is lost: in
    path order, so that it is the same every time."""
    library = tmp_path / "songs"
    first = make_song_dir(library / "A", "Artist - Song")
    second = make_song_dir(library / "B", "Artist - Song")
    await configure(session, library)
    await scan_library(session_factory)
    before = await ids_by_directory(session)

    move(first, library / "C" / first.name)
    move(second, library / "D" / second.name)
    result = await scan_library(session_factory)

    assert (result.added, result.removed, result.updated) == (0, 0, 2)
    assert await ids_by_directory(session) == {
        str(library / "C" / first.name): before[str(first)],
        str(library / "D" / second.name): before[str(second)],
    }


async def test_single_directory_scan_passes_over_a_txt_that_is_no_song(
    session: AsyncSession, tmp_path: Path
) -> None:
    directory = tmp_path / "songs" / "song"
    write_txt(directory / "a readme.txt", "Not a song.\n")
    write_txt(directory / "song.txt", "#TITLE:Song\n#ARTIST:Artist\n")

    song_id = await scan_song_directory(session, directory)

    row = await session.get(Song, song_id)
    assert row is not None
    assert row.txt_file == str((directory / "song.txt").resolve())


def move(source: Path, destination: Path) -> None:
    destination.parent.mkdir(parents=True, exist_ok=True)
    shutil.move(source, destination)


# --- a removed song found again keeps its id -----------------------------------------------


async def remembered(session: AsyncSession) -> list[str]:
    session.expire_all()
    return sorted(await session.scalars(select(RemovedSong.id)))


async def ids_by_directory(session: AsyncSession) -> dict[str, str]:
    session.expire_all()
    return {row.directory: row.id for row in await songs_in_db(session)}


def was(
    identifier: str, directory: Path, txt_file: str = "song.txt", *, days: int = 0
) -> RemovedSong:
    """Removed so many days after the first one."""
    moment = datetime(2026, 1, 1, tzinfo=UTC)
    return RemovedSong(
        id=identifier,
        directory=str(directory),
        txt_file=str(directory / txt_file),
        fingerprint=fingerprint("Artist", "Song"),
        title="Song",
        artist="Artist",
        is_duet=False,
        created_at=moment,
        removed_at=moment + timedelta(days=days),
    )


def listed(identifier: str, directory: Path) -> Song:
    return Song(
        id=identifier,
        directory=str(directory),
        txt_file=str(directory / "song.txt"),
        fingerprint=fingerprint("Artist", "Song"),
    )


def found(directory: Path, txt_file: str = "song.txt", title: str = "Song") -> ScannedSong:
    return ScannedSong(
        directory=directory,
        txt_file=directory / txt_file,
        txt=parse_song_txt(f"#TITLE:{title}\n#ARTIST:Artist\n: 0 4 0 la\nE\n"),
        cover_file=None,
        audio_file=None,
        video_file=None,
        duration_seconds=None,
        usdb_id=None,
    )


def placed(rows: list[Song], removed: list[RemovedSong], new: list[ScannedSong]) -> dict[str, str]:
    known = scanner._at_their_place(rows, removed, new)
    return {place: song.id for place, song in known.items()}


def paired(
    rows: list[Song],
    removed: list[RemovedSong],
    new: list[ScannedSong],
    still_there: frozenset[str] = frozenset(),
) -> dict[str, str]:
    known = scanner._by_key(rows, removed, new, still_there)
    return {place: song.id for place, song in known.items()}


def test_a_removed_song_is_known_by_its_place(tmp_path: Path) -> None:
    a, b, c = (tmp_path / name / "Artist - Song" for name in "abc")
    removed = [was("local:a", a), was("local:b", b)]

    assert placed([], removed, [found(b), found(a), found(c)]) == {
        str(a): "local:a",
        str(b): "local:b",
    }


def test_the_place_is_the_folder_with_the_txt_or_else_the_song(tmp_path: Path) -> None:
    folder = tmp_path / "Artist - Song"
    removed = [was("local:a", folder)]

    assert placed([], removed, [found(folder, "SONG.txt", "Edited")]) == {str(folder): "local:a"}
    assert placed([], removed, [found(folder, "renamed.txt")]) == {str(folder): "local:a"}
    assert placed([], removed, [found(folder, "renamed.txt", "Other")]) == {}


def test_of_several_songs_removed_from_a_place_the_last_one_is_back(tmp_path: Path) -> None:
    """The txt name before the artist and title, and then the newest."""
    folder = tmp_path / "Artist - Song"
    old, newer = was("local:old", folder), was("local:new", folder, days=1)
    renamed = was("local:renamed", folder, "other.txt", days=2)

    for removed in permutations([old, newer, renamed]):
        assert placed([], list(removed), [found(folder)]) == {str(folder): "local:new"}


@pytest.mark.skipif(sys.platform != "win32", reason="the file system tells the cases apart")
def test_a_place_in_another_case_is_the_same_place(tmp_path: Path) -> None:
    """A listed song that was there until now comes before one removed from there."""
    old, new = tmp_path / "songs" / "Artist - Song", tmp_path / "SONGS" / "Artist - Song"

    assert placed([], [was("local:a", old)], [found(new)]) == {str(new): "local:a"}
    assert placed([listed("local:l", old)], [was("local:a", old)], [found(new)]) == {
        str(new): "local:l"
    }


def test_a_song_found_elsewhere_is_known_by_its_names_and_what_it_is(tmp_path: Path) -> None:
    a, c = (tmp_path / name / "Artist - Song" for name in "ac")
    for rows, removed in (([], [was("local:a", a)]), ([listed("local:a", a)], [])):
        assert paired(rows, removed, [found(c)]) == {str(c): "local:a"}
        assert paired(rows, removed, [found(c, title="Other")]) == {}
        assert paired(rows, removed, [found(c.with_name("Renamed"))]) == {}
        assert paired(rows, removed, [found(c, "renamed.txt")]) == {}


def test_the_folder_whose_path_ends_like_the_old_one_is_the_song(tmp_path: Path) -> None:
    """The name of the drive's top folder decides between the library and the backup, in
    whatever case, and before everything else."""
    old = tmp_path / "D" / "songs" / "Artist - Song"
    library = tmp_path / "E" / "Songs" / "Artist - Song"
    backup = tmp_path / "E" / "backup" / "Artist - Song"

    assert paired([], [was("local:a", old)], [found(backup), found(library)]) == {
        str(library): "local:a"
    }
    # Over a later removal as well.
    later = was("local:b", tmp_path / "Y" / "Artist - Song", days=1)
    assert paired([], [was("local:a", old), later], [found(library)]) == {str(library): "local:a"}


def test_a_listed_song_comes_before_every_removed_one(tmp_path: Path) -> None:
    """However well the removed one's path fits. It gets what the listed ones leave over."""
    old = was("local:a", tmp_path / "D" / "songs" / "Artist - Song")
    rows = [listed("local:l", tmp_path / "E" / "karaoke" / "Artist - Song")]
    library = tmp_path / "F" / "songs" / "Artist - Song"
    other = tmp_path / "F" / "other" / "Artist - Song"

    assert paired(rows, [old], [found(library)]) == {str(library): "local:l"}
    assert paired(rows, [old], [found(other), found(library)]) == {
        str(other): "local:l",
        str(library): "local:a",
    }


def test_equally_good_fits_go_to_the_listed_then_to_the_newest(tmp_path: Path) -> None:
    a, b, c, d, e, f = (tmp_path / name / "Artist - Song" for name in "abcdef")
    old, newer = was("local:a", a), was("local:b", b, days=1)

    assert paired([listed("local:l", c)], [old, newer], [found(d)]) == {str(d): "local:l"}
    assert paired([], [old, newer], [found(d)]) == {str(d): "local:b"}
    assert paired([listed("local:l", c)], [old, newer], [found(f), found(e), found(d)]) == {
        str(d): "local:l",
        str(e): "local:b",
        str(f): "local:a",
    }


def test_the_pairs_do_not_depend_on_the_order_things_come_in(tmp_path: Path) -> None:
    a, b, c, d, e, f = (tmp_path / name / "Artist - Song" for name in "abcdef")
    rows = [listed("local:a", a), listed("local:b", b)]
    removed = [was("local:c", c), was("local:d", d)]
    new = [found(e), found(f), found(e / "x" / "Artist - Song")]
    expected = paired(rows, removed, new)

    # No song and no folder twice.
    assert len(expected) == len(set(expected.values())) == 3
    for order in permutations(new):
        assert paired(rows[::-1], removed[::-1], list(order)) == expected


def test_a_second_copy_that_stayed_where_it_was_comes_after_the_one_that_is_gone(
    tmp_path: Path,
) -> None:
    """However well its path fits; but a library that was copied, with every old copy still
    there, is followed too."""
    a, b, c = (tmp_path / name / "Artist - Song" for name in "abc")
    rows = [listed("local:a", a), listed("local:b", b)]
    there = [row.txt_file for row in rows]

    assert paired(rows, [], [found(c)], frozenset(there[:1])) == {str(c): "local:b"}
    assert paired(rows, [], [found(c)], frozenset(there)) == {str(c): "local:a"}
    assert paired(rows[:1], [], [found(c)], frozenset(there)) == {str(c): "local:a"}

    fits = tmp_path / "x" / "a" / "Artist - Song"
    assert paired(rows, [], [found(fits)], frozenset(there[:1])) == {str(fits): "local:b"}
    # And before every removed one.
    old = was("local:old", tmp_path / "y" / "a" / "Artist - Song")
    assert paired(rows[1:], [old], [found(fits)], frozenset(there)) == {str(fits): "local:b"}


@pytest.mark.parametrize("backup", ["backup", "zbackup"])
def test_of_two_equal_endings_the_one_as_deep_as_before_fits(tmp_path: Path, backup: str) -> None:
    old = tmp_path / "D" / "songs" / "Artist - Song"
    library = tmp_path / "E" / "songs" / "Artist - Song"
    mirror = tmp_path / "E" / backup / "songs" / "Artist - Song"

    for rows, removed in (([], [was("local:a", old)]), ([listed("local:a", old)], [])):
        assert paired(rows, removed, [found(mirror), found(library)]) == {str(library): "local:a"}


async def test_a_library_moved_while_it_was_not_listed_keeps_its_ids(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """What a drive under another letter looks like: every song at another place."""
    before = tmp_path / "D"
    downloaded = make_song_dir(before, "Downloaded", title="Downloaded")
    await scan_song_directory(session, downloaded, source="usdb", source_song_id="77")
    make_song_dir(before, "Local", title="Local")
    await configure(session, before)
    await scan_library(session_factory)
    ids = {Path(place).name: song for place, song in (await ids_by_directory(session)).items()}

    after = tmp_path / "E" / "Songs"
    move(before, after)
    assert (await scan_library(session_factory)).removed == 2
    assert await remembered(session) == sorted(ids.values())
    await configure(session, after)
    with caplog.at_level("INFO"):
        result = await scan_library(session_factory)

    assert (result.added, result.removed, result.total) == (2, 0, 2)
    assert await ids_by_directory(session) == {str(after / name): ids[name] for name in ids}
    row = await session.get(Song, "usdb:77")
    assert row is not None
    assert (row.source, row.source_id) == ("usdb", "77")
    assert await remembered(session) == []
    assert "Songs back in the library with their history: 2" in caplog.text


async def test_a_song_back_in_its_place_is_as_the_files_say_and_as_old_as_it_was(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library, away = tmp_path / "songs", tmp_path / "away"
    for name in ("kept", "swapped"):
        make_song_dir(library, name, title=name, tags="#MP3:a.mp3\n", files=("a.mp3", "b.mp3"))
    await configure(session, library)
    await scan_library(session_factory)
    first_found = datetime(2024, 5, 1, tzinfo=UTC)
    for row in await songs_in_db(session):
        row.created_at, row.replay_gain_db, row.replay_gain_peak = first_found, -6.5, 0.9
    await session.commit()
    before = await ids_by_directory(session)

    move(library, away)
    await scan_library(session_factory)
    move(away, library)
    make_song_dir(library, "swapped", title="Edited", tags="#MP3:b.mp3\n")
    await scan_library(session_factory)

    assert await ids_by_directory(session) == before
    kept, swapped = await songs_in_db(session)
    assert [row.created_at.replace(tzinfo=UTC) for row in (kept, swapped)] == [first_found] * 2
    assert (kept.replay_gain_db, kept.replay_gain_peak) == (-6.5, 0.9)
    assert swapped.title == "Edited"
    assert (swapped.replay_gain_db, swapped.replay_gain_peak) == (None, None)


async def test_a_removed_copy_found_elsewhere_is_the_one_that_fits_best(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    first = make_song_dir(library / "A", "Artist - Song")
    second = make_song_dir(library / "B", "Artist - Song")
    await configure(session, library)
    await scan_library(session_factory)
    before = await ids_by_directory(session)

    move(library, tmp_path / "away")
    await scan_library(session_factory)
    elsewhere = tmp_path / "away" / "B"
    await configure(session, elsewhere)
    await scan_library(session_factory)
    new_place = str(elsewhere / "Artist - Song")
    assert await ids_by_directory(session) == {new_place: before[str(second)]}

    # The other one is still itself in its own place, and the third copy a new song.
    shutil.copytree(tmp_path / "away", library)
    await configure(session, library, additional=str(elsewhere))
    await scan_library(session_factory)
    after = await ids_by_directory(session)
    assert after[str(first)] == before[str(first)]
    assert after[new_place] == before[str(second)]
    assert after[str(second)] not in before.values()


@pytest.mark.parametrize("unplugged", [False, True])
async def test_a_backup_beside_the_moved_library_does_not_cost_the_history(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    unplugged: bool,
) -> None:
    """The new drive holds the library and a backup of it, and is the songs folder as a whole;
    with and without a start of Wingman in between."""
    old, drive = tmp_path / "D" / "songs", tmp_path / "E"
    make_song_dir(old, "Artist - Song")
    await configure(session, old)
    await scan_library(session_factory)
    (own,) = (await ids_by_directory(session)).values()

    move(old, drive / "songs")
    shutil.copytree(drive / "songs", drive / "backup")
    if unplugged:
        await scan_library(session_factory)
    await configure(session, drive)
    await scan_library(session_factory)

    after = await ids_by_directory(session)
    assert len(after) == 2
    assert after[str(drive / "songs" / "Artist - Song")] == own


async def test_a_copy_given_up_long_ago_does_not_block_the_song(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    a, b, c = (tmp_path / name for name in "ABC")
    make_song_dir(a, "Artist - Song")
    make_song_dir(b, "Artist - Song")
    await configure(session, a, additional=str(b))
    await scan_library(session_factory)
    own = (await ids_by_directory(session))[str(b / "Artist - Song")]
    shutil.rmtree(a)
    await configure(session, b)
    await scan_library(session_factory)

    move(b, c)
    await scan_library(session_factory)
    await configure(session, c)
    await scan_library(session_factory)

    assert await ids_by_directory(session) == {str(c / "Artist - Song"): own}


async def test_a_library_given_up_long_ago_does_not_take_the_folder_of_the_one_that_moves(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """Its folder happened to have the name the current library's folder gets now."""
    given_up, current, moved = (
        tmp_path / "D" / "songs",
        tmp_path / "E" / "karaoke",
        tmp_path / "F" / "songs",
    )
    make_song_dir(given_up, "Artist - Song")
    make_song_dir(current, "Artist - Song")
    await configure(session, given_up, additional=str(current))
    await scan_library(session_factory)
    own = (await ids_by_directory(session))[str(current / "Artist - Song")]
    shutil.rmtree(given_up)
    await configure(session, current)
    await scan_library(session_factory)

    move(current, moved)
    await configure(session, moved)
    await scan_library(session_factory)

    assert await ids_by_directory(session) == {str(moved / "Artist - Song"): own}


async def test_two_drives_with_the_same_songs_keep_their_own_histories(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """Plugged in one after the other: the drive that comes back has its own ids, and not those
    of the one that went away in the same moment."""
    d, e, away = tmp_path / "D", tmp_path / "E", tmp_path / "away"
    make_song_dir(d, "Artist - Song")
    make_song_dir(e, "Artist - Song")
    await configure(session, d, additional=str(e))
    await scan_library(session_factory)
    before = await ids_by_directory(session)
    own = str(d / "Artist - Song")

    move(d, away / "D")
    await scan_library(session_factory)
    move(e, away / "E")
    move(away / "D", d)
    await scan_library(session_factory)
    assert await ids_by_directory(session) == {own: before[own]}

    move(d, away / "D")
    await scan_library(session_factory)
    assert await remembered(session) == sorted(before.values())
    move(away / "D", d)
    move(away / "E", e)
    await scan_library(session_factory)
    assert await ids_by_directory(session) == before


async def test_a_copy_listed_before_the_original_goes_keeps_its_own_id(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """Not solved, and pinned as it is: the new drive added beside the old one, which is then
    taken out. Both were songs of their own by then, and ids are not merged. The history is
    not gone: it is back with the original."""
    a, b = tmp_path / "A", tmp_path / "B"
    original = make_song_dir(a, "Artist - Song")
    await configure(session, a)
    await scan_library(session_factory)
    (own,) = (await ids_by_directory(session)).values()
    copy = make_song_dir(b, "Artist - Song")
    await configure(session, a, additional=str(b))
    await scan_library(session_factory)

    await configure(session, b)
    await scan_library(session_factory)
    ((place, other),) = (await ids_by_directory(session)).items()
    assert place == str(copy) and other != own
    assert await remembered(session) == [own]

    await configure(session, a, additional=str(b))
    await scan_library(session_factory)
    assert await ids_by_directory(session) == {str(original): own, str(copy): other}


async def test_a_txt_renamed_in_its_folder_while_it_was_away_is_the_same_song(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    song = make_song_dir(library, "Artist - Song")
    await configure(session, library)
    await scan_library(session_factory)
    before = await ids_by_directory(session)

    move(library, tmp_path / "away")
    await scan_library(session_factory)
    move(tmp_path / "away", library)
    (song / "Artist - Song.txt").rename(song / "song.txt")
    await scan_library(session_factory)

    assert await ids_by_directory(session) == before


@pytest.mark.skipif(sys.platform != "win32", reason="the file system tells the cases apart")
@pytest.mark.parametrize("removed", [False, True])
async def test_a_library_renamed_in_case_alone_keeps_both_copies_of_a_song(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    removed: bool,
) -> None:
    old, new = tmp_path / "songs", tmp_path / "SONGS"
    for genre in ("Pop", "Rock"):
        make_song_dir(old / genre, "Artist - Song")
    await configure(session, old)
    await scan_library(session_factory)
    before = await ids_by_directory(session)
    if removed:
        await configure(session, None)
        await scan_library(session_factory)

    old.rename(new)
    await configure(session, new)
    await scan_library(session_factory)

    after = await ids_by_directory(session)
    assert after == {
        str(new / genre / "Artist - Song"): before[str(old / genre / "Artist - Song")]
        for genre in ("Pop", "Rock")
    }


async def test_two_copies_listed_together_do_not_share_an_id(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """The song's own place has the id, and the copy is a new song."""
    library = tmp_path / "songs"
    original = make_song_dir(library, "Artist - Song")
    await configure(session, library)
    await scan_library(session_factory)
    before = await ids_by_directory(session)
    await configure(session, None)
    await scan_library(session_factory)

    copy = make_song_dir(tmp_path / "copy", "Artist - Song")
    await configure(session, copy.parent, additional=str(library))
    await scan_library(session_factory)

    after = await ids_by_directory(session)
    assert after[str(original)] == before[str(original)]
    assert after[str(copy)] != before[str(original)]


async def test_a_song_renamed_and_moved_while_it_was_away_is_a_new_song(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    library = tmp_path / "songs"
    song = make_song_dir(library, "Artist - Song")
    await configure(session, library)
    await scan_library(session_factory)
    before = await ids_by_directory(session)
    move(song, tmp_path / "away")
    await scan_library(session_factory)

    move(tmp_path / "away", library / "Renamed")
    await scan_library(session_factory)

    assert not set(before.values()) & set((await ids_by_directory(session)).values())
    assert await remembered(session) == list(before.values())


async def test_a_song_back_in_its_place_comes_before_one_that_moved_there(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """What tells a move cannot tell it from a drive that came back while the other one went,
    and the place is the better evidence. The other history is remembered, not dropped."""
    place = tmp_path / "songs" / "Artist - Song"
    make_song_dir(place.parent, place.name)
    await configure(session, place.parent)
    await scan_library(session_factory)
    (removed,) = (await ids_by_directory(session)).values()
    shutil.rmtree(place)
    await scan_library(session_factory)
    # Listed under an id of its own: another place, and another song file name until it moves.
    other = make_song_dir(tmp_path / "songs" / "B", place.name)
    (other / "Artist - Song.txt").rename(other / "other.txt")
    await scan_library(session_factory)
    (listed,) = (await ids_by_directory(session)).values()
    assert listed != removed
    (other / "other.txt").rename(other / "Artist - Song.txt")
    await scan_library(session_factory)
    assert await remembered(session) == [removed]

    move(other, place)
    await scan_library(session_factory)
    assert await ids_by_directory(session) == {str(place): removed}
    assert await remembered(session) == [listed]


async def test_an_id_in_use_again_is_not_given_back(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """The song was downloaded again while its first folder was away: the new one is
    `usdb:77` now, with the history, and the old folder is another song."""
    old, new = tmp_path / "old", tmp_path / "new"
    first = make_song_dir(old, "Artist - Song")
    await scan_song_directory(session, first, source="usdb", source_song_id="77")
    await configure(session, new, additional=str(old))
    move(old, tmp_path / "away")
    await scan_library(session_factory)
    assert await remembered(session) == ["usdb:77"]

    again = make_song_dir(new, "Artist - Song")
    await scan_song_directory(session, again, source="usdb", source_song_id="77")
    assert await remembered(session) == []

    move(tmp_path / "away", old)
    await scan_library(session_factory)
    ids = await ids_by_directory(session)
    assert ids[str(again)] == "usdb:77"
    assert ids[str(first)].startswith("local:")


async def test_a_remembered_id_a_row_holds_is_dropped_by_the_next_scan(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """Whatever put the row there without dropping it."""
    library = tmp_path / "songs"
    song = make_song_dir(library, "Artist - Song")
    await scan_song_directory(session, song, source="usdb", source_song_id="77")
    back = make_song_dir(library, "Back")
    session.add(was("usdb:77", back, "Back.txt"))
    await session.commit()
    await configure(session, library)

    await scan_library(session_factory)

    ids = await ids_by_directory(session)
    assert ids[str(song)] == "usdb:77"
    assert ids[str(back)].startswith("local:")
    assert await remembered(session) == []


async def test_an_id_given_back_is_not_handed_to_another_folder_of_the_same_scan(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """`Another` comes first in the walk and its `wingman.json` names the same USDB song."""
    library = tmp_path / "songs"
    song = make_song_dir(library, "Song")
    await scan_song_directory(session, song, source="usdb", source_song_id="77")
    await configure(session, library)
    move(library, tmp_path / "away")
    await scan_library(session_factory)
    move(tmp_path / "away", library)
    another = make_song_dir(library, "Another", title="Another", wingman_json={"usdb_id": 77})

    await scan_library(session_factory)

    ids = await ids_by_directory(session)
    assert ids[str(song)] == "usdb:77"
    assert ids[str(another)].startswith("local:")


@pytest.mark.parametrize("rescan_alone", [False, True])
@pytest.mark.parametrize("connected", [True, False])
@pytest.mark.parametrize("folders_of_it", [("Pop",), ("Pop", "Party")])
async def test_a_library_copied_to_a_new_drive_takes_its_history_along(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    folders_of_it: tuple[str, ...],
    connected: bool,
    rescan_alone: bool,
) -> None:
    """The songs folder is set to the copy, with the old drive still there or not, and a song in
    one or in two folders of the library: each copy follows its own."""
    old, new = tmp_path / "D" / "songs", tmp_path / "E" / "songs"
    for folder in folders_of_it:
        make_song_dir(old / folder, "Artist - Song")
    await configure(session, old)
    await scan_library(session_factory)
    before = await ids_by_directory(session)

    shutil.copytree(old, new)
    if not connected:
        move(old.parent, tmp_path / "away")
    await configure(session, new)
    if not rescan_alone:
        await scanner._scan(session_factory, remove=False)
    await scan_library(session_factory)

    assert await ids_by_directory(session) == {
        str(new / folder / "Artist - Song"): before[str(old / folder / "Artist - Song")]
        for folder in folders_of_it
    }


@pytest.mark.parametrize("rescan_alone", [False, True])
async def test_a_library_copied_away_from_its_listed_backup_keeps_its_history(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    rescan_alone: bool,
) -> None:
    """The whole old drive was the songs folder, and it stays connected; unplugged later, it
    takes nothing away."""
    drive, new = tmp_path / "D", tmp_path / "E" / "songs"
    make_song_dir(drive / "songs", "Artist - Song")
    make_song_dir(drive / "backup", "Artist - Song")
    await configure(session, drive)
    await scan_library(session_factory)
    own = (await ids_by_directory(session))[str(drive / "songs" / "Artist - Song")]

    shutil.copytree(drive / "songs", new)
    await configure(session, new)
    if not rescan_alone:
        await scanner._scan(session_factory, remove=False)
    await scan_library(session_factory)
    assert await ids_by_directory(session) == {str(new / "Artist - Song"): own}

    move(drive, tmp_path / "away")
    await scan_library(session_factory)
    assert await ids_by_directory(session) == {str(new / "Artist - Song"): own}


async def test_a_listed_song_moved_to_a_place_with_a_history_gets_that_one(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
) -> None:
    """Pinned as it is. The disk looks the same as with two drives used in turn, where the place
    is right. The song's own history is remembered, and is back at its last place."""
    pop, party = (tmp_path / "songs" / name / "Artist - Song" for name in ("Pop", "Party"))
    make_song_dir(pop.parent, pop.name)
    make_song_dir(party.parent, party.name)
    await configure(session, tmp_path / "songs")
    await scan_library(session_factory)
    before = await ids_by_directory(session)
    shutil.rmtree(party)
    await scan_library(session_factory)

    move(pop, party)
    await scan_library(session_factory)
    assert await ids_by_directory(session) == {str(party): before[str(party)]}
    assert await remembered(session) == [before[str(pop)]]

    move(party, pop)
    await scan_library(session_factory)
    assert await ids_by_directory(session) == {str(pop): before[str(pop)]}


@pytest.mark.parametrize("removed", [False, True])
async def test_a_renamed_folder_keeps_the_id_written_in_it(
    session: AsyncSession,
    session_factory: async_sessionmaker[AsyncSession],
    tmp_path: Path,
    removed: bool,
) -> None:
    """The old app's `wingman.json` still says which song it is, whether the song was listed
    until now or had left the library."""
    library = tmp_path / "songs"
    song = make_song_dir(library, "Artist - Song", wingman_json={"usdb_id": 5})
    await configure(session, library)
    await scan_library(session_factory)
    first_found = datetime(2024, 5, 1, tzinfo=UTC)
    (row,) = await songs_in_db(session)
    assert row.id == "usdb:5"
    row.created_at = first_found
    await session.commit()
    if removed:
        move(song, tmp_path / "away")
        await scan_library(session_factory)
        move(tmp_path / "away", song)

    renamed = library / "Artist - Song (new)"
    song.rename(renamed)
    await scan_library(session_factory)

    assert await ids_by_directory(session) == {str(renamed): "usdb:5"}
    (row,) = await songs_in_db(session)
    assert row.created_at.replace(tzinfo=UTC) == first_found
    assert await remembered(session) == []


def test_an_id_written_in_two_folders_goes_to_one_of_them(tmp_path: Path) -> None:
    rows = [listed("usdb:5", tmp_path / "old")]
    new = [replace(found(tmp_path / name), usdb_id=5) for name in "ba"]

    known = scanner._by_written_id(rows, [was("usdb:6", tmp_path / "older")], new)

    assert {place: song.id for place, song in known.items()} == {str(tmp_path / "a"): "usdb:5"}
