import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach } from "vitest";
import { resetModalHistory } from "../components/modalHistory";

// jsdom has no layout to scroll and answers a call with a stack trace on the
// console, once per navigation of a test. A test about scrolling puts its own
// in its place.
window.scrollTo = () => {};

// Every open dialog holds a history entry (`modalHistory`), and jsdom keeps one
// `window.history` for a whole test file. Unmounted first, then forgotten, then
// a fresh entry without a dialog's mark: jsdom's `pushState` also cancels a
// Back still queued by the last test, which would otherwise land in the next
// one and close whatever dialog that test has open.
afterEach(() => {
  cleanup();
  resetModalHistory();
  window.history.pushState(null, "");
});
