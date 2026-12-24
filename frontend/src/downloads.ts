import { DOCS_LINKS, docsUrl } from "./links";

/** What a yt-dlp failure links to, and the words of that link. */
export const DOWNLOAD_HELP_URL = docsUrl(DOCS_LINKS.downloadFails);
export const DOWNLOAD_HELP_LABEL = "Help with failed downloads";

/**
 * Whether a failed download's reason is one the download help can help with:
 * yt-dlp's, the program that fetches the video, where a sign-in, a bot check
 * or a mistyped option of the host's lands. The backend names yt-dlp in every
 * such reason, whatever the configured program's file is called
 * (`downloads/media.py`), and in no other: a refused USDB login, a folder
 * that already exists or ffmpeg's own failure get no link.
 */
export function isYtdlpFailure(error: string | null | undefined): boolean {
  return error != null && /yt-dlp/i.test(error);
}

/** What a browser's cookies have to do with a yt-dlp failure. */
export type CookieTrouble =
  /** The video wants a login, which a browser's cookies can lend yt-dlp. */
  | "needed"
  /** The browser's cookies could not be read at all. */
  | "unreadable";

/** yt-dlp's words for a cookie store it cannot open or decrypt, Safari's
 *  anywhere but on a Mac (`unsupported platform`) included. The denied
 *  file has to be the browser's `Cookies`, not a folder Wingman writes to. */
