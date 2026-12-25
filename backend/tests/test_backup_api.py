"""The backup routes, and one backup all the way: made, uploaded, restarted, restored. The matrix
in `test_permissions.py` covers who may."""

import shutil
import zipfile
from io import BytesIO
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

from backup_files import PNG, backup_members, execute, zipped
from conftest import BASE_URL, admin_client, authenticate_admin
from ultrastar_wingman.app import create_app
from ultrastar_wingman.backup import api, archive, folders, service
from ultrastar_wingman.config import BootstrapSettings
from ultrastar_wingman.db import known_revisions

BACKUP = "/api/v1/backup"
EXPORT = "/api/v1/backup/export"
RESTORE = "/api/v1/backup/restore"
HEAD = max(known_revisions())


def upload(data: bytes, name: str = "wingman-backup.zip") -> dict[str, tuple[str, bytes, str]]:
    return {"file": (name, data, "application/zip")}


@pytest.fixture
def sound(migrated_database: Path) -> bytes:
    return zipped(backup_members(migrated_database, HEAD)).getvalue()


async def test_an_export_is_a_zip_and_leaves_nothing_behind(
    client: AsyncClient, bootstrap_settings: BootstrapSettings
) -> None:
    response = await client.post(EXPORT)

    assert response.status_code == 200
    assert response.headers["content-type"] == "application/zip"
    assert response.headers["cache-control"] == "no-store"
    disposition = response.headers["content-disposition"]
    assert disposition.startswith('attachment; filename="wingman-backup-20')
    assert disposition.endswith('.zip"')
    with zipfile.ZipFile(BytesIO(response.content)) as backup:
        assert backup.namelist() == ["manifest.json", "wingman.db"]
    assert list(bootstrap_settings.data_dir.glob("backup-tmp-*")) == []


