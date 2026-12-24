import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  oidcConfigOptions,
  oidcConfigQueryKey,
} from "../api/@tanstack/react-query.gen";
import { useWingmanEvent } from "../hooks/useWingmanEvents";

/**
 * The one line under which an account is made while Wingman has none: whoever
 * makes the first one runs the place, and it must not be a surprise. Said to
 * every reader, and gone from an open form the moment somebody else was first.
 */
export default function FirstAccountNote() {
  const queryClient = useQueryClient();
  const login = useQuery(oidcConfigOptions()).data;
  // Registering and deleting an account both change the list of players.
  useWingmanEvent("players.changed", () => {
    void queryClient.invalidateQueries({ queryKey: oidcConfigQueryKey() });
  });

  if (!login?.first_account) return null;
  return (
    <p className="login-hint">The first account becomes the administrator.</p>
  );
}
