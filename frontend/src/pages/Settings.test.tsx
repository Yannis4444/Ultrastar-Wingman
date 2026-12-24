import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { LoudnessPassStatus, SettingRead } from "../api";
import { BUNDLED_USDX_NOTE } from "../errors";
import { LOUDNESS_PASS_NOTE } from "../loudness";
import { readOpenFolds } from "../settings";
import { AS, MEMBER_OF, meResponse, userRead } from "../test/auth";
import { FakeSocket } from "../test/fakeSocket";
import Settings from "./Settings";

const {
  listSettings,
  updateSetting,
  getMe,
  getJoinInfo,
  launchUsdx,
  listVideoQualityPresets,
  usdxStatus,
  readLoudnessPass,
  startLoudnessPass,
  stopLoudnessPass,
} = vi.hoisted(() => ({
  listSettings: vi.fn(),
  updateSetting: vi.fn(),
  getMe: vi.fn(),
  getJoinInfo: vi.fn(),
  launchUsdx: vi.fn(),
  listVideoQualityPresets: vi.fn(),
  usdxStatus: vi.fn(),
  readLoudnessPass: vi.fn(),
  startLoudnessPass: vi.fn(),
  stopLoudnessPass: vi.fn(),
}));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  listSettings,
  updateSetting,
  getMe,
  getJoinInfo,
  // Never the real one: a test must not start Ultrastar Deluxe.
  launchUsdx,
  listVideoQualityPresets,
  usdxStatus,
  readLoudnessPass,
  startLoudnessPass,
  stopLoudnessPass,
}));

const HIGH_FORMAT = "bestvideo[ext=mp4][height<=1080]+bestaudio[ext=m4a]";
const MEDIUM_FORMAT = "bestvideo[ext=mp4][height<=720]+bestaudio[ext=m4a]";

function setting(overrides: Partial<SettingRead>): SettingRead {
  return {
    key: "songs.directory",
    value: "",
    value_type: "str",
    default: "",
    group: "Songs",
    description: "Where the songs live.",
    secret: false,
    advanced: false,
    choices: null,
    is_set: false,
    ...overrides,
  };
}

const DIRECTORY = setting({ value: "C:/songs", is_set: true });
const ADDITIONAL = setting({
  key: "songs.additional_directories",
  description: "Further directories, one path per line.",
  advanced: true,
});
const USERNAME = setting({
  key: "usdb.username",
  group: "Downloads",
  description: "The USDB account.",
});
const PASSWORD = setting({
  key: "usdb.password",
  group: "Downloads",
  value: null,
  default: null,
  secret: true,
  is_set: true,
  description: "Password of the USDB account.",
});
const PARALLEL = setting({
  key: "downloads.parallel",
  group: "Downloads",
  value_type: "int",
  value: 5,
  default: 2,
  is_set: true,
  description: "How many downloads run at once.",
});
const OVERWRITE = setting({
  key: "downloads.overwrite",
  group: "Downloads",
  value_type: "bool",
  value: false,
  default: false,
  description: "Replace an existing song.",
});

const BASE_PATH = setting({
  key: "usdx.base_path",
  group: "Ultrastar Deluxe",
  description: "Where Ultrastar Deluxe is installed.",
});
const QUALITY = setting({
  key: "downloads.video_format",
  group: "Downloads",
  value: HIGH_FORMAT,
  default: HIGH_FORMAT,
  description: "Which YouTube stream yt-dlp downloads.",
});

const JOIN_URL = setting({
  key: "host.join_url",
  group: "Host screen",
  description: "The address guests open on their phones — empty picks one.",
});

const SETTINGS: SettingRead[] = [
  JOIN_URL,
  DIRECTORY,
  ADDITIONAL,
  BASE_PATH,
  USERNAME,
  PASSWORD,
  PARALLEL,
  OVERWRITE,
  QUALITY,
];

const PRESETS = {
  presets: [
    {
      key: "best",
      label: "Best available",
      description: "Whatever YouTube has.",
      video_format: "bestvideo*+bestaudio/best",
    },
    {
      key: "high",
      label: "High (1080p)",
      description: "Full HD.",
      video_format: HIGH_FORMAT,
    },
    {
      key: "medium",
      label: "Medium (720p)",
      description: "Half the size.",
      video_format: MEDIUM_FORMAT,
    },
  ],
};

function renderSettings(
  address:
    string | { pathname: string; hash?: string; state?: unknown } = "/settings",
) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[address]}>
        <Settings />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Opens or closes a `<details>` the way a browser does: the attribute, then
    the `toggle` event the page listens for. */
function toggle(details: Element, open: boolean): void {
  (details as HTMLDetailsElement).open = open;
  fireEvent(details, new Event("toggle"));
}

/**
 * The page with every group opened, as a reader who went through it has it:
 * what the tests of single fields start from. The groups' own folds stay as
 * the page drew them.
 */
async function renderOpen(address?: string) {
  const view = renderSettings(address);
  await screen.findAllByRole("group");
  for (const group of document.querySelectorAll("details.settings-group"))
    toggle(group, true);
  return view;
}

/** The names of the page's groups, in the order they are drawn. */
function groupNames(): (string | null | undefined)[] {
  return [...document.querySelectorAll("details.settings-group")].map(
    (group) => group.querySelector(".settings-group-name")?.textContent,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  window.localStorage.clear();
  vi.stubGlobal("WebSocket", FakeSocket);
  listSettings.mockResolvedValue({ data: SETTINGS });
  getJoinInfo.mockResolvedValue({ data: { url: "http://192.168.0.10:8080" } });
  listVideoQualityPresets.mockResolvedValue({ data: PRESETS });
  usdxStatus.mockResolvedValue({
    data: { configured: true, problems: [], bundled: false, usdx_dir: null },
  });
  // Never the real ones: a test must not rewrite anybody's songs.
  readLoudnessPass.mockResolvedValue({ data: loudnessPass() });
  getMe.mockResolvedValue(
    meResponse(["settings.view", "settings.manage"], {
      user: userRead({ groups: MEMBER_OF.admin }),
      ...AS.admin,
    }),
  );
});

afterEach(() => vi.unstubAllGlobals());

test("the page has a back link to the user page", async () => {
  await renderOpen();

  expect(await screen.findByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    "/user",
  );
  expect(screen.getByRole("heading", { name: "Settings" })).toBeVisible();
});

test("settings that did not load say so, with a way to ask again", async () => {
  listSettings.mockRejectedValueOnce(new Error("offline"));
  renderSettings();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load the settings.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));

  expect(await screen.findAllByRole("group")).not.toHaveLength(0);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("the back link returns to the page that sent the host here", async () => {
  // What the setup dialog and a failed download's help link pass along
  // (`backLink.ts`): the host fixes one setting and is back where they were.
  renderSettings({
    pathname: "/settings",
    hash: "#usdx.base_path",
    state: { back: "/songs" },
  });

  expect(await screen.findByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    "/songs",
  );
});

test("the sections are ordered by need and carry no count", async () => {
  await renderOpen();

  await screen.findByText("Songs");
  // Only the sections themselves — a group's own "Advanced" half is a
  // `<details>` too, and it is not one of them. What a song cannot start
  // without comes first, what most hosts never open last.
  expect(groupNames()).toEqual([
    "Ultrastar Deluxe",
    "Songs",
    "Downloads",
    "Host screen",
  ]);
  // The count was wrong wherever one setting rendered several rows.
  expect(screen.queryByText("1")).not.toBeInTheDocument();
});

test("every group becomes a section with human labels and help text", async () => {
  await renderOpen();

  expect(await screen.findByText("Songs")).toBeInTheDocument();
  for (const group of ["Ultrastar Deluxe", "Downloads", "Host screen"]) {
    expect(screen.getByText(group)).toBeInTheDocument();
  }
  // The label is derived from the key — the raw key is never the label.
  expect(screen.getByLabelText("Songs folder")).toHaveValue("C:/songs");
  expect(screen.queryByText("songs.directory")).not.toBeInTheDocument();
  expect(screen.getByLabelText("USDB username")).toBeInTheDocument();
  expect(screen.getByText("How many downloads run at once.")).toBeVisible();
  // One entry per line: the key says so (`settings.ts`), not the description.
  expect(screen.getByLabelText("Other song folders").tagName).toBe("TEXTAREA");
});

test("a setting whose help lives elsewhere links to it after its description", async () => {
  const ARGUMENTS = setting({
    key: "downloads.ytdlp_arguments",
    group: "Downloads",
    value: null,
    secret: true,
    advanced: true,
    description: "Extra yt-dlp options for every download.",
  });
  listSettings.mockResolvedValue({ data: [...SETTINGS, ARGUMENTS] });
  await renderOpen();

  const help = await screen.findByRole("link", {
    name: "Help with yt-dlp options",
  });
  expect(help).toHaveAttribute(
    "href",
    "https://yannis4444.github.io/Ultrastar-Wingman/help/downloads/#pass-your-own-options-to-yt-dlp",
  );
  expect(help).toHaveAttribute("target", "_blank");
  expect(help).toHaveAttribute("rel", "noopener noreferrer");
  // After the backend's words, in the line the input is described by.
  const description = help.closest("p");
  expect(description).toHaveTextContent(
    "Extra yt-dlp options for every download. Help with yt-dlp options",
  );
  expect(screen.getByLabelText("Extra yt-dlp options")).toHaveAttribute(
    "aria-describedby",
    description?.id,
  );

  // The USDB account is made on the site itself.
  expect(
    screen.getByRole("link", { name: "Open usdb.animux.de" }),
  ).toHaveAttribute("href", "https://usdb.animux.de/");
  // One link each, and none on a setting with nothing to link to.
  expect(screen.getAllByRole("link", { name: /yt-dlp|usdb/i })).toHaveLength(2);
});

test("a reader who may not change the settings still gets the links", async () => {
  getMe.mockResolvedValue(
    meResponse(["settings.view"], {
      user: userRead({ groups: MEMBER_OF.user }),
      ...AS.user,
    }),
  );
  await renderOpen();

  expect(await screen.findByLabelText("USDB username")).toBeDisabled();
  expect(
    screen.getByRole("link", { name: "Open usdb.animux.de" }),
  ).toBeInTheDocument();
});

const COOKIES = setting({
  key: "downloads.cookies_from_browser",
  group: "Downloads",
  description: "Whose cookies yt-dlp borrows.",
  choices: ["", "firefox", "chrome", "netscape"],
});

test("a setting that takes one of a list is a select, saved on the change", async () => {
  listSettings.mockResolvedValue({ data: [COOKIES] });
  let answer: (value: unknown) => void = () => {};
  updateSetting.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  await renderOpen();

  const select = await screen.findByLabelText("Browser cookies");
  expect(select.tagName).toBe("SELECT");
  expect(select).toHaveClass("text-input-quiet");
  expect(select).toHaveDisplayValue("Not selected");
  // The names of the frontend, and the raw value where it has none.
  expect(
    [...select.querySelectorAll("option")].map((option) => option.textContent),
  ).toEqual(["Not selected", "Firefox", "Chrome", "netscape"]);
  expect(
    screen.queryByRole("button", { name: "Reset Browser cookies" }),
  ).not.toBeInTheDocument();

  fireEvent.change(select, { target: { value: "firefox" } });

  await waitFor(() =>
    expect(updateSetting.mock.calls[0][0]).toMatchObject({
      path: { key: "downloads.cookies_from_browser" },
      body: { value: "firefox" },
    }),
  );
  // The choice stands while it is being saved, and the select is busy, not
  // disabled: the keyboard stays where it is.
  await waitFor(() => expect(select).toHaveAttribute("aria-busy", "true"));
  expect(select).toBeEnabled();
  expect(select).toHaveDisplayValue("Firefox");

  answer({ data: { ...COOKIES, value: "firefox", is_set: true } });
  expect(await screen.findByRole("status")).toHaveTextContent("Saved");
  expect(select).toHaveDisplayValue("Firefox");
  expect(
    screen.getByRole("button", { name: "Reset Browser cookies" }),
  ).toHaveAttribute("title", "Reset to Not selected");
});

