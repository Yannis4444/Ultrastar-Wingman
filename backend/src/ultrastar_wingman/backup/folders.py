"""What a restore keeps in the data folder beside the data itself, and how it is moved.

| Name | What it is |
|---|---|
| `restore-pending/` | the uploaded backup, unpacked and checked, waiting for the next start |
| `restore-applying/` | the same while its files are being swapped in |
| `before-restore-new/` | what those files replace, until it can take the next name |
| `before-restore/` | the safety copy: the data as it was before the last restore |
| `restore-failed/` | a backup that could not be restored, never tried again |
| `restore-pending/failed` | marks one that could not be renamed to that either |
| `last-restore.json` | how the last restore went |
| `backup-tmp-<random>/` | an export or an upload under way |

Everything is moved by renaming inside the one folder, so nothing is copied and each step either
happened or did not. That makes the swap safe against a power cut at any point: which names exist
says how far it got, and `tidy`, the first thing a start does, takes it back.

The rule behind `roll_back`: a waiting backup always holds all three of `ITEMS`, an empty picture
folder included. So one that is missing from `restore-applying/` has been moved in.

Sync, for a worker thread: Windows makes some of it wait.
"""

import contextlib
import logging
import os
import shutil
import stat
import time
import uuid
from collections.abc import Callable
from pathlib import Path

from pydantic import BaseModel, ValidationError

from ..config import ACHIEVEMENT_ICONS_FOLDER, AVATARS_FOLDER, DATABASE_FILE
from .schema import RestoreOutcome, StagedRestore

logger = logging.getLogger(__name__)

PENDING = "restore-pending"
APPLYING = "restore-applying"
FAILED = "restore-failed"
KEPT = "before-restore"
KEEPING = "before-restore-new"
OUTCOME_FILE = "last-restore.json"
TEMPORARY_PREFIX = "backup-tmp-"

# Written into the folder last. Without it `restore-pending/` is no backup to restore.
STAGED_FILE = "restore.json"
FAILED_MARK = "failed"

# What a restore replaces.
ITEMS = (DATABASE_FILE, AVATARS_FOLDER, ACHIEVEMENT_ICONS_FOLDER)
# What SQLite may have left beside the database, which belongs to that database alone: a journal
# next to another one would be rolled back into it. They leave first and come back last.
SIDECARS = tuple(f"{DATABASE_FILE}{suffix}" for suffix in ("-journal", "-wal", "-shm"))

# A virus scanner or the search index opens a file right after it was written, and Windows moves
# nothing that is open. It is over in a moment; a program that keeps it open is not.
MOVE_TRIES = 20
MOVE_PAUSE_SECONDS = 0.1


def move(source: Path, target: Path) -> None:
    """Rename within the data folder. Raises `PermissionError` when it stays impossible."""
    _patiently(os.rename, source, target)


def replace(source: Path, target: Path) -> None:
    """Put one finished file in the place of another, or of none."""
    with contextlib.suppress(OSError):
        # Windows replaces no read-only file.
        os.chmod(target, stat.S_IWRITE | stat.S_IREAD)
    _patiently(os.replace, source, target)


def _patiently(rename: Callable[[Path, Path], None], source: Path, target: Path) -> None:
    for tries_left in reversed(range(MOVE_TRIES)):
        try:
            rename(source, target)
            return
        except PermissionError:
            if tries_left == 0:
                raise
            time.sleep(MOVE_PAUSE_SECONDS)


def remove(path: Path) -> bool:
    """Delete a folder of ours, and say whether it is gone. One that will not go is a line in
    the log and no error: nothing depends on it, and the next start tries again."""

    def writable_first(function: Callable[..., object], name: str, _: BaseException) -> None:
        # Windows deletes no read-only file.
        os.chmod(name, stat.S_IWRITE)
        function(name)

    try:
        shutil.rmtree(path, onexc=writable_first)
    except FileNotFoundError:
        return True
    except OSError as error:
        logger.warning("Could not delete %s (%s)", path, error)
        return False
    return True


