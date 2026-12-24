import type { PlaylistMemberRead } from "./api";
import { errorDetail } from "./errors";

export type PlaylistAccess = PlaylistMemberRead["access"];

/**
 * What a member's access to a playlist is called. The API's own words are
 * `read`, `write` and `admin`, and *Admin* is the name of the group that holds
 * every right: somebody who may manage one playlist is not one of those.
 */
export const ACCESS_LABELS: Record<PlaylistAccess, string> = {
  read: "Read",
  write: "Edit",
  admin: "Manage",
};

/**
 * Whether a playlist's request failed because there is no such playlist, or
 * none this reader may see: the backend's 404, "unknown playlist '<id>'". Any
 * other failure says nothing about the playlist, which may be fine.
 */
export function playlistGone(error: unknown): boolean {
  return errorDetail(error)?.startsWith("unknown playlist") ?? false;
}
