import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { listKaraokeSlotsQueryKey } from "./api/@tanstack/react-query.gen";
import App from "./App";
import { meResponse, userRead } from "./test/auth";
import { FakeSocket } from "./test/fakeSocket";

// Home asks for the running song, the library, the wishlist and the version;
// this test only looks at the shell, so every one of them answers empty.
vi.mock("./api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./api/sdk.gen")>()),
  health: vi.fn(async () => ({
    data: { name: "Ultrastar Wingman", version: "0.0.0" },
  })),
  getCurrentSing: vi.fn(async () => ({ data: { sing: null } })),
  listKaraokeColors: vi.fn(async () => ({ data: { colors: [] } })),
  listSongs: vi.fn(async () => ({ data: { songs: [] } })),
  listWishlist: vi.fn(async () => ({ data: { wishes: [] } })),
  getMe: vi.fn(async () => ({
    data: {
      user: null,
      groups: [{ id: "guest", name: "Guest" }],
      is_admin: false,
      capabilities: [],
      is_host: false,
    },
  })),
  // The USDB page asks for these while /auth/me is still in flight.
  usdbStatus: vi.fn(async () => ({ data: { logged_in: false } })),
  listDownloads: vi.fn(async () => ({ data: { downloads: [] } })),
  listPlaylists: vi.fn(async () => ({ data: { playlists: [] } })),
}));

