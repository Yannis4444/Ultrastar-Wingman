"""What a backup does to a database file: copy the running one, take the rows out of a stranger's,
and make a restored one at home in this data folder. Sync, for a worker thread, and never on the
database Wingman has open but to read it.

A database is a program as much as a file. Its schema can hold a trigger, a view, an index over an
expression, a computed column or a constraint, and each of them runs when Wingman reads or writes:
for as long as it likes, or doing something nobody asked for. So Wingman never works on the schema
of an uploaded file. `transplant` moves its rows into a database of Wingman's own, and that is the
one that is laid ready, migrated and restored."""

import json
import os
import shutil
import sqlite3
import time
from collections.abc import Callable, Collection, Iterable, Iterator
from contextlib import closing, contextmanager
from datetime import UTC, datetime
from pathlib import Path, PureWindowsPath

from sqlalchemy import URL, Connection, create_engine, delete, select, update

from ..achievements.model import Achievement
from ..auth.model import UserSession
from ..config import sqlite_url
from ..db import upgrade_to
from ..downloads.model import FAILED, RESTORED_ERROR, UNFINISHED, Download
from ..players.model import AVATAR_MANUAL, Player
from . import schema_pages
from .archive import BackupError, damaged

# How long reading an uploaded database may take, all of it together. A few megabytes are read in
# well under a second; this only ends what would never end by itself, while no other backup can
# be made or taken in.
READING_SECONDS = 120.0

# The longest value in it. The longest Wingman writes are the conditions of an achievement
# (`achievements/archive.py` takes 256 KB) and what yt-dlp said about a failed download.
MAX_VALUE_BYTES = 4 * 1024 * 1024
# The same while SQLite takes in the schema. The longest statement Wingman ever had in one is 661
# bytes.
MAX_SCHEMA_VALUE_BYTES = 4000


def _read_only(path: Path) -> str:
    """The address `sqlite3.connect` opens without ever writing. `as_uri` escapes what a path
    may hold and an address may not (`#`, `?`, `%`)."""
    return f"{path.absolute().as_uri()}?mode=ro"


@contextmanager
def _stranger(path: Path) -> Iterator[sqlite3.Connection]:
    """A file somebody uploaded, open for reading. Everything that is wrong with it, now or in
    what the caller asks of it, is a `BackupError`.

    What bounds the time: SQLite only parses the schema (`schema_pages`), and the callers read
    rows without anything of the schema being evaluated. So one row costs no more than copying
    its values, which are bounded, and between two rows there is the deadline."""
    deadline = time.monotonic() + READING_SECONDS
    schema_pages.check(path)
    try:
        # `immutable`: nobody else has it, so SQLite needs no lock and leaves no file beside it,
        # which it otherwise does for a database in WAL mode.
        with closing(sqlite3.connect(f"{_read_only(path)}&immutable=1", uri=True)) as connection:
            # Asked every so many steps of a statement; `True` ends it. Never within a step, nor
            # within one row's expressions, so it is no bound for those.
            connection.set_progress_handler(lambda: time.monotonic() > deadline, 10_000)
            connection.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, MAX_SCHEMA_VALUE_BYTES)
            # Nothing should evaluate one of the file's patterns. If something did, a long one
            # takes the square of its length.
            connection.setlimit(sqlite3.SQLITE_LIMIT_LIKE_PATTERN_LENGTH, 50)
            # No function with side effects out of a schema. Extensions are off by default.
            connection.execute("PRAGMA trusted_schema = OFF")
            # The first query, which has SQLite take in the schema. A view in the place of a table
            # would run when it is read, and so would a virtual table. Neither has a page of its
            # own, and the statement has to be of its row's type, which not every SQLite compares
            # by itself.
            programs = connection.execute(
                "SELECT count(*) FROM sqlite_master"
                " WHERE type NOT IN ('table', 'index') OR coalesce(rootpage, 0) = 0"
                " OR NOT (sql IS NULL OR sql LIKE 'CREATE TABLE %'"
                " OR sql LIKE 'CREATE INDEX %' OR sql LIKE 'CREATE UNIQUE INDEX %')"
            ).fetchone()[0]
            if programs:
                raise damaged("its database holds something Wingman never puts in one")
            connection.setlimit(sqlite3.SQLITE_LIMIT_LENGTH, MAX_VALUE_BYTES)
            yield connection
    except UnicodeDecodeError as error:
        # What went wrong, in words that quote a broken name out of the file.
        raise damaged("its database cannot be read") from error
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
        if copy.execute("PRAGMA encoding").fetchone() != ("UTF-8",):
            # Only where somebody converted it by hand, and a restore refuses it.
            raise BackupError(
                "Wingman's database stores its text in a way a backup cannot hold. "
                "Close Wingman and copy its data folder by hand instead."
            )
        copy.execute("DELETE FROM sessions")
        # Only there where somebody ran `ANALYZE` by hand, and a restore refuses them.
        for (name,) in copy.execute(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'sqlite~_stat%'"
            " ESCAPE '~'"
        ).fetchall():
            copy.execute(f'DROP TABLE "{name}"')
        # As SQLite lays out a new one, whatever the live one was converted to: a restore does not
        # take every layout. The size changes with the `VACUUM`, and in WAL mode it cannot.
        copy.execute("PRAGMA journal_mode = DELETE")
        copy.execute("PRAGMA page_size = 4096")
        # A deleted row stays readable in the file until its page is used again.
        copy.execute("VACUUM")


def revision(database: Path) -> str:
    """The version `alembic` left in one of Wingman's own files."""
    try:
        with closing(sqlite3.connect(_read_only(database), uri=True)) as connection:
            return _revision(connection)
    except sqlite3.Error as error:
        raise damaged("its database cannot be read") from error


