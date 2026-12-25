"""What a backup does to a database file: copy the running one, check a stranger's, and make a
restored one at home in this data folder. Sync, for a worker thread, and never on the database
Wingman has open but to read it.

A database is a program as much as a file: a trigger runs whenever Wingman writes, a view
whenever it reads, and either can run forever or do something nobody asked for. Wingman's own
has neither, so a file with one is refused before anything else is read from it."""

import os
import shutil
import sqlite3
import time
from collections.abc import Collection, Iterator
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path, PureWindowsPath

from sqlalchemy import URL, Connection, create_engine, delete, select, update

from ..achievements.model import Achievement
from ..auth.model import UserSession
from ..db import Base
from ..downloads.model import FAILED, RESTORED_ERROR, UNFINISHED, Download
from ..players.model import AVATAR_MANUAL, Player
from .archive import damaged

# How long one look into an uploaded database may take, all statements together. The full check of
# a few megabytes is far below a second; this only ends what would never end by itself, while no
# other backup can be made or taken in.
READING_SECONDS = 120.0


def _read_only(path: Path) -> str:
    """The address `sqlite3.connect` opens without ever writing. `as_uri` escapes what a path
    may hold and an address may not (`#`, `?`, `%`)."""
    return f"{path.absolute().as_uri()}?mode=ro"


@contextmanager
def _stranger(path: Path) -> Iterator[sqlite3.Connection]:
    """A file somebody uploaded, open for reading. Everything that is wrong with it, now or in
    what the caller asks of it, is a `BackupError`."""
    deadline = time.monotonic() + READING_SECONDS
    try:
        with closing(sqlite3.connect(_read_only(path), uri=True)) as connection:
            # Asked every so many steps of a statement; `True` ends it.
            connection.set_progress_handler(lambda: time.monotonic() > deadline, 10_000)
            # No function with side effects out of a schema. Extensions are off by default.
            connection.execute("PRAGMA trusted_schema = OFF")
            # The list itself is no table a file could put something else in the place of. A
            # virtual table is a program too, and like the other two has no page of its own. The
            # statement has to be of its row's type, which not every SQLite compares by itself.
            programs = connection.execute(
                "SELECT count(*) FROM sqlite_master"
                " WHERE type NOT IN ('table', 'index') OR coalesce(rootpage, 0) = 0"
                " OR NOT (sql IS NULL OR sql LIKE 'CREATE TABLE %'"
                " OR sql LIKE 'CREATE INDEX %' OR sql LIKE 'CREATE UNIQUE INDEX %')"
            ).fetchone()[0]
            if programs:
                raise damaged("its database holds something Wingman never puts in one")
            yield connection
    except sqlite3.Error as error:
        if is_full(error):
            raise
        if _code(error) == sqlite3.SQLITE_INTERRUPT:
            raise damaged("reading its database does not come to an end") from error
        raise damaged("its database cannot be read") from error


def _code(error: BaseException) -> int:
    """SQLite's primary result code, `0` for an error without one."""
    return int(getattr(error, "sqlite_errorcode", 0) or 0) & 0xFF


def is_full(error: BaseException) -> bool:
    """Whether SQLite, or SQLAlchemy on its behalf, ran out of room on the drive."""
    return _code(getattr(error, "orig", None) or error) == sqlite3.SQLITE_FULL


def snapshot(database: Path, target: Path) -> None:
    """A copy of the running database, as it is at one moment, without the login sessions.

    SQLite's own backup, so a write arriving meanwhile waits and the copy is never half of one.
    All in one go: a few megabytes take less than the five seconds a writer waits."""
    with (
        closing(sqlite3.connect(_read_only(database), uri=True)) as live,
        # `VACUUM` runs in no transaction, and the module opens one by itself otherwise.
        closing(sqlite3.connect(target, isolation_level=None)) as copy,
    ):
        live.backup(copy)
        copy.execute("DELETE FROM sessions")
        # A deleted row stays readable in the file until its page is used again.
        copy.execute("VACUUM")


def revision(database: Path) -> str:
    """The version `alembic` left in the file. Raises `BackupError` for a file without one."""
    with _stranger(database) as connection:
        rows = connection.execute("SELECT version_num FROM alembic_version LIMIT 2").fetchall()
    if len(rows) != 1:
        raise damaged("its database does not say which version it is")
    return str(rows[0][0])


