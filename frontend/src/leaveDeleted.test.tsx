import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import {
  MemoryRouter,
  type NavigateFunction,
  useLocation,
  useNavigate,
} from "react-router-dom";
import { leaveDeleted } from "./leaveDeleted";

function Page() {
  const navigate = useNavigate();
  return (
    <>
      <p>at {useLocation().pathname}</p>
      <button onClick={() => leaveDeleted(navigate, "/user/tags")}>gone</button>
      <button onClick={() => void navigate(-1)}>back</button>
    </>
  );
}

test("Back from the list never reopens the editor of what was deleted", () => {
  const scrollTo = vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  render(
    <MemoryRouter initialEntries={["/user", "/user/tags/t1"]} initialIndex={1}>
      <Page />
    </MemoryRouter>,
  );

  fireEvent.click(screen.getByRole("button", { name: "gone" }));
  expect(screen.getByText("at /user/tags")).toBeInTheDocument();
  // A REPLACE keeps the offset, which was the foot of a long form.
  expect(scrollTo).toHaveBeenCalledWith({ top: 0 });

  fireEvent.click(screen.getByRole("button", { name: "back" }));
  expect(screen.getByText("at /user")).toBeInTheDocument();
  scrollTo.mockRestore();
});

describe("in a browser that tells what is behind the page", () => {
  const steps: unknown[][] = [];
  const navigate = ((...args: unknown[]) => {
    steps.push(args);
    if (typeof args[0] === "string")
      window.history.replaceState(null, "", args[0]);
  }) as NavigateFunction;

  function behind(path: string) {
    vi.stubGlobal("navigation", {
      currentEntry: { index: 1 },
      entries: () => [
        { url: new URL(path, window.location.href).href },
        { url: window.location.href },
      ],
    });
  }

  beforeEach(() => {
    steps.length = 0;
    window.history.replaceState(null, "", "/user/tags/t1");
    vi.spyOn(window, "scrollTo").mockImplementation(() => {});
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    window.history.replaceState(null, "", "/");
  });

  test("the list it was opened from is not left in the history twice", async () => {
    behind("/user/tags");
    leaveDeleted(navigate, "/user/tags");
    // The broadcast of the same delete must not step back once more.
    leaveDeleted(navigate, "/user/tags");
    expect(steps).toEqual([
      ["/user/tags", { replace: true }],
      [-1],
      ["/user/tags", { replace: true }],
    ]);
    // The browser puts the older entry at the offset it was left at.
    vi.mocked(window.scrollTo).mockClear();
    window.dispatchEvent(new PopStateEvent("popstate"));
    await waitFor(() =>
      expect(window.scrollTo).toHaveBeenCalledWith({ top: 0 }),
    );
  });

  test("an editor opened from elsewhere is only replaced", () => {
    behind("/user");
    leaveDeleted(navigate, "/user/tags");
    expect(steps).toEqual([["/user/tags", { replace: true }]]);
  });

  test("a dialog's entry still on its way out is left to it", () => {
    window.history.replaceState({ wingmanDialog: 1 }, "", "/user/tags/t1");
    behind("/user/tags");
    leaveDeleted(navigate, "/user/tags");
    expect(steps).toEqual([["/user/tags", { replace: true }]]);
  });
});
