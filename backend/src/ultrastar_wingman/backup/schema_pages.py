"""A look at an uploaded database's schema before SQLite takes it in.

SQLite reads the tables `sqlite_stat1` and its kind by itself while it takes in a schema, before
anything can be asked of the file, and a computed column in one is evaluated then. A dozen short
ones, each naming the one before twice, last for days, and neither a deadline nor any limit of
SQLite's ends that. There is no switch for it, so a file with such a table must not be opened.

Why a file that `check` lets through has none:

* SQLite reaches the schema only through page 1 and the child pointers of its b-tree, and `check`
  follows every one of them.
* Every page it can reach that way is searched for the name, whole, the unused bytes included.
* An entry lies in one piece in its page, because one that goes on elsewhere is refused. So the
  statement in it, from which SQLite takes the table's name, cannot hide the name by being split.
* What `check` might read otherwise than SQLite does is refused, never guessed at.

The rows are not looked at: the name may stand in a comment on a song, and is nobody's business
there. The file is only read. The format is https://www.sqlite.org/fileformat2.html.
"""

import re
from pathlib import Path
from typing import BinaryIO

from .archive import BackupError, damaged

MAGIC = b"SQLite format 3\0"
HEADER_BYTES = 100
UTF_8 = 1
INTERIOR, LEAF = 0x05, 0x0D

# SQLite allows pages of 512 bytes too, but a statement of Wingman's own would not fit one.
PAGE_SIZES = tuple(1024 << step for step in range(7))
# The page that holds this byte is SQLite's for locking the file, and never used.
LOCK_BYTE = 0x40000000

# Wingman's schema has been 12 KB at most, over all versions. This bounds the pages SQLite reads
# for the schema, not the entries it parses: cells may overlap, so a crafted file fits tens of
# thousands of entries in here, and what ends SQLite's parsing of those is the reading deadline.
MAX_SCHEMA_BYTES = 256 * 1024

STATISTICS = re.compile(rb"sqlite_stat", re.IGNORECASE)


def check(path: Path) -> None:
    """Refuse a file with a statistics table, or whose schema is not laid out as SQLite lays out
    one of Wingman's. Raises `BackupError`."""
    with path.open("rb") as file:
        header = file.read(HEADER_BYTES)
        if len(header) < HEADER_BYTES or not header.startswith(MAGIC):
            raise _unreadable()
        size = _number(header, 16, 2)
        size = 65536 if size == 1 else size
        pages = _number(header, 28, 4)
        if (
            size not in PAGE_SIZES
            or _number(header, 56, 4) != UTF_8
            # SQLite trusts the number of pages only where these two agree.
            or header[24:28] != header[92:96]
            # Exactly as long as it says: more is nothing SQLite would ever read.
            or path.stat().st_size != pages * size
        ):
            raise _unreadable()
        # Some builds of SQLite set a few bytes aside at the end of every page.
        usable = size - header[20]
        waiting, seen = [1], {1}
        while waiting:
            number = waiting.pop()
            page = _page(file, number, size)
            if STATISTICS.search(page):
                raise damaged("its database holds something Wingman never puts in one")
            for child in _children(page, HEADER_BYTES if number == 1 else 0, usable):
                if (
                    not 1 < child <= pages
                    or child == LOCK_BYTE // size + 1
                    or child in seen
                    or (len(seen) + 1) * size > max(MAX_SCHEMA_BYTES, 4 * size)
                ):
                    raise _unreadable()
                seen.add(child)
                waiting.append(child)


def _page(file: BinaryIO, number: int, size: int) -> bytes:
    file.seek((number - 1) * size)
    page = file.read(size)
    if len(page) != size:
        raise _unreadable()
    return page


def _children(page: bytes, start: int, usable: int) -> list[int]:
    """The pages an interior page leads to. None for a leaf, once each of its entries is known to
    lie in it whole."""
    kind = page[start]
    if kind not in (INTERIOR, LEAF):
        raise _unreadable()
    cells = _number(page, start + 3, 2)
    pointers = start + (12 if kind == INTERIOR else 8)
    first = pointers + 2 * cells
    if first > usable:
        raise _unreadable()
    offsets = [_number(page, pointers + 2 * cell, 2) for cell in range(cells)]
    if any(not first <= offset <= usable - 4 for offset in offsets):
        raise _unreadable()
    if kind == INTERIOR:
        return [_number(page, offset, 4) for offset in (*offsets, start + 8)]
    for offset in offsets:
        payload, after = _varint(page, offset, usable)
        _, after = _varint(page, after, usable)
        # The first is SQLite's own rule for when an entry goes on in another page.
        if payload > usable - 35 or after + payload > usable:
            raise _unreadable()
    return []


def _varint(page: bytes, offset: int, usable: int) -> tuple[int, int]:
    """The number there, and where it ends. SQLite writes up to nine bytes; three hold every
    length and every row number a schema of this size has."""
    value = 0
    for position in range(offset, min(offset + 3, usable)):
        value = value << 7 | page[position] & 0x7F
        if page[position] < 0x80:
            return value, position + 1
    raise _unreadable()


def _number(data: bytes, offset: int, length: int) -> int:
    return int.from_bytes(data[offset : offset + length], "big")


def _unreadable() -> BackupError:
    return damaged("its database cannot be read")
