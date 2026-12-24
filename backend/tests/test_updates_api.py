"""`GET /updates` and the switch that stops Wingman asking. Who may read it is the permission
matrix's (`test_permissions.py`); the check itself is `test_updates.py`'s."""

import asyncio

import pytest
from httpx import AsyncClient

from ultrastar_wingman import __version__
from ultrastar_wingman.app import create_app
from ultrastar_wingman.config import BootstrapSettings
from ultrastar_wingman.updates import releases, service
from ultrastar_wingman.updates.releases import Release
from ultrastar_wingman.updates.schema import AvailableRelease


async def test_nothing_is_offered_before_a_check(client: AsyncClient) -> None:
    response = await client.get("/api/v1/updates")

    assert response.status_code == 200
    assert response.json() == {"current": __version__, "available": None}


async def test_a_found_release_is_offered(client: AsyncClient) -> None:
    service._available = AvailableRelease(version="9.0.0", tag="v9.0.0")

    response = await client.get("/api/v1/updates")

    assert response.json()["available"] == {"version": "9.0.0", "tag": "v9.0.0"}


async def test_switching_the_check_off_drops_the_notice_at_once(
    client: AsyncClient, broadcast_events: list[dict[str, object]]
) -> None:
    service._available = AvailableRelease(version="9.0.0", tag="v9.0.0")

    patched = await client.patch("/api/v1/settings/host.check_for_updates", json={"value": False})

    assert patched.status_code == 200
    assert (await client.get("/api/v1/updates")).json()["available"] is None
    assert {"event": "updates.changed"} in broadcast_events


async def test_the_switch_is_the_last_word_even_before_the_task_catches_up(
    client: AsyncClient,
) -> None:
    await client.patch("/api/v1/settings/host.check_for_updates", json={"value": False})
    # A check that was already on the wire lands after the switch went off.
    service._available = AvailableRelease(version="9.0.0", tag="v9.0.0")

    assert (await client.get("/api/v1/updates")).json()["available"] is None


async def test_the_switch_is_a_host_setting_and_on_by_default(client: AsyncClient) -> None:
    settings = (await client.get("/api/v1/settings")).json()

    (switch,) = [setting for setting in settings if setting["key"] == "host.check_for_updates"]
    assert switch["group"] == "Host screen"
    assert switch["value_type"] == "bool"
    assert switch["default"] is True
    assert switch["value"] is True


async def test_a_release_source_that_never_answers_does_not_hold_up_the_start(
    bootstrap_settings: BootstrapSettings, monkeypatch: pytest.MonkeyPatch
) -> None:
    asked = asyncio.Event()

    class Silent:
        async def releases(self) -> list[Release]:
            asked.set()
            await asyncio.Event().wait()
            return []

    monkeypatch.setattr(releases, "source_for", lambda url: Silent())
    monkeypatch.setattr(service, "FIRST_CHECK_SECONDS", 0.0)
    app = create_app(bootstrap_settings)

    async with asyncio.timeout(10), app.router.lifespan_context(app):
        # The start is over while the request is still waiting for an answer, and the
        # shutdown does not wait for it either.
        await asyncio.wait_for(asyncio.shield(asked.wait()), 2)


def test_the_release_source_is_github_unless_told_otherwise(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("WINGMAN_RELEASES_URL", raising=False)
    plain = BootstrapSettings(_env_file=None)  # type: ignore[call-arg]
    assert plain.releases_url == releases.GITHUB_RELEASES_URL

    monkeypatch.setenv("WINGMAN_RELEASES_URL", "http://127.0.0.1:9/releases")
    stand_in = BootstrapSettings(_env_file=None)  # type: ignore[call-arg]
    assert stand_in.releases_url == "http://127.0.0.1:9/releases"
