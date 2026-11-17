"""The version check: comparing versions, choosing the release worth offering, reading
GitHub's answer, and the background task with its cache and its switch.

Nothing here reaches the network. GitHub's answer is the captured sample in
`fixtures/updates/` served through an `httpx.MockTransport`; the multi-release cases below are
built by hand, because the repository has published one release so far.
"""

import asyncio
import json
import logging
import random
from collections.abc import AsyncIterator
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from ultrastar_wingman import __version__
from ultrastar_wingman.settings import SettingsService
from ultrastar_wingman.updates import releases, service
from ultrastar_wingman.updates.releases import (
    GitHubReleases,
    Release,
    ReleasesMalformedError,
    ReleasesUnavailableError,
    parse_releases,
)
from ultrastar_wingman.updates.schema import AvailableRelease
from ultrastar_wingman.updates.versions import CHECK_FOR_UPDATES, Version, parse_version

FIXTURES = Path(__file__).parent / "fixtures" / "updates"
URL = "https://releases.test/repos/x/y/releases"

# Oldest first: the order the task names, every neighbour a step of a different kind.
ORDER = [
    "2.0.0-beta.1",
    "2.0.0-beta.2",
    "2.0.0-beta.10",
    "2.0.0-rc.1",
    "2.0.0",
    "2.0.1",
    "2.1.0",
]


def _version(text: str) -> Version:
    version = parse_version(text)
    assert version is not None, text
    return version


# --- versions ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    ("older", "newer"),
    [(ORDER[i], ORDER[j]) for i in range(len(ORDER)) for j in range(i + 1, len(ORDER))],
)
def test_the_project_s_versions_order_by_semver(older: str, newer: str) -> None:
    assert _version(older) < _version(newer)
    assert _version(newer) > _version(older)
    assert _version(older) != _version(newer)


def test_sorting_puts_the_versions_back_in_order() -> None:
    shuffled = ORDER[:]
    random.Random(4).shuffle(shuffled)
    assert [version.text for version in sorted(_version(text) for text in shuffled)] == ORDER


def test_a_leading_v_is_the_tag_spelling_of_the_same_version() -> None:
    tagged = parse_version("v2.0.0-beta.1")
    assert tagged is not None
    assert tagged == parse_version("2.0.0-beta.1")
    assert tagged.text == "2.0.0-beta.1"
    assert parse_version("V2.0.0") == parse_version("2.0.0")


@pytest.mark.parametrize(
    ("older", "newer"),
    [
        ("2.0.0-beta", "2.0.0-beta.1"),  # a longer pre-release comes after its prefix
        ("1.0.0-1", "1.0.0-alpha"),  # a number comes before a word
        ("1.0.0-alpha", "1.0.0-beta"),
        ("1.9.0", "1.10.0"),  # numbers, never text
    ],
)
def test_semver_s_finer_rules(older: str, newer: str) -> None:
    assert _version(older) < _version(newer)


def test_build_metadata_counts_for_nothing() -> None:
    assert parse_version("2.0.0+local.3") == parse_version("2.0.0")


@pytest.mark.parametrize(
    "text",
    [
        "",
        "v",
        "latest",
        "nightly",
        "2.0",
        "2",
        "2.0.0.0",
        "2.0.0b1",  # PEP 440's spelling, which no tag of this project uses
        "2.0.0-",
        "2.0.0-beta..1",
        "02.0.0",
        "2.0.0-beta.01",
        "release-2.0.0",
        "2.0.0 beta",
        "٢.0.0",  # a digit, but not an ASCII one
        "1٢.0.0",
        # Past Python's 4300 digits a string is no number: a ValueError, unless refused first.
        pytest.param("v" + "9" * 5000 + ".0.0", id="huge-major"),
        pytest.param("2.0.0-" + "1" * 5000, id="huge-pre-release"),
    ],
)
def test_a_tag_that_is_no_version_is_none_never_an_exception(text: str) -> None:
    assert parse_version(text) is None


