import type { PlaylistMemberRead } from "./api";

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