test("a refused choice goes back to the stored one and says why", async () => {
  listSettings.mockResolvedValue({ data: [COOKIES] });
  updateSetting.mockRejectedValue({
    detail: "Choose one of: empty, firefox.",
  });
  await renderOpen();

  const select = await screen.findByLabelText("Browser cookies");
  fireEvent.change(select, { target: { value: "netscape" } });

  expect(await screen.findByRole("alert")).toHaveTextContent("Choose one of");
  expect(select).toHaveDisplayValue("Not selected");
});

test("a reader who may not change the settings sees the choice, disabled", async () => {
  listSettings.mockResolvedValue({ data: [{ ...COOKIES, value: "firefox" }] });
  getMe.mockResolvedValue(meResponse(["settings.view"]));
  await renderOpen();

  const select = await screen.findByLabelText("Browser cookies");
  expect(select).toBeDisabled();
  expect(select).toHaveDisplayValue("Firefox");
});

describe("a link to one setting", () => {
  const scrolled: Element[] = [];

  beforeEach(() => {
    scrolled.length = 0;
    // jsdom has no layout and no `scrollIntoView`.
    Element.prototype.scrollIntoView = function () {
      scrolled.push(this);
    };
  });

  afterEach(() => {
    Reflect.deleteProperty(Element.prototype, "scrollIntoView");
  });

  test("scrolls to its row and focuses its control, not its reset", async () => {
    renderSettings("/settings#downloads.parallel");

    const input = await screen.findByLabelText("Downloads at once");
    await waitFor(() => expect(input).toHaveFocus());
    expect(scrolled).toEqual([input.closest(".setting-field")]);
  });

  test("unfolds the Advanced half it is in", async () => {
    renderSettings("/settings#songs.additional_directories");

    const input = await screen.findByLabelText("Other song folders");
    await waitFor(() => expect(input).toHaveFocus());
    expect(input).toBeVisible();
    expect(input.closest("details")).toHaveClass("settings-advanced");
  });

  test("does not remember a fold it opened as the reader's own", async () => {
    const view = renderSettings("/settings#songs.additional_directories");
    const input = await screen.findByLabelText("Other song folders");
    await waitFor(() => expect(input).toHaveFocus());
    const fold = input.closest("details") as HTMLDetailsElement;
    // The browser's own `toggle` for what the link opened.
    fireEvent(fold, new Event("toggle"));
    expect(fold.open).toBe(true);
    expect(readOpenFolds()).toEqual(new Set());

    // Closed and opened by the reader, it is theirs.
    toggle(fold, false);
    toggle(fold, true);
    expect(readOpenFolds()).toEqual(new Set(["Songs"]));
    view.unmount();
  });

  test("reaches a setting with a field of its own", async () => {
    renderSettings("/settings#downloads.video_format");

    await screen.findByText("Video quality");
    await waitFor(() => expect(scrolled).toHaveLength(1));
    expect(scrolled[0]).toContainElement(screen.getByText("Video quality"));
  });

  test("lands on the chosen option of a list of radios, however late the list arrives", async () => {
    // The presets answer after the row was focused: the field swaps its text
    // box for the radios, and the focus must not be left on the body.
    let answer: (value: unknown) => void = () => {};
    listVideoQualityPresets.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderSettings("/settings#downloads.video_format");

    const box = await screen.findByLabelText("yt-dlp format string");
    await waitFor(() => expect(box).toHaveFocus());

    answer({ data: PRESETS });

    // The stored format is the 1080p preset's: that radio, not the first.
    const chosen = await screen.findByLabelText("High (1080p)");
    await waitFor(() => expect(chosen).toHaveFocus());
    expect(chosen).toBeChecked();
    expect(scrolled).toHaveLength(1);
  });

  test("leaves the focus alone once the reader has gone on to another field", async () => {
    let answer: (value: unknown) => void = () => {};
    listVideoQualityPresets.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    renderSettings("/settings#downloads.video_format");
    const box = await screen.findByLabelText("yt-dlp format string");
    await waitFor(() => expect(box).toHaveFocus());

    const other = screen.getByLabelText("USDB username");
    other.focus();
    answer({ data: PRESETS });

    await screen.findByLabelText("High (1080p)");
    expect(other).toHaveFocus();
  });

  test("focuses the row where the control is disabled", async () => {
    getMe.mockResolvedValue(meResponse(["settings.view"]));
    renderSettings("/settings#downloads.parallel");

    const input = await screen.findByLabelText("Downloads at once");
    await waitFor(() => expect(input.closest(".setting-field")).toHaveFocus());
  });

  test("does nothing for a setting there is not", async () => {
    renderSettings("/settings#no.such_setting");

    await screen.findByLabelText("Downloads at once");
    expect(scrolled).toEqual([]);
    expect(document.body).toHaveFocus();
  });
});

test("a text setting is saved on blur", async () => {
  updateSetting.mockResolvedValue({
    data: { ...USERNAME, value: "singer", is_set: true },
  });
  await renderOpen();

  const input = await screen.findByLabelText("USDB username");
  fireEvent.change(input, { target: { value: "singer" } });
  fireEvent.blur(input);

  await waitFor(() =>
    expect(updateSetting.mock.calls[0][0]).toMatchObject({
      path: { key: "usdb.username" },
      body: { value: "singer" },
    }),
  );
  expect(await screen.findByRole("status")).toHaveTextContent("Saved");
});

test("an unchanged field is not saved", async () => {
  await renderOpen();

  const input = await screen.findByLabelText("Songs folder");
  fireEvent.change(input, { target: { value: "C:/songs" } });
  fireEvent.blur(input);

  expect(updateSetting).not.toHaveBeenCalled();
});

test("a number setting sends a number, not a string", async () => {
  updateSetting.mockResolvedValue({
    data: { ...PARALLEL, value: 4 },
  });
  await renderOpen();

  const input = await screen.findByLabelText("Downloads at once");
  fireEvent.change(input, { target: { value: "4" } });
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() =>
    expect(updateSetting.mock.calls[0][0].body).toEqual({ value: 4 }),
  );
});

test("an input has the line under its label to itself, a toggle has not", async () => {
  await renderOpen();

  // Labels vary far more in length than values do: sharing the line gave every
  // box a different width. A checkbox is the exception, see SettingField.
  const input = await screen.findByLabelText("USDB username");
  const control = input.parentElement;
  expect(control).toHaveClass("setting-control");
  // The label's line is a line of its own, above the box.
  expect(control?.previousElementSibling).toHaveClass("setting-row");
  expect(control?.querySelectorAll("*")).toHaveLength(1);

  const toggle = screen.getByLabelText("Overwrite");
  const field = toggle.closest(".setting-field");
  expect(toggle.closest(".setting-row")).toContainElement(
    screen.getByText("Overwrite"),
  );
  expect(field?.querySelector(".setting-control")).toBeNull();
});

test("the acknowledgement sits on the label's line, not on the input's", async () => {
  updateSetting.mockResolvedValue({
    data: { ...USERNAME, value: "singer", is_set: true },
  });
  await renderOpen();

  const input = await screen.findByLabelText("USDB username");
  fireEvent.change(input, { target: { value: "singer" } });
  fireEvent.blur(input);

  const saved = await screen.findByText("Saved");
  const row = saved.closest(".setting-row");
  expect(row).toContainElement(screen.getByText("USDB username"));
  expect(row).not.toContainElement(input);
});

test("the reset button stands on the label's line, above the input", async () => {
  await renderOpen();

  const reset = await screen.findByRole("button", {
    name: "Reset Downloads at once",
  });
  const row = reset.closest(".setting-row");
  expect(row).toContainElement(screen.getByText("Downloads at once"));
  expect(row).not.toContainElement(screen.getByLabelText("Downloads at once"));
  // The slot "Saved" will take is already there, so the button does not slide
  // the moment a save is acknowledged.
  expect(row?.querySelector(".setting-saved")).toBeInTheDocument();
});

test("a toggle saves immediately", async () => {
  updateSetting.mockResolvedValue({
    data: { ...OVERWRITE, value: true, is_set: true },
  });
  await renderOpen();

  fireEvent.click(await screen.findByLabelText("Overwrite"));

  await waitFor(() =>
    expect(updateSetting.mock.calls[0][0]).toMatchObject({
      path: { key: "downloads.overwrite" },
      body: { value: true },
    }),
  );
});

test("a configured secret shows a placeholder and never its value", async () => {
  await renderOpen();

  const input = await screen.findByLabelText("USDB password");
  expect(input).toHaveAttribute("type", "password");
  expect(input).toHaveValue("");
  expect(input).toHaveAttribute("placeholder", "(unchanged)");
  // An empty box means "keep it" — only Clear removes a secret.
  fireEvent.blur(input);
  expect(updateSetting).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Clear USDB password" }));
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));
  await waitFor(() =>
    expect(updateSetting.mock.calls[0][0]).toMatchObject({
      path: { key: "usdb.password" },
      body: { value: null },
    }),
  );
});

test("clearing a secret does not first save what was typed", async () => {
  await renderOpen();

  fireEvent.change(await screen.findByLabelText("USDB password"), {
    target: { value: "hunter2" },
  });
  const clear = screen.getByRole("button", { name: "Clear USDB password" });
  // The button refuses the focus change (preventDefault -> `false`), so the
  // field's blur-save never runs and the typed secret stays in the browser.
  expect(fireEvent.mouseDown(clear)).toBe(false);
  fireEvent.click(clear);
  fireEvent.click(screen.getByRole("button", { name: "Clear" }));

  await waitFor(() => expect(updateSetting).toHaveBeenCalledTimes(1));
  expect(updateSetting.mock.calls[0][0].body).toEqual({ value: null });
});

