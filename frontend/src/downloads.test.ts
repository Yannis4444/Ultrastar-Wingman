import {
  canRetry,
  failedOnLogin,
  cookieNote,
  cookieTrouble,
  DOWNLOAD_HELP_URL,
  isRepaired,
  isYtdlpFailure,
  needsSongsFolder,
  shortError,
} from "./downloads";

/** The note `downloads/media.py` adds while the host's own arguments ran. */
const ARGUMENTS_HINT =
  "(yt-dlp ran with the yt-dlp arguments from the settings: check them too)";

test.each([
  // yt-dlp's last lines arrive joined by spaces: a warning first, then the
  // error with its advice and links, which the short form leaves behind.
  [
    "yt-dlp failed with exit code 1: WARNING: [youtube] No supported JavaScript runtime could be found. ERROR: [youtube] dQw4w9WgXcQ: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication. See  https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp  for how to manually pass cookies",
    "yt-dlp: Sign in to confirm you’re not a bot",
  ],
  [
    "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Sign in to confirm your age",
    "yt-dlp: Sign in to confirm your age",
  ],
  [
    `yt-dlp failed with exit code 1: ERROR: could not find firefox cookies database in '***' ${ARGUMENTS_HINT}`,
    "yt-dlp: could not find firefox cookies database in '***'",
  ],
  [
    "yt-dlp failed with exit code 1: ERROR: [generic] '***' is not a valid URL",
    "yt-dlp: '***' is not a valid URL",
  ],
  // The command line's own refusal, after its usage line.
  [
    `yt-dlp failed with exit code 2: Usage: yt-dlp [OPTIONS] URL [URL...] yt-dlp: error: no such option: --cookie ${ARGUMENTS_HINT}`,
    "yt-dlp: no such option: --cookie",
  ],
  // "Video unavailable" is not why: the sentence behind it is.
  [
    "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Video unavailable. The uploader has not made this video available in your country",
    "yt-dlp: The uploader has not made this video available in your country",
  ],
  [
    "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Video unavailable. This content isn’t available, try again later. The current session has been rate-limited by YouTube for up to an hour. It is recommended to use `-t sleep`",
    "yt-dlp: This content isn’t available, try again later",
  ],
  [
    "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Video unavailable. This video is no longer available because the YouTube account associated with this video has been terminated.",
    "yt-dlp: This video is no longer available because the YouTube account associated with this video ha…",
  ],
  [
    "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Video unavailable.",
    "yt-dlp: Video unavailable",
  ],
  // A period inside a word is no sentence's end; a cause in brackets is noise.
  [
    "yt-dlp failed with exit code 1: ERROR: unable to write video.mp4.part (caused by PermissionError(13))",
    "yt-dlp: unable to write video.mp4.part",
  ],
  // Nothing said: the exit code is all there is.
  [
    "yt-dlp failed with exit code 1: no error output",
    "yt-dlp failed with exit code 1",
  ],
  [
    `yt-dlp failed with exit code 3: no error output ${ARGUMENTS_HINT}`,
    "yt-dlp failed with exit code 3",
  ],
  // No error said either: a crash's traceback, whose first words are only
  // the oldest of the lines joined into the tail.
  [
    `yt-dlp failed with exit code 1: Traceback (most recent call last): File "x.py", line 1 ImportError: DLL load failed while importing _ssl`,
    "yt-dlp failed with exit code 1",
  ],
  [
    `yt-dlp failed with exit code 1: File "yt_dlp\\__main__.py", line 17, in <module> KeyError: 'formats'`,
    "yt-dlp failed with exit code 1",
  ],
  // An error with no words behind its prefix says nothing either.
  [
    "yt-dlp failed with exit code 1: ERROR: [youtube] abc:",
    "yt-dlp failed with exit code 1",
  ],
])("a yt-dlp run's failure is what yt-dlp said: %s", (reason, short) => {
  expect(shortError(reason, HOST)).toBe(short);
});

test.each([
  // The first clause, where an ffmpeg banner or an OS error follows.
  [
    "ffmpeg.exe failed with exit code 1: libavcodec 61 banner",
    "ffmpeg.exe failed with exit code 1",
  ],
  [
    "could not download yt-dlp: [Errno 11001] getaddrinfo failed",
    "could not download yt-dlp",
  ],
  [
    "the yt-dlp arguments setting ('downloads.ytdlp_arguments') is unusable: a quote is never closed",
    "the yt-dlp arguments setting ('downloads.ytdlp_arguments') is unusable",
  ],
  // A drive letter's colon and an address's are not where a clause ends.
  [
    "cannot run yt-dlp 'C:\\Tools\\ytdl.exe': [WinError 2] The system cannot find the file specified",
    "cannot run yt-dlp 'C:\\Tools\\ytdl.exe'",
  ],
  [
    "yt-dlp finished but wrote no video.mp4",
    "yt-dlp finished but wrote no video.mp4",
  ],
  ["interrupted by restart", "interrupted by restart"],
])("any other failure is its first clause: %s", (reason, short) => {
  expect(shortError(reason, HOST)).toBe(short);
});

