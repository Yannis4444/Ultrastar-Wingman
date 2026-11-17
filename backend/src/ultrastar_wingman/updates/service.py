"""The version check: one background task, its cached answer, and the switch.

Asked here and not by the browsers, so the room makes one request and no phone ever calls
GitHub. Nothing waits on it: the lifespan only starts the task, the first request goes out a
few seconds later, and the route answers from the cache without touching the network.

How often: once shortly after the start, then every twelve hours while Wingman runs, or an hour
after a check that got no answer. GitHub allows sixty unauthenticated requests an hour per
address, so neither a party PC that stays offline nor the switch being flipped on and off can
come near it: there is never more than one request a minute (`MIN_GAP_SECONDS`).

Module state, like `music.service`: there is one running Wingman, and one answer for it.
"""

import asyncio
import contextlib
import logging
import time
from collections.abc import Iterable

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from .. import __version__
from ..events import UpdatesChanged, event_bus
from ..settings import SettingsService
from . import releases
from .releases import Release, ReleasesMalformedError, ReleaseSource, ReleasesUnavailableError
from .schema import AvailableRelease, UpdateStatus
from .versions import CHECK_FOR_UPDATES, Version, parse_version

logger = logging.getLogger(__name__)

# After the start: long enough for the startup scan and the browser to have their turn first.
FIRST_CHECK_SECONDS = 5.0
CHECK_INTERVAL_SECONDS = 12 * 60 * 60.0
RETRY_SECONDS = 60 * 60.0
# However often the switch is turned on, a request goes out at most this often.
MIN_GAP_SECONDS = 60.0

_current: str = __version__
_available: AvailableRelease | None = None
_task: asyncio.Task[None] | None = None
_wake: asyncio.Event | None = None
# `time.monotonic()` of the last request, `None` before the first.
_last_request: float | None = None


def newest_release(current: str, published: Iterable[Release]) -> AvailableRelease | None:
    """The newest release worth installing over `current`, or `None`.

    A draft never counts. A host on a final release is offered final releases only: a tag
    with a suffix, or one GitHub marks as a pre-release, is a test build they did not sign up
    for. A host already on a pre-release is offered both. A tag that is no version is passed
    over, and so is everything when `current` itself is none (a build nobody numbered).
    """
    running = parse_version(current)
    if running is None:
        return None
    best: tuple[Version, Release] | None = None
    for release in published:
        if release.draft:
            continue
        version = parse_version(release.tag)
        if version is None:
            continue
        if (version.is_prerelease or release.prerelease) and not running.is_prerelease:
            continue
        if version <= running:
            continue
        if best is None or version > best[0]:
            best = (version, release)
    if best is None:
        return None
    return AvailableRelease(version=best[0].text, tag=best[1].tag)


def status() -> UpdateStatus:
    return UpdateStatus(current=_current, available=_available)


async def check(source: ReleaseSource) -> bool:
    """Ask once and keep the answer. True when an answer came back, whatever it said.

    A check that gets no answer keeps what the last one found: a release that was out an
    hour ago still is.
    """
    try:
        published = await source.releases()
    except ReleasesUnavailableError as error:
        logger.debug("Could not check for a newer Wingman: %s", error)
        return False
    except ReleasesMalformedError as error:
        logger.warning("Could not check for a newer Wingman: %s", error)
        return False
    await _publish(newest_release(_current, published))
    return True


async def _publish(available: AvailableRelease | None) -> None:
    global _available
    if available == _available:
        return
    _available = available
    if available is not None:
        logger.info("Ultrastar Wingman %s is out. This is %s", available.version, _current)
    # Payload-free, like `groups.changed`: the socket is open to everybody, and only a reader
    # who may change the settings asks what it means.
    await event_bus.broadcast(UpdatesChanged())


async def switched(enabled: bool) -> None:
    """The switch moved (`api.update_setting`). Off forgets the answer at once; on asks soon,
    `MIN_GAP_SECONDS` after the last request at the earliest."""
    if not enabled:
        await _publish(None)
    if _wake is not None:
        _wake.set()


async def _enabled(session_factory: async_sessionmaker[AsyncSession]) -> bool:
    async with session_factory() as session:
        return bool(await SettingsService(session).get(CHECK_FOR_UPDATES))


async def _sleep(seconds: float) -> None:
    """Wait `seconds`, or until the switch moves."""
    wake = _wake
    assert wake is not None
    with contextlib.suppress(TimeoutError):
        async with asyncio.timeout(seconds):
            await wake.wait()
    wake.clear()


def _now() -> float:
    """The clock, read through the module so the tests can move it: a minute's gap is
    otherwise only testable by waiting a minute."""
    return time.monotonic()


async def step(session_factory: async_sessionmaker[AsyncSession], source: ReleaseSource) -> float:
    """One turn of the task: ask, if the switch is on and the last request is far enough
    back, and say how many seconds to wait before the next turn. Never raises."""
    global _last_request
    try:
        if not await _enabled(session_factory):
            await _publish(None)
            # Asleep until the switch wakes it; the interval only bounds the wait.
            return CHECK_INTERVAL_SECONDS
        if _last_request is not None:
            gap = MIN_GAP_SECONDS - (_now() - _last_request)
            if gap > 0:
                return gap
        _last_request = _now()
        return CHECK_INTERVAL_SECONDS if await check(source) else RETRY_SECONDS
    except Exception as error:
        # Never the end of the task, and never a traceback a host has to read: the check
        # is a courtesy. The traceback is there for whoever runs at debug.
        logger.warning(
            "The check for a newer Wingman failed: %s",
            error,
            exc_info=logger.isEnabledFor(logging.DEBUG),
        )
        return RETRY_SECONDS


async def _run(session_factory: async_sessionmaker[AsyncSession], source: ReleaseSource) -> None:
    delay = FIRST_CHECK_SECONDS
    while True:
        await _sleep(delay)
        delay = await step(session_factory, source)


async def start(
    session_factory: async_sessionmaker[AsyncSession], url: str, current: str = __version__
) -> None:
    """Start the background check; returns at once. Started by the lifespan."""
    global _task, _wake, _current, _available, _last_request
    await stop()
    _current = current
    _available = None
    _last_request = None
    _wake = asyncio.Event()
    _task = asyncio.create_task(
        _run(session_factory, releases.source_for(url)), name="update-check"
    )


async def stop() -> None:
    """Cancel the check, a request on the wire included: nobody is waiting for its answer."""
    global _task, _wake
    task, _task = _task, None
    _wake = None
    if task is None:
        return
    task.cancel()
    with contextlib.suppress(asyncio.CancelledError):
        await task
