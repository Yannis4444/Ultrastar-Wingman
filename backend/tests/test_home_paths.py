"""What a client is told never names the host's account by the home directory."""

import tempfile
from datetime import UTC, datetime
from pathlib import Path

import pytest

from conftest import make_link
from ultrastar_wingman.downloads import home_paths, loudness_pass
from ultrastar_wingman.downloads.model import Download
from ultrastar_wingman.downloads.schema import read_download


def no_home() -> Path:
    raise RuntimeError("no home directory")


def test_a_second_spelling_of_the_home_directory_is_found_through_the_temporary_folder(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """A link stands in for Windows' short name, which not every drive has."""
    home = tmp_path / "somebody"
    (home / "Temp").mkdir(parents=True)
    make_link(tmp_path / "SOMEBO~1", home)
    monkeypatch.setattr(Path, "home", lambda: home)
    monkeypatch.setattr(tempfile, "tempdir", str(tmp_path / "SOMEBO~1" / "Temp"))

    found = home_paths.home_directories.__wrapped__()

    assert found == (str(home), str(tmp_path / "SOMEBO~1"))


def test_an_account_without_a_home_directory_has_nothing_to_hide(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(Path, "home", no_home)
    assert home_paths.home_directories.__wrapped__() == ()


def test_a_reason_an_older_wingman_stored_is_served_without_it(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setattr(home_paths, "home_directories", lambda: ("/home/somebody",))
    row = Download(id=1, source="usdb", source_song_id="1", status="failed")
    row.error = "directory_exists — /home/somebody/songs/ABBA"
    assert _error_of(row) == "directory_exists — ***/songs/ABBA"


def test_a_failed_loudness_pass_does_not_name_it_either(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(home_paths, "home_directories", lambda: ("/home/somebody",))
    monkeypatch.setattr(
        loudness_pass._progress, "error", "could not download ffmpeg: '/home/somebody/bin'"
    )
    assert loudness_pass.read().error == "could not download ffmpeg: '***/bin'"


def _error_of(row: Download) -> str | None:
    row.progress = row.step = row.title = row.artist = row.song_id = row.dismissed_at = None
    row.created_at = row.updated_at = datetime.now(UTC)
    return read_download(row).error