const COOKIES_UNREADABLE =
  /could not copy .*cookie database|could not find .*cookies database|failed to decrypt with DPAPI|unsupported platform|permission denied:?\s*["'][^"']*cookies/i;

/** yt-dlp's words, and the site's, for a video that wants a login. */
const COOKIES_NEEDED =
  /sign in to confirm (?:you.re not a bot|your age)|age[- ]restricted|--cookies-from-browser or --cookies|members[- ]only/i;

/** A video its owner shares with a few accounts. yt-dlp advises cookies here
 *  too, but those of an account it is not shared with change nothing: what
 *  helps is another version of the song. */
const PRIVATE_VIDEO = /private video/i;

/**
 * Which cookie trouble a failed download's reason tells of, `null` for none.
 * An unreadable browser comes first: yt-dlp may go on without its cookies and
 * end on the site's sign-in, and then the browser is what has to change.
 */
export function cookieTrouble(
  error: string | null | undefined,
): CookieTrouble | null {
  if (error == null || !isYtdlpFailure(error)) return null;
  if (COOKIES_UNREADABLE.test(error)) return "unreadable";
  if (PRIVATE_VIDEO.test(error)) return null;
  return COOKIES_NEEDED.test(error) ? "needed" : null;
}

/** yt-dlp's words for a browser that was never used on that PC, by its name. */
const BROWSER_MISSING = /could not find (\w+) cookies database/i;

/**
 * What a reader is told about it, ahead of the way to the setting. The browser
 * is the one on the karaoke PC, so only whoever may change the settings hears
 * what to do with it, and never to use the very browser that failed.
 */
export function cookieNote(
  trouble: CookieTrouble,
  error: string,
  maySettings: boolean,
): string {
  if (trouble === "needed") {
    const note =
      "This video needs a login, and a browser's cookies usually provide it.";
    return maySettings ? note : `${note} Ask the host.`;
  }
  if (!maySettings)
    return "yt-dlp could not read the browser's cookies on the karaoke PC. Ask the host.";
  const missing = BROWSER_MISSING.exec(error)?.[1];
  if (missing !== undefined)
    return `yt-dlp found no cookies of ${missing[0].toUpperCase()}${missing.slice(1)} on the karaoke PC. Choose a browser that is signed in to YouTube there.`;
  return /firefox/i.test(error)
    ? "yt-dlp could not read the browser's cookies. On Windows, close the browser and try again."
    : "yt-dlp could not read the browser's cookies. On Windows, close the browser and try again, or use Firefox.";
}

/** The words of the link to the Browser cookies setting. */
export const COOKIES_SETTING_LABEL = "Open the Browser cookies setting";

/** What a failure of the song source's own is about. */
interface SourceFailure {
  /** What happened and what to do about it. */
  message: string;
  /** The same for a reader who may not change the settings, where only the
   *  host can put it right. */
  asking?: string;
  /** What is left to say once it is known to be put right. */
  repaired?: string;
  /** `never`: the song's entry on the source is what is wrong, so a second try
   *  ends the same way. `folder`: not before the songs folder is set. `login`:
   *  not before the USDB login works. */
  retry: "always" | "never" | "folder" | "login";
}

/**
 * The codes the USDB source refuses a download with (`UsdbError` in the
 * backend's `sources/usdb.py`), in a host's words. The reason reads
 * "code — detail"; the panel still unfolds it whole.
 */
const SOURCE_FAILURES: Record<string, SourceFailure | undefined> = {
  no_songs_directory: {
    message:
      "Wingman does not know where to put songs. Set the songs folder in the settings.",
    asking: "The songs folder is not set. Ask the host.",
    repaired: "The songs folder was not set.",
    retry: "folder",
  },
  directory_exists: {
    message:
      "This song's folder already exists. Delete the song, or its folder if Wingman does not list it. Then try again.",
    asking:
      "This song's folder already exists. Ask the host to delete it, then try again.",
    retry: "always",
  },
  txt_not_found: {
    message:
      "USDB sent no lyrics for this song. Check the USDB login, then try again.",
    asking:
      "USDB sent no lyrics for this song. Ask the host to check the USDB login.",
    retry: "always",
  },
  incomplete_txt: {
    message:
      "The lyrics on USDB name no title or no artist. Pick another version of the song.",
    retry: "never",
  },
  no_video: {
    message:
      "The USDB entry names no YouTube video. Pick another version of the song.",
    retry: "never",
  },
  no_credentials: {
    message: "Wingman has no USDB account yet. Log in to USDB, then try again.",
    asking: "Wingman has no USDB account yet. Ask the host.",
    repaired: "Wingman had no USDB account.",
    retry: "login",
  },
  invalid_credentials: {
    message:
      "USDB rejected the login. Check the username and the password, then try again.",
    asking: "USDB rejected the login. Ask the host.",
    repaired: "USDB rejected the login.",
    retry: "login",
  },
  login_failed: {
    message: "USDB dropped the login. Try again in a minute.",
    retry: "always",
  },
  unreachable: {
    message:
      "USDB could not be reached. Check the internet connection, then try again.",
    retry: "always",
  },
};

function sourceFailure(
  error: string | null | undefined,
): SourceFailure | undefined {
  const code = /^([a-z_]+)(?: — |$)/.exec((error ?? "").trim())?.[1];
  return code === undefined ? undefined : SOURCE_FAILURES[code];
}

/** Whether a download failed because no songs folder is set. */
export function needsSongsFolder(error: string | null | undefined): boolean {
  return sourceFailure(error)?.retry === "folder";
}

/** Whether a download failed on the USDB login itself, so that what the page
 *  knows about the login is out of date. */
export function failedOnLogin(error: string | null | undefined): boolean {
  return sourceFailure(error)?.retry === "login";
}

/** What the reader can do about a failed download, and what is known to be put
 *  right since. */
export interface Repair {
  /** They may change the settings: they are who the others are sent to. */
  maySettings: boolean;
  /** The songs folder is known to be set by now. */
  folderSet: boolean;
  /** The USDB login is known to work by now. */
  loggedIn: boolean;
}

/** Whether what a download failed on is known to be put right since. */
export function isRepaired(
  error: string | null | undefined,
  { folderSet, loggedIn }: Repair,
): boolean {
  const retry = sourceFailure(error)?.retry;
  return (retry === "folder" && folderSet) || (retry === "login" && loggedIn);
}

/** Whether a second try can end any better than the first. */
export function canRetry(
  error: string | null | undefined,
  { maySettings, folderSet, loggedIn }: Repair,
): boolean {
  switch (sourceFailure(error)?.retry) {
    case "never":
      return false;
    case "folder":
      return folderSet;
    case "login":
      // Whoever may change the settings may have corrected the login there,
      // which the page's cached verdict does not know; a try logs in anew.
      return loggedIn || maySettings;
    default:
      return true;
  }
}

/** The setting that names the songs folder, and the words of the link to it. */
export const SONGS_FOLDER_SETTING = "songs.directory";
export const SONGS_FOLDER_LABEL = "Open the songs folder setting";

/** How long a reason may be on its one line before it ends in an ellipsis. */
const SHORT_ERROR_LENGTH = 100;

/** The backend's wording of a yt-dlp run that ended in an error
 *  (`downloads/media.py`'s `_run`): the exit code, then the tail of yt-dlp's
 *  own error output, its last lines joined by spaces. */
const YTDLP_EXIT = /^yt-dlp failed with exit code (\d+): (.*)$/s;

/** What a yt-dlp message has in front of its words: the site and the video's
 *  id (`[youtube] dQw4w9WgXcQ: `), or the site alone (`[generic] `). */
const YTDLP_PREFIX = /^\[[^\]]*\]\s*(?:[^\s:]+:(?:\s+|$))?/;

