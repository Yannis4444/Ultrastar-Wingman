import asyncio
import io
import json
import logging
import shutil
import sys
import zipfile
from collections.abc import AsyncIterator
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from ultrastar_wingman.downloads import home_paths, media
from ultrastar_wingman.settings import SettingsService
from ultrastar_wingman.sources import DownloadError

ASSET_URL = "https://example.invalid/download/yt-dlp"
NEW_BINARY = b"a newer yt-dlp"

FFMPEG_ASSET_URL = "https://example.invalid/download/ffmpeg.zip"
FFMPEG_BINARY = b"a real ffmpeg is a hundred megabytes bigger than this"
FFMPEG_MEMBER = "ffmpeg-master-latest-win64-gpl/bin/ffmpeg.exe"


def fake_executable(directory: Path, name: str, body: str) -> Path:
    """A runnable stand-in for an external tool. The logic is a python script, wrapped in
    whatever the platform can hand to `create_subprocess_exec` — a `.py` file is not it.

    Windows only: the wrapper is a batch file, and cmd re-parses the arguments it forwards,
    so an unquoted `<` or `>` in one of them becomes a redirection. Real tools are called
    without a shell and are unaffected; arguments containing those characters (yt-dlp's
    `height<=1080` format) are checked without a subprocess instead.
    """
    script = directory / f"{name}.py"
    script.write_text(body, encoding="utf-8")
    if sys.platform == "win32":
        wrapper = directory / f"{name}.cmd"
        wrapper.write_text(f'@"{sys.executable}" "{script}" %*\n', encoding="utf-8")
    else:
        wrapper = directory / name
        wrapper.write_text(
            f'#!/bin/sh\nexec "{sys.executable}" "{script}" "$@"\n', encoding="utf-8"
        )
        wrapper.chmod(0o755)
    return wrapper


def release_response(tag: str) -> httpx.Response:
    return httpx.Response(
        200,
        json={
            "tag_name": tag,
            "assets": [
                {"name": "not-for-us", "browser_download_url": "https://example.invalid/other"},
                {"name": media.ASSET_NAME, "browser_download_url": ASSET_URL},
            ],
        },
    )


def github(tag: str, requests: list[str]) -> httpx.AsyncClient:
    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(str(request.url))
        if str(request.url) == media.LATEST_RELEASE_URL:
            return release_response(tag)
        if str(request.url) == ASSET_URL:
            return httpx.Response(200, content=NEW_BINARY)
        raise AssertionError(f"unexpected request to {request.url}")

    return httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True)


def ffmpeg_zip(member: str = FFMPEG_MEMBER) -> bytes:
    """A BtbN-shaped archive: the binary somewhere under `<build>/bin`, plus the rest of the
    build we never unpack."""
    buffer = io.BytesIO()
    with zipfile.ZipFile(buffer, "w") as archive:
        archive.writestr("ffmpeg-master-latest-win64-gpl/README.txt", "not a binary")
        archive.writestr("ffmpeg-master-latest-win64-gpl/bin/ffplay.exe", b"not ours either")
        archive.writestr(member, FFMPEG_BINARY)
    return buffer.getvalue()


def ffmpeg_github(requests: list[str], asset: bytes | httpx.Response = b"") -> httpx.AsyncClient:
    def handler(request: httpx.Request) -> httpx.Response:
        requests.append(str(request.url))
        if str(request.url) == media.FFMPEG_RELEASE_URL:
            return httpx.Response(
                200,
                json={
                    "tag_name": "latest",
                    "assets": [
                        {
                            "name": "ffmpeg-master-latest-linux64-gpl.tar.xz",
                            "browser_download_url": "https://example.invalid/other",
                        },
                        {
                            "name": media.FFMPEG_ASSET_NAME,
                            "browser_download_url": FFMPEG_ASSET_URL,
                        },
                    ],
                },
            )
        if str(request.url) == FFMPEG_ASSET_URL:
            return (
                asset if isinstance(asset, httpx.Response) else httpx.Response(200, content=asset)
            )
        raise AssertionError(f"unexpected request to {request.url}")

    return httpx.AsyncClient(transport=httpx.MockTransport(handler), follow_redirects=True)


@pytest.fixture
def requests() -> list[str]:
    """Every URL the MockTransport saw, in order."""
    return []