def size_of(directory: Path) -> int:
    """What the files directly in it take up, `0` for a folder that is not there."""
    size = 0
    with contextlib.suppress(FileNotFoundError):
        for path in directory.iterdir():
            # One may be replaced while they are being counted.
            with contextlib.suppress(FileNotFoundError):
                size += path.stat().st_size
    return size


def temporary(data_dir: Path) -> Path:
    """A new folder for work under way. In the data folder rather than the system's temporary
    one: it may hold every password hash, `tidy` clears what a crash left, and a finished one
    only has to be renamed."""
    path = _temporary_name(data_dir)
    path.mkdir()
    return path


def _temporary_name(data_dir: Path) -> Path:
    return data_dir / f"{TEMPORARY_PREFIX}{uuid.uuid4().hex}"


def write_json(path: Path, model: BaseModel) -> None:
    """Whole or not at all."""
    draft = path.with_name(f"{path.name}.tmp")
    try:
        draft.write_text(model.model_dump_json(indent=2) + "\n", encoding="utf-8")
        replace(draft, path)
    except OSError:
        with contextlib.suppress(OSError):
            draft.unlink()
        raise


def _read_json[Model: BaseModel](path: Path, model: type[Model]) -> Model | None:
    try:
        return model.model_validate_json(path.read_bytes())
    except FileNotFoundError:
        return None
    except (OSError, ValidationError) as error:
        logger.warning("Could not read %s (%s)", path, type(error).__name__)
        return None


def read_staged(data_dir: Path) -> StagedRestore | None:
    if has_failed(data_dir):
        return None
    return _read_json(data_dir / PENDING / STAGED_FILE, StagedRestore)


# What `write_outcome` could not write, so the page can still say it while this Wingman runs.
_unwritten: dict[Path, RestoreOutcome] = {}


def write_outcome(data_dir: Path, outcome: RestoreOutcome) -> None:
    """Best effort: it only tells how a restore went, and no restore may fail over it, nor a
    start."""
    try:
        write_json(data_dir / OUTCOME_FILE, outcome)
        _unwritten.pop(data_dir, None)
    except OSError as error:
        logger.warning("Could not write %s (%s)", data_dir / OUTCOME_FILE, error)
        _unwritten[data_dir] = outcome


def read_outcome(data_dir: Path) -> RestoreOutcome | None:
    return _unwritten.get(data_dir) or _read_json(data_dir / OUTCOME_FILE, RestoreOutcome)


def previous_data(data_dir: Path) -> Path | None:
    """Where the data a restore replaced lies now, `None` once somebody has taken it out. Only
    asked while no swap is under way: `KEEPING` then is a safety copy that could not be renamed."""
    for name in (KEEPING, KEPT):
        with contextlib.suppress(OSError):
            if any((data_dir / name).iterdir()):
                return data_dir / name
    return None


def stage(data_dir: Path, unpacked: Path) -> None:
    """Make an unpacked, checked backup the one that waits, in place of an earlier one."""
    pending = data_dir / PENDING
    replaced = _temporary_name(data_dir)
    if pending.exists():
        move(pending, replaced)
    try:
        move(unpacked, pending)
    except OSError:
        if replaced.exists():
            move(replaced, pending)
        raise
    remove(replaced)


def discard(data_dir: Path) -> bool:
    """Forget the waiting backup; whether there was one. Renamed first, so that one only half
    deleted is never restored."""
    pending = data_dir / PENDING
    if not pending.exists():
        return False
    discarded = _temporary_name(data_dir)
    move(pending, discarded)
    remove(discarded)
    return True


