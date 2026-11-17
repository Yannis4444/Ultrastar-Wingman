"""Where Wingman learns which releases exist: the seam, and the GitHub implementation.

`ReleaseSource` is the interface the service asks; `GitHubReleases` asks the public releases
API of the repository. The tests hand the service a fake, and the GitHub implementation an
`httpx.MockTransport`, so nothing in the suite reaches the network.

What a request carries is fixed here and is nothing about the user or the installation: the
program's name and version as the User-Agent (GitHub refuses a request without one), the media
type, the API version. No token, no identifier.
"""

import asyncio
import json
import logging
from dataclasses import dataclass
from typing import Protocol

import httpx

from .. import __version__

logger = logging.getLogger(__name__)

# The repository's releases, newest first. The list and not `/releases/latest`, which skips
# pre-releases: a host on a beta is told about the next beta too. Twenty is far more than one
# check needs, and still one page.
GITHUB_RELEASES_URL = (
    "https://api.github.com/repos/Yannis4444/Ultrastar-Wingman/releases?per_page=20"
)

# The whole request, connecting included: httpx's own timeout is per phase, so a server that
# trickles bytes could otherwise hold the check far longer.
REQUEST_SECONDS = 10.0

# GitHub's twenty releases with their notes are a few hundred kilobytes at most.
MAX_ANSWER_BYTES = 8 * 2**20

USER_AGENT = f"UltrastarWingman/{__version__}"


@dataclass(frozen=True)
class Release:
    """One published release, as much of it as the check needs."""

    tag: str
    prerelease: bool
    draft: bool


class ReleasesUnavailableError(Exception):
    """Nothing to read: offline, a name that does not resolve, a timeout, a 404 (a private
    repository, no release yet), a rate limit, a redirect. Ordinary, so logged at DEBUG."""


class ReleasesMalformedError(Exception):
    """An answer arrived that is not a list of releases. Somebody should hear of it, so logged
    as a WARNING."""


class ReleaseSource(Protocol):
    async def releases(self) -> list[Release]:
        """The published releases. Raises `ReleasesUnavailableError` or
        `ReleasesMalformedError`, never anything else."""
        ...


class GitHubReleases:
    """GitHub's REST answer for the repository's releases."""

    def __init__(self, url: str, transport: httpx.AsyncBaseTransport | None = None) -> None:
        self._url = url
        self._transport = transport

    async def releases(self) -> list[Release]:
        try:
            async with (
                asyncio.timeout(REQUEST_SECONDS),
                httpx.AsyncClient(
                    transport=self._transport,
                    # A redirect is an answer we do not follow: the address moved, or something
                    # between us and GitHub is sending us elsewhere.
                    follow_redirects=False,
                    timeout=REQUEST_SECONDS,
                    headers={
                        "User-Agent": USER_AGENT,
                        "Accept": "application/vnd.github+json",
                        "X-GitHub-Api-Version": "2022-11-28",
                    },
                ) as client,
                client.stream("GET", self._url) as response,
            ):
                if response.status_code != 200:
                    raise ReleasesUnavailableError(f"the server answered {response.status_code}")
                content = await _read_at_most(response, MAX_ANSWER_BYTES)
        except TimeoutError as error:
            raise ReleasesUnavailableError("no answer in time") from error
        except (httpx.HTTPError, httpx.InvalidURL, OSError) as error:
            raise ReleasesUnavailableError(str(error) or type(error).__name__) from error
        return parse_releases(content)


async def _read_at_most(response: httpx.Response, limit: int) -> bytes:
    """The body, refused once it grows past `limit`: read whole, an answer of hundreds of
    megabytes took gigabytes of memory, and parsing it held up every request for seconds,
    the timeout not cutting a read that never has to wait."""
    body = bytearray()
    async for chunk in response.aiter_bytes():
        body += chunk
        if len(body) > limit:
            raise ReleasesMalformedError(f"the answer is larger than {limit // 2**20} MiB")
    return bytes(body)


def parse_releases(content: bytes) -> list[Release]:
    """GitHub's list of releases. An entry without a usable tag is passed over; an answer that
    is not a list at all is `ReleasesMalformedError`."""
    try:
        data = json.loads(content)
    except (ValueError, UnicodeDecodeError) as error:
        raise ReleasesMalformedError(f"the answer is not JSON: {error}") from error
    except RecursionError as error:
        # Lists nested thousands deep: JSON, but no list of releases.
        raise ReleasesMalformedError("the answer is nested too deeply") from error
    if not isinstance(data, list):
        raise ReleasesMalformedError("the answer is not a list of releases")
    releases: list[Release] = []
    for entry in data:
        if not isinstance(entry, dict):
            continue
        tag = entry.get("tag_name")
        if not isinstance(tag, str):
            continue
        releases.append(
            Release(
                tag=tag,
                prerelease=entry.get("prerelease") is True,
                # Unknown counts as a draft: a draft is never offered.
                draft=entry.get("draft") is not False,
            )
        )
    return releases


def source_for(url: str) -> ReleaseSource:
    """The source the app asks. One function so the test suite can swap it for a fake in one
    place (`conftest.no_release_requests`)."""
    return GitHubReleases(url)
