import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { SettingRead, SettingUpdate } from "../api";
import {
  listSettingsQueryKey,
  updateSettingMutation,
} from "../api/@tanstack/react-query.gen";
import {
  errorDetail,
  errorMessage,
  missingPermission,
  type FieldProblem,
} from "../errors";
import {
  choiceLabel,
  isMultiline,
  isPath,
  labelize,
  SETTING_LINKS,
  settingRowId,
} from "../settings";
import ExternalLink from "./ExternalLink";
import { Icon } from "./icons";
import "./SettingField.css";

interface Props {
  setting: SettingRead;
  /** Holds `settings.view` but not `settings.manage`: everything read-only. */
  readOnly: boolean;
  /**
   * What is wrong with the stored value, where something outside the registry
   * knows: a folder that was saved and is not there (`usdxFieldProblems`). It
   * stands under the field for as long as it is true, because *Saved* only
   * says the value was written, never that it works.
   */
  problem?: FieldProblem;
  /**
   * A second line of description the page adds for as long as it is true:
   * what another setting does to this one right now.
   */
  note?: string;
}

interface SavedProps {
  /** Whether there is something to acknowledge right now. */
  shown: boolean;
  /**
   * Extra class for a word that is not "Saved" — it sizes the slot, so it goes
   * on the empty one too: a class only the shown span carried would give the
   * two states two widths and bring back the jump the slot exists to stop.
   */
  className?: string;
  children?: string;
}

/**
 * The acknowledgement at the end of a setting's label line, and the space it
 * holds: the slot is there whether or not anything is being acknowledged, so
 * the reset button beside it never slides when the word comes and goes. Only
 * the word is a live region — an empty one in every row would be announced by
 * nobody and found by every `getByRole("status")`.
 */
export function SettingSaved({
  shown,
  className,
  children = "Saved",
}: SavedProps) {
  const classes = `setting-saved${className === undefined ? "" : ` ${className}`}`;
  return shown ? (
    <span className={classes} role="status">
      {children}
    </span>
  ) : (
    <span className={classes} aria-hidden="true" />
  );
}

/** A 422 carries the registry's own complaint — worth showing verbatim. */
function saveError(error: unknown): string {
  const detail = errorDetail(error);
  return detail !== null && missingPermission(error) === null
    ? detail
    : errorMessage(error, "Could not save the setting.");
}

/**
 * One typed setting row: input by value type, saved on blur or Enter, or a
 * select where the setting takes one of a list, saved on the change.
 */
