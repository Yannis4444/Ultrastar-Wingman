import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { act, render, waitFor } from "@testing-library/react";
import { oidcPendingQueryKey } from "../api/@tanstack/react-query.gen";
import { FakeSocket } from "../test/fakeSocket";
import { useCatchUp } from "./useCatchUp";

const tags = vi.fn();
const songs = vi.fn();
const pending = vi.fn();

function Page() {
  useCatchUp();
  useQuery({ queryKey: [{ _id: "listTags" }], queryFn: tags });
  useQuery({ queryKey: [{ _id: "listSongs" }], queryFn: songs });
  useQuery({ queryKey: oidcPendingQueryKey(), queryFn: pending });
  return null;
}

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
}

const ready = () =>
  act(async () => FakeSocket.deliver({ event: "server.ready", version: "1" }));

beforeEach(() => {
  FakeSocket.last = undefined;
  vi.stubGlobal("WebSocket", FakeSocket);
  for (const query of [tags, songs, pending])
    query.mockReset().mockResolvedValue("answer");
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("a page asks for its lists again when the connection is back", async () => {
  renderPage();
  await waitFor(() => expect(songs).toHaveBeenCalledTimes(1));

  // The first connection follows the page's own requests: nothing to repeat.
  await ready();
  expect(tags).toHaveBeenCalledTimes(1);
  expect(songs).toHaveBeenCalledTimes(1);

  await ready();
  await waitFor(() => expect(tags).toHaveBeenCalledTimes(2));
  expect(songs).toHaveBeenCalledTimes(2);
});

test("the first connection repeats what failed before it, and only that", async () => {
  songs.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  renderPage();
  await waitFor(() => expect(songs).toHaveBeenCalledTimes(1));
  await act(async () => undefined);

  await ready();

  await waitFor(() => expect(songs).toHaveBeenCalledTimes(2));
  expect(tags).toHaveBeenCalledTimes(1);
});

test("a first connection that took a second attempt catches up too", async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  renderPage();
  await waitFor(() => expect(songs).toHaveBeenCalledTimes(1));

  // Refused before it ever said `server.ready`; whatever was broadcast until
  // the next attempt is lost.
  const refused = FakeSocket.last;
  refused?.onclose?.();
  act(() => vi.advanceTimersByTime(1000));
  expect(FakeSocket.last).not.toBe(refused);
  await ready();

  await waitFor(() => expect(songs).toHaveBeenCalledTimes(2));
  expect(tags).toHaveBeenCalledTimes(2);
});

test("a sign-on waiting for its name keeps its form", async () => {
  renderPage();
  await waitFor(() => expect(pending).toHaveBeenCalledTimes(1));

  await ready();
  await ready();

  await waitFor(() => expect(tags).toHaveBeenCalledTimes(2));
  expect(pending).toHaveBeenCalledTimes(1);
});
