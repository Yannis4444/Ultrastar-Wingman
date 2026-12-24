import { DOCS_LINKS, docsUrl } from "./links";
import { USDB_SITE } from "./songSources";

/**
 * Words that plain capitalization gets wrong. Everything else is turned into
 * sentence case, so a new registry entry needs no UI change at all.
 */
const WORD_OVERRIDES: Record<string, string> = {
  url: "URL",
  db: "DB",
  id: "ID",
  oidc: "OIDC",
  dir: "directory",
  ytdlp: "yt-dlp",
  ffmpeg: "ffmpeg",
};

/** The browser whose cookies yt-dlp borrows. Named here because a failed
 *  download links straight to it. */
export const COOKIES_SETTING = "downloads.cookies_from_browser";

/** The host's own yt-dlp options, a secret: the page knows only whether there
 *  are any (`is_set`), never what they say. */
export const YTDLP_OPTIONS_SETTING = "downloads.ytdlp_arguments";

/**
 * What the Browser cookies field says while the host's own yt-dlp options are
 * set. A cookie option among them replaces the browser chosen here
 * (`downloads/ytdlp_arguments.py` `browser_cookie_args`), and the page cannot
 * look whether there is one. The other field's description says so too, but a
 * host looking at this select is not reading that one.
 */
export const COOKIES_REPLACED_NOTE =
  "Extra yt-dlp options are set. A cookie option there replaces this setting.";

/**
 * Settings whose key does not say what they do. A key is stored in every
 * database that ever wrote it, so it keeps its name and the label moves on:
 * `sound.reel_preview` was the reel's song alone, and since 2026-10-22 it is
 * the song of every selection, spun or not. `sound.effects` would read
 * *Effects* alone, a word that under the Sound heading still leaves a reader
 * guessing which.
 */
const KEY_LABELS: Record<string, string> = {
  "sound.reel_preview": "Song preview",
  "sound.effects": "Sound effects",
  [COOKIES_SETTING]: "Browser cookies",
  // The rest are the words a host who has never read the keys would use: a
  // "directory" is a folder, an "executable" a program, and a label has to
  // mean something without its group heading, because a deep link, a dialog
  // and the documentation all name it alone.
  "usdx.base_path": "Ultrastar Deluxe folder",
  "usdx.executable": "Program file",
  "usdx.avatars_dir": "Pictures folder",
  "usdx.songs_dir": "Ultrastar Deluxe's songs folder",
  "usdx.ultrastar_db": "Scores file",
  "songs.directory": "Songs folder",
  "songs.additional_directories": "Other song folders",
  "usdb.username": "USDB username",
  "usdb.password": "USDB password",
  "usdb.base_url": "USDB address",
  "downloads.video_format": "Video quality",
  "downloads.normalize_loudness": "Even out loudness",
  "downloads.parallel": "Downloads at once",
  "downloads.ffmpeg": "ffmpeg program",
  "downloads.ytdlp_path": "yt-dlp program",
  "downloads.ytdlp_arguments": "Extra yt-dlp options",
  "karaoke.player_colors": "Singers at once",
  "karaoke.rest_skipped_songs": "Give skipped songs a rest",
  "sound.preview_volume": "Song preview volume",
  "sound.effects_volume": "Sound effects volume",
  "host.join_url": "Address for phones",
  "auth.oidc_enabled": "Offer single sign-on",
  "auth.oidc_issuer": "Provider address",
  "auth.oidc_client_id": "Client ID",
  "auth.oidc_client_secret": "Client secret",
  "auth.oidc_display_name": "Login button name",
  "auth.oidc_scopes": "Scopes",
};

/** The two folders a song cannot start without. Named here because the setup
 *  dialog links to them and the page says under each whether it was found. */
export const USDX_FOLDER_SETTING = "usdx.base_path";
export const SONGS_FOLDER_SETTING = "songs.directory";

/** A change to one of these moves what `GET /karaoke/status` reports. */
export function movesStatus(key: string): boolean {
  return key.startsWith("usdx.") || key === SONGS_FOLDER_SETTING;
}

/**
 * Settings that hold several lines, one entry per line. A key list and not a
 * word in the description, which is how the page used to tell: rewording a
 * sentence must never turn a box into another kind of box.
 */
const MULTILINE_SETTINGS: ReadonlySet<string> = new Set([
  "songs.additional_directories",
]);

export function isMultiline(key: string): boolean {
  return MULTILINE_SETTINGS.has(key);
}

/**
 * Settings that hold a path. A path says the most at its end (the folder's
 * own name), so its box shows the end of a value that does not fit, where
 * every other box shows the start.
 */
const PATH_SETTINGS: ReadonlySet<string> = new Set([
  "usdx.base_path",
  "usdx.executable",
  "usdx.config_file",
  "usdx.avatars_dir",
  "usdx.songs_dir",
  "usdx.ultrastar_db",
  "songs.directory",
  "downloads.ffmpeg",
  "downloads.ytdlp_path",
]);

export function isPath(key: string): boolean {
  return PATH_SETTINGS.has(key);
}

/**
 * The last folders of a path, for a line with no room for all of it:
 * `C:\Karaoke\Ultrastar Wingman\usdx\songs` reads `...\usdx\songs`. A
 * path that short already is returned whole. Either kind of slash, and the one
 * the path uses is the one the answer uses.
 */
export function pathTail(path: string, folders = 2): string {
  const trimmed = path.trim().replace(/[\\/]+$/, "");
  const parts = trimmed.split(/[\\/]+/);
  if (parts.length <= folders + 1) return trimmed;
  const slash = trimmed.includes("\\") ? "\\" : "/";
  return `\u2026${slash}${parts.slice(-folders).join(slash)}`;
}

