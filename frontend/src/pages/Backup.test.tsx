import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { BackupStatus, MeRead } from "../api";
import { cardDate, shortTime } from "../duration";
import { AS, meResponse, userRead } from "../test/auth";
import { FakeSocket } from "../test/fakeSocket";
import Backup from "./Backup";

const { getMe, getBackupStatus, exportBackup, restoreBackup, discardRestore } =
  vi.hoisted(() => ({
    getMe: vi.fn(),
    getBackupStatus: vi.fn(),
    exportBackup: vi.fn(),
    restoreBackup: vi.fn(),
    discardRestore: vi.fn(),
  }));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  getMe,
  getBackupStatus,
  exportBackup,
  restoreBackup,
  discardRestore,
}));

const ADMIN: Partial<MeRead> = { user: userRead(), ...AS.admin };
const NOTHING: BackupStatus = {
  staged: null,
  last_restore: null,
  previous_data: null,
  max_bytes: 2 * 1024 ** 3,
};
const WAITING: BackupStatus = {
  ...NOTHING,
  staged: {
    created_at: "2026-12-24T12:00:00Z",
    app_version: "2.0.0",
    staged_at: "2026-12-25T12:00:00Z",
  },
};

const saved: { href: string; name: string }[] = [];

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubGlobal("WebSocket", FakeSocket);
  getMe.mockResolvedValue(meResponse(["backup.manage"], ADMIN));
  getBackupStatus.mockResolvedValue({ data: NOTHING });
  URL.createObjectURL = vi.fn(() => "blob:backup");
  URL.revokeObjectURL = vi.fn();
  saved.length = 0;
  vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (
    this: HTMLAnchorElement,
  ) {
    saved.push({ href: this.href, name: this.download });
  });
});

function renderPage() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/user/backup"]}>
        <main>
          <Backup />
        </main>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The file input, by the words on its button: what is seen is its name. */
async function fileInput(name = "Choose a backup…"): Promise<HTMLInputElement> {
  return screen.findByLabelText<HTMLInputElement>(name);
}

async function choose(size = 2048, name?: string): Promise<File> {
  const file = new File(["x"], "my backup.zip", { type: "application/zip" });
  Object.defineProperty(file, "size", { value: size });
  fireEvent.change(await fileInput(name), { target: { files: [file] } });
  return file;
}

function confirm(): void {
  fireEvent.click(
    within(screen.getByRole("dialog")).getByRole("button", { name: "Restore" }),
  );
}

test("without the right the page asks for nothing and says who may", async () => {
  getMe.mockResolvedValue(meResponse(["settings.manage"], ADMIN));
  renderPage();

  await screen.findByText(/Backups are the host's to make\./);
  expect(getBackupStatus).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: /backup/i })).toBeNull();
});

test("the page says that the file holds passwords before it is made", async () => {
  renderPage();

  await screen.findByRole("button", { name: "Download backup" });
  expect(
    screen.getByText(/The file holds passwords.*Keep it private\./),
  ).toBeTruthy();
});

test("a backup is saved under the name the backend gave it", async () => {
  exportBackup.mockResolvedValue({
    data: new Blob(["bytes"]),
    response: {
      headers: new Headers({
        "Content-Disposition":
          'attachment; filename="wingman-backup-2026-12-25.zip"',
      }),
    },
  });
  renderPage();

  fireEvent.click(
    await screen.findByRole("button", { name: "Download backup" }),
  );

  await waitFor(() =>
    expect(saved).toEqual([
      { href: "blob:backup", name: "wingman-backup-2026-12-25.zip" },
    ]),
  );
});

test("a second press while a backup is being made does nothing", async () => {
  exportBackup.mockReturnValue(new Promise(() => {}));
  renderPage();

  fireEvent.click(
    await screen.findByRole("button", { name: "Download backup" }),
  );
  const busy = await screen.findByRole("button", {
    name: "Making the backup…",
  });
  // Busy, never disabled: that would drop the keyboard's focus.
  expect(busy).toHaveProperty("disabled", false);
  expect(busy.getAttribute("aria-busy")).toBe("true");
  fireEvent.click(busy);

  expect(exportBackup).toHaveBeenCalledTimes(1);
});

test("a backup that cannot be made says why", async () => {
  exportBackup.mockRejectedValue({ detail: "The drive is too full." });
  renderPage();

  fireEvent.click(
    await screen.findByRole("button", { name: "Download backup" }),
  );

  expect((await screen.findByRole("alert")).textContent).toBe(
    "The drive is too full.",
  );
  expect(saved).toEqual([]);
});

