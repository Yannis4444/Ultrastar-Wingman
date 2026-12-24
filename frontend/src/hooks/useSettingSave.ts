import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { updateSetting, type SettingRead, type SettingUpdate } from "../api";
import {
  listSettingsQueryKey,
  updateSettingMutation,
} from "../api/@tanstack/react-query.gen";
import { missingPermission, settingMessage } from "../errors";

type Value = SettingUpdate["value"];

interface Options {
  onSaved?: (data: SettingRead, sent: Value) => void;
  /**
   * What the reader changed and the field has not written yet, `undefined`
   * for nothing. Asked when the field goes away (Back, a closing tab), and
   * written then: the page promises that changes save as they are made.
   */
  unsaved?: () => Value | undefined;
  /** What failed is still typed in a box: the field offers to send it again
   *  (`lost`) where a choice is simply made again. */
  typed?: boolean;
}

export interface SettingSave {
  /** A write is under way. The control stays enabled (`aria-busy`): a disabled
   *  one drops the keyboard's focus to the top of the page. */
  busy: boolean;
  /** What is being written, `undefined` while nothing is. */
  saving: Value | undefined;
  /** What could not be saved last, `undefined` once anything else happened. */
  refused: Value | undefined;
  /** That was the backend's answer to the value itself: it is wrong, and
   *  sending it again would change nothing. */
  invalid: boolean;
  /** A typed value never got an answer, up to the answer of the next try: the
   *  notice and its *Try again* stay while that is under way. */
  lost: boolean;
  /** True for the two seconds after a write: an acknowledgement, not a state. */
  saved: boolean;
  /** Why the last write was refused, in a sentence. */
  error: string | null;
  /** Writes `value` (`null`: back to the default), and whether it did: one
   *  write at a time, so a call during another is ignored. */
  write: (value: Value) => boolean;
  /** The same for a value that must not be lost: during another write it
   *  waits for the answer, so the last one wins. */
  writeNext: (value: Value) => void;
  /** Whether `value` is on its way or was refused as it is: nothing to send
   *  again unless the reader asks for it. */
  tried: (value: Value) => boolean;
  /** Takes back a refusal that is about a value no longer in the box. */
  dismiss: () => void;
}

/** An answer to the request, where a network that failed or a crash gives
 *  none: every refusal of the settings API carries a `detail`. */
function isRefusal(error: unknown): boolean {
  return typeof error === "object" && error !== null && "detail" in error;
}

/**
 * How every field of the Settings page writes its setting: one PATCH at a time,
 * the answer put into the settings list, *Saved* for two seconds, a refusal as
 * a sentence, and what is still unsaved written when the field goes away.
 */
export function useSettingSave(
  setting: SettingRead,
  { onSaved, unsaved, typed = false }: Options = {},
): SettingSave {
  const queryClient = useQueryClient();
  // Not `isPending`, which is one render late: Enter and the blur after it, or
  // two presses, can both run before that render.
  const writing = useRef(0);
  // The value that waits for the write under way.
  const waiting = useRef<Value | undefined>(undefined);
  // The value sent last, until it is stored or was lost on the way: while it
  // is on its way or refused, only the reader sends it again.
  const attempted = useRef<Value | undefined>(undefined);

  // The write under way follows one whose typed value got no answer.
  const [again, setAgain] = useState(false);

  const save = useMutation({
    // `keepalive`: a write outlives the page it was made on.
    ...updateSettingMutation({ keepalive: true }),
    // Two writes of one setting never overlap: the second waits.
    scope: { id: `setting ${setting.key}` },
    onSuccess: (data, { body }) => {
      if (attempted.current === body.value) attempted.current = undefined;
      queryClient.setQueryData<SettingRead[]>(listSettingsQueryKey(), (old) =>
        old?.map((row) => (row.key === data.key ? data : row)),
      );
      onSaved?.(data, body.value);
    },
    onError: (error, { body }) => {
      if (!isRefusal(error) && attempted.current === body.value)
        attempted.current = undefined;
    },
    onSettled: () => {
      writing.current -= 1;
      if (writing.current <= 1) waiting.current = undefined;
    },
  });

  const { isSuccess, reset, mutate } = save;
  useEffect(() => {
    if (!isSuccess) return;
    const timer = setTimeout(reset, 2000);
    return () => clearTimeout(timer);
  }, [isSuccess, reset]);

  const lost =
    typed && (save.isError ? !isRefusal(save.error) : save.isPending && again);

  const request = (value: Value) => ({
    path: { key: setting.key },
    body: { value },
  });
  const tried = (value: Value): boolean => value === attempted.current;
  const writeNext = (value: Value): void => {
    if (writing.current > 0) waiting.current = value;
    writing.current += 1;
    attempted.current = value;
    setAgain(lost);
    mutate(request(value));
  };

  // What the field would lose by going away, asked of its latest render.
  const left = useRef<(pageGoes: boolean) => void>(() => {});
  useLayoutEffect(() => {
    left.current = (pageGoes) => {
      const value = unsaved?.();
      const next = value === undefined || tried(value) ? undefined : value;
      if (!pageGoes || writing.current === 0) {
        if (next !== undefined) writeNext(next);
        return;
      }
      // A page that goes cannot wait for the answer to the write under way.
      const last = next ?? waiting.current;
      if (last === undefined) return;
      attempted.current = last;
      updateSetting({ ...request(last), keepalive: true }).catch(() => {
        // Nobody is left to tell.
      });
    };
  });
  useEffect(() => {
    // A closing tab and a way out of Wingman end the page without unmounting.
    const onPageHide = (): void => left.current(true);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      left.current(false);
    };
  }, []);

  return {
    busy: save.isPending,
    saving: save.isPending ? save.variables.body.value : undefined,
    refused: save.isError ? save.variables.body.value : undefined,
    invalid:
      save.isError &&
      isRefusal(save.error) &&
      missingPermission(save.error) === null,
    lost,
    saved: isSuccess,
    error: lost
      ? "Could not save the setting."
      : save.isError
        ? settingMessage(save.error, "Could not save the setting. Try again.")
        : null,
    write: (value) => {
      if (writing.current > 0) return false;
      writeNext(value);
      return true;
    },
    writeNext,
    tried,
    dismiss: () => {
      if (!save.isError) return;
      attempted.current = undefined;
      reset();
    },
  };
}
