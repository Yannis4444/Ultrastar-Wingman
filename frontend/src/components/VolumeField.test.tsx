import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { SettingRead } from "../api";
import { listSettingsQueryKey } from "../api/@tanstack/react-query.gen";
import VolumeField from "./VolumeField";

const { updateSetting } = vi.hoisted(() => ({ updateSetting: vi.fn() }));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  updateSetting,
}));

function setting(overrides: Partial<SettingRead> = {}): SettingRead {
  return {
    key: "sound.music_volume",
    value: 60,
    default: 60,
    value_type: "int",
    group: "Sound",
    description: "How loud the background music is.",
    secret: false,
    advanced: false,
    choices: null,
    is_set: false,
    ...overrides,
  };
}

function draw(overrides: Partial<SettingRead> = {}, readOnly = false) {
  return render(
    <QueryClientProvider
      client={
        new QueryClient({ defaultOptions: { queries: { retry: false } } })
      }
    >
      <VolumeField setting={setting(overrides)} readOnly={readOnly} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  updateSetting.mockResolvedValue({ data: setting({ value: 25 }) });
});

test("a volume is a slider, not a box to type a number into", () => {
  draw();
  const slider = screen.getByRole("slider", {
    name: "Music volume",
  });
  expect(slider).toHaveAttribute("type", "range");
  expect(slider).toHaveValue("60");
});

test("the row says the number out loud, so it can be read back", () => {
  draw();
  expect(screen.getByText("60%")).toBeInTheDocument();
});

test("dragging writes once, after the finger settles", async () => {
  draw();
  const slider = screen.getByRole("slider");

  fireEvent.change(slider, { target: { value: "40" } });
  fireEvent.change(slider, { target: { value: "30" } });
  fireEvent.change(slider, { target: { value: "25" } });

  await waitFor(() => expect(updateSetting).toHaveBeenCalledTimes(1));
  expect(updateSetting.mock.calls[0][0].body).toEqual({ value: 25 });
});

test("a reader who may only look cannot move it", () => {
  draw({}, true);
  expect(screen.getByRole("slider")).toBeDisabled();
});

test("only a volume that is not the default offers a way back", () => {
  const { unmount } = draw();
  expect(
    screen.queryByRole("button", { name: /^Reset/ }),
  ).not.toBeInTheDocument();
  unmount();

  draw({ value: 20 });
  expect(screen.getByRole("button", { name: /^Reset/ })).toBeInTheDocument();
});

// --- a write under way: the slider never lets go -------------------------------------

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

/** The field fed by the settings list, as the page feeds it: what is saved
 *  comes back as the stored value. */
function Fed() {
  const list = useQuery({
    queryKey: listSettingsQueryKey(),
    queryFn: () => [setting({ value: 70 })],
    staleTime: Infinity,
  });
  const own = list.data?.[0];
  return own === undefined ? null : (
    <VolumeField setting={own} readOnly={false} />
  );
}

async function drawFed() {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <Fed />
    </QueryClientProvider>,
  );
  return screen.findByRole("slider");
}

test("a drag that goes on during a save ends on the value the hand ended on", async () => {
  const answers = heldSaves();
  const slider = await drawFed();
  slider.focus();

  fireEvent.change(slider, { target: { value: "50" } });
  await waitFor(() => expect(sentValues()).toEqual([50]));
  await waitFor(() => expect(slider).toHaveAttribute("aria-busy", "true"));
  expect(slider).toBeEnabled();
  expect(slider).toHaveFocus();

  fireEvent.change(slider, { target: { value: "40" } });
  fireEvent.change(slider, { target: { value: "23" } });
  // Longer than a pause in a drag: still no second write beside the first.
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(sentValues()).toEqual([50]);

  answers[0].resolve({ data: setting({ value: 50 }) });
  await waitFor(() => expect(sentValues()).toEqual([50, 23]));
  expect(slider).toHaveValue("23");
  answers[1].resolve({ data: setting({ value: 23 }) });

  expect(await screen.findByRole("status")).toHaveTextContent("Saved");
  expect(slider).toHaveValue("23");
  expect(slider).toHaveFocus();
});

test("a refused volume says why and is not sent again by itself", async () => {
  updateSetting.mockRejectedValue({
    detail: "Enter a whole number from 0 to 100.",
  });
  const slider = await drawFed();
  fireEvent.change(slider, { target: { value: "50" } });

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Enter a whole number from 0 to 100.",
  );
  await new Promise((resolve) => setTimeout(resolve, 300));
  expect(sentValues()).toEqual([50]);
});

