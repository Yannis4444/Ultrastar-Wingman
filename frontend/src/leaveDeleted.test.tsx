import { fireEvent, render, screen } from "@testing-library/react";
import { MemoryRouter, useLocation, useNavigate } from "react-router-dom";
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