export default function SettingField({
  setting,
  readOnly,
  problem,
  note,
}: Props) {
  const queryClient = useQueryClient();
  // Non-null only while the user is editing, so a `setting.changed` broadcast
  // from another browser still reaches an untouched field.
  const [draft, setDraft] = useState<string | null>(null);

  const save = useMutation({
    ...updateSettingMutation(),
    onSuccess: (data) => {
      setDraft(null);
      queryClient.setQueryData<SettingRead[]>(listSettingsQueryKey(), (old) =>
        old?.map((row) => (row.key === data.key ? data : row)),
      );
    },
  });

  // One write at a time. While one is under way the control keeps the
  // keyboard (it is busy, never disabled: a disabled control drops the focus,
  // and the reader who just chose with the arrow keys is thrown to the top of
  // the page), and whatever is pressed meanwhile is not written.
  const busy = save.isPending;
  const patch = (value: SettingUpdate["value"]): void => {
    if (busy) return;
    save.mutate({ path: { key: setting.key }, body: { value } });
  };

  // "Saved" is an acknowledgement, not a state — it fades after a moment.
  const { isSuccess, reset } = save;
  useEffect(() => {
    if (!isSuccess) return;
    const timer = setTimeout(reset, 2000);
    return () => clearTimeout(timer);
  }, [isSuccess, reset]);

  // A secret always reads back as null, which is exactly the empty box it needs.
  const stored = setting.value === null ? "" : String(setting.value);
  const text = draft ?? stored;
  // What a select shows: the choice being saved, so it does not jump back to
  // the stored one for the length of the request. A refused one does go back.
  const saving = save.isPending ? save.variables.body.value : null;
  const chosen = saving === null ? stored : String(saving);

  const commit = (): void => {
    // Enter and the blur that follows it are one save, not two.
    if (draft === null || busy) return;
    // An empty secret box means "keep the stored one", never "clear it" —
    // that is what the Clear button is for.
    if (draft === stored || (setting.secret && draft === "")) {
      setDraft(null);
      return;
    }
    if (setting.value_type === "int" || setting.value_type === "float") {
      const parsed = Number(draft);
      // A non-numeric draft is dropped; a wrong numeric type (2.5 for an int)
      // goes to the backend and comes back as the 422 shown below.
      if (draft.trim() === "" || Number.isNaN(parsed)) setDraft(null);
      else patch(parsed);
      return;
    }
    patch(draft);
  };

  // A path that does not fit its box shows its end while nobody is typing in
  // it: the first folders of a long one say nothing, the folder's own
  // name at the end says which folder it is. Set again whenever the box gets
  // its size, because a box in a folded group has none when it is first drawn.
  const inputRef = useRef<HTMLInputElement>(null);
  const showsEnd = isPath(setting.key);
  // Whether the box is showing the end of a value that does not fit: its left
  // edge then fades (`SettingField.css`), so a cut folder name reads as "there
  // is more this way" and not as a broken letter.
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const input = inputRef.current;
    if (!showsEnd || input === null) return;
    const toEnd = (): void => {
      if (document.activeElement === input) return;
      input.scrollLeft = input.scrollWidth;
      setCut(input.scrollWidth > input.clientWidth);
    };
    toEnd();
    // Typing starts wherever the browser puts the caret, on the whole box.
    const whole = (): void => setCut(false);
    input.addEventListener("focus", whole);
    input.addEventListener("blur", toEnd);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(toEnd);
    observer?.observe(input);
    return () => {
      input.removeEventListener("focus", whole);
      input.removeEventListener("blur", toEnd);
      observer?.disconnect();
    };
  }, [showsEnd, text]);

  const label = labelize(setting.key);
  const link = SETTING_LINKS[setting.key];
  const inputId = `setting-${setting.key}`;
  const describedBy = `${inputId}-description`;
  const multiline = isMultiline(setting.key);
  // A checkbox is the one control that stays on the label's line: it is a 40px
  // slot at the row's end, and alone under a label it would read as an orphan.
  const toggle = setting.value_type === "bool";
  const disabled = readOnly;
  // A secret's value never comes back, so "is it configured" is the only
  // signal; everything else compares against its default.
  const resettable = setting.secret
    ? setting.is_set
    : setting.value !== setting.default;
  const defaultText =
    setting.choices !== null
      ? choiceLabel(setting.key, String(setting.default))
      : setting.default === ""
        ? "empty"
        : String(setting.default);

  return (
    <div className="setting-field" id={settingRowId(setting.key)}>
      {/* The label's line: what the setting is called, whether it was just
          saved, and the way back to the default. */}
      <div className="setting-row">
        <label
          // A switch has no second line, so its label is the target: the whole
          // line at the touch floor, not a 21px strip of words beside a 20px box.
          className={`setting-label${toggle ? " setting-label-toggle" : ""}`}
          htmlFor={inputId}
        >
          {label}
        </label>

        <SettingSaved shown={save.isSuccess && draft === null} />

        {!readOnly && resettable && (
          <button
            type="button"
            className="icon-button icon-button-bordered"
            aria-label={`${setting.secret ? "Clear" : "Reset"} ${label}`}
            title={
              setting.secret
                ? "Clear the stored value"
                : `Reset to ${defaultText}`
            }
            disabled={save.isPending}
            // Keeps the focus where it is, so a half-typed value (a secret!)
            // is not saved by the blur this click would otherwise trigger.
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setDraft(null);
              patch(null);
            }}
          >
            <Icon name="refresh" />
          </button>
        )}

        {toggle && (
          <input
            type="checkbox"
            className="setting-toggle"
            id={inputId}
            aria-describedby={describedBy}
            checked={setting.value === true}
            disabled={disabled}
            aria-busy={busy}
            onChange={(event) => patch(event.target.checked)}
          />
        )}
      </div>

      {/* The input's line: the box alone, the width of the field. */}
      {!toggle && (
        <div className="setting-control">
          {setting.choices !== null ? (
            <select
              className="text-input text-input-quiet setting-input"
              id={inputId}
              aria-describedby={describedBy}
              value={chosen}
              disabled={disabled}
              aria-busy={busy}
              onChange={(event) => patch(event.target.value)}
            >
              {setting.choices.map((choice) => (
                <option key={choice} value={choice}>
                  {choiceLabel(setting.key, choice)}
                </option>
              ))}
            </select>
          ) : multiline ? (
            // Blur only: Enter has to insert a line here.
            <textarea
              className="text-input text-input-quiet setting-textarea"
              id={inputId}
              aria-describedby={describedBy}
              rows={3}
              value={text}
              disabled={disabled}
              // What is typed while a save is on its way would be thrown away
              // by its answer, so nothing is: the box waits, focus and all.
              readOnly={busy}
              aria-busy={busy}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
            />
          ) : (
            <input
              ref={inputRef}
              className={`text-input text-input-quiet setting-input${
                cut ? " setting-input-cut" : ""
              }`}
              id={inputId}
              aria-describedby={describedBy}
              type={
                setting.secret
                  ? "password"
                  : setting.value_type === "str"
                    ? "text"
                    : "number"
              }
              step={setting.value_type === "float" ? "any" : undefined}
              autoComplete={setting.secret ? "new-password" : undefined}
              placeholder={
                setting.secret && setting.is_set ? "(unchanged)" : undefined
              }
              value={text}
              disabled={disabled}
              readOnly={busy}
              aria-busy={busy}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  commit();
                }
              }}
            />
          )}
        </div>
      )}

      <p className="setting-description" id={describedBy}>
        {setting.description}
        {link !== undefined && (
          // After the backend's words, never inside them: the description is
          // plain text, and the address is the frontend's (`SETTING_LINKS`).
          <>
            {" "}
            <ExternalLink href={link.href}>{link.label}</ExternalLink>
          </>
        )}
      </p>

      {note !== undefined && (
        <p className="setting-description setting-note" role="status">
          {note}
        </p>
      )}

      {/* A state, not the answer to a press: it was true before the page was
          opened and stays until the value works. An empty box is said in the
          voice of a group's own line of state, a value that does not work as
          the error it is. */}
      {problem !== undefined &&
        (problem.missing ? (
          <p className="setting-missing" role="status">
            <Icon name="alert" />
            {problem.text}
          </p>
        ) : (
          <p className="error-notice setting-error" role="status">
            {problem.text}
          </p>
        ))}

      {save.isError && (
        <p className="error-notice setting-error" role="alert">
          {saveError(save.error)}
        </p>
      )}
    </div>
  );
}