@pytest.fixture
def windows_without_ffmpeg(monkeypatch: pytest.MonkeyPatch) -> None:
    """A Windows box with no ffmpeg anywhere on `PATH` — regardless of the host running the
    suite, so the managed download is exercised everywhere."""
    monkeypatch.setattr(sys, "platform", "win32")
    monkeypatch.setattr(shutil, "which", lambda name: None)


def write_state(binary: Path, age: timedelta) -> None:
    checked_at = datetime.now(UTC) - age
    binary.with_suffix(".json").write_text(
        json.dumps({"checked_at": checked_at.isoformat()}), encoding="utf-8"
    )


async def test_missing_binary_is_downloaded(tmp_path: Path, requests: list[str]) -> None:
    binary = media.managed_ytdlp_path(tmp_path)

    async with github("2030.01.01", requests) as client:
        await media.ensure_updated(binary, client)

    assert binary.read_bytes() == NEW_BINARY
    assert requests == [media.LATEST_RELEASE_URL, ASSET_URL]
    assert binary.with_suffix(".json").is_file()
    # No leftover partial file next to the binary.
    assert sorted(path.name for path in binary.parent.iterdir()) == [
        media.ASSET_NAME,
        "yt-dlp.json",
    ]


async def test_no_check_within_24h(tmp_path: Path, requests: list[str]) -> None:
    binary = tmp_path / media.ASSET_NAME
    binary.write_bytes(b"current")
    write_state(binary, timedelta(hours=3))

    async with github("2030.01.01", requests) as client:
        await media.ensure_updated(binary, client)

    assert requests == []
    assert binary.read_bytes() == b"current"


async def test_outdated_binary_is_replaced(tmp_path: Path, requests: list[str]) -> None:
    binary = fake_executable(tmp_path, "yt-dlp", "print('2020.01.01')")
    write_state(binary, timedelta(days=3))

    async with github("2030.01.01", requests) as client:
        await media.ensure_updated(binary, client)

    assert requests == [media.LATEST_RELEASE_URL, ASSET_URL]
    assert binary.read_bytes() == NEW_BINARY


async def test_current_binary_is_kept(tmp_path: Path, requests: list[str]) -> None:
    binary = fake_executable(tmp_path, "yt-dlp", "print('2030.01.01')")
    before = binary.read_bytes()
    write_state(binary, timedelta(days=3))

    async with github("2030.01.01", requests) as client:
        await media.ensure_updated(binary, client)

    assert requests == [media.LATEST_RELEASE_URL]
    assert binary.read_bytes() == before
    # The check happened, so the next call within 24h stays silent.
    assert not media._check_is_due(binary)


async def test_configured_ytdlp_path_wins(
    session: AsyncSession, tmp_path: Path, requests: list[str]
) -> None:
    await SettingsService(session).set("downloads.ytdlp_path", str(tmp_path / "mine.exe"))

    async with github("2030.01.01", requests) as client:
        resolved = await media.ensure_ytdlp(session, tmp_path, client)

    assert resolved == tmp_path / "mine.exe"
    assert requests == []


async def test_unmanaged_ytdlp_is_downloaded_into_the_data_dir(
    session: AsyncSession, tmp_path: Path, requests: list[str]
) -> None:
    async with github("2030.01.01", requests) as client:
        resolved = await media.ensure_ytdlp(session, tmp_path, client)

    assert resolved == tmp_path / "bin" / media.ASSET_NAME
    assert resolved.read_bytes() == NEW_BINARY


async def test_run_ytdlp_reports_progress(tmp_path: Path) -> None:
    # Mimics yt-dlp with --newline --progress-template: percentages on their own lines,
    # plus ordinary output that must not be mistaken for progress.
    ytdlp = fake_executable(
        tmp_path,
        "yt-dlp",
        "import sys\n"
        "print('[youtube] extracting the url')\n"
        "print('[wingman]   0.0%')\n"
        "print('[wingman]  50.5%')\n"
        "print('[wingman] 100.0%')\n"
        "open(sys.argv[-1], 'w').write(chr(10).join(sys.argv[1:-1]))\n",
    )
    reported: list[tuple[float | None, str]] = []

    async def report(percent: float | None, step: str) -> None:
        reported.append((percent, step))

    await media.run_ytdlp(ytdlp, [str(tmp_path / "argv.txt")], report)

    assert reported == [
        (0.0, "downloading video"),
        (50.5, "downloading video"),
        (100.0, "downloading video"),
    ]
    # The machine-readable progress output is not optional: without these flags nothing
    # above could have been parsed (`--progress` undoes a `--quiet` the host may have set).
    assert (tmp_path / "argv.txt").read_text(encoding="utf-8").splitlines() == [
        "--progress-template",
        media._PROGRESS_TEMPLATE,
        "--newline",
        "--progress",
    ]


