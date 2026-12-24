import { act, fireEvent, render, screen } from "@testing-library/react";
import { StrictMode, useState } from "react";
import ConfirmModal from "./ConfirmModal";
import Modal from "./Modal";
import { MARK } from "./modalHistory";

/*
 * jsdom has one session history per test file, traverses it on timers, and
 * fires `popstate` — enough to drive the whole mechanism. What it cannot show:
 * the order a real browser applies a `history.back()` and a `pushState` issued
 * right after it in, the scroll position a traversal restores, user
 * activation, the back/forward cache and a reload. Those were driven in
 * headless Chrome.
 */

/** The dialog depth of the entry the browser stands on. */
function depth(): number {
  const state = window.history.state as Record<string, unknown> | null;
  const value = state?.[MARK];
  return typeof value === "number" ? value : 0;
}

/** Longer than every wait of the module's own, for a test on fake timers. */
const TIMERS_MS = 2000;

/**
 * Lets jsdom's queued traversals land and the syncs after them run: jsdom
 * traverses through zero-delay timers, which every round lets through first.
 */
async function settle(): Promise<void> {
  for (let round = 0; round < 4; round++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
}

async function back(): Promise<void> {
  window.history.back();
  await settle();
}

/** A page with a button that opens one dialog. */
function Page({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <Modal
          title="Song"
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
        >
          <p>Bohemian Rhapsody</p>
        </Modal>
      )}
    </>
  );
}

/** Counts the `popstate` events the router would have heard. */
function routerEars(): { count: () => number; stop: () => void } {
  let heard = 0;
  const listen = () => {
    heard++;
  };
  window.addEventListener("popstate", listen);
  return {
    count: () => heard,
    stop: () => window.removeEventListener("popstate", listen),
  };
}

test("opening a dialog adds one entry, and Back closes it and nothing else", async () => {
  const onClose = vi.fn();
  const ears = routerEars();
  render(<Page onClose={onClose} />);
  const before = window.history.length;

  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();
  expect(window.history.length).toBe(before + 1);
  expect(depth()).toBe(1);

  await back();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.getByRole("button", { name: "Open" })).toBeInTheDocument();
  expect(depth()).toBe(0);
  // The router never heard of it: no POP for the page under the dialog.
  expect(ears.count()).toBe(0);
  ears.stop();
});

test("a dialog closed any other way leaves the history as it found it", async () => {
  const ears = routerEars();
  render(<Page />);
  const before = window.history.length;

  // Twenty times over: Back must never need twenty presses.
  for (let round = 0; round < 20; round++) {
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await settle();
    expect(depth()).toBe(1);
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await settle();
    expect(depth()).toBe(0);
  }
  // One entry ahead at most — the last dialog's, under Forward — never twenty.
  expect(window.history.length).toBe(before + 1);
  expect(ears.count()).toBe(0);

  // Escape goes the same way.
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();
  fireEvent.keyDown(document, { key: "Escape" });
  await settle();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(depth()).toBe(0);

  // Forward onto the entry a closed dialog left brings no ghost back: it is
  // stepped over at once.
  window.history.forward();
  await settle();
  expect(depth()).toBe(0);
  expect(screen.queryByRole("dialog")).toBeNull();
  ears.stop();
  // Twenty rounds of real waiting take three of the default five seconds on a
  // quiet machine; a busy one ran out, and every later test in this file then
  // failed on the history it left behind.
}, 20_000);

/** A panel with a confirmation that opens over it. */
function Stacked({ onClose }: { onClose: () => void }) {
  const [asking, setAsking] = useState(false);
  return (
    <Modal title="Panel" onClose={onClose}>
      <button type="button" onClick={() => setAsking(true)}>
        Delete
      </button>
      {asking && (
        <ConfirmModal
          title="Delete it?"
          message="It is gone for everybody."
          confirmLabel="Delete"
          danger
          onConfirm={() => setAsking(false)}
          onCancel={() => setAsking(false)}
        />
      )}
    </Modal>
  );
}

test("with dialogs stacked, each Back closes the topmost one", async () => {
  const onClose = vi.fn();
  function Host() {
    const [open, setOpen] = useState(true);
    return open ? (
      <Stacked
        onClose={() => {
          onClose();
          setOpen(false);
        }}
      />
    ) : null;
  }
  render(<Host />);
  await settle();
  expect(depth()).toBe(1);

  fireEvent.click(screen.getByRole("button", { name: "Delete" }));
  await settle();
  expect(depth()).toBe(2);

  await back();
  expect(screen.queryByRole("dialog", { name: "Delete it?" })).toBeNull();
  expect(screen.getByRole("dialog", { name: "Panel" })).toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  expect(depth()).toBe(1);

  await back();
  expect(onClose).toHaveBeenCalledTimes(1);
  expect(depth()).toBe(0);
});

