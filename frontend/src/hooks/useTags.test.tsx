import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import {
  getMeQueryKey,
  listSongsOptions,
} from "../api/@tanstack/react-query.gen";
import { meResponse } from "../test/auth";
import { FakeSocket } from "../test/fakeSocket";
import { builtInTagRead, builtInTagReads, tagRead } from "../test/tags";
import { useBuiltInTags, useTags } from "./useTags";

const { getMe, listSongs, listTags, listTagAssignments } = vi.hoisted(() => ({
  getMe: vi.fn(),
  listSongs: vi.fn(),
  listTags: vi.fn(),
  listTagAssignments: vi.fn(),
}));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  getMe,
  listSongs,
  listTags,
  listTagAssignments,
}));

const ARCHIVE = tagRead({ id: "t-archive", hide_by_default: true });
const BROKEN = tagRead({
  id: "t-broken",
  name: "broken",
  icon: "alert",
  color: "gold",
  show_in_list: true,
  hide_by_default: true,
});

function render(capabilities = ["songs.view"]) {
  getMe.mockResolvedValue(meResponse(capabilities));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { ...renderHook(() => useTags(), { wrapper }), client };
}

beforeEach(() => {
  FakeSocket.last = undefined;
  vi.stubGlobal("WebSocket", FakeSocket);
  for (const mock of [getMe, listSongs, listTags, listTagAssignments])
    mock.mockReset();
  listSongs.mockResolvedValue({ data: { songs: [] } });
  listTags.mockResolvedValue({ data: { tags: [ARCHIVE, BROKEN] } });
  listTagAssignments.mockResolvedValue({
    data: {
      assignments: [
        { tag_id: "t-archive", song_ids: ["s1"] },
        { tag_id: "t-broken", song_ids: ["s1", "s2"] },
      ],
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

it("groups the tags by song in the listing's order", async () => {
  const { result } = render();

  await waitFor(() => expect(result.current.isPending).toBe(false));
  expect(result.current.bySong.get("s1")).toEqual([ARCHIVE, BROKEN]);
  expect(result.current.bySong.get("s2")).toEqual([BROKEN]);
  expect(result.current.bySong.get("s3")).toBeUndefined();
  expect(result.current.showInList).toEqual([BROKEN]);
  expect(result.current.hideByDefault).toEqual([ARCHIVE, BROKEN]);
});

it("hands the reader's surfaces only the tags they may view", async () => {
  // What a `tags.manage` holder gets: the tag they took their own `view` away
  // from is still listed, so the admin page can show it.
  const secret = tagRead({ id: "t-secret", name: "scratch", can_view: false });
  listTags.mockResolvedValue({ data: { tags: [ARCHIVE, secret] } });
  const { result } = render(["songs.view", "tags.manage"]);

  await waitFor(() => expect(result.current.isPending).toBe(false));
  expect(result.current.allTags).toEqual([ARCHIVE, secret]);
  expect(result.current.tags).toEqual([ARCHIVE]);
});

it("asks nothing of a role that may not see the songs", async () => {
  const { result, client } = render([]);

  // Once /auth/me is in the cache the hook has made up its mind: `can` says yes
  // to everything only while that request is in flight.
  await waitFor(() =>
    expect(client.getQueryData(getMeQueryKey())).toBeDefined(),
  );
  expect(result.current.isPending).toBe(false);
  // Settled, not failed: nothing was asked for, so "no tags" is the answer for
  // this reader and not something still on its way.
  expect(result.current.isSuccess).toBe(true);
  expect(result.current.isError).toBe(false);
  expect(listTags).not.toHaveBeenCalled();
  expect(listTagAssignments).not.toHaveBeenCalled();
});

it("owns up to a listing that failed instead of looking empty", async () => {
  // The expensive of the two, and the one a count depends on: the tags arrive,
  // so every surface still draws them, but which song wears which is unknown.
  listTagAssignments.mockRejectedValue({ detail: "boom" });
  const { result } = render();

  await waitFor(() => expect(result.current.isError).toBe(true));
  expect(result.current.isSuccess).toBe(false);
  // Nothing left to wait for either — a spinner would spin for good.
  expect(result.current.isPending).toBe(false);
  expect(result.current.tags).toEqual([ARCHIVE, BROKEN]);
  expect(result.current.bySong.size).toBe(0);
});

it("reloads the tags when one changes", async () => {
  const { result } = render();

  await waitFor(() => expect(result.current.tags).toHaveLength(2));
  listTags.mockResolvedValue({ data: { tags: [BROKEN] } });
  FakeSocket.deliver({ event: "tags.changed" });

  await waitFor(() => expect(result.current.tags).toEqual([BROKEN]));
});

it("reloads the song library too, because a right can hide songs", async () => {
  getMe.mockResolvedValue(meResponse(["songs.view"]));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  // The song list is what a `view_songs` change moves, so a reader of it has to
  // be watching for the hook's invalidation to be worth anything.
  const { result } = renderHook(
    () => ({ tags: useTags(), songs: useQuery(listSongsOptions()) }),
    { wrapper },
  );

  // Settled before the event: an invalidation landing on a request still in
  // flight is answered by that request, and would count once either way.
  await waitFor(() => expect(result.current.tags.isPending).toBe(false));
  expect(listSongs).toHaveBeenCalledTimes(1);
  FakeSocket.deliver({ event: "tags.changed" });

  await waitFor(() => expect(listSongs).toHaveBeenCalledTimes(2));
  expect(listTags).toHaveBeenCalledTimes(2);
});

it("reloads the assignments when a song is tagged", async () => {
  const { result } = render();

  await waitFor(() => expect(result.current.bySong.size).toBe(2));
  listTagAssignments.mockResolvedValue({
    data: { assignments: [{ tag_id: "t-broken", song_ids: ["s2", "s3"] }] },
  });
  FakeSocket.deliver({
    event: "song_tags.changed",
    song_id: "s3",
    tag_id: "t-broken",
  });

  await waitFor(() =>
    expect(result.current.bySong.get("s3")).toEqual([BROKEN]),
  );
  expect(result.current.bySong.get("s1")).toBeUndefined();
});

it("reloads the songs too when the event names no song", async () => {
  getMe.mockResolvedValue(meResponse(["songs.view"]));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  const { result } = renderHook(
    () => ({ tags: useTags(), songs: useQuery(listSongsOptions()) }),
    { wrapper },
  );
  await waitFor(() => expect(result.current.tags.isPending).toBe(false));
  await waitFor(() => expect(result.current.songs.isSuccess).toBe(true));
  expect(listSongs).toHaveBeenCalledTimes(1);

  FakeSocket.deliver({
    event: "song_tags.changed",
    song_id: null,
    tag_id: "t-broken",
  });

  await waitFor(() => expect(listSongs).toHaveBeenCalledTimes(2));
  expect(listTagAssignments).toHaveBeenCalledTimes(2);
});

it.each([
  { event: "song_tags.changed", song_id: null, tag_id: "t-broken" },
  { event: "tags.changed" },
])(
  "asks for the songs once per $event, however many surfaces",
  async (event) => {
    getMe.mockResolvedValue(meResponse(["songs.view"]));
    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    );
    // The song list with an open song over it, and a third for good measure.
    const { result } = renderHook(
      () => ({
        list: useTags(),
        modal: useTags(),
        tile: useTags(),
        songs: useQuery(listSongsOptions()),
      }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.list.isPending).toBe(false));
    await waitFor(() => expect(result.current.songs.isSuccess).toBe(true));

    FakeSocket.deliver(event);
    await waitFor(() => expect(listSongs).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(listSongs).toHaveBeenCalledTimes(2);

    // The next event is news again, whatever the first one asked for.
    FakeSocket.deliver(event);
    await waitFor(() => expect(client.isFetching()).toBe(0));
    expect(listSongs).toHaveBeenCalledTimes(3);
  },
);

it("hands all eight built-ins over as the party configured them", async () => {
  listTags.mockResolvedValue({
    data: {
      tags: [ARCHIVE, BROKEN],
      // The whole eight the listing carries: the two marks, and the six facets
      // the Filter panel and the Tags admin read out of the same answer.
      built_ins: [
        builtInTagRead({ color: "gold" }),
        builtInTagRead({ id: "sung", color: "blue", show_in_list: false }),
        ...builtInTagReads()
          .slice(2)
          .map((row) =>
            row.id === "genre" ? { ...row, show_in_filter: false } : row,
          ),
      ],
    },
  });
  const { result } = render();

  await waitFor(() =>
    expect(result.current.builtIns.favorites.color).toBe("gold"),
  );
  expect(result.current.builtIns.sung.show_in_list).toBe(false);
  // Every surface reads one record: the marks it draws, and the facets the
  // Filter panel offers.
  expect(Object.keys(result.current.builtIns)).toEqual([
    "favorites",
    "sung",
    "duet",
    "video",
    "genre",
    "language",
    "edition",
    "decade",
  ]);
  expect(result.current.builtIns.genre.show_in_filter).toBe(false);
  expect(result.current.builtIns.duet.show_in_filter).toBe(true);
  // Not tags either: they are in neither listing and neither is filtered by them.
  expect(result.current.tags).toEqual([ARCHIVE, BROKEN]);
  expect(result.current.showInList).toEqual([BROKEN]);
});

it("draws the built-ins the way they always looked until the listing answers", () => {
  // A row rendered before `GET /tags` lands must not flash an unpainted heart.
  const { result } = render();

  expect(result.current.builtIns.favorites).toEqual({
    id: "favorites",
    kind: "mark",
    color: "pink",
    show_in_list: true,
    show_in_filter: false,
  });
  expect(result.current.builtIns.sung.color).toBe("blue");
  // A facet is off the rows and in the filter until somebody says otherwise.
  expect(result.current.builtIns.duet.show_in_list).toBe(false);
  expect(result.current.builtIns.decade.show_in_filter).toBe(true);
});

// --- the narrow hook -------------------------------------------------------

// `useBuiltInTags` exists so Home, which draws a heart but no tag, does not pay
// for the assignments listing.

function renderBuiltIns(capabilities = ["songs.view"]) {
  getMe.mockResolvedValue(meResponse(capabilities));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return { ...renderHook(() => useBuiltInTags(), { wrapper }), client };
}

it("reads the marks without asking which song wears which tag", async () => {
  listTags.mockResolvedValue({
    data: {
      tags: [ARCHIVE, BROKEN],
      built_ins: [
        builtInTagRead({ color: "gold" }),
        builtInTagRead({ id: "sung", color: "neutral" }),
      ],
    },
  });
  const { result } = renderBuiltIns();

  await waitFor(() => expect(result.current.favorites.color).toBe("gold"));
  expect(result.current.sung.color).toBe("neutral");
  // The whole point of the second hook: Home makes one request, not two.
  expect(listTagAssignments).not.toHaveBeenCalled();
});

it("repaints the marks it drew when a built-in changes", async () => {
  const { result } = renderBuiltIns();

  await waitFor(() => expect(listTags).toHaveBeenCalledTimes(1));
  listTags.mockResolvedValue({
    data: {
      tags: [],
      built_ins: [builtInTagRead({ color: "gold", show_in_list: false })],
    },
  });
  FakeSocket.deliver({ event: "tags.changed" });

  await waitFor(() => expect(result.current.favorites.color).toBe("gold"));
  expect(result.current.favorites.show_in_list).toBe(false);
});

it("leaves the listing alone for a reader who may not see songs", async () => {
  const { result, client } = renderBuiltIns([]);

  await waitFor(() =>
    expect(client.getQueryData(getMeQueryKey())).toBeDefined(),
  );
  expect(listTags).not.toHaveBeenCalled();
  // And the marks are still the pair the app arrives with.
  expect(result.current.favorites.color).toBe("pink");
});
