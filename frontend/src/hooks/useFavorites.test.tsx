import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { meResponse, userRead } from "../test/auth";
import { useFavorites } from "./useFavorites";

const { getMe, listFavorites, addFavorite } = vi.hoisted(() => ({
  getMe: vi.fn(),
  listFavorites: vi.fn(),
  addFavorite: vi.fn(),
}));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  getMe,
  listFavorites,
  addFavorite,
}));

function render() {
  getMe.mockResolvedValue(meResponse(["songs.view"], { user: userRead() }));
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  const wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>{children}</QueryClientProvider>
  );
  return renderHook(() => useFavorites(), { wrapper });
}

beforeEach(() => {
  for (const mock of [getMe, listFavorites, addFavorite]) mock.mockReset();
  listFavorites.mockResolvedValue({ data: { song_ids: ["s1"] } });
  addFavorite.mockResolvedValue({ data: undefined });
});

test("the same answer keeps the same set", async () => {
  // The Songs list memoizes what it shows on this set, over thousands of rows:
  // a new one every render would make that memo recompute on every keystroke.
  const { result, rerender } = render();

  await waitFor(() => expect(result.current.ids.has("s1")).toBe(true));
  const first = result.current.ids;
  rerender();

  expect(result.current.ids).toBe(first);
});

test("loaded says the listing has answered, not merely that it is empty", async () => {
  const { result } = render();
  expect(result.current.loaded).toBe(false);

  await waitFor(() => expect(result.current.loaded).toBe(true));
  expect(result.current.ids.has("s1")).toBe(true);
});

test("a toggled favorite is a new set", async () => {
  const { result } = render();

  await waitFor(() => expect(result.current.ids.has("s1")).toBe(true));
  const before = result.current.ids;
  result.current.toggle("s2");

  // The optimistic write puts a new answer in the cache, so the set moves with
  // the heart rather than going stale behind it.
  await waitFor(() => expect(result.current.ids.has("s2")).toBe(true));
  expect(result.current.ids).not.toBe(before);
});

test("a heart pressed without a listing makes none up, and asks for it", async () => {
  const offline = new TypeError("Failed to fetch");
  listFavorites.mockRejectedValue(offline);
  const { result } = render();
  await waitFor(() => expect(result.current.loadError).toBe(offline));

  // Refused: what could not be loaded still says so, and nothing is lit.
  addFavorite.mockRejectedValueOnce(new Error("no"));
  result.current.toggle("s2");
  await waitFor(() => expect(result.current.error).not.toBeNull());
  await waitFor(() => expect(result.current.loadError).toBe(offline));
  expect(result.current.ids.size).toBe(0);

  // Saved: the whole listing, not this one song.
  listFavorites.mockResolvedValue({ data: { song_ids: ["s1", "s2"] } });
  result.current.toggle("s2");
  await waitFor(() => expect([...result.current.ids]).toEqual(["s1", "s2"]));
});

test("a favorite that would not save is off again, and says why until the next one", async () => {
  const { result } = render();
  await waitFor(() => expect(result.current.ids.has("s1")).toBe(true));
  expect(result.current.error).toBeNull();

  const failure = new TypeError("Failed to fetch");
  addFavorite.mockRejectedValueOnce(failure);
  result.current.toggle("s2");
  await waitFor(() => expect(result.current.error).toBe(failure));
  expect(result.current.ids.has("s2")).toBe(false);

  result.current.toggle("s2");
  await waitFor(() => expect(result.current.ids.has("s2")).toBe(true));
  await waitFor(() => expect(result.current.error).toBeNull());
});
