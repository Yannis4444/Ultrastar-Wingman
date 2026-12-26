"""The backup file: what goes in comes out, and what a stranger may put in it does not."""

import contextlib
import errno
import io
import json
import logging
import os
import random
import stat
import struct
import tracemalloc
import zipfile
import zlib
from pathlib import Path

import pytest

from backup_files import CREATED_AT, JPEG, PNG, backup_members, declaring, manifest, zipped
from ultrastar_wingman.backup import archive as backup_archive
from ultrastar_wingman.backup.archive import (
    BackupError,
    BackupTooLargeError,
    NotEnoughSpaceError,
    read_archive,
    write_archive,
)

DATABASE = b"SQLite format 3\0 and the rest of it"


@pytest.fixture
def unpacked(tmp_path: Path) -> Path:
    directory = tmp_path / "unpacked"
    directory.mkdir()
    return directory


def members(**extra: bytes) -> dict[str, bytes]:
    return {
        "manifest.json": manifest("0042").model_dump_json().encode(),
        "wingman.db": DATABASE,
        **extra,
    }


def files_in(directory: Path) -> list[str]:
    return sorted(
        path.relative_to(directory).as_posix() for path in directory.rglob("*") if path.is_file()
    )


def picture_folders(directory: Path) -> dict[str, Path]:
    folders = {name: directory / name for name in ("avatars", "achievement_icons")}
    for folder in folders.values():
        folder.mkdir(parents=True)
    return folders


def test_what_is_written_is_read_back(
    tmp_path: Path, unpacked: Path, caplog: pytest.LogCaptureFixture
) -> None:
    database = tmp_path / "snapshot.db"
    database.write_bytes(DATABASE)
    pictures = picture_folders(tmp_path / "data")
    (pictures["avatars"] / "a1.png").write_bytes(PNG)
    (pictures["achievement_icons"] / "builtin-party.jpg").write_bytes(JPEG)
    # Neither is one of Wingman's, and the restore would refuse the whole backup over them.
    (pictures["avatars"] / "Thumbs.db").write_bytes(b"windows")
    (pictures["avatars"] / "a2.png").write_bytes(b"no picture")
    target = tmp_path / "backup.zip"

    with caplog.at_level(logging.WARNING):
        write_archive(target, manifest("0042"), database, pictures)
    with target.open("rb") as file:
        read = read_archive(file, unpacked)

    assert read == manifest("0042")
    assert read.created_at == CREATED_AT
    assert files_in(unpacked) == ["achievement_icons/builtin-party.jpg", "avatars/a1.png"] + [
        "wingman.db"
    ]
    assert (unpacked / "wingman.db").read_bytes() == DATABASE
    assert (unpacked / "avatars" / "a1.png").read_bytes() == PNG
    assert len(caplog.records) == 2


def test_a_backup_without_pictures_still_makes_both_folders(tmp_path: Path, unpacked: Path) -> None:
    database = tmp_path / "snapshot.db"
    database.write_bytes(DATABASE)
    target = tmp_path / "backup.zip"
    missing = {name: tmp_path / name for name in ("avatars", "achievement_icons")}

    write_archive(target, manifest("0042"), database, missing)
    with target.open("rb") as file:
        read_archive(file, unpacked)

    assert sorted(path.name for path in unpacked.iterdir()) == [
        "achievement_icons",
        "avatars",
        "wingman.db",
    ]


