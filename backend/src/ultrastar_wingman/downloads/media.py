"""The media tools: a self-updating yt-dlp binary and ffmpeg.

yt-dlp is a standalone binary Wingman manages itself, not a pinned pip dependency:
YouTube breaks yt-dlp every few weeks, and a Wingman release per breakage is not a
plan. Both tools are driven as subprocesses — that is also what makes real download
progress observable (the python API hides it behind a hook).

ffmpeg is managed too, but differently: it is only fetched when the system has none,
and never updated afterwards — an ffmpeg that muxes mp4 and encodes mp3 today does
that forever, so there is nothing an update could fix.
"""

import asyncio
import json
import logging
import re
import shutil
import sys
import zipfile
from collections.abc import AsyncIterator, Awaitable, Callable, Sequence
from datetime import UTC, datetime, timedelta
from pathlib import Path

import httpx
from pydantic import BaseModel, ConfigDict, ValidationError
from sqlalchemy.ext.asyncio import AsyncSession

from ..settings import SettingsService
from ..sources.base import DownloadError, ProgressReport
from .video_quality import DEFAULT_VIDEO_FORMAT
from .ytdlp_arguments import browser_cookie_args, redactor, split_ytdlp_args

logger = logging.getLogger(__name__)

YTDLP_PATH_SETTING = "downloads.ytdlp_path"
YTDLP_ARGS_SETTING = "downloads.ytdlp_arguments"
COOKIES_SETTING = "downloads.cookies_from_browser"
FFMPEG_SETTING = "downloads.ffmpeg"
VIDEO_FORMAT_SETTING = "downloads.video_format"

# What the debug log shows in place of the host's own yt-dlp arguments: they may carry a
# password, and the console is not where one should ever appear.
_HIDDEN_ARGUMENTS = "<downloads.ytdlp_arguments>"
# Said with every failure of a run the host's arguments were part of: yt-dlp's own message
# never names them, and a dangling option or a stray word reads as the video's fault.
_ARGUMENTS_HINT = "yt-dlp ran with the yt-dlp arguments from the settings: check them too"

# What every failure of a yt-dlp run calls the program, whatever `downloads.ytdlp_path` names
# the file: the frontend offers the download help on a reason that says "yt-dlp"
# (`frontend/src/downloads.ts`), and a configured `ytdl.exe` must not cost a host that link.
YTDLP_NAME = "yt-dlp"

LATEST_RELEASE_URL = "https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest"
ASSET_NAME = "yt-dlp.exe" if sys.platform == "win32" else "yt-dlp"

# BtbN's builds are the ones the ffmpeg site itself points Windows users at.
FFMPEG_RELEASE_URL = "https://api.github.com/repos/BtbN/FFmpeg-Builds/releases/latest"
FFMPEG_ASSET_NAME = "ffmpeg-master-latest-win64-gpl.zip"
# The archive holds a whole build (ffplay, ffprobe, docs); only this member is unpacked.
FFMPEG_MEMBER = "/bin/ffmpeg.exe"
FFMPEG_STEP = "downloading ffmpeg"
VIDEO_STEP = "downloading video"

# yt-dlp releases daily-ish; checking more often than this only burns GitHub's rate limit.
CHECK_INTERVAL = timedelta(hours=24)

# Marks our own progress lines so they cannot be confused with yt-dlp's normal output.
_PROGRESS_PREFIX = "[wingman]"
_PROGRESS_TEMPLATE = f"download:{_PROGRESS_PREFIX} %(progress._percent_str)s"
_PROGRESS_LINE = re.compile(rf"{re.escape(_PROGRESS_PREFIX)}\s*([\d.]+)\s*%")

_STDERR_TAIL_LINES = 10

# One install at a time: with `downloads.parallel` above 1, two songs starting together on a
# fresh machine would otherwise both fetch the same 100 MB and race on putting it in place.
_ffmpeg_lock = asyncio.Lock()


class _ReleaseAsset(BaseModel):
    model_config = ConfigDict(extra="ignore")

    name: str
    browser_download_url: str


class _Release(BaseModel):
    model_config = ConfigDict(extra="ignore")

    tag_name: str
    assets: list[_ReleaseAsset]


class _CheckState(BaseModel):
    model_config = ConfigDict(extra="ignore")

    checked_at: datetime


def managed_ytdlp_path(data_dir: Path) -> Path:
    return data_dir / "bin" / ASSET_NAME