def test_a_pre_release_s_words_compare_in_any_case() -> None:
    # Semver compares ASCII, where every capital comes first: `-RC.1` would be older than
    # `-beta.10`, and a host on that beta never told of the candidate.
    assert _version("V2.0.0-RC.1") > _version("2.0.0-beta.10")
    assert _version("2.0.0-BETA.1") == _version("2.0.0-beta.1")
    assert _version("V2.0.0-RC.1").text == "2.0.0-RC.1"


# --- which release is offered ----------------------------------------------------------


def _release(tag: str, *, prerelease: bool | None = None, draft: bool = False) -> Release:
    flagged = prerelease if prerelease is not None else "-" in tag
    return Release(tag=tag, prerelease=flagged, draft=draft)


def test_a_host_on_a_pre_release_is_told_about_the_next_pre_release() -> None:
    found = service.newest_release("2.0.0-beta.1", [_release("v2.0.0-beta.2")])
    assert found == AvailableRelease(version="2.0.0-beta.2", tag="v2.0.0-beta.2")


def test_a_host_on_a_pre_release_is_told_about_the_final_release() -> None:
    published = [_release("v2.0.0"), _release("v2.0.0-rc.1"), _release("v2.0.0-beta.10")]
    assert service.newest_release("2.0.0-beta.2", published) == AvailableRelease(
        version="2.0.0", tag="v2.0.0"
    )


def test_the_newest_wins_whatever_order_github_lists_them_in() -> None:
    published = [_release("v2.0.0-beta.2"), _release("v2.0.0-beta.10"), _release("v2.0.0-beta.3")]
    found = service.newest_release("2.0.0-beta.1", published)
    assert found is not None
    assert found.version == "2.0.0-beta.10"


def test_a_host_on_a_final_release_is_never_offered_a_pre_release() -> None:
    published = [_release("v2.1.0-beta.1"), _release("v2.0.1"), _release("v3.0.0-rc.1")]
    assert service.newest_release("2.0.0", published) == AvailableRelease(
        version="2.0.1", tag="v2.0.1"
    )
    assert service.newest_release("2.0.1", published) is None


def test_github_s_pre_release_flag_counts_even_on_a_plain_number() -> None:
    published = [_release("v2.1.0", prerelease=True)]
    assert service.newest_release("2.0.0", published) is None
    assert service.newest_release("2.0.0-rc.1", published) is not None


def test_a_draft_is_never_offered() -> None:
    published = [_release("v9.0.0", draft=True), _release("v9.0.0-beta.1", draft=True)]
    assert service.newest_release("2.0.0-beta.1", published) is None


def test_tags_that_are_no_version_are_passed_over() -> None:
    published = [_release("latest"), _release("nightly"), _release("v2.0.1"), _release("")]
    found = service.newest_release("2.0.0", published)
    assert found is not None
    assert found.tag == "v2.0.1"


def test_no_notice_for_a_version_newer_than_every_release() -> None:
    # A run from source ahead of the last release, or a version nobody published.
    published = [_release("v2.0.0-beta.1"), _release("v2.0.0")]
    assert service.newest_release("2.0.1-beta.1", published) is None
    assert service.newest_release("2.0.0", published) is None


def test_no_notice_when_the_running_version_is_no_version() -> None:
    assert service.newest_release("0.0.0.dev0", [_release("v2.0.0")]) is None


def test_the_tag_is_kept_as_published() -> None:
    found = service.newest_release("1.0.0", [_release("2.0.0")])
    assert found == AvailableRelease(version="2.0.0", tag="2.0.0")


# --- GitHub's answer --------------------------------------------------------------------


def _source(handler: httpx.MockTransport) -> GitHubReleases:
    return GitHubReleases(URL, transport=handler)


