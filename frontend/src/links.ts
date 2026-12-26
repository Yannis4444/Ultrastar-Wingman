/**
 * Addresses that point outside the app. They live in one place so a move of
 * the repository or of the documentation site is a one-line change rather
 * than a grep.
 */

/** Where the source, the issues and the releases are. */
export const REPOSITORY_URL = "https://github.com/Yannis4444/Ultrastar-Wingman";

/**
 * One release's page on GitHub, where its setups and its exe are. Built here
 * from the tag the backend names, never from an address it hands over: the
 * tag is the release's own spelling (`v2.0.1`), so it is kept as given.
 */
export function releaseUrl(tag: string): string {
  return `${REPOSITORY_URL}/releases/tag/${encodeURIComponent(tag)}`;
}

/** The documentation site, as `docs/zensical.toml`'s `site_url` names it
 *  (`links.test.ts` fails when the two part). */
export const DOCS_URL = "https://yannis4444.github.io/Ultrastar-Wingman/";

/**
 * One place in the documentation: the page's source file under `docs/user/`
 * (`help/downloads.md`), and optionally the id of a heading on it. An id is
 * the heading's own words, lower case, punctuation dropped and spaces turned
 * into hyphens, which is what the site's table of contents writes.
 */
export interface DocsLink {
  page: `${string}.md`;
  anchor?: string;
}

/**
 * Every place in the documentation the app links to. Named here and nowhere
 * else, so `links.test.ts` can check each one against the pages on disk: a
 * page renamed or a heading reworded fails a test rather than a reader.
 */
export const DOCS_LINKS = {
  /** What the yt-dlp arguments setting is for, and the options people pass. */
  ytdlpOptions: {
    page: "help/downloads.md",
    anchor: "pass-your-own-options-to-yt-dlp",
  },
  /** What a browser's cookies are for, and how to choose the browser. */
  browserCookies: {
    page: "help/downloads.md",
    anchor: "use-a-browsers-cookies",
  },
  /** What a failed download's reason means, and what to do about it. */
  downloadFails: { page: "help/downloads.md", anchor: "a-download-fails" },
  /** What to do when the QR code carries an address no phone can open. */
  joinAddress: {
    page: "start/join.md",
    anchor: "the-qr-code-has-the-wrong-address",
  },
  /** The player selector's parts, wiring and the readers to avoid. */
  selectorBuild: { page: "selector/build.md" },
  /** The whole single sign-on setup, at the provider and in the settings. */
  singleSignOn: { page: "people/single-sign-on.md" },
  /** How to get back what a restore has replaced. */
  takeBackRestore: {
    page: "settings/backup.md",
    anchor: "take-back-a-restore",
  },
} as const satisfies Record<string, DocsLink>;

/**
 * The address of one place in the documentation. The site serves every page
 * as a folder of its own: `help/downloads.md` is `help/downloads/`, and an
 * `index.md` is its folder's address (`help/index.md` is `help/`).
 */
export function docsUrl({ page, anchor }: DocsLink): string {
  const path = page.replace(/(^|\/)index\.md$/, "$1").replace(/\.md$/, "/");
  return `${DOCS_URL}${path}${anchor === undefined ? "" : `#${anchor}`}`;
}