async def ensure_ytdlp(
    session: AsyncSession, data_dir: Path, client: httpx.AsyncClient | None = None
) -> Path:
    """The yt-dlp to run. A configured path is used as it is (the user manages it);
    otherwise Wingman's own copy is downloaded or updated as needed."""
    configured = str(await SettingsService(session).get(YTDLP_PATH_SETTING)).strip()
    if configured:
        return Path(configured)
    binary = managed_ytdlp_path(data_dir)
    await ensure_updated(binary, client)
    return binary


async def ensure_updated(binary: Path, client: httpx.AsyncClient | None = None) -> None:
    """Install `binary` if it is missing, else update it when a newer release exists —
    at most one GitHub check per `CHECK_INTERVAL`. Raises `DownloadError` if a missing
    binary cannot be installed; a failed *update* only logs, the old binary still runs."""
    if client is not None:
        await _ensure_updated(binary, client)
        return
    async with httpx.AsyncClient(follow_redirects=True, timeout=60.0) as owned:
        await _ensure_updated(binary, owned)


async def _ensure_updated(binary: Path, client: httpx.AsyncClient) -> None:
    if not await asyncio.to_thread(binary.is_file):
        logger.info("yt-dlp is missing, downloading it to %s", binary)
        await _install(binary, client)
        return
    if not await asyncio.to_thread(_check_is_due, binary):
        return
    try:
        release = await _latest_release(client)
    except (httpx.HTTPError, ValidationError) as error:
        logger.warning("could not check for a yt-dlp update: %s", error)
        return
    # Recorded even when the update itself fails: a broken GitHub must not mean a
    # request per download.
    await asyncio.to_thread(_write_check_state, binary)
    current = await _installed_version(binary)
    if current == release.tag_name:
        logger.debug("yt-dlp %s is up to date", current)
        return
    logger.info("Updating yt-dlp from %s to %s", current, release.tag_name)
    try:
        await _install(binary, client, release)
    except DownloadError as error:
        # The installed binary still works; only the update failed.
        logger.warning("yt-dlp update failed, keeping %s: %s", current, error)


async def _install(
    binary: Path, client: httpx.AsyncClient, release: _Release | None = None
) -> None:
    try:
        if release is None:
            release = await _latest_release(client)
        asset = next((one for one in release.assets if one.name == ASSET_NAME), None)
        if asset is None:
            raise DownloadError(f"the yt-dlp release {release.tag_name} has no {ASSET_NAME}")
        response = await client.get(asset.browser_download_url)
        response.raise_for_status()
        await asyncio.to_thread(_write_binary, binary, response.content)
    except (httpx.HTTPError, ValidationError, OSError) as error:
        raise DownloadError(f"could not download yt-dlp: {error}") from error
    await asyncio.to_thread(_write_check_state, binary)
    logger.info("Installed yt-dlp %s as %s", release.tag_name, binary)


async def _latest_release(client: httpx.AsyncClient, url: str = LATEST_RELEASE_URL) -> _Release:
    response = await client.get(url)
    response.raise_for_status()
    return _Release.model_validate_json(response.content)


async def _installed_version(binary: Path) -> str | None:
    """`None` when the binary cannot be asked — it is then replaced rather than trusted."""
    try:
        process = await asyncio.create_subprocess_exec(
            str(binary),
            "--version",
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.DEVNULL,
        )
    except OSError as error:
        logger.warning("cannot run %s: %s", binary, error)
        return None
    stdout, _ = await process.communicate()
    if process.returncode != 0:
        return None
    return stdout.decode(errors="replace").strip() or None


def _state_file(binary: Path) -> Path:
    # yt-dlp.exe and yt-dlp both give yt-dlp.json.
    return binary.with_suffix(".json")


def _check_is_due(binary: Path) -> bool:
    """Blocking."""
    path = _state_file(binary)
    if not path.is_file():
        return True
    try:
        state = _CheckState.model_validate_json(path.read_bytes())
    except (ValidationError, OSError) as error:
        logger.debug("ignoring %s: %s", path, error)
        return True
    return datetime.now(UTC) - state.checked_at >= CHECK_INTERVAL


def _write_check_state(binary: Path) -> None:
    """Blocking."""
    path = _state_file(binary)
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps({"checked_at": datetime.now(UTC).isoformat()}), encoding="utf-8")


def _write_binary(binary: Path, content: bytes) -> None:
    """Blocking. Written next to the target first: a half-downloaded yt-dlp that is
    already in place would fail every download until the next update check."""
    binary.parent.mkdir(parents=True, exist_ok=True)
    partial = binary.with_suffix(".part")
    partial.write_bytes(content)
    if sys.platform != "win32":
        partial.chmod(0o755)
    partial.replace(binary)


