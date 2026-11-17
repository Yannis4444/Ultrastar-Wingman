import type { SpinRequest } from "./api";

/**
 * What the Random song page's reel picks from (ui-guidelines §7, Random song):
 * the options of its one quiet *Pick from* select, kept per device the way
 * where the reel runs is (`spinTarget.ts`). A playlist is no option here — its
 * reel is a page of its own, whose pool is the playlist — so nothing a
 * playlist's id could be remembered for.
 */

const SCOPE_STORAGE_KEY = "wingman.spinScope";

export const SPIN_SCOPES = [
  { value: "all", label: "All songs" },
  { value: "favorites", label: "Favorites" },
  { value: "wishlist", label: "Wishlist" },
  { value: "weighted", label: "Wishlist (weighted)" },
] as const satisfies readonly { value: SpinRequest["scope"]; label: string }[];

export type SpinScope = (typeof SPIN_SCOPES)[number]["value"];

export const DEFAULT_SPIN_SCOPE: SpinScope = "all";

export function isSpinScope(value: unknown): value is SpinScope {
  return SPIN_SCOPES.some((option) => option.value === value);
}

/**
 * The pool this device picked last, or *All songs* for anything else. Only
 * what was stored: whether the reader may still spin it, and whether there is
 * anything in it, is the page's to decide once it knows.
 */
export function readSpinScope(): SpinScope {
  try {
    const stored = window.localStorage.getItem(SCOPE_STORAGE_KEY);
    return isSpinScope(stored) ? stored : DEFAULT_SPIN_SCOPE;
  } catch {
    return DEFAULT_SPIN_SCOPE;
  }
}

export function writeSpinScope(scope: SpinScope): void {
  try {
    window.localStorage.setItem(SCOPE_STORAGE_KEY, scope);
  } catch {
    // Private mode or a full quota: the pool is a convenience, not a feature.
  }
}