async def test_the_captured_answer_reads_as_its_one_pre_release() -> None:
    captured = (FIXTURES / "github_releases.json").read_bytes()
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, content=captured)

    published = await _source(httpx.MockTransport(answer)).releases()

    assert published == [Release(tag="v2.0.0-beta.1", prerelease=True, draft=False)]
    # The installation that published it is told nothing; an older beta is told of it, a
    # final release is not (it is a pre-release).
    assert service.newest_release("2.0.0-beta.1", published) is None
    assert service.newest_release("2.0.0-alpha.3", published) == AvailableRelease(
        version="2.0.0-beta.1", tag="v2.0.0-beta.1"
    )
    assert service.newest_release("1.9.0", published) is None
    assert [str(request.url) for request in seen] == [URL]


async def test_the_request_carries_nothing_about_the_user() -> None:
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(200, json=[])

    await _source(httpx.MockTransport(answer)).releases()

    (request,) = seen
    assert request.method == "GET"
    assert request.headers["User-Agent"] == f"UltrastarWingman/{__version__}"
    assert request.content == b""
    assert {name.lower() for name in request.headers} <= {
        "host",
        "user-agent",
        "accept",
        "accept-encoding",
        "connection",
        "x-github-api-version",
    }


@pytest.mark.parametrize("status", [404, 403, 429, 500, 503])
async def test_an_error_status_is_no_answer(status: int) -> None:
    body = (FIXTURES / "github_releases_not_found.json").read_bytes()
    source = _source(httpx.MockTransport(lambda request: httpx.Response(status, content=body)))
    with pytest.raises(ReleasesUnavailableError, match=str(status)):
        await source.releases()