def managed_ffmpeg_path(data_dir: Path) -> Path:
    return data_dir / "bin" / "ffmpeg.exe"


async def ensure_ffmpeg(
    session: AsyncSession,
    data_dir: Path,
    client: httpx.AsyncClient | None = None,
    report: ProgressReport | None = None,
) -> str:
    """The ffmpeg command to run: a configured one, else one on `PATH`, else Wingman's own
    copy — downloaded on first use. Raises `DownloadError` when there is none and none can
    be fetched."""
    settings = SettingsService(session)
    configured = str(await settings.get(FFMPEG_SETTING)).strip()
    if configured and configured != settings.definition(FFMPEG_SETTING).default:
        # Used verbatim, with no fallback: silently running a different ffmpeg than the one
        # the user pointed at would hide a typo forever.
        return configured
    found = await asyncio.to_thread(shutil.which, "ffmpeg")
    if found:
        return found
    if sys.platform != "win32":
        # No managed download elsewhere: the packaged app targets Windows, and every other
        # platform installs ffmpeg with one package-manager line.
        raise DownloadError(
            "ffmpeg not found. Install it (e.g. apt/brew) or set the downloads.ffmpeg setting"
        )
    binary = managed_ffmpeg_path(data_dir)
    async with _ffmpeg_lock:
        # Never an update check: a working ffmpeg does not go stale the way yt-dlp does.
        if not await asyncio.to_thread(binary.is_file):
            logger.info("ffmpeg is missing, downloading it to %s", binary)
            await _install_ffmpeg(binary, client, report)
    return str(binary)


async def _install_ffmpeg(
    binary: Path, client: httpx.AsyncClient | None, report: ProgressReport | None
) -> None:
    if client is not None:
        await _download_ffmpeg(binary, client, report)
        return
    async with httpx.AsyncClient(follow_redirects=True, timeout=60.0) as owned:
        await _download_ffmpeg(binary, owned, report)


async def _download_ffmpeg(
    binary: Path, client: httpx.AsyncClient, report: ProgressReport | None
) -> None:
    await asyncio.to_thread(_make_directory, binary.parent)
    archive = binary.parent / f"{FFMPEG_ASSET_NAME}.part"
    try:
        try:
            release = await _latest_release(client, FFMPEG_RELEASE_URL)
            asset = next((one for one in release.assets if one.name == FFMPEG_ASSET_NAME), None)
            if asset is None:
                raise DownloadError(
                    f"the ffmpeg build {release.tag_name} has no {FFMPEG_ASSET_NAME}"
                )
            await _stream_to_file(client, asset.browser_download_url, archive, report)
            await asyncio.to_thread(_extract_ffmpeg, archive, binary)
        except (httpx.HTTPError, ValidationError, zipfile.BadZipFile, OSError) as error:
            raise DownloadError(f"could not download ffmpeg: {error}") from error
    finally:
        await asyncio.to_thread(_remove, archive)
    logger.info("Installed ffmpeg %s as %s", release.tag_name, binary)


async def _stream_to_file(
    client: httpx.AsyncClient, url: str, destination: Path, report: ProgressReport | None
) -> None:
    """Download `url` to `destination` without holding it in memory — the Windows ffmpeg
    build is around 100 MB."""
    async with client.stream("GET", url) as response:
        response.raise_for_status()
        # A header a CDN mangles must cost the progress bar, not the download: anything `int`
        # would reject means "unknown length", the same as no header at all. `isdecimal`, not
        # `isdigit`: the latter is true for "²", which `int` still refuses.
        length = response.headers.get("content-length", "")
        total = int(length) if length.isdecimal() else 0
        if report is not None:
            await report(0.0 if total else None, FFMPEG_STEP)
        reported = 0
        downloaded = 0
        with destination.open("wb") as file:
            async for chunk in response.aiter_bytes():
                await asyncio.to_thread(file.write, chunk)
                downloaded += len(chunk)
                if report is None or not total:
                    continue
                percent = min(100.0, 100.0 * downloaded / total)
                # At most one event per whole percent: this is thousands of chunks, and every
                # report becomes a websocket broadcast to every client.
                if int(percent) > reported:
                    reported = int(percent)
                    await report(percent, FFMPEG_STEP)


def _extract_ffmpeg(archive: Path, binary: Path) -> None:
    """Blocking. Unpacks the one member we ever run, into place atomically."""
    with zipfile.ZipFile(archive) as zip_file:
        member = next((name for name in zip_file.namelist() if name.endswith(FFMPEG_MEMBER)), None)
        if member is None:
            raise DownloadError(f"{FFMPEG_ASSET_NAME} contains no {FFMPEG_MEMBER}")
        partial = binary.with_suffix(".part")
        with zip_file.open(member) as source, partial.open("wb") as target:
            shutil.copyfileobj(source, target)
    partial.replace(binary)


