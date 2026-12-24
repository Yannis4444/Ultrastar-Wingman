import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { DownloadRead, MeRead, SongRead, UsdbSong } from "../api";
import { AS, meResponse, userRead } from "../test/auth";
import { FakeSocket } from "../test/fakeSocket";
import Usdb from "./Usdb";

// Same seam as Songs.test.tsx: the real TanStack wiring runs, only the transport
// is faked, so a changed endpoint shape breaks the test instead of hiding.
const {
  usdbStatus,
  usdbSearch,
  listDownloads,
  createDownload,
  dismissDownload,
  dismissFinishedDownloads,
  updateSetting,
  listSettings,
  usdxStatus,
  listSongs,
  getMe,
  listFavorites,
  listWishlist,
  listPlaylists,
  listSongScores,
} = vi.hoisted(() => ({
  usdbStatus: vi.fn(),
  usdbSearch: vi.fn(),
  listDownloads: vi.fn(),
  createDownload: vi.fn(),
  dismissDownload: vi.fn(),
  dismissFinishedDownloads: vi.fn(),
  updateSetting: vi.fn(),
  listSettings: vi.fn(),
  usdxStatus: vi.fn(),
  listSongs: vi.fn(),
  getMe: vi.fn(),
  listFavorites: vi.fn(),
  listWishlist: vi.fn(),
  listPlaylists: vi.fn(),
  listSongScores: vi.fn(),
}));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  usdbStatus,
  usdbSearch,
  listDownloads,
  createDownload,
  dismissDownload,
  dismissFinishedDownloads,
  updateSetting,
  listSettings,
  usdxStatus,
  listSongs,
  getMe,
  listFavorites,
  listWishlist,
  listPlaylists,
  listSongScores,
}));

/** What the trusted role holds: enough for every control on this page. */
const TRUSTED = [
  "songs.view",
  "usdb.search",
  "downloads.view",
  "downloads.manage",
  "settings.manage",
  "wishlist.view",
  "playlists.view",
  "stats.view",
];

function localSong(overrides: Partial<SongRead> = {}): SongRead {
  return {
    id: "usdb:1234",
    source: "usdb",
    title: "Dancing Queen",
    artist: "ABBA",
    duration_seconds: 231,
    has_video: true,
    is_duet: false,
    created_at: "2026-01-01T12:00:00Z",
    language: "English",
    genre: "Pop",
    year: 1976,
    edition: "SingStar",
    creator: "someone",
    ...overrides,
  };
}

function usdbSong(overrides: Partial<UsdbSong> = {}): UsdbSong {
  return {
    usdb_id: 1234,
    artist: "ABBA",
    title: "Dancing Queen",
    edition: "SingStar",
    language: "English",
    golden: true,
    rating: 3.5,
    downloaded: false,
    ...overrides,
  };
}

function download(overrides: Partial<DownloadRead> = {}): DownloadRead {
  return {
    id: 7,
    source: "usdb",
    source_song_id: "1234",
    title: "Dancing Queen",
    artist: "ABBA",
    status: "running",
    progress: 42.4,
    step: "downloading the video",
    error: null,
    song_id: null,
    // What the backend says about a row this run produced; an older one carries
    // `current_session: false` and only shows with the filter off.
    current_session: true,
    dismissed_at: null,
    created_at: "2026-08-23T10:00:00Z",
    updated_at: "2026-08-23T10:00:05Z",
    ...overrides,
  };
}

function renderUsdb(capabilities = TRUSTED, me: Partial<MeRead> = {}) {
  getMe.mockResolvedValue(meResponse(capabilities, me));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      {/* The page header's back link and nothing else needs a router. */}
      <MemoryRouter>
        <Usdb />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  FakeSocket.last = undefined;
  vi.stubGlobal("WebSocket", FakeSocket);
  // jsdom has no layout; the page's scroll reset would log "Not implemented".
  vi.stubGlobal("scrollTo", vi.fn());
  for (const mock of [
    usdbStatus,
    usdbSearch,
    listDownloads,
    createDownload,
    dismissDownload,
    dismissFinishedDownloads,
    updateSetting,
    usdxStatus,
    listSongs,
    getMe,
    listFavorites,
    listWishlist,
    listPlaylists,
    listSongScores,
  ]) {
    mock.mockReset();
  }
  usdbStatus.mockResolvedValue({ data: { logged_in: true, error: null } });
  usdxStatus.mockResolvedValue({
    data: { configured: false, problems: [], bundled: false, usdx_dir: null },
  });
  usdbSearch.mockResolvedValue({
    data: { results: [usdbSong()], page: 1, pages: 3 },
  });
  listDownloads.mockResolvedValue({ data: { downloads: [] } });
  // The library is empty unless a test puts the song into it.
  listSongs.mockResolvedValue({ data: { songs: [] } });
  listFavorites.mockResolvedValue({ data: { song_ids: [] } });
  listWishlist.mockResolvedValue({ data: { wishes: [] } });
  listPlaylists.mockResolvedValue({ data: { playlists: [] } });
  listSongScores.mockResolvedValue({ data: { scores: [] } });
});

