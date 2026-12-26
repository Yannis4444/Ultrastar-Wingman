"""Backup endpoints. All of them take `backup.manage`: the file holds every password hash and the
stored secrets, and restoring one replaces every account and group."""

from datetime import UTC, datetime
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.responses import FileResponse, Response
from starlette.datastructures import UploadFile
from starlette.types import Message, Receive, Scope, Send

from ..auth.deps import require
from ..config import BootstrapSettings
from . import folders, service
from .archive import (
    MAX_BACKUP_BYTES,
    BackupError,
    BackupTooLargeError,
    FileInUseError,
    NotEnoughSpaceError,
)
from .schema import BackupStatus

router = APIRouter(tags=["backup"], dependencies=[Depends(require("backup.manage"))])

# What a multipart body holds around the one file in it.
MULTIPART_OVERHEAD_BYTES = 64 * 1024

TOO_LARGE = f"Wingman takes backups of up to {MAX_BACKUP_BYTES // 1024**3} GB. This file is larger."


def get_settings(request: Request) -> BootstrapSettings:
    settings: BootstrapSettings = request.app.state.bootstrap_settings
    return settings


SettingsDep = Annotated[BootstrapSettings, Depends(get_settings)]


class TemporaryFileResponse(FileResponse):
    """A file sent and then deleted with the folder it is alone in, also when the browser went
    away in the middle (a background task would not run then)."""

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        try:
            await super().__call__(scope, receive, send)
        finally:
            # Not in a thread: a cancelled request could not wait for one, and it is one file.
            folders.remove(Path(self.path).parent)


def _refusal(error: BackupError) -> HTTPException:
    status = 422
    if isinstance(error, BackupTooLargeError):
        status = 413
    elif isinstance(error, NotEnoughSpaceError):
        status = 507
    elif isinstance(error, FileInUseError):
        status = 409
    return HTTPException(status_code=status, detail=str(error))


@router.get("/backup", response_model=BackupStatus)
async def get_backup_status(settings: SettingsDep) -> BackupStatus:
    """The backup that waits for the next start, if one does, and how the last restore went."""
    return await service.status(settings)


@router.post(
    "/backup/export",
    response_class=Response,
    responses={
        200: {"content": {"application/zip": {}}, "description": "The backup."},
        413: {"description": "There is more data than one backup may hold."},
        507: {"description": "The drive is too full to make one."},
    },
)
async def export_backup(settings: SettingsDep) -> Response:
    """Everything Wingman remembers as one `.zip`: the database with its password hashes and
    stored secrets, and the uploaded pictures. The login sessions are left out."""
    try:
        path = await service.make_backup(settings)
    except BackupError as error:
        raise _refusal(error) from error
    return TemporaryFileResponse(
        path,
        media_type="application/zip",
        filename=f"wingman-backup-{service.day_of(datetime.now(UTC))}.zip",
        # Nothing on the way keeps a copy of the passwords in it.
        headers={"Cache-Control": "no-store"},
    )


async def _uploaded_file(request: Request) -> UploadFile:
    """The form's `file`, its body counted while it arrives.

    Read by hand rather than declared as a `File` parameter: FastAPI reads a declared body before
    it runs a dependency, so anybody could fill the drive with a body of any size and be told
    afterwards that they may not."""
    limit = MAX_BACKUP_BYTES + MULTIPART_OVERHEAD_BYTES
    declared = request.headers.get("content-length", "")
    if declared.isdecimal() and int(declared) > limit:
        raise BackupTooLargeError(TOO_LARGE)
    received = 0

    async def receive() -> Message:
        nonlocal received
        message = await request.receive()
        received += len(message.get("body", b""))
        if received > limit:
            raise BackupTooLargeError(TOO_LARGE)
        return message

    with service.shortage_said():
        form = await Request(request.scope, receive).form(max_files=1, max_fields=1)
    file = form.get("file")
    if not isinstance(file, UploadFile):
        raise BackupError("There is no file in this upload. Choose the .zip file Wingman saved.")
    if file.size is not None and file.size > MAX_BACKUP_BYTES:
        await file.close()
        raise BackupTooLargeError(TOO_LARGE)
    return file


IN_USE: dict[int | str, dict[str, object]] = {
    409: {"description": "Another program has a file of the waiting backup open."}
}


@router.post(
    "/backup/restore",
    response_model=BackupStatus,
    responses={
        **IN_USE,
        413: {"description": "The file, or what it unpacks to, is past its cap."},
        422: {"description": "Not a backup this Wingman can restore. `detail` is a sentence."},
        507: {"description": "The drive is too full to unpack it."},
    },
    # Declared here because the handler reads the body itself (`_uploaded_file`).
    openapi_extra={
        "requestBody": {
            "required": True,
            "content": {
                "multipart/form-data": {
                    "schema": {
                        "title": "Body_restore_backup",
                        "type": "object",
                        "properties": {
                            "file": {"type": "string", "format": "binary", "title": "File"}
                        },
                        "required": ["file"],
                    }
                }
            },
        }
    },
)
async def restore_backup(request: Request, settings: SettingsDep) -> BackupStatus:
    """Check a backup (multipart form field `file`) and lay it ready. **Nothing changes yet:** it
    replaces everything in Wingman the next time Wingman starts, and `GET /backup` then says how
    that went. A second upload takes the place of the first."""
    try:
        file = await _uploaded_file(request)
        try:
            await service.stage_restore(settings, file.file)
        finally:
            await file.close()
    except BackupError as error:
        raise _refusal(error) from error
    return await service.status(settings)


@router.delete("/backup/restore", status_code=204, responses=IN_USE)
async def discard_restore(settings: SettingsDep) -> None:
    """Forget the backup that waits, and keep the data. Fine where none does."""
    try:
        await service.discard_restore(settings)
    except BackupError as error:
        raise _refusal(error) from error
