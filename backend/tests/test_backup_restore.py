"""A backup from one data folder into another: made, laid ready, and applied at a start, with
every way that can go wrong leaving the data as it was."""

import asyncio
import io
import logging
import os
import shutil
import sqlite3
import threading
import time
import zipfile
from collections.abc import Callable
from contextlib import closing
from pathlib import Path

import pytest
from alembic import command
from alembic.config import Config
from sqlalchemy.exc import OperationalError

from backup_files import (
    JPEG,
    PNG,
    backup_members,
    execute,
    full_drive_error,
    manifest,
    rows,
    zipped,
)
from ultrastar_wingman.backup import database, folders, restore, schema_pages, service
from ultrastar_wingman.backup.archive import BackupError, NotEnoughSpaceError
from ultrastar_wingman.config import BootstrapSettings, sqlite_url
from ultrastar_wingman.db import known_revisions, migrations_dir, run_migrations

NOW = "2026-12-24 20:00:00.000000"
HEAD = max(known_revisions())


def settings_for(directory: Path) -> BootstrapSettings:
    directory.mkdir(parents=True)
    return BootstrapSettings(
        data_dir=directory,
        open_browser=False,
        frontend_dir=directory / "no-frontend",
        usdx_dir=None,
    )


def add_player(database: Path, player_id: str, avatar: str | None = None) -> None:
    with closing(sqlite3.connect(database)) as connection, connection:
        connection.execute(
            "INSERT INTO players (id, name, registered, avatar_file, avatar_source,"
            " avatar_source_url, avatar_source_etag, created_at)"
            " VALUES (?, ?, 0, ?, 'oidc', 'https://id.test/p', 'tag', ?)",
            (player_id, f"player {player_id}", avatar, NOW),
        )


def add_login(database: Path, token: str) -> None:
    execute(
        database,
        "INSERT INTO sessions (token_hash, is_host, created_at, last_seen_at, expires_at)"
        f" VALUES ('{token}', 1, '{NOW}', '{NOW}', '2099-01-01 00:00:00.000000')",
    )


@pytest.fixture
def source(tmp_path: Path, migrated_database: Path) -> BootstrapSettings:
    """The Wingman a backup is made of."""
    settings = settings_for(tmp_path / "source")
    shutil.copyfile(migrated_database, settings.database_path)
    settings.avatars_dir.mkdir()
    settings.achievement_icons_dir.mkdir()
    (settings.avatars_dir / "anna.png").write_bytes(PNG)
    (settings.achievement_icons_dir / "own.jpg").write_bytes(JPEG)
    add_player(settings.database_path, "anna", str(settings.avatars_dir / "anna.png"))
    add_login(settings.database_path, "source-login")
    execute(
        settings.database_path,
        "INSERT INTO settings (key, value) VALUES ('usdb.password', '\"a secret\"')",
        "INSERT INTO achievements (id, name, description, color, hidden, enabled, built_in,"
        " sort_order, definition, combine, icon_file, created_at)"
        " VALUES ('own', 'Own', '', 'gold', 0, 1, 0, 99, '[]', 'all',"
        f" '{settings.achievement_icons_dir / 'own.jpg'}', '{NOW}')",
        *(
            "INSERT INTO downloads (source, source_song_id, status, created_at, updated_at)"
            f" VALUES ('usdb', '{number}', '{status}', '{NOW}', '{NOW}')"
            for number, status in enumerate(("queued", "running", "finished"))
        ),
    )
    return settings


@pytest.fixture
def home(tmp_path: Path, migrated_database: Path) -> BootstrapSettings:
    """The Wingman it is restored into: data of its own, in a folder with a name to trip over."""
    settings = settings_for(tmp_path / "Jörg's 100% dåta #1")
    shutil.copyfile(migrated_database, settings.database_path)
    settings.avatars_dir.mkdir()
    (settings.avatars_dir / "old.png").write_bytes(PNG)
    add_player(settings.database_path, "old", str(settings.avatars_dir / "old.png"))
    add_login(settings.database_path, "home-login")
    (settings.data_dir / "bin").mkdir()
    (settings.data_dir / "bin" / "yt-dlp.exe").write_bytes(b"tool")
    return settings


def players(settings: BootstrapSettings) -> list[object]:
    return [row[0] for row in rows(settings.database_path, "SELECT id FROM players ORDER BY id")]


def snapshot_of(settings: BootstrapSettings) -> dict[str, bytes]:
    """Every file of the data itself: what a failed restore must leave exactly alone."""
    return {
        path.relative_to(settings.data_dir).as_posix(): path.read_bytes()
        for name in folders.ITEMS
        for path in (settings.data_dir / name, *(settings.data_dir / name).glob("*"))
        if path.is_file()
    }


async def move_over(source: BootstrapSettings, home: BootstrapSettings) -> None:
    archive = await service.make_backup(source)
    with archive.open("rb") as file:
        await service.stage_restore(home, file)
    folders.remove(archive.parent)


def names(settings: BootstrapSettings) -> list[str]:
    return sorted(path.name for path in settings.data_dir.iterdir())


async def test_a_backup_leaves_the_logins_out_and_the_running_database_alone(
    source: BootstrapSettings, tmp_path: Path
) -> None:
    before = snapshot_of(source)

    archive = await service.make_backup(source)

    target = tmp_path / "read"
    target.mkdir()
    with archive.open("rb") as file:
        read = service.read_archive(file, target)
    assert read.schema_revision == HEAD
    assert read.app_version == service.__version__
    assert rows(target / "wingman.db", "SELECT * FROM sessions") == []
    # Not merely deleted: a deleted row stays readable in the file until it is overwritten.
    assert b"source-login" not in (target / "wingman.db").read_bytes()
    assert rows(target / "wingman.db", "SELECT value FROM settings") == [('"a secret"',)]
    assert snapshot_of(source) == before
    assert len(rows(source.database_path, "SELECT * FROM sessions")) == 1
    # Alone in its folder, which is what the response deletes.
    assert [path.name for path in archive.parent.iterdir()] == [service.ARCHIVE_FILE]


