import asyncio
import os
import shutil
import sys
from collections.abc import AsyncIterator
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Literal

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from conftest import make_link
from ultrastar_wingman.achievements import service as achievements
from ultrastar_wingman.achievements.model import Achievement, PlayerAchievement
from ultrastar_wingman.comments.model import SongComment
from ultrastar_wingman.db import Base
from ultrastar_wingman.karaoke import service as karaoke
from ultrastar_wingman.karaoke.model import KaraokeSession, Score, Sing
from ultrastar_wingman.karaoke.schema import CurrentSing
from ultrastar_wingman.library.model import Favorite, Playlist, PlaylistEntry, Wish
from ultrastar_wingman.players.model import Player
from ultrastar_wingman.settings import SettingsService
from ultrastar_wingman.songs import folders, scanner, service
from ultrastar_wingman.songs.model import RemovedSong, Song
from ultrastar_wingman.songs.schema import read_song
from ultrastar_wingman.tags.model import BROKEN_TAG_ID, SongTag

# Smallest possible real image, so the content type comes from a genuine file.
PNG = bytes.fromhex(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4"
    "890000000a49444154789c63000100000500010d0a2db40000000049454e44ae426082"
)


def make_song(identifier: str, artist: str, title: str, **columns: object) -> Song:
    return Song(
        id=identifier,
        source=identifier.split(":")[0],
        source_id=None,
        title=title,
        artist=artist,
        fingerprint=f"{artist}|{title}".lower(),
        directory=f"/library/{identifier}",
        txt_file=f"/library/{identifier}/song.txt",
        **columns,
    )


@pytest.fixture
async def library(session: AsyncSession, tmp_path: Path) -> AsyncIterator[Path]:
    cover = tmp_path / "cover.png"
    cover.write_bytes(PNG)
    audio = tmp_path / "song.mp3"
    audio.write_bytes(b"not really mpeg frames, but a real file")
    session.add_all(
        [
            make_song(
                "usdb:1234",
                "Mark Ronson",
                "Uptown Funk",
                cover_file=str(cover),
                audio_file=str(audio),
                video_file="/library/usdb:1234/clip.mp4",
                duration_seconds=270,
                language="English",
                genre="Funk",
                year=2014,
                edition="Party",
                creator="someone",
                is_duet=True,
                duet_singer_1="Mark",
                duet_singer_2="Bruno",
            ),
            make_song("local:aaaa", "abba", "Mamma Mia"),
            make_song("local:bbbb", "ABBA", "Dancing Queen"),
            make_song(
                "local:cccc",
                "Zappa",
                "Bobby Brown",
                cover_file="/library/gone.jpg",
                audio_file="/library/gone.mp3",
            ),
        ]
    )
    await session.commit()
    yield tmp_path


async def test_list_songs_is_sorted_by_artist_and_title(client: AsyncClient, library: Path) -> None:
    response = await client.get("/api/v1/songs")

    assert response.status_code == 200
    # Case-insensitive: "abba" and "ABBA" belong together, not around "Mark Ronson".
    assert [(song["artist"], song["title"]) for song in response.json()["songs"]] == [
        ("ABBA", "Dancing Queen"),
        ("abba", "Mamma Mia"),
        ("Mark Ronson", "Uptown Funk"),
        ("Zappa", "Bobby Brown"),
    ]


async def test_song_detail_carries_the_full_contract(client: AsyncClient, library: Path) -> None:
    response = await client.get("/api/v1/songs/usdb:1234")

    assert response.status_code == 200
    body = response.json()
    # When the row was inserted, so not a constant: an aware UTC timestamp, so the client
    # parses every one of them as the same instant whatever zone the device is in.
    created_at = datetime.fromisoformat(body.pop("created_at"))
    assert created_at.utcoffset() is not None
    assert created_at.utcoffset() == UTC.utcoffset(None)
    assert body == {
        "id": "usdb:1234",
        "source": "usdb",
        "title": "Uptown Funk",
        "artist": "Mark Ronson",
        "duration_seconds": 270,
        "has_video": True,
        "is_duet": True,
        "language": "English",
        "genre": "Funk",
        "year": 2014,
        "edition": "Party",
        "creator": "someone",
        "duet_singer_1": "Mark",
        "duet_singer_2": "Bruno",
    }


async def test_a_song_without_a_video_says_so(client: AsyncClient, library: Path) -> None:
    response = await client.get("/api/v1/songs/local:aaaa")
    assert response.status_code == 200
    assert response.json()["has_video"] is False
    assert response.json()["duration_seconds"] is None


async def test_every_listed_song_carries_the_facet_fields(
    client: AsyncClient, library: Path
) -> None:
    """The built-in facets are computed on the client, over the list it already has — so
    `is_duet` rides on every row of the listing, not only on the detail, exactly like
    `has_video` and the three metadata values beside it."""
    response = await client.get("/api/v1/songs")

    assert response.status_code == 200
    by_id = {song["id"]: song for song in response.json()["songs"]}
    assert by_id["usdb:1234"]["is_duet"] is True
    # The column is NOT NULL with a default of 0: a song the parser said nothing about
    # reads "not a duet", never null — there is no third answer to filter for.
    assert by_id["local:aaaa"]["is_duet"] is False
    for song in by_id.values():
        assert set(song) >= {"is_duet", "has_video", "genre", "language", "edition", "year"}


async def test_every_listed_song_says_when_the_library_found_it(
    client: AsyncClient, session: AsyncSession
) -> None:
    """The song list's *Recently added* order is sorted on the client, over the listing, so
    the row's first-seen time rides on every song of it."""
    session.add_all(
        [
            make_song(
                "local:old", "Toto", "Africa", created_at=datetime(2026, 1, 2, 20, 0, tzinfo=UTC)
            ),
            make_song(
                "local:new", "ABBA", "Waterloo", created_at=datetime(2026, 10, 1, 9, 30, tzinfo=UTC)
            ),
        ]
    )
    await session.commit()

    response = await client.get("/api/v1/songs")

    assert response.status_code == 200
    by_id = {
        song["id"]: datetime.fromisoformat(song["created_at"]) for song in response.json()["songs"]
    }
    assert by_id == {
        "local:old": datetime(2026, 1, 2, 20, 0, tzinfo=UTC),
        "local:new": datetime(2026, 10, 1, 9, 30, tzinfo=UTC),
    }


async def test_unknown_song_is_404(client: AsyncClient, library: Path) -> None:
    assert (await client.get("/api/v1/songs/local:nope")).status_code == 404
    assert (await client.get("/api/v1/songs/local:nope/cover")).status_code == 404


async def test_cover_is_served_with_its_content_type(client: AsyncClient, library: Path) -> None:
    response = await client.get("/api/v1/songs/usdb:1234/cover")

    assert response.status_code == 200
    assert response.headers["content-type"] == "image/png"
    assert response.content == PNG


async def test_a_missing_cover_file_is_404(client: AsyncClient, library: Path) -> None:
    # No cover tag at all, and a cover that vanished from disk.
    assert (await client.get("/api/v1/songs/local:aaaa/cover")).status_code == 404
    assert (await client.get("/api/v1/songs/local:cccc/cover")).status_code == 404


async def test_audio_is_served_with_its_content_type(client: AsyncClient, library: Path) -> None:
    response = await client.get("/api/v1/songs/usdb:1234/audio")

    assert response.status_code == 200
    assert response.headers["content-type"] == "audio/mpeg"


async def test_a_missing_audio_file_is_404(client: AsyncClient, library: Path) -> None:
    # No audio tag at all, and an audio file that vanished from disk.
    assert (await client.get("/api/v1/songs/local:aaaa/audio")).status_code == 404
    assert (await client.get("/api/v1/songs/local:cccc/audio")).status_code == 404


async def test_rescan_starts_a_scan(client: AsyncClient) -> None:
    # The startup scan is cancelled first so this test does not race with it.
    await scanner.stop_scan()

    response = await client.post("/api/v1/songs/rescan")

    assert response.status_code == 202
    assert response.json() == {"status": "started"}
    await scanner.stop_scan()


async def test_a_second_rescan_while_one_runs_is_409(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch
) -> None:
    await scanner.stop_scan()
    running = asyncio.Event()

    async def blocked(session_factory: async_sessionmaker[AsyncSession]) -> scanner.ScanResult:
        await running.wait()
        return scanner.ScanResult(added=0, removed=0, updated=0, total=0)

    monkeypatch.setattr(scanner, "scan_library", blocked)
    started = await client.post("/api/v1/songs/rescan")
    assert started.status_code == 202

    second = await client.post("/api/v1/songs/rescan")

    assert second.status_code == 409
    assert second.json() == {"status": "running"}
    running.set()
    await scanner.stop_scan()


