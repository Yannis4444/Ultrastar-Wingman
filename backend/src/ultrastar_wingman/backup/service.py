"""Making a backup, and taking one in to be restored at the next start (`restore.py`).

A running Wingman never swaps its own data: background tasks and open connections hold the
database. So an upload is only checked and laid ready here.

One lock for all of it. Two backups at once would only slow each other down, and a second upload
must not land in the middle of the first one.
"""

import asyncio
import contextlib
import errno
import logging
import shutil
import sqlite3
from collections.abc import Callable, Iterator
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path
from typing import BinaryIO

from sqlalchemy.exc import DBAPIError

from .. import __version__
from ..config import ACHIEVEMENT_ICONS_FOLDER, AVATARS_FOLDER, DATABASE_FILE, BootstrapSettings
from ..db import known_revisions
from . import database, folders
from .archive import (
    MAX_BACKUP_BYTES,
    BackupError,
    FileInUseError,
    Manifest,
    NotEnoughSpaceError,
    newer_wingman,
    read_archive,
    write_archive,
)
from .schema import BackupStatus, StagedRestore

logger = logging.getLogger(__name__)

_lock = asyncio.Lock()

TRANSPLANTED_FILE = "transplanted.db"
SNAPSHOT_FILE = "snapshot.db"
ARCHIVE_FILE = "backup.zip"


@contextmanager
def shortage_said() -> Iterator[None]:
    """A drive or a memory that is full in the middle of it, in words."""
    try:
        yield
    except MemoryError as error:
        raise BackupError(
            "The karaoke PC has too little free memory for this backup. "
            "Close other programs and try again."
        ) from error
    except (OSError, sqlite3.Error, DBAPIError) as error:
        # The file system says it one way and SQLite, which has its own files, another.
        if getattr(error, "errno", None) == errno.ENOSPC or database.is_full(error):
            raise NotEnoughSpaceError from error
        raise


async def _to_the_end[Result](
    function: Callable[[], Result], forget: Callable[[Result], None]
) -> Result:
    """Run `function` in a thread, and wait for it even when the caller gives up: a thread cannot
    be stopped, and the lock must not go before what it guards is over. What came of it is then
    nobody's, and `forget` clears it away."""
    running = asyncio.ensure_future(asyncio.to_thread(function))
    try:
        return await asyncio.shield(running)
    except asyncio.CancelledError:
        while not running.done():
            with contextlib.suppress(asyncio.CancelledError):
                await asyncio.wait({running})
        if not running.cancelled() and running.exception() is None:
            await asyncio.to_thread(forget, running.result())
        raise


def _leave(_: object) -> None:
    """Nothing to clear away."""


def day_of(moment: datetime) -> str:
    """The date a host would name a backup by: the day it was on this machine."""
    return moment.astimezone().strftime("%Y-%m-%d")


async def make_backup(settings: BootstrapSettings) -> Path:
    """Everything Wingman remembers in one file, alone in a temporary folder that the caller
    deletes (`folders.remove`) once it is sent. Raises `BackupError`."""
    async with _lock:
        path = await _to_the_end(lambda: _make_backup(settings), _forget_backup)
    logger.info("Made a backup (%.1f MB)", path.stat().st_size / 1024**2)
    return path


def _forget_backup(path: Path) -> None:
    folders.remove(path.parent)


def _make_backup(settings: BootstrapSettings) -> Path:
    # The snapshot, SQLite's working copy while it shrinks it, and the archive itself.
    needed = (
        3 * settings.database_path.stat().st_size
        + folders.size_of(settings.avatars_dir)
        + folders.size_of(settings.achievement_icons_dir)
    )
    if shutil.disk_usage(settings.data_dir).free < needed:
        raise NotEnoughSpaceError
    work = folders.temporary(settings.data_dir)
    try:
        with shortage_said():
            snapshot = work / SNAPSHOT_FILE
            created_at = datetime.now(UTC)
            database.snapshot(settings.database_path, snapshot)
            manifest = Manifest(
                app_version=__version__,
                schema_revision=database.revision(snapshot),
                created_at=created_at,
            )
            archive = work / ARCHIVE_FILE
            write_archive(
                archive,
                manifest,
                snapshot,
                {
                    AVATARS_FOLDER: settings.avatars_dir,
                    ACHIEVEMENT_ICONS_FOLDER: settings.achievement_icons_dir,
                },
            )
            snapshot.unlink()
            return archive
    except BaseException:
        folders.remove(work)
        raise


async def stage_restore(settings: BootstrapSettings, source: BinaryIO) -> StagedRestore:
    """Check an uploaded backup and lay it ready for the next start, in place of one that waits
    already. Raises `BackupError`, and then the one that waited still does."""
    async with _lock:
        # Not forgotten when the browser went away: it was sent, confirmed and found sound.
        staged = await _to_the_end(lambda: _stage_restore(settings.data_dir, source), _leave)
    logger.info(
        "The backup of %s (Wingman %s) will be restored when Wingman starts the next time",
        day_of(staged.created_at),
        staged.app_version,
    )
    return staged


def _stage_restore(data_dir: Path, source: BinaryIO) -> StagedRestore:
    work = folders.temporary(data_dir)
    try:
        with shortage_said():
            manifest = read_archive(source, work)
            if manifest.schema_revision not in known_revisions():
                raise newer_wingman(manifest.app_version)
            # From here on it is a database Wingman made, with the rows of the uploaded one.
            transplanted = work / TRANSPLANTED_FILE
            database.transplant(work / DATABASE_FILE, transplanted, manifest.schema_revision)
            folders.replace(transplanted, work / DATABASE_FILE)
            staged = StagedRestore(
                created_at=manifest.created_at,
                app_version=manifest.app_version,
                staged_at=datetime.now(UTC),
            )
            # Last: it is what makes the folder one the next start restores.
            try:
                folders.write_json(work / folders.STAGED_FILE, staged)
                folders.stage(data_dir, work)
            except PermissionError as error:
                raise FileInUseError from error
            return staged
    finally:
        # Gone already where all went well.
        folders.remove(work)


async def discard_restore(settings: BootstrapSettings) -> None:
    """Keep the data after all. Nothing happens where no backup waits."""
    async with _lock:
        discarded = await _to_the_end(lambda: _discard(settings.data_dir), _leave)
    if discarded:
        logger.info("The waiting backup will not be restored")


def _discard(data_dir: Path) -> bool:
    try:
        return folders.discard(data_dir)
    except PermissionError as error:
        raise FileInUseError from error


async def status(settings: BootstrapSettings) -> BackupStatus:
    return await asyncio.to_thread(_status, settings.data_dir)


def _status(data_dir: Path) -> BackupStatus:
    previous = folders.previous_data(data_dir)
    return BackupStatus(
        staged=folders.read_staged(data_dir),
        last_restore=folders.read_outcome(data_dir),
        previous_data=None if previous is None else previous.name,
        max_bytes=MAX_BACKUP_BYTES,
    )
