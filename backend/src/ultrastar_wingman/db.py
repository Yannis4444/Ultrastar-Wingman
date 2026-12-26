"""Database plumbing: the declarative base, the migration runner and the session dependency."""

import asyncio
import logging
import sys
from collections.abc import AsyncIterator
from pathlib import Path
from typing import Annotated

from alembic import command
from alembic.config import Config
from alembic.runtime.migration import MigrationInfo
from alembic.script import ScriptDirectory
from fastapi import Depends, Request
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker
from sqlalchemy.orm import DeclarativeBase

logger = logging.getLogger(__name__)


def migrations_dir() -> Path:
    """Alembic's script location.

    Alembic loads migration scripts from the filesystem, so they ship as data files.
    Frozen (PyInstaller) that is the unpacked bundle directory, not the package directory —
    which lives inside the archive.
    """
    bundle_dir = getattr(sys, "_MEIPASS", None)
    if bundle_dir is not None:
        return Path(bundle_dir) / "ultrastar_wingman" / "migrations"
    return Path(__file__).parent / "migrations"


class Base(DeclarativeBase):
    pass


_ASCII_LOWER = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "abcdefghijklmnopqrstuvwxyz")


def sql_lower(value: str) -> str:
    """`value` as SQLite's own `lower()` folds it: A to Z and nothing else.

    Every value compared with a `func.lower(column)` goes through here, and so means what
    the unique `lower(name)` indexes mean. `str.lower()` folds "Ä" as well, which SQLite
    leaves alone, so an account called "Ägnes" was one no lookup ever found again."""
    return value.translate(_ASCII_LOWER)


async def get_session(request: Request) -> AsyncIterator[AsyncSession]:
    session_factory: async_sessionmaker[AsyncSession] = request.app.state.session_factory
    async with session_factory() as session:
        yield session


SessionDep = Annotated[AsyncSession, Depends(get_session)]


async def run_migrations(database_url: str) -> None:
    """Upgrade the database to head. Alembic is sync, so it runs in a worker thread.

    One line when anything was applied, none when the database was already current: alembic's
    own line per revision stays out of the console (`console.configure`)."""
    applied = await asyncio.to_thread(upgrade_to_head, database_url)
    if not applied:
        return
    if not applied[0].down_revision_ids:
        logger.info("Database created (version %s)", applied[-1].up_revision_id)
    else:
        logger.info(
            "Database updated from version %s to %s",
            applied[0].down_revision_ids[0],
            applied[-1].up_revision_id,
        )


def known_revisions() -> frozenset[str]:
    """Every database version this Wingman can bring up to date. One that is not among them
    comes from a newer Wingman, and alembic would refuse to start on it."""
    scripts = ScriptDirectory(str(migrations_dir()))
    return frozenset(script.revision for script in scripts.walk_revisions())


def upgrade_to_head(database_url: str) -> list[MigrationInfo]:
    return upgrade_to(database_url, "head")


def upgrade_to(database_url: str, revision: str) -> list[MigrationInfo]:
    """The revisions this upgrade applied, oldest first. Sync, and never to be called from an
    event loop's thread: `migrations/env.py` runs a loop of its own."""
    applied: list[MigrationInfo] = []
    config = Config()
    config.set_main_option("script_location", str(migrations_dir()))
    # Alembic reads options through ConfigParser: a literal % must be escaped.
    config.set_main_option("sqlalchemy.url", database_url.replace("%", "%%"))
    # `migrations/env.py` hands this to `context.configure`; alembic calls it per revision.
    config.attributes["on_version_apply"] = lambda *, step, **_: applied.append(step)
    command.upgrade(config, revision)
    return applied
