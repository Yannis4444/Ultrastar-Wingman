import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type { FavoritesRead } from "../api";
import {
  addFavoriteMutation,
  listFavoritesOptions,
  listFavoritesQueryKey,
  removeFavoriteMutation,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";

export interface Favorites {
  /** False for an anonymous browser: favorites need an account to belong to. */
  available: boolean;
  /** Whether the listing has answered, or failed: `ids` is all there will be
      and not merely empty for now. Never for an anonymous browser or a caller
      that did not ask for the listing. */
  loaded: boolean;
  /** Why there is no listing, `null` while there is one or none was asked for:
      `ids` is empty then, which says nothing about the account's favorites. */
  loadError: unknown;
  /** Ask for the listing again. */
  retry: () => void;
  ids: Set<string>;
  toggle: (songId: string) => void;
  /** Why the last toggle did not stick, for a notice next to the heart. */
  error: unknown;
}

export interface FavoritesOptions {
  /**
   * Whether the listing is fetched at all. For a surface that only sometimes
   * needs it — the reel over a fixed playlist never does. Only for a caller
   * that draws no heart: without the listing `ids` is empty, so `toggle` would
   * favorite a song that already is one. `available` still answers on its own,
   * so a caller may ask whether there is an account without fetching anything.
   */
  enabled?: boolean;
}

/**
 * The caller's favorites with an optimistic toggle: the heart flips on click and
 * flips back if the request fails.
 */
export function useFavorites({
  enabled = true,
}: FavoritesOptions = {}): Favorites {
  const queryClient = useQueryClient();
  const auth = useAuth();
  const available = auth.user !== null;
  const key = listFavoritesQueryKey();

  const favorites = useQuery({
    ...listFavoritesOptions(),
    enabled: available && enabled,
  });
  // One set per answer, not one per render: the Songs list memoizes what it
  // shows on this very set, and a fresh one every time made that memo — over
  // thousands of songs — recompute on every keystroke. The optimistic toggle
  // below writes a new `data` object, so the set still moves with the heart.
  const data = favorites.data;
  const ids = useMemo(() => new Set(data?.song_ids ?? []), [data]);

  const flip = (songId: string, wanted: boolean): FavoritesRead | undefined => {
    const previous = queryClient.getQueryData<FavoritesRead>(key);
    // Without a listing there is nothing to flip: one made up here would hold
    // this song alone and pass for all the favorites there are.
    if (previous === undefined) return undefined;
    const kept = previous.song_ids.filter((id) => id !== songId);
    queryClient.setQueryData<FavoritesRead>(key, {
      song_ids: wanted ? [...kept, songId] : kept,
    });
    return previous;
  };
  const rollback = (previous: FavoritesRead | undefined) =>
    queryClient.setQueryData(key, previous);
  /** Nothing was flipped, so the listing itself has to say what became of it. */
  const askAgain = (previous: FavoritesRead | undefined) => {
    if (previous === undefined)
      void queryClient.invalidateQueries({ queryKey: key });
  };

  const add = useMutation({
    ...addFavoriteMutation(),
    onMutate: (options) => flip(options.path.song_id, true),
    onError: (_error, _options, previous) => rollback(previous),
    onSettled: (_data, _error, _options, previous) => askAgain(previous),
  });
  const remove = useMutation({
    ...removeFavoriteMutation(),
    onMutate: (options) => flip(options.path.song_id, false),
    onError: (_error, _options, previous) => rollback(previous),
    onSettled: (_data, _error, _options, previous) => askAgain(previous),
  });

  return {
    available,
    loaded: available && enabled && !favorites.isPending,
    loadError: favorites.data === undefined ? favorites.error : null,
    retry: () => void favorites.refetch(),
    ids,
    toggle: (songId) => {
      const [wanted, other] = ids.has(songId) ? [remove, add] : [add, remove];
      // A press answers for the one before it, whichever way that one went.
      other.reset();
      wanted.mutate({ path: { song_id: songId } });
    },
    error: add.error ?? remove.error,
  };
}