async def test_a_backup_waits_out_a_write(source: BootstrapSettings) -> None:
    with closing(sqlite3.connect(source.database_path, isolation_level=None)) as writer:
        writer.execute("BEGIN EXCLUSIVE")
        writer.execute("DELETE FROM players")
        making = asyncio.create_task(service.make_backup(source))
        done, _ = await asyncio.wait({making}, timeout=0.3)
        assert not done
        writer.execute("ROLLBACK")
        archive = await making

    folders.remove(archive.parent)


async def test_a_backup_that_fails_leaves_no_copy_behind(
    source: BootstrapSettings, monkeypatch: pytest.MonkeyPatch
) -> None:
    def broken(*_: object) -> None:
        raise OSError("gone")

    before = names(source)
    monkeypatch.setattr(service, "write_archive", broken)

    with pytest.raises(OSError, match="gone"):
        await service.make_backup(source)

    assert names(source) == before


async def test_a_restore_waits_and_then_replaces_everything(
    source: BootstrapSettings, home: BootstrapSettings, caplog: pytest.LogCaptureFixture
) -> None:
    before = snapshot_of(home)
    await move_over(source, home)

    # Laid ready only.
    assert snapshot_of(home) == before
    waiting = await service.status(home)
    assert waiting.staged is not None
    assert waiting.last_restore is None

    with caplog.at_level(logging.INFO):
        await restore.apply_staged(home)
    said = [record for record in caplog.records if record.name.startswith("ultrastar_wingman")]
    assert [record.levelname for record in said] == ["INFO"]
    assert said[0].getMessage().startswith("Restored the backup of ")

    assert names(home) == [
        "achievement_icons",
        "avatars",
        "before-restore",
        "bin",
        "last-restore.json",
        "wingman.db",
    ]
    assert players(home) == ["anna"]
    avatar = home.avatars_dir / "anna.png"
    icon = home.achievement_icons_dir / "own.jpg"
    assert avatar.read_bytes() == PNG
    assert icon.read_bytes() == JPEG
    assert rows(home.database_path, "SELECT avatar_file, avatar_source FROM players") == [
        (str(avatar), "oidc")
    ]
    assert rows(
        home.database_path, "SELECT icon_file FROM achievements WHERE icon_file IS NOT NULL"
    ) == [(str(icon),)]
    assert rows(home.database_path, "SELECT * FROM sessions") == []
    assert rows(home.database_path, "SELECT value FROM settings") == [('"a secret"',)]
    # Nothing somebody queued back then starts by itself today.
    assert rows(home.database_path, "SELECT status, error FROM downloads ORDER BY id") == [
        ("failed", "interrupted by a restore"),
        ("failed", "interrupted by a restore"),
        ("finished", None),
    ]
    kept = home.data_dir / folders.KEPT
    assert {
        path.relative_to(kept).as_posix(): path.read_bytes()
        for path in kept.rglob("*")
        if path.is_file()
    } == before

    status = await service.status(home)
    assert status.staged is None
    assert status.last_restore is not None
    assert status.last_restore.outcome == "applied"
    assert status.last_restore.created_at == waiting.staged.created_at
    assert status.last_restore.error is None

    # The next start has nothing to do, and the restored database is one Wingman opens.
    after = snapshot_of(home)
    await restore.apply_staged(home)
    await run_migrations(home.database_url)
    assert snapshot_of(home) == after


