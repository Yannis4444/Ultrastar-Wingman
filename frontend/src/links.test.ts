import {
  DOCS_LINKS,
  DOCS_URL,
  docsUrl,
  releaseUrl,
  REPOSITORY_URL,
} from "./links";

/**
 * The documentation's sources, read off the disk at test time. Keyed by the
 * path below `docs/user/`, the form `DocsLink.page` names a page in.
 */
const SOURCES = import.meta.glob<string>("../../docs/user/**/*.md", {
  query: "?raw",
  import: "default",
  eager: true,
});
const PAGES = new Map(
  Object.entries(SOURCES).map(([path, text]) => [
    path.replace("../../docs/user/", ""),
    text,
  ]),
);

/**
 * The ids the site gives a page's headings: Python-Markdown's `toc` slug,
 * which `zensical build` writes. Accents folded away, anything that is not a
 * word character, a space or a hyphen dropped, lower case, every run of
 * spaces and hyphens one hyphen.
 */
function slug(heading: string): string {
  return heading
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .toLowerCase()
    .replace(/[-\s]+/g, "-");
}

/** The ids of every heading of a page, code blocks skipped. */
function anchors(text: string): Set<string> {
  const ids = new Set<string>();
  let fenced = false;
  for (const line of text.split(/\r?\n/)) {
    if (/^\s*```/.test(line)) fenced = !fenced;
    if (fenced) continue;
    const heading = /^#{1,6}\s+(.+?)\s*#*\s*$/.exec(line);
    if (heading !== null) ids.add(slug(heading[1]));
  }
  return ids;
}

/** The site's configuration, where its address is set. */
const SITE_CONFIG = Object.values(
  import.meta.glob<string>("../../docs/zensical.toml", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];

test("the documentation's address is the one the site is built for", () => {
  const siteUrl = /^site_url\s*=\s*"([^"]*)"/m.exec(SITE_CONFIG ?? "")?.[1];
  // Found first, so the comparison below never holds over two blanks.
  expect(siteUrl, "docs/zensical.toml names no site_url").toBeDefined();
  expect(DOCS_URL).toBe(siteUrl);
});

test("the documentation's sources are found", () => {
  // Without this the two tests below would pass over an empty map.
  expect(PAGES.has("index.md")).toBe(true);
  expect(PAGES.has("help/index.md")).toBe(true);
});

test("a page is a folder of its own on the site", () => {
  expect(docsUrl({ page: "index.md" })).toBe(DOCS_URL);
  expect(docsUrl({ page: "help/index.md" })).toBe(`${DOCS_URL}help/`);
  expect(docsUrl({ page: "help/downloads.md" })).toBe(
    `${DOCS_URL}help/downloads/`,
  );
  expect(docsUrl({ page: "achievements/manage/create.md" })).toBe(
    `${DOCS_URL}achievements/manage/create/`,
  );
  // Only a whole `index.md` is a folder's own page.
  expect(docsUrl({ page: "songs/reindex.md" })).toBe(
    `${DOCS_URL}songs/reindex/`,
  );
  expect(docsUrl({ page: "help/downloads.md", anchor: "a-b" })).toBe(
    `${DOCS_URL}help/downloads/#a-b`,
  );
});

test("a heading's id is the slug the site writes", () => {
  // Headings of the site and the ids a `zensical build` gave them.
  expect(slug("The host link does not work any more")).toBe(
    "the-host-link-does-not-work-any-more",
  );
  expect(slug("Share a party, a score, or a singer's stats")).toBe(
    "share-a-party-a-score-or-a-singers-stats",
  );
  expect(slug("Pass your own options to yt-dlp")).toBe(
    "pass-your-own-options-to-yt-dlp",
  );
});

test("a release's page is its tag on the repository, the tag kept as given", () => {
  expect(releaseUrl("v2.0.0-beta.2")).toBe(
    "https://github.com/Yannis4444/Ultrastar-Wingman/releases/tag/v2.0.0-beta.2",
  );
  // Whatever the tag holds stays inside the path's one segment.
  expect(releaseUrl("v1.0.0/../../evil?x#y")).toBe(
    `${REPOSITORY_URL}/releases/tag/v1.0.0%2F..%2F..%2Fevil%3Fx%23y`,
  );
});

test.each(Object.entries(DOCS_LINKS))(
  "the documentation has the page %s links to",
  (_name, link) => {
    const text = PAGES.get(link.page);
    expect(text, `docs/user/${link.page} is gone`).toBeDefined();
    if (text !== undefined && "anchor" in link) {
      expect(anchors(text)).toContain(link.anchor);
    }
  },
);
