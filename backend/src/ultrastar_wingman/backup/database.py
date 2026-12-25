"""What a backup does to a database file: copy the running one, check a stranger's, and make a
restored one at home in this data folder. Sync, for a worker thread, and never on the database
Wingman has open but to read it."""

import sqlite3
from collections.abc import Iterable
from contextlib import closing
from datetime import UTC, datetime
from pathlib import Path, PureWindowsPath

from sqlalchemy import URL, Connection, create_engine, delete, inspect, select, update

from ..achievements.model import Achievement
from ..auth.model import UserSession
from ..db import Base
from ..downloads.model import FAILED, RESTORED_ERROR, UNFINISHED, Download
from ..players.model import AVATAR_MANUAL, Player
from .archive import damaged


def _read_only(path: Path) -> str:
    """The address `sqlite3.connect` opens without ever writing. `as_uri` escapes what a path
    may hold and an address may not (`#`, `?`, `%`)."""
    return f"{path.absolute().as_uri()}?mode=ro"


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
    try:
        with closing(sqlite3.connect(_read_only(database), uri=True)) as connection:
            rows = connection.execute("SELECT version_num FROM alembic_version").fetchall()
    except sqlite3.Error as error:
        raise damaged("its database cannot be read") from error
    if len(rows) != 1:
        raise damaged("its database does not say which version it is")
    return str(rows[0][0])


def check(database: Path, expected_revision: str) -> None:
    """Refuse a file that is no sound Wingman database of the version the manifest names."""
    if revision(database) != expected_revision:
        raise damaged("its database is not the one it was made with")
    try:
        with closing(sqlite3.connect(_read_only(database), uri=True)) as connection:
            # The whole check and not `quick_check`, which leaves out whether an index matches
            # its table. It takes well under a second for a database of this size.
            result = connection.execute("PRAGMA integrity_check(1)").fetchall()
    except sqlite3.Error as error:
        raise damaged("its database cannot be read") from error
    if result != [("ok",)]:
        raise damaged("its database is broken")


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
            if missing := set(Base.metadata.tables) - set(inspect(connection).get_table_names()):
                # Only a file somebody made up: every table comes from a migration.
                raise damaged(f"its database lacks {', '.join(sorted(missing))}")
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
    names = _by_stem(pictures.iterdir())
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
    names = _by_stem(pictures.iterdir())
    for achievement_id, stored in rows:
        name = _find(names, str(stored))
        connection.execute(
            update(Achievement)
            .where(Achievement.id == achievement_id)
            .values(icon_file=None if name is None else str(home / name))
        )


def _by_stem(paths: Iterable[Path]) -> dict[str, str]:
    return {path.stem: path.name for path in paths}


def _find(names: dict[str, str], stored: str) -> str | None:
    """The file in the backup a stored path means. By its stem, the id: a picture replaced by
    one of another format while the backup was being made is in it under the new name.

    `PureWindowsPath` on every system, because it takes both separators: the path was written on
    the machine the backup comes from, which need not be this kind."""
    return names.get(PureWindowsPath(stored).stem)