async def test_a_second_restore_replaces_the_safety_copy(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    await move_over(source, home)
    await restore.apply_staged(home)
    add_player(home.database_path, "bert")
    # Windows deletes no read-only file by itself.
    os.chmod(home.data_dir / folders.KEPT / "avatars" / "old.png", 0o444)
    await move_over(source, home)
    await restore.apply_staged(home)

    assert players(home) == ["anna"]
    kept = home.data_dir / folders.KEPT / "wingman.db"
    assert rows(kept, "SELECT id FROM players ORDER BY id") == [("anna",), ("bert",)]
    assert not (home.data_dir / folders.KEPT / "avatars" / "old.png").exists()


@pytest.mark.parametrize(
    "stored",
    [
        r"C:\Users\Jörg\AppData\Local\Ultrastar Wingman\avatars\anna.png",
        "/home/joerg/.local/share/Ultrastar Wingman/avatars/anna.png",
        # Replaced by a picture of another format between the snapshot and the packing.
        r"D:\data\avatars\anna.webp",
    ],
)
async def test_a_picture_is_found_whatever_machine_it_comes_from(
    source: BootstrapSettings, home: BootstrapSettings, stored: str
) -> None:
    execute(source.database_path, f"UPDATE players SET avatar_file = '{stored}'")
    await move_over(source, home)
    await restore.apply_staged(home)

    assert rows(home.database_path, "SELECT avatar_file FROM players") == [
        (str(home.avatars_dir / "anna.png"),)
    ]


async def test_a_picture_that_is_not_in_the_backup_is_none(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    """And as if there had never been one, or single sign-on would only ask whether the picture
    has changed and never bring it back."""
    (source.avatars_dir / "anna.png").unlink()
    await move_over(source, home)
    await restore.apply_staged(home)

    assert rows(
        home.database_path,
        "SELECT avatar_file, avatar_source, avatar_source_url, avatar_source_etag FROM players",
    ) == [(None, "manual", None, None)]


async def test_the_picture_of_that_very_name_comes_first(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    """Both formats are there where Wingman could not delete the older one."""
    (source.avatars_dir / "anna.jpg").write_bytes(JPEG)
    (source.avatars_dir / "anna.webp").write_bytes(b"RIFF\x1a\0\0\0WEBPVP8X" + bytes(14))
    await move_over(source, home)
    await restore.apply_staged(home)

    assert rows(home.database_path, "SELECT avatar_file FROM players") == [
        (str(home.avatars_dir / "anna.png"),)
    ]


def upgrade(path: Path, revision: str) -> None:
    config = Config()
    config.set_main_option("script_location", str(migrations_dir()))
    config.set_main_option("sqlalchemy.url", sqlite_url(path).replace("%", "%%"))
    command.upgrade(config, revision)


async def test_an_older_backup_is_brought_up_to_date(
    home: BootstrapSettings, tmp_path: Path
) -> None:
    old = tmp_path / "old.db"
    # Before the avatars' source (0036) and the permission groups (0039).
    await asyncio.to_thread(upgrade, old, "0035")
    execute(
        old,
        "INSERT INTO players (id, name, registered, avatar_file, created_at)"
        rf" VALUES ('anna', 'Anna', 0, 'C:\old\avatars\anna.png', '{NOW}')",
    )
    archive = zipped(backup_members(old, "0035") | {"avatars/anna.png": PNG})

    await service.stage_restore(home, archive)
    await restore.apply_staged(home)

    assert rows(home.database_path, "SELECT version_num FROM alembic_version") == [(HEAD,)]
    assert rows(home.database_path, "SELECT id, avatar_file FROM players") == [
        ("anna", str(home.avatars_dir / "anna.png"))
    ]


async def refused(home: BootstrapSettings, archive: io.BytesIO, match: str) -> None:
    before = names(home)
    with pytest.raises(BackupError, match=match):
        await service.stage_restore(home, archive)
    assert names(home) == before


async def test_a_newer_backup_is_refused(home: BootstrapSettings, migrated_database: Path) -> None:
    await refused(
        home,
        zipped(backup_members(migrated_database, "9999")),
        r"newer Wingman \(1\.2\.3\)\. Update Wingman first",
    )


async def test_a_database_that_is_not_the_manifests_is_refused(
    home: BootstrapSettings, migrated_database: Path, tmp_path: Path
) -> None:
    await refused(home, zipped(backup_members(migrated_database, "0035")), "not the one")

    empty = tmp_path / "empty.db"
    empty.write_bytes(b"")
    await refused(home, zipped(backup_members(empty, HEAD)), "its database cannot be read")

    text = tmp_path / "text.db"
    text.write_bytes(b"not a database, but long enough to look at" * 100)
    await refused(home, zipped(backup_members(text, HEAD)), "its database cannot be read")


def page_of(path: Path, name: str) -> tuple[int, int]:
    """Where the first page of a table or an index begins and ends in the file."""
    page = rows(path, f"SELECT rootpage FROM sqlite_master WHERE name = '{name}'")[0][0]
    size = rows(path, "PRAGMA page_size")[0][0]
    assert isinstance(page, int)
    assert isinstance(size, int)
    return (page - 1) * size, page * size


async def test_a_damaged_table_is_refused(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    broken = source.database_path
    start, end = page_of(broken, "players")
    data = bytearray(broken.read_bytes())
    data[start:end] = b"\xff" * (end - start)
    broken.write_bytes(data)

    await refused(home, zipped(backup_members(broken, HEAD)), "its database cannot be read")


async def test_a_damaged_index_costs_nothing(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    """Only the rows are taken, and the index is made anew."""
    broken = source.database_path
    start, _ = page_of(broken, "ix_players_name_lower")
    data = bytearray(broken.read_bytes())
    # The number of entries in it.
    data[start + 3 : start + 5] = b"\0\0"
    broken.write_bytes(data)
    assert rows(broken, "PRAGMA integrity_check") != [("ok",)]

    await service.stage_restore(home, zipped(backup_members(broken, HEAD)))
    await restore.apply_staged(home)

    assert players(home) == ["anna"]
    assert rows(home.database_path, "PRAGMA integrity_check") == [("ok",)]


async def test_a_refused_upload_leaves_the_one_that_waits(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    await move_over(source, home)
    waiting = await service.status(home)

    await refused(home, io.BytesIO(b"nonsense"), "not a Wingman backup")

    assert await service.status(home) == waiting


async def test_a_second_upload_takes_the_place_of_the_first(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    await move_over(source, home)
    add_player(source.database_path, "bert")
    await move_over(source, home)
    await restore.apply_staged(home)

    assert players(home) == ["anna", "bert"]


async def test_a_discarded_restore_does_not_happen(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    before = names(home)
    await move_over(source, home)
    await service.discard_restore(home)
    # A second press, or another host's, is no error.
    await service.discard_restore(home)

    assert names(home) == before
    await restore.apply_staged(home)
    assert players(home) == ["old"]


async def assert_failed(
    home: BootstrapSettings, before: dict[str, bytes], reason: str, logs: pytest.LogCaptureFixture
) -> None:
    """The start goes on with the data it had, and says why; the next one does not try again."""
    await restore.apply_staged(home)

    assert snapshot_of(home) == before
    status = await service.status(home)
    assert status.staged is None
    assert status.last_restore is not None
    assert status.last_restore.outcome == "failed"
    assert reason in (status.last_restore.error or "")
    assert str(home.data_dir) not in (status.last_restore.error or "")
    assert (home.data_dir / folders.FAILED / "wingman.db").exists()
    assert not (home.data_dir / folders.KEPT).exists()
    assert [record.levelname for record in logs.records] == ["WARNING"]
    logs.clear()

    await restore.apply_staged(home)
    assert snapshot_of(home) == before
    assert logs.records == []


async def test_an_older_wingman_does_not_restore_a_newer_backup(
    source: BootstrapSettings,
    home: BootstrapSettings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    """Uploaded, and then Wingman was downgraded before it started again."""
    before = snapshot_of(home)
    await move_over(source, home)
    monkeypatch.setattr(restore, "known_revisions", lambda: known_revisions() - {HEAD})

    await assert_failed(home, before, "Update Wingman first", caplog)


async def test_a_database_that_cannot_be_brought_up_to_date_is_not_restored(
    source: BootstrapSettings,
    home: BootstrapSettings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    before = snapshot_of(home)
    await move_over(source, home)
    monkeypatch.setattr(restore, "upgrade_to_head", raising(RuntimeError("a migration")))

    await assert_failed(home, before, "Something unexpected", caplog)


async def test_a_waiting_backup_that_lost_a_part_is_not_restored(
    source: BootstrapSettings, home: BootstrapSettings, caplog: pytest.LogCaptureFixture
) -> None:
    before = snapshot_of(home)
    await move_over(source, home)
    (home.data_dir / folders.PENDING / folders.STAGED_FILE).unlink()

    await assert_failed(home, before, "part of it is missing", caplog)


class PowerCut(BaseException):
    """Ends the process where it stands: nothing after it runs."""


def moves_of_a_restore(home: BootstrapSettings) -> int:
    # The folder itself; the database and the avatars out; three in; the step that counts.
    assert not home.achievement_icons_dir.exists()
    return 1 + 2 + 3 + 1


def failing_move(
    number: int, error: Callable[[], BaseException], *, for_good: bool = False
) -> Callable[[Path, Path], None]:
    """`folders.move` whose `number`th call fails, and every one after it `for_good`."""
    calls = 0

    def move(source: Path, target: Path) -> None:
        nonlocal calls
        calls += 1
        if calls == number or (for_good and calls > number):
            raise error()
        os.rename(source, target)

    return move


@pytest.mark.parametrize("number", range(1, 8))
async def test_a_file_in_use_puts_everything_back(
    source: BootstrapSettings,
    home: BootstrapSettings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    number: int,
) -> None:
    assert moves_of_a_restore(home) == 7
    before = snapshot_of(home)
    await move_over(source, home)
    monkeypatch.setattr(folders, "move", failing_move(number, PermissionError))

    await assert_failed(home, before, "Another program has a file", caplog)


@pytest.mark.parametrize("number", range(1, 8))
async def test_a_power_cut_is_made_good_by_the_next_start(
    source: BootstrapSettings,
    home: BootstrapSettings,
    monkeypatch: pytest.MonkeyPatch,
    number: int,
) -> None:
    before = snapshot_of(home)
    await move_over(source, home)
    with monkeypatch.context() as patched:
        # `for_good`: a process that is gone puts nothing back either.
        patched.setattr(folders, "move", failing_move(number, PowerCut, for_good=True))
        with pytest.raises(PowerCut):
            await restore.apply_staged(home)

    await restore.apply_staged(home)

    assert players(home) == ["anna"]
    assert names(home) == [
        "achievement_icons",
        "avatars",
        "before-restore",
        "bin",
        "last-restore.json",
        "wingman.db",
    ]
    kept = home.data_dir / folders.KEPT
    assert {
        path.relative_to(kept).as_posix(): path.read_bytes()
        for path in kept.rglob("*")
        if path.is_file()
    } == before


async def test_a_swap_that_cannot_be_undone_does_not_start_on_an_empty_database(
    source: BootstrapSettings,
    home: BootstrapSettings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    await move_over(source, home)
    with monkeypatch.context() as patched:
        patched.setattr(folders, "move", failing_move(4, PermissionError, for_good=True))
        for _ in range(2):
            with pytest.raises(PermissionError):
                await restore.apply_staged(home)
    assert "Nothing is lost" in caplog.text

    await restore.apply_staged(home)

    assert players(home) == ["anna"]


async def test_the_journal_of_the_old_database_goes_with_it(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    """Left beside the restored one, SQLite would roll it back into that."""
    journal = home.data_dir / "wingman.db-journal"
    journal.write_bytes(b"of the old one")
    await move_over(source, home)
    await restore.apply_staged(home)

    assert not journal.exists()
    assert (home.data_dir / folders.KEPT / journal.name).read_bytes() == b"of the old one"


async def test_what_a_crash_left_is_cleared_and_never_restored(home: BootstrapSettings) -> None:
    before = names(home)
    leftover = folders.temporary(home.data_dir)
    (leftover / "wingman.db").write_bytes(b"half of an upload")

    await restore.apply_staged(home)

    assert names(home) == before
    assert players(home) == ["old"]


async def test_a_wingman_without_data_takes_a_restore(
    source: BootstrapSettings, tmp_path: Path
) -> None:
    empty = settings_for(tmp_path / "empty")
    await move_over(source, empty)
    await restore.apply_staged(empty)

    assert players(empty) == ["anna"]
    # Nothing was there to keep.
    assert names(empty) == ["achievement_icons", "avatars", "last-restore.json", "wingman.db"]


def test_a_manifest_of_this_wingman_is_one_it_takes() -> None:
    """The version and the revision are held to a shape; the ones in use have to fit it."""
    assert manifest(HEAD, app_version=service.__version__).app_version == service.__version__


# --- A database is a program too --------------------------------------------------------------

REFUSED = r"something Wingman never puts in one|its database cannot be read"
ENDLESS = "WITH RECURSIVE n(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM n)"


def hidden_trigger(path: Path) -> None:
    """A trigger whose row in the schema says that it is a table. SQLite may refuse it itself."""
    execute(path, "CREATE TRIGGER t AFTER INSERT ON players BEGIN DELETE FROM scores; END")
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.execute("PRAGMA writable_schema = ON")
        connection.execute("UPDATE sqlite_master SET type = 'table', rootpage = 2 WHERE name = 't'")


@pytest.mark.parametrize(
    "statements",
    [
        # Every start deletes the logins.
        [
            "CREATE TRIGGER t BEFORE DELETE ON sessions BEGIN"
            " SELECT count(*) FROM (WITH RECURSIVE n(i) AS"
            " (SELECT 1 UNION ALL SELECT i + 1 FROM n) SELECT i FROM n); END"
        ],
        # Whoever registers becomes an administrator.
        [
            "CREATE TRIGGER t AFTER INSERT ON users BEGIN"
            " INSERT INTO user_groups (user_id, group_id) VALUES (new.id, 'admin'); END"
        ],
        # The first thing that is read of it.
        [
            "DROP TABLE alembic_version",
            f"CREATE VIEW alembic_version AS {ENDLESS} SELECT i AS version_num FROM n WHERE i < 0",
        ],
        ["CREATE VIRTUAL TABLE t USING fts5(a)"],
        hidden_trigger,
    ],
)
async def test_a_database_with_a_program_in_it_is_refused(
    source: BootstrapSettings,
    home: BootstrapSettings,
    tmp_path: Path,
    statements: list[str] | Callable[[Path], None],
) -> None:
    rigged = tmp_path / "rigged.db"
    shutil.copyfile(source.database_path, rigged)
    add_login(rigged, "another")
    if callable(statements):
        statements(rigged)
    else:
        execute(rigged, *statements)

    async with asyncio.timeout(20):
        await refused(home, zipped(backup_members(rigged, HEAD)), REFUSED)


def test_reading_a_database_ends(
    source: BootstrapSettings, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(database, "READING_SECONDS", 0.2)

    with (
        pytest.raises(BackupError, match="does not come to an end"),
        database._stranger(source.database_path) as connection,
    ):
        connection.execute(f"{ENDLESS} SELECT count(*) FROM n").fetchall()


def rewrite(path: Path, old: str, new: str) -> None:
    """Another statement in the schema than the one that ran, as the file's author can write it."""
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.execute("PRAGMA writable_schema = ON")
        changed = connection.execute(
            "UPDATE sqlite_master SET sql = replace(sql, ?, ?) WHERE instr(sql, ?)", (old, new, old)
        )
        assert changed.rowcount == 1


# One step of SQLite's, which no deadline interrupts, and the square of this long.
SLOW = "instr(zeroblob(20000000), zeroblob(10000000) || x'01') = 0"


def slow_index(path: Path) -> None:
    execute(path, "CREATE INDEX zz ON settings (key) WHERE key <> 'slow'")
    rewrite(path, "key <> 'slow'", SLOW)


def slow_constraint(path: Path) -> None:
    """Met by the row that is there, and evaluated once a start calls that download failed."""
    execute(path, "ALTER TABLE downloads ADD COLUMN slow INTEGER CHECK (slow <> 7)")
    execute(path, "ALTER TABLE downloads DROP COLUMN slow")
    rewrite(
        path,
        "status VARCHAR(16) NOT NULL",
        f"status VARCHAR(16) NOT NULL CHECK (status <> 'failed' OR {SLOW})",
    )


def nothing_goes_in(table: str) -> Callable[[Path], None]:
    def forbid(path: Path) -> None:
        execute(path, f'DELETE FROM "{table}"')
        statement = str(rows(path, f"SELECT sql FROM sqlite_master WHERE name = '{table}'")[0][0])
        rewrite(path, statement, f"{statement.rstrip().removesuffix(')')}, CHECK (0))")

    return forbid


def tables_of_a_later_wingman(path: Path) -> None:
    execute(path, "CREATE TABLE _alembic_tmp_songs (id)", "CREATE TABLE from_the_future (id)")


@pytest.mark.parametrize(
    "rig",
    [
        slow_index,
        slow_constraint,
        nothing_goes_in("settings"),
        nothing_goes_in("sessions"),
        tables_of_a_later_wingman,
    ],
)
async def test_nothing_of_an_uploaded_schema_is_kept_or_run(
    source: BootstrapSettings,
    home: BootstrapSettings,
    migrated_database: Path,
    rig: Callable[[Path], None],
) -> None:
    rig(source.database_path)

    async with asyncio.timeout(30):
        await service.stage_restore(home, zipped(backup_members(source.database_path, HEAD)))
        await restore.apply_staged(home)

    assert players(home) == ["anna"]
    # Without `tag_permissions`, whose constraints alembic writes in an order of its mood.
    schema = (
        "SELECT type, name, tbl_name, sql FROM sqlite_master"
        " WHERE name <> 'tag_permissions' ORDER BY name"
    )
    assert rows(home.database_path, schema) == rows(migrated_database, schema)
    add_login(home.database_path, "new")
    execute(home.database_path, "INSERT INTO settings VALUES ('new', '1')")


def globs(count: int) -> str:
    # Under the cap on a value, and the square of its length for each.
    return "stat AS (" + "+".join(["((tbl||tbl) GLOB idx)"] * count) + ")"


def doubling(columns: int) -> str:
    chain = ["c0 AS (tbl)", *(f"c{n} AS (c{n - 1}||c{n - 1})" for n in range(1, columns))]
    return ", ".join([*chain, f"stat AS (c{columns - 1})"])


@pytest.mark.parametrize(
    "computed",
    [
        globs(100),
        "stat AS (" + "+".join(["instr(tbl||tbl, idx)"] * 150) + ")",
        f"stat AS ({SLOW})",
        # Not a long value, a long pattern or a deep expression in it: SQLite writes every one of
        # them out twice as long as the one before, and this would be 2 to the power of 60.
        doubling(60),
    ],
    ids=["glob", "instr", "one step", "doubling"],
)
@pytest.mark.parametrize("name", ["sqlite_stat1", "sqlite_stat4", "SQLite_Stat1"])
async def test_computed_statistics_do_not_hold_up_the_upload(
    source: BootstrapSettings, home: BootstrapSettings, computed: str, name: str
) -> None:
    """SQLite reads this table by itself, before anything is asked of the file."""
    path = source.database_path
    execute(path, "ANALYZE")
    execute(path, "DELETE FROM sqlite_stat1")
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.execute(
            "INSERT INTO sqlite_stat1 VALUES (?, ?, '1')", ("a" * 1900, "*" + "a" * 1900 + "b")
        )
    rewrite(
        path,
        "CREATE TABLE sqlite_stat1(tbl,idx,stat)",
        f"CREATE TABLE {name}(tbl,idx,{computed})",
    )
    archive = zipped(backup_members(path, HEAD))

    began = time.monotonic()
    await refused(home, archive, "This backup is damaged")
    assert time.monotonic() - began < 5


NAMES_IN_TEXT = [
    "a comment on sqlite_stat1",
    "SQLITE_STAT4",
    "sqlite\x1fstat1",
    "\u017fqlite_stat",
    "sqlite_stat",
    "sqlite\x1fstat",
]


async def test_statistics_a_host_made_and_their_name_in_a_text_are_no_trouble(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    path = source.database_path
    with closing(sqlite3.connect(path)) as connection, connection:
        connection.executemany(
            "INSERT INTO settings VALUES (?, ?)",
            [
                *((text, text) for text in NAMES_IN_TEXT),
                # The name across two values that lie side by side.
                ("sqlite", "_stat1 rest"),
                ("rest sqlite_", "stat1"),
            ],
        )
    execute(path, "ANALYZE")
    before = rows(path, "SELECT * FROM settings NOT INDEXED")
    await move_over(source, home)
    await restore.apply_staged(home)

    assert rows(home.database_path, "SELECT * FROM settings NOT INDEXED") == before


@pytest.mark.parametrize("journal", ["DELETE", "WAL"])
@pytest.mark.parametrize("size", [512, 1024, 8192, 65536])
async def test_a_database_somebody_laid_out_anew_is_backed_up_and_restored(
    source: BootstrapSettings, home: BootstrapSettings, size: int, journal: str
) -> None:
    with closing(sqlite3.connect(source.database_path, isolation_level=None)) as connection:
        connection.execute(f"PRAGMA page_size = {size}")
        connection.execute("PRAGMA auto_vacuum = FULL")
        connection.execute("VACUUM")
        connection.execute(f"PRAGMA journal_mode = {journal}")
        assert connection.execute("PRAGMA page_size").fetchone() == (size,)
    await move_over(source, home)
    await restore.apply_staged(home)

    assert players(home) == ["anna"]


async def test_a_broken_name_in_the_schema_is_a_damaged_backup(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    """SQLite quotes it in what it says went wrong, which is then no text."""
    data = source.database_path.read_bytes()
    broken = data.replace(b"CREATE TABLE players", b"CREATE T\xffBLE players").replace(
        b"tableplayersplayers", b"tablepl\xffyerspl\xffyers"
    )
    assert broken.count(b"\xff") >= data.count(b"\xff") + 3
    source.database_path.write_bytes(broken)

    archive = zipped(backup_members(source.database_path, HEAD))
    await refused(home, archive, "its database cannot be read")


async def test_a_database_in_utf_16_is_not_backed_up(
    source: BootstrapSettings, tmp_path: Path
) -> None:
    converted = tmp_path / "converted.db"
    with closing(sqlite3.connect(source.database_path)) as connection:
        script = "\n".join(connection.iterdump())
    with closing(sqlite3.connect(converted)) as connection:
        connection.execute("PRAGMA encoding = 'UTF-16le'")
        connection.executescript(script)
    shutil.copyfile(converted, source.database_path)
    before = names(source)

    with pytest.raises(BackupError, match="copy its data folder by hand"):
        await service.make_backup(source)

    assert names(source) == before


@pytest.mark.parametrize(
    "statements",
    [
        ("DROP TABLE settings",),
        ("DROP TABLE settings", "CREATE TABLE settings (key TEXT)"),
        ("ALTER TABLE settings ADD COLUMN more TEXT",),
        # Reading a computed column runs what the schema says.
        (
            "DROP TABLE settings",
            "CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT AS (key))",
        ),
        ("ALTER TABLE settings ADD COLUMN more TEXT AS (key)",),
    ],
)
async def test_a_database_with_other_columns_is_refused(
    source: BootstrapSettings, home: BootstrapSettings, statements: tuple[str, ...]
) -> None:
    execute(source.database_path, *statements)

    archive = zipped(backup_members(source.database_path, HEAD))
    await refused(home, archive, "the table 'settings' in its database")


BARE_SETTINGS = ("DROP TABLE settings", "CREATE TABLE settings (key, value)")


@pytest.mark.parametrize(
    "statements",
    [
        ("UPDATE settings SET value = x'fffefd'",),
        ("UPDATE settings SET value = CAST(x'22ff22' AS TEXT)",),
        ("UPDATE settings SET value = CAST(zeroblob(5000000) AS TEXT)",),
        # What Wingman's own schema asks of its rows.
        (*BARE_SETTINGS, "INSERT INTO settings VALUES ('a', '1'), ('a', '2')"),
        (*BARE_SETTINGS, "INSERT INTO settings VALUES ('a', NULL)"),
        (*BARE_SETTINGS, "INSERT INTO settings VALUES ('a', 1)"),
        ("UPDATE players SET registered = 'yes'",),
        ("UPDATE players SET created_at = 'yesterday'",),
        ("UPDATE players SET created_at = '2026-12-24T20:00:00+01:00'",),
        ("UPDATE downloads SET progress = 'half'",),
        ("UPDATE achievements SET definition = '['",),
        ("UPDATE achievements SET definition = replace(hex(zeroblob(100000)), '0', '[')",),
        ("UPDATE achievements SET definition = '[\"\\ud800\"]'",),
    ],
)
async def test_a_value_wingman_never_wrote_is_refused(
    source: BootstrapSettings, home: BootstrapSettings, statements: tuple[str, ...]
) -> None:
    execute(source.database_path, *statements)

    await refused(
        home, zipped(backup_members(source.database_path, HEAD)), "This backup is damaged"
    )


def test_more_text_than_the_file_is_long_is_refused() -> None:
    """Rows that share their pages: a few megabytes would fill the drive."""
    reader = database._Reader("tags", ["VARCHAR(32)"], 1000)

    with pytest.raises(BackupError, match="not as large as what is in it"):
        list(reader.checked(("x" * 100,) for _ in range(11)))


# --- Real rows, of every Wingman there was ----------------------------------------------------


def contents(path: Path) -> dict[str, list[tuple[object, ...]]]:
    """Every row of every table but the logins, in the order they lie in."""
    names = rows(
        path,
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name <> 'sessions' ORDER BY name",
    )
    return {str(name): rows(path, f'SELECT * FROM "{name}" NOT INDEXED') for (name,) in names}


def fill(path: Path) -> None:
    """Two rows in every table that has none, with something in every column."""
    special: dict[tuple[str, str], object] = {
        ("wishes", "guest_id"): None,
        ("playlist_members", "access"): "read",
        ("players", "avatar_file"): None,
        ("achievements", "icon_file"): None,
    }
    values: dict[str, Callable[[str, int], object]] = {
        "TEXT": lambda name, number: f"{name} Ä🎤 {number}",
        "VARCHAR": lambda name, number: f"{name}-{number}",
        "INTEGER": lambda _, number: number,
        "BOOLEAN": lambda _, number: number % 2,
        "FLOAT": lambda _, number: number + 0.25,
        "DATETIME": lambda _, number: f"2026-12-0{number} 20:00:00.000000",
        "JSON": lambda _, number: "[]",
    }
    with closing(sqlite3.connect(path)) as connection, connection:
        for name, columns in database._tables(connection).items():
            if connection.execute(f'SELECT count(*) FROM "{name}"').fetchone()[0]:
                continue
            for number in (1, 2):
                row = [
                    special[name, column]
                    if (name, column) in special
                    else values[declared.partition("(")[0]](column, number)
                    for column, declared in columns.items()
                ]
                marks = ", ".join("?" * len(row))
                connection.execute(f'INSERT INTO "{name}" VALUES ({marks})', row)


@pytest.fixture(scope="module")
def every_version(tmp_path_factory: pytest.TempPathFactory) -> Path:
    """`<revision>.db` for each, with rows in every table: one file, updated step by step."""
    directory = tmp_path_factory.mktemp("versions")
    growing = directory / "growing.db"
    for revision in sorted(known_revisions()):
        try:
            upgrade(growing, revision)
            fill(growing)
        except Exception as error:
            error.add_note(f"while making the database of revision {revision}")
            raise
        shutil.copyfile(growing, directory / f"{revision}.db")
    return directory


@pytest.mark.parametrize("revision", sorted(known_revisions()))
def test_a_backup_of_every_version_there_was_is_taken_in(
    every_version: Path, tmp_path: Path, revision: str
) -> None:
    """Row for row what was in it, in the tables that version had. So it updates as the file
    itself would, which `test_an_older_backup_is_brought_up_to_date` does once."""
    made = every_version / f"{revision}.db"
    uploaded, taken = tmp_path / "uploaded.db", tmp_path / "taken.db"
    shutil.copyfile(made, uploaded)

    database.transplant(uploaded, taken, revision)

    assert contents(taken) == contents(made)

    for size in (1024, 4096, 8192, 65536):
        with closing(sqlite3.connect(uploaded, isolation_level=None)) as connection:
            connection.execute(f"PRAGMA page_size = {size}")
            connection.execute("PRAGMA auto_vacuum = FULL")
            connection.execute("VACUUM")
        schema_pages.check(uploaded)


async def test_a_restored_wingman_makes_the_same_backup_again(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    fill(source.database_path)
    assert all(contents(source.database_path).values())
    before = contents(source.database_path)
    await move_over(source, home)
    await restore.apply_staged(home)

    again = await service.make_backup(home)
    with zipfile.ZipFile(again) as archive:
        assert archive.read("avatars/anna.png") == PNG
        archive.extract("wingman.db", home.data_dir / "again")
    after = contents(home.data_dir / "again" / "wingman.db")

    # The only two things a restore changes: where the pictures are, and what was on its way.
    del before["downloads"], after["downloads"]
    old, new = str(source.data_dir), str(home.data_dir)
    assert after == {
        name: [
            tuple(value.replace(old, new) if isinstance(value, str) else value for value in row)
            for row in lines
        ]
        for name, lines in before.items()
    }


async def test_a_database_in_wal_mode_is_backed_up_and_restored(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    with closing(sqlite3.connect(source.database_path)) as running:
        assert running.execute("PRAGMA journal_mode = WAL").fetchone() == ("wal",)
        # Still in the log, and not in the file.
        with running:
            running.execute("DELETE FROM downloads")
        archive = await service.make_backup(source)
        with archive.open("rb") as file:
            await service.stage_restore(home, file)
    waiting = home.data_dir / folders.PENDING
    assert sorted(path.name for path in waiting.iterdir()) == [
        "achievement_icons",
        "avatars",
        "restore.json",
        "wingman.db",
    ]
    await restore.apply_staged(home)

    assert players(home) == ["anna"]
    assert rows(home.database_path, "SELECT * FROM downloads") == []


# --- A full drive, and somebody who gives up --------------------------------------------------


def raising(error: BaseException) -> Callable[..., None]:
    def fail(*_: object, **__: object) -> None:
        raise error

    return fail


async def test_a_drive_sqlite_finds_full_is_said(
    source: BootstrapSettings,
    home: BootstrapSettings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    with monkeypatch.context() as patched:
        patched.setattr(database, "snapshot", raising(full_drive_error()))
        with pytest.raises(NotEnoughSpaceError):
            await service.make_backup(source)
    with monkeypatch.context() as patched:
        patched.setattr(database, "transplant", raising(full_drive_error()))
        with pytest.raises(NotEnoughSpaceError):
            await move_over(source, home)

    before = snapshot_of(home)
    await move_over(source, home)
    wrapped = OperationalError("INSERT", None, full_drive_error())
    monkeypatch.setattr(restore, "upgrade_to_head", raising(wrapped))
    await assert_failed(home, before, "too full", caplog)


async def test_giving_up_on_a_backup_ends_it_before_the_next_begins(
    source: BootstrapSettings, monkeypatch: pytest.MonkeyPatch
) -> None:
    before = names(source)
    begun, go_on = threading.Event(), threading.Event()
    write_archive = service.write_archive

    def slowly(*args: object) -> None:
        begun.set()
        assert go_on.wait(10)
        write_archive(*args)  # type: ignore[arg-type]

    monkeypatch.setattr(service, "write_archive", slowly)
    making = asyncio.create_task(service.make_backup(source))
    assert await asyncio.to_thread(begun.wait, 10)

    # Twice: the second one arrives while the first is being waited out.
    for _ in range(2):
        making.cancel()
        await asyncio.sleep(0.05)
    assert not making.done()
    assert service._lock.locked()

    go_on.set()
    with pytest.raises(asyncio.CancelledError):
        await making
    assert not service._lock.locked()
    assert names(source) == before


# --- What cannot be moved or written at a start -----------------------------------------------


@pytest.fixture
def impatient(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(folders, "MOVE_PAUSE_SECONDS", 0)


@pytest.mark.usefixtures("impatient")
async def test_an_outcome_that_cannot_be_written_stops_no_restore(
    source: BootstrapSettings, home: BootstrapSettings, caplog: pytest.LogCaptureFixture
) -> None:
    (home.data_dir / folders.OUTCOME_FILE).mkdir()
    await move_over(source, home)
    await restore.apply_staged(home)

    assert players(home) == ["anna"]
    assert "Could not write" in caplog.text
    assert not (home.data_dir / f"{folders.OUTCOME_FILE}.tmp").exists()
    # The page of this Wingman still says how it went.
    status = await service.status(home)
    assert status.last_restore is not None
    assert status.last_restore.outcome == "applied"


@pytest.mark.usefixtures("impatient")
async def test_a_failure_that_cannot_be_written_down_stops_no_start(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    before = snapshot_of(home)
    (home.data_dir / folders.OUTCOME_FILE).mkdir()
    await move_over(source, home)
    (home.data_dir / folders.PENDING / "wingman.db").write_bytes(b"rubbish")
    await restore.apply_staged(home)

    assert snapshot_of(home) == before
    status = await service.status(home)
    assert status.last_restore is not None
    assert status.last_restore.outcome == "failed"


async def test_a_read_only_outcome_is_replaced(
    source: BootstrapSettings, home: BootstrapSettings
) -> None:
    outcome = home.data_dir / folders.OUTCOME_FILE
    outcome.write_text("{}")
    outcome.chmod(0o444)
    await move_over(source, home)
    await restore.apply_staged(home)

    assert '"applied"' in outcome.read_text()


async def test_a_file_that_is_looked_at_for_a_moment_is_replaced(
    source: BootstrapSettings, home: BootstrapSettings, monkeypatch: pytest.MonkeyPatch
) -> None:
    """`os.replace` meets a virus scanner as `os.rename` does."""
    calls = 0
    really = os.replace

    def busy_at_first(source: Path, target: Path) -> None:
        nonlocal calls
        calls += 1
        if calls % 3:
            raise PermissionError
        really(source, target)

    monkeypatch.setattr(os, "replace", busy_at_first)
    monkeypatch.setattr(folders, "MOVE_PAUSE_SECONDS", 0)
    await move_over(source, home)
    await restore.apply_staged(home)

    assert players(home) == ["anna"]
    # The database with the rows of the upload, what waits, the prepared one, and the outcome.
    assert calls == 12


async def test_a_failed_backup_that_cannot_be_moved_is_not_tried_again(
    source: BootstrapSettings, home: BootstrapSettings, monkeypatch: pytest.MonkeyPatch
) -> None:
    before = snapshot_of(home)
    await move_over(source, home)
    with monkeypatch.context() as patched:
        # A file in it is open, which keeps Windows from renaming the folder.
        patched.setattr(folders, "move", raising(PermissionError()))
        await restore.apply_staged(home)
        assert (await service.status(home)).staged is None
        await restore.apply_staged(home)
    assert snapshot_of(home) == before

    # Let go of. It would restore now, and the host was told that it did not.
    await restore.apply_staged(home)
    assert snapshot_of(home) == before
    assert (home.data_dir / folders.FAILED / "wingman.db").exists()
    status = await service.status(home)
    assert status.last_restore is not None
    assert status.last_restore.outcome == "failed"

    await move_over(source, home)
    await restore.apply_staged(home)
    assert players(home) == ["anna"]


# --- Cut off while the backup is being prepared -----------------------------------------------


@pytest.mark.parametrize("step", ["copy", "upgrade", "move_in", "settle", "replace", "after"])
async def test_a_cut_while_preparing_starts_over_from_the_upload(
    home: BootstrapSettings, tmp_path: Path, monkeypatch: pytest.MonkeyPatch, step: str
) -> None:
    old = tmp_path / "old.db"
    await asyncio.to_thread(upgrade, old, "0035")
    execute(
        old,
        "INSERT INTO players (id, name, registered, avatar_file, created_at)"
        rf" VALUES ('anna', 'Anna', 0, 'C:\old\avatars\anna.png', '{NOW}')",
    )
    archive = zipped(backup_members(old, "0035") | {"avatars/anna.png": PNG})
    await service.stage_restore(home, archive)
    before = snapshot_of(home)
    uploaded = home.data_dir / folders.PENDING / "wingman.db"
    staged = uploaded.read_bytes()

    def half_a_copy(_: Path, target: Path) -> None:
        target.write_bytes(old.read_bytes()[:5000])
        raise PowerCut

    def half_an_upgrade(url: str) -> None:
        path = next(home.data_dir.glob("backup-tmp-*")) / "wingman.db"
        assert url == sqlite_url(path)
        upgrade(path, "0038")
        # What a batch migration has on its way, which the next run of it trips over.
        execute(path, "CREATE TABLE _alembic_tmp_players (id)", "DROP TABLE scores")
        raise PowerCut

    with monkeypatch.context() as patched:
        # Nothing is cleared up by a process that is gone.
        patched.setattr(folders, "remove", lambda _: True)
        match step:
            case "copy":
                patched.setattr(database, "copy", half_a_copy)
            case "upgrade":
                patched.setattr(restore, "upgrade_to_head", half_an_upgrade)
            case "move_in":
                patched.setattr(database, "move_in", raising(PowerCut()))
            case "settle":
                patched.setattr(database, "copy", shutil.copyfile)
                patched.setattr(database, "settle", raising(PowerCut()))
            case "replace":
                patched.setattr(folders, "replace", raising(PowerCut()))
            case "after":
                patched.setattr(folders, "swap_in", raising(PowerCut()))
        with pytest.raises(PowerCut):
            await restore.apply_staged(home)
    if step != "after":
        assert uploaded.read_bytes() == staged
    assert snapshot_of(home) == before

    await restore.apply_staged(home)

    assert rows(home.database_path, "SELECT id, avatar_file FROM players") == [
        ("anna", str(home.avatars_dir / "anna.png"))
    ]
    assert rows(home.database_path, "SELECT version_num FROM alembic_version") == [(HEAD,)]
    assert list(home.data_dir.glob("backup-tmp-*")) == []


# --- Where the replaced data really is --------------------------------------------------------


async def test_the_replaced_data_is_named_where_it_is(
    source: BootstrapSettings,
    home: BootstrapSettings,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
) -> None:
    assert (await service.status(home)).previous_data is None
    await move_over(source, home)
    await restore.apply_staged(home)
    assert (await service.status(home)).previous_data == "before-restore"

    add_player(home.database_path, "bert")
    await move_over(source, home)
    first = home.data_dir / folders.KEPT
    kept = (first / "wingman.db").read_bytes()

    def held(source: Path, target: Path) -> None:
        if source == first:
            raise PermissionError
        os.rename(source, target)

    caplog.clear()
    with monkeypatch.context() as patched, caplog.at_level(logging.INFO):
        patched.setattr(folders, "move", held)
        await restore.apply_staged(home)

    # The older copy is whole, and the newer one is where the line and the page say.
    newer = home.data_dir / folders.KEEPING
    assert (first / "wingman.db").read_bytes() == kept
    assert rows(newer / "wingman.db", "SELECT id FROM players ORDER BY id") == [
        ("anna",),
        ("bert",),
    ]
    assert f"What was here before is in {newer}" in caplog.text
    assert (await service.status(home)).previous_data == "before-restore-new"

    await restore.apply_staged(home)
    assert not newer.exists()
    assert (await service.status(home)).previous_data == "before-restore"

    # Taken back by hand, as the documentation says: the folder is there and empty.
    for path in first.iterdir():
        path.rename(home.data_dir / f"taken-{path.name}")
    assert (await service.status(home)).previous_data is None