afterEach(() => vi.unstubAllGlobals());

test("search results show the USDB metadata and a download button", async () => {
  usdbSearch.mockResolvedValue({
    data: {
      results: [
        usdbSong(),
        usdbSong({
          usdb_id: 5,
          artist: "Toto",
          title: "Africa",
          edition: null,
          language: null,
          golden: false,
          rating: null,
        }),
      ],
      page: 1,
      pages: 3,
    },
  });
  renderUsdb();

  expect(await screen.findByText("Dancing Queen")).toBeInTheDocument();
  expect(screen.getByText("Africa")).toBeInTheDocument();
  // Language on the sub-line; the edition survives only in its tooltip.
  expect(screen.getByText("ABBA · English")).toBeInTheDocument();
  expect(screen.getByTitle("SingStar · English")).toBeInTheDocument();
  expect(screen.queryByText("GOLDEN")).toBeNull();
  expect(screen.getByLabelText("Rated 3.5 of 5")).toBeInTheDocument();
  expect(screen.getByText("1 / 3")).toBeInTheDocument();
  expect(screen.getByText("2 results")).toBeInTheDocument();
  expect(
    screen.getByRole("button", { name: "Download ABBA – Dancing Queen" }),
  ).toBeInTheDocument();
});

test("the page is a sub-view of Songs with the downloads button in its header", async () => {
  renderUsdb();

  const header = (await screen.findByRole("heading", { name: "USDB" }))
    .parentElement as HTMLElement;
  expect(within(header).getByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    "/songs",
  );
  expect(
    await within(header).findByRole("button", { name: "Downloads" }),
  ).toBeInTheDocument();
});

test("every result shows the cover USDB serves, proxied by the backend", async () => {
  renderUsdb();
  await screen.findByText("Dancing Queen");

  const cover = document.querySelector("img.song-cover") as HTMLImageElement;
  expect(cover).not.toBeNull();
  expect(cover.getAttribute("src")).toBe(
    "/api/v1/sources/usdb/songs/1234/cover",
  );
  // Only what is on screen is fetched; a page of 100 results is not 100
  // requests to USDB up front.
  expect(cover.getAttribute("loading")).toBe("lazy");

  // USDB has no cover for every song, and says so with a 404.
  fireEvent.error(cover);
  expect(await screen.findByText("A")).toBeInTheDocument();
  expect(document.querySelector("img.song-cover")).toBeNull();
});

test("submitting the form searches for the entered artist and title", async () => {
  renderUsdb();
  await screen.findByText("Dancing Queen");

  fireEvent.change(screen.getByLabelText("Artist"), {
    target: { value: "Toto" },
  });
  fireEvent.change(screen.getByLabelText("Title"), {
    target: { value: "Africa" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));

  await waitFor(() =>
    expect(usdbSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        query: {
          artist: "Toto",
          title: "Africa",
          order: "rating",
          ud: "desc",
          limit: 30,
          page: 1,
        },
      }),
    ),
  );
});

test("the extra filters change the order and the page size right away", async () => {
  renderUsdb();
  await screen.findByText("Dancing Queen");

  fireEvent.change(screen.getByLabelText("Artist"), {
    target: { value: "Toto" },
  });
  // Collapsed by default; the fields are in the DOM either way.
  fireEvent.change(screen.getByLabelText("Sort by"), {
    target: { value: "title-asc" },
  });

  // No second click on Search: a filter behind a button the user has to find
  // again is a filter nobody uses.
  await waitFor(() =>
    expect(usdbSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({
          artist: "Toto",
          order: "title",
          ud: "asc",
          page: 1,
        }),
      }),
    ),
  );

  fireEvent.change(screen.getByLabelText("Results per page"), {
    target: { value: "100" },
  });
  await waitFor(() =>
    expect(usdbSearch).toHaveBeenLastCalledWith(
      expect.objectContaining({
        query: expect.objectContaining({ limit: 100, page: 1 }),
      }),
    ),
  );
});

