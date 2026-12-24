import type { NavigateFunction } from "react-router-dom";
import { MARK } from "./components/modalHistory";

/** The little of the Navigation API used here; TypeScript's DOM library does
 *  not carry it yet, nor does every browser. */
interface Navigation {
  currentEntry: { index: number } | null;
  entries(): { url: string | null }[];
}

/** Whether the page behind this one in the browser's history is `list`. A
 *  browser that cannot say counts as no. */
function cameFrom(list: string): boolean {
  const navigation = (window as { navigation?: Navigation }).navigation;
  const index = navigation?.currentEntry?.index ?? 0;
  const url = navigation?.entries()[index - 1]?.url;
  return url != null && new URL(url).pathname === list;
}

/**
 * From the editor of something just deleted to the list it stood in. REPLACE,
 * so the browser's Back does not reopen an editor of nothing. `ScrollToTop`
 * leaves the offset alone on a REPLACE, and the press came from the foot of a
 * long form, so the list is put at its top here.
 *
 * Whoever opened the editor from that list now has it in the history twice,
 * and their first Back would seem to do nothing. So the replaced entry is
 * stepped back off, onto the list's own — unless a dialog's entry is still on
 * its way out (`modalHistory`), whose own step back this one would run into.
 * The browser puts that entry at the offset it was left at, so the list is
 * scrolled to its top once more after it.
 */
export function leaveDeleted(navigate: NavigateFunction, list: string): void {
  const state = window.history.state as Record<string, unknown> | null;
  // A second call (the delete's answer and its broadcast) finds the page
  // already left, and must not step back again.
  const twice =
    window.location.pathname !== list && !state?.[MARK] && cameFrom(list);
  void navigate(list, { replace: true });
  window.scrollTo({ top: 0 });
  if (!twice) return;
  window.addEventListener(
    "popstate",
    () => requestAnimationFrame(() => window.scrollTo({ top: 0 })),
    { once: true },
  );
  void navigate(-1);
}