/**
 * What the options of a setting with `choices` are called. The backend sends
 * the values it stores; a value without a name here is shown as it is.
 */
const CHOICE_LABELS: Record<string, Record<string, string> | undefined> = {
  [COOKIES_SETTING]: {
    "": "Not selected",
    firefox: "Firefox",
    brave: "Brave",
    chrome: "Chrome",
    chromium: "Chromium",
    edge: "Edge",
    opera: "Opera",
    safari: "Safari",
    vivaldi: "Vivaldi",
    whale: "Whale",
  },
};

export function choiceLabel(key: string, value: string): string {
  return CHOICE_LABELS[key]?.[value] ?? value;
}

/** What clearing a stored secret costs, by setting. */
const CLEAR_SECRET_NOTES: Record<string, string | undefined> = {
  "usdb.password":
    "Wingman cannot search USDB or download songs until you type the password again.",
  "auth.oidc_client_secret":
    "Single sign-on can stop working until you type the secret again. Your login provider has it.",
  [YTDLP_OPTIONS_SETTING]:
    "Downloads run without these options until you type them again. Wingman cannot show them to you first.",
};

/** The consequence a reader is asked to confirm before a secret is cleared. */
export function clearSecretNote(key: string): string {
  return (
    CLEAR_SECRET_NOTES[key] ??
    "Wingman cannot show the stored value again. To get it back, you have to type it."
  );
}

/** What emptying a path costs, by setting. */
const EMPTY_PATH_NOTES: Record<string, string | undefined> = {
  [USDX_FOLDER_SETTING]:
    "This empties the field, and no song can start until you fill it in again.",
  [SONGS_FOLDER_SETTING]:
    "This empties the field, and no song can start until you fill it in again.",
  "songs.additional_directories":
    "This empties the field, and the songs in these folders leave the library with the next rescan.",
};

/**
 * What a reader is asked to confirm before a reset empties a path or a list
 * of them, `null` for every other setting: nothing on the page brings a typed
 * path back, and the arrow looks like an undo.
 */
export function emptyPathNote(key: string): string | null {
  if (!isPath(key) && !isMultiline(key)) return null;
  return (
    EMPTY_PATH_NOTES[key] ??
    "This empties the field. To get the path back, you have to type it again."
  );
}

/**
 * The address of one setting on the Settings page: `/settings#<key>`, which
 * `useSettingFromHash` opens, scrolls to and focuses.
 */
export function settingPath(key: string): string {
  return `/settings#${key}`;
}

/** The DOM id of a setting's row, dots and all: what `settingPath` leads to.
 *  Not `setting-<key>`, which is the id of the control inside it. */
export function settingRowId(key: string): string {
  return `setting-row-${key}`;
}

/** A link a setting's row offers after its description. */
export interface SettingLink {
  /** What the link opens, a fragment with no period. */
  label: string;
  href: string;
}

/**
 * Links that end a setting's description, for a setting whose explanation or
 * prerequisite lives outside the app. Kept here rather than in the backend's
 * description, which is plain text and never drawn as markup. Every row draws
 * its link, a reader who may not change the setting included.
 */
export const SETTING_LINKS: Record<string, SettingLink | undefined> = {
  [COOKIES_SETTING]: {
    label: "Help with browser cookies",
    href: docsUrl(DOCS_LINKS.browserCookies),
  },
  "downloads.ytdlp_arguments": {
    label: "Help with yt-dlp options",
    href: docsUrl(DOCS_LINKS.ytdlpOptions),
  },
  // The account the two USDB settings hold is made on the site itself.
  "usdb.username": { label: "Open usdb.animux.de", href: USDB_SITE },
  "host.join_url": {
    label: "Help with connecting phones",
    href: docsUrl(DOCS_LINKS.joinAddress),
  },
  "auth.oidc_enabled": {
    label: "Help with single sign-on",
    href: docsUrl(DOCS_LINKS.singleSignOn),
  },
};

/** Where the page keeps which folds a reader left open. */
const FOLDS_KEY = "wingman.settings.folds";

/**
 * The groups whose fold of seldom-used settings this device left open. Kept
 * per device like the song list's order (`songSort.ts`): somebody who works in
 * the Ultrastar Deluxe overrides wants them open next time too. Anything
 * unreadable is "none".
 */
export function readOpenFolds(): Set<string> {
  try {
    const stored: unknown = JSON.parse(
      window.localStorage.getItem(FOLDS_KEY) ?? "[]",
    );
    return new Set(
      Array.isArray(stored)
        ? stored.filter((one): one is string => typeof one === "string")
        : [],
    );
  } catch {
    return new Set();
  }
}

export function writeOpenFold(group: string, open: boolean): void {
  const folds = readOpenFolds();
  if (open) folds.add(group);
  else folds.delete(group);
  try {
    window.localStorage.setItem(FOLDS_KEY, JSON.stringify([...folds].sort()));
  } catch {
    // A browser that keeps nothing still folds and unfolds for the visit.
  }
}

/**
 * Human label for a setting key, from its last segment:
 * `usdb.base_url` -> `Base URL`. The group heading already says which area a
 * setting belongs to, so the prefix is dropped.
 */
export function labelize(key: string): string {
  const named = KEY_LABELS[key];
  if (named !== undefined) return named;
  const words = (key.split(".").pop() ?? "").split("_").filter(Boolean);
  const label = words
    .map((word) => WORD_OVERRIDES[word] ?? word.toLowerCase())
    .join(" ");
  // An override keeps the casing it was written with, so `downloads.ytdlp_path`
  // stays "yt-dlp path" instead of becoming "Yt-dlp path".
  const first = words[0];
  return first !== undefined && first in WORD_OVERRIDES
    ? label
    : label.charAt(0).toUpperCase() + label.slice(1);
}
