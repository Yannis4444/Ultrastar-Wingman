"""Read models of the version check."""

from pydantic import BaseModel


class AvailableRelease(BaseModel):
    """A release newer than the running Wingman."""

    # The version as the project writes it, `2.0.1` or `2.0.0-beta.2`.
    version: str
    # The tag exactly as published (`v2.0.1`): the frontend builds the release page's address
    # out of it, never out of an address the backend hands over.
    tag: str


class UpdateStatus(BaseModel):
    """Which version runs, and the newest one worth installing over it, if any."""

    current: str
    # `None` while nothing newer is known: no check yet, the check switched off, offline, or
    # this already is the newest.
    available: AvailableRelease | None