test("a stored secret is cleared only after the reader said so", async () => {
  await renderOpen();

  const input = await screen.findByLabelText("USDB password");
  input.focus();
  fireEvent.change(input, { target: { value: "hunter2" } });
  fireEvent.click(screen.getByRole("button", { name: "Clear USDB password" }));

  const question = screen.getByRole("dialog", { name: "Clear USDB password" });
  expect(question).toHaveTextContent(
    "Wingman cannot search USDB or download songs until you type the password again.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  // Neither the question nor the focus it took wrote anything, and what was
  // typed is still there, under the keyboard.
  expect(updateSetting).not.toHaveBeenCalled();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(input).toHaveValue("hunter2");
  expect(input).toHaveFocus();
});

test("an unset secret has no placeholder and nothing to clear", async () => {
  listSettings.mockResolvedValue({ data: [{ ...PASSWORD, is_set: false }] });
  await renderOpen();

  const input = await screen.findByLabelText("USDB password");
  expect(input).not.toHaveAttribute("placeholder");
  expect(
    screen.queryByRole("button", { name: "Clear USDB password" }),
  ).not.toBeInTheDocument();
});

test("reset to default sends null and only shows up on a changed setting", async () => {
  updateSetting.mockResolvedValue({
    data: { ...PARALLEL, value: 2, is_set: false },
  });
  await renderOpen();

  fireEvent.click(
    await screen.findByRole("button", { name: "Reset Downloads at once" }),
  );

  await waitFor(() =>
    expect(updateSetting.mock.calls[0][0]).toMatchObject({
      path: { key: "downloads.parallel" },
      body: { value: null },
    }),
  );
  // Back at its default, so there is nothing left to reset.
  expect(
    screen.queryByRole("button", { name: "Reset Downloads at once" }),
  ).not.toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Reset Overwrite" }),
  ).not.toBeInTheDocument();
});

test("a reset that answers with a folder shows it at once and offers no second reset", async () => {
  // A Wingman with its own Ultrastar Deluxe: the songs folder's default is
  // that one's own, and a reset stores it rather than emptying the field.
  const BUNDLED_SONGS = "C:/Wingman/usdx/songs";
  listSettings.mockResolvedValue({
    data: [{ ...DIRECTORY, default: BUNDLED_SONGS }],
  });
  updateSetting.mockResolvedValue({
    data: { ...DIRECTORY, value: BUNDLED_SONGS, default: BUNDLED_SONGS },
  });
  await renderOpen();

  const reset = await screen.findByRole("button", {
    name: "Reset Songs folder",
  });
  expect(reset).toHaveAttribute("title", `Reset to ${BUNDLED_SONGS}`);
  fireEvent.click(reset);

  expect(await screen.findByDisplayValue(BUNDLED_SONGS)).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Reset Songs folder" }),
  ).not.toBeInTheDocument();
});

test("the default value is part of the reset button", async () => {
  await renderOpen();

  expect(
    await screen.findByRole("button", { name: "Reset Downloads at once" }),
  ).toHaveAttribute("title", "Reset to 2");
});

test("a rejected value is reported at its own field", async () => {
  updateSetting.mockRejectedValue({
    detail: "Enter a whole number.",
  });
  await renderOpen();

  const input = await screen.findByLabelText("Downloads at once");
  fireEvent.change(input, { target: { value: "2.5" } });
  fireEvent.blur(input);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Enter a whole number.",
  );
});

test("the Host section carries the join URL and the address it produces", async () => {
  await renderOpen();

  const input = await screen.findByLabelText("Address for phones");
  expect(input).toHaveValue("");
  expect(input).toHaveClass("text-input-quiet");
  // Empty means "guess it", and the guess is the one thing the registry's own
  // description cannot say — the QR code and this line come from `/join`.
  expect(
    await screen.findByText(/Guests open http:\/\/192\.168\.0\.10:8080\./),
  ).toBeVisible();
});

test("a join URL no phone could open is refused at its own field", async () => {
  updateSetting.mockRejectedValue({
    detail: "The address has to start with http:// or https://.",
  });
  await renderOpen();

  const input = await screen.findByLabelText("Address for phones");
  fireEvent.change(input, { target: { value: "ftp://nope" } });
  fireEvent.blur(input);

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "The address has to start with http:// or https://.",
  );
});

test("a saved join URL refetches the address the QR code will carry", async () => {
  updateSetting.mockResolvedValue({
    data: { ...JOIN_URL, value: "http://party.local:1234", is_set: true },
  });
  await renderOpen();

  const input = await screen.findByLabelText("Address for phones");
  getJoinInfo.mockResolvedValue({ data: { url: "http://party.local:1234" } });
  fireEvent.change(input, { target: { value: "http://party.local:1234" } });
  fireEvent.blur(input);

  FakeSocket.deliver({
    event: "setting.changed",
    key: "host.join_url",
    value: null,
  });

  expect(
    await screen.findByText(/Guests open http:\/\/party\.local:1234\./),
  ).toBeVisible();
});

test("a setting a normal setup never touches is folded away in its group", async () => {
  await renderOpen();

  // Inside Songs, not in an "Advanced" section of its own: what a setting
  // belongs to does not change, only how loudly it is shown.
  const advanced = (await screen.findByText("Other song folders")).closest(
    "details",
  );
  expect(advanced).toHaveClass("settings-advanced");
  expect(advanced?.parentElement).toHaveClass("settings-group");
  expect(screen.getByLabelText("Other song folders")).not.toBeVisible();
  expect(screen.getByLabelText("Songs folder")).toBeVisible();
  // A group whose settings are all ordinary keeps no empty toggle.
  expect(screen.getAllByText("Advanced")).toHaveLength(1);

  fireEvent.click(screen.getByText("Advanced"));

  expect(screen.getByLabelText("Other song folders")).toBeVisible();
});

test("view-only access disables every input", async () => {
  getMe.mockResolvedValue(
    meResponse(["settings.view"], {
      user: userRead({ groups: MEMBER_OF.user }),
      ...AS.user,
    }),
  );
  await renderOpen();

  expect(await screen.findByLabelText("Songs folder")).toBeDisabled();
  expect(screen.getByLabelText("Other song folders")).toBeDisabled();
  expect(screen.getByLabelText("USDB password")).toBeDisabled();
  expect(screen.getByLabelText("Overwrite")).toBeDisabled();
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
  expect(
    screen.getByText("You can see the settings but not change them."),
  ).toBeInTheDocument();
});

