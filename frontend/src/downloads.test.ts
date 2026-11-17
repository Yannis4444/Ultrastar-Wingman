import { DOWNLOAD_HELP_URL, isYtdlpFailure } from "./downloads";

test("the download help is the failures section of Download problems", () => {
  expect(DOWNLOAD_HELP_URL).toBe(
    "https://yannis4444.github.io/Ultrastar-Wingman/help/downloads/#a-download-fails",
  );
});

test("every reason the backend gives for a yt-dlp failure gets the help", () => {
  // The wordings of `downloads/media.py`, one per way yt-dlp can fail.
  for (const reason of [
    "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Sign in to confirm you’re not a bot",
    "yt-dlp failed with exit code 2: yt-dlp: error: no such option: --cookie (yt-dlp ran with the yt-dlp arguments from the settings: check them too)",
    // A real one, from yt-dlp 2026.10.26 handed a Firefox profile that is not there.
    "yt-dlp failed with exit code 1: ERROR: could not find firefox cookies database in '***' (yt-dlp ran with the yt-dlp arguments from the settings: check them too)",
    "yt-dlp finished but wrote no video.mp4",
    "cannot run yt-dlp 'C:\\Tools\\ytdl.exe': [WinError 2] The system cannot find the file specified",
    "could not download yt-dlp: [Errno 11001] getaddrinfo failed",
    "the yt-dlp arguments setting ('downloads.ytdlp_arguments') is unusable: a quote is never closed",
  ]) {
    expect(isYtdlpFailure(reason)).toBe(true);
  }
});

test("a failure the yt-dlp help cannot help with gets no link", () => {
  for (const reason of [
    null,
    undefined,
    "",
    // The wordings of `sources/usdb.py`, `downloads/media.py` and the queue.
    "no_video — the USDB entry names no YouTube video",
    "directory_exists — D:\\Songs\\ABBA - Dancing Queen (1234)",
    "invalid_credentials — USDB rejected the configured account",
    "txt_not_found — check the USDB login",
    "unreachable — https://usdb.animux.de/: [Errno 11001] getaddrinfo failed",
    "ffmpeg.exe failed with exit code 1: libavcodec 61 banner",
    "could not download ffmpeg: [Errno 11001] getaddrinfo failed",
    "interrupted by restart",
  ]) {
    expect(isYtdlpFailure(reason)).toBe(false);
  }
});
