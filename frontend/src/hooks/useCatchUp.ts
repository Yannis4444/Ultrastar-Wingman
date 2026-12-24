import { useQueryClient } from "@tanstack/react-query";
import { useRef } from "react";
import { oidcPendingQueryKey } from "../api/@tanstack/react-query.gen";
import { socketDrops, useWingmanEvent } from "./useWingmanEvents";

/** The one answer that is a form: a sign-on waiting for its name does not
 *  outlive a restart, and asking would take the half-typed name off the page.
 *  Submitting it says what became of it. */
const PENDING_LOGIN = oidcPendingQueryKey()[0]._id;

/**
 * Asks again for everything on screen when the connection to Wingman is back.
 *
 * The backend says `server.ready` first on every connection. On any but the
 * page's first one the socket was away, and whatever was broadcast meanwhile is
 * lost for good: a phone that slept, or the TV through a restart, would go on
 * drawing the old lists until some later event happened to name them. The first
 * one finds a page that has only just asked, so it repeats nothing but what
 * failed: that page was opened while Wingman was still starting. Unless it took
 * more than one attempt, whose waits are as long as any other time away.
 *
 * Once for the whole app (`App.tsx`), so a hook needs no `server.ready` of its
 * own for a query. Only what is on screen is fetched; the rest is marked stale.
 * Forms keep their own copy of what they edit, as they do when the window gets
 * the focus back, which refetches the same queries.
 */
export function useCatchUp(): void {
  const queryClient = useQueryClient();
  const connectedBefore = useRef(false);
  const dropsBefore = useRef(socketDrops());

  useWingmanEvent("server.ready", () => {
    const wasAway =
      connectedBefore.current || socketDrops() !== dropsBefore.current;
    connectedBefore.current = true;
    void queryClient.invalidateQueries({
      predicate: ({ queryKey, state }) =>
        (wasAway || state.fetchFailureCount > 0) &&
        (queryKey[0] as { _id?: string } | undefined)?._id !== PENDING_LOGIN,
    });
  });
}
