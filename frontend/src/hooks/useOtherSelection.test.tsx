import {
  focusManager,
  QueryClient,
  QueryClientProvider,
} from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { FakeSocket } from "../test/fakeSocket";
import { useOtherSelection } from "./useOtherSelection";

const { getPlayerSelection } = vi.hoisted(() => ({
  getPlayerSelection: vi.fn(),
}));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  getPlayerSelection,
}));

const NOBODY = { data: { selection: null } };

/** What the hook reads off a selection: whose song it is. */
function picking(title: string) {
  return { data: { selection: { opened_at: title, song: { title } } } };
}

function renderWaiting() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const seen: boolean[] = [];
  const view = renderHook(
    ({ blocked }) => {
      const other = useOtherSelection(blocked);
      seen.push(other.gone);
      return other;
    },
    {
      initialProps: { blocked: true },
      wrapper: ({ children }: { children: ReactNode }) => (
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      ),
    },
  );
  return { ...view, seen };
}

/** The phone comes back out of a pocket, which asks again. */
async function wake(): Promise<void> {
  const asked = getPlayerSelection.mock.calls.length;
  act(() => {
    focusManager.setFocused(false);
    focusManager.setFocused(true);
  });
  await waitFor(() =>
    expect(getPlayerSelection.mock.calls.length).toBeGreaterThan(asked),
  );
  await act(async () => undefined);
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", FakeSocket);
  getPlayerSelection.mockReset();
});

afterEach(() => {
  focusManager.setFocused(undefined);
  vi.unstubAllGlobals();
});

test("a room that is free stays free while a waking phone asks again", async () => {
  getPlayerSelection.mockResolvedValue(NOBODY);
  const { result, seen } = renderWaiting();
  await waitFor(() => expect(result.current.gone).toBe(true));
  const before = seen.length;

  // Held back: an answer at once is drawn together with its question.
  let answer: (value: unknown) => void = () => {};
  getPlayerSelection.mockReturnValue(new Promise((done) => (answer = done)));
  await wake();
  expect(result.current.gone).toBe(true);
  await act(async () => answer(NOBODY));

  expect(seen.slice(before)).not.toContain(false);
  expect(result.current.gone).toBe(true);
});

test("a selection opened meanwhile is waited for again", async () => {
  getPlayerSelection.mockResolvedValue(NOBODY);
  const { result } = renderWaiting();
  await waitFor(() => expect(result.current.gone).toBe(true));

  getPlayerSelection.mockResolvedValue(picking("Africa"));
  await wake();

  await waitFor(() => expect(result.current.gone).toBe(false));
  expect(result.current.title).toBe("Africa");
});

test("the next wait does not believe what the last one ended in", async () => {
  getPlayerSelection.mockResolvedValue(NOBODY);
  const { result, rerender } = renderWaiting();
  await waitFor(() => expect(result.current.gone).toBe(true));
  rerender({ blocked: false });
  expect(result.current.gone).toBe(false);

  let answer: (value: unknown) => void = () => {};
  getPlayerSelection.mockReturnValue(new Promise((done) => (answer = done)));
  rerender({ blocked: true });
  expect(result.current.gone).toBe(false);

  await act(async () => answer(picking("Africa")));
  await waitFor(() => expect(result.current.title).toBe("Africa"));
  expect(result.current.gone).toBe(false);
});