test("a chosen backup is sent only once the reader has confirmed it", async () => {
  restoreBackup.mockResolvedValue({ data: WAITING });
  renderPage();

  const file = await choose();
  expect(
    screen.getByText(
      /"my backup\.zip" replaces everything when Wingman next starts/,
    ),
  ).toBeTruthy();
  expect(restoreBackup).not.toHaveBeenCalled();
  confirm();

  // What to do now, the way back in included.
  await screen.findByText(/\(Wingman 2\.0\.0\) is ready to be restored\./);
  expect(restoreBackup.mock.calls[0][0].body).toEqual({ file });
  expect(screen.getByText("Start Wingman again.")).toBeTruthy();
  expect(
    screen.getByText(/Log in here with an account from the backup\./),
  ).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a backup taken back in the dialog is not sent", async () => {
  renderPage();

  await choose();
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  expect(screen.queryByRole("dialog")).toBeNull();
  expect(restoreBackup).not.toHaveBeenCalled();
});

test("a file past the cap is not sent at all", async () => {
  renderPage();

  await choose(NOTHING.max_bytes + 1);

  expect(screen.getByRole("alert").textContent).toMatch(
    /^That file is larger than 2 GB/,
  );
  expect(screen.queryByRole("dialog")).toBeNull();
});

test("a refused backup says why in the backend's own words", async () => {
  const sentence =
    "This backup was made by a newer Wingman (3.0.0). Update Wingman first, then restore the backup.";
  restoreBackup.mockRejectedValue({ detail: sentence });
  renderPage();

  await choose();
  confirm();

  expect((await screen.findByRole("alert")).textContent).toBe(sentence);
});

test("an upload that never arrived has a sentence of its own", async () => {
  restoreBackup.mockRejectedValue(new TypeError("Failed to fetch"));
  renderPage();

  await choose();
  confirm();

  expect((await screen.findByRole("alert")).textContent).toBe(
    "Could not send that backup to Wingman. Try again.",
  );
});

test("a waiting restore can be canceled", async () => {
  getBackupStatus.mockResolvedValue({ data: WAITING });
  discardRestore.mockResolvedValue({ data: undefined });
  renderPage();

  const cancel = await screen.findByRole("button", { name: "Cancel restore" });
  cancel.focus();
  fireEvent.click(cancel);

  await waitFor(() =>
    expect(screen.queryByText(/is ready to be restored/)).toBeNull(),
  );
  expect(discardRestore).toHaveBeenCalledTimes(1);
  // The button left with its own press, and the keyboard stays in the section.
  await waitFor(() =>
    expect(document.activeElement?.textContent).toBe("Restore a backup"),
  );
});

