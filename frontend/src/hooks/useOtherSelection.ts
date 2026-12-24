import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import type { SelectionRead } from "../api";
import {
  getPlayerSelectionOptions,
  getPlayerSelectionQueryKey,
} from "../api/@tanstack/react-query.gen";
import { useWingmanEvent, type WingmanEvent } from "./useWingmanEvents";

/** `selection.changed`: the whole selection, or `null` once there is none. */
interface SelectionChanged extends WingmanEvent {
  selection: SelectionRead | null;
}

export interface OtherSelection {
  /** The song somebody else is picking singers for, once it has been read. */
  title: string | undefined;
  /** Nobody is picking any more: what this component waited for is over. */
  gone: boolean;
}

/**
 * The selection somebody else holds, followed for as long as it keeps this
 * component waiting (`blocked`): whose song it is, and the moment the room is
 * free again. Without the second a waiting phone kept its line, and its *Take
 * over*, over a room nobody was using. Shared by the player selection and
 * `useHostSpin`.
 */
export function useOtherSelection(blocked: boolean): OtherSelection {
  const queryClient = useQueryClient();
  const other = useQuery({ ...getPlayerSelectionOptions(), enabled: blocked });

  // The event carries the whole selection. A read still on the wire was
  // answered before it and must not land on top of it.
  useWingmanEvent<SelectionChanged>("selection.changed", (message) => {
    if (!blocked) return;
    const queryKey = getPlayerSelectionQueryKey();
    void queryClient.cancelQueries({ queryKey });
    queryClient.setQueryData(queryKey, { selection: message.selection });
  });

  // Never out of the cache alone: the last wait may have ended in `null`. Once
  // this wait has heard it, it holds until another selection is seen: a phone
  // back from a pocket asks again, and has nothing new to say meanwhile.
  const [over, setOver] = useState(false);
  const none = blocked && other.data?.selection === null;
  const gone = none && (over || !other.isFetching);
  if (over !== gone) setOver(gone);

  return { title: other.data?.selection?.song.title, gone };
}
