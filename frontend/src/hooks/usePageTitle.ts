import { useEffect } from "react";

const APP = "Ultrastar Wingman";

/**
 * Names the browser tab after the page: "Songs · Ultrastar Wingman". It is what
 * a screen reader says when the page changes, and what tells two tabs or two
 * history entries apart. `PageHeader` calls it for every sub-page; only a page
 * without one calls it itself.
 */
export function usePageTitle(title: string): void {
  useEffect(() => {
    document.title = title === "" ? APP : `${title} · ${APP}`;
  }, [title]);
}
