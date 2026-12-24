import { useEffect, useRef, useState } from "react";
import type { SettingRead, SettingUpdate } from "../api";
import type { FieldProblem } from "../errors";
import { useSettingSave } from "../hooks/useSettingSave";
import {
  choiceLabel,
  clearSecretNote,
  emptyPathNote,
  isMultiline,
  isPath,
  labelize,
  SETTING_LINKS,
  settingRowId,
} from "../settings";
import ExternalLink from "./ExternalLink";
import { Icon } from "./icons";
import SettingError from "./SettingError";
import SettingReset from "./SettingReset";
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
  // Non-null only while the user is editing, so a `setting.changed` broadcast
  // from another browser still reaches an untouched field.
  const [draft, setDraft] = useState<string | null>(null);

  // While a reader is asked about clearing a value, leaving the box for that
  // question must not save what was typed in it.
  const [asking, setAsking] = useState(false);

  /** What the draft would change the setting to, `undefined` for nothing. */
  const unsaved = (): SettingUpdate["value"] | undefined => {
    if (draft === null || asking || draft === stored) return undefined;
    // An empty secret box means "keep the stored one", never "clear it":
    // that is what the Clear button is for.
    if (setting.secret && draft === "") return undefined;
    if (setting.value_type !== "int" && setting.value_type !== "float")
      return draft;
    const parsed = Number(draft);
    // A non-numeric draft is dropped, and so is 1e999, which JSON would turn
    // into the `null` of a reset; a wrong numeric type (2.5 for an int) goes
    // to the backend and comes back as the 422 shown below.
    if (draft.trim() === "" || !Number.isFinite(parsed)) return undefined;
    // "05" over a stored 5: another text, the same value.
    return parsed === setting.value ? undefined : parsed;
  };

  const { busy, saving, saved, error, invalid, lost, write, tried, dismiss } =
    useSettingSave(setting, {
      onSaved: () => setDraft(null),
      unsaved,
      typed: draft !== null,
    });

  // A secret always reads back as null, which is exactly the empty box it needs.
  const stored = setting.value === null ? "" : String(setting.value);
  const text = draft ?? stored;
  // What a select or a switch shows: the choice being saved, so it does not
  // jump back to the stored one for the length of the request. A refused one
  // does go back.
  const chosen =
    saving === undefined
      ? setting.value
      : saving === null
        ? setting.default
        : saving;

  const commit = (): void => {
    if (draft === null || busy || asking) return;
    const value = unsaved();
    if (value !== undefined) {
      write(value);
      return;
    }
    // What was typed is not going to be saved: the stored value is back, and a
    // refusal of what stood there before has nothing left to be about.
    setDraft(null);
    dismiss();
  };

  // The blur that follows an Enter has nothing left to write, also when the
  // answer was a refusal of that value. Pressing Enter again does try again,
  // and so does leaving the box where the value never got an answer.
  const leave = (): void => {
    const value = unsaved();
    if (value === undefined || !tried(value)) commit();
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
    // The browser puts a box it leaves back to its start, after the event.
    let frame = 0;
    const left = (): void => {
      frame = requestAnimationFrame(toEnd);
    };
    // Typing starts wherever the browser puts the caret, on the whole box.
    const whole = (): void => setCut(false);
    input.addEventListener("focus", whole);
    input.addEventListener("blur", left);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(toEnd);
    observer?.observe(input);
    return () => {
      input.removeEventListener("focus", whole);
      input.removeEventListener("blur", left);
      cancelAnimationFrame(frame);
      observer?.disconnect();
    };
  }, [showsEnd, text]);

  const label = labelize(setting.key);
  const link = SETTING_LINKS[setting.key];
  const inputId = `setting-${setting.key}`;
  const descriptionId = `${inputId}-description`;
  const problemId = `${inputId}-problem`;
  const errorId = `${inputId}-error`;
  const describedBy = [
    descriptionId,
    problem !== undefined ? problemId : null,
    error !== null ? errorId : null,
  ]
    .filter((id) => id !== null)
    .join(" ");
  // Only where the box holds the wrong value: a refused choice or switch is
  // back on the stored one.
  const wrong = problem?.missing === false || (invalid && draft !== null);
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

        <SettingSaved shown={saved && draft === null} />

        {!readOnly && resettable && (
          <SettingReset
            label={label}
            title={
              setting.secret
                ? "Clear the stored value"
                : `Reset to ${defaultText}`
            }
            busy={busy}
            verb={setting.secret ? "Clear" : "Reset"}
            question={
              setting.secret
                ? clearSecretNote(setting.key)
                : setting.default === ""
                  ? (emptyPathNote(setting.key) ?? undefined)
                  : undefined
            }
            onAsking={setAsking}
            onReset={() => {
              setDraft(null);
              write(null);
            }}
          />
        )}

        {toggle && (
          <input
            type="checkbox"
            className="setting-toggle"
            id={inputId}
            aria-describedby={describedBy}
            aria-invalid={wrong}
            checked={chosen === true}
            disabled={disabled}
            aria-busy={busy}
            onChange={(event) => write(event.target.checked)}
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
              aria-invalid={wrong}
              value={chosen === null ? "" : String(chosen)}
              disabled={disabled}
              aria-busy={busy}
              onChange={(event) => write(event.target.value)}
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
              aria-invalid={wrong}
              rows={3}
              value={text}
              disabled={disabled}
              // What is typed while a save is on its way would be thrown away
              // by its answer, so nothing is: the box waits, focus and all.
              readOnly={busy}
              aria-busy={busy}
              onChange={(event) => setDraft(event.target.value)}
              onBlur={leave}
            />
          ) : (
            <input
              ref={inputRef}
              className={`text-input text-input-quiet setting-input${
                cut ? " setting-input-cut" : ""
              }`}
              id={inputId}
              aria-describedby={describedBy}
              aria-invalid={wrong}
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
              onBlur={leave}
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

      <p className="setting-description" id={descriptionId}>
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
          <p className="setting-missing" id={problemId} role="status">
            <Icon name="alert" />
            {problem.text}
          </p>
        ) : (
          <p
            className="error-notice setting-error"
            id={problemId}
            role="status"
          >
            {problem.text}
          </p>
        ))}

      {error !== null && (
        <SettingError
          id={errorId}
          message={error}
          onRetry={lost ? commit : undefined}
          busy={busy}
        />
      )}
    </div>
  );
}
