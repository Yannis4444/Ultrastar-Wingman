import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import type { ReactNode } from "react";
import { meResponse, userRead } from "../test/auth";
import LoadError from "./LoadError";

const { getMe } = vi.hoisted(() => ({ getMe: vi.fn() }));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  getMe,
}));

test("a failed load says what is missing and asks again on a press", () => {
  const retry = vi.fn();
  render(
    <LoadError
      message="Could not load the tags."
      error={new TypeError("Failed to fetch")}
      onRetry={retry}
    />,
  );

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Could not load the tags.",
  );
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  expect(retry).toHaveBeenCalledTimes(1);
});

test.each([
  ["an account", userRead(), "Ask the host for access."],
  // Also the administrator whose session has ended.
  ["a guest", null, "Log in or ask the host for access."],
])(
  "a missing right explains itself to %s and offers no second try",
  async (_, user, help) => {
    getMe.mockResolvedValue(meResponse([], { user }));
    render(
      <QueryClientProvider client={new QueryClient()}>
        <LoadError
          message="Could not load the tags."
          error={{ detail: "missing_permission:tags.manage" }}
          onRetry={vi.fn()}
        />
      </QueryClientProvider>,
    );

    await waitFor(() =>
      expect(screen.getByRole("alert")).toHaveTextContent(
        `You may not do this (tags.manage). ${help}`,
      ),
    );
    expect(screen.queryByRole("button")).not.toBeInTheDocument();
  },
);

function page(content: ReactNode) {
  return (
    <main>
      <h1>Tags</h1>
      {content}
    </main>
  );
}

const notice = (
  <LoadError message="Could not load the tags." onRetry={() => {}} />
);

test("a second try that worked leads on from the heading of what arrived", async () => {
  const view = render(page(notice));
  screen.getByRole("button", { name: "Try again" }).focus();

  await act(async () => view.rerender(page(<p>loud</p>)));

  expect(screen.getByRole("heading", { name: "Tags" })).toHaveFocus();
});

test("a second try that failed too gives the keyboard back", async () => {
  const view = render(page(notice));
  screen.getByRole("button", { name: "Try again" }).focus();

  await act(async () => view.rerender(page(<p>Loading</p>)));
  await act(async () => view.rerender(page(notice)));

  expect(screen.getByRole("button", { name: "Try again" })).toHaveFocus();
});

test.each([
  ["key", () => fireEvent.keyDown(document.body, { key: "Shift" })],
  ["press", () => fireEvent.pointerDown(document.body)],
])("after a %s the heading is the reader's own place", async (_, act_) => {
  const view = render(page(notice));
  screen.getByRole("button", { name: "Try again" }).focus();
  await act(async () => view.rerender(page(<p>loud</p>)));
  act_();

  await act(async () => view.rerender(page(notice)));

  expect(screen.getByRole("heading", { name: "Tags" })).toHaveFocus();
});

test("a notice that goes away by itself takes no focus", async () => {
  const view = render(page(notice));

  await act(async () => view.rerender(page(<p>loud</p>)));

  expect(document.body).toHaveFocus();
});
