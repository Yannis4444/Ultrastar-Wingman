import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";
import { settingRowId } from "../settings";

const CONTROL =
  "input:not(:disabled), select:not(:disabled), textarea:not(:disabled)";
/** Of a list of radios the chosen one is the control: the first would say the
 *  setting stands on its first option. */
const CHOSEN = "input[type=radio]:checked:not(:disabled)";

/**
 * Makes `/settings#<setting key>` land on that setting: every `<details>`
 * around its row is opened, the row scrolled below the sticky section name (`html`'s
 * `scroll-padding-top`) and its control focused, or the row itself where a
 * reader may not change it. Once per navigation, as soon as `ready` says the
 * rows are drawn; a hash that names no row does nothing.
 *
 * A field that swaps its controls when data of its own arrives (Video quality
 * draws a text box until its presets are there, then a list of radios) is
 * followed: while nothing else has taken the focus and the reader has pressed
 * nothing, the focus moves on to the control the row has now.
 *
 * It asks a page for one thing only, `settingRowId` on each row's element.
 * What it answers tells a `<details>`' `toggle` handler whether the link opened
 * that element, true once: a page that remembers what its reader opens does
 * not remember that.
 */
export function useSettingFromHash(
  ready: boolean,
): (details: HTMLDetailsElement) => boolean {
  const opened = useRef(new WeakSet<HTMLDetailsElement>());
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
    ) {
      // One that is open already fires no `toggle` to be told apart.
      if (!fold.open) opened.current.add(fold);
      fold.open = true;
    }

    const focus = (): void => {
      const control =
        row.querySelector<HTMLElement>(CHOSEN) ??
        row.querySelector<HTMLElement>(CONTROL);
      if (control === null) row.tabIndex = -1;
      (control ?? row).focus({ preventScroll: true });
    };
    focus();
    row.scrollIntoView({ block: "start" });

    // The control that was focused may be taken out of the page by its own
    // field, which leaves the focus on the body. Only then is it set again:
    // a reader who went on to another field keeps it.
    const follow = new MutationObserver(() => {
      const active = document.activeElement;
      if (active === null || active === document.body || active === row)
        focus();
    });
    follow.observe(row, { childList: true, subtree: true });
    const stop = (): void => follow.disconnect();
    window.addEventListener("pointerdown", stop, { once: true, capture: true });
    window.addEventListener("keydown", stop, { once: true, capture: true });
    return () => {
      stop();
      window.removeEventListener("pointerdown", stop, { capture: true });
      window.removeEventListener("keydown", stop, { capture: true });
    };
  }, [ready, hash, key]);

  return (details) => opened.current.delete(details);
}
