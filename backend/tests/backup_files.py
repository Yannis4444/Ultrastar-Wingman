"""What the backup tests build archives and data folders out of. No test itself."""

import io
import sqlite3
import struct
import zipfile
from collections.abc import Mapping
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path

from ultrastar_wingman.backup.archive import MANIFEST_FILE, Manifest

CREATED_AT = datetime(2026, 12, 24, 20, 0, tzinfo=UTC)

# The smallest thing the upload rules take for a picture: the signature and a header of 1x1.
PNG = b"\x89PNG\r\n\x1a\n" + b"\x00\x00\x00\x0dIHDR" + b"\x00\x00\x00\x01" * 2 + b"\x08\x06\0\0\0"
JPEG = b"\xff\xd8\xff\xc0\x00\x11\x08\x00\x01\x00\x01\x03"


def manifest(schema_revision: str, **fields: object) -> Manifest:
    values: dict[str, object] = {
        "app_version": "1.2.3",
        "schema_revision": schema_revision,
        "created_at": CREATED_AT,
    }
    return Manifest.model_validate(values | fields)


def zipped(members: Mapping[str, bytes]) -> io.BytesIO:
    """A zip built by hand, so a test can put things in it that Wingman never would."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in members.items():
            archive.writestr(name, data)
    buffer.seek(0)
    return buffer


def backup_members(database: Path, schema_revision: str) -> dict[str, bytes]:
    """The members of a sound backup of `database`, for a test to break."""
    return {
        MANIFEST_FILE: manifest(schema_revision).model_dump_json().encode(),
        "wingman.db": database.read_bytes(),
    }


def rows(database: Path, query: str) -> list[tuple[object, ...]]:
    with closing(sqlite3.connect(database)) as connection:
        return connection.execute(query).fetchall()


def execute(database: Path, *statements: str) -> None:
    with closing(sqlite3.connect(database)) as connection, connection:
        for statement in statements:
            connection.execute(statement)


def declaring(data: bytes, name: str, *, size: int, crc: int) -> bytes:
    """The zip with another size and checksum in both headers of one member."""
    changed = bytearray(data)
    for signature, crc_at, name_at in ((b"PK\x03\x04", 14, 30), (b"PK\x01\x02", 16, 46)):
        start = data.find(signature)
        while data[start + name_at : start + name_at + len(name)] != name.encode():
            start = data.index(signature, start + 4)
        struct.pack_into("<I", changed, start + crc_at, crc)
        struct.pack_into("<I", changed, start + crc_at + 8, size)
    return bytes(changed)


def full_drive_error() -> sqlite3.Error:
    """What SQLite raises when it cannot write any more, from SQLite itself."""
    with closing(sqlite3.connect(":memory:")) as connection:
        connection.execute("PRAGMA max_page_count = 1")
        try:
            connection.execute("CREATE TABLE a (b)")
        except sqlite3.Error as error:
            return error
    raise AssertionError("that did not fill it")