async def test_the_startup_scan_survives_unset_directories(client: AsyncClient) -> None:
    # Nothing configured: the lifespan must come up and the library stay empty.
    response = await client.get("/api/v1/songs")
    assert response.status_code == 200
    assert response.json() == {"songs": []}


# A real library file: CRLF endings, a header the parser knows nothing about, a genre that
# is spelled wrong and a body. Everything but the headers named in a request has to come out
# of an edit exactly as it went in.
EDITABLE_TXT = (
    "#TITLE:Uptown Funk\r\n"
    "#ARTIST:Mark Ronson\r\n"
    "#MP3:song.mp3\r\n"
    "#BPM:230\r\n"
    "#GENRE:Fonk\r\n"
    "#YEAR:2014\r\n"
    "#UNKNOWN_TAG:whatever\r\n"
    ": 0 4 0 Doh\r\n"
    "- 10\r\n"
    "E\r\n"
)

# What the editor was opened on — the song as `SongRead` hands it over.
OPENED_ON: dict[str, object] = {
    "title": "Uptown Funk",
    "artist": "Mark Ronson",
    "language": None,
    "genre": "Fonk",
    "year": 2014,
    "edition": None,
}


def an_edit(**changed: object) -> dict[str, object]:
    """A PATCH body: the values the form was filled with, over the ones it was opened on."""
    return {"values": {**OPENED_ON, **changed}, "expected": dict(OPENED_ON)}


def txt_bytes(path: Path) -> bytes:
    """Reading one small file, like `on_disk` above — a blocking call ASYNC240 is right
    about in general and wrong about here."""
    return path.read_bytes()


def write_txt(path: Path, text: str, encoding: str = "utf-8") -> None:
    # `write_text` would translate the line endings on Windows; a fixture about CRLF must
    # put down the bytes it says it does.
    path.write_bytes(text.encode(encoding))


def write_raw(path: Path, data: bytes) -> None:
    path.write_bytes(data)


def remove(path: Path) -> None:
    path.unlink()


@pytest.fixture
async def editable(session: AsyncSession, tmp_path: Path) -> Path:
    """One song whose txt really is on disk: an edit that only wrote the row would be undone
    by the next scan, so there is nothing to test without the file."""
    directory = tmp_path / "library" / "Mark Ronson - Uptown Funk"
    directory.mkdir(parents=True)
    txt = directory / "song.txt"
    write_txt(txt, EDITABLE_TXT)
    song = make_song("usdb:1234", "Mark Ronson", "Uptown Funk", genre="Fonk", year=2014)
    song.directory = str(directory)
    song.txt_file = str(txt)
    session.add(song)
    await session.commit()
    return txt


async def test_editing_a_song_writes_the_file_and_answers_with_the_song(
    client: AsyncClient, editable: Path, broadcast_events: list[dict[str, object]]
) -> None:
    response = await client.patch(
        "/api/v1/songs/usdb:1234", json=an_edit(genre="Funk", language="English", year=2015)
    )

    assert response.status_code == 200
    assert response.json()["genre"] == "Funk"
    assert response.json()["language"] == "English"
    text = txt_bytes(editable).decode()
    assert "#GENRE:Funk\r\n" in text
    assert "#YEAR:2015\r\n" in text
    # A header the song did not have is added to the header block, not to the end.
    assert "#LANGUAGE:English\r\n" in text
    assert text.index("#LANGUAGE") < text.index(": 0 4 0 Doh")
    # And the row the listing reads from says the same thing.
    assert (await client.get("/api/v1/songs/usdb:1234")).json()["year"] == 2015
    updates = [event for event in broadcast_events if event["event"] == "songs.updated"]
    assert updates == [{"event": "songs.updated"}]


async def test_an_edit_leaves_every_byte_it_was_not_asked_about(
    client: AsyncClient, editable: Path
) -> None:
    """The file belongs to USDX, not to Wingman: the notes, the BPM, the tag nobody parses
    and the CRLF endings are none of the editor's business."""
    before = txt_bytes(editable)

    assert (await client.patch("/api/v1/songs/usdb:1234", json=an_edit(genre="Funk"))).status_code

    after = txt_bytes(editable)
    assert after.replace(b"#GENRE:Funk", b"#GENRE:Fonk") == before


async def test_an_emptied_value_takes_its_header_out_of_the_file(
    client: AsyncClient, editable: Path
) -> None:
    response = await client.patch("/api/v1/songs/usdb:1234", json=an_edit(genre=None, year=None))

    assert response.status_code == 200
    assert response.json()["genre"] is None
    text = txt_bytes(editable).decode()
    # "no genre" in a txt is no `#GENRE` header at all, not an empty one.
    assert "#GENRE" not in text
    assert "#YEAR" not in text


async def test_the_editor_cannot_write_back_the_word_that_means_no_genre(
    client: AsyncClient, editable: Path
) -> None:
    """`None` typed into the genre box empties the header, exactly as clearing it does.

    The parser reads `#GENRE:None` as no genre (`songs.txt.no_value`, USDB's own way of
    writing an empty header), so a save that wrote the word back would give a row the next
    scan disagrees with — a song that never settles.
    """
    response = await client.patch(
        "/api/v1/songs/usdb:1234", json=an_edit(genre="None", edition="none")
    )

    assert response.status_code == 200
    assert response.json()["genre"] is None
    assert response.json()["edition"] is None
    text = txt_bytes(editable).decode()
    assert "#GENRE" not in text
    assert "#EDITION" not in text


async def test_an_edit_survives_the_next_scan(
    client: AsyncClient, editable: Path, session: AsyncSession
) -> None:
    """The whole reason the file is written and not only the row. The scan re-parses the txt
    and copies it over the row, so an edit that reached the file is what it finds — and the
    song keeps its id, and with it everything hanging off that id."""
    tagged = SongTag(tag_id=BROKEN_TAG_ID, song_id="usdb:1234")
    session.add_all([tagged, Favorite(user_id="u-1", song_id="usdb:1234")])
    await session.commit()
    assert (
        await client.patch("/api/v1/songs/usdb:1234", json=an_edit(title="Uptown Funky"))
    ).status_code == 200

    await scanner.scan_song_directory(session, editable.parent)

    song = await client.get("/api/v1/songs/usdb:1234")
    assert song.status_code == 200
    assert song.json()["title"] == "Uptown Funky"
    assert await _count(session, SongTag) == 1
    assert await _count(session, Favorite) == 1


async def test_an_edit_moves_the_fingerprint_with_the_artist(
    client: AsyncClient, editable: Path, session: AsyncSession
) -> None:
    """The fingerprint is "the same song from another source" and is derived from the artist
    and the title — never a key, but it has to keep up with what it describes."""
    assert (
        await client.patch(
            "/api/v1/songs/usdb:1234", json=an_edit(artist="Mark Ronson feat. Bruno Mars")
        )
    ).status_code == 200

    session.expire_all()
    song = await session.get(Song, "usdb:1234")
    assert song is not None
    assert song.fingerprint == "brunomars&markronson|uptownfunk"


async def test_a_file_that_moved_on_is_not_overwritten(client: AsyncClient, editable: Path) -> None:
    """The song was downloaded again (or hand-edited) between opening the editor and saving
    it. The values in the form are older than the file, so the save is refused rather than
    put over the new ones."""
    write_txt(editable, EDITABLE_TXT.replace("#GENRE:Fonk", "#GENRE:Funk"))

    response = await client.patch("/api/v1/songs/usdb:1234", json=an_edit(year=2015))

    assert response.status_code == 409
    assert response.json() == {"detail": "song_file_changed"}
    # Nothing was written: the download's genre is still there and the year is untouched.
    text = txt_bytes(editable).decode()
    assert "#GENRE:Funk\r\n" in text
    assert "#YEAR:2014\r\n" in text


async def test_a_change_to_the_body_alone_is_not_a_conflict(
    client: AsyncClient, editable: Path
) -> None:
    """Somebody re-timed the lyrics. The editor never touches the body, so there is nothing
    to lose — refusing here would make an edit impossible on a library anybody works on."""
    write_txt(editable, EDITABLE_TXT.replace(": 0 4 0 Doh", ": 0 8 0 Doh"))

    response = await client.patch("/api/v1/songs/usdb:1234", json=an_edit(genre="Funk"))

    assert response.status_code == 200
    text = txt_bytes(editable).decode()
    assert ": 0 8 0 Doh\r\n" in text
    assert "#GENRE:Funk\r\n" in text


