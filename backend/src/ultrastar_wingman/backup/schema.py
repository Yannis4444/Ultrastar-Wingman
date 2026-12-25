"""Read models of the backup page."""

from typing import Literal

from pydantic import AwareDatetime, BaseModel


class StagedRestore(BaseModel):
    """The backup that takes the place of everything in Wingman at the next start."""

    created_at: AwareDatetime
    # The Wingman that made it.
    app_version: str
    staged_at: AwareDatetime


class RestoreOutcome(BaseModel):
    """How the last restore went, `failed` meaning that Wingman kept the data it had."""

    outcome: Literal["applied", "failed"]
    finished_at: AwareDatetime
    # Which backup it was. `None` where that could not be read any more.
    created_at: AwareDatetime | None
    app_version: str | None
    # A whole sentence for a failed one.
    error: str | None


class BackupStatus(BaseModel):
    staged: StagedRestore | None
    last_restore: RestoreOutcome | None
    # The folder in the data folder that holds what the last restore replaced. `None` once it
    # has been taken out of there, or where there never was one.
    previous_data: str | None
    # The largest file `POST /backup/restore` takes, so a page can say so before it sends one.
    max_bytes: int
