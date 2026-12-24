import { errorDetail, errorMessage } from "./errors";
import type { SelectionLostReason } from "./hooks/useSelectionLock";

/** Why this phone's selection is over. One also closes by itself after a while
 *  with nobody touching it, so only a replaced one was taken by somebody. */
export const LOST_LINES: Record<SelectionLostReason, string> = {
  closed: "The selection was closed.",
  replaced: "Somebody else took over the selection.",
};

/** Why a write with this phone's token was refused, where the reason is that the
 *  selection is not this phone's any more; `null` for every other refusal. */
export function lostReason(error: unknown): SelectionLostReason | null {
  const detail = errorDetail(error);
  if (detail === "not_the_opener") return "replaced";
  return detail === "no_selection" ? "closed" : null;
}

/** The song was deleted, or lost in a rescan, while it stood on this screen. */
export const SONG_GONE =
  "This song is no longer in the library. Pick another one.";

const PLAYER_GONE =
  "One of the singers is no longer in the player list. Pick the singers again.";

/** The backend's 404 for a song it does not know, which no retry gets past. */
export function songIsGone(error: unknown): boolean {
  return errorDetail(error)?.startsWith("unknown song ") ?? false;
}

/** The same for a player: the roster this phone knows is out of date. */
export function playerIsGone(error: unknown): boolean {
  return errorDetail(error)?.startsWith("unknown player ") ?? false;
}

/**
 * Notice text for a refused selection, spin or start. The backend's own detail
 * names ids and slugs, so one this app has no sentence for falls back to the
 * caller's and is never drawn. `user` is who is reading, `null` for a guest,
 * and has to be said: a guest who may not start songs is offered to log in.
 */
export function selectionMessage(
  error: unknown,
  fallback: string,
  user: object | null,
): string {
  if (songIsGone(error)) return SONG_GONE;
  if (playerIsGone(error)) return PLAYER_GONE;
  return errorMessage(error, fallback, user);
}