async def test_an_edit_of_a_song_whose_txt_is_gone_is_refused(
    client: AsyncClient, editable: Path
) -> None:
    remove(editable)

    response = await client.patch("/api/v1/songs/usdb:1234", json=an_edit(genre="Funk"))

    assert response.status_code == 409
    assert response.json() == {"detail": "song_txt_missing"}


async def test_a_txt_that_cannot_be_rewritten_safely_is_refused(
    client: AsyncClient, editable: Path
) -> None:
    """A UTF-8 BOM in front of a byte that is not UTF-8. The song is readable enough to be
    in the library, and rewriting it would change the bytes nobody could read."""
    write_raw(editable, b"\xef\xbb\xbf" + EDITABLE_TXT.encode().replace(b"Doh", b"\xffoh"))

    response = await client.patch("/api/v1/songs/usdb:1234", json=an_edit(genre="Funk"))

    assert response.status_code == 409
    assert response.json() == {"detail": "song_txt_unreadable"}


async def test_a_value_the_files_encoding_cannot_spell_is_refused(
    client: AsyncClient, editable: Path
) -> None:
    """Transcoding the file would rewrite every byte in it, so the value loses instead."""
    german = EDITABLE_TXT.replace("Uptown Funk", "Über den Wolken").replace(
        "Mark Ronson", "Reinhard Mey"
    )
    write_txt(editable, german, "cp1252")
    opened = {**OPENED_ON, "title": "Über den Wolken", "artist": "Reinhard Mey"}

    response = await client.patch(
        "/api/v1/songs/usdb:1234",
        json={"values": {**opened, "title": "上を向いて歩こう"}, "expected": opened},
    )

    assert response.status_code == 422
    assert response.json() == {"detail": "value_not_encodable"}
    assert txt_bytes(editable) == german.encode("cp1252")


@pytest.mark.parametrize("field", ["title", "artist"])
async def test_a_song_without_a_title_or_an_artist_is_refused(
    client: AsyncClient, editable: Path, field: str
) -> None:
    response = await client.patch("/api/v1/songs/usdb:1234", json=an_edit(**{field: "   "}))

    assert response.status_code == 422
    assert txt_bytes(editable) == EDITABLE_TXT.encode()


@pytest.mark.parametrize("separator", ["\r\n", "\n", "\x0b", "\u2028"])
async def test_a_value_with_a_line_break_cannot_write_itself_into_the_file(
    client: AsyncClient, editable: Path, separator: str
) -> None:
    """A header is one line: a title carrying a line break would put whatever follows it
    into the file as another header, or as a note line in the middle of the tags. Every
    break Python's own `splitlines` knows counts, because that is what reads the file back
    — a value that survives the write only to split on the next read is the same hole."""
    response = await client.patch(
        "/api/v1/songs/usdb:1234",
        json=an_edit(title=f"Uptown Funk{separator}#VIDEO:hack.mp4"),
    )

    assert response.status_code == 422
    assert txt_bytes(editable) == EDITABLE_TXT.encode()


async def test_a_year_the_editor_would_not_write_can_still_be_corrected(
    client: AsyncClient, editable: Path
) -> None:
    """A library really does hold `#YEAR:20144`, and that song is exactly the one somebody
    opens the editor for. The values the editor was *opened on* are therefore not bounded —
    bounding both halves would refuse the request before it ever reached the file."""
    write_txt(editable, EDITABLE_TXT.replace("#YEAR:2014", "#YEAR:20144"))
    opened = {**OPENED_ON, "year": 20144}

    response = await client.patch(
        "/api/v1/songs/usdb:1234", json={"values": {**opened, "year": 2014}, "expected": opened}
    )

    assert response.status_code == 200
    assert response.json()["year"] == 2014
    assert "#YEAR:2014\r\n" in txt_bytes(editable).decode()


@pytest.mark.parametrize("year", [-1, 10000])
async def test_a_year_outside_the_four_digits_is_not_written(
    client: AsyncClient, editable: Path, year: int
) -> None:
    """The other half of the bound: what goes *into* the file is a four-digit year."""
    response = await client.patch("/api/v1/songs/usdb:1234", json=an_edit(year=year))

    assert response.status_code == 422
    assert txt_bytes(editable) == EDITABLE_TXT.encode()


async def test_editing_an_unknown_song_is_404(client: AsyncClient, library: Path) -> None:
    assert (
        await client.patch("/api/v1/songs/local:nope", json=an_edit(genre="Funk"))
    ).status_code == 404


@pytest.fixture
async def deletable(session: AsyncSession, tmp_path: Path) -> Path:
    """One song whose directory really is on disk, files and all — deleting it has to take
    the folder with the row, so a fake path would prove nothing. Its library is the songs
    folder: files are only taken from a folder the library still leads to."""
    directory = tmp_path / "library" / "Queen - Bohemian Rhapsody"
    directory.mkdir(parents=True)
    (directory / "song.txt").write_text(
        "#TITLE:Bohemian Rhapsody\n#ARTIST:Queen\n", encoding="utf-8"
    )
    (directory / "cover.jpg").write_bytes(PNG)
    song = make_song("usdb:9", "Queen", "Bohemian Rhapsody")
    song.directory = str(directory)
    song.txt_file = str(directory / "song.txt")
    session.add(song)
    await session.commit()
    # Not through the API, whose scan nothing here waits for.
    await SettingsService(session).set("songs.directory", str(directory.parent))
    return directory


def on_disk(path: Path) -> bool:
    """Whether the folder is still there. A bare `path.is_dir()` inside an async test body
    trips ASYNC240, whose point is not blocking a real event loop — which one stat of a
    `tmp_path` directory does not."""
    return path.is_dir()


def file_on_disk(path: Path) -> bool:
    """`on_disk` for a file."""
    return path.is_file()


async def _count(session: AsyncSession, table: type[Base]) -> int:
    """How many rows the table holds right now — never through the identity map, which
    still remembers what the app's own session deleted."""
    session.expire_all()
    return await session.scalar(select(func.count()).select_from(table)) or 0


def _playing(song: Song) -> CurrentSing:
    return CurrentSing(
        sing_id="sing-1", song=read_song(song), started_at=datetime.now(UTC), slots=[]
    )


async def test_deleting_a_song_takes_its_row_and_its_folder(
    client: AsyncClient, deletable: Path, broadcast_events: list[dict[str, object]]
) -> None:
    response = await client.delete("/api/v1/songs/usdb:9")

    assert response.status_code == 204
    # The whole folder, not only the txt: a leftover directory is what the next startup
    # scan would import again.
    assert not on_disk(deletable)
    assert (await client.get("/api/v1/songs/usdb:9")).status_code == 404
    assert (await client.get("/api/v1/songs")).json() == {"songs": []}
    # Every other phone in the room hears about it.
    assert {"event": "songs.deleted", "song_id": "usdb:9"} in broadcast_events


async def test_deleting_an_unknown_song_is_404(client: AsyncClient, library: Path) -> None:
    assert (await client.delete("/api/v1/songs/local:nope")).status_code == 404


async def test_deleting_a_song_whose_files_are_already_gone_still_works(
    client: AsyncClient, deletable: Path
) -> None:
    """A row pointing at a folder somebody removed by hand is exactly what this endpoint
    has to be able to clean up."""
    shutil.rmtree(deletable)

    assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 204
    assert (await client.get("/api/v1/songs/usdb:9")).status_code == 404


