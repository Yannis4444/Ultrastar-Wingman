import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SlotConfigRead } from "../api";
import {
  listKaraokeSlotsOptions,
  listKaraokeSlotsQueryKey,
} from "../api/@tanstack/react-query.gen";
import { useWingmanEvent, type WingmanEvent } from "./useWingmanEvents";

interface SettingChanged extends WingmanEvent {
  key: string;
}

/**
 * The host changed how many people sing or in which colors: the slots are read
 * again where they are on screen, and marked out of date where they are not.
 * Once for the whole app (`App.tsx`), because the next picker may well be
 * opened on a page that had nothing listening when the event came.
 */
export function useSlotsChanged(): void {
  const queryClient = useQueryClient();
  useWingmanEvent<SettingChanged>("setting.changed", ({ key }) => {
    if (key !== "karaoke.player_colors") return;
    void queryClient.invalidateQueries({
      queryKey: listKaraokeSlotsQueryKey(),
    });
  });
}

export interface KaraokeSlots {
  /** The last answer, `undefined` before the first one. */
  data: SlotConfigRead | undefined;
  /** There is no answer at all: the read failed, and none came before it. */
  failed: boolean;
  /**
   * `data` may seed a selection. False without an answer, and while the one
   * there is is known to be out of date and its successor is on the way: a
   * selection opened with a color that is gone would be refused. When that read
   * fails, the old answer is the best there is.
   */
  current: boolean;
}

/** The host's singing slots, for whatever opens the room's selection. */
export function useKaraokeSlots(enabled = true): KaraokeSlots {
  const queryClient = useQueryClient();
  const slots = useQuery({ ...listKaraokeSlotsOptions(), enabled });
  const outdated =
    slots.isFetching &&
    queryClient.getQueryState(listKaraokeSlotsQueryKey())?.isInvalidated ===
      true;
  return {
    data: slots.data,
    // An answer keeps its error after a failed re-read, also while the next one
    // is on its way: with an answer there, only `current` tells.
    failed: slots.isError && slots.data === undefined,
    current: slots.data !== undefined && !outdated,
  };
}