async def test_too_much_data_is_said(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(archive, "MAX_UNCOMPRESSED_BYTES", 10)

    response = await client.post(EXPORT)

    assert response.status_code == 413
    assert "copy its data folder by hand" in response.json()["detail"]


async def test_a_full_drive_is_said(client: AsyncClient, monkeypatch: pytest.MonkeyPatch) -> None:
    class Full:
        free = 0

    monkeypatch.setattr(service.shutil, "disk_usage", lambda _: Full)

    response = await client.post(EXPORT)

    assert response.status_code == 507
    assert "too full" in response.json()["detail"]


async def test_an_upload_waits_until_it_is_taken_back(client: AsyncClient, sound: bytes) -> None:
    nothing = {
        "staged": None,
        "last_restore": None,
        "previous_data": None,
        "max_bytes": archive.MAX_BACKUP_BYTES,
    }
    assert (await client.get(BACKUP)).json() == nothing

    response = await client.post(RESTORE, files=upload(sound))

    assert response.status_code == 200, response.text
    staged = response.json()["staged"]
    assert staged["created_at"] == "2026-12-24T20:00:00Z"
    assert staged["app_version"] == "1.2.3"
    assert (await client.get(BACKUP)).json() == response.json()

    assert (await client.delete(RESTORE)).status_code == 204
    assert (await client.get(BACKUP)).json() == nothing
    assert (await client.delete(RESTORE)).status_code == 204


async def test_a_file_in_use_is_a_conflict(
    client: AsyncClient, sound: bytes, monkeypatch: pytest.MonkeyPatch
) -> None:
    """And the backup that waited still does."""
    waiting = (await client.post(RESTORE, files=upload(sound))).json()

    def held(*_: object) -> None:
        raise PermissionError

    monkeypatch.setattr(folders, "move", held)

    for response in (
        await client.post(RESTORE, files=upload(sound)),
        await client.delete(RESTORE),
    ):
        assert response.status_code == 409
        assert response.json()["detail"].startswith("Another program has a file")
    assert (await client.get(BACKUP)).json() == waiting


async def test_too_little_memory_is_said(
    client: AsyncClient, sound: bytes, monkeypatch: pytest.MonkeyPatch
) -> None:
    def greedy(*_: object) -> None:
        raise MemoryError

    monkeypatch.setattr(service, "read_archive", greedy)

    response = await client.post(RESTORE, files=upload(sound))

    assert response.status_code == 422
    assert "too little free memory" in response.json()["detail"]


@pytest.mark.parametrize("data", [b"", b"no zip"])
async def test_a_refusal_is_a_sentence(client: AsyncClient, data: bytes) -> None:
    response = await client.post(RESTORE, files=upload(data))

    assert response.status_code == 422
    assert response.json() == {
        "detail": "This is not a Wingman backup. Choose the .zip file Wingman saved."
    }


async def test_an_upload_without_a_file_is_refused(client: AsyncClient) -> None:
    for body in ({}, {"data": {"file": "text"}}, {"files": {"other": b"x"}}):
        response = await client.post(RESTORE, **body)
        assert response.status_code == 422, body
        assert "There is no file in this upload" in response.json()["detail"]


async def test_an_upload_past_the_cap_is_refused_while_it_arrives(
    client: AsyncClient, monkeypatch: pytest.MonkeyPatch, bootstrap_settings: BootstrapSettings
) -> None:
    monkeypatch.setattr(api, "MAX_BACKUP_BYTES", 1000)
    monkeypatch.setattr(api, "MULTIPART_OVERHEAD_BYTES", 500)

    # By what the request says about itself, by what the file turned out to be…
    for size in (2000, 1100):
        response = await client.post(RESTORE, files=upload(b"x" * size))
        assert response.status_code == 413, size

    # …and by counting, where the request does not say.
    sent = 0

    async def endless():  # type: ignore[no-untyped-def]
        nonlocal sent
        yield b'--b\r\nContent-Disposition: form-data; name="file"; filename="a.zip"\r\n\r\n'
        for _ in range(1000):
            sent += 100
            yield b"x" * 100

    response = await client.post(
        RESTORE,
        content=endless(),
        headers={"content-type": "multipart/form-data; boundary=b"},
    )
    assert response.status_code == 413
    assert "This file is larger" in response.json()["detail"]
    assert sent < 10_000
    assert list(bootstrap_settings.data_dir.glob("backup-tmp-*")) == []


async def test_a_caller_who_may_not_is_refused_before_the_body_is_read(
    anonymous_client: AsyncClient,
) -> None:
    async def body():  # type: ignore[no-untyped-def]
        raise AssertionError("the body was read")
        yield b""

    response = await anonymous_client.post(
        RESTORE, content=body(), headers={"content-type": "multipart/form-data; boundary=b"}
    )

    assert response.status_code == 403


@pytest.mark.parametrize("value", ["[" * 200_000, "1" * 5000])
async def test_no_restored_setting_keeps_wingman_from_starting(
    bootstrap_settings: BootstrapSettings, migrated_database: Path, tmp_path: Path, value: str
) -> None:
    rigged = tmp_path / "rigged.db"
    shutil.copyfile(migrated_database, rigged)
    execute(rigged, f"INSERT INTO settings (key, value) VALUES ('host.join_url', '{value}')")
    await service.stage_restore(bootstrap_settings, zipped(backup_members(rigged, HEAD)))

    app = create_app(bootstrap_settings)
    async with app.router.lifespan_context(app):
        status = await service.status(bootstrap_settings)

    assert status.last_restore is not None
    assert status.last_restore.outcome == "applied"


async def test_a_backup_from_one_wingman_into_another(
    bootstrap_settings: BootstrapSettings, tmp_path: Path, migrated_database: Path
) -> None:
    """Two lifespans over the second data folder, one after the other: the restart."""
    first = create_app(bootstrap_settings)
    async with first.router.lifespan_context(first):
        await authenticate_admin(first)
        async with admin_client(first) as client:
            registered = await client.post(
                "/api/v1/auth/register", json={"username": "anna", "password": "a long password"}
            )
            assert registered.status_code in (200, 201), registered.text
        async with admin_client(first) as client:
            people = (await client.get("/api/v1/players")).json()["players"]
            anna = next(player for player in people if player["name"] == "anna")
            uploaded = await client.put(
                f"/api/v1/players/{anna['id']}/avatar",
                files={"file": ("a.png", PNG, "image/png")},
            )
            assert uploaded.status_code == 200, uploaded.text
            await client.patch("/api/v1/settings/usdb.password", json={"value": "a secret"})
            backup = (await client.post(EXPORT)).content

    second_dir = tmp_path / "second"
    second_dir.mkdir()
    settings = bootstrap_settings.model_copy(update={"data_dir": second_dir})
    shutil.copyfile(migrated_database, settings.database_path)
    second = create_app(settings)
    async with second.router.lifespan_context(second):
        await authenticate_admin(second)
        async with admin_client(second) as client:
            assert (await client.post(RESTORE, files=upload(backup))).status_code == 200
            # Still the old one.
            assert (await client.get("/api/v1/players")).json()["players"] == []

    restarted = create_app(settings)
    async with restarted.router.lifespan_context(restarted):
        async with admin_client(restarted) as client:
            # The administrator's browser from before the restart is nobody now.
            assert (await client.get(BACKUP)).status_code == 403
        async with AsyncClient(transport=ASGITransport(app=restarted), base_url=BASE_URL) as client:
            login = await client.post(
                "/api/v1/auth/login", json={"username": "anna", "password": "a long password"}
            )
            assert login.status_code == 200, login.text
            picture = await client.get(f"/api/v1/players/{anna['id']}/avatar")
            assert picture.content == PNG
            host = await client.post(
                "/api/v1/auth/host", json={"token": restarted.state.host_token.unused}
            )
            assert host.status_code == 200, host.text
            status = (await client.get(BACKUP)).json()
            assert status["staged"] is None
            assert status["last_restore"]["outcome"] == "applied"
            assert status["previous_data"] == "before-restore"
            stored = (await client.get("/api/v1/settings")).json()
            password = next(row for row in stored if row["key"] == "usdb.password")
            assert password["is_set"] is True
    assert (settings.avatars_dir / f"{anna['id']}.png").read_bytes() == PNG
