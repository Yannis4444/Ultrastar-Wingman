"""REST and WebSocket routes. Mounted under /api/v1 by `create_app()`."""

import contextlib
import logging
import socket

from fastapi import APIRouter, Depends, HTTPException, Request, WebSocket, WebSocketDisconnect
from pydantic import BaseModel
from sqlalchemy.ext.asyncio import AsyncSession

from . import APP_NAME, __version__
from .achievements.api import router as achievements_router
from .auth.api import router as auth_router
from .auth.deps import require
from .backup.api import router as backup_router
from .comments.api import router as comments_router
from .config import BootstrapSettings
from .db import SessionDep
from .devices import service as devices
from .devices.api import router as devices_router
from .downloads.api import router as downloads_router
from .events import ServerReady, SettingChanged, event_bus
from .join_url import normalize_join_url
from .karaoke import selection, usdx_paths
from .karaoke.api import router as karaoke_router
from .karaoke.slots import SLOT_COLORS_SETTING, parse_slot_colors
from .library.api import router as library_router
from .music import service as music
from .music.api import router as music_router
from .players.api import router as players_router
from .settings import (
    SettingDefinition,
    SettingsService,
    SettingTypeError,
    SettingValue,
    SettingValueError,
    UnknownSettingError,
)
from .songs import scanner
from .songs.api import router as songs_router
from .sound import MUSIC_KEYS
from .sources.api import router as sources_router
from .stats.api import router as stats_router
from .tags.api import router as tags_router
from .updates import service as updates
from .updates.api import router as updates_router
from .updates.versions import CHECK_FOR_UPDATES

logger = logging.getLogger(__name__)

router = APIRouter()
router.include_router(auth_router)
router.include_router(songs_router)
router.include_router(players_router)
router.include_router(karaoke_router)
router.include_router(music_router)
router.include_router(downloads_router)
router.include_router(sources_router)
router.include_router(library_router)
router.include_router(stats_router)
router.include_router(tags_router)
router.include_router(comments_router)
router.include_router(achievements_router)
router.include_router(devices_router)
router.include_router(updates_router)
router.include_router(backup_router)


class Health(BaseModel):
    name: str
    version: str


@router.get("/health", response_model=Health)
async def health() -> Health:
    return Health(name=APP_NAME, version=__version__)


class JoinInfo(BaseModel):
    """Where a phone on the same network reaches Wingman."""

    url: str


def lan_ip() -> str:
    """The machine's address on the local network — where the phones can reach us.

    Connecting a UDP socket sends no packet; it only makes the OS pick the outgoing
    interface, whose address is the one guests can reach.
    """
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
            probe.connect(("203.0.113.1", 1))
            return str(probe.getsockname()[0])
    except OSError:
        return "localhost"


@router.get("/join", response_model=JoinInfo)
async def get_join_info(request: Request, session: SessionDep) -> JoinInfo:
    """The URL guests open on their phones — `host.join_url` when it is set, otherwise
    the machine's LAN address. The host screen encodes it in the QR code:
    `window.location.origin` would be `localhost` on the karaoke PC itself."""
    settings: BootstrapSettings = request.app.state.bootstrap_settings
    return JoinInfo(url=await join_url(session, settings.port))


async def join_url(session: AsyncSession, port: int) -> str:
    """The address guests open: the QR code's, and the console's startup line."""
    # Normalised, never rejected here: the PATCH that stored the override already
    # refused what cannot be opened, and a host left without a QR code has no way back
    # in. The port goes on a bare address ("192.168.1.5"), which is what a host types
    # when all they mean to correct is which of their machine's addresses to advertise.
    override = normalize_join_url(str(await SettingsService(session).get("host.join_url")), port)
    return override or f"http://{lan_ip()}:{port}"


class SettingRead(BaseModel):
    key: str
    value: SettingValue | None
    value_type: str
    default: SettingValue | None
    group: str
    description: str
    secret: bool
    # Shown folded away inside its group: a normal setup never touches it.
    advanced: bool
    # The only values it takes, in the order to offer them. Null: anything of its type.
    choices: list[str] | None
    # The only thing a client learns about a secret's value: that there is one.
    is_set: bool


class SettingUpdate(BaseModel):
    """`value: null` resets the setting to its default, the value a fresh install has."""

    value: SettingValue | None


