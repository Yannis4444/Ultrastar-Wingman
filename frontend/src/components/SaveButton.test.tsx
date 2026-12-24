import { act, fireEvent, render, screen } from "@testing-library/react";
import SaveButton from "./SaveButton";

const save = () => screen.getByRole("button", { name: "Save" });

function form(disabled: boolean, onSubmit: () => void, key = "one") {
  return (
    <form
      key={key}
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <SaveButton disabled={disabled} />
    </form>
  );
}

test("with nothing to save it is disabled", () => {
  render(form(true, vi.fn()));
  expect(save()).toBeDisabled();
});

test("a save that leaves nothing to save keeps the keyboard, and sends nothing twice", () => {
  const onSubmit = vi.fn();
  const view = render(form(false, onSubmit));
  act(() => save().focus());
  fireEvent.click(save());
  expect(onSubmit).toHaveBeenCalledTimes(1);

  view.rerender(form(true, onSubmit));
  expect(save()).toHaveFocus();
  expect(save()).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(save());
  expect(onSubmit).toHaveBeenCalledTimes(1);

  // Left, it is off like any other button.
  act(() => save().blur());
  expect(save()).toBeDisabled();
});

test("another window taking over leaves the keyboard's place alone", () => {
  const view = render(form(false, vi.fn()));
  act(() => save().focus());
  view.rerender(form(true, vi.fn()));

  // The window's blur reaches the button, which stays the active element.
  fireEvent.blur(save());

  expect(save()).toHaveFocus();
  expect(save()).toBeEnabled();
  expect(save()).toHaveAttribute("aria-disabled", "true");
});

test("a create that swaps its form for the next one keeps the keyboard on Save", () => {
  const view = render(form(false, vi.fn(), "new"));
  act(() => save().focus());

  view.rerender(form(true, vi.fn(), "made"));

  expect(save()).toHaveFocus();
});
