from pathlib import Path

import pytest
from httpx import AsyncClient

from ultrastar_wingman import APP_NAME, __version__
from ultrastar_wingman.config import BootstrapSettings


async def test_health(client: AsyncClient) -> None:
    response = await client.get("/api/v1/health")
    assert response.status_code == 200
    assert response.json() == {"name": APP_NAME, "version": __version__}


async def test_join_url_names_a_reachable_host_and_the_port(client: AsyncClient) -> None:
    response = await client.get("/api/v1/join")
    assert response.status_code == 200
    url = response.json()["url"]
    # An IP on machines with a network, "localhost" without one — never 0.0.0.0.
    assert url.startswith("http://")
    assert not url.startswith("http://0.0.0.0")
    assert url.rsplit(":", 1)[1].isdigit()


async def test_openapi_schema_is_served_under_the_api_prefix(client: AsyncClient) -> None:
    # The frontend's client generator reads this exact URL (openapi-ts.config.ts).
    response = await client.get("/api/v1/openapi.json")
    assert response.status_code == 200
    paths = response.json()["paths"]
    assert "/api/v1/health" in paths
    # Handler names are the operation ids, so generated client methods stay readable.
    assert paths["/api/v1/settings"]["get"]["operationId"] == "list_settings"


async def test_list_settings_returns_definitions_with_defaults(client: AsyncClient) -> None:
    response = await client.get("/api/v1/settings")
    assert response.status_code == 200
    by_key = {item["key"]: item for item in response.json()}
    assert by_key["usdb.username"] == {
        "key": "usdb.username",
        "value": "",
        "value_type": "str",
        "default": "",
        "group": "Downloads",
        "description": (
            "Your account at usdb.animux.de. Wingman searches and downloads songs with it."
        ),
        "secret": False,
        "advanced": False,
        "choices": None,
        "is_set": False,
    }
    assert by_key["usdb.password"]["secret"] is True
    # The overrides of what `usdx.base_path` already derives are the settings the UI folds
    # away; the base path itself is not one of them.
    assert by_key["usdx.songs_dir"]["advanced"] is True
    assert by_key["usdx.base_path"]["advanced"] is False


async def test_patch_setting_updates_the_value(client: AsyncClient) -> None:
    response = await client.patch("/api/v1/settings/usdb.username", json={"value": "singer"})
    assert response.status_code == 200
    assert response.json()["value"] == "singer"
    assert response.json()["is_set"] is True

    listed = {item["key"]: item for item in (await client.get("/api/v1/settings")).json()}
    assert listed["usdb.username"]["value"] == "singer"
    assert listed["usdb.username"]["is_set"] is True


async def test_patch_null_resets_a_setting_to_its_default(client: AsyncClient) -> None:
    await client.patch("/api/v1/settings/downloads.parallel", json={"value": 5})

    response = await client.patch("/api/v1/settings/downloads.parallel", json={"value": None})
    assert response.status_code == 200
    assert response.json()["value"] == 2
    assert response.json()["is_set"] is False

    listed = {item["key"]: item for item in (await client.get("/api/v1/settings")).json()}
    assert listed["downloads.parallel"]["value"] == 2
    assert listed["downloads.parallel"]["is_set"] is False


async def test_secret_values_are_never_returned(client: AsyncClient) -> None:
    response = await client.patch("/api/v1/settings/usdb.password", json={"value": "hunter2"})
    assert response.status_code == 200
    assert response.json()["value"] is None
    # The one thing the UI may know about a secret: whether it is configured.
    assert response.json()["is_set"] is True

    listed = {item["key"]: item for item in (await client.get("/api/v1/settings")).json()}
    assert listed["usdb.password"]["value"] is None
    assert listed["usdb.password"]["is_set"] is True


async def test_patch_unknown_setting_is_404(client: AsyncClient) -> None:
    response = await client.patch("/api/v1/settings/nope.nope", json={"value": "x"})
    assert response.status_code == 404


async def test_patch_with_a_wrong_type_is_rejected(client: AsyncClient) -> None:
    response = await client.patch("/api/v1/settings/usdb.username", json={"value": 5})
    assert response.status_code == 422
    assert response.json()["detail"] == "Enter text."

    listed = {item["key"]: item for item in (await client.get("/api/v1/settings")).json()}
    assert listed["usdb.username"]["value"] == ""


@pytest.mark.parametrize(
    ("key", "value", "reason"),
    [
        ("downloads.parallel", 0, "Enter a whole number from 1 to 10."),
        ("downloads.parallel", 2.5, "Enter a whole number."),
        ("sound.master_volume", 101, "Enter a whole number from 0 to 100."),
        ("usdb.base_url", "usdb", "The address has to start with http:// or https://."),
        ("host.join_url", "a b", "Take the spaces out of the address."),
        ("downloads.normalize_loudness", "yes", "Choose on or off."),
    ],
)
async def test_a_refused_value_is_answered_with_a_sentence_and_no_key(
    client: AsyncClient, key: str, value: object, reason: str
) -> None:
    response = await client.patch(f"/api/v1/settings/{key}", json={"value": value})
    assert response.status_code == 422
    assert response.json() == {"detail": reason}


def test_bootstrap_settings_read_the_wingman_env_prefix(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("WINGMAN_DATA_DIR", str(tmp_path))
    monkeypatch.setenv("WINGMAN_PORT", "9999")
    settings = BootstrapSettings()
    assert settings.data_dir == tmp_path
    assert settings.port == 9999
    assert settings.host == "0.0.0.0"
    assert settings.database_url.endswith("/wingman.db")


def test_bootstrap_defaults() -> None:
    settings = BootstrapSettings(_env_file=None)  # type: ignore[call-arg]
    assert settings.port == 8080
    assert settings.host == "0.0.0.0"
    assert settings.database_path.name == "wingman.db"
