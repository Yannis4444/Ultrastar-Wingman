"""Migrations 0041 (`removed_songs`) and 0042 (the names of a duet's parts) over a library that
is already there."""

import asyncio
import sqlite3
from pathlib import Path

from alembic import command
from alembic.config import Config

from ultrastar_wingman.db import migrations_dir
from ultrastar_wingman.songs.model import RemovedSong


async def _alembic(database: Path, revision: str, *, down: bool = False) -> None:
    """Alembic is sync and opens its own event loop, so it runs in a worker thread."""
    config = Config()
    config.set_main_option("script_location", str(migrations_dir()))
    url = f"sqlite+aiosqlite:///{database}"
    # Alembic reads options through ConfigParser: a literal % must be escaped.
    config.set_main_option("sqlalchemy.url", url.replace("%", "%%"))
    await asyncio.to_thread(command.downgrade if down else command.upgrade, config, revision)


def _columns(database: Path, table: str = "removed_songs") -> dict[str, bool]:
    """The table's columns and whether each may be empty; nothing without the table."""
    with sqlite3.connect(database) as connection:
        rows = connection.execute(f"PRAGMA table_info({table})").fetchall()
    return {row[1]: not row[3] for row in rows}


def _count(database: Path, table: str) -> int:
    with sqlite3.connect(database) as connection:
        return int(connection.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0])


def _add_song(database: Path) -> None:
    with sqlite3.connect(database) as connection:
        connection.execute(
            "INSERT INTO songs (id, source, title, artist, fingerprint, directory, txt_file,"
            " created_at, updated_at) VALUES ('local:1', 'local', 'T', 'A', 'a|t', '/s',"
            " '/s/t.txt', '2026-01-01', '2026-01-01')"
        )


async def test_0041_adds_an_empty_table_as_the_model_has_it_and_takes_it_away_again(
    tmp_path: Path,
) -> None:
    database = tmp_path / "wingman.db"
    await _alembic(database, "0040")
    _add_song(database)

    await _alembic(database, "0041")

    model = {column.name: column.nullable for column in RemovedSong.__table__.columns}
    assert _columns(database) == model
    assert (_count(database, "songs"), _count(database, "removed_songs")) == (1, 0)

    await _alembic(database, "0040", down=True)
    assert _columns(database) == {}
    assert _count(database, "songs") == 1


async def test_0042_adds_the_two_singer_names_empty_and_takes_them_away_again(
    tmp_path: Path,
) -> None:
    database = tmp_path / "wingman.db"
    await _alembic(database, "0041")
    _add_song(database)
    before = _columns(database, "songs")

    await _alembic(database, "0042")

    assert _columns(database, "songs") == before | {"duet_singer_1": True, "duet_singer_2": True}
    with sqlite3.connect(database) as connection:
        names = connection.execute("SELECT duet_singer_1, duet_singer_2 FROM songs").fetchall()
    # A song scanned before the columns existed: the next scan fills them.
    assert names == [(None, None)]

    await _alembic(database, "0041", down=True)
    assert _columns(database, "songs") == before
    assert _count(database, "songs") == 1