function ellipsed(text: string): string {
  return text.length > SHORT_ERROR_LENGTH
    ? `${text.slice(0, SHORT_ERROR_LENGTH - 1)}…`
    : text;
}

/**
 * The part of a yt-dlp failure a person can act on: yt-dlp's last `ERROR:`
 * line (or the command line's `error:`), without the site and the video's id
 * in front of it, and only its first sentence — "Sign in to confirm you're not
 * a bot", never the advice and the links after it. "Video unavailable" says
 * nothing yet: a country, a rate limit and a closed account all start with it,
 * so the sentence behind it takes its place. Cut at a sentence's end
 * and at a parenthesis, never at a bare period, which a file name or an
 * address carries; the parenthesis is where yt-dlp's "(caused by …)" and
 * Wingman's note about the host's own yt-dlp arguments begin. `null` where
 * yt-dlp said nothing, and where it said no error at all: a tail without
 * either marker is a crash's traceback or a stranger's output, whose first
 * sentence is only the oldest of the lines joined into it.
 */
function ytdlpReason(tail: string): string | null {
  // yt-dlp's last `ERROR:`, and the command line's `error:` only where there
  // is none: the words after an `ERROR:` may carry an `error:` of their own.
  const marker = tail.includes("ERROR:") ? "ERROR:" : "error:";
  const last = tail.lastIndexOf(marker);
  if (last === -1) return null;
  const said = tail
    .slice(last + marker.length)
    .trim()
    .replace(YTDLP_PREFIX, "")
    .replace(/^Video unavailable\.\s+(?=\p{L})/iu, "");
  const sentence = said
    .split(/\.\s|\s\(/)[0]
    .replace(/\.$/, "")
    .trim();
  return /\p{L}/u.test(sentence) ? sentence : null;
}

/**
 * A failed download's reason, short, for a row's summary and the *Download
 * failed* dialog. One of the song source's own codes is its sentence
 * (`SOURCE_FAILURES`); anything else is one line, the first clause of the
 * backend's message, which reads "what failed: why" — an ffmpeg failure dumps its
 * whole version banner after that colon. A colon followed by a space, so a
 * drive letter or an address keeps its own. A yt-dlp run that failed reads
 * `yt-dlp: ` and what yt-dlp said instead (`ytdlpReason`), where the exit
 * code alone would tell nobody anything; the full reason stays where the
 * panel shows it. Without `maySettings` a reason only the host can put right
 * sends the reader to the host, and one put right since only says what it was.
 */
export function shortError(
  error: string | null | undefined,
  repair: Repair,
): string {
  const text = (error ?? "").trim();
  if (text === "") return "Download failed";
  const refused = sourceFailure(text);
  if (refused !== undefined) {
    if (refused.repaired !== undefined && isRepaired(text, repair))
      return refused.repaired;
    return repair.maySettings
      ? refused.message
      : (refused.asking ?? refused.message);
  }
  const ytdlp = YTDLP_EXIT.exec(text);
  if (ytdlp !== null) {
    const reason = ytdlpReason(ytdlp[2]);
    return ellipsed(
      reason === null
        ? `yt-dlp failed with exit code ${ytdlp[1]}`
        : `yt-dlp: ${reason}`,
    );
  }
  return ellipsed(text.split("\n")[0].split(": ")[0].trim());
}