def _make_directory(directory: Path) -> None:
    """Blocking."""
    directory.mkdir(parents=True, exist_ok=True)


def _remove(path: Path) -> None:
    """Blocking."""
    path.unlink(missing_ok=True)


async def video_format(session: AsyncSession) -> str:
    """The yt-dlp format string to download with. Validated on the way into the settings,
    so whatever comes back out is something yt-dlp can be handed."""
    configured = str(await SettingsService(session).get(VIDEO_FORMAT_SETTING)).strip()
    return configured or DEFAULT_VIDEO_FORMAT


async def ytdlp_args(session: AsyncSession) -> list[str]:
    """The host's own yt-dlp arguments (`downloads.ytdlp_arguments`), split. The validator ran
    on the way in and runs again on the way out (a stored value it refuses reads as the
    empty default), so the split cannot fail here — but a download must still never end
    on a `ValueError`, so a refusal is a `DownloadError` all the same."""
    configured = str(await SettingsService(session).get(YTDLP_ARGS_SETTING))
    try:
        return split_ytdlp_args(configured)
    except ValueError as error:
        raise DownloadError(
            f"the {YTDLP_NAME} arguments setting ('{YTDLP_ARGS_SETTING}') is unusable: {error}"
        ) from error


async def cookies_from_browser(session: AsyncSession) -> str:
    """The browser whose cookies yt-dlp borrows (`downloads.cookies_from_browser`), empty for
    none. One of `ytdlp_arguments.COOKIE_BROWSERS`: a stored value that is not reads as the
    default."""
    return str(await SettingsService(session).get(COOKIES_SETTING))


def _home_directory() -> str | None:
    """`None` on an account that has none, which then has no name to hide either."""
    try:
        return str(Path.home())
    except RuntimeError:
        return None


async def download_video(
    executable: Path,
    url: str,
    destination: Path,
    report: ProgressReport,
    ffmpeg: str | None = None,
    *,
    format_string: str = DEFAULT_VIDEO_FORMAT,
    extra_args: Sequence[str] = (),
    browser: str = "",
) -> Path:
    """Download `url` to exactly `destination`. `ffmpeg` is where yt-dlp finds the muxer
    it needs to join the separate video and audio streams; `format_string` is what the
    host configured (`downloads.video_format`), `extra_args` the host's own arguments
    (`downloads.ytdlp_arguments`), `browser` whose cookies to borrow
    (`downloads.cookies_from_browser`)."""
    args = ["--format", format_string, "--output", str(destination)]
    if ffmpeg:
        args += ["--ffmpeg-location", ffmpeg]
    await run_ytdlp(executable, [*args, "--", url], report, extra_args=extra_args, browser=browser)
    # A successful run that left no file is the host's arguments at work — `--simulate`,
    # `--extract-audio` or `--recode-video` end without error and without this file — and
    # left to the next step it would read as ffmpeg not finding its input.
    if not await asyncio.to_thread(destination.is_file):
        raise DownloadError(
            f"{YTDLP_NAME} finished but wrote no {destination.name}"
            + (f"; {_ARGUMENTS_HINT}" if extra_args else "")
        )
    return destination