def _read(
    definition: SettingDefinition, value: SettingValue, default: SettingValue, is_set: bool
) -> SettingRead:
    return SettingRead(
        key=definition.key,
        value=None if definition.secret else value,
        value_type=definition.value_type.__name__,
        # What a reset gives, a computed default included: the page offers the reset, and
        # names this value on it, only where the setting holds something else.
        default=None if definition.secret else default,
        group=definition.group,
        description=definition.description,
        secret=definition.secret,
        advanced=definition.advanced,
        choices=None if definition.choices is None else list(definition.choices),
        is_set=is_set,
    )


@router.get(
    "/settings",
    response_model=list[SettingRead],
    dependencies=[Depends(require("settings.view"))],
)
async def list_settings(session: SessionDep) -> list[SettingRead]:
    service = SettingsService(session)
    values = await service.all()
    stored = await service.stored_keys()
    # A Wingman that brings its own Ultrastar Deluxe works out every USDX path itself, so
    # its paths are not something to offer. The definitions stay: they are code.
    withheld = frozenset(usdx_paths.KEYS) if usdx_paths.bundled_dir() is not None else frozenset()
    return [
        _read(definition, values[key], service.default(key), key in stored)
        for key, definition in service.definitions.items()
        if key not in withheld
    ]


@router.patch(
    "/settings/{key}",
    response_model=SettingRead,
    dependencies=[Depends(require("settings.manage"))],
    responses={409: {"description": "`usdx_bundled`: this Wingman brings its own USDX."}},
)
async def update_setting(
    key: str, update: SettingUpdate, request: Request, session: SessionDep
) -> SettingRead:
    if key in usdx_paths.KEYS and usdx_paths.bundled_dir() is not None:
        # Accepting it would store a value nothing reads, and say "Saved" about it.
        raise HTTPException(status_code=409, detail="usdx_bundled")
    service = SettingsService(session)
    try:
        before = await service.get(key)
        if update.value is None:
            value = await service.reset(key)
        else:
            value = await service.set(key, update.value)
    except UnknownSettingError as error:
        raise HTTPException(status_code=404, detail=str(error)) from error
    except (SettingTypeError, SettingValueError) as error:
        # The reason alone, a sentence: the settings UI shows it under the field, whose label
        # says which setting it is about.
        raise HTTPException(status_code=422, detail=error.reason) from error
    # Asked rather than assumed from the request: a reset stores a computed default.
    result = _read(
        service.definition(key),
        value,
        service.default(key),
        is_set=key in await service.stored_keys(),
    )
    await event_bus.broadcast(SettingChanged(key=key))
    if key in scanner.DIRECTORY_KEYS and value != before:
        scanner.scan_changed_folders(request.app.state.session_factory)
    if key in MUSIC_KEYS:
        # The music service caches the volumes and the reel switch, and the host screen
        # reads them off the music state: a slider moved here has to reach the speakers
        # now, not at the next restart, and the switch going off ends a playing preview
        # (and going on again brings back the one of a selection still standing).
        await music.broadcast(await music.apply_settings(session))
    if key == SLOT_COLORS_SETTING:
        # A selection standing open keeps the slots it was opened with otherwise, and would
        # promise somebody a place, and in a duet a part, that the song does not start with.
        await selection.reconfigure_slots(
            session, parse_slot_colors(str(before)), lambda: devices.cards_on_slots(session)
        )
    if key == CHECK_FOR_UPDATES:
        # Off drops a release already found, at once; on asks again soon, not in twelve hours.
        await updates.switched(bool(result.value))
    return result


# Deliberately open to anonymous clients: a guest's song list has to stay live too. Nothing
# secret goes over the bus, and no setting's value at all (`SettingChanged`).
@router.websocket("/ws")
async def websocket_events(websocket: WebSocket) -> None:
    await event_bus.connect(websocket)
    try:
        await websocket.send_json(ServerReady(version=__version__).model_dump(mode="json"))
        with contextlib.suppress(WebSocketDisconnect):
            while True:
                # The bus is server to client only; whatever a client sends is logged and dropped.
                logger.debug("ignoring websocket message: %s", await websocket.receive_text())
    finally:
        event_bus.disconnect(websocket)
