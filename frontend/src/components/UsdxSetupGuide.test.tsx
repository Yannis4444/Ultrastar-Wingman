import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { meResponse } from "../test/auth";
import UsdxSetupGuide from "./UsdxSetupGuide";

const { getMe } = vi.hoisted(() => ({ getMe: vi.fn() }));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  getMe,
}));

const PROBLEMS = ["'songs.directory' is not a directory: D:\\gone"];

function renderGuide(capabilities: string[], problems = PROBLEMS) {
  getMe.mockResolvedValue(meResponse(capabilities));
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <MemoryRouter>
        <UsdxSetupGuide problems={problems} onClose={() => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

test("a singer reads one line, and no repair they cannot make", async () => {
  // Even where a backend sent the list: it is the host's.
  renderGuide(["songs.view", "karaoke.sing"]);

  expect(
    await screen.findByText(
      "Ultrastar Deluxe is not set up yet. Ask the host to set it up.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

test("a singer reads that the program did not start, and not that it is not set up", async () => {
  renderGuide(
    ["songs.view", "karaoke.sing"],
    ["cannot start Ultrastar Deluxe"],
  );

  expect(
    await screen.findByText(
      "Ultrastar Deluxe could not be started. Tell the host.",
    ),
  ).toBeInTheDocument();
  expect(screen.queryByRole("listitem")).not.toBeInTheDocument();
});

test("a reader of the settings is not told to have a program that did not start set up", async () => {
  renderGuide(
    ["songs.view", "settings.view"],
    ["cannot start 'C:\\usdx\\ultrastardx.exe': [WinError 216] not compatible"],
  );

  expect(await screen.findByText("Tell the host.")).toBeInTheDocument();
  expect(screen.getByRole("listitem")).toHaveTextContent(
    /the program refused to start/,
  );
});

test("a reader who may only see the settings reads the problem and to ask the host", async () => {
  renderGuide(["songs.view", "settings.view"]);

  expect(
    await screen.findByText("Ask the host to set it up."),
  ).toBeInTheDocument();
  expect(screen.getByRole("listitem")).toHaveTextContent(
    /The songs folder does not exist/,
  );
  expect(screen.queryByRole("link")).not.toBeInTheDocument();
});

test("the host reads the problem and gets the way to the setting", async () => {
  renderGuide(["songs.view", "settings.view", "settings.manage"]);

  expect(
    await screen.findByRole("link", { name: "Set the songs folder" }),
  ).toHaveAttribute("href", "/settings#songs.directory");
  expect(screen.getByRole("listitem")).toBeInTheDocument();
  expect(screen.queryByText(/Ask the host/)).not.toBeInTheDocument();
});
