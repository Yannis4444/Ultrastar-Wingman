"""Whether a newer Wingman is out. Read from the cache the background check fills: this route
never touches the network, so it never waits on GitHub.

`settings.manage`, because installing an update is the host's business: a guest's phone is
never told, and the host screen asks only for a browser that may change the settings.
"""

from fastapi import APIRouter, Depends

from ..auth.deps import require
from ..db import SessionDep
from ..settings import SettingsService
from . import service
from .schema import UpdateStatus
from .versions import CHECK_FOR_UPDATES

router = APIRouter(tags=["updates"])


@router.get(
    "/updates",
    response_model=UpdateStatus,
    dependencies=[Depends(require("settings.manage"))],
)
async def get_update_status(session: SessionDep) -> UpdateStatus:
    current = service.status()
    # The switch is the last word even before the task has caught up with it.
    if not await SettingsService(session).get(CHECK_FOR_UPDATES):
        return UpdateStatus(current=current.current, available=None)
    return current
