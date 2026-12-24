import { useCallback, useLayoutEffect, useRef } from "react";

/** Who may take the focus over: an element, or a way to find it once the page
 *  has changed. */
type Heir = HTMLElement | null | (() => HTMLElement | null);

/** What got the focus last from an element that left. */
let lastHeir: Element | null = null;

/**
 * Gives the keyboard's focus to somebody else when the element that holds it
 * leaves the page: a row's own remove button, a *Try again* that worked. The
 * browser would drop it on the body, and the next Tab would start the page over.
 *
 * The answer is the element's `ref`. `heirs` is asked while the element still
 * stands, and names who may take over, the best first; those that leave with
 * it are passed over. Nobody is asked when the focus is elsewhere, and nothing
 * is taken from a reader who has moved it on.
 */
export function useFocusHeir<T extends HTMLElement>(
  heirs: (leaving: T) => Heir[],
): (element: T | null) => (() => void) | undefined {
  const ask = useRef(heirs);
  useLayoutEffect(() => {
    ask.current = heirs;
  });

  return useCallback((element: T | null) => {
    if (element === null) return;
    // React lets go of a ref before it takes the element out of the page.
    return () => {
      if (document.activeElement !== element) return;
      const candidates = ask.current(element);
      // After the commit, when what comes instead is there.
      queueMicrotask(() => {
        for (const candidate of candidates) {
          if (!focusLost()) return;
          const heir =
            typeof candidate === "function" ? candidate() : candidate;
          if (heir?.isConnected && focusOn(heir)) lastHeir = heir;
        }
      });
    };
  }, []);
}

/** Whether the focus still is where an element that left has put it. */
export function focusIsInherited(): boolean {
  return lastHeir !== null && document.activeElement === lastHeir;
}

/** Whether nothing holds the focus: the browser drops it on the body. */
function focusLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body;
}

/** Focuses `target`, a heading as well as a control, and whether it did. */
function focusOn(target: HTMLElement): boolean {
  target.focus();
  if (document.activeElement !== target && !target.hasAttribute("tabindex")) {
    // Not a control: reachable by script alone, and no stop on the way of Tab.
    target.tabIndex = -1;
    target.focus();
  }
  return document.activeElement === target;
}

/** The dialog or the page `element` is on. */
export function surfaceOf(element: HTMLElement): HTMLElement | null {
  return element.closest<HTMLElement>("[role=dialog], main");
}

/** The heading `element` stands under, `null` for none before it. */
export function headingBefore(element: HTMLElement): HTMLElement | null {
  const headings =
    surfaceOf(element)?.querySelectorAll<HTMLElement>("h1, h2, h3") ?? [];
  return (
    [...headings]
      .filter(
        (heading) =>
          (heading.compareDocumentPosition(element) &
            Node.DOCUMENT_POSITION_FOLLOWING) !==
          0,
      )
      .pop() ?? null
  );
}