function renderApp(
  entry: string | { pathname: string; state?: unknown },
  client = new QueryClient(),
) {
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[entry]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", FakeSocket);
  // jsdom has no scrollTo; the USDB page calls it on page changes.
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

test("the app shell shows all four navigation tabs", () => {
  renderApp("/");

  for (const label of ["Home", "Songs", "Scores", "User"]) {
    expect(screen.getByRole("link", { name: label })).toBeInTheDocument();
  }
});

test("the user tab covers the settings page", () => {
  renderApp("/settings");

  expect(screen.getByRole("link", { name: "User" })).toHaveClass("active");
  expect(screen.getByRole("link", { name: "Home" })).not.toHaveClass("active");
});

test("a settings page nobody linked to is still the phone's own", async () => {
  renderApp("/settings");

  // The host view names its way back in the router state; a typed or shared URL
  // carries none, so the page keeps its own parent and its tab bar.
  expect(await screen.findByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    "/user",
  );
  expect(screen.getByRole("link", { name: "Home" })).toBeInTheDocument();
});

test("the songs tab covers the USDB explorer", () => {
  renderApp("/usdb");

  expect(screen.getByRole("link", { name: "Songs" })).toHaveClass("active");
});

test("the playlists view has a page of its own under the songs tab", async () => {
  renderApp("/songs/playlists");

  expect(
    await screen.findByRole("heading", { name: "Playlists" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Songs" })).toHaveClass("active");
});

test("the spinner has a page of its own under the home tab", () => {
  renderApp("/spinner");

  expect(
    screen.getByRole("heading", { name: "Random song" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Home" })).toHaveClass("active");
});

test("the host screen has no bottom navigation", () => {
  renderApp("/host");

  expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();
  expect(screen.getByText("Scan to join")).toBeInTheDocument();
});

test("the host's manage view is a host page, so it has no tab bar", () => {
  renderApp("/host/manage");

  expect(screen.getByRole("heading", { name: "Manage" })).toBeInTheDocument();
  expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();
});

test("a page somebody opens starts at the top of itself", async () => {
  // The browser keeps the scroll offset across a pushState navigation, so a row
  // at the foot of a long page used to open the next page already scrolled that
  // far down. Arriving is not a navigation, and nothing is moved on it.
  renderApp("/");
  expect(window.scrollTo).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("link", { name: "User" }));

  await waitFor(() => expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 }));
});

test("a page opened from the host view keeps the phone chrome away", async () => {
  renderApp({ pathname: "/settings", state: { back: "/host/manage" } });

  expect(await screen.findByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    "/host/manage",
  );
  expect(screen.queryByRole("link", { name: "Home" })).not.toBeInTheDocument();
});

test("the old permissions address lands on the groups page", async () => {
  renderApp("/user/permissions");

  expect(
    await screen.findByRole("heading", { name: "Permissions" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "User" })).toHaveClass("active");
});

test("a groups change makes every open page read who it is again", async () => {
  const { getMe } = await import("./api/sdk.gen");
  renderApp("/");
  await waitFor(() => expect(getMe).toHaveBeenCalled());
  const before = vi.mocked(getMe).mock.calls.length;

  // Somebody put this account in a group, or took it out of one.
  FakeSocket.deliver({ event: "groups.changed" });

  await waitFor(() =>
    expect(vi.mocked(getMe).mock.calls.length).toBeGreaterThan(before),
  );
});

test("new slot colors mark the slots out of date wherever they were read", async () => {
  const client = new QueryClient();
  const key = listKaraokeSlotsQueryKey();
  // Read by a picker that has been closed since.
  client.setQueryData(key, { slots: [], player_counts: [] });
  renderApp("/", client);
  const outdated = () => client.getQueryState(key)?.isInvalidated;

  act(() =>
    FakeSocket.deliver({ event: "setting.changed", key: "sound.effects" }),
  );
  expect(outdated()).toBe(false);

  act(() =>
    FakeSocket.deliver({
      event: "setting.changed",
      key: "karaoke.player_colors",
    }),
  );
  expect(outdated()).toBe(true);
});

test("without an answer to who is reading, every page says so and asks again", async () => {
  const { getMe } = await import("./api/sdk.gen");
  const answer = vi.mocked(getMe).getMockImplementation();
  vi.mocked(getMe).mockRejectedValue(new TypeError("Failed to fetch"));
  renderApp("/user");

  // From the first failure on, not after the last retry.
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Wingman does not answer. Check that it is running, then try again.",
  );
  expect(screen.queryByRole("heading", { name: "You" })).toBeNull();
  expect(screen.getByRole("link", { name: "Songs" })).toBeInTheDocument();

  vi.mocked(getMe).mockImplementation(answer!);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(
    await screen.findByRole("heading", { name: "You" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a second try that fails too never draws the page, and keeps the keyboard", async () => {
  const { getMe } = await import("./api/sdk.gen");
  const answer = vi.mocked(getMe).getMockImplementation();
  vi.mocked(getMe).mockRejectedValue(new TypeError("Failed to fetch"));
  // The retries are over.
  renderApp(
    "/user/groups/new",
    new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  await screen.findByRole("alert");
  const again = screen.getByRole("button", { name: "Try again" });
  let fail: (error: Error) => void = () => {};
  vi.mocked(getMe).mockImplementation(
    () => new Promise((_, reject) => (fail = reject)) as never,
  );
  vi.mocked(getMe).mockClear();
  again.focus();
  fireEvent.click(again);
  await waitFor(() => expect(getMe).toHaveBeenCalled());

  // Asked, and nobody knows who is reading yet: no editor for an unknown.
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(screen.queryByRole("heading", { level: 1 })).toBeNull();

  await act(async () => fail(new TypeError("Failed to fetch")));
  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
  vi.mocked(getMe).mockImplementation(answer!);
});

test("Try again asks at once, also between two automatic tries", async () => {
  const { getMe } = await import("./api/sdk.gen");
  const answer = vi.mocked(getMe).getMockImplementation();
  vi.mocked(getMe).mockRejectedValue(new TypeError("Failed to fetch"));
  renderApp(
    "/user",
    // Long enough that no automatic try is the one that answers.
    new QueryClient({ defaultOptions: { queries: { retryDelay: 60_000 } } }),
  );
  await screen.findByRole("alert");

  vi.mocked(getMe).mockImplementation(answer!);
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(
    await screen.findByRole("heading", { name: "You" }),
  ).toBeInTheDocument();
});

const ADMIN_PAGES = [
  "/user/groups",
  "/user/groups/new",
  "/user/tags",
  "/user/tags/new",
  "/user/tags/favorites",
  "/user/achievements",
  "/user/achievements/new",
  "/user/devices",
  "/user/devices/new",
  "/user/devices/d1",
  "/user/accounts",
];

test.each(ADMIN_PAGES)(
  "%s tells a guest to log in and an account to ask the host",
  async (path) => {
    const { getMe } = await import("./api/sdk.gen");
    const answer = vi.mocked(getMe).getMockImplementation();
    const { unmount } = renderApp(path);
    expect(
      await screen.findByText(/ Log in or ask the host for access\.$/),
    ).toBeInTheDocument();
    unmount();

    vi.mocked(getMe).mockResolvedValue(
      meResponse([], { user: userRead() }) as never,
    );
    renderApp(path);
    expect(
      await screen.findByText(/\. Ask the host for access\.$/),
    ).toBeInTheDocument();
    vi.mocked(getMe).mockImplementation(answer!);
  },
);

test("the TV keeps its stage while nobody knows who is reading", async () => {
  const { getMe } = await import("./api/sdk.gen");
  const answer = vi.mocked(getMe).getMockImplementation();
  vi.mocked(getMe).mockClear().mockRejectedValue(new TypeError("no network"));
  renderApp("/host");
  await waitFor(() => expect(getMe).toHaveBeenCalled());

  expect(screen.getByText("Scan to join")).toBeInTheDocument();
  expect(screen.queryByText(/Wingman does not answer/)).toBeNull();
  vi.mocked(getMe).mockImplementation(answer!);
});

test("a page open through a restart catches up when the connection is back", async () => {
  const { getMe, listPlaylists } = await import("./api/sdk.gen");
  const answer = vi.mocked(getMe).getMockImplementation();
  vi.mocked(getMe).mockResolvedValue(meResponse(["playlists.view"]) as never);
  vi.mocked(listPlaylists).mockClear();
  renderApp("/songs/playlists");
  await waitFor(() => expect(listPlaylists).toHaveBeenCalledTimes(1));

  FakeSocket.deliver({ event: "server.ready", version: "1" });
  FakeSocket.deliver({ event: "server.ready", version: "1" });

  await waitFor(() => expect(listPlaylists).toHaveBeenCalledTimes(2));
  vi.mocked(getMe).mockImplementation(answer!);
});

test("an address without a page says so and leads home", async () => {
  renderApp("/nope");

  expect(
    screen.getByRole("heading", { name: "Page not found" }),
  ).toBeInTheDocument();
  expect(
    screen.getByText("There is no page at this address."),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    "/",
  );
  expect(document.title).toBe("Page not found · Ultrastar Wingman");
});

test("the page is the main landmark and names the browser tab", () => {
  renderApp("/");

  expect(document.title).toBe("Home · Ultrastar Wingman");
  // The tab bar is beside it, not in it: jumping to the content skips the bar.
  expect(screen.getByRole("main")).not.toContainElement(
    screen.getByRole("navigation"),
  );

  fireEvent.click(screen.getByRole("link", { name: "Songs" }));
  expect(document.title).toBe("Songs · Ultrastar Wingman");
});