def check(database: Path, expected_revision: str) -> None:
    """Refuse a file that is no sound Wingman database of the version the manifest names."""
    if revision(database) != expected_revision:
        raise damaged("its database is not the one it was made with")
    with _stranger(database) as connection:
        # The whole check and not `quick_check`, which leaves out whether an index matches its
        # table. It takes well under a second for a database of this size.
        result = connection.execute("PRAGMA integrity_check(1)").fetchall()
    if result != [("ok",)]:
        raise damaged("its database is broken")


def copy(source: Path, target: Path) -> None:
    """The file as it is, safely on the disk."""
    shutil.copyfile(source, target)
    settle(target)


def settle(path: Path) -> None:
    """Have the drive really write the file: a name that outlives a power cut must not lead to
    contents that did not."""
    with path.open("rb+") as file:
        os.fsync(file.fileno())


def move_in(
    database: Path, avatars: Path, icons: Path, *, avatars_home: Path, icons_home: Path
) -> None:
    """Make a restored database, already at this Wingman's version, fit this data folder.

    `avatars` and `icons` hold the backup's pictures now, and the `_home` ones are where they
    will be once it has taken the place of the data. The pictures' paths are rewritten to that,
    everybody is logged out, and a download that was still on its way has failed: what somebody
    queued before the backup should not start by itself today."""
    engine = create_engine(URL.create("sqlite", database=str(database)))
    try:
        with engine.begin() as connection:
            _refuse_other_tables(connection)
            _rehome_avatars(connection, avatars, avatars_home)
            _rehome_icons(connection, icons, icons_home)
            connection.execute(delete(UserSession))
            connection.execute(
                update(Download)
                .where(Download.status.in_(UNFINISHED))
                .values(status=FAILED, error=RESTORED_ERROR, updated_at=datetime.now(UTC))
            )
    finally:
        engine.dispose()


def _refuse_other_tables(connection: Connection) -> None:
    """Refuse a database whose tables are not the ones this Wingman reads: every start on it
    would fail. Only a file somebody made up has them, because migrations made all others.

    The names of the columns and which of them are the key, both exactly: one too few breaks
    every read, one too many can break every insert. Not their types, which SQLite does not hold
    a value to. A table Wingman does not know is left alone, as nothing asks for it."""
    for name, table in Base.metadata.tables.items():
        found = {
            # `None` for a column SQLite computes itself, which takes no value.
            row[1]: row[5] > 0 if row[6] == 0 else None
            for row in connection.exec_driver_sql(f'PRAGMA table_xinfo("{name}")')
        }
        if found != {column.name: column.primary_key for column in table.columns}:
            raise damaged(f"the table '{name}' in its database is not Wingman's")


def _rehome_avatars(connection: Connection, pictures: Path, home: Path) -> None:
    rows = connection.execute(
        select(Player.id, Player.avatar_file).where(Player.avatar_file.is_not(None))
    ).all()
    names = [path.name for path in pictures.iterdir()]
    for player_id, stored in rows:
        name = _find(names, str(stored))
        values: dict[str, str | None] = {"avatar_file": None if name is None else str(home / name)}
        if name is None:
            # As if there had never been one, so the next single sign-on login brings the
            # provider's again instead of asking whether the lost one has changed.
            values |= {
                "avatar_source": AVATAR_MANUAL,
                "avatar_source_url": None,
                "avatar_source_etag": None,
            }
        connection.execute(update(Player).where(Player.id == player_id).values(values))


def _rehome_icons(connection: Connection, pictures: Path, home: Path) -> None:
    rows = connection.execute(
        select(Achievement.id, Achievement.icon_file).where(Achievement.icon_file.is_not(None))
    ).all()
    names = [path.name for path in pictures.iterdir()]
    for achievement_id, stored in rows:
        name = _find(names, str(stored))
        connection.execute(
            update(Achievement)
            .where(Achievement.id == achievement_id)
            .values(icon_file=None if name is None else str(home / name))
        )


def _find(names: Collection[str], stored: str) -> str | None:
    """The file in the backup a stored path means: the one of that name, else one of that stem,
    the id. A picture replaced by one of another format while the backup was being made is in it
    under the new name.

    `PureWindowsPath` on every system, because it takes both separators: the path was written on
    the machine the backup comes from, which need not be this kind."""
    path = PureWindowsPath(stored)
    if path.name in names:
        return path.name
    return next((name for name in sorted(names) if Path(name).stem == path.stem), None)