async def test_deleting_a_song_keeps_what_people_did_with_it(
    client: AsyncClient, deletable: Path, session: AsyncSession
) -> None:
    """A score, a tag, a comment, a favorite and a playlist entry are about the *song*, not
    about the file: they stay, so a `usdb:9` downloaded again finds its history. Only the
    wishes go — a wish is "somebody should sing this tonight", and nobody can any more."""
    karaoke_session = KaraokeSession()
    session.add(karaoke_session)
    await session.flush()
    # Read out before the counts below expire the identity map: a lazy refresh of an
    # expired attribute is synchronous IO, which an async session cannot do.
    session_id = karaoke_session.id
    sing = Sing(song_id="usdb:9", session_id=session_id)
    session.add(sing)
    await session.flush()
    session.add_all(
        [
            Score(sing_id=sing.id, player_id=None, player_name="Alice", score=9000),
            SongTag(tag_id=BROKEN_TAG_ID, song_id="usdb:9"),
            SongComment(song_id="usdb:9", user_id="u-1", body="One for the birthday guest"),
            Favorite(user_id="u-1", song_id="usdb:9"),
            Wish(song_id="usdb:9", guest_id="g-1"),
            Playlist(id="p-1", name="Party", owner_user_id="u-1", is_global=True),
            PlaylistEntry(playlist_id="p-1", song_id="usdb:9", position=0),
        ]
    )
    await session.commit()

    assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 204

    assert await _count(session, Sing) == 1
    assert await _count(session, Score) == 1
    assert await _count(session, SongTag) == 1
    assert await _count(session, SongComment) == 1
    assert await _count(session, Favorite) == 1
    assert await _count(session, PlaylistEntry) == 1
    assert await _count(session, Wish) == 0
    # And nothing that lists them trips over the song that is no longer there.
    assert (await client.get("/api/v1/wishlist")).json() == {"wishes": []}
    assert (await client.get("/api/v1/playlists/p-1")).json()["entries"] == []
    # The `song_tags` row is still there; the listing joins `songs` and skips the orphan.
    assignments = (await client.get("/api/v1/tags/assignments")).json()["assignments"]
    assert [row["song_ids"] for row in assignments] == [[]]
    # The score still counts in the party it was sung at; it simply has no song to name.
    scores = await client.get(f"/api/v1/stats/sessions/{session_id}/scores")
    assert scores.status_code == 200
    assert [(row["player_name"], row["song"]) for row in scores.json()["scores"]] == [
        ("Alice", None)
    ]