/** Every code of `sources/usdb.py`'s `UsdbError`, as the backend words it. */
const HOST = { maySettings: true, folderSet: false, loggedIn: false };

test.each([
  [
    "no_songs_directory — set the songs folder in the settings first",
    "Wingman does not know where to put songs. Set the songs folder in the settings.",
    false,
  ],
  [
    "directory_exists — D:\\Songs\\ABBA - Dancing Queen (1234)",
    "This song's folder already exists. Delete the song, or its folder if Wingman does not list it. Then try again.",
    true,
  ],
  [
    "txt_not_found — check the USDB login",
    "USDB sent no lyrics for this song. Check the USDB login, then try again.",
    true,
  ],
  [
    "incomplete_txt — song txt without a TITLE and ARTIST tag",
    "The lyrics on USDB name no title or no artist. Pick another version of the song.",
    false,
  ],
  [
    "no_video — the USDB entry names no YouTube video",
    "The USDB entry names no YouTube video. Pick another version of the song.",
    false,
  ],
  [
    "no_credentials — set the USDB username and password first",
    "Wingman has no USDB account yet. Log in to USDB, then try again.",
    true,
  ],
  [
    "invalid_credentials — USDB rejected the configured account",
    "USDB rejected the login. Check the username and the password, then try again.",
    true,
  ],
  [
    "login_failed — USDB keeps answering as logged out",
    "USDB dropped the login. Try again in a minute.",
    true,
  ],
  [
    "unreachable — https://usdb.animux.de/: [Errno 11001] getaddrinfo failed",
    "USDB could not be reached. Check the internet connection, then try again.",
    true,
  ],
])("a code of the song source is a sentence: %s", (reason, short, retry) => {
  expect(shortError(reason, HOST)).toBe(short);
  // Without a songs folder, as far as anybody can see.
  expect(canRetry(reason, HOST)).toBe(retry);
});

const GUEST = { maySettings: false, folderSet: false, loggedIn: false };

test.each([
  [
    "no_songs_directory — set the songs folder in the settings first",
    "The songs folder is not set. Ask the host.",
    false,
  ],
  [
    "directory_exists — D:\\Songs\\ABBA - Dancing Queen (1234)",
    "This song's folder already exists. Ask the host to delete it, then try again.",
    true,
  ],
  [
    "txt_not_found — check the USDB login",
    "USDB sent no lyrics for this song. Ask the host to check the USDB login.",
    true,
  ],
  [
    "no_credentials — set the USDB username and password first",
    "Wingman has no USDB account yet. Ask the host.",
    false,
  ],
  [
    "invalid_credentials — USDB rejected the configured account",
    "USDB rejected the login. Ask the host.",
    false,
  ],
  [
    "login_failed — USDB keeps answering as logged out",
    "USDB dropped the login. Try again in a minute.",
    true,
  ],
])(
  "what only the host can put right sends to the host: %s",
  (reason, short, retry) => {
    expect(shortError(reason, GUEST)).toBe(short);
    expect(canRetry(reason, GUEST)).toBe(retry);
    expect(
      canRetry(reason, { maySettings: false, folderSet: true, loggedIn: true }),
    ).toBe(true);
  },
);

test.each([
  ["no_songs_directory — set it", "The songs folder was not set."],
  ["no_credentials — set them", "Wingman had no USDB account."],
  ["invalid_credentials — no", "USDB rejected the login."],
])("a reason put right since asks nobody for anything: %s", (reason, said) => {
  for (const reader of [HOST, GUEST]) {
    const repair = { ...reader, folderSet: true, loggedIn: true };
    expect(isRepaired(reason, repair)).toBe(true);
    expect(shortError(reason, repair)).toBe(said);
    expect(isRepaired(reason, reader)).toBe(false);
  }
});

test("only the login's own failures make the page ask about it again", () => {
  expect(failedOnLogin("invalid_credentials — no")).toBe(true);
  expect(failedOnLogin("no_credentials")).toBe(true);
  expect(failedOnLogin("no_video — none")).toBe(false);
  expect(failedOnLogin(null)).toBe(false);
});