async def test_the_hosts_arguments_come_before_wingmans_own(tmp_path: Path) -> None:
    """yt-dlp lets a later option win, so Wingman's progress, format and output options
    behind the host's are the ones that count. The progress template follows straight
    after: an option the host left without its value takes `--progress-template`, and the
    template itself becomes a URL yt-dlp refuses — loudly, not with a frozen bar."""
    ytdlp = fake_executable(
        tmp_path,
        "yt-dlp",
        "import sys\nopen(sys.argv[-1], 'w').write(chr(10).join(sys.argv[1:-1]))\n",
    )

    async def report(percent: float | None, step: str) -> None:
        return None

    await media.run_ytdlp(
        ytdlp,
        ["--format", "best", str(tmp_path / "argv.txt")],
        report,
        extra_args=["--cookies-from-browser", "firefox", "--format", "worst"],
    )

    assert (tmp_path / "argv.txt").read_text(encoding="utf-8").splitlines() == [
        "--cookies-from-browser",
        "firefox",
        "--format",
        "worst",
        "--progress-template",
        media._PROGRESS_TEMPLATE,
        "--newline",
        "--progress",
        "--format",
        "best",
    ]


@pytest.mark.parametrize(
    ("extra_args", "expected"),
    [
        pytest.param(
            ["--no-mtime"], ["--cookies-from-browser", "firefox", "--no-mtime"], id="in-front"
        ),
        pytest.param(["--cookies", "c.txt"], ["--cookies", "c.txt"], id="the-hosts-own-wins"),
    ],
)
async def test_the_browser_s_cookies_come_before_the_hosts_arguments(
    tmp_path: Path, extra_args: list[str], expected: list[str]
) -> None:
    ytdlp = fake_executable(
        tmp_path,
        "yt-dlp",
        "import sys\nopen(sys.argv[-1], 'w').write(chr(10).join(sys.argv[1:-1]))\n",
    )

    async def report(percent: float | None, step: str) -> None:
        return None

    await media.run_ytdlp(
        ytdlp, [str(tmp_path / "argv.txt")], report, extra_args=extra_args, browser="firefox"
    )

    arguments = (tmp_path / "argv.txt").read_text(encoding="utf-8").splitlines()
    assert arguments[: arguments.index("--progress-template")] == expected


@pytest.mark.parametrize(
    ("browser", "extra_args"),
    [
        pytest.param("firefox", [], id="wingmans-browser"),
        pytest.param("", ["--cookies-from-browser", "firefox"], id="the-hosts-own-browser"),
        # An output path, say: no option of anybody's has to do with it.
        pytest.param("", [], id="no-cookie-option"),
    ],
)
async def test_a_path_in_the_home_directory_does_not_name_the_hosts_account(
    tmp_path: Path,
    monkeypatch: pytest.MonkeyPatch,
    caplog: pytest.LogCaptureFixture,
    browser: str,
    extra_args: list[str],
) -> None:
    """yt-dlp quotes the paths it fails on, and the error is the download's message, which
    every guest phone receives."""
    monkeypatch.setattr(home_paths, "home_directories", lambda: (r"C:\Users\somebody",))
    ytdlp = fake_executable(
        tmp_path,
        "yt-dlp",
        "import sys\n"
        "place = 'C:' + chr(92) + 'Users' + chr(92) + 'somebody' + chr(92) + 'AppData'\n"
        "print('Reading ' + place)\n"
        "print('ERROR: could not open ' + repr(place),"
        " file=sys.stderr)\n"
        "sys.exit(1)\n",
    )

    async def report(percent: float | None, step: str) -> None:
        return None

    with (
        caplog.at_level(logging.DEBUG, logger=media.__name__),
        pytest.raises(DownloadError) as raised,
    ):
        await media.run_ytdlp(ytdlp, [], report, extra_args=extra_args, browser=browser)

    assert r"could not open '***\\AppData'" in str(raised.value)
    assert r"Reading ***\AppData" in caplog.text
    # The browser's name is no secret, and only the host's own arguments are to be checked.
    assert ("'--cookies-from-browser', 'firefox'" in caplog.text) is bool(browser)
    assert ("settings" in str(raised.value)) is bool(extra_args)
    assert "somebody" not in caplog.text + str(raised.value)


