"""Restoring the backup that waits, before anything of Wingman has opened the database.

What waits is a database Wingman made itself at the upload, holding the rows of the uploaded one
(`database.transplant`), so everything here runs on a schema of Wingman's own.

Everything that can go wrong with the backup itself goes wrong while it still waits in its own
folder: it is migrated to this Wingman's version there, and its pictures' paths, its logins and
its downloads are put right there. Only a database that is ready to be opened is swapped in, by
renaming. So a backup that cannot be used never touches the data, and nothing is left to do
after the swap that could fail and leave Wingman with half of each.
"""

import asyncio
import logging
from datetime import UTC, datetime
from pathlib import Path

from ..config import (
    ACHIEVEMENT_ICONS_FOLDER,
    AVATARS_FOLDER,
    DATABASE_FILE,
    BootstrapSettings,
    sqlite_url,
)
from ..db import known_revisions, upgrade_to_head
from . import database, folders
from .archive import BackupError, damaged, newer_wingman
from .schema import RestoreOutcome, StagedRestore
from .service import day_of, shortage_said

logger = logging.getLogger(__name__)

UNEXPECTED = "Something unexpected went wrong. The console window says what."


async def apply_staged(settings: BootstrapSettings) -> None:
    """Put the waiting backup in the place of the data, or leave the data as it is and say why
    not. Called by the lifespan before the migrations, with the port already taken.

    Raises only where an interrupted swap cannot be undone (`folders.tidy`): starting then would
    make an empty database beside the real one, and the next start tries again."""
    await asyncio.to_thread(_apply_staged, settings)


def _apply_staged(settings: BootstrapSettings) -> None:
    data_dir = settings.data_dir
    folders.tidy(data_dir)
    if not (data_dir / folders.PENDING).exists():
        return
    if folders.has_failed(data_dir):
        folders.set_aside(data_dir)
        return
    staged = folders.read_staged(data_dir)
    try:
        if staged is None:
            raise damaged("part of it is missing")
        with shortage_said():
            _prepare(settings, data_dir / folders.PENDING, staged)
        folders.swap_in(data_dir, _outcome(staged, None))
    except Exception as error:
        if (data_dir / folders.APPLYING).exists():
            # The swap failed and could not be undone either.
            raise
        reason = _reason(error)
        logger.warning(
            "Could not restore the backup%s, so everything stays as it was. %s",
            "" if staged is None else f" of {day_of(staged.created_at)}",
            reason,
            # Only for what the sentence cannot say: it sends the host here.
            exc_info=reason == UNEXPECTED,
        )
        folders.set_aside(data_dir)
        folders.write_outcome(data_dir, _outcome(staged, reason))
        return
    folders.tidy(data_dir)
    folders.remove(data_dir / folders.FAILED)
    # Asked, not assumed: the folder may still have the name it had during the swap.
    previous = folders.previous_data(data_dir)
    logger.info(
        "Restored the backup of %s (Wingman %s).%s",
        day_of(staged.created_at),
        staged.app_version,
        "" if previous is None else f" What was here before is in {previous}",
    )


def _prepare(settings: BootstrapSettings, pending: Path, staged: StagedRestore) -> None:
    """Make the waiting backup ready to be opened by this Wingman from this data folder.

    On a copy of its database, which takes the place of the uploaded one only once it is
    complete: a migration cut off in the middle can leave a database no later one gets through.
    So an interruption anywhere leaves a sound database waiting, and the next start does all of
    this again, also over one that was already prepared."""
    uploaded = pending / DATABASE_FILE
    if database.revision(uploaded) not in known_revisions():
        # Checked at the upload as well: this Wingman is an older one than took it in.
        raise newer_wingman(staged.app_version)
    avatars, icons = pending / AVATARS_FOLDER, pending / ACHIEVEMENT_ICONS_FOLDER
    for folder in (avatars, icons):
        # `roll_back` goes by them, so they are there even when empty.
        folder.mkdir(exist_ok=True)
    work = folders.temporary(settings.data_dir)
    try:
        prepared = work / DATABASE_FILE
        database.copy(uploaded, prepared)
        upgrade_to_head(sqlite_url(prepared))
        database.move_in(
            prepared,
            avatars,
            icons,
            avatars_home=settings.avatars_dir,
            icons_home=settings.achievement_icons_dir,
        )
        database.settle(prepared)
        folders.replace(prepared, uploaded)
    finally:
        folders.remove(work)


def _outcome(staged: StagedRestore | None, error: str | None) -> RestoreOutcome:
    return RestoreOutcome(
        outcome="applied" if error is None else "failed",
        finished_at=datetime.now(UTC),
        created_at=None if staged is None else staged.created_at,
        app_version=None if staged is None else staged.app_version,
        error=error,
    )


def _reason(error: Exception) -> str:
    """Why, in a sentence that names no path: a page shows it."""
    if isinstance(error, BackupError):
        return str(error)
    if isinstance(error, PermissionError):
        return (
            "Another program has a file in Wingman's data folder open. "
            "Close it, then restore the backup again."
        )
    return UNEXPECTED