/** One dialog handing over to the next in the same update (Sing → players). */
function Handover({ onSecondClose }: { onSecondClose: () => void }) {
  const [which, setWhich] = useState<"first" | "second" | null>("first");
  if (which === "first")
    return (
      <Modal title="First" onClose={() => setWhich(null)}>
        <button type="button" onClick={() => setWhich("second")}>
          Sing
        </button>
      </Modal>
    );
  if (which === "second")
    return (
      <Modal
        title="Second"
        fullscreen
        onClose={() => {
          onSecondClose();
          setWhich(null);
        }}
      >
        <p>Players</p>
      </Modal>
    );
  return null;
}

test("a dialog replacing another in one moment keeps the one entry", async () => {
  const onSecondClose = vi.fn();
  render(<Handover onSecondClose={onSecondClose} />);
  await settle();
  const length = window.history.length;
  expect(depth()).toBe(1);

  fireEvent.click(screen.getByRole("button", { name: "Sing" }));
  await settle();
  expect(screen.getByRole("dialog", { name: "Second" })).toBeInTheDocument();
  expect(window.history.length).toBe(length);
  expect(depth()).toBe(1);

  await back();
  expect(onSecondClose).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(depth()).toBe(0);
});

test("a dialog opened while the last one's close is still on its way gets its own entry", async () => {
  function Sequence() {
    const [open, setOpen] = useState<"a" | "b" | null>("a");
    return (
      <>
        <button type="button" onClick={() => setOpen("b")}>
          Open B
        </button>
        {open === "a" && (
          <Modal title="A" onClose={() => setOpen(null)}>
            <p>a</p>
          </Modal>
        )}
        {open === "b" && (
          <Modal title="B" onClose={() => setOpen(null)}>
            <p>b</p>
          </Modal>
        )}
      </>
    );
  }
  render(<Sequence />);
  await settle();
  expect(depth()).toBe(1);

  // Closed, and the Back that takes its entry away is queued…
  fireEvent.click(screen.getByRole("button", { name: "Close" }));
  await act(() => Promise.resolve());
  // …when the next dialog opens, before that Back has landed.
  fireEvent.click(screen.getByRole("button", { name: "Open B" }));
  await settle();
  expect(screen.getByRole("dialog", { name: "B" })).toBeInTheDocument();
  expect(depth()).toBe(1);

  await back();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(depth()).toBe(0);
});

test("StrictMode's double mount makes one entry, not two", async () => {
  const before = window.history.length;
  render(
    <StrictMode>
      <Page />
    </StrictMode>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();
  expect(depth()).toBe(1);
  expect(window.history.length).toBe(before + 1);

  await back();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(depth()).toBe(0);
});

test("a sub-view takes a Back of its own, back to the view under it", async () => {
  const onClose = vi.fn();
  function WithSubView() {
    const [view, setView] = useState<"main" | "scores">("main");
    if (view === "scores")
      return (
        <Modal title="Best scores" stacked onClose={() => setView("main")}>
          <p>9500</p>
        </Modal>
      );
    return (
      <Modal title="Song" onClose={onClose}>
        <button type="button" onClick={() => setView("scores")}>
          Scores
        </button>
      </Modal>
    );
  }
  render(<WithSubView />);
  await settle();
  expect(depth()).toBe(1);

  fireEvent.click(screen.getByRole("button", { name: "Scores" }));
  await settle();
  expect(depth()).toBe(2);

  await back();
  expect(screen.getByRole("dialog", { name: "Song" })).toBeInTheDocument();
  expect(onClose).not.toHaveBeenCalled();
  expect(depth()).toBe(1);

  await back();
  expect(onClose).toHaveBeenCalledTimes(1);
});

test("a dialog that does not close on Back gets its entry back", async () => {
  render(
    <Modal title="Busy" onClose={() => {}}>
      <p>Saving…</p>
    </Modal>,
  );
  await settle();
  const length = window.history.length;

  await back();
  expect(screen.getByRole("dialog", { name: "Busy" })).toBeInTheDocument();
  expect(depth()).toBe(1);
  expect(window.history.length).toBe(length);
});

test("a page left through a link in a dialog is one Back away from the page the dialog was on", async () => {
  window.history.replaceState({ key: "songs", idx: 0 }, "");
  const ears = routerEars();
  const { unmount } = render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();
  expect(depth()).toBe(1);

  // What a router `<Link>` does: the next page is pushed on top of the
  // dialog's entry, and the page under the dialog goes with the route.
  window.history.pushState({ key: "usdb", idx: 1 }, "", "/usdb");
  unmount();
  await settle();
  expect((window.history.state as { key: string }).key).toBe("usdb");

  // Back lands on the dialog's entry — the router's business, a page change —
  // and is carried on to the page's own entry by itself.
  await back();
  const state = window.history.state as { key: string };
  expect(state.key).toBe("songs");
  expect(depth()).toBe(0);
  // The router heard the one Back it needed to, and not the step after it.
  expect(ears.count()).toBe(1);
  ears.stop();
});

test("a redirect over a dialog's entry leaves no stale page under it", async () => {
  window.history.pushState({ key: "user", idx: 2 }, "", "/user");
  window.history.pushState({ key: "device", idx: 3 }, "", "/user/devices/1");
  const { unmount } = render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();
  expect(depth()).toBe(1);

  // A router REPLACE: same `idx`, another key and address.
  window.history.replaceState({ key: "devices", idx: 3 }, "", "/user/devices");
  unmount();
  await settle();

  // The list stands where the device page stood, not one entry above it.
  expect(window.location.pathname).toBe("/user/devices");
  expect((window.history.state as { key: string }).key).toBe("devices");
  // So Back goes where Back from the device page would have gone.
  await back();
  expect(window.location.pathname).toBe("/user");
});

test("a page opened while a dialog's close is still on its way is where the browser ends up", async () => {
  window.history.replaceState(
    { key: "manage", idx: 4 },
    "",
    "/songs/playlists/1/manage",
  );
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();

  // A confirmation closes and its request answers at once: the router pushes
  // the next page while the Back that takes the dialog's entry away is queued.
  // jsdom cancels that Back, so only this module's own timers are left to run.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(() => Promise.resolve());
    window.history.pushState({ key: "list", idx: 5 }, "", "/songs/playlists");
    await act(() => vi.advanceTimersByTimeAsync(TIMERS_MS));
  } finally {
    vi.useRealTimers();
  }

  expect(window.location.pathname).toBe("/songs/playlists");
  expect((window.history.state as { key: string }).key).toBe("list");
  expect(depth()).toBe(0);

  // And the reader's next Back is the router's, not mistaken for ours.
  const ears = routerEars();
  await back();
  expect(ears.count()).toBe(1);
  expect(window.location.pathname).toBe("/songs/playlists/1/manage");
  expect(depth()).toBe(0);
  ears.stop();
});

