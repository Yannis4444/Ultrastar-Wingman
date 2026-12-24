import { act, fireEvent, render, screen } from "@testing-library/react";
import { FakeSocket } from "../test/fakeSocket";
import LazyPage from "./LazyPage";

const page = { default: () => <h1>Scores</h1> };
const offline = () => Promise.reject(new TypeError("Failed to fetch"));
const NOTICE =
  "Could not load this page. Check that Wingman is running, then try again.";

function show(load: () => Promise<typeof page>) {
  return render(
    <>
      <main>
        <LazyPage load={load} />
      </main>
      <nav>tabs</nav>
    </>,
  );
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", FakeSocket);
  vi.stubGlobal("fetch", vi.fn(offline));
});
afterEach(() => vi.unstubAllGlobals());

test("code that did not arrive is said in the page's place and fetched anew on Try again", async () => {
  const load = vi
    .fn<() => Promise<typeof page>>()
    .mockImplementationOnce(offline)
    .mockImplementationOnce(offline)
    .mockResolvedValue(page);
  show(load);

  expect(await screen.findByRole("alert")).toHaveTextContent(NOTICE);
  expect(screen.getByRole("navigation")).toBeInTheDocument();

  // Still down: the notice stays, and so does the keyboard.
  const again = screen.getByRole("button", { name: "Try again" });
  again.focus();
  await act(async () => fireEvent.click(again));
  expect(screen.getByRole("alert")).toHaveTextContent(NOTICE);
  expect(again).toHaveFocus();

  await act(async () => fireEvent.click(again));
  expect(screen.getByRole("heading", { name: "Scores" })).toHaveFocus();
  expect(load).toHaveBeenCalledTimes(3);
});

test.each([
  ["reloads the page the reader is still on", false, 1],
  ["leaves the page the reader went on to alone", true, 0],
])("code that Wingman no longer has %s", async (_, leaves, reloads) => {
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => ({ ok: true })),
  );
  const reload = vi.fn();
  vi.stubGlobal("location", { reload });
  let fail: (error: Error) => void = () => {};
  const load = vi
    .fn<() => Promise<typeof page>>()
    .mockImplementationOnce(offline)
    .mockImplementationOnce(
      () => new Promise((_resolve, reject) => (fail = reject)),
    );
  const view = show(load);
  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  await act(async () => undefined);
  expect(load).toHaveBeenCalledTimes(2);

  if (leaves) view.unmount();
  await act(async () => fail(new TypeError("Failed to fetch")));

  expect(reload).toHaveBeenCalledTimes(reloads);
});

test("the page comes by itself when the connection is back", async () => {
  const load = vi
    .fn<() => Promise<typeof page>>()
    .mockImplementationOnce(offline)
    .mockResolvedValue(page);
  show(load);
  await screen.findByRole("alert");

  FakeSocket.deliver({ event: "server.ready", version: "1" });

  expect(
    await screen.findByRole("heading", { name: "Scores" }),
  ).toBeInTheDocument();
});

test("a page that is here is drawn at once the next time", async () => {
  const load = vi.fn(() => Promise.resolve(page));
  const first = show(load);
  await screen.findByRole("heading", { name: "Scores" });
  first.unmount();

  show(load);

  expect(screen.getByRole("heading", { name: "Scores" })).toBeInTheDocument();
  expect(load).toHaveBeenCalledTimes(1);
});

test("the stylesheets that did not arrive are fetched anew with the code", async () => {
  // Bundlers ask for a page's stylesheet once: without this the second try
  // would bring the page without its look.
  const lost = document.createElement("link");
  lost.rel = "stylesheet";
  lost.href = "/assets/Scores.css";
  document.head.append(lost);
  const load = vi
    .fn<() => Promise<typeof page>>()
    .mockImplementationOnce(offline)
    .mockResolvedValue(page);
  show(load);

  fireEvent.click(await screen.findByRole("button", { name: "Try again" }));
  const again = document.head.querySelector('link[href="/assets/Scores.css"]');
  expect(again).not.toBe(lost);
  // Not before they are here.
  expect(load).toHaveBeenCalledTimes(1);
  fireEvent.load(again!);

  expect(
    await screen.findByRole("heading", { name: "Scores" }),
  ).toBeInTheDocument();
  again?.remove();
});
