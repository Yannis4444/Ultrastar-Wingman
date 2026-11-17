import { act, fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
import {
  BrowserRouter,
  Link,
  Route,
  Routes,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { ScrollToTop } from "../App";
import Modal from "./Modal";
import { MARK } from "./modalHistory";

/*
 * The mechanism against the real router: React Router's `BrowserRouter` on
 * jsdom's `window.history`, with the app's own `ScrollToTop` mounted. What the
 * other file stands in for with hand-written `pushState` calls is the router
 * itself here, so a POP it should never have heard, or a PUSH it should have
 * made and did not, shows up as a location or a `scrollTo` call.
 */

function depth(): number {
  const state = window.history.state as Record<string, unknown> | null;
  const value = state?.[MARK];
  return typeof value === "number" ? value : 0;
}

async function settle(): Promise<void> {
  for (let round = 0; round < 4; round++)
    await act(() => new Promise((resolve) => setTimeout(resolve, 5)));
}

async function back(): Promise<void> {
  window.history.back();
  await settle();
}

/** Every location the router handed its tree, in order. */
const seen: string[] = [];

/** The location the tree was last rendered with. */
function last(lines: string[] = seen): string {
  return lines[lines.length - 1];
}

function Probe() {
  const location = useLocation();
  const navigation = useNavigationType();
  seen.push(`${navigation} ${location.pathname} ${location.key}`);
  return null;
}

function List() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <h1>List</h1>
      <Link to="/next">Next</Link>
      <button type="button" onClick={() => setOpen(true)}>
        Open
      </button>
      {open && (
        <Modal title="Song" onClose={() => setOpen(false)}>
          {/* What the Add songs cards do: close, and go. */}
          <Link to="/next" onClick={() => setOpen(false)}>
            Go on
          </Link>
        </Modal>
      )}
    </>
  );
}

function renderApp() {
  window.history.replaceState(null, "", "/");
  return render(
    <BrowserRouter>
      <ScrollToTop />
      <Probe />
      <Routes>
        <Route path="/" element={<List />} />
        <Route
          path="/next"
          element={
            <>
              <h1>Next</h1>
              <Link to="/">To the list</Link>
            </>
          }
        />
      </Routes>
    </BrowserRouter>,
  );
}

beforeEach(() => {
  seen.length = 0;
  vi.stubGlobal("scrollTo", vi.fn());
});
afterEach(() => vi.unstubAllGlobals());

test("Back over a dialog closes it and the router never hears of it", async () => {
  renderApp();
  // Real page changes first: a PUSH still goes to the top, a POP does not.
  fireEvent.click(screen.getByRole("link", { name: "Next" }));
  await settle();
  expect(screen.getByRole("heading", { name: "Next" })).toBeInTheDocument();
  expect(window.scrollTo).toHaveBeenCalledTimes(1);
  await back();
  expect(screen.getByRole("heading", { name: "List" })).toBeInTheDocument();
  expect(window.scrollTo).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("link", { name: "Next" }));
  await settle();
  fireEvent.click(screen.getByRole("link", { name: "To the list" }));
  await settle();
  expect(screen.getByRole("heading", { name: "List" })).toBeInTheDocument();
  expect(window.scrollTo).toHaveBeenCalledTimes(3);

  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();
  expect(depth()).toBe(1);
  const before = [...seen];

  await back();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(depth()).toBe(0);
  expect(window.location.pathname).toBe("/");
  // No POP reached the router: whatever re-rendered saw the very same location,
  // so ScrollToTop had nothing to run for.
  expect(seen.slice(before.length).every((line) => line === last(before))).toBe(
    true,
  );
  expect(window.scrollTo).toHaveBeenCalledTimes(3);

  // And the next Back is the router's own again, to the page before: one press.
  await back();
  expect(screen.getByRole("heading", { name: "Next" })).toBeInTheDocument();
  expect(last()).toMatch(/^POP \/next /);
  expect(window.scrollTo).toHaveBeenCalledTimes(3);
});

test("a link in a dialog lands on its page, and one Back comes back to the page the dialog was on", async () => {
  renderApp();
  fireEvent.click(screen.getByRole("button", { name: "Open" }));
  await settle();
  expect(depth()).toBe(1);

  fireEvent.click(screen.getByRole("link", { name: "Go on" }));
  await settle();
  expect(screen.getByRole("heading", { name: "Next" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(last()).toMatch(/^PUSH \/next /);
  expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 });

  await back();
  expect(screen.getByRole("heading", { name: "List" })).toBeInTheDocument();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(window.location.pathname).toBe("/");
  // Not left standing on the closed dialog's entry: the page's own.
  expect(depth()).toBe(0);
  expect(last()).toMatch(/^POP \/ /);
});