async def test_the_version_probe_gets_neither_the_browser_nor_the_hosts_arguments(
    session: AsyncSession, tmp_path: Path, requests: list[str]
) -> None:
    """A probe that fails is taken for a broken binary, and yt-dlp downloaded again."""
    service = SettingsService(session)
    await service.set(media.COOKIES_SETTING, "firefox")
    await service.set(media.YTDLP_ARGS_SETTING, "--no-mtime")
    probed: list[tuple[str, ...]] = []
    real = asyncio.create_subprocess_exec

    async def spy(*command: str, **options: Any) -> asyncio.subprocess.Process:
        probed.append(command[1:])
        return await real(sys.executable, "-c", "print('2030.01.01')", **options)

    binary = media.managed_ytdlp_path(tmp_path)
    binary.parent.mkdir(parents=True)
    binary.write_bytes(b"current")
    write_state(binary, timedelta(days=3))
    with pytest.MonkeyPatch.context() as patched:
        patched.setattr(asyncio, "create_subprocess_exec", spy)
        async with github("2030.01.01", requests) as client:
            await media.ensure_ytdlp(session, tmp_path, client)

    assert probed == [("--version",)]
    assert binary.read_bytes() == b"current"


async def test_the_hosts_arguments_never_reach_the_log_or_the_error(
    tmp_path: Path, caplog: pytest.LogCaptureFixture
) -> None:
    """`--password my secret` without quotes leaves `secret` for yt-dlp to read as a URL,
    and it says so — in the error that becomes the download's message, which the console
    prints and every guest phone receives."""
    ytdlp = fake_executable(
        tmp_path,
        "yt-dlp",
        "import sys\n"
        "print('[generic] Extracting URL: secret')\n"
        "print(\"ERROR: [generic] 'secret' is not a valid URL\", file=sys.stderr)\n"
        "sys.exit(1)\n",
    )

    async def report(percent: float | None, step: str) -> None:
        return None

    with (
        caplog.at_level(logging.DEBUG, logger=media.__name__),
        pytest.raises(DownloadError) as raised,
    ):
        await media.run_ytdlp(
            ytdlp, ["--", "https://youtu.be/abc"], report, extra_args=["--password", "my", "secret"]
        )

    assert "is not a valid URL" in str(raised.value)
    assert "secret" not in str(raised.value)
    # The command line was logged, with a placeholder for the host's arguments, and so
    # was yt-dlp's own output — neither with a value in it.
    assert media._HIDDEN_ARGUMENTS in caplog.text
    assert "Extracting URL: ***" in caplog.text
    assert "secret" not in caplog.text
    assert "'my'" not in caplog.text