async def test_the_song_that_is_playing_cannot_be_deleted(
    client: AsyncClient, deletable: Path, session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    song = await session.get(Song, "usdb:9")
    assert song is not None
    monkeypatch.setattr(karaoke, "current_sing", lambda: _playing(song))

    response = await client.delete("/api/v1/songs/usdb:9")

    assert response.status_code == 409
    assert response.json() == {"detail": "song_is_playing"}
    # Refused before anything happened, so both halves of the song are still there.
    assert on_disk(deletable)
    assert (await client.get("/api/v1/songs/usdb:9")).status_code == 200


async def test_another_song_playing_does_not_block_a_delete(
    client: AsyncClient,
    deletable: Path,
    library: Path,
    session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    other = await session.get(Song, "local:aaaa")
    assert other is not None
    monkeypatch.setattr(karaoke, "current_sing", lambda: _playing(other))

    assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 204


async def test_a_folder_that_will_not_go_leaves_the_row_alone(
    client: AsyncClient, deletable: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Windows refuses to remove a file another program has open. The song stays listed, with
    the txt that makes the delete repeatable, rather than becoming files without a row."""
    unlink = os.unlink

    def locked(path: Any) -> None:
        if Path(path).name == "cover.jpg":
            raise OSError(32, "The process cannot access the file because it is being used")
        unlink(path)

    monkeypatch.setattr(service.os, "unlink", locked)

    response = await client.delete("/api/v1/songs/usdb:9")

    assert response.status_code == 409
    assert response.json() == {"detail": "song_files_in_use"}
    assert file_on_disk(deletable / "song.txt")
    assert (await client.get("/api/v1/songs/usdb:9")).status_code == 200


@pytest.mark.skipif(sys.platform != "win32", reason="only Windows holds an open file")
@pytest.mark.parametrize("where", ["video.mp4", "extras/making of.mp4"])
async def test_a_delete_an_open_file_stopped_can_be_repeated(
    client: AsyncClient, deletable: Path, session: AsyncSession, where: str
) -> None:
    add_files(deletable, {where: "x", "a.mp3": "x"})
    session.add(Wish(song_id="usdb:9", guest_id="g-1"))
    await session.commit()

    with (deletable / where).open("rb"):
        response = await client.delete("/api/v1/songs/usdb:9")
        assert response.status_code == 409
        assert response.json() == {"detail": "song_files_in_use"}
        assert file_on_disk(deletable / "song.txt")
        assert await _count(session, Song) == 1
    assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 204

    assert not on_disk(deletable)
    assert (await _count(session, RemovedSong), await _count(session, Wish)) == (0, 0)


@pytest.mark.skipif(sys.platform != "win32", reason="Windows alone keeps a read-only file")
async def test_a_read_only_file_refuses_the_delete_and_keeps_the_song(
    client: AsyncClient, deletable: Path
) -> None:
    (deletable / "cover.jpg").chmod(0o444)

    assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 409
    assert file_on_disk(deletable / "song.txt")

    (deletable / "cover.jpg").chmod(0o666)
    assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 204
    assert not on_disk(deletable)


async def test_a_folder_that_stays_when_its_files_are_gone_can_be_deleted_again(
    client: AsyncClient, deletable: Path, session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Another program is in the folder itself: the txt is put back, being what the second try
    knows the folder by."""
    txt = deletable / "song.txt"
    content = txt_bytes(txt)

    def locked(path: Path) -> None:
        raise OSError(32, "The process cannot access the file because it is being used")

    with monkeypatch.context() as patched:
        patched.setattr(Path, "rmdir", locked)
        assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 409
    assert txt_bytes(txt) == content

    assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 204
    assert not on_disk(deletable)
    assert await _count(session, RemovedSong) == 0


async def test_a_song_claiming_a_library_root_is_refused(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    """`songs.directory` holds every song there is. Whatever a hand-edited row says, one
    delete must never be able to empty the library."""
    root = tmp_path / "the-whole-library"
    root.mkdir()
    song = make_song("local:root", "Root", "Song")
    song.directory = str(root)
    session.add(song)
    await session.commit()
    # Not through the API, whose scan would take the row out of the library again.
    await SettingsService(session).set("songs.directory", str(root))

    response = await client.delete("/api/v1/songs/local:root")

    assert response.status_code == 409
    assert response.json() == {"detail": "song_directory_is_a_library_root"}
    assert on_disk(root)
    assert (await client.get("/api/v1/songs/local:root")).status_code == 200


async def test_a_song_directory_holding_the_library_is_refused(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    """One level up from the library is the same catastrophe one level bigger: the songs
    folder would go with it, and so would everything else next to it."""
    above = tmp_path / "music"
    root = above / "songs"
    root.mkdir(parents=True)
    (above / "not-a-song.txt").write_text("something else entirely", encoding="utf-8")
    song = make_song("local:above", "Above", "Song")
    song.directory = str(above)
    session.add(song)
    await session.commit()
    # Not through the API, whose scan would take the row out of the library again.
    await SettingsService(session).set("songs.directory", str(root))

    response = await client.delete("/api/v1/songs/local:above")

    assert response.status_code == 409
    assert response.json() == {"detail": "song_directory_is_a_library_root"}
    assert on_disk(above)
    assert on_disk(root)


async def test_a_song_directory_that_is_a_drive_root_is_refused(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    """Nothing is configured under it, so the roots say nothing — but `C:\\` (or `/`) is
    never one song's folder, whatever the row claims."""
    song = make_song("local:anchor", "Anchor", "Song")
    song.directory = str(Path(tmp_path.anchor))
    session.add(song)
    await session.commit()

    response = await client.delete("/api/v1/songs/local:anchor")

    assert response.status_code == 409
    assert response.json() == {"detail": "song_directory_is_a_library_root"}


def add_files(directory: Path, files: dict[str, str]) -> None:
    for name, text in files.items():
        path = directory / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text, encoding="utf-8")


async def test_a_song_folder_holding_a_song_below_it_is_not_deleted(
    client: AsyncClient, deletable: Path
) -> None:
    """The library is scanned at every depth, so a song folder may hold another song's
    folder. Taking the folder would delete that song too, which nobody asked for."""
    add_files(deletable, {"Live/Queen - Live.txt": "#TITLE:Live\n#ARTIST:Queen\n"})

    response = await client.delete("/api/v1/songs/usdb:9")

    assert response.status_code == 409
    assert response.json() == {"detail": "song_folder_holds_other_songs"}
    assert on_disk(deletable / "Live")
    assert (await client.get("/api/v1/songs/usdb:9")).status_code == 200


async def test_a_second_song_file_beside_the_songs_own_is_not_deleted_either(
    client: AsyncClient, deletable: Path
) -> None:
    """Ultrastar Deluxe lists every song file of a folder as a song of its own."""
    add_files(deletable, {"zz duet.txt": "#TITLE:Duet\n#ARTIST:Queen\n"})

    response = await client.delete("/api/v1/songs/usdb:9")

    assert response.status_code == 409
    assert response.json() == {"detail": "song_folder_holds_other_songs"}
    assert on_disk(deletable)


async def test_files_that_are_no_songs_go_with_the_folder(
    client: AsyncClient, deletable: Path
) -> None:
    """A readme beside the song, or a subfolder of pictures, is part of the song's folder."""
    add_files(
        deletable,
        {"readme.txt": "Downloaded from somewhere.\n", "extras/notes.txt": "No song here.\n"},
    )

    assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 204
    assert not on_disk(deletable)


async def test_a_link_in_the_folder_goes_and_the_song_it_points_at_stays(
    client: AsyncClient, deletable: Path, tmp_path: Path
) -> None:
    """A link or junction inside the song's folder is not one of its songs: the scan records
    the song behind it under its real path. Removing the folder removes the link alone."""
    elsewhere = tmp_path / "elsewhere" / "Queen - Live"
    add_files(elsewhere, {"live.txt": "#TITLE:Live\n#ARTIST:Queen\n"})
    make_link(deletable / "live", elsewhere)

    assert (await client.delete("/api/v1/songs/usdb:9")).status_code == 204

    assert not on_disk(deletable)
    assert file_on_disk(elsewhere / "live.txt")


async def test_deleting_the_inner_song_leaves_the_outer_one(
    client: AsyncClient, session: AsyncSession, deletable: Path
) -> None:
    inner = deletable / "Live"
    add_files(inner, {"live.txt": "#TITLE:Live\n#ARTIST:Queen\n"})
    song = make_song("local:inner", "Queen", "Live")
    song.directory = str(inner)
    song.txt_file = str(inner / "live.txt")
    session.add(song)
    await session.commit()

    assert (await client.delete("/api/v1/songs/local:inner")).status_code == 204

    assert not on_disk(inner)
    assert on_disk(deletable)
    assert (await client.get("/api/v1/songs/usdb:9")).status_code == 200


class WatchedLock(asyncio.Lock):
    """A lock that says when somebody else has started waiting for it — the only way a test
    can be sure the request it started is *past* its own 404 check and inside the delete."""

    def __init__(self) -> None:
        super().__init__()
        self.contended = asyncio.Event()

    async def acquire(self) -> Literal[True]:
        if self.locked():
            self.contended.set()
        return await super().acquire()


async def test_a_song_deleted_while_the_request_waited_is_a_404(
    client: AsyncClient,
    deletable: Path,
    session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """Two deletes of the same song at once. The second one reaches the scanner's lock after
    the first has committed, and must not report a deletion it did not do — the row it read
    on the way in is exactly what waiting for a lock makes stale."""
    lock = WatchedLock()
    monkeypatch.setattr(scanner, "_scan_lock", lock)
    await lock.acquire()
    pending = asyncio.ensure_future(client.delete("/api/v1/songs/usdb:9"))
    # Past `song_or_404` with a row it could still see, now queued behind the lock.
    await asyncio.wait_for(lock.contended.wait(), timeout=5)
    song = await session.get(Song, "usdb:9")
    assert song is not None
    await session.delete(song)
    await session.commit()
    lock.release()

    assert (await pending).status_code == 404


# --- a changed songs folder is scanned by itself -------------------------------------------


def make_library(root: Path, *titles: str) -> Path:
    for title in titles:
        directory = root / f"Somebody - {title}"
        directory.mkdir(parents=True)
        write_txt(directory / "song.txt", f"#TITLE:{title}\n#ARTIST:Somebody\n: 0 4 0 la\nE\n")
    return root


async def set_folder(client: AsyncClient, value: str | None, key: str = "songs.directory") -> None:
    response = await client.patch(f"/api/v1/settings/{key}", json={"value": value})
    assert response.status_code == 200, response.text


async def scans_over() -> None:
    """Every scan the last change set off, the one that follows another included."""
    done: asyncio.Task[object] | None = None
    while scanner._scan_task is not None and scanner._scan_task is not done:
        done = scanner._scan_task
        await done
        # The task's callback, which may start the next one, runs on the loop's next pass.
        await asyncio.sleep(0)


async def titles_in_library(client: AsyncClient) -> list[str]:
    songs = (await client.get("/api/v1/songs")).json()["songs"]
    return [song["title"] for song in songs]


def scans(events: list[dict[str, object]]) -> list[object]:
    return [event["event"] for event in events if str(event["event"]).startswith("songs.scan")]


async def test_a_changed_songs_folder_is_scanned_by_itself(
    client: AsyncClient, tmp_path: Path, broadcast_events: list[dict[str, object]]
) -> None:
    first = make_library(tmp_path / "first", "One")
    more = make_library(tmp_path / "more", "Two")

    await set_folder(client, str(first))
    await scans_over()
    assert await titles_in_library(client) == ["One"]
    assert scans(broadcast_events) == ["songs.scan_started", "songs.scan_finished"]

    await set_folder(client, str(more), key="songs.additional_directories")
    await scans_over()
    assert await titles_in_library(client) == ["One", "Two"]

    # A reset is a change like any other, and like any other takes no song away.
    await set_folder(client, None, key="songs.additional_directories")
    await scans_over()
    assert await titles_in_library(client) == ["One", "Two"]
    assert len(scans(broadcast_events)) == 6


async def test_a_folder_written_again_unchanged_is_not_scanned(
    client: AsyncClient, tmp_path: Path, broadcast_events: list[dict[str, object]]
) -> None:
    library = make_library(tmp_path / "library", "One")
    await set_folder(client, str(library))
    await scans_over()
    broadcast_events.clear()

    # Quotes are what Explorer's *Copy as path* adds: the same folder all the same.
    await set_folder(client, f'"{library}"')
    await set_folder(client, None, key="songs.additional_directories")
    await scans_over()

    assert scans(broadcast_events) == []


async def ids_in_library(client: AsyncClient) -> dict[str, str]:
    songs = (await client.get("/api/v1/songs")).json()["songs"]
    return {song["title"]: song["id"] for song in songs}


async def rescan(client: AsyncClient) -> None:
    assert (await client.post("/api/v1/songs/rescan")).status_code == 202
    await scans_over()


async def test_a_folder_that_is_not_there_costs_the_library_nothing(
    client: AsyncClient,
    tmp_path: Path,
    broadcast_events: list[dict[str, object]],
    caplog: pytest.LogCaptureFixture,
) -> None:
    """The page saves a path as it is typed, so a mistyped one, or none at all, must not take
    a song out of the library. The folders that are there are scanned all the same."""
    library = make_library(tmp_path / "library", "One")
    more = make_library(tmp_path / "more", "Two")
    await set_folder(client, str(library))
    await scans_over()
    before = await ids_in_library(client)
    broadcast_events.clear()
    caplog.clear()

    await set_folder(client, str(tmp_path / "libary"))
    await scans_over()
    warnings = [record for record in caplog.records if record.levelname == "WARNING"]
    assert len(warnings) == 1
    assert "libary" in warnings[0].getMessage()
    await set_folder(client, None)
    await scans_over()
    assert await ids_in_library(client) == before
    finished = [e for e in broadcast_events if e["event"] == "songs.scan_finished"]
    assert [(e["removed"], e["total"]) for e in finished] == [(0, 1), (0, 1)]

    await set_folder(client, str(tmp_path / "libary"))
    await set_folder(client, str(more), key="songs.additional_directories")
    await scans_over()
    assert await titles_in_library(client) == ["One", "Two"]

    # Typed right again: the song is the one it was.
    await set_folder(client, str(library))
    await scans_over()
    assert (await ids_in_library(client))["One"] == before["One"]


async def test_a_mistyped_folder_while_a_scan_waits_costs_the_library_nothing(
    client: AsyncClient, tmp_path: Path
) -> None:
    """The waiting scan reads the folders once it has the lock, so it reads the mistyped one."""
    library = make_library(tmp_path / "library", "One")
    good = make_library(tmp_path / "good", "Two")
    await set_folder(client, str(library))
    await scans_over()
    before = await ids_in_library(client)

    async with scanner._scan_lock:
        await set_folder(client, str(good))
        await asyncio.sleep(0.05)
        await set_folder(client, str(tmp_path / "typo"))
    await scans_over()

    assert await ids_in_library(client) == before


async def test_moving_a_folder_from_one_setting_to_the_other_keeps_every_song(
    client: AsyncClient, anonymous_client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    """New downloads into B while A stays listed is two edits, each saved by itself. Between
    them nothing points at A, and its songs must neither lose their ids nor the tag that hides
    one from guests."""
    a = make_library(tmp_path / "a", "One", "Two")
    b = make_library(tmp_path / "b", "Three")
    # As a download registers it: an id no file in the folder carries.
    await scanner.scan_song_directory(session, a / "Somebody - Two", "usdb", "1234")
    await set_folder(client, str(a))
    await scans_over()
    before = await ids_in_library(client)
    assert before["Two"] == "usdb:1234"
    tag = (await client.post("/api/v1/tags", json={"name": "Hidden", "color": "blue"})).json()["id"]
    assert (await client.put(f"/api/v1/songs/usdb:1234/tags/{tag}")).is_success
    assert await titles_in_library(anonymous_client) == ["One"]

    await set_folder(client, str(b))
    await scans_over()
    between = await ids_in_library(client)
    assert between == before | {"Three": between["Three"]}
    await set_folder(client, str(a), key="songs.additional_directories")
    await scans_over()

    assert await ids_in_library(client) == between
    assert await titles_in_library(anonymous_client) == ["One", "Three"]
    await rescan(client)
    assert await ids_in_library(client) == between


async def test_the_rescan_button_removes_what_a_changed_folder_left_behind(
    client: AsyncClient, tmp_path: Path, broadcast_events: list[dict[str, object]]
) -> None:
    a = make_library(tmp_path / "a", "One")
    b = make_library(tmp_path / "b", "Two")
    await set_folder(client, str(a))
    await scans_over()
    await set_folder(client, str(b))
    await scans_over()
    assert await titles_in_library(client) == ["One", "Two"]

    await rescan(client)

    assert await titles_in_library(client) == ["Two"]
    counts = {key: broadcast_events[-1][key] for key in ("added", "removed", "updated", "total")}
    assert counts == {"added": 0, "removed": 1, "updated": 0, "total": 1}


async def test_a_song_moved_to_the_new_folder_keeps_its_id(
    client: AsyncClient, tmp_path: Path
) -> None:
    """The files moved first, the setting changed after: one scan sees both ends."""
    a = make_library(tmp_path / "a", "One", "Two")
    b = tmp_path / "b"
    b.mkdir()
    await set_folder(client, str(a))
    await scans_over()
    before = await ids_in_library(client)

    shutil.move(a / "Somebody - One", b / "Somebody - One")
    await set_folder(client, str(b), key="songs.additional_directories")
    await scans_over()

    assert await ids_in_library(client) == before
    # Found in its new place, so a scan that removes leaves it alone too.
    await rescan(client)
    assert await ids_in_library(client) == before


async def test_folders_changed_during_a_scan_are_scanned_once_after_it(
    client: AsyncClient, tmp_path: Path, broadcast_events: list[dict[str, object]]
) -> None:
    """The scan under way may have read the old folders, so it cannot answer for the new
    ones; and two changes meanwhile are one more scan, not two beside each other."""
    await scanner.stop_scan()
    old = make_library(tmp_path / "old", "Old")
    new = make_library(tmp_path / "new", "New")
    async with scanner._scan_lock:
        await set_folder(client, str(old))
        await asyncio.sleep(0.05)
        await set_folder(client, str(new))
        await set_folder(client, "", key="songs.additional_directories")
        await set_folder(client, str(old), key="songs.additional_directories")
        assert scans(broadcast_events) == []

    await scans_over()

    assert await titles_in_library(client) == ["New", "Old"]
    assert scans(broadcast_events) == ["songs.scan_started", "songs.scan_finished"] * 2


async def test_the_scan_waits_for_a_download_registering_its_song(
    client: AsyncClient, tmp_path: Path
) -> None:
    await scanner.stop_scan()
    library = make_library(tmp_path / "library", "One")

    async with scanner._scan_lock:
        await set_folder(client, str(library))
        await asyncio.sleep(0.05)
        assert await titles_in_library(client) == []

    await scans_over()
    assert await titles_in_library(client) == ["One"]


async def test_a_song_left_over_from_a_wrong_folder_takes_none_of_its_files_along(
    client: AsyncClient,
    session: AsyncSession,
    tmp_path: Path,
    broadcast_events: list[dict[str, object]],
    caplog: pytest.LogCaptureFixture,
) -> None:
    """A song file lying loose in a wrongly chosen folder makes that whole folder the song's.
    Once the setting is corrected the song stays listed, and nothing but the row may go."""
    wrong = tmp_path / "Downloads"
    add_files(
        wrong, {"song.txt": "#TITLE:Stray\n#ARTIST:X\n: 0 4 0 la\nE\n", "taxes/2026.pdf": "x"}
    )
    good = make_library(tmp_path / "good", "One")
    await set_folder(client, str(wrong))
    await scans_over()
    stray = (await ids_in_library(client))["Stray"]
    # While the folder is configured, the refusal it always was.
    refused = await client.delete(f"/api/v1/songs/{stray}")
    assert refused.json() == {"detail": "song_directory_is_a_library_root"}
    await set_folder(client, str(good))
    await scans_over()
    session.add(Wish(song_id=stray, guest_id="g-1"))
    await session.commit()

    with caplog.at_level("INFO"):
        assert (await client.delete(f"/api/v1/songs/{stray}")).status_code == 204

    assert await titles_in_library(client) == ["One"]
    assert file_on_disk(wrong / "song.txt")
    assert file_on_disk(wrong / "taxes" / "2026.pdf")
    # The wish waits for the song; the wishlists on screen drop it.
    assert await _count(session, Wish) == 1
    assert (await client.get("/api/v1/wishlist")).json() == {"wishes": []}
    dropped = {"event": "wishlist.updated", "song_id": stray, "count": 0, "latest": None}
    assert dropped in broadcast_events
    assert {"event": "songs.deleted", "song_id": stray} in broadcast_events
    (line,) = [r.getMessage() for r in caplog.records if "Took" in r.getMessage()]
    assert "Stray" in line and "None of its files" in line and str(tmp_path) not in line


@pytest.mark.parametrize("now", ["good", None])
async def test_a_leftover_song_in_a_folder_of_its_own_keeps_its_files(
    client: AsyncClient, tmp_path: Path, now: str | None
) -> None:
    """With another folder configured, or none at all: neither leads to the song."""
    former = make_library(tmp_path / "former", "One")
    make_library(tmp_path / "good", "Two")
    await set_folder(client, str(former))
    await scans_over()
    song = (await ids_in_library(client))["One"]
    await set_folder(client, None if now is None else str(tmp_path / now))
    await scans_over()

    assert (await client.delete(f"/api/v1/songs/{song}")).status_code == 204

    assert "One" not in await titles_in_library(client)
    assert file_on_disk(former / "Somebody - One" / "song.txt")


async def test_a_song_behind_a_link_in_the_library_is_deleted_from_disk(
    client: AsyncClient, tmp_path: Path
) -> None:
    """The scan records it under its real path, which lies in no configured folder."""
    elsewhere = make_library(tmp_path / "other drive", "One", "Two")
    library = tmp_path / "library"
    library.mkdir()
    make_link(library / "more", elsewhere)
    await set_folder(client, str(library))
    await scans_over()
    song = (await ids_in_library(client))["One"]

    assert (await client.delete(f"/api/v1/songs/{song}")).status_code == 204

    assert not on_disk(elsewhere / "Somebody - One")
    assert on_disk(elsewhere / "Somebody - Two")


async def test_a_folder_the_walk_cannot_reach_is_left(
    client: AsyncClient, tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Whether the link still leads to the song cannot be told, so its files stay."""
    elsewhere = make_library(tmp_path / "other drive", "One")
    library = tmp_path / "library"
    library.mkdir()
    make_link(library / "more", elsewhere)
    await set_folder(client, str(library))
    await scans_over()
    song = (await ids_in_library(client))["One"]
    listed = folders._entries

    def locked(directory: Path) -> list[os.DirEntry[str]]:
        if directory == elsewhere:
            raise PermissionError(13, "Access is denied")
        return listed(directory)

    monkeypatch.setattr(folders, "_entries", locked)

    assert (await client.delete(f"/api/v1/songs/{song}")).status_code == 204

    assert await titles_in_library(client) == []
    assert on_disk(elsewhere / "Somebody - One")


async def directories_in_library(session: AsyncSession) -> dict[str, str]:
    """Every row's id by its folder."""
    session.expire_all()
    return {row.directory: row.id for row in await session.scalars(select(Song))}


def relocate(library: Path, how: str) -> Path:
    """The library at another path that the old one still leads to."""
    if how == "junction":
        moved = library.with_name("moved")
        shutil.move(library, moved)
        make_link(library, moved)
        return moved
    if sys.platform != "win32":
        pytest.skip("the file system tells the two spellings apart")
    return library.rename(library.with_name(library.name.upper()))


async def test_a_leftover_whose_txt_was_moved_out_takes_no_folder_along(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    """The former folder lies below the new one, so the library leads to it; what is left in
    it is not the song's all the same."""
    music = tmp_path / "Music"
    wrong = music / "Downloads"
    add_files(
        wrong, {"song.txt": "#TITLE:Stray\n#ARTIST:X\n: 0 4 0 la\nE\n", "taxes/2026.pdf": "x"}
    )
    await set_folder(client, str(wrong))
    await scans_over()
    sorted_out = music / "X - Stray"
    sorted_out.mkdir()
    shutil.move(wrong / "song.txt", sorted_out / "song.txt")
    await set_folder(client, str(music))
    await scans_over()
    leftover = (await directories_in_library(session))[str(wrong)]

    assert (await client.delete(f"/api/v1/songs/{leftover}")).status_code == 204

    assert file_on_disk(wrong / "taxes" / "2026.pdf")
    assert list(await directories_in_library(session)) == [str(sorted_out)]


async def test_a_leftover_leading_to_another_songs_folder_leaves_it(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    """Moved with a junction left at the old place, and retitled, so it is no move that could
    be recognised: the old row stays, and its path still opens the folder the new one stands
    for."""
    old = make_library(tmp_path / "songs", "One")
    await set_folder(client, str(old))
    await scans_over()
    ((_, leftover),) = (await directories_in_library(session)).items()
    new = relocate(old, "junction")
    live = new / "Somebody - One"
    write_txt(live / "song.txt", "#TITLE:Uno\n#ARTIST:Somebody\n: 0 4 0 la\nE\n")
    await set_folder(client, str(new))
    await scans_over()
    assert len(await directories_in_library(session)) == 2

    assert (await client.delete(f"/api/v1/songs/{leftover}")).status_code == 204

    assert list(await directories_in_library(session)) == [str(live)]
    assert file_on_disk(live / "song.txt")


@pytest.mark.parametrize("how", ["junction", "case"])
async def test_a_song_is_deleted_from_disk_however_the_setting_spells_its_folder(
    client: AsyncClient, session: AsyncSession, tmp_path: Path, how: str
) -> None:
    """The scan records the folder's own path, so a current row is never taken for a stale
    one: not with a junction as the songs folder, nor with the setting in another case."""
    old = make_library(tmp_path / "songs", "One")
    new = relocate(old, how)
    await set_folder(client, str(old))
    await scans_over()
    rows = await directories_in_library(session)
    assert list(rows) == [str(new / "Somebody - One")]

    assert (await client.delete(f"/api/v1/songs/{rows.popitem()[1]}")).status_code == 204

    assert on_disk(new)
    assert not on_disk(new / "Somebody - One")


async def test_a_former_folder_above_the_library_is_still_refused(
    client: AsyncClient, tmp_path: Path
) -> None:
    above = tmp_path / "Downloads"
    add_files(above, {"song.txt": "#TITLE:Stray\n#ARTIST:X\n"})
    await set_folder(client, str(above))
    await scans_over()
    stray = (await ids_in_library(client))["Stray"]
    await set_folder(client, str(make_library(above / "songs", "One")))
    await scans_over()

    response = await client.delete(f"/api/v1/songs/{stray}")

    assert response.status_code == 409
    assert response.json() == {"detail": "song_directory_is_a_library_root"}
    assert file_on_disk(above / "song.txt")


async def test_a_former_folder_inside_the_library_is_a_song_folder_like_any_other(
    client: AsyncClient, tmp_path: Path
) -> None:
    """With its song file still in it, the subfolder is that song's and goes whole."""
    music = tmp_path / "Music"
    former = music / "Stray"
    add_files(former, {"song.txt": "#TITLE:Stray\n#ARTIST:X\n", "extras/notes.md": "x"})
    await set_folder(client, str(former))
    await scans_over()
    stray = (await ids_in_library(client))["Stray"]
    await set_folder(client, str(music))
    await scans_over()

    assert (await client.delete(f"/api/v1/songs/{stray}")).status_code == 204

    assert not on_disk(former)
    assert on_disk(music)


async def backup_once_listed(client: AsyncClient, tmp_path: Path) -> tuple[Path, Path, str]:
    """A library, a backup of it that was a songs folder for a moment and whose song is
    therefore still listed, and the id of the library's own song."""
    library = make_library(tmp_path / "a", "One")
    backup = make_library(tmp_path / "backup", "One")
    await set_folder(client, str(library))
    await scans_over()
    own = (await ids_in_library(client))["One"]
    await set_folder(client, str(backup), key="songs.additional_directories")
    await scans_over()
    await set_folder(client, None, key="songs.additional_directories")
    await scans_over()
    assert await titles_in_library(client) == ["One", "One"]
    return library, backup, own


async def test_a_move_is_recognised_beside_a_copy_that_stayed(
    client: AsyncClient, tmp_path: Path
) -> None:
    """The backup's row vanished from the scan as well, but its files are where they were:
    the song that moved is the other one."""
    library, _, own = await backup_once_listed(client, tmp_path)

    shutil.move(library, tmp_path / "c")
    await set_folder(client, str(tmp_path / "c"))
    await scans_over()
    assert await titles_in_library(client) == ["One", "One"]
    await rescan(client)

    songs = (await client.get("/api/v1/songs")).json()["songs"]
    assert [song["id"] for song in songs] == [own]


async def test_a_move_that_could_be_either_of_two_gone_songs_is_the_first_of_them(
    client: AsyncClient, tmp_path: Path
) -> None:
    """Neither fits better, so path order decides, and the song has one of the histories."""
    library, backup, own = await backup_once_listed(client, tmp_path)
    shutil.move(library, tmp_path / "c")
    shutil.rmtree(backup)
    await set_folder(client, str(tmp_path / "c"))
    await scans_over()
    assert await titles_in_library(client) == ["One", "One"]
    await rescan(client)

    assert await ids_in_library(client) == {"One": own}
    assert await titles_in_library(client) == ["One"]


@pytest.mark.parametrize("how", ["junction", "case"])
async def test_a_move_the_old_path_still_leads_to_is_a_move_all_the_same(
    client: AsyncClient, session: AsyncSession, tmp_path: Path, how: str
) -> None:
    library, _, own = await backup_once_listed(client, tmp_path)

    moved = relocate(library, how)
    await set_folder(client, str(moved))
    await scans_over()
    await rescan(client)

    assert await directories_in_library(session) == {str(moved / "Somebody - One"): own}


@pytest.mark.parametrize("how", ["junction", "case"])
async def test_a_gone_copy_does_not_take_the_place_of_the_song_that_moved(
    client: AsyncClient, session: AsyncSession, tmp_path: Path, how: str
) -> None:
    """Neither file is where it was. In another case it is the same place, and otherwise the
    first of the two in path order."""
    library, backup, own = await backup_once_listed(client, tmp_path)

    moved = relocate(library, how)
    shutil.rmtree(backup)
    await set_folder(client, str(moved))
    await scans_over()
    await rescan(client)

    assert await directories_in_library(session) == {str(moved / "Somebody - One"): own}


async def test_a_move_beside_a_copy_that_stayed_is_recognised_by_a_rescan_alone(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    library, _, own = await backup_once_listed(client, tmp_path)

    moved = tmp_path / "c"
    shutil.move(library, moved)
    # Not through the API, whose scan would come first.
    await SettingsService(session).set("songs.directory", str(moved))
    await rescan(client)

    assert await directories_in_library(session) == {str(moved / "Somebody - One"): own}


# --- a song that left the library comes back with its history ------------------------------


async def test_a_drive_unplugged_for_a_rescan_costs_no_history(
    client: AsyncClient,
    anonymous_client: AsyncClient,
    session: AsyncSession,
    tmp_path: Path,
) -> None:
    library = make_library(tmp_path / "library", "One")
    drive = make_library(tmp_path / "drive", "Two", "Three")
    # As a download registers it: an id no file in the folder carries.
    await scanner.scan_song_directory(session, drive / "Somebody - Three", "usdb", "1234")
    await set_folder(client, str(library))
    await set_folder(client, str(drive), key="songs.additional_directories")
    await scans_over()
    before = await ids_in_library(client)
    two = before["Two"]
    assert before["Three"] == "usdb:1234"
    tag = (await client.post("/api/v1/tags", json={"name": "Hidden", "color": "blue"})).json()["id"]
    assert (await client.put(f"/api/v1/songs/usdb:1234/tags/{tag}")).is_success
    assert (await client.put(f"/api/v1/favorites/{two}")).is_success
    assert (await client.post("/api/v1/wishlist", json={"song_id": two})).is_success
    assert (
        await client.post(f"/api/v1/songs/{two}/comments", json={"body": "Our song"})
    ).is_success
    playlist = (await client.post("/api/v1/playlists", json={"name": "Party"})).json()["id"]
    assert (
        await client.post(f"/api/v1/playlists/{playlist}/entries", json={"song_id": two})
    ).is_success
    party = KaraokeSession()
    session.add(party)
    await session.flush()
    party_id = party.id
    sing = Sing(song_id=two, session_id=party_id)
    session.add(sing)
    await session.flush()
    session.add(Score(sing_id=sing.id, player_id=None, player_name="Alice", score=9000))
    await session.commit()

    async def history() -> dict[str, object]:
        async def get(path: str) -> dict[str, list[dict[str, object]]]:
            response = await client.get(f"/api/v1{path}")
            assert response.status_code == 200, response.text
            answer: dict[str, list[dict[str, object]]] = response.json()
            return answer

        return {
            "favorites": (await get("/favorites")),
            "wishes": (await get("/wishlist"))["wishes"],
            "comments": (await client.get(f"/api/v1/songs/{two}/comments")).json(),
            "playlist": (await get(f"/playlists/{playlist}"))["entries"],
            "scores": (await get(f"/stats/sessions/{party_id}/scores"))["scores"],
            "tags": (await get("/tags/assignments")),
            "guests see": await titles_in_library(anonymous_client),
        }

    whole = await history()
    assert whole["guests see"] == ["One", "Two"]

    drive.rename(tmp_path / "unplugged")
    await rescan(client)
    assert await ids_in_library(client) == {"One": before["One"]}
    assert await history() != whole
    (tmp_path / "unplugged").rename(drive)
    await rescan(client)

    assert await ids_in_library(client) == before
    assert await history() == whole


@pytest.mark.parametrize("rescanned", [False, True])
async def test_a_folder_taken_out_and_put_back_costs_no_history(
    client: AsyncClient, session: AsyncSession, tmp_path: Path, rescanned: bool
) -> None:
    a = make_library(tmp_path / "a", "One", "Two")
    b = make_library(tmp_path / "b", "Three")
    await scanner.scan_song_directory(session, a / "Somebody - Two", "usdb", "1234")
    await set_folder(client, str(a))
    await scans_over()
    before = await ids_in_library(client)

    await set_folder(client, str(b))
    await scans_over()
    if rescanned:
        await rescan(client)
        assert await titles_in_library(client) == ["Three"]
    # The scan after a changed folder brings them back by itself.
    await set_folder(client, str(a))
    await scans_over()

    after = await ids_in_library(client)
    assert {title: after[title] for title in before} == before


async def test_a_song_deleted_with_its_folder_is_a_new_song_when_copied_back(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    library = make_library(tmp_path / "library", "One")
    shutil.copytree(library, tmp_path / "backup")
    await set_folder(client, str(library))
    await scans_over()
    own = (await ids_in_library(client))["One"]
    session.add(Wish(song_id=own, guest_id="g-1"))
    await session.commit()

    assert (await client.delete(f"/api/v1/songs/{own}")).status_code == 204
    assert not on_disk(library / "Somebody - One")
    assert await _count(session, Wish) == 0
    assert await _count(session, RemovedSong) == 0

    shutil.copytree(tmp_path / "backup", library, dirs_exist_ok=True)
    await rescan(client)
    assert (await ids_in_library(client))["One"] != own


async def test_a_leftover_deleted_from_the_list_has_its_history_back_with_its_folder(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    former = make_library(tmp_path / "former", "One")
    good = make_library(tmp_path / "good", "Two")
    await set_folder(client, str(former))
    await scans_over()
    own = (await ids_in_library(client))["One"]
    await set_folder(client, str(good))
    await scans_over()
    session.add_all([Wish(song_id=own, guest_id="g-1"), Favorite(user_id="u-1", song_id=own)])
    await session.commit()

    assert (await client.delete(f"/api/v1/songs/{own}")).status_code == 204
    assert await titles_in_library(client) == ["Two"]
    await set_folder(client, str(former), key="songs.additional_directories")
    await scans_over()

    assert (await ids_in_library(client))["One"] == own
    assert await _count(session, Favorite) == 1
    wishes = (await client.get("/api/v1/wishlist")).json()["wishes"]
    assert [(wish["song"]["id"], wish["count"]) for wish in wishes] == [(own, 1)]


async def test_a_song_deleted_while_its_drive_was_away_comes_back_with_it(
    client: AsyncClient, tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    library = make_library(tmp_path / "library", "One")
    await set_folder(client, str(library))
    await scans_over()
    own = (await ids_in_library(client))["One"]
    library.rename(tmp_path / "unplugged")

    with caplog.at_level("INFO"):
        assert (await client.delete(f"/api/v1/songs/{own}")).status_code == 204
    assert "Its folder is not there" in caplog.text
    (tmp_path / "unplugged").rename(library)
    await rescan(client)

    assert await ids_in_library(client) == {"One": own}


# --- badges while a song is away -----------------------------------------------------------


async def badge_for_song_one(client: AsyncClient, session: AsyncSession, library: Path) -> str:
    """A badge for singing "One", earned at `EARNED` by the player whose id is answered."""
    make_library(library, "One")
    await set_folder(client, str(library))
    await scans_over()
    player = Player(name="Alice")
    title_is_one = {"field": "title", "op": "equals", "value": "One"}
    session.add_all(
        [
            player,
            Achievement(
                id="sang-one",
                name="Sang One",
                color="gold",
                definition=[
                    {
                        "metric": "number_of_sings",
                        "comparator": ">=",
                        "value": 1,
                        "match": {"clauses": [title_is_one]},
                    }
                ],
            ),
            Sing(id="s-1", song_id=(await ids_in_library(client))["One"]),
        ]
    )
    await session.flush()
    player_id = player.id
    session.add(Score(sing_id="s-1", player_id=player_id, player_name="Alice", score=9000))
    await session.commit()
    assert "sang-one" in await achievements.evaluate_player(session, player_id, now=EARNED)
    return player_id


EARNED = datetime(2026, 9, 1, 20, 0, tzinfo=UTC)


async def earned_at(session: AsyncSession, player_id: str) -> datetime | None:
    session.expire_all()
    row = await session.get(PlayerAchievement, ("sang-one", player_id))
    assert row is not None
    return None if row.earned_at is None else row.earned_at.replace(tzinfo=UTC)


async def test_a_badge_outlasts_the_time_its_song_is_away(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    library = tmp_path / "library"
    alice = await badge_for_song_one(client, session, library)
    later = datetime(2026, 9, 8, 20, 0, tzinfo=UTC)

    library.rename(tmp_path / "unplugged")
    await rescan(client)
    assert await titles_in_library(client) == []
    assert await achievements.evaluate_player(session, alice, now=later) == []
    assert await earned_at(session, alice) == EARNED

    (tmp_path / "unplugged").rename(library)
    await rescan(client)
    # Nothing newly earned is nothing `achievements.earned` could say a second time.
    assert await achievements.evaluate_player(session, alice, now=later) == []
    assert await earned_at(session, alice) == EARNED


async def test_a_song_deleted_with_its_files_still_costs_the_badge(
    client: AsyncClient, session: AsyncSession, tmp_path: Path
) -> None:
    alice = await badge_for_song_one(client, session, tmp_path / "library")
    song = (await ids_in_library(client))["One"]

    assert (await client.delete(f"/api/v1/songs/{song}")).status_code == 204
    await achievements.evaluate_player(session, alice)

    assert await earned_at(session, alice) is None
