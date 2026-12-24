import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import type { SettingRead, SettingUpdate } from "../api";
import {
  listSettingsQueryKey,
  updateSettingMutation,
} from "../api/@tanstack/react-query.gen";
import { settingMessage } from "../errors";

type Value = SettingUpdate["value"];

export interface SettingSave {
  /** A write is under way. The control stays enabled (`aria-busy`): a disabled
   *  one drops the keyboard's focus to the top of the page. */
  busy: boolean;
  /** What is being written, `undefined` while nothing is. */
  saving: Value | undefined;
  /** What the backend refused last, `undefined` once anything else happened. */
  refused: Value | undefined;
  /** True for the two seconds after a write: an acknowledgement, not a state. */
  saved: boolean;
  /** Why the last write was refused, in a sentence. */
  error: string | null;
  /** Writes `value` (`null`: back to the default), and whether it did: one
   *  write at a time, so a call during another is ignored. */
  write: (value: Value) => boolean;
  /** Takes back a refusal that is about a value no longer in the box. */
  dismiss: () => void;
}

/**
 * How every field of the Settings page writes its setting: one PATCH at a time,
 * the answer put into the settings list, *Saved* for two seconds, a refusal as
 * a sentence.
 */
export function useSettingSave(
  setting: SettingRead,
  onSaved?: (data: SettingRead, sent: Value) => void,
): SettingSave {
  const queryClient = useQueryClient();
  // Not `isPending`, which is one render late: Enter and the blur after it, or
  // two presses, can both run before that render.
  const writing = useRef(false);

  const save = useMutation({
    ...updateSettingMutation(),
    onSuccess: (data, { body }) => {
      queryClient.setQueryData<SettingRead[]>(listSettingsQueryKey(), (old) =>
        old?.map((row) => (row.key === data.key ? data : row)),
      );
      onSaved?.(data, body.value);
    },
    onSettled: () => {
      writing.current = false;
    },
  });

  const { isSuccess, reset, mutate } = save;
  useEffect(() => {
    if (!isSuccess) return;
    const timer = setTimeout(reset, 2000);
    return () => clearTimeout(timer);
  }, [isSuccess, reset]);

  return {
    busy: save.isPending,
    saving: save.isPending ? save.variables.body.value : undefined,
    refused: save.isError ? save.variables.body.value : undefined,
    saved: isSuccess,
    error: save.isError
      ? settingMessage(save.error, "Could not save the setting. Try again.")
      : null,
    write: (value) => {
      if (writing.current) return false;
      writing.current = true;
      mutate({ path: { key: setting.key }, body: { value } });
      return true;
    },
    dismiss: () => {
      if (save.isError) reset();
    },
  };
}