async def test_download_video_builds_the_standard_arguments(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    recorded: list[str] = []
    extras: list[str] = []

    async def fake_run(
        executable: Path,
        args: list[str],
        report: media.ProgressReport,
        *,
        extra_args: list[str],
        browser: str,
    ) -> None:
        recorded.extend(args)
        extras.extend([*extra_args, browser])
        (tmp_path / "video.mp4").write_bytes(b"video")

    monkeypatch.setattr(media, "run_ytdlp", fake_run)

    async def report(percent: float | None, step: str) -> None:
        return None

    destination = await media.download_video(
        tmp_path / "yt-dlp",
        "https://youtu.be/abc",
        tmp_path / "video.mp4",
        report,
        "ffmpeg",
        format_string="best[height<=720]",
        extra_args=["--proxy", "socks5://127.0.0.1:1080"],
        browser="firefox",
    )

    assert destination == tmp_path / "video.mp4"
    # Handed on as they are: where they go in the command is `run_ytdlp`'s business.
    assert extras == ["--proxy", "socks5://127.0.0.1:1080", "firefox"]
    assert recorded == [
        "--format",
        "best[height<=720]",
        "--output",
        str(tmp_path / "video.mp4"),
        "--ffmpeg-location",
        "ffmpeg",
        # Everything after it is a URL, so a title starting with a dash cannot become a flag.
        "--",
        "https://youtu.be/abc",
    ]


async def test_run_ytdlp_raises_with_the_stderr_tail(tmp_path: Path) -> None:
    ytdlp = fake_executable(
        tmp_path,
        "yt-dlp",
        "import sys\nprint('ERROR: video unavailable', file=sys.stderr)\nsys.exit(1)\n",
    )

    async def report(percent: float | None, step: str) -> None:
        raise AssertionError("no progress expected")

    with pytest.raises(DownloadError, match="video unavailable") as raised:
        await media.run_ytdlp(ytdlp, [], report)
    # Without the host's own arguments there is nothing to point at.
    assert "settings" not in str(raised.value)


async def test_a_failure_with_the_hosts_arguments_says_they_were_used(tmp_path: Path) -> None:
    """A `--cookies` left without its file takes `--progress-template` for one, the template
    becomes a second URL, and yt-dlp's answer names nothing the host typed."""
    ytdlp = fake_executable(
        tmp_path,
        "yt-dlp",
        "import sys\n"
        "print('ERROR: Fixed output name but more than one file to download', file=sys.stderr)\n"
        "sys.exit(1)\n",
    )

    async def report(percent: float | None, step: str) -> None:
        return None

    with pytest.raises(DownloadError) as raised:
        await media.run_ytdlp(ytdlp, [], report, extra_args=["--cookies"])

    assert "more than one file" in str(raised.value)
    assert "Extra yt-dlp options from the settings" in str(raised.value)


async def test_yt_dlp_gets_no_console_input(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    """Nothing a tool reads from its input may wait on the console window. (Under pytest
    the inherited stdin is empty anyway, so what the process is started with is what is
    checked. yt-dlp's password question bypasses stdin altogether, which is why the
    setting refuses a username without its password.)"""
    ytdlp = fake_executable(tmp_path, "yt-dlp", "import sys\nsys.exit(0)\n")
    started: list[object] = []
    real = asyncio.create_subprocess_exec

    async def spy(*command: str, **options: Any) -> asyncio.subprocess.Process:
        started.append(options.get("stdin"))
        return await real(*command, **options)

    monkeypatch.setattr(asyncio, "create_subprocess_exec", spy)

    async def report(percent: float | None, step: str) -> None:
        return None

    await media.run_ytdlp(ytdlp, [], report, extra_args=["--username", "bob"])

    assert started == [asyncio.subprocess.DEVNULL]


@pytest.mark.parametrize(
    ("extra_args", "hint"),
    [pytest.param([], False, id="own-arguments"), pytest.param(["-x"], True, id="hosts-arguments")],
)
async def test_a_run_that_writes_no_video_is_a_failure(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, extra_args: list[str], hint: bool
) -> None:
    """`--extract-audio`, `--simulate` or `--recode-video` end without an error and without
    the file — which the next step would report as ffmpeg not finding its input."""

    async def fake_run(
        executable: Path,
        args: list[str],
        report: media.ProgressReport,
        *,
        extra_args: list[str],
        browser: str,
    ) -> None:
        return None

    monkeypatch.setattr(media, "run_ytdlp", fake_run)

    async def report(percent: float | None, step: str) -> None:
        return None

    with pytest.raises(DownloadError, match="wrote no video.mp4") as raised:
        await media.download_video(
            tmp_path / "yt-dlp",
            "https://youtu.be/abc",
            tmp_path / "video.mp4",
            report,
            extra_args=extra_args,
        )
    assert ("Extra yt-dlp options from the settings" in str(raised.value)) is hint


async def test_run_ytdlp_reports_a_missing_executable(tmp_path: Path) -> None:
    async def report(percent: float | None, step: str) -> None:
        return None

    with pytest.raises(DownloadError, match="cannot run yt-dlp") as raised:
        await media.run_ytdlp(tmp_path / "not-there", [], report)
    assert "not-there" in str(raised.value)


async def test_a_yt_dlp_failure_names_yt_dlp_whatever_the_file_is_called(
    tmp_path: Path,
) -> None:
    """The frontend offers the download help on a reason that says yt-dlp
    (`downloads.ts`), and `downloads.ytdlp_path` may name a file anything."""
    ytdlp = fake_executable(
        tmp_path,
        "my-downloader",
        "import sys\nprint('ERROR: video unavailable', file=sys.stderr)\nsys.exit(1)\n",
    )

    async def report(percent: float | None, step: str) -> None:
        return None

    with pytest.raises(DownloadError) as raised:
        await media.run_ytdlp(ytdlp, [], report)
    assert str(raised.value).startswith("yt-dlp failed with exit code 1: ")
    assert "my-downloader" not in str(raised.value)


async def test_an_unusable_arguments_setting_names_yt_dlp(
    session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    def refuse(value: str) -> list[str]:
        raise ValueError("a quote is never closed")

    monkeypatch.setattr(media, "split_ytdlp_args", refuse)

    with pytest.raises(DownloadError, match="Extra yt-dlp options setting"):
        await media.ytdlp_args(session)


async def test_extract_audio_calls_ffmpeg(tmp_path: Path) -> None:
    ffmpeg = fake_executable(
        tmp_path,
        "ffmpeg",
        # One argument per line: a path with a space must not split into two.
        "import sys\nopen(sys.argv[-1], 'w').write(chr(10).join(sys.argv[1:-1]))\n",
    )
    video = tmp_path / "video.mp4"
    video.write_bytes(b"video")

    mp3 = await media.extract_audio(str(ffmpeg), video, tmp_path / "song.mp3")

    arguments = mp3.read_text(encoding="utf-8").splitlines()
    assert arguments[:2] == ["-y", "-i"]
    assert arguments[3:] == [
        "-vn",
        "-acodec",
        "libmp3lame",
        "-ac",
        "2",
        "-ab",
        "160k",
        "-ar",
        "48000",
    ]


async def test_extract_audio_raises_on_failure(tmp_path: Path) -> None:
    ffmpeg = fake_executable(
        tmp_path,
        "ffmpeg",
        "import sys\nprint('Invalid data found', file=sys.stderr)\nsys.exit(1)\n",
    )

    with pytest.raises(DownloadError, match="Invalid data found"):
        await media.extract_audio(str(ffmpeg), tmp_path / "video.mp4", tmp_path / "song.mp3")


async def test_configured_ffmpeg_is_used_as_it_is(
    session: AsyncSession, tmp_path: Path, requests: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    # An explicit override never falls back, so nothing may even look at PATH.
    monkeypatch.setattr(shutil, "which", lambda name: pytest.fail("PATH was searched"))
    await SettingsService(session).set(media.FFMPEG_SETTING, "C:/tools/ffmpeg.exe")

    async with ffmpeg_github(requests) as client:
        resolved = await media.ensure_ffmpeg(session, tmp_path, client)

    assert resolved == "C:/tools/ffmpeg.exe"
    assert requests == []


async def test_ffmpeg_on_the_path_is_used(
    session: AsyncSession, tmp_path: Path, requests: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(shutil, "which", lambda name: f"/usr/bin/{name}")

    async with ffmpeg_github(requests) as client:
        resolved = await media.ensure_ffmpeg(session, tmp_path, client)

    assert resolved == "/usr/bin/ffmpeg"
    assert requests == []
    assert not media.managed_ffmpeg_path(tmp_path).exists()


async def test_the_managed_ffmpeg_is_never_re_checked(
    session: AsyncSession,
    tmp_path: Path,
    requests: list[str],
    windows_without_ffmpeg: None,
) -> None:
    binary = media.managed_ffmpeg_path(tmp_path)
    binary.parent.mkdir(parents=True)
    binary.write_bytes(b"an ffmpeg from a year ago")

    async with ffmpeg_github(requests) as client:
        resolved = await media.ensure_ffmpeg(session, tmp_path, client)

    assert resolved == str(binary)
    assert requests == []
    assert binary.read_bytes() == b"an ffmpeg from a year ago"


async def test_missing_ffmpeg_is_downloaded_and_unpacked(
    session: AsyncSession,
    tmp_path: Path,
    requests: list[str],
    windows_without_ffmpeg: None,
) -> None:
    reported: list[tuple[float | None, str]] = []

    async def report(percent: float | None, step: str) -> None:
        reported.append((percent, step))

    async with ffmpeg_github(requests, ffmpeg_zip()) as client:
        resolved = await media.ensure_ffmpeg(session, tmp_path, client, report)

    binary = media.managed_ffmpeg_path(tmp_path)
    assert resolved == str(binary)
    assert binary.read_bytes() == FFMPEG_BINARY
    assert requests == [media.FFMPEG_RELEASE_URL, FFMPEG_ASSET_URL]
    # Only the binary is unpacked, and neither the archive nor a partial file is left behind.
    assert [path.name for path in binary.parent.iterdir()] == ["ffmpeg.exe"]
    assert [step for _, step in reported] == [media.FFMPEG_STEP] * len(reported)
    percents = [percent for percent, _ in reported if percent is not None]
    assert len(percents) == len(reported)
    assert percents == sorted(percents)
    assert percents[0] == 0.0
    assert percents[-1] == 100.0


async def test_a_build_without_ffmpeg_fails_without_leaving_anything(
    session: AsyncSession,
    tmp_path: Path,
    requests: list[str],
    windows_without_ffmpeg: None,
) -> None:
    archive = ffmpeg_zip("ffmpeg-master-latest-win64-gpl/bin/ffprobe.exe")

    async with ffmpeg_github(requests, archive) as client:
        with pytest.raises(DownloadError, match="contains no"):
            await media.ensure_ffmpeg(session, tmp_path, client)

    assert list(media.managed_ffmpeg_path(tmp_path).parent.iterdir()) == []


async def test_ffmpeg_is_not_downloaded_off_windows(
    session: AsyncSession, tmp_path: Path, requests: list[str], monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(sys, "platform", "linux")
    monkeypatch.setattr(shutil, "which", lambda name: None)

    async with ffmpeg_github(requests) as client:
        with pytest.raises(DownloadError, match="Install it"):
            await media.ensure_ffmpeg(session, tmp_path, client)

    assert requests == []


async def test_a_download_without_a_length_still_arrives_whole(
    session: AsyncSession,
    tmp_path: Path,
    requests: list[str],
    windows_without_ffmpeg: None,
) -> None:
    archive = ffmpeg_zip()

    async def body() -> AsyncIterator[bytes]:
        yield archive[:64]
        yield archive[64:]

    reported: list[tuple[float | None, str]] = []

    async def report(percent: float | None, step: str) -> None:
        reported.append((percent, step))

    # No content-length: httpx sends the body chunked, and there is no percentage to compute.
    async with ffmpeg_github(requests, httpx.Response(200, content=body())) as client:
        resolved = await media.ensure_ffmpeg(session, tmp_path, client, report)

    binary = media.managed_ffmpeg_path(tmp_path)
    assert resolved == str(binary)
    assert binary.read_bytes() == FFMPEG_BINARY
    assert reported == [(None, media.FFMPEG_STEP)]


async def test_a_mangled_content_length_only_costs_the_progress(
    session: AsyncSession,
    tmp_path: Path,
    requests: list[str],
    windows_without_ffmpeg: None,
) -> None:
    asset = httpx.Response(200, content=ffmpeg_zip(), headers={"content-length": "unknown"})
    reported: list[tuple[float | None, str]] = []

    async def report(percent: float | None, step: str) -> None:
        reported.append((percent, step))

    async with ffmpeg_github(requests, asset) as client:
        resolved = await media.ensure_ffmpeg(session, tmp_path, client, report)

    binary = media.managed_ffmpeg_path(tmp_path)
    assert resolved == str(binary)
    assert binary.read_bytes() == FFMPEG_BINARY
    assert reported == [(None, media.FFMPEG_STEP)]


async def test_the_member_name_cannot_choose_where_ffmpeg_lands(
    session: AsyncSession,
    tmp_path: Path,
    requests: list[str],
    windows_without_ffmpeg: None,
) -> None:
    # Member names come out of a GitHub release, so one is never used as an output path.
    root = tmp_path / "root"
    archive = ffmpeg_zip("../../../../escaped/bin/ffmpeg.exe")

    async with ffmpeg_github(requests, archive) as client:
        resolved = await media.ensure_ffmpeg(session, root / "data", client)

    binary = media.managed_ffmpeg_path(root / "data")
    assert resolved == str(binary)
    assert binary.read_bytes() == FFMPEG_BINARY
    # Nothing escaped the data dir.
    assert [path.name for path in root.iterdir()] == ["data"]


async def test_an_interrupted_download_leaves_nothing_to_trust(
    session: AsyncSession,
    tmp_path: Path,
    requests: list[str],
    windows_without_ffmpeg: None,
) -> None:
    archive = ffmpeg_zip()

    async def body() -> AsyncIterator[bytes]:
        yield archive[:64]
        raise httpx.ReadError("the connection died halfway")

    async with ffmpeg_github(requests, httpx.Response(200, content=body())) as client:
        with pytest.raises(DownloadError, match="could not download ffmpeg"):
            await media.ensure_ffmpeg(session, tmp_path, client)

    # Not even the half-written archive: the next attempt must not resume from a stale one.
    assert list(media.managed_ffmpeg_path(tmp_path).parent.iterdir()) == []