def test_more_than_a_restore_takes_is_not_made(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    database = tmp_path / "snapshot.db"
    database.write_bytes(DATABASE)
    monkeypatch.setattr(backup_archive, "MAX_UNCOMPRESSED_BYTES", len(DATABASE) - 1)
    missing = {name: tmp_path / name for name in ("avatars", "achievement_icons")}

    with pytest.raises(BackupTooLargeError, match="copy its data folder by hand"):
        write_archive(tmp_path / "backup.zip", manifest("0042"), database, missing)


def test_a_folder_member_from_another_zip_program_is_fine(unpacked: Path) -> None:
    read_archive(zipped(members(**{"avatars/": b"", "avatars/a1.png": PNG})), unpacked)

    assert files_in(unpacked) == ["avatars/a1.png", "wingman.db"]


@pytest.mark.parametrize(
    "name",
    [
        "../wingman.db",
        "avatars/../../evil.png",
        "avatars/..",
        "/avatars/a1.png",
        "C:/avatars/a1.png",
        "avatars/C:a1.png",
        "avatars/a1.png:stream.png",
        "avatars/sub/a1.png",
        "avatars/.png",
        "avatars/a1.exe",
        "avatars/a1.PNG",
        "avatars/a1.png ",
        "avatars/a1.png\n",
        "avatars/con.png",
        "avatars/ä.png",
        "bin/yt-dlp.exe",
        "wingman.db-journal",
        "restore.json",
        "songs/",
    ],
)
def test_a_name_that_is_not_a_backups_is_refused(unpacked: Path, name: str) -> None:
    before = files_in(unpacked.parent)

    with pytest.raises(BackupError, match="does not belong in it"):
        read_archive(zipped(members(**{name: PNG})), unpacked)

    assert files_in(unpacked.parent) == before


@pytest.mark.parametrize("name", [b"avatars\\a1.png", b"avatars/a1.png\0.exe"])
def test_a_name_zipfile_would_change_is_refused(unpacked: Path, name: bytes) -> None:
    """`zipfile` reads a backslash as a slash on Windows and cuts a name at a NUL. It writes them
    that way too, so the name is put into the bytes afterwards."""
    stand_in = b"x" * len(name)
    data = zipped(members(**{stand_in.decode(): PNG})).getvalue()
    assert data.count(stand_in) == 2

    with pytest.raises(BackupError, match="does not belong in it"):
        read_archive(io.BytesIO(data.replace(stand_in, name)), unpacked)


def test_a_link_is_refused(unpacked: Path) -> None:
    buffer = zipped(members())
    with zipfile.ZipFile(buffer, "a") as archive:
        link = zipfile.ZipInfo("avatars/a1.png")
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        archive.writestr(link, "../../wingman.db")

    with pytest.raises(BackupError, match="is a link"):
        read_archive(buffer, unpacked)


@pytest.mark.filterwarnings("ignore:Duplicate name")
@pytest.mark.parametrize("name", ["avatars/a1.png", "avatars/A1.png"])
def test_a_file_that_is_there_twice_is_refused(unpacked: Path, name: str) -> None:
    buffer = zipped(members(**{"avatars/a1.png": PNG}))
    with zipfile.ZipFile(buffer, "a") as archive:
        archive.writestr(name, PNG)

    with pytest.raises(BackupError, match="holds a file twice"):
        read_archive(buffer, unpacked)


def test_an_encrypted_member_is_refused(unpacked: Path) -> None:
    data = bytearray(zipped(members()).getvalue())
    # The flag bit in every header, local and central.
    for signature, offset in ((b"PK\x03\x04", 6), (b"PK\x01\x02", 8)):
        position = data.find(signature)
        while position != -1:
            data[position + offset] |= 1
            position = data.find(signature, position + 4)

    with pytest.raises(BackupError, match="locked with a password"):
        read_archive(io.BytesIO(bytes(data)), unpacked)


@pytest.mark.parametrize("data", [b"", b"not a zip at all", PNG])
def test_a_file_that_is_no_zip_is_refused(unpacked: Path, data: bytes) -> None:
    with pytest.raises(BackupError, match="This is not a Wingman backup"):
        read_archive(io.BytesIO(data), unpacked)


def test_a_zip_without_a_manifest_is_no_backup(unpacked: Path) -> None:
    with pytest.raises(BackupError, match="This is not a Wingman backup"):
        read_archive(zipped({"wingman.db": DATABASE}), unpacked)


@pytest.mark.parametrize(
    "document",
    [
        b"{",
        b"\xff\xfe",
        b"[]",
        b"{}",
        b'"format"',
        json.dumps({"app_version": "1", "schema_revision": "1", "created_at": "x"}).encode(),
        # No format at all.
        json.dumps(
            {"app_version": "1", "schema_revision": "1", "created_at": "2026-01-01T00:00:00Z"}
        ).encode(),
        # A version that would put a line of its own into the console.
        manifest("0042").model_dump_json().replace("1.2.3", "1\\nWingman").encode(),
        # A day this machine cannot name.
        manifest("0042").model_dump_json().replace("2026-", "0001-").encode(),
        manifest("0042").model_dump_json().replace('"format":1', '"format":0').encode(),
    ],
)
def test_a_manifest_that_says_nothing_useful_is_refused(unpacked: Path, document: bytes) -> None:
    with pytest.raises(BackupError, match=r"manifest\.json cannot be read"):
        read_archive(zipped(members() | {"manifest.json": document}), unpacked)


def test_a_later_format_asks_for_an_update(unpacked: Path) -> None:
    """Even where nothing else in it is what this Wingman knows."""
    later = {"manifest.json": b'{"format": 2, "made_by": "x"}', "wingman.sqlite": b""}

    with pytest.raises(BackupError, match="Update Wingman first"):
        read_archive(zipped(later), unpacked)


def test_a_backup_without_a_database_is_refused(unpacked: Path) -> None:
    only_manifest = {"manifest.json": members()["manifest.json"]}

    with pytest.raises(BackupError, match=r"no wingman\.db in it"):
        read_archive(zipped(only_manifest), unpacked)


def test_a_picture_that_is_none_is_refused(unpacked: Path) -> None:
    with pytest.raises(BackupError, match=r"'avatars/a1\.png' is not a picture"):
        read_archive(zipped(members(**{"avatars/a1.png": JPEG})), unpacked)


def test_a_bomb_is_refused_before_anything_is_written(
    unpacked: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(backup_archive, "MAX_UNCOMPRESSED_BYTES", 1024 * 1024)
    bomb = zipped(members() | {"wingman.db": bytes(2 * 1024 * 1024)})
    assert len(bomb.getvalue()) < 10_000

    with pytest.raises(BackupTooLargeError):
        read_archive(bomb, unpacked)

    assert list(unpacked.iterdir()) == []


def test_a_bomb_that_lies_about_its_size_is_a_broken_file(unpacked: Path) -> None:
    size = 2 * 1024 * 1024
    data = zipped(members() | {"wingman.db": bytes(size)}).getvalue()
    lying = data.replace(size.to_bytes(4, "little"), (100).to_bytes(4, "little"))
    assert lying != data

    with pytest.raises(BackupError, match="not as large as it says|cannot be unpacked"):
        read_archive(io.BytesIO(lying), unpacked)

    assert (unpacked / "wingman.db").stat().st_size <= 100


def test_a_picture_and_a_manifest_have_caps_of_their_own(
    unpacked: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(backup_archive, "MAX_IMAGE_BYTES", 20)
    with pytest.raises(BackupError, match="too large for a picture"):
        read_archive(zipped(members(**{"avatars/a1.png": PNG})), unpacked)

    monkeypatch.setattr(backup_archive, "MAX_MANIFEST_BYTES", 20)
    with pytest.raises(BackupError, match=r"manifest\.json is too large"):
        read_archive(zipped(members()), unpacked)


def test_too_many_files_are_refused(unpacked: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(backup_archive, "MAX_MEMBERS", 2)

    with pytest.raises(BackupTooLargeError, match="more than 2 files"):
        read_archive(zipped(members(**{"avatars/a1.png": PNG})), unpacked)


def test_a_full_drive_is_said_before_anything_is_written(
    unpacked: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    class Full:
        free = 10

    monkeypatch.setattr(backup_archive.shutil, "disk_usage", lambda _: Full)

    with pytest.raises(NotEnoughSpaceError):
        read_archive(zipped(members()), unpacked)

    assert list(unpacked.iterdir()) == []


def test_a_truncated_file_is_refused(tmp_path: Path, unpacked: Path) -> None:
    database = tmp_path / "snapshot.db"
    database.write_bytes(DATABASE * 100)
    data = zipped(backup_members(database, "0042")).getvalue()

    with pytest.raises(BackupError):
        read_archive(io.BytesIO(data[: len(data) // 2]), unpacked)


@pytest.mark.parametrize("name", ["avatars/a1.png", "manifest.json", "wingman.db"])
@pytest.mark.parametrize("more", [b"", b"\0"])
def test_a_member_longer_than_it_says_is_refused_without_unpacking_it(
    unpacked: Path, name: str, more: bytes
) -> None:
    """With the checksum of just the part it declares, so nothing else is wrong with it, or of
    the one byte more that is looked at."""
    honest = members(**{"avatars/a1.png": PNG})[name]
    data = zipped(members(**{"avatars/a1.png": PNG}) | {name: honest + bytes(100 * 1024 * 1024)})
    lying = declaring(data.getvalue(), name, size=len(honest), crc=zlib.crc32(honest + more))
    del data

    tracemalloc.start()
    try:
        with pytest.raises(BackupError, match="This backup is damaged"):
            read_archive(io.BytesIO(lying), unpacked)
        peak = tracemalloc.get_traced_memory()[1]
    finally:
        tracemalloc.stop()

    assert peak < 20 * 1024 * 1024


def test_a_member_shorter_than_it_says_is_refused(unpacked: Path) -> None:
    data = zipped(members()).getvalue()
    lying = declaring(data, "wingman.db", size=len(DATABASE) + 5, crc=zlib.crc32(DATABASE))

    with pytest.raises(BackupError, match="not as large as it says"):
        read_archive(io.BytesIO(lying), unpacked)


@pytest.mark.parametrize("cut", [100, 1_200_000])
def test_a_large_file_that_lost_its_start_is_refused(unpacked: Path, cut: int) -> None:
    """Every offset in it is then wrong, some to before the file."""
    data = zipped(members() | {"wingman.db": random.Random(1).randbytes(2_500_000)}).getvalue()

    with pytest.raises(BackupError):
        read_archive(io.BytesIO(data[cut:]), unpacked)


def with_offset(data: bytes, name: str, offset: int) -> bytes:
    """The zip with a zip64 offset for one member, past the four bytes of an ordinary one."""
    entry = data.index(b"PK\x01\x02")
    while data[entry + 46 : entry + 46 + len(name)] != name.encode():
        entry = data.index(b"PK\x01\x02", entry + 4)
    changed = bytearray(data)
    extra = struct.pack("<HHQ", 1, 8, offset)
    struct.pack_into("<H", changed, entry + 30, len(extra))
    struct.pack_into("<I", changed, entry + 42, 0xFFFFFFFF)
    changed[entry + 46 + len(name) : entry + 46 + len(name)] = extra
    end = changed.rindex(b"PK\x05\x06")
    size = struct.unpack_from("<I", changed, end + 12)[0]
    struct.pack_into("<I", changed, end + 12, size + len(extra))
    return bytes(changed)


@pytest.mark.parametrize("name", ["manifest.json", "wingman.db"])
@pytest.mark.parametrize("offset", [2**40, 2**63 - 1, 2**63, 2**64 - 1])
def test_an_offset_no_file_has_is_refused(
    tmp_path: Path, unpacked: Path, name: str, offset: int
) -> None:
    """From a real file: its seek fails in other ways than a buffer's."""
    path = tmp_path / "backup.zip"
    path.write_bytes(with_offset(zipped(members()).getvalue(), name, offset))

    with path.open("rb") as file, pytest.raises(BackupError):
        read_archive(file, unpacked)


def test_no_broken_file_is_anything_but_refused(tmp_path: Path) -> None:
    dice = random.Random(20261225)
    data = zipped(members(**{"avatars/a1.png": PNG})).getvalue()
    for number in range(400):
        broken = bytearray(data)
        for _ in range(dice.randint(1, 4)):
            broken[dice.randrange(len(broken))] = dice.randrange(256)
        target = tmp_path / str(number)
        target.mkdir()
        with contextlib.suppress(BackupError):
            read_archive(io.BytesIO(bytes(broken[dice.choice((0, 0, 7)) :])), target)


def many_members(count: int, *, zip64: bool) -> bytes:
    """A zip that says it holds one member and lists `count` of them."""
    buffer = zipped({f"{number:06}": b"" for number in range(count)})
    data = buffer.getvalue()
    end = data.rindex(b"PK\x05\x06")
    size, start = struct.unpack_from("<II", data, end + 12)
    if not zip64:
        return data[: end + 8] + struct.pack("<HH", 1, 1) + data[end + 12 :]
    record = struct.pack("<4sQ2H2I4Q", b"PK\x06\x06", 44, 45, 45, 0, 0, 1, 1, size, start)
    locator = struct.pack("<4sIQI", b"PK\x06\x07", 0, end, 1)
    last = struct.pack("<4s4H2IH", b"PK\x05\x06", 0, 0, 1, 1, 0xFFFFFFFF, 0xFFFFFFFF, 0)
    return data[:end] + record + locator + last


@pytest.mark.parametrize("zip64", [False, True])
def test_a_list_of_members_past_the_cap_is_not_even_read(
    unpacked: Path, monkeypatch: pytest.MonkeyPatch, zip64: bool
) -> None:
    class Counting(io.BytesIO):
        largest = 0

        def read(self, size: int | None = -1) -> bytes:
            data = super().read(size)
            self.largest = max(self.largest, len(data))
            return data

    monkeypatch.setattr(backup_archive, "MAX_DIRECTORY_BYTES", 70_000)
    source = Counting(many_members(5000, zip64=zip64))

    with pytest.raises(BackupTooLargeError, match="files, which is more than Wingman takes"):
        read_archive(source, unpacked)

    assert source.largest < 70_000


def test_as_many_files_as_a_backup_may_hold_fit_the_cap_on_their_list(unpacked: Path) -> None:
    longest = "achievement_icons/" + "x" * 64 + ".jpeg"
    assert (46 + len(longest)) * backup_archive.MAX_MEMBERS < backup_archive.MAX_DIRECTORY_BYTES


def test_a_drive_that_fills_up_while_unpacking_is_not_a_damaged_file(
    unpacked: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    def full(*_: object) -> None:
        raise OSError(errno.ENOSPC, os.strerror(errno.ENOSPC))

    monkeypatch.setattr(backup_archive, "_unpack", full)

    with pytest.raises(OSError, match=os.strerror(errno.ENOSPC)):
        read_archive(zipped(members()), unpacked)