test("a reset during a save waits its turn and is not lost", async () => {
  const answers = heldSaves();
  const slider = await drawFed();
  fireEvent.change(slider, { target: { value: "50" } });
  await waitFor(() => expect(sentValues()).toEqual([50]));

  fireEvent.click(screen.getByRole("button", { name: /^Reset/ }));
  expect(slider).toHaveValue("60");
  answers[0].resolve({ data: setting({ value: 50 }) });

  await waitFor(() => expect(sentValues()).toEqual([50, 60]));
});

test("a reset made with the keyboard ends on the slider", async () => {
  updateSetting.mockResolvedValue({ data: setting() });
  const slider = await drawFed();
  const reset = screen.getByRole("button", { name: /^Reset/ });
  reset.focus();
  fireEvent.click(reset);

  await waitFor(() => expect(slider).toHaveFocus());
  expect(sentValues()).toEqual([null]);
  expect(slider).toHaveValue("60");
});

/** Lets a request that was about to go out go out, to say that none did. */
const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

test("a volume moved right before the page is left is still written", async () => {
  const { unmount } = draw();
  fireEvent.change(screen.getByRole("slider"), { target: { value: "40" } });
  expect(updateSetting).not.toHaveBeenCalled();

  unmount();

  await waitFor(() => expect(sentValues()).toEqual([40]));
});

test("a volume nobody moved, or moved back, is not written on leaving", async () => {
  const { unmount } = draw();
  const slider = screen.getByRole("slider");
  fireEvent.change(slider, { target: { value: "40" } });
  fireEvent.change(slider, { target: { value: "60" } });

  unmount();
  await settled();

  expect(updateSetting).not.toHaveBeenCalled();
});

test("leaving during a save writes what the hand ended on after it", async () => {
  const answers = heldSaves();
  const { unmount } = draw({ value: 70 });
  const slider = screen.getByRole("slider");
  fireEvent.change(slider, { target: { value: "50" } });
  await waitFor(() => expect(slider).toHaveAttribute("aria-busy", "true"));
  // Back on the value that is stored now, but not once the save is through.
  fireEvent.change(slider, { target: { value: "70" } });

  unmount();

  await waitFor(() => expect(sentValues()).toEqual([50]));
  answers[0].resolve({ data: setting({ value: 50 }) });

  await waitFor(() => expect(sentValues()).toEqual([50, 70]));
});

test("a closing page does not wait for the save under way", async () => {
  heldSaves();
  const { unmount } = draw();
  const slider = screen.getByRole("slider");
  fireEvent.change(slider, { target: { value: "50" } });
  await waitFor(() => expect(slider).toHaveAttribute("aria-busy", "true"));
  fireEvent.change(slider, { target: { value: "30" } });

  fireEvent(window, new Event("pagehide"));

  await waitFor(() => expect(sentValues()).toEqual([50, 30]));
  expect(updateSetting.mock.calls[1][0]).toMatchObject({ keepalive: true });
  // Said once, however the page goes on to end.
  unmount();
  await settled();

  expect(updateSetting).toHaveBeenCalledTimes(2);
});

test("a refusal goes once the slider is back on the stored value", async () => {
  updateSetting.mockRejectedValue(new Error("offline"));
  const slider = await drawFed();
  fireEvent.change(slider, { target: { value: "50" } });
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not save the setting. Try again.",
  );
  // Nothing said the value is wrong, so nothing marks it as such.
  expect(slider).toHaveAttribute("aria-invalid", "false");

  fireEvent.change(slider, { target: { value: "70" } });

  await waitFor(() =>
    expect(screen.queryByRole("alert")).not.toBeInTheDocument(),
  );
  expect(sentValues()).toEqual([50]);
});

test("a refusal is read out with the slider it is about", async () => {
  updateSetting.mockRejectedValue({
    detail: "Enter a whole number from 0 to 100.",
  });
  const slider = await drawFed();
  fireEvent.change(slider, { target: { value: "50" } });

  await screen.findByRole("alert");
  expect(slider).toHaveAccessibleDescription(
    "How loud the background music is. Enter a whole number from 0 to 100.",
  );
  expect(slider).toHaveAttribute("aria-invalid", "true");
});
