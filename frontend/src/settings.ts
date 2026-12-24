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
};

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
};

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