def _revision(connection: sqlite3.Connection) -> str:
    rows = connection.execute(
        "SELECT version_num FROM alembic_version NOT INDEXED LIMIT 2"
    ).fetchall()
    if len(rows) != 1:
        raise damaged("its database does not say which version it is")
    return str(rows[0][0])


def transplant(uploaded: Path, target: Path, expected_revision: str) -> None:
    """Move the rows of an uploaded database into a new one that Wingman's own migrations make at
    `target`, of the version the manifest names. Raises `BackupError` for a file that is no
    Wingman database of that version.

    Of the uploaded file only tables are read, each from its first row to its last, and only the
    columns Wingman has, once it is known that they are plain ones. So nothing its schema says
    is ever carried out: no constraint, no index, no computed column, no table Wingman does not
    know. What the rows have to fulfil is what Wingman's own schema asks of every row."""
    with _stranger(uploaded) as stranger:
        _refuse_other_columns(stranger, "alembic_version", ["version_num"])
        if _revision(stranger) != expected_revision:
            raise damaged("its database is not the one it was made with")
        upgrade_to(sqlite_url(target), expected_revision)
        with closing(sqlite3.connect(target)) as fresh:
            tables = _tables(fresh)
            for name, columns in tables.items():
                _refuse_other_columns(stranger, name, list(columns))
            # An honest file is larger than all the text in it. One whose rows share their pages
            # is not, and could fill the drive out of a few megabytes.
            left = uploaded.stat().st_size
            with fresh:
                for name in tables:
                    # The rows a migration puts in: the backup has its own, or had them deleted.
                    fresh.execute(f'DELETE FROM "{name}"')
                for name, columns in tables.items():
                    if name == UserSession.__tablename__:
                        continue
                    names = ", ".join(f'"{column}"' for column in columns)
                    reader = _Reader(name, list(columns.values()), left)
                    # Closed whatever happens: a statement that is not through keeps the file
                    # open, and Windows then deletes neither it nor its folder.
                    with closing(
                        stranger.execute(f'SELECT {names} FROM "{name}" NOT INDEXED')
                    ) as found:
                        fresh.executemany(
                            f'INSERT INTO "{name}" ({names})'
                            f" VALUES ({', '.join('?' * len(columns))})",
                            reader.checked(found),
                        )
                    left = reader.left
            if fresh.execute("PRAGMA integrity_check(1)").fetchall() != [("ok",)]:
                raise damaged("its database is broken")
    settle(target)


def _tables(connection: sqlite3.Connection) -> dict[str, dict[str, str]]:
    """The columns of every table of Wingman's and the type each was declared with."""
    names = connection.execute(
        "SELECT name FROM sqlite_master WHERE type = 'table'"
        " AND name NOT LIKE 'sqlite~_%' ESCAPE '~' AND name <> 'alembic_version'"
    ).fetchall()
    return {
        name: {row[1]: row[2] for row in connection.execute(f'PRAGMA table_xinfo("{name}")')}
        for (name,) in names
    }


def _refuse_other_columns(
    stranger: sqlite3.Connection, table: str, columns: Collection[str]
) -> None:
    """The names, all of them and no more, and none that SQLite computes itself: reading that one
    would run what its schema says."""
    found = stranger.execute(f'PRAGMA table_xinfo("{table}")').fetchall()
    if sorted(row[1] for row in found) != sorted(columns) or any(row[6] for row in found):
        raise damaged(f"the table '{table}' in its database is not Wingman's")


class _Reader:
    """The rows of one uploaded table, each value held to what its column is declared as. SQLite
    does not do that, and SQLAlchemy trusts it: a date that is none, or conditions that are no
    JSON, would fail wherever Wingman next reads the row."""

    def __init__(self, table: str, types: list[str], left: int) -> None:
        self._table = table
        self._fits = [FITS[declared.partition("(")[0]] for declared in types]
        self.left = left

    def checked(self, rows: Iterable[tuple[object, ...]]) -> Iterator[tuple[object, ...]]:
        for row in rows:
            for value, fits in zip(row, self._fits, strict=True):
                # `None` is for the column's own NOT NULL to refuse.
                if value is not None and not fits(value):
                    raise damaged(f"a value in the table '{self._table}' is not Wingman's")
                if isinstance(value, str):
                    self.left -= len(value)
            if self.left < 0:
                raise damaged("its database is not as large as what is in it")
            yield row


def _is_text(value: object) -> bool:
    return isinstance(value, str)


def _is_whole(value: object) -> bool:
    return isinstance(value, int)


def _is_number(value: object) -> bool:
    return isinstance(value, int | float)


def _is_moment(value: object) -> bool:
    """As SQLAlchemy writes one: without a zone, which Wingman could compare with none of its
    own."""
    try:
        return isinstance(value, str) and datetime.fromisoformat(value).tzinfo is None
    except ValueError:
        return False


def _is_json(value: object) -> bool:
    try:
        # And back again, because JSON can spell half a surrogate pair and no answer carry it.
        return isinstance(value, str) and bool(
            json.dumps(json.loads(value), ensure_ascii=False).encode()
        )
    except (ValueError, RecursionError):
        return False


# Every type a migration has ever declared a column with, up to its length. A test holds this
# to all of them.
FITS: dict[str, Callable[[object], bool]] = {
    "TEXT": _is_text,
    "VARCHAR": _is_text,
    "INTEGER": _is_whole,
    "BOOLEAN": _is_whole,
    "FLOAT": _is_number,
    "DATETIME": _is_moment,
    "JSON": _is_json,
}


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
