import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { lookupUsersOptions } from "../api/@tanstack/react-query.gen";

/** From here on the backend reads the query as the start of a name. A single
 *  letter finds only the account called exactly that. */
const MIN_PREFIX = 2;

/** Long enough that typing a name is one request, short enough to feel live. */
const DEBOUNCE_MS = 250;

/**
 * The "add people" search both the playlist's member list and the tag editor
 * put above their people rows: a field, a pause before the request goes out,
 * and the matching accounts.
 *
 * `enabled` is the caller's gate — the endpoint needs a right the page has
 * already worked out, and a reader who may not manage the thing must not send
 * the lookup at all.
 */
export function useUserLookup(enabled: boolean) {
  const [search, setSearch] = useState("");
  const [needle, setNeedle] = useState("");

  // One request per pause in the typing, not one per keystroke.
  useEffect(() => {
    const timer = setTimeout(() => setNeedle(search.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [search]);

  const suggestions = useQuery({
    ...lookupUsersOptions({ query: { q: needle } }),
    enabled: enabled && needle !== "",
  });
  // One letter that is nobody's whole name is somebody still typing, not a
  // search that found nothing.
  const searching =
    needle.length >= MIN_PREFIX || (suggestions.data?.users.length ?? 0) > 0;

  return {
    search,
    setSearch,
    /** Whether there is a request for the current needle to say anything about. */
    searching,
    suggestions,
    /** Empty the field without waiting for the debounce to catch up. */
    clear: () => {
      setSearch("");
      setNeedle("");
    },
  };
}
