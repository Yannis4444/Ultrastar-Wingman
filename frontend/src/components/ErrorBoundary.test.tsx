import { render, screen } from "@testing-library/react";
import ErrorBoundary from "./ErrorBoundary";

function Broken(): never {
  throw new Error("cannot read properties of null");
}

test("an error nobody caught leaves a sentence and a way out", () => {
  const log = vi.spyOn(console, "error").mockImplementation(() => {});
  render(
    <ErrorBoundary>
      <Broken />
    </ErrorBoundary>,
  );

  expect(screen.getByRole("alert")).toHaveTextContent(
    "Something went wrong, and Wingman cannot go on here.",
  );
  expect(screen.getByRole("button", { name: "Reload" })).toBeInTheDocument();
  log.mockRestore();
});

test("without an error it is not there", () => {
  render(<ErrorBoundary>fine</ErrorBoundary>);
  expect(screen.getByText("fine")).toBeInTheDocument();
  expect(screen.queryByRole("alert")).toBeNull();
});
