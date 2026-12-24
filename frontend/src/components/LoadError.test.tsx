import { fireEvent, render, screen } from "@testing-library/react";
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
