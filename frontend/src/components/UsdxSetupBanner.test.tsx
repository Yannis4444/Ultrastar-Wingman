import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { meResponse } from "../test/auth";
import { FakeSocket } from "../test/fakeSocket";
import UsdxSetupBanner from "./UsdxSetupBanner";

const { usdxStatus, getMe } = vi.hoisted(() => ({
  usdxStatus: vi.fn(),
  getMe: vi.fn(),
}));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  usdxStatus,
  getMe,
}));

const HOST = ["songs.view", "settings.view", "settings.manage"];
const GUEST = ["songs.view"];

const PROBLEMS = [
  "'usdx.executable' is not set and cannot be derived from 'usdx.base_path'",
  "'songs.directory' is not a directory: D:\\gone",
];

function renderBanner(
  status: { configured: boolean; problems: string[]; bundled?: boolean },
  capabilities = HOST,
) {
  getMe.mockResolvedValue(meResponse(capabilities));
  usdxStatus.mockResolvedValue({ data: status });
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <UsdxSetupBanner />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const banner = () => screen.findByText(/Ultrastar Deluxe is not set up yet/);

beforeEach(() => {
  FakeSocket.last = undefined;
  vi.stubGlobal("WebSocket", FakeSocket);
  usdxStatus.mockReset();
  getMe.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

test("a configured Wingman says nothing at all", async () => {
  renderBanner({ configured: true, problems: [] });

  await waitFor(() => expect(usdxStatus).toHaveBeenCalled());
  expect(
    screen.queryByText(/Ultrastar Deluxe is not set up yet/),
  ).not.toBeInTheDocument();
});

test("the host is offered a way to fix it", async () => {
  renderBanner({ configured: false, problems: PROBLEMS });

  expect(await banner()).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Fix it" })).toBeInTheDocument();
  expect(screen.queryByText(/Ask the host/)).not.toBeInTheDocument();
});

test("a guest is told to ask the host instead", async () => {
  renderBanner({ configured: false, problems: [] }, GUEST);

  expect(await banner()).toBeInTheDocument();
  expect(screen.getByText(/Ask the host/)).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Fix it" })).toBeNull();
});

test("a banner about the songs folder alone does not blame Ultrastar Deluxe", async () => {
  renderBanner({
    configured: false,
    problems: ["'songs.directory' is not a directory: D:\\gone"],
    bundled: true,
  });

  expect(
    await screen.findByText("Wingman cannot find your songs."),
  ).toBeInTheDocument();
  expect(screen.queryByText(/Ultrastar Deluxe/)).not.toBeInTheDocument();
});

test("the banner and the dialog it opens say no sentence twice", async () => {
  renderBanner({ configured: false, problems: PROBLEMS });
  const headline = (await banner()).textContent ?? "";
  fireEvent.click(screen.getByRole("button", { name: "Fix it" }));

  const guide = await screen.findByRole("dialog");
  expect(guide).not.toHaveTextContent(headline);
  expect(screen.getAllByText(/No song can be started/)).toHaveLength(1);
});

test("without songs.view the status is never even asked for", async () => {
  renderBanner({ configured: false, problems: [] }, []);

  await waitFor(() => expect(getMe).toHaveBeenCalled());
  await waitFor(() => expect(usdxStatus).not.toHaveBeenCalled());
});

test("the guide explains every problem and links to the setting that fixes it", async () => {
  renderBanner({ configured: false, problems: PROBLEMS });
  fireEvent.click(await screen.findByRole("button", { name: "Fix it" }));

  const guide = await screen.findByRole("dialog", {
    name: "No song can be started yet",
  });
  // The raw backend strings are replaced by sentences, one per problem.
  expect(guide).toHaveTextContent(/does not know where Ultrastar Deluxe/);
  expect(guide).toHaveTextContent(/songs folder does not exist/);
  expect(guide).not.toHaveTextContent("usdx.executable");
  // Each link lands on its own row of the Settings page, never on its top.
  expect(
    screen.getByRole("link", { name: "Set the Ultrastar Deluxe folder" }),
  ).toHaveAttribute("href", "/settings#usdx.base_path");
  expect(
    screen.getByRole("link", { name: "Set the songs folder" }),
  ).toHaveAttribute("href", "/settings#songs.directory");
  expect(
    screen.queryByRole("link", { name: "Open the settings" }),
  ).not.toBeInTheDocument();
});

test("a program file that is not there gets a link to that field, not to the folder", async () => {
  renderBanner({
    configured: false,
    problems: ["'usdx.executable' is not a file: C:\\nope\\ultrastardx.exe"],
  });
  fireEvent.click(await screen.findByRole("button", { name: "Fix it" }));

  const guide = await screen.findByRole("dialog", {
    name: "No song can be started yet",
  });
  expect(guide).toHaveTextContent(
    "The program file set for Ultrastar Deluxe does not exist. Correct Program file, or empty it and Wingman uses ultrastardx.exe in the Ultrastar Deluxe folder.",
  );
  // The folder may be right: nothing sends the host to it.
  expect(
    screen.getByRole("link", { name: "Correct the program file" }),
  ).toHaveAttribute("href", "/settings#usdx.executable");
  expect(
    screen.queryByRole("link", { name: "Set the Ultrastar Deluxe folder" }),
  ).not.toBeInTheDocument();
});

test("a program file with no folder is one sentence and one link, to the folder", async () => {
  renderBanner({
    configured: false,
    problems: [
      "'usdx.config_file' is not set and cannot be derived from 'usdx.base_path'",
      "'usdx.avatars_dir' is not set and cannot be derived from 'usdx.base_path'",
      "'usdx.ultrastar_db' is not set and cannot be derived from 'usdx.base_path'",
      "'usdx.songs_dir' is not set and cannot be derived from 'usdx.base_path'",
    ],
  });
  fireEvent.click(await screen.findByRole("button", { name: "Fix it" }));

  const guide = await screen.findByRole("dialog", {
    name: "No song can be started yet",
  });
  expect(guide.querySelectorAll("li")).toHaveLength(1);
  expect(guide).toHaveTextContent(
    "Ultrastar Deluxe is only partly set up. Fill in the Ultrastar Deluxe folder, the folder that contains ultrastardx.exe, and Wingman finds the rest in it.",
  );
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(
    screen.getByRole("link", { name: "Set the Ultrastar Deluxe folder" }),
  ).toHaveAttribute("href", "/settings#usdx.base_path");
});

test("a problem the frontend does not know is shown as it came", async () => {
  renderBanner({ configured: false, problems: ["the flux capacitor is cold"] });
  fireEvent.click(await screen.findByRole("button", { name: "Fix it" }));

  expect(
    await screen.findByText("the flux capacitor is cold"),
  ).toBeInTheDocument();
});

test("a changed USDX setting makes the banner disappear", async () => {
  renderBanner({ configured: false, problems: PROBLEMS });
  await banner();

  usdxStatus.mockResolvedValue({ data: { configured: true, problems: [] } });
  FakeSocket.deliver({
    event: "setting.changed",
    key: "usdx.base_path",
    value: "C:\\usdx",
  });

  await waitFor(() =>
    expect(
      screen.queryByText(/Ultrastar Deluxe is not set up yet/),
    ).not.toBeInTheDocument(),
  );
});

test("an unrelated setting does not cost a request", async () => {
  renderBanner({ configured: false, problems: PROBLEMS });
  await banner();
  await waitFor(() => expect(usdxStatus).toHaveBeenCalledTimes(1));

  FakeSocket.deliver({
    event: "setting.changed",
    key: "usdb.username",
    value: "bob",
  });

  await waitFor(() => expect(usdxStatus).toHaveBeenCalledTimes(1));
});

test("a Wingman that brings its own Ultrastar Deluxe never asks for a base path", async () => {
  renderBanner({
    configured: false,
    problems: ["'songs.directory' is not a directory: D:\\gone"],
    bundled: true,
  });
  fireEvent.click(await screen.findByRole("button", { name: "Fix it" }));

  const guide = await screen.findByRole("dialog", {
    name: "No song can be started yet",
  });
  expect(guide).toHaveTextContent(/songs folder does not exist/);
  // The one thing to fix is the songs folder, so that is the one link.
  expect(screen.getAllByRole("link")).toHaveLength(1);
  expect(
    screen.getByRole("link", { name: "Set the songs folder" }),
  ).toHaveAttribute("href", "/settings#songs.directory");
  expect(guide).not.toHaveTextContent(/Ultrastar Deluxe folder/i);
});

test("a bundled Ultrastar Deluxe gone missing is not blamed on a setting", async () => {
  renderBanner({
    configured: false,
    problems: [
      "the bundled Ultrastar Deluxe is missing: C:\\Wingman\\usdx\\ultrastardx.exe",
    ],
    bundled: true,
  });
  fireEvent.click(await screen.findByRole("button", { name: "Fix it" }));

  const guide = await screen.findByRole("dialog", {
    name: "No song can be started yet",
  });
  expect(guide).toHaveTextContent(
    /Ultrastar Deluxe that comes with this installation is missing/,
  );
  expect(guide).toHaveTextContent(/Run the Wingman setup again/);
  // Nothing on the Settings page puts the program back: no link there.
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

/** Where a link of the dialog lands, and what it was told about the way back. */
function Landed() {
  const { hash, state } = useLocation();
  const back = (state as { back?: string } | null)?.back ?? "nothing";
  return (
    <p>
      landed on {hash}, back to {back}
    </p>
  );
}

test("a link of the guide names the page it was opened on as the way back", async () => {
  getMe.mockResolvedValue(meResponse(HOST));
  usdxStatus.mockResolvedValue({
    data: { configured: false, problems: PROBLEMS },
  });
  render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter initialEntries={["/songs"]}>
        <Routes>
          <Route path="/songs" element={<UsdxSetupBanner />} />
          <Route path="/settings" element={<Landed />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  fireEvent.click(await screen.findByRole("button", { name: "Fix it" }));

  // The first thing to do is the dialog's one primary.
  const first = await screen.findByRole("link", {
    name: "Set the Ultrastar Deluxe folder",
  });
  expect(first).toHaveClass("button-primary");
  const second = screen.getByRole("link", { name: "Set the songs folder" });
  expect(second).not.toHaveClass("button-primary");
  fireEvent.click(second);

  expect(
    await screen.findByText("landed on #songs.directory, back to /songs"),
  ).toBeInTheDocument();
});

test("an empty Ultrastar Deluxe folder is one line of the guide, not five", async () => {
  renderBanner({
    configured: false,
    problems: [
      "'usdx.executable' is not set and cannot be derived from 'usdx.base_path'",
      "'usdx.config_file' is not set and cannot be derived from 'usdx.base_path'",
      "'usdx.avatars_dir' is not set and cannot be derived from 'usdx.base_path'",
      "'usdx.ultrastar_db' is not set and cannot be derived from 'usdx.base_path'",
      "'usdx.songs_dir' is not set and cannot be derived from 'usdx.base_path'",
      "'songs.directory' is not set",
    ],
  });
  fireEvent.click(await screen.findByRole("button", { name: "Fix it" }));

  const guide = await screen.findByRole("dialog", {
    name: "No song can be started yet",
  });
  expect(guide.querySelectorAll("li")).toHaveLength(2);
  expect(screen.getAllByRole("link")).toHaveLength(2);
});
