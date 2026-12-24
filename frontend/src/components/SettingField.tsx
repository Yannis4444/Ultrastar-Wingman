import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import type { SettingRead, SettingUpdate } from "../api";
import {
  listSettingsQueryKey,
  updateSettingMutation,
} from "../api/@tanstack/react-query.gen";
import { errorDetail, errorMessage, missingPermission } from "../errors";
import {
  choiceLabel,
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
export default function SettingField({ setting, readOnly }: Props) {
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

  const patch = (value: SettingUpdate["value"]): void =>
    save.mutate({ path: { key: setting.key }, body: { value } });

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
    if (draft === null) return;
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

  const label = labelize(setting.key);
  const link = SETTING_LINKS[setting.key];
  const inputId = `setting-${setting.key}`;
  const describedBy = `${inputId}-description`;
  // Multi-line settings are recognised by their description, not by a key list:
  // a new "one path per line" registry entry then needs no UI change.
  const multiline = setting.description.includes("per line");
  // A checkbox is the one control that stays on the label's line: it is a 40px
  // slot at the row's end, and alone under a label it would read as an orphan.
  const toggle = setting.value_type === "bool";
  const disabled = readOnly || save.isPending;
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
        <label className="setting-label" htmlFor={inputId}>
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
              onChange={(event) => setDraft(event.target.value)}
              onBlur={commit}
            />
          ) : (
            <input
              className="text-input text-input-quiet setting-input"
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

      {save.isError && (
        <p className="error-notice setting-error" role="alert">
          {saveError(save.error)}
        </p>
      )}
    </div>
  );
}
