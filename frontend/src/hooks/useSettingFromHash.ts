import { useEffect } from "react";
import { useLocation } from "react-router-dom";
import { settingRowId } from "../settings";

const CONTROL =
  "input:not(:disabled), select:not(:disabled), textarea:not(:disabled)";

/**
 * Makes `/settings#<setting key>` land on that setting: every `<details>`
 * around its row is opened, the row scrolled below the sticky section name (its
 * `scroll-margin-top`) and its control focused, or the row itself where a
 * reader may not change it. Once per navigation, as soon as `ready` says the
 * rows are drawn; a hash that names no row does nothing.
 *
 * A field that swaps its controls when data of its own arrives (Video quality)
 * keeps the scroll and may lose the focus.
 *
 * It asks a page for one thing only, `settingRowId` on each row's element.
 */
export function useSettingFromHash(ready: boolean): void {
  // `key` too, so following the same link again works again.
  const { hash, key } = useLocation();

  useEffect(() => {
    if (!ready || hash === "") return;
    const row = document.getElementById(settingRowId(hash.slice(1)));
    if (row === null) return;
    for (
      let fold = row.closest("details");
      fold !== null;
      fold = fold.parentElement?.closest("details") ?? null
    )
      fold.open = true;

    const control = row.querySelector<HTMLElement>(CONTROL);
    if (control === null) row.tabIndex = -1;
    (control ?? row).focus({ preventScroll: true });
    row.scrollIntoView({ block: "start" });
  }, [ready, hash, key]);
}