test("without settings.view the page explains itself instead of asking", async () => {
  getMe.mockResolvedValue(meResponse(["songs.view"]));
  renderSettings();

  expect(
    await screen.findByText(/Wingman's settings are for the host. Log in/),
  ).toBeInTheDocument();
  expect(listSettings).not.toHaveBeenCalled();
});

test("somebody who is logged in is not told to log in", async () => {
  getMe.mockResolvedValue(meResponse(["songs.view"], { user: userRead() }));
  renderSettings();

  expect(
    await screen.findByText(
      "You may not see Wingman's settings. Ask the host for access.",
    ),
  ).toBeInTheDocument();
});

test("a broadcast from another browser updates the fields", async () => {
  await renderOpen();
  await screen.findByLabelText("Songs folder");

  // The event names the setting alone: the page asks for the value.
  listSettings.mockResolvedValue({
    data: SETTINGS.map((row) =>
      row.key === "songs.directory" ? { ...row, value: "D:/other" } : row,
    ),
  });
  FakeSocket.deliver({
    event: "setting.changed",
    key: "songs.directory",
    value: null,
  });

  expect(await screen.findByDisplayValue("D:/other")).toBeInTheDocument();
});

test("the USDX section offers to run Ultrastar Deluxe and says why", async () => {
  launchUsdx.mockResolvedValue({ data: { started: true } });
  await renderOpen();

  expect(await screen.findByText("Open Ultrastar Deluxe")).toBeVisible();
  expect(
    screen.getByText(/microphones, can only be changed in Ultrastar Deluxe/),
  ).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Open" }));

  expect(await screen.findByRole("button", { name: "Started" })).toBeVisible();
  expect(launchUsdx).toHaveBeenCalledTimes(1);
});

test("an Ultrastar Deluxe that was already up is not reported as an error", async () => {
  launchUsdx.mockResolvedValue({ data: { started: false } });
  await renderOpen();

  fireEvent.click(await screen.findByRole("button", { name: "Open" }));

  expect(await screen.findByRole("button", { name: "Running" })).toBeVisible();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("the button that opens Ultrastar Deluxe ends its row and answers in place", async () => {
  launchUsdx.mockResolvedValue({ data: { started: true } });
  await renderOpen();

  const launch = await screen.findByRole("button", { name: "Open" });
  const row = launch.closest(".setting-row");
  // The last thing on the label's line, where a reset stands: no slot after
  // it that would keep it off the row's edge.
  expect(row?.lastElementChild).toBe(launch);
  expect(row).toContainElement(screen.getByText("Open Ultrastar Deluxe"));

  fireEvent.click(launch);

  // The same button says it, at the width the class gives every word, and a
  // live region says it to a screen reader.
  await waitFor(() => expect(launch).toHaveTextContent("Started"));
  expect(launch).toHaveClass("run-usdx-button");
  expect(screen.getByRole("status")).toHaveTextContent("Started");
});

test("a running song is why Ultrastar Deluxe could not be started", async () => {
  launchUsdx.mockRejectedValue({ detail: "already_playing" });
  await renderOpen();

  fireEvent.click(await screen.findByRole("button", { name: "Open" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "A song is playing right now",
  );
});

test("an unconfigured Ultrastar Deluxe is explained, not dumped", async () => {
  launchUsdx.mockRejectedValue({
    detail: {
      error: "usdx_not_configured",
      problems: ["'usdx.executable' is not set and cannot be derived"],
    },
  });
  await renderOpen();

  fireEvent.click(await screen.findByRole("button", { name: "Open" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Wingman does not know where Ultrastar Deluxe is installed",
  );
});

const ADMIN = ["songs.view", "settings.view", "settings.manage"];

function asAdmin() {
  getMe.mockResolvedValue(
    meResponse(ADMIN, {
      user: userRead({ groups: MEMBER_OF.admin }),
      ...AS.admin,
    }),
  );
}

function bundledInstall(usdx_dir: string | null = "C:\\Wingman\\usdx") {
  // What the backend answers then: no USDX row in the list at all.
  listSettings.mockResolvedValue({
    data: SETTINGS.filter((row) => row.group !== "Ultrastar Deluxe"),
  });
  usdxStatus.mockResolvedValue({
    data: { configured: true, problems: [], bundled: true, usdx_dir },
  });
}

test("a bundled Ultrastar Deluxe keeps the USDX section, with a line instead of paths", async () => {
  asAdmin();
  bundledInstall();
  await renderOpen();

  // The setup dialog's sentence, word for word.
  const note = await screen.findByText(BUNDLED_USDX_NOTE, { exact: false });
  expect(note).toHaveClass("section-note");
  expect(note).toHaveTextContent("It is in C:\\Wingman\\usdx.");
  const section = note.closest(".settings-group");
  expect(section?.querySelector("summary")).toHaveTextContent(
    "Ultrastar Deluxe",
  );
  // The Open row still has a job: the microphones live in USDX alone.
  expect(screen.getByRole("button", { name: "Open" })).toBeInTheDocument();
  expect(
    screen.queryByLabelText("Ultrastar Deluxe folder"),
  ).not.toBeInTheDocument();
  // In its usual place in the page order.
  expect(groupNames()).toEqual([
    "Ultrastar Deluxe",
    "Songs",
    "Downloads",
    "Host screen",
  ]);
});

test("the bundled line names no directory to a reader the status does not tell", async () => {
  asAdmin();
  bundledInstall(null);
  await renderOpen();

  // The shared sentence and nothing after it.
  const note = await screen.findByText(BUNDLED_USDX_NOTE);
  expect(note).not.toHaveTextContent("It is in");
});

test("a bundled launch failure does not point at paths that are not there", async () => {
  asAdmin();
  bundledInstall();
  launchUsdx.mockRejectedValue(new Error("boom"));
  await renderOpen();

  fireEvent.click(await screen.findByRole("button", { name: "Open" }));

  const alert = await screen.findByRole("alert");
  expect(alert).not.toHaveTextContent(/paths/);
});

test("an Ultrastar Deluxe the host points at keeps its path fields", async () => {
  asAdmin();
  await renderOpen();

  expect(
    await screen.findByLabelText("Ultrastar Deluxe folder"),
  ).toBeInTheDocument();
  await waitFor(() => expect(usdxStatus).toHaveBeenCalled());
  expect(
    screen.queryByText(/comes with this installation/),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open" })).toBeInTheDocument();
});

test("view-only access has nothing to launch", async () => {
  getMe.mockResolvedValue(
    meResponse(["settings.view"], {
      user: userRead({ groups: MEMBER_OF.user }),
      ...AS.user,
    }),
  );
  await renderOpen();

  expect(await screen.findByText("Open Ultrastar Deluxe")).toBeVisible();
  expect(
    screen.queryByRole("button", { name: "Open" }),
  ).not.toBeInTheDocument();
});

test("the download quality is picked as a preset, not as a format string", async () => {
  updateSetting.mockResolvedValue({
    data: { ...QUALITY, value: MEDIUM_FORMAT, is_set: true },
  });
  await renderOpen();

  // Every preset explains itself, and the selected one comes from the stored
  // format string.
  expect(await screen.findByLabelText("High (1080p)")).toBeChecked();
  expect(screen.getByText("Full HD.")).toBeVisible();
  expect(screen.getByLabelText("Best available")).not.toBeChecked();
  // The format string is Custom's alone: nobody who picks "1080p" reads code.
  expect(screen.queryByText(HIGH_FORMAT)).not.toBeInTheDocument();

  fireEvent.click(screen.getByLabelText("Medium (720p)"));

  await waitFor(() =>
    expect(updateSetting.mock.calls[0][0]).toMatchObject({
      path: { key: "downloads.video_format" },
      body: { value: MEDIUM_FORMAT },
    }),
  );
});

test("custom is the only option with a format string to type", async () => {
  updateSetting.mockResolvedValue({
    data: { ...QUALITY, value: "worstvideo", is_set: true },
  });
  await renderOpen();

  await screen.findByLabelText("High (1080p)");
  expect(
    screen.queryByLabelText("yt-dlp format string"),
  ).not.toBeInTheDocument();

  fireEvent.click(screen.getByLabelText("Custom"));
  const input = screen.getByLabelText("yt-dlp format string");
  // Picking Custom alone stores nothing — there is nothing to store yet.
  expect(updateSetting).not.toHaveBeenCalled();

  fireEvent.change(input, { target: { value: "worstvideo" } });
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() =>
    expect(updateSetting.mock.calls[0][0].body).toEqual({
      value: "worstvideo",
    }),
  );
});

test("a stored format string no preset covers shows up as custom", async () => {
  listSettings.mockResolvedValue({
    data: [{ ...QUALITY, value: "worstvideo+worstaudio", is_set: true }],
  });
  await renderOpen();

  expect(await screen.findByLabelText("Custom")).toBeChecked();
  expect(screen.getByLabelText("yt-dlp format string")).toHaveValue(
    "worstvideo+worstaudio",
  );
  // The way back is named by the option it leads to, never by the format
  // string that option stands for.
  expect(
    screen.getByRole("button", { name: "Reset Video quality" }),
  ).toHaveAttribute("title", "Reset to High (1080p)");
});

test("a rejected format string is reported at the quality field", async () => {
  updateSetting.mockRejectedValue({
    detail: "Take ; out of the format string.",
  });
  await renderOpen();

  fireEvent.click(await screen.findByLabelText("Best available"));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Take ; out of the format string.",
  );
});

test("view-only access cannot change the download quality", async () => {
  getMe.mockResolvedValue(
    meResponse(["settings.view"], {
      user: userRead({ groups: MEMBER_OF.user }),
      ...AS.user,
    }),
  );
  await renderOpen();

  expect(await screen.findByLabelText("High (1080p)")).toBeDisabled();
  expect(screen.getByLabelText("Best available")).toBeDisabled();
});

// --- the songs already in the library ------------------------------------------

const NORMALIZE = setting({
  key: "downloads.normalize_loudness",
  group: "Downloads",
  value_type: "bool",
  value: true,
  default: true,
  description: "Even out each download's loudness.",
});

function loudnessPass(
  overrides: Partial<LoudnessPassStatus> = {},
): LoudnessPassStatus {
  return {
    state: "idle",
    waiting: false,
    total: 0,
    done: 0,
    counts: {
      tagged: 0,
      already_tagged: 0,
      unsupported: 0,
      silent: 0,
      missing: 0,
      in_use: 0,
      failed: 0,
    },
    ended: null,
    error: null,
    song: null,
    ...overrides,
  };
}

/** What `loudness.changed` carries: the pass without the song in hand. */
function loudnessEvent(overrides: Partial<LoudnessPassStatus>) {
  const payload: Partial<LoudnessPassStatus> = loudnessPass(overrides);
  delete payload.song;
  return { event: "loudness.changed", loudness: payload };
}

function withNormalize() {
  listSettings.mockResolvedValue({ data: [...SETTINGS, NORMALIZE] });
}

test("the row under Normalize loudness offers to even out the songs already there", async () => {
  withNormalize();
  await renderOpen();

  const button = await screen.findByRole("button", { name: "Even out" });
  await waitFor(() => expect(button).toBeEnabled());
  expect(screen.getByText("Songs already in the library")).toBeVisible();
  expect(screen.getByText(LOUDNESS_PASS_NOTE)).toBeVisible();
  // The row right after the switch it belongs to.
  const field = screen
    .getByLabelText("Even out loudness")
    .closest(".setting-field");
  expect(field?.nextElementSibling).toContainElement(button);
});

test("pressing Even out starts the pass, and the line follows it to its end", async () => {
  withNormalize();
  startLoudnessPass.mockResolvedValue({
    data: loudnessPass({ state: "running" }),
  });
  await renderOpen();

  const button = await screen.findByRole("button", { name: "Even out" });
  await waitFor(() => expect(button).toBeEnabled());
  readLoudnessPass.mockResolvedValue({
    data: loudnessPass({
      state: "running",
      total: 340,
      done: 11,
      song: { id: "usdb:1", title: "Waterloo", artist: "ABBA" },
    }),
  });
  fireEvent.click(button);

  await waitFor(() => expect(startLoudnessPass).toHaveBeenCalledTimes(1));
  expect(
    await screen.findByText("Looking for songs to even out…"),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Stop" })).toBeEnabled();

  const reads = readLoudnessPass.mock.calls.length;
  // The count arrives first, with no song in hand yet: nothing to ask for.
  FakeSocket.deliver(loudnessEvent({ state: "running", total: 340, done: 0 }));
  expect(await screen.findByText("1 of 340.")).toBeVisible();
  expect(readLoudnessPass).toHaveBeenCalledTimes(reads);

  // The next song in hand: the counts move at once, the song comes with the
  // one GET this message sets off.
  FakeSocket.deliver(loudnessEvent({ state: "running", total: 340, done: 11 }));
  expect(await screen.findByText("12 of 340: Waterloo by ABBA")).toBeVisible();
  expect(readLoudnessPass).toHaveBeenCalledTimes(reads + 1);

  // A wait beginning and ending keeps the song, and asks for nothing.
  FakeSocket.deliver(
    loudnessEvent({ state: "running", total: 340, done: 11, waiting: true }),
  );
  expect(
    await screen.findByText("12 of 340. Paused until Ultrastar Deluxe closes."),
  ).toBeVisible();
  FakeSocket.deliver(loudnessEvent({ state: "running", total: 340, done: 11 }));
  expect(await screen.findByText("12 of 340: Waterloo by ABBA")).toBeVisible();
  expect(readLoudnessPass).toHaveBeenCalledTimes(reads + 1);
  // One line that truncates, so a long title never moves the page below it.
  expect(screen.getByText("12 of 340: Waterloo by ABBA")).toHaveClass(
    "loudness-pass-progress",
  );

  FakeSocket.deliver(
    loudnessEvent({
      ended: "finished",
      total: 340,
      done: 340,
      counts: {
        ...loudnessPass().counts,
        tagged: 300,
        already_tagged: 20,
        failed: 15,
        silent: 5,
      },
    }),
  );
  expect(
    await screen.findByText(
      "Evened out 300 songs. 20 had their loudness already. 20 could not be evened out.",
    ),
  ).toBeVisible();
  expect(screen.getByRole("button", { name: "Even out" })).toBeEnabled();
});

test("a GET still under way never puts an older pass back over a newer message", async () => {
  withNormalize();
  readLoudnessPass.mockResolvedValue({
    data: loudnessPass({ state: "running", total: 4, done: 0 }),
  });
  await renderOpen();
  expect(await screen.findByText("1 of 4.")).toBeVisible();

  // The next song in hand sets off a GET that answers late, with the pass as
  // it stood before the wait that the following message reports.
  let answerLate: (value: { data: LoudnessPassStatus }) => void = () => {};
  readLoudnessPass.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        answerLate = resolve;
      }),
  );
  readLoudnessPass.mockResolvedValue({
    data: loudnessPass({
      state: "running",
      total: 4,
      done: 1,
      waiting: true,
      song: { id: "usdb:1", title: "Waterloo", artist: "ABBA" },
    }),
  });
  FakeSocket.deliver(loudnessEvent({ state: "running", total: 4, done: 1 }));
  await waitFor(() => expect(readLoudnessPass).toHaveBeenCalledTimes(2));
  FakeSocket.deliver(
    loudnessEvent({ state: "running", total: 4, done: 1, waiting: true }),
  );
  answerLate({
    data: loudnessPass({
      state: "running",
      total: 4,
      done: 1,
      song: { id: "usdb:1", title: "Waterloo", artist: "ABBA" },
    }),
  });

  expect(
    await screen.findByText("2 of 4. Paused until Ultrastar Deluxe closes."),
  ).toBeVisible();
  await waitFor(() => expect(readLoudnessPass).toHaveBeenCalledTimes(3));
  expect(
    screen.getByText("2 of 4. Paused until Ultrastar Deluxe closes."),
  ).toBeVisible();
});

test("a pass waiting for a song says so, and Stop stops it", async () => {
  withNormalize();
  readLoudnessPass.mockResolvedValue({
    data: loudnessPass({ state: "running", total: 4, done: 1, waiting: true }),
  });
  stopLoudnessPass.mockResolvedValue({
    data: loudnessPass({
      ended: "stopped",
      total: 4,
      done: 1,
      counts: { ...loudnessPass().counts, tagged: 1 },
    }),
  });
  await renderOpen();

  expect(
    await screen.findByText("2 of 4. Paused until Ultrastar Deluxe closes."),
  ).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Stop" }));

  expect(
    await screen.findByText("Stopped after 1 of 4. Evened out 1 song."),
  ).toBeVisible();
  expect(stopLoudnessPass).toHaveBeenCalledTimes(1);
});

test("a pass that could not start says why", async () => {
  withNormalize();
  readLoudnessPass.mockResolvedValue({
    data: loudnessPass({ ended: "failed", error: "ffmpeg not found." }),
  });
  await renderOpen();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "ffmpeg not found.",
  );
  expect(screen.getByText(LOUDNESS_PASS_NOTE)).toBeVisible();
});

test("view-only access gets no row to even out the songs", async () => {
  withNormalize();
  getMe.mockResolvedValue(
    meResponse(["settings.view"], {
      user: userRead({ groups: MEMBER_OF.user }),
      ...AS.user,
    }),
  );
  await renderOpen();

  expect(await screen.findByLabelText("Even out loudness")).toBeDisabled();
  expect(
    screen.queryByText("Songs already in the library"),
  ).not.toBeInTheDocument();
  expect(readLoudnessPass).not.toHaveBeenCalled();
});

// --- the page as a whole ---------------------------------------------------------

const NOTHING_SET = [
  "'usdx.executable' is not set and cannot be derived from 'usdx.base_path'",
  "'usdx.config_file' is not set and cannot be derived from 'usdx.base_path'",
  "'songs.directory' is not set",
];

function group(name: string): HTMLDetailsElement {
  const found = [...document.querySelectorAll("details.settings-group")].find(
    (one) => one.querySelector(".settings-group-name")?.textContent === name,
  );
  if (found === undefined) throw new Error(`no group ${name}`);
  return found as HTMLDetailsElement;
}

function stateOf(name: string): string | null | undefined {
  return group(name).querySelector(".settings-group-state")?.textContent;
}

test("the page says once that nothing needs a Save button", async () => {
  await renderOpen();

  expect(screen.getByText("Changes save as you make them.")).toHaveClass(
    "section-note",
  );
});

test("a reader who may change nothing is not told that changes save", async () => {
  getMe.mockResolvedValue(meResponse(["settings.view"]));
  await renderOpen();

  expect(
    screen.queryByText("Changes save as you make them."),
  ).not.toBeInTheDocument();
});

test("the page says it is loading until the settings are there", async () => {
  let answer: (value: unknown) => void = () => {};
  listSettings.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  renderSettings();

  expect(await screen.findByRole("status", { name: "Loading" })).toBeVisible();
  expect(document.querySelector("details.settings-group")).toBeNull();

  answer({ data: SETTINGS });
  await screen.findAllByRole("group");
  expect(
    screen.queryByRole("status", { name: "Loading" }),
  ).not.toBeInTheDocument();
});

test("every group starts closed under one line of how it is set", async () => {
  asAdmin();
  listSettings.mockResolvedValue({
    data: [
      { ...BASE_PATH, value: "C:\\Games\\Karaoke\\UltraStar Deluxe" },
      DIRECTORY,
      { ...USERNAME, value: "singer", is_set: true },
      PASSWORD,
      { ...COOKIES, value: "firefox", is_set: true },
      JOIN_URL,
    ],
  });
  renderSettings();

  await waitFor(() =>
    expect(stateOf("Host screen")).toBe("Phones open 192.168.0.10:8080"),
  );
  for (const name of groupNames()) expect(group(name ?? "").open).toBe(false);
  // The end of a path says which folder it is.
  expect(stateOf("Ultrastar Deluxe")).toBe("…\\Karaoke\\UltraStar Deluxe");
  expect(stateOf("Songs")).toBe("C:/songs");
  expect(stateOf("Downloads")).toBe("USDB: singer · Firefox cookies");
  // Nothing wrong anywhere: no line is marked.
  expect(
    document.querySelector(".settings-group-state-problem"),
  ).not.toBeInTheDocument();
  // The fields are there all the same, for a link that leads to one.
  expect(screen.getByLabelText("USDB username")).not.toBeVisible();

  toggle(group("Downloads"), true);
  expect(screen.getByLabelText("USDB username")).toBeVisible();
  expect(group("Songs").open).toBe(false);
});

test("a group that keeps a song from starting opens by itself and says so at its field", async () => {
  asAdmin();
  listSettings.mockResolvedValue({
    data: [BASE_PATH, { ...DIRECTORY, value: "", is_set: false }, USERNAME],
  });
  usdxStatus.mockResolvedValue({
    data: {
      configured: false,
      problems: NOTHING_SET,
      bundled: false,
      usdx_dir: null,
    },
  });
  renderSettings();

  await waitFor(() => expect(group("Ultrastar Deluxe").open).toBe(true));
  expect(group("Songs").open).toBe(true);
  expect(group("Downloads").open).toBe(false);
  // Each of the two boxes says it is needed, quietly: an empty box on a first
  // visit is a thing to do and not an error.
  for (const label of ["Ultrastar Deluxe folder", "Songs folder"]) {
    const field = screen.getByLabelText(label).closest(".setting-field");
    const note = field?.querySelector(".setting-missing");
    expect(note).toHaveTextContent("Needed before a song can start.");
    expect(note).toBeVisible();
    expect(field?.querySelector(".error-notice")).toBeNull();
  }
  // A path worked out from the folder is the folder's problem, said once.
  expect(document.querySelector(".settings-group-problems")).toBeNull();

  // Closed again by hand, the group's line still says it.
  toggle(group("Songs"), false);
  expect(group("Songs").open).toBe(false);
  const state = group("Songs").querySelector(".settings-group-state");
  expect(state).toHaveClass("settings-group-state-problem");
  expect(state).toHaveTextContent("Folder not set");
});

test("a folder that was saved and is not there is said under its own field", async () => {
  asAdmin();
  usdxStatus.mockResolvedValue({
    data: {
      configured: false,
      problems: ["'songs.directory' is not a directory: C:/songs"],
      bundled: false,
      usdx_dir: null,
    },
  });
  renderSettings();

  const field = (await screen.findByLabelText("Songs folder")).closest(
    ".setting-field",
  );
  await waitFor(() =>
    expect(field?.querySelector(".error-notice")).toHaveTextContent(
      "That folder does not exist.",
    ),
  );
  expect(stateOf("Songs")).toBe("Folder not found");
  expect(group("Ultrastar Deluxe").open).toBe(false);

  // Another folder is saved: the page asks again whether a song can start.
  usdxStatus.mockResolvedValue({
    data: { configured: true, problems: [], bundled: false, usdx_dir: null },
  });
  const { data } = await listSettings();
  listSettings.mockResolvedValue({
    data: data.map((row: SettingRead) =>
      row.key === "songs.directory" ? { ...row, value: "D:/songs" } : row,
    ),
  });
  FakeSocket.deliver({
    event: "setting.changed",
    key: "songs.directory",
    value: null,
  });

  await waitFor(() => expect(field?.querySelector(".error-notice")).toBeNull());
  await waitFor(() => expect(stateOf("Songs")).toBe("D:/songs"));
  // Not snapped shut under the reader who just fixed it.
  expect(group("Songs").open).toBe(true);
});

test("an unrelated setting does not ask again whether a song can start", async () => {
  asAdmin();
  await renderOpen();
  await waitFor(() => expect(usdxStatus).toHaveBeenCalledTimes(1));

  const { data } = await listSettings();
  listSettings.mockResolvedValue({
    data: data.map((row: SettingRead) =>
      row.key === "usdb.username" ? { ...row, value: "bob" } : row,
    ),
  });
  FakeSocket.deliver({
    event: "setting.changed",
    key: "usdb.username",
    value: null,
  });

  expect(await screen.findByDisplayValue("bob")).toBeInTheDocument();
  expect(usdxStatus).toHaveBeenCalledTimes(1);
});

test("a bundled Ultrastar Deluxe gone missing heads its group, with no field to stand under", async () => {
  asAdmin();
  bundledInstall();
  usdxStatus.mockResolvedValue({
    data: {
      configured: false,
      problems: [
        "the bundled Ultrastar Deluxe is missing: C:\\Wingman\\usdx\\ultrastardx.exe",
      ],
      bundled: true,
      usdx_dir: "C:\\Wingman\\usdx",
    },
  });
  renderSettings();

  await waitFor(() => expect(group("Ultrastar Deluxe").open).toBe(true));
  const notice = document.querySelector(".settings-group-problems");
  expect(notice).toHaveTextContent("Run the Wingman setup again");
  expect(notice).toHaveClass("error-notice");
});

test("a secret never reaches a group's line", async () => {
  asAdmin();
  listSettings.mockResolvedValue({
    data: [
      { ...USERNAME, value: "singer", is_set: true },
      // What no backend sends: a secret with its value. The line still says
      // nothing of it.
      { ...PASSWORD, value: "hunter2" },
    ],
  });
  renderSettings();

  await waitFor(() =>
    expect(stateOf("Downloads")).toBe("USDB: singer · no browser cookies"),
  );
  expect(document.body).not.toHaveTextContent("hunter2");
});

test("the fold a device left open is open the next time", async () => {
  const first = await renderOpen();
  const fold = (await screen.findByText("Advanced")).closest("details");
  expect(fold).not.toHaveAttribute("open");

  toggle(fold as Element, true);
  expect(screen.getByLabelText("Other song folders")).toBeVisible();
  first.unmount();

  await renderOpen();
  expect(
    (await screen.findByText("Advanced")).closest("details"),
  ).toHaveAttribute("open");

  // And closed again, it stays closed.
  toggle(screen.getByText("Advanced").closest("details") as Element, false);
  expect(window.localStorage.getItem("wingman.settings.folds")).toBe("[]");
});

test("what its rows have in common heads the Ultrastar Deluxe fold", async () => {
  listSettings.mockResolvedValue({
    data: [
      BASE_PATH,
      setting({
        key: "usdx.executable",
        group: "Ultrastar Deluxe",
        advanced: true,
      }),
    ],
  });
  await renderOpen();

  const fold = (await screen.findByLabelText("Program file")).closest(
    "details",
  );
  expect(fold?.querySelector(".section-note")).toHaveTextContent(
    "Leave these empty.",
  );
});

// --- a save under way: busy, never disabled -------------------------------------

/** A save that answers when the test says so. */
function heldSave(): (value: unknown) => void {
  let answer: (value: unknown) => void = () => {};
  updateSetting.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  return (value) => answer(value);
}

test("a select keeps the keyboard while its choice is saved, and writes once", async () => {
  listSettings.mockResolvedValue({ data: [COOKIES] });
  const answer = heldSave();
  await renderOpen();

  const select = await screen.findByLabelText("Browser cookies");
  select.focus();
  fireEvent.change(select, { target: { value: "firefox" } });

  await waitFor(() => expect(select).toHaveAttribute("aria-busy", "true"));
  // A disabled control drops the focus to the body: this one stays put.
  expect(select).toBeEnabled();
  expect(select).toHaveFocus();
  // A second choice made before the answer is not a second write.
  fireEvent.change(select, { target: { value: "chrome" } });
  expect(updateSetting).toHaveBeenCalledTimes(1);
  expect(select).toHaveDisplayValue("Firefox");

  answer({ data: { ...COOKIES, value: "firefox", is_set: true } });

  await waitFor(() => expect(select).toHaveAttribute("aria-busy", "false"));
  expect(select).toHaveFocus();
  expect(select).toHaveDisplayValue("Firefox");
});

test("a switch keeps the keyboard while it is saved, and writes once", async () => {
  const answer = heldSave();
  await renderOpen();

  const toggle = await screen.findByLabelText("Overwrite");
  toggle.focus();
  fireEvent.click(toggle);

  await waitFor(() => expect(toggle).toHaveAttribute("aria-busy", "true"));
  expect(toggle).toBeEnabled();
  expect(toggle).toHaveFocus();
  fireEvent.click(toggle);
  expect(updateSetting).toHaveBeenCalledTimes(1);

  answer({ data: { ...OVERWRITE, value: true, is_set: true } });

  await waitFor(() => expect(toggle).toBeChecked());
  expect(toggle).toHaveFocus();
  expect(toggle).toHaveAttribute("aria-busy", "false");
});

test("a text box keeps the keyboard while it is saved, and Enter then leaving it is one write", async () => {
  const answer = heldSave();
  await renderOpen();

  const input = await screen.findByLabelText("USDB username");
  input.focus();
  fireEvent.change(input, { target: { value: "singer" } });
  fireEvent.keyDown(input, { key: "Enter" });

  await waitFor(() => expect(input).toHaveAttribute("aria-busy", "true"));
  expect(input).toBeEnabled();
  expect(input).toHaveFocus();
  // Nothing typed now would survive the answer, so nothing can be typed.
  expect(input).toHaveAttribute("readonly");
  fireEvent.blur(input);
  expect(updateSetting).toHaveBeenCalledTimes(1);

  answer({ data: { ...USERNAME, value: "singer", is_set: true } });

  await waitFor(() => expect(input).not.toHaveAttribute("readonly"));
  expect(input).toHaveValue("singer");
  expect(updateSetting).toHaveBeenCalledTimes(1);
});

test("a video quality option keeps the keyboard while it is saved, and writes once", async () => {
  const answer = heldSave();
  await renderOpen();

  const medium = await screen.findByLabelText("Medium (720p)");
  medium.focus();
  fireEvent.click(medium);

  // The mark is on the option being saved, and it can still be focused.
  await waitFor(() => expect(medium).toBeChecked());
  expect(medium).toBeEnabled();
  expect(medium).toHaveFocus();
  fireEvent.click(screen.getByLabelText("High (1080p)"));
  expect(updateSetting).toHaveBeenCalledTimes(1);

  answer({ data: { ...QUALITY, value: MEDIUM_FORMAT, is_set: true } });

  await waitFor(() =>
    expect(screen.getByLabelText("Medium (720p)")).toBeChecked(),
  );
  expect(medium).toHaveFocus();
});

/** Saves that answer, in order, when the test says so. */
function heldSaves() {
  const answers: {
    resolve: (value: unknown) => void;
    reject: (error: unknown) => void;
  }[] = [];
  updateSetting.mockImplementation(
    () =>
      new Promise((resolve, reject) => {
        answers.push({ resolve, reject });
      }),
  );
  return answers;
}

const sentValues = () =>
  updateSetting.mock.calls.map(([call]) => call.body.value as unknown);

test("a video quality pressed while the format string is saved wins", async () => {
  const answers = heldSaves();
  await renderOpen();

  fireEvent.click(await screen.findByLabelText("Custom"));
  const input = screen.getByLabelText("yt-dlp format string");
  fireEvent.change(input, { target: { value: "best" } });
  // Pressing an option takes the focus out of the box first.
  fireEvent.blur(input);
  const medium = screen.getByLabelText("Medium (720p)");
  medium.focus();
  fireEvent.click(medium);

  await waitFor(() => expect(medium).toBeChecked());
  expect(sentValues()).toEqual(["best"]);
  answers[0].resolve({ data: { ...QUALITY, value: "best", is_set: true } });

  await waitFor(() => expect(sentValues()).toEqual(["best", MEDIUM_FORMAT]));
  expect(medium).toBeChecked();
  answers[1].resolve({
    data: { ...QUALITY, value: MEDIUM_FORMAT, is_set: true },
  });
  expect(await screen.findByText("Saved")).toBeInTheDocument();
  expect(medium).toBeChecked();
  expect(medium).toHaveFocus();
});

test("the keyboard ends on the chosen option when the one it is on is refused", async () => {
  const answers = heldSaves();
  await renderOpen();

  const best = await screen.findByLabelText("Best available");
  best.focus();
  fireEvent.click(best);
  await waitFor(() => expect(best).toBeChecked());

  answers[0].reject({ detail: "Take ; out of the format string." });

  const high = screen.getByLabelText("High (1080p)");
  await waitFor(() => expect(high).toHaveFocus());
  expect(high).toBeChecked();
  expect(screen.getByRole("radiogroup")).toHaveAccessibleDescription(
    "Which YouTube stream yt-dlp downloads. Take ; out of the format string.",
  );
});

test("a switch shows what is being saved, and the stored state once that failed", async () => {
  const answers = heldSaves();
  await renderOpen();

  const toggle = await screen.findByLabelText("Overwrite");
  fireEvent.click(toggle);
  await waitFor(() => expect(toggle).toHaveAttribute("aria-busy", "true"));
  expect(toggle).toBeChecked();

  answers[0].reject(new Error("offline"));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not save the setting. Try again.",
  );
  expect(toggle).not.toBeChecked();
});

// --- leaving the page with something typed ---------------------------------------

/** Lets a request that was about to go out go out, to say that none did. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test.each([
  ["USDB username", "singer", "singer"],
  ["Other song folders", "D:/x\nE:/y", "D:/x\nE:/y"],
  ["Downloads at once", "3", 3],
  ["USDB password", "secret", "secret"],
])(
  "what was typed into %s is saved when the page goes away",
  async (label, typed, sent) => {
    const view = await renderOpen();
    fireEvent.change(await screen.findByLabelText(label), {
      target: { value: typed },
    });
    expect(updateSetting).not.toHaveBeenCalled();

    // Back, on a phone or in the browser: no blur reaches the box.
    view.unmount();

    await waitFor(() => expect(sentValues()).toEqual([sent]));
    expect(updateSetting.mock.calls[0][0]).toMatchObject({ keepalive: true });
  },
);

test("a format string of the reader's own is saved when the page goes away", async () => {
  const view = await renderOpen();
  fireEvent.click(await screen.findByLabelText("Custom"));
  fireEvent.change(screen.getByLabelText("yt-dlp format string"), {
    target: { value: "worstvideo" },
  });

  view.unmount();

  await waitFor(() => expect(sentValues()).toEqual(["worstvideo"]));
});

test("a closing tab saves what was typed, once", async () => {
  heldSaves();
  const view = await renderOpen();
  fireEvent.change(await screen.findByLabelText("USDB username"), {
    target: { value: "singer" },
  });

  fireEvent(window, new Event("pagehide"));

  await waitFor(() => expect(sentValues()).toEqual(["singer"]));
  expect(updateSetting.mock.calls[0][0]).toMatchObject({ keepalive: true });

  view.unmount();
  await settled();

  expect(updateSetting).toHaveBeenCalledTimes(1);
});

test("leaving the page writes nothing that was not changed", async () => {
  const view = await renderOpen();
  // Typed back to the stored value, not a number, and another way to write it.
  const folder = await screen.findByLabelText("Songs folder");
  fireEvent.change(folder, { target: { value: "D:/x" } });
  fireEvent.change(folder, { target: { value: "C:/songs" } });
  fireEvent.change(screen.getByLabelText("Downloads at once"), {
    target: { value: "05" },
  });

  view.unmount();
  await settled();

  expect(updateSetting).not.toHaveBeenCalled();
});

test("Enter, leaving the box and leaving the page are one write", async () => {
  heldSaves();
  const view = await renderOpen();
  const input = await screen.findByLabelText("USDB username");
  fireEvent.change(input, { target: { value: "singer" } });
  fireEvent.keyDown(input, { key: "Enter" });
  fireEvent.blur(input);

  view.unmount();
  await settled();

  await waitFor(() => expect(sentValues()).toEqual(["singer"]));
});

test("a value the backend refused is not sent again on leaving the page", async () => {
  updateSetting.mockRejectedValue({
    detail: "Enter a whole number from 1 to 10.",
  });
  const view = await renderOpen();
  const input = await screen.findByLabelText("Downloads at once");
  fireEvent.change(input, { target: { value: "99" } });
  fireEvent.blur(input);
  await screen.findByRole("alert");
  expect(input).toHaveAccessibleDescription(
    "How many downloads run at once. Enter a whole number from 1 to 10.",
  );
  expect(input).toHaveAttribute("aria-invalid", "true");

  view.unmount();
  await settled();

  await waitFor(() => expect(sentValues()).toEqual([99]));
});

test("a box whose text could not be sent sends it again when it is left", async () => {
  updateSetting.mockRejectedValueOnce(new TypeError("Failed to fetch"));
  await renderOpen();
  const box = await screen.findByLabelText("Other song folders");
  fireEvent.change(box, { target: { value: "D:/x" } });
  fireEvent.blur(box);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not save the setting.",
  );
  // The text may be fine: it was never looked at.
  expect(box).toHaveAttribute("aria-invalid", "false");

  updateSetting.mockResolvedValue({
    data: { ...ADDITIONAL, value: "D:/x", is_set: true },
  });
  fireEvent.focus(box);
  fireEvent.blur(box);

  await waitFor(() => expect(sentValues()).toEqual(["D:/x", "D:/x"]));
  await waitFor(() =>
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
  );
  expect(box).toHaveValue("D:/x");
});

test("a folder that is not there is read out with its box", async () => {
  asAdmin();
  usdxStatus.mockResolvedValue({
    data: {
      configured: false,
      problems: ["'songs.directory' is not a directory: C:/songs"],
      bundled: false,
      usdx_dir: null,
    },
  });
  await renderOpen();

  const input = await screen.findByLabelText("Songs folder");
  await waitFor(() => expect(input).toHaveAttribute("aria-invalid", "true"));
  expect(input).toHaveAccessibleDescription(/That folder does not exist\./);
  expect(screen.getByLabelText("USDB username")).toHaveAttribute(
    "aria-invalid",
    "false",
  );
});

test("without an answer about Ultrastar Deluxe, an empty folder is still said", async () => {
  usdxStatus.mockRejectedValue(new Error("offline"));
  renderSettings();

  await screen.findAllByRole("group");
  expect(stateOf("Ultrastar Deluxe")).toBe("Folder not set");
  expect(group("Ultrastar Deluxe").open).toBe(true);
});

test("a refused value is sent once by Enter and the blur after it, and again by Enter", async () => {
  updateSetting.mockRejectedValue({
    detail: "Enter a whole number from 1 to 10.",
  });
  await renderOpen();

  const input = await screen.findByLabelText("Downloads at once");
  input.focus();
  fireEvent.change(input, { target: { value: "99" } });
  fireEvent.keyDown(input, { key: "Enter" });
  // The blur in the same breath, before the page has drawn the save.
  fireEvent.blur(input);
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Enter a whole number from 1 to 10.",
  );
  fireEvent.blur(input);
  expect(updateSetting).toHaveBeenCalledTimes(1);
  expect(input).toHaveValue(99);

  fireEvent.keyDown(input, { key: "Enter" });
  await waitFor(() => expect(updateSetting).toHaveBeenCalledTimes(2));

  // The stored number typed back is nothing to save, and nothing is wrong.
  await waitFor(() => expect(input).not.toHaveAttribute("readonly"));
  fireEvent.change(input, { target: { value: "5" } });
  fireEvent.blur(input);
  await waitFor(() =>
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
  );
  expect(updateSetting).toHaveBeenCalledTimes(2);
});

test("a reset made with the keyboard ends in the field it reset", async () => {
  const answer = heldSave();
  await renderOpen();

  const reset = await screen.findByRole("button", {
    name: "Reset Downloads at once",
  });
  reset.focus();
  fireEvent.click(reset);

  await waitFor(() => expect(reset).toHaveAttribute("aria-busy", "true"));
  expect(reset).toBeEnabled();
  expect(reset).toHaveFocus();
  fireEvent.click(reset);
  expect(updateSetting).toHaveBeenCalledTimes(1);

  answer({ data: { ...PARALLEL, value: 2, is_set: false } });

  await waitFor(() =>
    expect(screen.getByLabelText("Downloads at once")).toHaveFocus(),
  );
  expect(reset).not.toBeInTheDocument();
});

test("a reset somebody else's broadcast finishes still ends in its field", async () => {
  heldSave();
  await renderOpen();
  const reset = await screen.findByRole("button", {
    name: "Reset Downloads at once",
  });
  reset.focus();
  fireEvent.click(reset);

  const { data } = await listSettings();
  listSettings.mockResolvedValue({
    data: data.map((row: SettingRead) =>
      row.key === "downloads.parallel" ? { ...row, value: 2 } : row,
    ),
  });
  FakeSocket.deliver({
    event: "setting.changed",
    key: "downloads.parallel",
    value: null,
  });

  await waitFor(() =>
    expect(screen.getByLabelText("Downloads at once")).toHaveFocus(),
  );
});

test("a video quality reset ends on the option that is now chosen", async () => {
  listSettings.mockResolvedValue({
    data: [{ ...QUALITY, value: MEDIUM_FORMAT, is_set: true }],
  });
  updateSetting.mockResolvedValue({ data: QUALITY });
  await renderOpen();

  const reset = await screen.findByRole("button", {
    name: "Reset Video quality",
  });
  await screen.findByLabelText("High (1080p)");
  reset.focus();
  fireEvent.click(reset);

  await waitFor(() =>
    expect(screen.getByLabelText("High (1080p)")).toHaveFocus(),
  );
  expect(screen.getByLabelText("High (1080p)")).toBeChecked();
});

test("Even out and Stop are one button, so the keyboard stays on it", async () => {
  withNormalize();
  let started: (value: { data: LoudnessPassStatus }) => void = () => {};
  startLoudnessPass.mockReturnValue(
    new Promise((resolve) => {
      started = resolve;
    }),
  );
  stopLoudnessPass.mockResolvedValue({
    data: loudnessPass({ state: "stopping" }),
  });
  await renderOpen();

  const button = await screen.findByRole("button", { name: "Even out" });
  await waitFor(() => expect(button).toBeEnabled());
  button.focus();
  fireEvent.click(button);
  await waitFor(() => expect(button).toHaveAttribute("aria-busy", "true"));
  expect(button).toBeEnabled();
  fireEvent.click(button);
  expect(startLoudnessPass).toHaveBeenCalledTimes(1);

  started({ data: loudnessPass({ state: "running" }) });
  await waitFor(() => expect(button).toHaveTextContent("Stop"));
  expect(button).toHaveFocus();
  // The second half of a double click is no Stop.
  fireEvent.click(button, { detail: 2 });
  expect(stopLoudnessPass).not.toHaveBeenCalled();

  fireEvent.click(button);
  await waitFor(() => expect(button).toHaveAttribute("aria-disabled", "true"));
  expect(button).toHaveFocus();
  fireEvent.click(button);
  expect(stopLoudnessPass).toHaveBeenCalledTimes(1);
});

test("the button that opens Ultrastar Deluxe keeps the keyboard while it opens", async () => {
  launchUsdx.mockReturnValue(new Promise(() => {}));
  await renderOpen();

  const open = await screen.findByRole("button", { name: "Open" });
  open.focus();
  fireEvent.click(open);

  await waitFor(() => expect(open).toHaveTextContent("Opening…"));
  expect(open).toBeEnabled();
  expect(open).toHaveFocus();
  fireEvent.click(open);
  expect(launchUsdx).toHaveBeenCalledTimes(1);
});

// --- what a line and a field may claim -------------------------------------------

const PROGRAM_FILE = setting({
  key: "usdx.executable",
  group: "Ultrastar Deluxe",
  description: "The program, if it is not ultrastardx.exe in that folder.",
  advanced: true,
});

test("a program file that is not there is said at Program file, and its fold opens", async () => {
  // The folder is right. Blaming it sent the host to the wrong field, with
  // the right one folded away.
  asAdmin();
  listSettings.mockResolvedValue({
    data: [
      { ...BASE_PATH, value: "C:\\Games\\UltraStar Deluxe", is_set: true },
      { ...PROGRAM_FILE, value: "C:\\nope\\ultrastardx.exe", is_set: true },
      DIRECTORY,
    ],
  });
  usdxStatus.mockResolvedValue({
    data: {
      configured: false,
      problems: ["'usdx.executable' is not a file: C:\\nope\\ultrastardx.exe"],
      bundled: false,
      usdx_dir: null,
    },
  });
  renderSettings();

  await waitFor(() => expect(group("Ultrastar Deluxe").open).toBe(true));
  const program = screen.getByLabelText("Program file");
  const fold = program.closest("details.settings-advanced");
  expect(fold).toHaveAttribute("open");
  expect(program).toBeVisible();
  expect(
    program.closest(".setting-field")?.querySelector(".error-notice"),
  ).toHaveTextContent(
    "That file does not exist. Correct it, or empty the field and Wingman uses ultrastardx.exe in the Ultrastar Deluxe folder.",
  );
  // Nothing under the folder, and nothing at the head of the group.
  const folder = screen
    .getByLabelText("Ultrastar Deluxe folder")
    .closest(".setting-field");
  expect(folder?.querySelector(".error-notice, .setting-missing")).toBeNull();
  expect(document.querySelector(".settings-group-problems")).toBeNull();
  // Opened by the problem, not by the reader: not remembered as their choice.
  expect(window.localStorage.getItem("wingman.settings.folds")).toBeNull();

  // The line names the field too.
  toggle(group("Ultrastar Deluxe"), false);
  expect(stateOf("Ultrastar Deluxe")).toBe("Program file not found");

  // And a fold the reader closes stays closed, problem or not.
  toggle(group("Ultrastar Deluxe"), true);
  toggle(fold as Element, false);
  expect(fold).not.toHaveAttribute("open");
});

test("a fold this device left open does not close a group that has a problem", async () => {
  window.localStorage.setItem(
    "wingman.settings.folds",
    JSON.stringify(["Ultrastar Deluxe"]),
  );
  asAdmin();
  listSettings.mockResolvedValue({
    data: [BASE_PATH, { ...PROGRAM_FILE, value: "C:\\nope.exe", is_set: true }],
  });
  let answer: (value: unknown) => void = () => {};
  usdxStatus.mockReturnValue(
    new Promise((resolve) => {
      answer = resolve;
    }),
  );
  renderSettings();

  // The browser fires the open fold's own `toggle` as it is drawn, before
  // anybody knows of a problem, and React hands it on to the group's handler.
  const fold = (await screen.findByText("Advanced")).closest("details");
  fireEvent(fold as Element, new Event("toggle"));
  answer({
    data: {
      configured: false,
      problems: ["'usdx.executable' is not a file: C:\\nope.exe"],
      bundled: false,
      usdx_dir: null,
    },
  });

  await waitFor(() => expect(group("Ultrastar Deluxe").open).toBe(true));
});

test("a fold a problem opened stays open once the problem is fixed in it", async () => {
  asAdmin();
  const wrong = {
    ...PROGRAM_FILE,
    value: "C:\\nope\\ultrastardx.exe",
    is_set: true,
  };
  listSettings.mockResolvedValue({ data: [wrong, DIRECTORY] });
  usdxStatus.mockResolvedValue({
    data: {
      configured: false,
      problems: ["'usdx.executable' is not a file: C:\\nope\\ultrastardx.exe"],
      bundled: false,
      usdx_dir: null,
    },
  });
  updateSetting.mockResolvedValue({ data: PROGRAM_FILE });
  renderSettings();

  const program = await screen.findByLabelText("Program file");
  const fold = program.closest("details.settings-advanced") as Element;
  await waitFor(() => expect(fold).toHaveAttribute("open"));
  // What a browser reports for the page's own opening, and jsdom does not.
  fireEvent(fold, new Event("toggle"));

  usdxStatus.mockResolvedValue({
    data: { configured: true, problems: [], bundled: false, usdx_dir: null },
  });
  const reset = screen.getByRole("button", { name: "Reset Program file" });
  reset.focus();
  fireEvent.click(reset);
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Reset",
    }),
  );
  FakeSocket.deliver({
    event: "setting.changed",
    key: "usdx.executable",
    value: null,
  });

  await waitFor(() => expect(stateOf("Ultrastar Deluxe")).not.toMatch(/found/));
  expect(fold).toHaveAttribute("open");
  expect(program).toHaveFocus();
  // Still no choice of the reader's to remember.
  expect(window.localStorage.getItem("wingman.settings.folds")).toBeNull();
});

test("a program file without a folder asks for the folder, once and quietly", async () => {
  asAdmin();
  listSettings.mockResolvedValue({
    data: [
      BASE_PATH,
      { ...PROGRAM_FILE, value: "C:\\usdx\\ultrastardx.exe", is_set: true },
      DIRECTORY,
    ],
  });
  usdxStatus.mockResolvedValue({
    data: {
      configured: false,
      problems: [
        "'usdx.config_file' is not set and cannot be derived from 'usdx.base_path'",
        "'usdx.avatars_dir' is not set and cannot be derived from 'usdx.base_path'",
        "'usdx.ultrastar_db' is not set and cannot be derived from 'usdx.base_path'",
        "'usdx.songs_dir' is not set and cannot be derived from 'usdx.base_path'",
      ],
      bundled: false,
      usdx_dir: null,
    },
  });
  renderSettings();

  await waitFor(() => expect(group("Ultrastar Deluxe").open).toBe(true));
  // Four red sentences about files stood here, and none said what to do.
  expect(document.querySelector(".settings-group-problems")).toBeNull();
  expect(
    screen
      .getByLabelText("Ultrastar Deluxe folder")
      .closest(".setting-field")
      ?.querySelector(".setting-missing"),
  ).toHaveTextContent("Needed before a song can start.");
  // The program file is fine, so its fold has no reason to open.
  expect(
    screen.getByLabelText("Program file").closest("details.settings-advanced"),
  ).not.toHaveAttribute("open");
});

const YTDLP_OPTIONS = setting({
  key: "downloads.ytdlp_arguments",
  group: "Downloads",
  value: null,
  default: null,
  secret: true,
  advanced: true,
  description: "Extra yt-dlp options for every download.",
});

test("with the host's own yt-dlp options set, nothing claims which cookies are used", async () => {
  // A cookie option among them replaces the browser chosen here, and they are
  // a secret: the page cannot look, so it does not guess.
  listSettings.mockResolvedValue({
    data: [
      { ...USERNAME, value: "singer", is_set: true },
      PASSWORD,
      { ...COOKIES, value: "chrome", is_set: true },
      { ...YTDLP_OPTIONS, is_set: true },
    ],
  });
  renderSettings();

  await waitFor(() =>
    expect(stateOf("Downloads")).toBe("USDB: singer · own yt-dlp options"),
  );
  toggle(group("Downloads"), true);
  const field = screen
    .getByLabelText("Browser cookies")
    .closest(".setting-field");
  expect(field?.querySelector(".setting-note")).toHaveTextContent(
    "Extra yt-dlp options are set. A cookie option there replaces this setting.",
  );
});

test("without yt-dlp options of the host's own, the cookies field says nothing more", async () => {
  listSettings.mockResolvedValue({
    data: [{ ...COOKIES, value: "chrome", is_set: true }, YTDLP_OPTIONS],
  });
  await renderOpen();

  const field = (await screen.findByLabelText("Browser cookies")).closest(
    ".setting-field",
  );
  expect(field?.querySelector(".setting-note")).toBeNull();
  toggle(group("Downloads"), false);
  expect(stateOf("Downloads")).toBe("No USDB account · Chrome cookies");
});

const SSO = [
  setting({
    key: "auth.oidc_enabled",
    group: "Single sign-on",
    value_type: "bool",
    value: true,
    default: false,
    is_set: true,
    description: "Adds a login button.",
  }),
  setting({
    key: "auth.oidc_issuer",
    group: "Single sign-on",
    description: "The provider's issuer URL.",
  }),
  setting({
    key: "auth.oidc_client_id",
    group: "Single sign-on",
    description: "The client ID.",
  }),
  setting({
    key: "auth.oidc_display_name",
    group: "Single sign-on",
    value: "SSO",
    default: "SSO",
    description: "What the login button says.",
  }),
];

test("single sign-on switched on without a provider is not called on, and says what is missing", async () => {
  listSettings.mockResolvedValue({ data: SSO });
  renderSettings();

  // The login page offers no button yet, so "On" would be false.
  await waitFor(() =>
    expect(stateOf("Single sign-on")).toBe("On, but not set up"),
  );
  const state = group("Single sign-on").querySelector(".settings-group-state");
  expect(state).toHaveClass("settings-group-state-problem");
  // Marked, and not opened by itself: no song waits for a login button.
  expect(group("Single sign-on").open).toBe(false);

  toggle(group("Single sign-on"), true);
  for (const label of ["Provider address", "Client ID"]) {
    expect(
      screen
        .getByLabelText(label)
        .closest(".setting-field")
        ?.querySelector(".setting-missing"),
    ).toHaveTextContent("Needed before the login button appears.");
  }
});

test("single sign-on with its provider and client is on, under its button's name", async () => {
  listSettings.mockResolvedValue({
    data: [
      SSO[0],
      { ...SSO[1], value: "https://login.example", is_set: true },
      { ...SSO[2], value: "wingman", is_set: true },
      SSO[3],
    ],
  });
  await renderOpen();

  await screen.findByLabelText("Provider address");
  expect(document.querySelector(".setting-missing")).toBeNull();
  toggle(group("Single sign-on"), false);
  expect(stateOf("Single sign-on")).toBe("On · SSO");
  expect(
    group("Single sign-on").querySelector(".settings-group-state"),
  ).not.toHaveClass("settings-group-state-problem");
});

test("a line's pieces say which of them may be cut", async () => {
  listSettings.mockResolvedValue({
    data: [
      {
        ...DIRECTORY,
        value:
          "D:\\Karaoke\\A Very Long Folder Name For The Library Of The Whole Family",
      },
      { ...ADDITIONAL, value: "E:\\more\nF:\\old", is_set: true },
      { ...USERNAME, value: "a-very-long-account-name-at-usdb", is_set: true },
      { ...PASSWORD, is_set: false },
    ],
  });
  renderSettings();

  await waitFor(() =>
    expect(stateOf("Songs")).toBe(
      "D:\\Karaoke\\A Very Long Folder Name For The Library Of The Whole Family · 2 more folders",
    ),
  );
  const pieces = (name: string) =>
    [...group(name).querySelectorAll(".settings-group-state-part")].map(
      (piece) => [
        piece.textContent,
        piece.classList.contains("settings-group-state-keep"),
        piece.classList.contains("settings-group-state-from-start"),
      ],
    );
  // The folder gives way at its start, the count of further folders never.
  expect(pieces("Songs")).toEqual([
    [
      "D:\\Karaoke\\A Very Long Folder Name For The Library Of The Whole Family",
      false,
      true,
    ],
    [" · 2 more folders", true, false],
  ]);
  // The account's name gives way; the missing password and the cookies stay.
  expect(pieces("Downloads")).toEqual([
    ["USDB: a-very-long-account-name-at-usdb", false, false],
    [" · no password", true, false],
    [" · no browser cookies", true, false],
  ]);
});

test("a help link keeps its words as its name where it may wrap", async () => {
  await renderOpen();

  // The glyph is held to the last word by a joiner the name does not carry.
  expect(
    await screen.findByRole("link", { name: "Help with connecting phones" }),
  ).toBeVisible();
});

test("the refusal of Open goes once a setting it may be about has changed", async () => {
  asAdmin();
  launchUsdx.mockRejectedValue({
    detail: {
      error: "usdx_not_configured",
      problems: ["'usdx.base_path' holds no ultrastardx.exe: C:/x"],
    },
  });
  await renderOpen();
  const refused = async () => {
    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "There is no Ultrastar Deluxe program",
    );
  };
  await refused();

  // Another setting says nothing about it.
  FakeSocket.deliver({
    event: "setting.changed",
    key: "downloads.parallel",
    value: 5,
  });
  expect(screen.getByRole("alert")).toBeInTheDocument();
  FakeSocket.deliver({
    event: "setting.changed",
    key: "usdx.base_path",
    value: "C:/USDX",
  });
  await waitFor(() =>
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
  );
});

test("a reset that would empty a path asks first", async () => {
  updateSetting.mockResolvedValue({
    data: { ...DIRECTORY, value: "", is_set: false },
  });
  await renderOpen();
  const reset = await screen.findByRole("button", {
    name: "Reset Songs folder",
  });

  fireEvent.click(reset);
  const dialog = await screen.findByRole("dialog", {
    name: "Reset Songs folder",
  });
  expect(dialog).toHaveTextContent(
    "This empties the field, and no song can start until you fill it in again.",
  );
  fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
  expect(updateSetting).not.toHaveBeenCalled();
  expect(screen.getByLabelText("Songs folder")).toHaveValue("C:/songs");

  fireEvent.click(reset);
  fireEvent.click(
    within(await screen.findByRole("dialog")).getByRole("button", {
      name: "Reset",
    }),
  );
  await waitFor(() => expect(sentValues()).toEqual([null]));
  await waitFor(() =>
    expect(screen.getByLabelText("Songs folder")).toHaveValue(""),
  );
});

test("a field shows what was stored, not what was typed", async () => {
  // The backend takes the quotes of a copied path off.
  updateSetting.mockResolvedValue({
    data: { ...DIRECTORY, value: "D:/songs" },
  });
  await renderOpen();
  const input = await screen.findByLabelText("Songs folder");
  fireEvent.change(input, { target: { value: '"D:/songs"' } });
  fireEvent.blur(input);

  await waitFor(() => expect(input).toHaveValue("D:/songs"));
  fireEvent.blur(input);
  expect(updateSetting).toHaveBeenCalledTimes(1);
});

test("a long path shows its end again after its box was left", async () => {
  // jsdom has no layout: a box half as wide as its text.
  const width = vi
    .spyOn(HTMLElement.prototype, "scrollWidth", "get")
    .mockReturnValue(700);
  await renderOpen();
  const input = await screen.findByLabelText("Songs folder");
  input.focus();
  input.blur();
  // What a browser does once the blur is over.
  input.scrollLeft = 0;

  await waitFor(() => expect(input.scrollLeft).toBe(700));
  width.mockRestore();
});

test.each([
  ["USDB username", USERNAME, "singer", "singer"],
  ["Other song folders", ADDITIONAL, "D:/x", "D:/x"],
  ["Downloads at once", PARALLEL, "3", 3],
])(
  "Try again sends what is typed into %s, and gives the keyboard back to it",
  async (label, row, typed, sent) => {
    const answers = heldSaves();
    await renderOpen();
    const box = await screen.findByLabelText(label);
    fireEvent.change(box, { target: { value: typed } });
    fireEvent.blur(box);
    await waitFor(() => expect(sentValues()).toEqual([sent]));
    answers[0].reject(new TypeError("Failed to fetch"));

    const again = await screen.findByRole("button", { name: "Try again" });
    // The sentence alone describes the box, not the button beside it.
    expect(box).toHaveAccessibleDescription(/ Could not save the setting\.$/);
    again.focus();
    fireEvent.click(again);
    await waitFor(() => expect(again).toHaveAttribute("aria-busy", "true"));
    // Pressed twice it is one write, and the button stays where it is.
    fireEvent.click(again);
    expect(sentValues()).toEqual([sent, sent]);
    expect(again).toHaveFocus();

    // Failed once more: still there to press.
    answers[1].reject(new TypeError("Failed to fetch"));
    await waitFor(() => expect(again).toHaveAttribute("aria-busy", "false"));
    expect(again).toHaveFocus();
    fireEvent.click(again);
    await waitFor(() => expect(answers).toHaveLength(3));
    answers[2].resolve({ data: { ...row, value: sent, is_set: true } });

    await waitFor(() => expect(box).toHaveFocus());
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(sentValues()).toEqual([sent, sent, sent]);
  },
);

test("a format string that got no answer can be sent again", async () => {
  const answers = heldSaves();
  await renderOpen();
  fireEvent.click(await screen.findByLabelText("Custom"));
  const box = screen.getByLabelText("yt-dlp format string");
  fireEvent.change(box, { target: { value: "worst" } });
  fireEvent.blur(box);
  await waitFor(() => expect(answers).toHaveLength(1));
  answers[0].reject(new TypeError("Failed to fetch"));

  const again = await screen.findByRole("button", { name: "Try again" });
  again.focus();
  fireEvent.click(again);
  await waitFor(() => expect(sentValues()).toEqual(["worst", "worst"]));
  answers[1].resolve({ data: { ...QUALITY, value: "worst", is_set: true } });

  await waitFor(() => expect(box).toHaveFocus());
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a value refused on the second try says why, with nothing to press", async () => {
  const answers = heldSaves();
  await renderOpen();
  const box = await screen.findByLabelText("Downloads at once");
  fireEvent.change(box, { target: { value: "99" } });
  fireEvent.blur(box);
  await waitFor(() => expect(answers).toHaveLength(1));
  answers[0].reject(new TypeError("Failed to fetch"));
  const again = await screen.findByRole("button", { name: "Try again" });
  again.focus();
  fireEvent.click(again);
  await waitFor(() => expect(answers).toHaveLength(2));
  answers[1].reject({ detail: "Enter a whole number from 1 to 10." });

  expect(
    await screen.findByText("Enter a whole number from 1 to 10."),
  ).toHaveAttribute("role", "alert");
  expect(
    screen.queryByRole("button", { name: "Try again" }),
  ).not.toBeInTheDocument();
  // The box is what there is to correct.
  await waitFor(() => expect(box).toHaveFocus());
});
