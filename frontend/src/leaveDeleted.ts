import type { NavigateFunction } from "react-router-dom";

/**
 * From the editor of something just deleted to the list it stood in. REPLACE,
 * so the browser's Back does not reopen an editor of nothing. `ScrollToTop`
 * leaves the offset alone on a REPLACE, and the press came from the foot of a
 * long form, so the list is put at its top here.
 */
export function leaveDeleted(navigate: NavigateFunction, list: string): void {
  void navigate(list, { replace: true });
  window.scrollTo({ top: 0 });
}