test("paging past the last page keeps a way back", async () => {
  // No page count: USDB does not always render a paginator.
  usdbSearch.mockResolvedValue({
    data: { results: [usdbSong()], page: 1, pages: null },
  });
  renderUsdb();

  await screen.findByText("Page 1");
  usdbSearch.mockResolvedValue({ data: { results: [], page: 2, pages: null } });
  fireEvent.click(screen.getByRole("button", { name: "Next" }));

  expect(await screen.findByText("No more results.")).toBeInTheDocument();
  expect(await screen.findByText("Page 2")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Next" })).toBeDisabled();

  usdbSearch.mockResolvedValue({
    data: { results: [usdbSong()], page: 1, pages: null },
  });
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  expect(await screen.findByText("Dancing Queen")).toBeInTheDocument();
});

test("a result that is downloading shows its state and offers nothing to click", async () => {
  // `downloaded` is set for a queued download too, and there is no local song
  // behind it yet — so the row must stay inert.
  usdbSearch.mockResolvedValue({
    data: { results: [usdbSong({ downloaded: true })], page: 1, pages: 1 },
  });
  renderUsdb();

  expect(await screen.findByTitle("In the library")).toBeInTheDocument();
  // Only the header's downloads button is left — no per-row download button.
  expect(screen.queryByRole("button", { name: /Dancing Queen/ })).toBeNull();
});

test("a result that is in the library opens the song details", async () => {
  usdbSearch.mockResolvedValue({
    data: { results: [usdbSong({ downloaded: true })], page: 1, pages: 1 },
  });
  listSongs.mockResolvedValue({ data: { songs: [localSong()] } });
  renderUsdb();

  const row = await screen.findByRole("button", {
    name: "Details for ABBA – Dancing Queen",
  });
  fireEvent.click(row);

  // The standard song modal, not a USDB-only view.
  const dialog = await screen.findByRole("dialog", { name: "Dancing Queen" });
  expect(within(dialog).getByText("ABBA")).toBeInTheDocument();
  // The modal's own action bar, which every reader gets.
  expect(
    within(dialog).getByRole("button", { name: "Open in a streaming service" }),
  ).toBeInTheDocument();
});

test("clicking download posts it and a progress event turns it into a badge", async () => {
  createDownload.mockResolvedValue({
    data: download({ status: "queued", progress: null, step: null }),
  });
  renderUsdb();

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Download ABBA – Dancing Queen",
    }),
  );

  await waitFor(() =>
    expect(createDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { source: "usdb", source_song_id: "1234", force: false },
      }),
    ),
  );

  FakeSocket.deliver({
    event: "download.updated",
    download: download({ status: "queued", progress: null, step: null }),
  });
  expect(
    await screen.findByLabelText("Queued: ABBA – Dancing Queen"),
  ).toBeInTheDocument();

  FakeSocket.deliver({ event: "download.updated", download: download() });

  // The state icon in the result row, and the modal's step line and bar.
  const state = await screen.findByLabelText(
    "Downloading ABBA – Dancing Queen, 42%",
  );
  // The row's ring draws the same percentage the panel writes out — not the
  // spinner it falls back to while nothing measurable is happening.
  const ring = state.querySelector("svg");
  expect(ring).not.toHaveClass("usdb-ring-indeterminate");
  expect(ring?.style.getPropertyValue("--p")).toBe("0.424");
  fireEvent.click(screen.getByRole("button", { name: "Downloads: 1 running" }));
  expect(screen.getByText("downloading the video · 42%")).toBeInTheDocument();
  expect(
    screen.getByRole("progressbar", {
      name: "Progress of Dancing Queen by ABBA",
    }),
  ).toHaveValue(42.4);
  expect(screen.queryByRole("button", { name: /Dancing Queen/ })).toBeNull();

  FakeSocket.deliver({
    event: "download.updated",
    download: download({
      status: "finished",
      progress: 100,
      song_id: "usdb:1234",
    }),
  });
  expect(await screen.findByTitle("In the library")).toBeInTheDocument();
});

test("the downloads modal shows a failure and retries it with force", async () => {
  listDownloads.mockResolvedValue({
    data: {
      downloads: [
        download({
          status: "failed",
          progress: null,
          step: null,
          error: "interrupted by restart",
        }),
      ],
    },
  });
  createDownload.mockResolvedValue({ data: download({ status: "queued" }) });
  renderUsdb();

  fireEvent.click(
    await screen.findByRole("button", { name: "Downloads: 1 failed" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "Downloads" });
  // The reason in the summary, the raw dump behind the disclosure — the
  // message has no colon to strip, so it appears in both.
  expect(
    within(dialog).getAllByText("interrupted by restart").length,
  ).toBeGreaterThan(0);
  // Not yt-dlp's failure: the download help has nothing to say about it.
  expect(
    within(dialog).queryByRole("link", { name: "Help with failed downloads" }),
  ).toBeNull();

  fireEvent.click(
    within(dialog).getByRole("button", {
      name: "Try again: Dancing Queen by ABBA",
    }),
  );

  await waitFor(() =>
    expect(createDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { source: "usdb", source_song_id: "1234", force: true },
      }),
    ),
  );
});

