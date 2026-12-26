"""What `schema_pages.check` lets through has no statistics table for SQLite, whatever was done to
the file. The examples a hostile file is made of are in `test_backup_restore.py`."""

import random
import shutil
import sqlite3
import time
from contextlib import closing
from pathlib import Path

import pytest

from backup_files import execute, rows
from ultrastar_wingman.backup import schema_pages
from ultrastar_wingman.backup.archive import BackupError

STATISTICS = "SELECT count(*) FROM sqlite_master WHERE name LIKE 'sqlite~_stat%' ESCAPE '~'"


def refused(path: Path) -> bool:
    try:
        schema_pages.check(path)
    except BackupError:
        return True
    return False


def laid_out(path: Path, size: int) -> None:
    with closing(sqlite3.connect(path, isolation_level=None)) as connection:
        connection.execute(f"PRAGMA page_size = {size}")
        connection.execute("VACUUM")


def restated(path: Path, statement: str) -> None:
    """The statistics table under another statement, as a file's author can write it."""
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.execute("PRAGMA writable_schema = ON")
        connection.execute(
            "UPDATE sqlite_master SET sql = ? WHERE name = 'sqlite_stat1'", (statement,)
        )


@pytest.fixture
def sound(tmp_path: Path, migrated_database: Path) -> Path:
    path = tmp_path / "sound.db"
    shutil.copyfile(migrated_database, path)
    return path


def test_the_name_is_found_on_a_page_far_from_the_first(sound: Path) -> None:
    execute(sound, "ANALYZE")
    laid_out(sound, 1024)
    data = sound.read_bytes()
    assert data[100] == schema_pages.INTERIOR
    assert b"sqlite_stat" not in data[:1024]

    assert refused(sound)


def test_an_entry_that_goes_on_in_another_page_is_refused(sound: Path) -> None:
    """At every place the name could be split, from before the end of the page to behind it."""
    execute(sound, "ANALYZE")
    for length in range(3900, 4175, 5):
        split = sound.with_name("split.db")
        shutil.copyfile(sound, split)
        restated(split, f"CREATE TABLE /*{'x' * length}*/ sqlite_stat1(tbl,idx,stat)")
        assert refused(split), length

    # The entry alone is enough, whatever it is called.
    execute(sound, "DROP TABLE sqlite_stat1", f"CREATE TABLE a (b /*{'x' * 4100}*/)")
    laid_out(sound, 4096)
    assert refused(sound)


@pytest.mark.parametrize("pragma", ["page_size = 512", "encoding = 'UTF-16le'"])
def test_a_layout_wingman_has_no_use_for_is_refused(tmp_path: Path, pragma: str) -> None:
    other = tmp_path / "other.db"
    execute(other, f"PRAGMA {pragma}", "CREATE TABLE a (b)")

    assert refused(other)


@pytest.mark.parametrize("change", [1, 4096, 10 * 1024 * 1024, -1, -4096])
def test_a_file_of_another_length_than_it_says_is_refused(sound: Path, change: int) -> None:
    data = sound.read_bytes()
    sound.write_bytes(data + bytes(change) if change > 0 else data[:change])

    assert refused(sound)


def test_more_tables_than_a_schema_has_room_for_are_refused_at_once(sound: Path) -> None:
    with closing(sqlite3.connect(sound)) as connection, connection:
        connection.execute("PRAGMA writable_schema = ON")
        connection.executemany(
            "INSERT INTO sqlite_master VALUES ('table', ?, ?, 3, ?)",
            ((f"t{n}", f"t{n}", f"CREATE TABLE t{n} (a)") for n in range(100_000)),
        )

    began = time.monotonic()
    assert refused(sound)
    assert time.monotonic() - began < 1


def test_a_page_that_leads_back_is_refused(sound: Path) -> None:
    laid_out(sound, 1024)
    data = bytearray(sound.read_bytes())
    assert data[100] == schema_pages.INTERIOR
    last = int.from_bytes(data[108:112], "big")
    for target in (0, 1, len(data) // 1024 + 1, 2**32 - 1):
        data[108:112] = target.to_bytes(4, "big")
        sound.write_bytes(data)
        assert refused(sound), target
    data[108:112] = last.to_bytes(4, "big")
    sound.write_bytes(data)
    assert not refused(sound)


def has_statistics(path: Path) -> bool:
    """Whether SQLite finds one, by its list or by the name. A file it cannot read has none."""
    with closing(sqlite3.connect(f"{path.as_uri()}?mode=ro&immutable=1", uri=True)) as connection:
        deadline = time.monotonic() + 5
        connection.set_progress_handler(lambda: time.monotonic() > deadline, 1000)
        try:
            if connection.execute(STATISTICS).fetchone() != (0,):
                return True
        except (sqlite3.Error, UnicodeDecodeError):
            # The second in putting a broken name into words.
            pass
        for name in ("sqlite_stat1", "sqlite_stat4"):
            try:
                connection.execute(f"SELECT 1 FROM {name} LIMIT 1").fetchall()
                return True
            except UnicodeDecodeError:
                pass
            except sqlite3.Error as error:
                if "no such table" not in str(error) and "malformed" not in str(error):
                    return "sqlite_stat" in str(error)
    return False


def schema_pages_of(data: bytes, size: int) -> list[int]:
    """Where they begin, for a sound file of two levels."""
    if data[100] == schema_pages.LEAF:
        return [0]
    return [0] + [(child - 1) * size for child in schema_pages._children(data[:size], 100, size)]


@pytest.mark.parametrize("analyzed", [False, True], ids=["without", "with"])
@pytest.mark.parametrize("size", [1024, 4096])
def test_what_is_let_through_has_no_statistics_table(
    sound: Path, tmp_path: Path, size: int, analyzed: bool
) -> None:
    """By breaking files at random and asking SQLite, which is what the argument is about."""
    if analyzed:
        execute(sound, "ANALYZE")
    laid_out(sound, size)
    assert bool(rows(sound, STATISTICS)[0][0]) is analyzed
    data = sound.read_bytes()
    pages = schema_pages_of(data, size)
    dice = random.Random(size + analyzed)
    mutant = tmp_path / "mutant.db"
    let_through = 0
    for _ in range(1500):
        broken = bytearray(data)
        for _ in range(dice.choice((1, 1, 2, 4))):
            page = dice.choice(pages)
            start = page + (100 if page == 0 else 0)
            match dice.randrange(6):
                case 0:  # anywhere in the page
                    broken[page + dice.randrange(size)] = dice.randrange(256)
                case 1:  # one bit
                    broken[page + dice.randrange(size)] ^= 1 << dice.randrange(8)
                case 2:  # the file's header, or a page's own
                    broken[dice.choice((dice.randrange(100), start + dice.randrange(12)))] = (
                        dice.randrange(256)
                    )
                case 3:  # the place of an entry
                    where = start + 8 + 2 * dice.randrange(20)
                    broken[where : where + 2] = dice.randrange(size).to_bytes(2, "big")
                case 4:  # a page another one leads to
                    child = dice.randrange(len(data) // size + 2)
                    broken[start + 8 : start + 12] = child.to_bytes(4, "big")
                case _:  # one page in the place of another
                    other = dice.randrange(1, len(data) // size) * size
                    if page:
                        broken[page : page + size] = data[other : other + size]
        mutant.write_bytes(broken)
        if refused(mutant):
            continue
        let_through += 1
        assert not has_statistics(mutant)
    # The test says something only where files get through at all.
    assert let_through > 100 or analyzed
