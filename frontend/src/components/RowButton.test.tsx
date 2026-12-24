import { act, fireEvent, render, screen } from "@testing-library/react";
import { useRef, useState } from "react";
import LoadError from "./LoadError";
import RowButton from "./RowButton";

function People() {
  const [names, setNames] = useState(["Fry", "Leela", "Bender"]);
  return (
    <main>
      <h2>Members</h2>
      <ul>
        {names.map((name) => (
          <li key={name}>
            <RowButton
              icon="close"
              label={`Remove ${name}`}
              onClick={() => setNames((old) => old.filter((n) => n !== name))}
            />
          </li>
        ))}
      </ul>
    </main>
  );
}

const remove = (name: string) =>
  screen.getByRole("button", { name: `Remove ${name}` });

async function press(name: string) {
  remove(name).focus();
  fireEvent.click(remove(name));
  await act(async () => undefined);
}

test("a removed row hands the keyboard to the next one, the previous one, the heading", async () => {
  render(<People />);

  await press("Leela");
  expect(remove("Bender")).toHaveFocus();
  await press("Bender");
  expect(remove("Fry")).toHaveFocus();
  await press("Fry");
  expect(screen.getByRole("heading", { name: "Members" })).toHaveFocus();
});

test("a row removed while the reader is elsewhere takes no focus", async () => {
  render(<People />);
  remove("Bender").focus();

  fireEvent.click(remove("Fry"));
  await act(async () => undefined);

  expect(remove("Bender")).toHaveFocus();
});

test("while its write is under way a press is ignored and the focus stays", () => {
  const onClick = vi.fn();
  render(<RowButton icon="close" label="Remove Fry" busy onClick={onClick} />);
  remove("Fry").focus();

  fireEvent.click(remove("Fry"));

  expect(onClick).not.toHaveBeenCalled();
  expect(remove("Fry")).toHaveFocus();
  expect(remove("Fry")).toHaveAttribute("aria-busy", "true");
});

function Matches() {
  const field = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(true);
  return (
    <>
      <input ref={field} aria-label="Add people" />
      {open && (
        <RowButton
          icon="user-plus"
          label="Add Fry"
          field={field}
          onClick={() => setOpen(false)}
        />
      )}
    </>
  );
}

test("a failed load leaves the search somebody is typing in alone", async () => {
  const notice = (
    <LoadError message="Could not load the groups." onRetry={() => {}} />
  );
  const { rerender } = render(<Matches />);
  screen.getByRole("button", { name: "Add Fry" }).focus();
  fireEvent.click(screen.getByRole("button", { name: "Add Fry" }));
  await act(async () => undefined);
  expect(screen.getByLabelText("Add people")).toHaveFocus();

  rerender(
    <>
      <Matches />
      {notice}
    </>,
  );

  expect(screen.getByRole("alert")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Try again" })).not.toHaveFocus();
});

test("a match that was added leads back to the search it was found with", async () => {
  render(<Matches />);
  const add = screen.getByRole("button", { name: "Add Fry" });
  add.focus();

  fireEvent.click(add);
  await act(async () => undefined);

  expect(screen.getByLabelText("Add people")).toHaveFocus();
});