test("a failed row explains itself and retries with force", async () => {
  listDownloads.mockResolvedValue({
    data: {
      downloads: [
        download({
          status: "failed",
          progress: null,
          step: null,
          error: "ffmpeg failed with exit code 1: libavcodec 61 banner…",
        }),
      ],
    },
  });
  createDownload.mockResolvedValue({ data: download({ status: "queued" }) });
  renderUsdb();

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Download of ABBA – Dancing Queen failed, show the error",
    }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Download failed",
  });
  // Only the first clause: the ffmpeg banner after the colon stays out.
  expect(
    within(dialog).getByText(
      '"Dancing Queen" by ABBA could not be downloaded. ffmpeg failed with exit code 1',
    ),
  ).toBeInTheDocument();
  expect(
    within(dialog).queryByRole("link", { name: "Help with failed downloads" }),
  ).toBeNull();

  // The retry forces — the failed attempt may have left a broken copy behind,
  // which `already_downloaded` would otherwise block.
  fireEvent.click(within(dialog).getByRole("button", { name: "Try again" }));
  await waitFor(() =>
    expect(createDownload).toHaveBeenCalledWith(
      expect.objectContaining({
        body: { source: "usdb", source_song_id: "1234", force: true },
      }),
    ),
  );
});

const YTDLP_FAILURE =
  "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Sign in to confirm your age";
const HELP_URL =
  "https://yannis4444.github.io/Ultrastar-Wingman/help/downloads/#a-download-fails";

test("a yt-dlp failure in the panel links to the download help", async () => {
  listDownloads.mockResolvedValue({
    data: {
      downloads: [
        download({
          status: "failed",
          progress: null,
          step: null,
          error: YTDLP_FAILURE,
        }),
      ],
    },
  });
  renderUsdb();

  fireEvent.click(
    await screen.findByRole("button", { name: "Downloads: 1 failed" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "Downloads" });
  const help = within(dialog).getByRole("link", {
    name: "Help with failed downloads",
  });
  expect(help).toHaveAttribute("href", HELP_URL);
  expect(help).toHaveAttribute("target", "_blank");
  // Outside the summary, whose tap unfolds the full reason.
  expect(help.closest("summary")).toBeNull();
  // The row's one line is what yt-dlp said; the whole reason unfolds under it.
  const summary = within(dialog).getByText(
    "yt-dlp: Sign in to confirm your age",
  );
  expect(summary.tagName).toBe("SUMMARY");
  expect(summary.parentElement?.querySelector("pre")).toHaveTextContent(
    YTDLP_FAILURE,
  );
});

test("a yt-dlp failure's dialog links to the download help", async () => {
  listDownloads.mockResolvedValue({
    data: {
      downloads: [
        download({
          status: "failed",
          progress: null,
          step: null,
          error: YTDLP_FAILURE,
        }),
      ],
    },
  });
  renderUsdb();

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Download of ABBA – Dancing Queen failed, show the error",
    }),
  );
  const dialog = await screen.findByRole("dialog", {
    name: "Download failed",
  });
  // What yt-dlp said, not the exit code alone.
  expect(
    within(dialog).getByText(/yt-dlp: Sign in to confirm your age$/),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByRole("link", { name: "Help with failed downloads" }),
  ).toHaveAttribute("href", HELP_URL);
});

const COOKIES_LINK = { name: "Open the Browser cookies setting" };

/** Opens the panel and the row's dialog in turn, both over one failure. */
async function failureSurfaces(error: string, capabilities: string[]) {
  listDownloads.mockResolvedValue({
    data: {
      downloads: [
        download({ status: "failed", progress: null, step: null, error }),
      ],
    },
  });
  renderUsdb(capabilities);
  fireEvent.click(
    await screen.findByRole("button", { name: "Downloads: 1 failed" }),
  );
  fireEvent.click(
    await screen.findByRole("button", {
      name: "Download of ABBA – Dancing Queen failed, show the error",
    }),
  );
  return [
    await screen.findByRole("dialog", { name: "Downloads" }),
    await screen.findByRole("dialog", { name: "Download failed" }),
  ];
}

test("a video that wants a login leads to the Browser cookies setting", async () => {
  for (const dialog of await failureSurfaces(YTDLP_FAILURE, TRUSTED)) {
    const note = within(dialog).getByText(
      "This video needs a login, and a browser's cookies usually provide it.",
    );
    expect(note.closest("summary")).toBeNull();
    expect(within(dialog).getByRole("link", COOKIES_LINK)).toHaveAttribute(
      "href",
      "/settings#downloads.cookies_from_browser",
    );
    // The help stays, beside it.
    expect(
      within(dialog).getByRole("link", { name: "Help with failed downloads" }),
    ).toHaveAttribute("href", HELP_URL);
  }
});

const NO_FOLDER =
  "no_songs_directory — set the songs folder in the settings first";
const FOLDER_LINK = { name: "Open the songs folder setting" };

function songsFolder(value: string) {
  listSettings.mockResolvedValue({
    data: [{ key: "songs.directory", value }],
  });
}