def set_aside(data_dir: Path) -> None:
    """Take a backup that could not be restored out of the next start's way. Never raises: the
    data is in its place, and Wingman has to start."""
    pending = data_dir / PENDING
    remove(data_dir / FAILED)
    try:
        move(pending, data_dir / FAILED)
    except OSError as error:
        logger.warning("Could not rename %s (%s)", pending, error)
        # It stays, then, but marked: restoring it at some later start, once the file in the way
        # is free, would replace what has happened since the host was told that it failed.
        try:
            (pending / FAILED_MARK).touch()
        except OSError as second:
            logger.warning("Could not mark %s as failed (%s)", pending, second)


def has_failed(data_dir: Path) -> bool:
    """Whether what lies in `restore-pending/` was tried already and could not be put aside."""
    return (data_dir / PENDING / FAILED_MARK).exists()


def swap_in(data_dir: Path, outcome: RestoreOutcome) -> None:
    """Put the waiting backup in place of the data, and keep that data as the safety copy.

    All or nothing: on any error everything is moved back, the backup waits again, and the error
    is raised. `outcome` is written on the way, just before the step that makes it true."""
    applying, keeping = data_dir / APPLYING, data_dir / KEEPING
    if keeping.exists() and any(keeping.iterdir()):
        # The last safety copy, which could not be put in its place (`tidy`). Adding this one to
        # it would mix two of them.
        raise PermissionError(f"{keeping} is still in use")
    move(data_dir / PENDING, applying)
    try:
        keeping.mkdir(exist_ok=True)
        for name in (*SIDECARS, *ITEMS):
            if (data_dir / name).exists():
                move(data_dir / name, keeping / name)
        for name in ITEMS:
            move(applying / name, data_dir / name)
        write_outcome(data_dir, outcome)
        # The step that counts: from here on a start finds the restore done. What is left of
        # the folder, and the safety copy's name, is `tidy`'s.
        move(applying, _temporary_name(data_dir))
    except BaseException:
        roll_back(data_dir)
        raise


def roll_back(data_dir: Path) -> None:
    """Undo a swap from wherever it stopped, and let the backup wait again. May itself be
    interrupted and run again."""
    try:
        _move_back(data_dir)
    except OSError:
        logger.error(
            "Wingman's data is in two places after an interrupted restore, and a file of it could "
            "not be moved back. Nothing is lost. Close every program that has a file in %s open, "
            "then start Wingman again.",
            data_dir,
        )
        raise


def _move_back(data_dir: Path) -> None:
    applying, keeping = data_dir / APPLYING, data_dir / KEEPING
    for name in ITEMS:
        if not (applying / name).exists() and (data_dir / name).exists():
            move(data_dir / name, applying / name)
        if (keeping / name).exists():
            move(keeping / name, data_dir / name)
    for name in SIDECARS:
        if (keeping / name).exists():
            move(keeping / name, data_dir / name)
    remove(keeping)
    move(applying, data_dir / PENDING)


def _promote(data_dir: Path) -> None:
    """Make what the last swap replaced the safety copy. The older one is renamed before it is
    deleted: where a file of it is open it stays whole, and the newer one waits beside it."""
    kept, keeping = data_dir / KEPT, data_dir / KEEPING
    try:
        if kept.exists():
            move(kept, _temporary_name(data_dir))
        move(keeping, kept)
    except OSError as error:
        logger.warning("Could not rename %s (%s)", keeping, error)


def tidy(data_dir: Path) -> None:
    """Finish or undo what an interrupted run left. The first thing of every start.

    Raises only where a swap was interrupted and cannot be undone, because then the data is in
    two places and starting would make a new, empty database."""
    if (data_dir / APPLYING).exists():
        logger.warning("A restore was interrupted. Putting the data back before trying it again.")
        roll_back(data_dir)
    keeping = data_dir / KEEPING
    if keeping.exists():
        if not any(keeping.iterdir()):
            remove(keeping)
        else:
            _promote(data_dir)
    for leftover in data_dir.glob(f"{TEMPORARY_PREFIX}*"):
        remove(leftover)