test("of two router writes made while a close settles, the last one stands", async () => {
  window.history.replaceState({ key: "user", idx: 1 }, "", "/user");
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  try {
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(() => Promise.resolve());
    // A navigation into a route that redirects: a push, then — once the wait
    // for the cancelled Back is over and the landing is being looked at — a
    // replace.
    window.history.pushState({ key: "old", idx: 2 }, "", "/user/permissions");
    await act(() => vi.advanceTimersByTimeAsync(110));
    window.history.replaceState({ key: "groups", idx: 2 }, "", "/user/groups");
    await act(() => vi.advanceTimersByTimeAsync(TIMERS_MS));
  } finally {
    vi.useRealTimers();
  }

  expect(window.location.pathname).toBe("/user/groups");
  expect((window.history.state as { key: string }).key).toBe("groups");
});

test("a page push the browser dropped for our Back is made again", async () => {
  const base = { key: "manage", idx: 4 };
  window.history.replaceState(base, "", "/songs/playlists/1/manage");
  render(<Page />);
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();

  // What Chrome does with a `pushState` made a moment after a `history.back()`
  // (measured in headless Chrome): the Back lands on the page's entry and the
  // push is gone. jsdom would cancel the Back instead, so it is acted out.
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  const go = vi.spyOn(window.history, "go").mockImplementation(() => {
    setTimeout(() => {
      History.prototype.replaceState.call(
        window.history,
        base,
        "",
        "/songs/playlists/1/manage",
      );
      window.dispatchEvent(new PopStateEvent("popstate", { state: base }));
    }, 5);
  });
  try {
    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await act(() => Promise.resolve());
    expect(go).toHaveBeenCalledWith(-1);
    window.history.pushState({ key: "list", idx: 5 }, "", "/songs/playlists");
    await act(() => vi.advanceTimersByTimeAsync(TIMERS_MS));
  } finally {
    go.mockRestore();
    vi.useRealTimers();
  }

  // Where the router already is.
  expect(window.location.pathname).toBe("/songs/playlists");
  expect((window.history.state as { key: string }).key).toBe("list");
});

test("a page nobody has touched yet keeps Back as it was", async () => {
  vi.stubGlobal("navigator", {
    ...navigator,
    userActivation: { hasBeenActive: false, isActive: false },
  });
  try {
    const before = window.history.length;
    render(
      <Modal title="On its own" onClose={() => {}}>
        <p>Hello</p>
      </Modal>,
    );
    await settle();
    expect(window.history.length).toBe(before);
    expect(depth()).toBe(0);
  } finally {
    vi.unstubAllGlobals();
  }
});
