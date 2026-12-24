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
  /sign in to confirm (?:you.re not a bot|your age)|age[- ]restricted|--cookies-from-browser or --cookies|members[- ]only|private video/i;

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
  return COOKIES_NEEDED.test(error) ? "needed" : null;
}

/** What a reader is told about it, ahead of the way to the setting. */
export const COOKIE_TROUBLE_NOTES: Record<CookieTrouble, string> = {
  needed:
    "This video needs a login, and a browser's cookies usually provide it.",
  unreadable:
    "yt-dlp could not read the browser's cookies. On Windows, close the browser and try again, or use Firefox.",
};

/** The words of the link to the Browser cookies setting. */
export const COOKIES_SETTING_LABEL = "Open the Browser cookies setting";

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
 * a bot", never the advice and the links after it. Cut at a sentence's end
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
    .replace(YTDLP_PREFIX, "");
  const sentence = said
    .split(/\.\s|\s\(/)[0]
    .replace(/\.$/, "")
    .trim();
  return /\p{L}/u.test(sentence) ? sentence : null;
}

/**
 * A failed download's reason on one line, for a row's summary and the
 * *Download failed* dialog: the first clause of the backend's message, which
 * reads "code — message" or "what failed: why" — an ffmpeg failure dumps its
 * whole version banner after that colon. A colon followed by a space, so a
 * drive letter or an address keeps its own. A yt-dlp run that failed reads
 * `yt-dlp: ` and what yt-dlp said instead (`ytdlpReason`), where the exit
 * code alone would tell nobody anything; the full reason stays where the
 * panel shows it.
 */
export function shortError(error: string | null | undefined): string {
  const text = (error ?? "").trim();
  if (text === "") return "Download failed";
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