async def test_a_redirect_is_not_followed() -> None:
    seen: list[httpx.Request] = []

    def answer(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(302, headers={"Location": "https://elsewhere.test/releases"})

    with pytest.raises(ReleasesUnavailableError, match="302"):
        await _source(httpx.MockTransport(answer)).releases()
    assert len(seen) == 1


@pytest.mark.parametrize(
    "failure",
    [
        httpx.ConnectError("[Errno 11001] getaddrinfo failed"),
        httpx.ConnectError("[WinError 10061] the target machine actively refused it"),
        httpx.ReadTimeout("timed out"),
        httpx.RemoteProtocolError("server disconnected"),
    ],
)
async def test_offline_dns_and_timeouts_are_no_answer(failure: Exception) -> None:
    def answer(request: httpx.Request) -> httpx.Response:
        raise failure

    with pytest.raises(ReleasesUnavailableError):
        await _source(httpx.MockTransport(answer)).releases()


async def test_a_server_that_never_finishes_is_given_up_on(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(releases, "REQUEST_SECONDS", 0.05)

    async def answer(request: httpx.Request) -> httpx.Response:
        await asyncio.sleep(5)
        return httpx.Response(200, json=[])

    async with asyncio.timeout(2):
        with pytest.raises(ReleasesUnavailableError, match="in time"):
            await _source(httpx.MockTransport(answer)).releases()


@pytest.mark.parametrize(
    "content",
    [
        b"<html>rate limited</html>",
        b"",
        b'{"message": "Not Found"}',
        b'"v2.0.0"',
        b"\xff\xfe",
        # JSON, but nested past the parser's recursion limit: a RecursionError otherwise.
        pytest.param(b"[" * 100_000 + b"]" * 100_000, id="nested"),
    ],
)
async def test_an_answer_that_is_not_a_list_of_releases_is_malformed(content: bytes) -> None:
    source = _source(httpx.MockTransport(lambda request: httpx.Response(200, content=content)))
    with pytest.raises(ReleasesMalformedError):
        await source.releases()


async def test_an_answer_too_large_is_refused_before_it_is_read_whole(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(releases, "MAX_ANSWER_BYTES", 1000)
    sent: list[int] = []

    async def body() -> AsyncIterator[bytes]:
        yield b"["
        for _ in range(1000):
            sent.append(1)
            yield b'{"tag_name": "v9.0.0", "draft": false},'

    def answer(request: httpx.Request) -> httpx.Response:
        return httpx.Response(200, content=body())

    with pytest.raises(ReleasesMalformedError, match="larger"):
        await _source(httpx.MockTransport(answer)).releases()
    # Given up on a little past the limit, never read to the end.
    assert len(sent) < 100


def test_entries_without_a_usable_tag_are_passed_over() -> None:
    content = json.dumps(
        [
            1,
            "v3.0.0",
            None,
            {"name": "no tag"},
            {"tag_name": 5, "draft": False},
            {"tag_name": "v2.0.1", "draft": False, "prerelease": False},
            {"tag_name": "v2.0.2"},
        ]
    ).encode()
    assert parse_releases(content) == [
        Release(tag="v2.0.1", prerelease=False, draft=False),
        # Unknown counts as a draft, and a draft is never offered.
        Release(tag="v2.0.2", prerelease=False, draft=True),
    ]


# --- the service ------------------------------------------------------------------------


class FakeSource:
    """Answers with `published`, or raises `error`, counts the questions, and says when it has
    been asked (`asked`), so a test of the background task waits on that and not on a clock."""

    def __init__(self, published: list[Release] | None = None) -> None:
        self.published = published or []
        self.error: Exception | None = None
        self.calls = 0
        self.hang = False
        self.asked = asyncio.Event()

    async def releases(self) -> list[Release]:
        self.calls += 1
        self.asked.set()
        if self.hang:
            await asyncio.Event().wait()
        if self.error is not None:
            raise self.error
        return self.published


def _events(recorded: list[dict[str, object]]) -> list[object]:
    return [event["event"] for event in recorded if event["event"] == "updates.changed"]


async def test_a_found_release_is_kept_and_announced_once(
    broadcast_events: list[dict[str, object]],
) -> None:
    service._current = "2.0.0-beta.1"
    source = FakeSource([_release("v2.0.0-beta.2")])

    assert await service.check(source) is True
    assert await service.check(source) is True

    assert service.status().available == AvailableRelease(
        version="2.0.0-beta.2", tag="v2.0.0-beta.2"
    )
    assert service.status().current == "2.0.0-beta.1"
    assert _events(broadcast_events) == ["updates.changed"]


async def test_a_check_without_an_answer_keeps_the_last_one(
    caplog: pytest.LogCaptureFixture,
) -> None:
    service._current = "2.0.0-beta.1"
    source = FakeSource([_release("v2.0.0")])
    await service.check(source)
    source.error = ReleasesUnavailableError("offline")

    with caplog.at_level(logging.DEBUG, logger=service.__name__):
        assert await service.check(source) is False

    assert service.status().available is not None
    (record,) = [r for r in caplog.records if r.name == service.__name__]
    assert record.levelno == logging.DEBUG
    assert record.exc_info is None


async def test_a_malformed_answer_is_one_warning_and_no_traceback(
    caplog: pytest.LogCaptureFixture,
) -> None:
    source = FakeSource()
    source.error = ReleasesMalformedError("the answer is not JSON")

    with caplog.at_level(logging.DEBUG, logger=service.__name__):
        assert await service.check(source) is False

    (record,) = [r for r in caplog.records if r.name == service.__name__]
    assert record.levelno == logging.WARNING
    assert record.exc_info is None
    assert service.status().available is None


async def test_switching_off_drops_the_answer_at_once(
    broadcast_events: list[dict[str, object]],
) -> None:
    service._current = "2.0.0"
    await service.check(FakeSource([_release("v2.0.1")]))

    await service.switched(False)

    assert service.status().available is None
    assert _events(broadcast_events) == ["updates.changed", "updates.changed"]


async def _set_switch(session_factory: async_sessionmaker[AsyncSession], on: bool) -> None:
    async with session_factory() as session:
        await SettingsService(session).set(CHECK_FOR_UPDATES, on)


@pytest.fixture
def clock(monkeypatch: pytest.MonkeyPatch) -> list[float]:
    """The service's clock, set by the test: `clock[0]` is now."""
    now = [1000.0]
    monkeypatch.setattr(service, "_now", lambda: now[0])
    return now


async def test_a_turn_asks_and_waits_twelve_hours(
    session_factory: async_sessionmaker[AsyncSession], clock: list[float]
) -> None:
    service._current = "2.0.0"
    source = FakeSource([_release("v2.0.1")])

    assert await service.step(session_factory, source) == service.CHECK_INTERVAL_SECONDS

    assert source.calls == 1
    assert service.status().available == AvailableRelease(version="2.0.1", tag="v2.0.1")


async def test_switched_off_a_turn_asks_nothing_and_forgets(
    session_factory: async_sessionmaker[AsyncSession], clock: list[float]
) -> None:
    service._available = AvailableRelease(version="2.0.1", tag="v2.0.1")
    await _set_switch(session_factory, False)
    source = FakeSource([_release("v2.0.1")])

    assert await service.step(session_factory, source) == service.CHECK_INTERVAL_SECONDS

    assert source.calls == 0
    assert service.status().available is None


async def test_never_two_requests_within_a_minute(
    session_factory: async_sessionmaker[AsyncSession], clock: list[float]
) -> None:
    source = FakeSource()
    await service.step(session_factory, source)

    # The switch flipped on again ten seconds later: the turn waits out the rest of the gap.
    clock[0] += 10
    assert await service.step(session_factory, source) == pytest.approx(50)
    clock[0] += 49
    assert await service.step(session_factory, source) == pytest.approx(1)
    assert source.calls == 1

    clock[0] += 1
    await service.step(session_factory, source)
    assert source.calls == 2


async def test_no_answer_asks_again_in_an_hour(
    session_factory: async_sessionmaker[AsyncSession], clock: list[float]
) -> None:
    source = FakeSource()
    source.error = ReleasesUnavailableError("offline")

    assert await service.step(session_factory, source) == service.RETRY_SECONDS
    assert source.calls == 1


async def test_a_bug_is_one_warning_and_never_the_end_of_the_task(
    session_factory: async_sessionmaker[AsyncSession],
    clock: list[float],
    caplog: pytest.LogCaptureFixture,
) -> None:
    source = FakeSource()
    source.error = RuntimeError("a bug, not a network")

    with caplog.at_level(logging.INFO, logger=service.__name__):
        assert await service.step(session_factory, source) == service.RETRY_SECONDS

    (record,) = [r for r in caplog.records if r.name == service.__name__]
    assert record.levelno == logging.WARNING
    # A traceback only for whoever runs at debug.
    assert not record.exc_info


@pytest.fixture
def fake_source(monkeypatch: pytest.MonkeyPatch) -> FakeSource:
    """The source the background task gets."""
    source = FakeSource()
    monkeypatch.setattr(releases, "source_for", lambda url: source)
    return source


@pytest.fixture
async def running(fake_source: FakeSource) -> AsyncIterator[None]:
    """Stops the task the test started, on the test's own loop."""
    yield
    await service.stop()


async def test_the_task_asks_shortly_after_the_start(
    session_factory: async_sessionmaker[AsyncSession],
    fake_source: FakeSource,
    running: None,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(service, "FIRST_CHECK_SECONDS", 0.0)

    await service.start(session_factory, URL, current="2.0.0")

    async with asyncio.timeout(2):
        await fake_source.asked.wait()


async def test_turning_the_switch_on_wakes_the_task(
    session_factory: async_sessionmaker[AsyncSession],
    fake_source: FakeSource,
    running: None,
) -> None:
    # Five seconds before the first turn on its own: only the switch can bring it sooner.
    await service.start(session_factory, URL, current="2.0.0")
    assert not fake_source.asked.is_set()

    await service.switched(True)

    async with asyncio.timeout(2):
        await fake_source.asked.wait()


async def test_stopping_drops_a_request_still_on_the_wire(
    session_factory: async_sessionmaker[AsyncSession],
    fake_source: FakeSource,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(service, "FIRST_CHECK_SECONDS", 0.0)
    fake_source.hang = True
    await service.start(session_factory, URL, current="2.0.0")
    async with asyncio.timeout(2):
        await fake_source.asked.wait()

    async with asyncio.timeout(1):
        await service.stop()

    assert service._task is None