test("after the restart the page says what was restored", async () => {
  getBackupStatus.mockResolvedValue({
    data: {
      ...NOTHING,
      previous_data: "before-restore",
      last_restore: {
        outcome: "applied",
        finished_at: "2026-12-25T13:00:00Z",
        created_at: "2026-12-24T12:00:00Z",
        app_version: "2.0.0",
        error: null,
      },
    } satisfies BackupStatus,
  });
  renderPage();

  // The day and the time depend on where the test runs.
  const at = (moment: string) => `${cardDate(moment)}, ${shortTime(moment)}`;
  await screen.findByText(
    `The backup of ${at("2026-12-24T12:00:00Z")} (Wingman 2.0.0) was restored on ${at("2026-12-25T13:00:00Z")}.`,
  );
  expect(screen.getByText(/before-restore folder/)).toBeTruthy();
  expect(
    screen
      .getByRole("link", { name: /How to take back a restore/ })
      .getAttribute("href"),
  ).toMatch(/\/settings\/backup\/#take-back-a-restore$/);
});

test("a restore that failed says why and that nothing changed", async () => {
  getBackupStatus.mockResolvedValue({
    data: {
      ...NOTHING,
      last_restore: {
        outcome: "failed",
        finished_at: "2026-12-25T13:00:00Z",
        created_at: null,
        app_version: null,
        error: "This backup is damaged.",
      },
    } satisfies BackupStatus,
  });
  renderPage();

  await screen.findByText(
    "The backup could not be restored, so everything stayed as it was. This backup is damaged.",
  );
});

test("the download stays open while the status cannot be read", async () => {
  getBackupStatus.mockRejectedValue(new TypeError("Failed to fetch"));
  renderPage();

  await screen.findByRole("button", { name: "Try again" });
  expect(screen.getByRole("button", { name: "Download backup" })).toBeTruthy();
});

test("the focus goes to the section's heading when a second try succeeds", async () => {
  getBackupStatus.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  renderPage();

  const again = await screen.findByRole("button", { name: "Try again" });
  again.focus();
  fireEvent.click(again);

  await fileInput();
  await waitFor(() =>
    expect(document.activeElement?.textContent).toBe("Restore a backup"),
  );
});

test("the host is told that its screen comes back by itself", async () => {
  getMe.mockResolvedValue(
    meResponse(["backup.manage"], { ...AS.host, is_host: true }),
  );
  getBackupStatus.mockResolvedValue({ data: WAITING });
  renderPage();

  await screen.findByText(
    /The host screen opens on the karaoke PC\. If it does not, open the host link/,
  );
  expect(screen.queryByText(/Log in here/)).toBeNull();
});

const APPLIED: BackupStatus["last_restore"] = {
  outcome: "applied",
  finished_at: "2026-12-25T13:00:00Z",
  created_at: "2026-12-24T12:00:00Z",
  app_version: "2.0.0",
  error: null,
};

test.each<[string, Partial<BackupStatus>]>([
  ["after a restore", { last_restore: APPLIED }],
  [
    "after a later one failed",
    { last_restore: { ...APPLIED, outcome: "failed", error: "Damaged." } },
  ],
  ["while another waits", { ...WAITING, last_restore: APPLIED }],
  ["with nothing said about it", {}],
])("the page names the folder of the replaced data %s", async (_, state) => {
  getBackupStatus.mockResolvedValue({
    data: { ...NOTHING, ...state, previous_data: "before-restore-new" },
  });
  renderPage();

  await screen.findByText(
    /^The data a restore replaced is in the before-restore-new folder/,
  );
  expect(
    screen.getAllByRole("link", { name: /How to take back a restore/ }),
  ).toHaveLength(1);
});

test("replaced data that is gone is not mentioned", async () => {
  getBackupStatus.mockResolvedValue({
    data: { ...NOTHING, last_restore: APPLIED },
  });
  renderPage();

  await screen.findByText(/was restored on/);
  expect(screen.queryByText(/The data a restore replaced/)).toBeNull();
});

test("the same file can be chosen again", async () => {
  renderPage();
  const input = await fileInput();
  // jsdom lets nobody fill a file input, so what is written to it is watched.
  const written: string[] = [];
  Object.defineProperty(input, "value", {
    configurable: true,
    get: () => "C:\\fakepath\\my backup.zip",
    set: (value: string) => written.push(value),
  });

  await choose();

  expect(written).toEqual([""]);
});

test("no second backup is chosen while one is being checked", async () => {
  restoreBackup.mockReturnValue(new Promise(() => {}));
  renderPage();

  await choose();
  confirm();

  const busy = await fileInput("Checking the backup…");
  expect(busy.getAttribute("aria-busy")).toBe("true");
  // Busy, never disabled, and the click that would open the dialog is undone.
  expect(busy.disabled).toBe(false);
  expect(fireEvent.click(busy)).toBe(false);
});

test("a restore that cannot be canceled says why and still waits", async () => {
  getBackupStatus.mockResolvedValue({ data: WAITING });
  discardRestore.mockRejectedValue({
    detail: "Another program is in the way.",
  });
  renderPage();

  fireEvent.click(
    await screen.findByRole("button", { name: "Cancel restore" }),
  );

  expect((await screen.findByRole("alert")).textContent).toBe(
    "Another program is in the way.",
  );
  expect(screen.getByText(/is ready to be restored/)).toBeTruthy();
});

test("a refused backup leaves the one that waits", async () => {
  getBackupStatus.mockResolvedValue({ data: WAITING });
  restoreBackup.mockRejectedValue({ detail: "This backup is damaged." });
  renderPage();

  await choose(2048, "Choose another backup…");
  confirm();

  expect((await screen.findByRole("alert")).textContent).toBe(
    "This backup is damaged.",
  );
  expect(screen.getByText(/is ready to be restored/)).toBeTruthy();
  expect(screen.getByRole("button", { name: "Cancel restore" })).toBeTruthy();
});
