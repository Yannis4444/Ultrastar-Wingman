import { act, fireEvent, render, screen } from "@testing-library/react";
import type { ReactNode } from "react";
import LoadError from "./LoadError";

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

test("a missing right explains itself and offers no second try", () => {
  render(
    <LoadError
      message="Could not load the tags."
      error={{ detail: "missing_permission:tags.manage" }}
      onRetry={vi.fn()}
    />,
  );

  expect(screen.getByRole("alert")).toHaveTextContent(
    "You may not do this (tags.manage). Ask the host for access.",
  );
  expect(screen.queryByRole("button")).not.toBeInTheDocument();
});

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

test("a notice that goes away by itself takes no focus", async () => {
  const view = render(page(notice));

  await act(async () => view.rerender(page(<p>loud</p>)));

  expect(document.body).toHaveFocus();
});
