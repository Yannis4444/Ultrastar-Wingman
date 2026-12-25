import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import type { TagRead } from "../api";
import {
  listSongsQueryKey,
  listTagAssignmentsOptions,
  listTagAssignmentsQueryKey,
  listTagsOptions,
  listTagsQueryKey,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import { builtInTags, type BuiltInTags } from "../tags";
import { useWingmanEvent, type WingmanEvent } from "./useWingmanEvents";

/** A tag was put on a song or taken off. */
interface SongTagsChanged extends WingmanEvent {
  /** `null` for a song a tag hides from guests, or hid until now. */
  song_id: string | null;
}

export interface Tags {
  /**
   * The tags this reader may view — the only ones a reader-facing surface draws:
   * the marks on a song row, the song modal's Tags row, the filter panel.
   */
  tags: TagRead[];
  /**
   * Everything the listing returned. Identical to `tags` for everybody but a
   * `tags.manage` holder, who is also shown the tags they gave themselves no
   * right to see — the admin list is the one surface that wants those.
   */
  allTags: TagRead[];
  /** Song id -> the tags on it, in the listing's order (by name). */
  bySong: Map<string, TagRead[]>;
  /** The viewable tags that belong on every song row carrying them (§1.4). */
  showInList: TagRead[];
  /** The viewable tags whose songs the list leaves out until asked. */
  hideByDefault: TagRead[];
  /**
   * The eight built-ins — the two marks and the six facets — as the party
   * configured them. Not tags and not in the lists above: a mark says something
   * about the *reader* and a facet something the song file already carries, so
   * they carry no permissions and everybody gets all eight. They fall back to
   * the app's own defaults until the listing answers.
   */
  builtIns: BuiltInTags;
  isPending: boolean;
  /**
   * One of the two listings came back with a failure. Everything above is then
   * as empty as it would be for a party with no tags at all, which is why a
   * surface that *counts* what is in here — the song modal's action bar —
   * has to ask before it prints a number.
   */
  isError: boolean;
  /** Ask again for whichever listing failed. */
  refetch: () => void;
  /**
   * Both listings answered, so the lists above are the whole truth. True as
   * well for a reader who may not see songs at all: nothing was asked for, and
   * "no tags" is the settled answer for them rather than one still in flight.
   */
  isSuccess: boolean;
}

const NO_TAGS: TagRead[] = [];

/** The events the library was already asked for again: every mounted `useTags`
 *  hears the same message, and one request answers all of them. */
const reloadedFor = new WeakSet<WingmanEvent>();

/**
 * The built-ins alone, for a surface that draws a heart or a microphone but no
 * tags — the wishlist tile on Home. `useTags` would drag the
 * assignments listing along, which is the expensive one and which Home has no
 * use for; this reads the same `GET /tags` cache and nothing else, so a page
 * that also uses `useTags` still makes one request.
 */
export function useBuiltInTags(): BuiltInTags {
  const auth = useAuth();
  const queryClient = useQueryClient();
  const available = auth.loaded && auth.can("songs.view");

  const tags = useQuery({ ...listTagsOptions(), enabled: available });

  // Recoloured or taken off the rows: the mark has to follow without a reload.
  useWingmanEvent("tags.changed", () => {
    void queryClient.invalidateQueries({ queryKey: listTagsQueryKey() });
  });

  const builtInRows = tags.data?.built_ins;
  return useMemo(() => builtInTags(builtInRows), [builtInRows]);
}

/**
 * The party's tags and which songs carry them — two requests shared by every
 * surface that draws a tag, so the song list, the song modal and the reel all
 * read one cache.
 *
 * A permission change can hide or reveal *songs*, not only tags, which is why
 * `tags.changed` invalidates the song library as well.
 */
export function useTags(): Tags {
  const auth = useAuth();
  const queryClient = useQueryClient();
  // `can` says yes to everything until /auth/me answers, so the listings wait
  // for it rather than firing a request the role may not be allowed to make.
  const available = auth.loaded && auth.can("songs.view");

  const tags = useQuery({ ...listTagsOptions(), enabled: available });
  const assignments = useQuery({
    ...listTagAssignmentsOptions(),
    enabled: available,
  });

  const { refetch: refetchTags } = tags;
  const { refetch: refetchAssignments } = assignments;

  /** The library again, once per message and not once per mounted hook. */
  const reloadSongs = (message: WingmanEvent): void => {
    if (reloadedFor.has(message)) return;
    reloadedFor.add(message);
    void queryClient.invalidateQueries({ queryKey: listSongsQueryKey() });
  };

  useWingmanEvent("tags.changed", (message) => {
    void queryClient.invalidateQueries({ queryKey: listTagsQueryKey() });
    void queryClient.invalidateQueries({
      queryKey: listTagAssignmentsQueryKey(),
    });
    // A tag whose `view_songs` moved takes its songs with it, in or out.
    reloadSongs(message);
  });
  useWingmanEvent<SongTagsChanged>("song_tags.changed", (message) => {
    void queryClient.invalidateQueries({
      queryKey: listTagAssignmentsQueryKey(),
    });
    // No id: the tag hides the song from guests, or did, so it may have come
    // into this reader's list or gone from it.
    if (message.song_id === null) reloadSongs(message);
  });

  const allTags = tags.data?.tags ?? NO_TAGS;
  const builtInRows = tags.data?.built_ins;
  const rows = assignments.data?.assignments;

  return useMemo(() => {
    const byId = new Map(allTags.map((tag) => [tag.id, tag]));
    const bySong = new Map<string, TagRead[]>();
    for (const row of rows ?? []) {
      const tag = byId.get(row.tag_id);
      // A tag the listing does not hold cannot be drawn; the two requests are
      // one snapshot apart while an event is being caught up with.
      if (tag === undefined) continue;
      for (const songId of row.song_ids) {
        const carried = bySong.get(songId);
        if (carried === undefined) bySong.set(songId, [tag]);
        else carried.push(tag);
      }
    }
    const viewable = allTags.filter((tag) => tag.can_view);
    return {
      tags: viewable,
      allTags,
      bySong,
      showInList: viewable.filter((tag) => tag.show_in_list),
      hideByDefault: viewable.filter((tag) => tag.hide_by_default),
      builtIns: builtInTags(builtInRows),
      // Pending until it is known that there is nothing to wait for: a list
      // drawn before the tags are in shows what a tag is about to hide.
      isPending:
        !auth.loaded ||
        (available && (tags.isPending || assignments.isPending)),
      // Nothing was asked for when the reader may not see songs, so there is
      // nothing that can have failed — and nothing left to wait for either.
      isError: available && (tags.isError || assignments.isError),
      refetch: () => {
        if (tags.isError) void refetchTags();
        if (assignments.isError) void refetchAssignments();
      },
      isSuccess:
        auth.loaded &&
        (!available || (tags.isSuccess && assignments.isSuccess)),
    };
  }, [
    allTags,
    builtInRows,
    rows,
    auth.loaded,
    available,
    tags.isPending,
    assignments.isPending,
    tags.isError,
    assignments.isError,
    tags.isSuccess,
    assignments.isSuccess,
    refetchTags,
    refetchAssignments,
  ]);
}