async def run_ytdlp(
    executable: Path,
    args: Sequence[str],
    report: ProgressReport,
    *,
    extra_args: Sequence[str] = (),
    browser: str = "",
) -> None:
    """Run yt-dlp, forwarding its download percentage to `report`. Raises `DownloadError`
    on a non-zero exit, with the tail of stderr as the message.

    `extra_args` go first, straight after the program: yt-dlp lets a later option win over
    an earlier one, so the host's arguments can add what Wingman does not set (cookies, a
    login, a proxy) but cannot replace the progress output (`--progress` undoes a `--quiet`
    or `--no-progress`), the format or the output file Wingman depends on. Placed first, an
    option left without its value takes Wingman's `--progress-template` as that value, which
    leaves the template as a second URL beside the video's, and yt-dlp refuses the run with
    "Fixed output name but more than one file to download" — a failure, rather than a
    download with a silently frozen bar. Nothing in such a message points at the host's
    arguments, so every failure while there are any says they were in use.

    The `--version` probe of the managed copy never gets them: a probe that fails is taken
    for a broken binary and replaced, so one bad argument would download yt-dlp again on
    every check, and a cookie or login option has nothing to do with a version.

    `browser` is whose cookies yt-dlp borrows, in front of `extra_args` and only where those
    name no cookie source of their own (`ytdlp_arguments.browser_cookie_args`). The probe
    never gets it either, and its name is no secret.

    None of `extra_args` reaches the console or the download's message: the command is
    logged with a placeholder in their place, and every value among them is hidden in
    yt-dlp's own output (`ytdlp_arguments.redactor` says why that is needed). The home
    directory is hidden there on every run, whatever the options: a browser's profile, a
    cookies file or the output file is quoted by its path, which names the host's account."""
    cookies = browser_cookie_args(browser, extra_args)
    home = _home_directory()
    redact = redactor(extra_args, places=[] if home is None else [home])

    async def on_line(line: str) -> None:
        match = _PROGRESS_LINE.search(line)
        if match is None:
            logger.debug("yt-dlp: %s", redact(line))
            return
        await report(float(match.group(1)), VIDEO_STEP)

    own = [
        "--progress-template",
        _PROGRESS_TEMPLATE,
        # Without --newline yt-dlp rewrites one line with \r and nothing is ever read.
        "--newline",
        "--progress",
        *args,
    ]
    command = [str(executable), *cookies, *extra_args, *own]
    shown = [str(executable), *cookies, *([_HIDDEN_ARGUMENTS] if extra_args else []), *own]
    await _run(
        command,
        on_line,
        name=YTDLP_NAME,
        shown=shown,
        redact=redact,
        hint=_ARGUMENTS_HINT if extra_args else None,
    )


async def extract_audio(ffmpeg: str, video: Path, mp3_out: Path) -> Path:
    """Rip the audio track of `video` into an mp3 USDX can read."""
    await _run(
        [
            ffmpeg,
            # ffmpeg would otherwise stop and wait for a keypress if the file exists.
            "-y",
            "-i",
            str(video),
            "-vn",
            "-acodec",
            "libmp3lame",
            "-ac",
            "2",
            "-ab",
            "160k",
            "-ar",
            "48000",
            str(mp3_out),
        ]
    )
    return mp3_out


async def _run(
    command: Sequence[str],
    on_line: Callable[[str], Awaitable[None]] | None = None,
    *,
    name: str | None = None,
    shown: Sequence[str] | None = None,
    redact: Callable[[str], str] | None = None,
    hint: str | None = None,
) -> None:
    """`name` is what a failure calls the program, its file name by default.
    `shown` is what the debug log may print in place of `command`, and `redact` what
    the stderr tail goes through before it becomes the error — for a command that carries
    something the console and the download's message must not (the host's own yt-dlp
    arguments). `hint` is added to the message of a non-zero exit.

    stdin is closed, so nothing a tool reads from its input waits on the console window,
    and ffmpeg never takes the host's keys there for its own commands. yt-dlp's question for
    a password left out beside a username is no such read — `getpass` asks the console
    itself, and a closed stdin leaves it waiting — which is why the setting refuses that
    login at the door (`ytdlp_arguments.validate_ytdlp_args`)."""
    logger.debug("running %s", command if shown is None else shown)
    program = Path(command[0]).name if name is None else name
    try:
        process = await asyncio.create_subprocess_exec(
            *command,
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
    except OSError as error:
        where = "" if name is None else f"{name} "
        raise DownloadError(f"cannot run {where}'{command[0]}': {error}") from error
    # Both pipes are read at the same time: a tool that fills the stderr buffer while we
    # only read stdout would block forever.
    errors = asyncio.create_task(_read_lines(process.stderr))
    await _forward(process.stdout, on_line)
    stderr = await errors
    code = await process.wait()
    if code != 0:
        tail = " ".join(stderr[-_STDERR_TAIL_LINES:]) or "no error output"
        if redact is not None:
            tail = redact(tail)
        message = f"{program} failed with exit code {code}: {tail}"
        raise DownloadError(message if hint is None else f"{message} ({hint})")


async def _forward(
    stream: asyncio.StreamReader | None, on_line: Callable[[str], Awaitable[None]] | None
) -> None:
    async for line in _lines(stream):
        if on_line is not None:
            await on_line(line)


async def _read_lines(stream: asyncio.StreamReader | None) -> list[str]:
    return [line async for line in _lines(stream)]


async def _lines(stream: asyncio.StreamReader | None) -> AsyncIterator[str]:
    if stream is None:
        return
    while True:
        raw = await stream.readline()
        if not raw:
            return
        line = raw.decode(errors="replace").strip()
        if line:
            yield line