test("a download without a songs folder leads to that setting, and offers no retry", async () => {
  songsFolder("");
  for (const dialog of await failureSurfaces(NO_FOLDER, [
    ...TRUSTED,
    "settings.view",
  ])) {
    expect(
      within(dialog).getByText(
        /Wingman does not know where to put songs\. Set the songs folder in the settings\.$/,
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("link", FOLDER_LINK)).toHaveAttribute(
      "href",
      "/settings#songs.directory",
    );
    expect(
      within(dialog).queryByRole("button", { name: /^Try again/ }),
    ).toBeNull();
  }
});

test("the retry is back once the songs folder is set", async () => {
  songsFolder("D:\\Songs");
  for (const dialog of await failureSurfaces(NO_FOLDER, [
    ...TRUSTED,
    "settings.view",
  ]))
    expect(
      await within(dialog).findByRole("button", { name: /^Try again/ }),
    ).toBeInTheDocument();
});

test("without the right to change settings a missing songs folder is the host's", async () => {
  for (const dialog of await failureSurfaces(
    NO_FOLDER,
    TRUSTED.filter((capability) => capability !== "settings.manage"),
  )) {
    expect(
      within(dialog).getByText(/The songs folder is not set\. Ask the host\.$/),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole("link", FOLDER_LINK)).toBeNull();
    expect(
      within(dialog).queryByRole("button", { name: /^Try again/ }),
    ).toBeNull();
  }
});

const HELPER = TRUSTED.filter((capability) => capability !== "settings.manage");
const TRY_AGAIN = { name: /^Try again/ };

test("a folder that was set since is not asked for any more", async () => {
  songsFolder("D:\\Songs");
  for (const dialog of await failureSurfaces(NO_FOLDER, [
    ...TRUSTED,
    "settings.view",
  ])) {
    expect(
      await within(dialog).findByText(/The songs folder was not set\.$/),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole("link", FOLDER_LINK)).toBeNull();
  }
});

test.each([
  [
    "a guest",
    {},
    /^Searching and downloading songs needs access the host has to grant\. Log in/,
  ],
  [
    "an account",
    { user: userRead() },
    "You may not search USDB or download songs. Ask the host for access.",
  ],
])("%s without the right is told what helps them", async (_, me, sentence) => {
  renderUsdb(["songs.view"], me);

  expect(await screen.findByText(sentence)).toBeInTheDocument();
});

test("a helper's retry comes back the moment the host sets the songs folder", async () => {
  const surfaces = await failureSurfaces(NO_FOLDER, HELPER);

  // An emptied folder is announced the same way, and is still none.
  const asked = usdxStatus.mock.calls.length;
  FakeSocket.deliver({
    event: "setting.changed",
    key: "songs.directory",
    value: null,
  });
  await waitFor(() =>
    expect(usdxStatus.mock.calls.length).toBeGreaterThan(asked),
  );
  await act(async () => undefined);
  for (const dialog of surfaces)
    expect(within(dialog).queryByRole("button", TRY_AGAIN)).toBeNull();

  // The event never says what was set: the status does.
  usdxStatus.mockResolvedValue({
    data: { configured: true, problems: [], bundled: false, usdx_dir: null },
  });
  FakeSocket.deliver({
    event: "setting.changed",
    key: "songs.directory",
    value: null,
  });

  // Looked up again: with a retry the failure is another dialog.
  for (const name of ["Downloads", "Download failed"])
    await waitFor(() =>
      expect(
        within(screen.getByRole("dialog", { name })).getByRole(
          "button",
          TRY_AGAIN,
        ),
      ).toBeInTheDocument(),
    );
});

test("the retry of a reader who sees the settings comes back with the folder too", async () => {
  songsFolder("");
  const surfaces = await failureSurfaces(NO_FOLDER, [
    ...HELPER,
    "settings.view",
  ]);
  for (const dialog of surfaces)
    expect(within(dialog).queryByRole("button", TRY_AGAIN)).toBeNull();

  songsFolder("D:\\Songs");
  FakeSocket.deliver({
    event: "setting.changed",
    key: "songs.directory",
    value: null,
  });

  for (const name of ["Downloads", "Download failed"])
    await waitFor(() =>
      expect(
        within(screen.getByRole("dialog", { name })).getByRole(
          "button",
          TRY_AGAIN,
        ),
      ).toBeInTheDocument(),
    );
});

test("a helper who opens the page after the repair has the retry", async () => {
  usdxStatus.mockResolvedValue({
    data: { configured: true, problems: [], bundled: false, usdx_dir: null },
  });

  for (const dialog of await failureSurfaces(NO_FOLDER, HELPER))
    expect(
      await within(dialog).findByRole("button", TRY_AGAIN),
    ).toBeInTheDocument();
});

test("a helper's retry comes back once the host has put the login right", async () => {
  usdbStatus.mockResolvedValue({
    data: { logged_in: false, error: "invalid_credentials" },
  });
  listDownloads.mockResolvedValue({
    data: {
      downloads: [
        download({
          status: "failed",
          progress: null,
          step: null,
          error: "invalid_credentials — USDB rejected the configured account",
        }),
      ],
    },
  });
  renderUsdb(HELPER);
  fireEvent.click(
    await screen.findByRole("button", { name: "Downloads: 1 failed" }),
  );
  const panel = await screen.findByRole("dialog", { name: "Downloads" });
  expect(within(panel).queryByRole("button", TRY_AGAIN)).toBeNull();

  usdbStatus.mockResolvedValue({ data: { logged_in: true, error: null } });
  FakeSocket.deliver({
    event: "setting.changed",
    key: "usdb.password",
    value: null,
  });

  expect(
    await within(panel).findByRole("button", TRY_AGAIN),
  ).toBeInTheDocument();
});

test("a download that fails on the login brings the login card", async () => {
  renderUsdb();
  await screen.findByText("Dancing Queen");
  expect(screen.queryByLabelText("USDB password")).toBeNull();

  usdbStatus.mockResolvedValue({
    data: { logged_in: false, error: "invalid_credentials" },
  });
  FakeSocket.deliver({
    event: "download.updated",
    download: download({
      status: "failed",
      progress: null,
      step: null,
      error: "invalid_credentials — USDB rejected the configured account",
    }),
  });

  expect(await screen.findByLabelText("USDB password")).toBeInTheDocument();
  expect(
    screen.getByText("USDB rejected those credentials."),
  ).toBeInTheDocument();
});

test("a song USDB cannot give is explained, with nothing to try again", async () => {
  const [panel, dialog] = await failureSurfaces(
    "no_video — the USDB entry names no YouTube video",
    TRUSTED,
  );
  expect(within(panel).queryByRole("button", { name: /^Retry/ })).toBeNull();
  expect(
    within(dialog).queryByRole("button", { name: "Try again" }),
  ).toBeNull();
  fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
  expect(screen.queryByRole("dialog", { name: "Download failed" })).toBeNull();
});

test("without the right to change settings the line sends to the host", async () => {
  for (const dialog of await failureSurfaces(
    YTDLP_FAILURE,
    TRUSTED.filter((capability) => capability !== "settings.manage"),
  )) {
    expect(
      within(dialog).getByText(
        "This video needs a login, and a browser's cookies usually provide it. Ask the host.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole("link", COOKIES_LINK)).toBeNull();
  }
});

test("a browser yt-dlp cannot read says what works instead", async () => {
  for (const dialog of await failureSurfaces(
    "yt-dlp failed with exit code 1: ERROR: Could not copy Chrome cookie database. See https://github.com/yt-dlp/yt-dlp/issues/7271 for more info",
    TRUSTED,
  )) {
    expect(
      within(dialog).getByText(
        "yt-dlp could not read the browser's cookies. On Windows, close the browser and try again, or use Firefox.",
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole("link", COOKIES_LINK)).toBeInTheDocument();
  }
});

test("a reader who may not download is offered no second try, in either place", async () => {
  for (const dialog of await failureSurfaces(
    "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Video unavailable",
    ["songs.view", "usdb.search", "downloads.view"],
  )) {
    expect(
      within(dialog).getByText(/yt-dlp: Video unavailable$/),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole("button", TRY_AGAIN)).toBeNull();
  }
});

test("a yt-dlp failure without cookies in it gets the help alone", async () => {
  for (const dialog of await failureSurfaces(
    "yt-dlp failed with exit code 1: ERROR: [youtube] abc: Video unavailable",
    TRUSTED,
  )) {
    expect(within(dialog).queryByRole("link", COOKIES_LINK)).toBeNull();
    expect(within(dialog).queryByText(/cookies/)).toBeNull();
    expect(
      within(dialog).getByRole("link", { name: "Help with failed downloads" }),
    ).toBeInTheDocument();
  }
});

test("the downloads live behind the header button, not on the page", async () => {
  listDownloads.mockResolvedValue({ data: { downloads: [download()] } });
  renderUsdb();

  const button = await screen.findByRole("button", {
    name: "Downloads: 1 running",
  });
  expect(screen.queryByText("downloading the video · 42%")).toBeNull();

  fireEvent.click(button);
  expect(
    await screen.findByText("downloading the video · 42%"),
  ).toBeInTheDocument();
});

test("the panel shows this run and keeps the older history one click away", async () => {
  listDownloads.mockResolvedValue({
    data: {
      downloads: [
        download({
          id: 9,
          artist: "Toto",
          title: "Africa",
          status: "finished",
          song_id: "usdb:5",
        }),
        download({
          id: 3,
          title: "Waterloo",
          status: "failed",
          progress: null,
          step: null,
          error: "no_video — the song has no video link",
          current_session: false,
        }),
      ],
    },
  });
  renderUsdb();

  // A failure from an earlier run is history: it must not keep the header
  // button alerting for ever, which is what it used to do.
  const button = await screen.findByRole("button", { name: "Downloads" });
  fireEvent.click(button);

  const dialog = await screen.findByRole("dialog", { name: "Downloads" });
  expect(within(dialog).getByText("Africa by Toto")).toBeInTheDocument();
  expect(within(dialog).queryByText("Waterloo by ABBA")).toBeNull();

  // Hidden, not gone.
  fireEvent.click(within(dialog).getByLabelText("Since Wingman started"));
  expect(within(dialog).getByText("Waterloo by ABBA")).toBeInTheDocument();
});

test("dismissing a failed download takes it off the panel", async () => {
  const failed = download({
    status: "failed",
    progress: null,
    step: null,
    error: "no_video — the song has no video link",
  });
  listDownloads.mockResolvedValue({ data: { downloads: [failed] } });
  dismissDownload.mockResolvedValue({
    data: { ...failed, dismissed_at: "2026-08-23T10:05:00Z" },
  });
  renderUsdb();

  fireEvent.click(
    await screen.findByRole("button", { name: "Downloads: 1 failed" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "Downloads" });
  fireEvent.click(
    within(dialog).getByRole("button", {
      name: "Dismiss Dancing Queen by ABBA",
    }),
  );

  await waitFor(() =>
    expect(dismissDownload).toHaveBeenCalledWith(
      expect.objectContaining({ path: { download_id: 7 } }),
    ),
  );
  expect(
    await within(dialog).findByText("Nothing downloaded yet."),
  ).toBeInTheDocument();
  // And the alert on the header button goes with it.
  expect(screen.getByRole("button", { name: "Downloads" })).toBeInTheDocument();
});

test("clearing the finished downloads leaves the failures alone", async () => {
  const done = download({
    id: 9,
    artist: "Toto",
    title: "Africa",
    status: "finished",
    song_id: "usdb:5",
  });
  const failed = download({
    status: "failed",
    progress: null,
    step: null,
    error: "no_video — the song has no video link",
  });
  listDownloads.mockResolvedValue({ data: { downloads: [failed, done] } });
  dismissFinishedDownloads.mockResolvedValue({
    data: { downloads: [{ ...done, dismissed_at: "2026-08-23T10:05:00Z" }] },
  });
  renderUsdb();

  fireEvent.click(
    await screen.findByRole("button", { name: "Downloads: 1 failed" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "Downloads" });
  fireEvent.click(
    within(dialog).getByRole("button", { name: "Clear finished" }),
  );

  await waitFor(() =>
    expect(within(dialog).queryByText("Africa by Toto")).toBeNull(),
  );
  expect(within(dialog).getByText("Dancing Queen by ABBA")).toBeInTheDocument();
});

test("a dismiss the backend refuses is reported inside the panel", async () => {
  const failed = download({
    status: "failed",
    progress: null,
    step: null,
    error: "no_video — the song has no video link",
  });
  listDownloads.mockResolvedValue({ data: { downloads: [failed] } });
  // Retention dropped it between the last refetch and the click.
  dismissDownload.mockRejectedValue({ detail: "unknown_download" });
  renderUsdb();

  fireEvent.click(
    await screen.findByRole("button", { name: "Downloads: 1 failed" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "Downloads" });
  fireEvent.click(
    within(dialog).getByRole("button", {
      name: "Dismiss Dancing Queen by ABBA",
    }),
  );

  // In the panel, not on the page behind the backdrop, where nobody would see it.
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Could not dismiss the download.",
  );
  expect(within(dialog).getByText("Dancing Queen by ABBA")).toBeInTheDocument();
});

test("without the right to manage downloads the panel only reports", async () => {
  listDownloads.mockResolvedValue({
    data: {
      downloads: [
        download({ status: "finished", song_id: "usdb:1234" }),
        download({
          id: 8,
          artist: "Toto",
          title: "Africa",
          status: "failed",
          progress: null,
          step: null,
          error: "no_video — the song has no video link",
        }),
      ],
    },
  });
  renderUsdb(TRUSTED.filter((one) => one !== "downloads.manage"));

  fireEvent.click(
    await screen.findByRole("button", { name: "Downloads: 1 failed" }),
  );
  const dialog = await screen.findByRole("dialog", { name: "Downloads" });
  expect(within(dialog).getByText("Dancing Queen by ABBA")).toBeInTheDocument();
  expect(within(dialog).queryByRole("button", { name: /^Dismiss/ })).toBeNull();
  expect(
    within(dialog).queryByRole("button", { name: "Clear finished" }),
  ).toBeNull();
  // Retry queues a new download, which is `downloads.manage` too: offering it
  // here would only ever produce a 403.
  expect(within(dialog).queryByRole("button", { name: /^Retry/ })).toBeNull();
  // The failure still reports itself — summary and raw dump — it just cannot be
  // acted on.
  expect(within(dialog).getByText("Africa by Toto")).toBeInTheDocument();
  expect(
    within(dialog).getByText(/The USDB entry names no YouTube video/),
  ).toBeInTheDocument();
  expect(
    within(dialog).getByText("no_video — the song has no video link"),
  ).toBeInTheDocument();
});

test("a download that is already queued is reported", async () => {
  createDownload.mockRejectedValue({ detail: "already_queued" });
  renderUsdb();

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Download ABBA – Dancing Queen",
    }),
  );

  expect(
    await screen.findByText("That song is already in the download queue."),
  ).toBeInTheDocument();
});

test("without a login the credentials form replaces the search", async () => {
  usdbStatus.mockResolvedValue({
    data: { logged_in: false, error: "no_credentials" },
  });
  renderUsdb();

  expect(
    await screen.findByText("Wingman has no USDB account yet."),
  ).toBeInTheDocument();
  // Where that account comes from, for a host who never heard of USDB.
  // The link ends in a word joiner, which keeps its glyph on the last word's
  // line; it is no part of what the sentence says.
  expect(
    screen
      .getByText(/Create a free account on/)
      .textContent?.replace("\u2060", ""),
  ).toBe("Create a free account on usdb.animux.de, then log in here.");
  expect(screen.getByRole("link", { name: "usdb.animux.de" })).toHaveAttribute(
    "href",
    "https://usdb.animux.de/",
  );
  expect(screen.getByRole("button", { name: "Search" })).toBeDisabled();
  // Nothing is asked of USDB while the login is missing.
  expect(usdbSearch).not.toHaveBeenCalled();
});

test.each([
  ["no_credentials", "Wingman has no USDB account yet. Ask the host."],
  ["invalid_credentials", "USDB rejected the login. Ask the host."],
  ["login_failed", "The USDB login failed. Ask the host."],
  ["unreachable", "USDB could not be reached."],
])(
  "a guest cannot log Wingman in to USDB, so %s sends them to the host",
  async (error, sentence) => {
    usdbStatus.mockResolvedValue({ data: { logged_in: false, error } });
    renderUsdb(HELPER, AS.guest);

    expect(await screen.findByRole("alert")).toHaveTextContent(
      new RegExp(`^${sentence}$`),
    );
    expect(screen.queryByText(/^Log in to USDB/)).toBeNull();
    expect(screen.queryByLabelText("USDB password")).toBeNull();
  },
);

test("saving credentials patches both settings and rechecks the status", async () => {
  usdbStatus.mockResolvedValue({
    data: { logged_in: false, error: "invalid_credentials" },
  });
  updateSetting.mockImplementation(async () => ({ data: {} }));
  renderUsdb();

  await screen.findByText("USDB rejected those credentials.");
  fireEvent.change(screen.getByLabelText("USDB username"), {
    target: { value: "singer" },
  });
  fireEvent.change(screen.getByLabelText("USDB password"), {
    target: { value: "s3cret" },
  });

  usdbStatus.mockResolvedValue({ data: { logged_in: true, error: null } });
  fireEvent.click(screen.getByRole("button", { name: "Log in" }));

  await waitFor(() =>
    expect(updateSetting).toHaveBeenCalledWith(
      expect.objectContaining({
        path: { key: "usdb.username" },
        body: { value: "singer" },
      }),
    ),
  );
  expect(updateSetting).toHaveBeenCalledWith(
    expect.objectContaining({
      path: { key: "usdb.password" },
      body: { value: "s3cret" },
    }),
  );
  expect(usdbStatus).toHaveBeenCalledWith(
    expect.objectContaining({ query: { refresh: true } }),
  );

  // The refreshed verdict unlocks the search — results are the proof.
  expect(await screen.findByText("Dancing Queen")).toBeInTheDocument();
});

test("an unreachable USDB is reported instead of results", async () => {
  usdbSearch.mockRejectedValue({ detail: "unreachable" });
  renderUsdb();

  expect(
    await screen.findByText("USDB could not be reached."),
  ).toBeInTheDocument();
});

test("downloads that could not be loaded are not an empty history", async () => {
  listDownloads.mockRejectedValue(new TypeError("Failed to fetch"));
  renderUsdb();
  await waitFor(() => expect(listDownloads).toHaveBeenCalled());

  fireEvent.click(await screen.findByRole("button", { name: "Downloads" }));

  const dialog = await screen.findByRole("dialog", { name: "Downloads" });
  expect(await within(dialog).findByRole("alert")).toHaveTextContent(
    "Could not load the downloads.",
  );
  expect(within(dialog).queryByText("Nothing downloaded yet.")).toBeNull();
});

test("nothing is said about the USDB login before it has been checked", async () => {
  let answer: (status: unknown) => void = () => {};
  usdbStatus.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  renderUsdb();

  await screen.findByRole("region", { name: "Search results" });
  expect(
    screen.queryByText("Log in to USDB to search it."),
  ).not.toBeInTheDocument();

  answer({ data: { logged_in: false, error: "no_credentials" } });
  expect(
    await screen.findByText("Log in to USDB to search it."),
  ).toBeInTheDocument();
});

test("the search waits until it is known who is reading", async () => {
  renderUsdb([]);

  expect(screen.queryByLabelText("Artist")).not.toBeInTheDocument();
  expect(
    await screen.findByText(/Searching and downloading songs needs access/),
  ).toBeInTheDocument();
  expect(usdbStatus).not.toHaveBeenCalled();
});
