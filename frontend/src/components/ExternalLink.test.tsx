import { render, screen } from "@testing-library/react";
import ExternalLink from "./ExternalLink";

test("an external link opens in a new tab and hands the page nothing", () => {
  render(
    <ExternalLink href="https://example.org/help" className="extra">
      Help with this
    </ExternalLink>,
  );
  const link = screen.getByRole("link", { name: "Help with this" });
  expect(link).toHaveAttribute("href", "https://example.org/help");
  expect(link).toHaveAttribute("target", "_blank");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  expect(link).toHaveClass("external-link", "extra");
  // The glyph says where it goes; the words alone are its name.
  expect(link.querySelector("svg")).toHaveAttribute("aria-hidden", "true");
});