test("a retry is offered again once the songs folder is set", () => {
  const reason =
    "no_songs_directory — set the songs folder in the settings first";
  expect(needsSongsFolder(reason)).toBe(true);
  expect(canRetry(reason, { ...HOST, folderSet: true })).toBe(true);
  expect(needsSongsFolder("interrupted by restart")).toBe(false);
  expect(canRetry("interrupted by restart", HOST)).toBe(true);
  expect(canRetry(null, HOST)).toBe(true);
});

test("a failure with no reason says so, and a long one ends in an ellipsis", () => {
  expect(shortError(null, HOST)).toBe("Download failed");
  expect(shortError(undefined, HOST)).toBe("Download failed");
  expect(shortError("", HOST)).toBe("Download failed");
  const long = shortError(
    `yt-dlp failed with exit code 1: ERROR: [youtube] abc: ${"word ".repeat(40)}`,
    HOST,
  );
  expect(long).toHaveLength(100);
  expect(long.endsWith("…")).toBe(true);
});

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

test.each([
  "ERROR: [youtube] abc: Sign in to confirm you’re not a bot. Use --cookies-from-browser or --cookies for the authentication.",
  "ERROR: [youtube] abc: Sign in to confirm you're not a bot",
  "ERROR: [youtube] abc: Sign in to confirm your age. This video may be inappropriate for some users.",
  "ERROR: [youtube] abc: This video is age-restricted",
  "ERROR: [site] abc: Login required. Use --cookies-from-browser or --cookies for the authentication",
  "ERROR: [youtube] abc: Join this channel to get access to members-only content like this video",
])("a video that wants a login needs cookies: %s", (said) => {
  expect(cookieTrouble(`yt-dlp failed with exit code 1: ${said}`)).toBe(
    "needed",
  );
});

test.each([
  "ERROR: Could not copy Chrome cookie database. See https://github.com/yt-dlp/yt-dlp/issues/7271 for more info",
  "ERROR: could not find firefox cookies database in '***\\\\AppData\\\\Roaming\\\\Mozilla'",
  "WARNING: failed to decrypt with DPAPI ERROR: 'NoneType' object has no attribute 'decode'",
  "PermissionError: [Errno 13] Permission denied: '***\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Network\\Cookies'",
  // Safari, chosen on Windows.
  "ValueError: unsupported platform: win32",
  // Read nothing and went on without: the browser is what has to change.
  "WARNING: failed to decrypt with DPAPI ERROR: [youtube] abc: Sign in to confirm you’re not a bot",
])("a browser that cannot be read is its own trouble: %s", (said) => {
  expect(cookieTrouble(`yt-dlp failed with exit code 1: ${said}`)).toBe(
    "unreadable",
  );
});

test.each([
  [
    "ERROR: Could not copy Chrome cookie database.",
    "yt-dlp could not read the browser's cookies. On Windows, close the browser and try again, or use Firefox.",
  ],
  // Never the browser that failed.
  [
    "ERROR: could not find firefox cookies database in '***'",
    "yt-dlp found no cookies of Firefox on the karaoke PC. Choose a browser that is signed in to YouTube there.",
  ],
  [
    "PermissionError: [Errno 13] Permission denied: '***\\Mozilla\\Firefox\\Profiles\\x\\cookies.sqlite'",
    "yt-dlp could not read the browser's cookies. On Windows, close the browser and try again.",
  ],
])("only the host is told what to do with the browser: %s", (error, advice) => {
  expect(cookieNote("unreadable", error, true)).toBe(advice);
  expect(cookieNote("unreadable", error, false)).toBe(
    "yt-dlp could not read the browser's cookies on the karaoke PC. Ask the host.",
  );
});

test.each([
  null,
  undefined,
  "",
  "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Video unavailable",
  "yt-dlp failed with exit code 1: ERROR: unable to open for writing: [Errno 13] Permission denied: 'D:\\Songs\\video.mp4.part'",
  "yt-dlp finished but wrote no video.mp4",
  // Shared with a few accounts, and the browser's is hardly one of them: the
  // help sends to another version, whatever yt-dlp advises.
  "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Private video. Sign in if you've been granted access to this video. Use --cookies-from-browser or --cookies for the authentication",
  // Not yt-dlp's words at all.
  "directory_exists — D:\\Songs\\Private Video (1234)",
])("any other failure has nothing to do with cookies: %s", (reason) => {
  expect(cookieTrouble(reason)).toBeNull();
});
