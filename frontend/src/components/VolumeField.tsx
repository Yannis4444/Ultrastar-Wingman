import { useEffect, useState } from "react";
import type { SettingRead } from "../api";
import { useSettingSave } from "../hooks/useSettingSave";
import { labelize, settingRowId } from "../settings";
import { SettingSaved } from "./SettingField";
import SettingReset from "./SettingReset";
import "./SettingField.css";

interface Props {
  setting: SettingRead;
  readOnly: boolean;
}

/** How long after the finger comes off the slider the value is written. Long
 *  enough that a drag across the track is one request, short enough that a tap
 *  lands before the reader looks away. */
const SETTLE_MS = 200;

/**
 * One of the four volumes, as a slider.
 *
 * A registered setting whose stored form is a number a person should not have
 * to type — `CUSTOM_FIELDS`'s own stated purpose. A volume is the one value in
 * the registry that is set by ear against the room, and a number box makes
 * "try it a bit quieter" into typing, tabbing and typing again.
 *
 * The row is `SettingField`'s down to the class names: the label with its
 * acknowledgement and its reset, the control on its own line, the description
 * under both. Only the control differs.
 */
export default function VolumeField({ setting, readOnly }: Props) {
  const stored = typeof setting.value === "number" ? setting.value : 0;
  // Non-null only while there is something to write, so another browser's
  // change still reaches a slider nobody is touching.
  const [draft, setDraft] = useState<number | null>(null);

  const { busy, refused, saved, error, write } = useSettingSave(
    setting,
    // The hand may have gone on while this value was on its way: only a draft
    // that is the value just stored is done with.
    (_, sent) => setDraft((now) => (now === sent ? null : now)),
  );

  // A drag is a stream of values; one request per pixel would be absurd, and
  // one per release would leave the room waiting for the finger to come off.
  // During a write the draft waits and goes out after the answer, so the value
  // the hand ends on is the last one written and no two writes overlap. A
  // refused value is not sent again by itself.
  useEffect(() => {
    if (draft === null || busy || draft === refused) return;
    const timer = setTimeout(() => {
      // Back where it started: nothing to write, and the slider is free to
      // follow another browser again.
      if (draft === stored) setDraft(null);
      else write(draft);
    }, SETTLE_MS);
    return () => clearTimeout(timer);
    // `write` is a new function on every render and always does the same.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, stored, busy, refused]);

  const label = labelize(setting.key);
  const inputId = `setting-${setting.key}`;
  const describedBy = `${inputId}-description`;
  const value = draft ?? stored;
  const resettable = setting.value !== setting.default;

  return (
    <div className="setting-field" id={settingRowId(setting.key)}>
      <div className="setting-row">
        <label className="setting-label" htmlFor={inputId}>
          {label}
        </label>

        <SettingSaved shown={saved && draft === null} />

        {/* The number the slider is at, so the row still says a value out
            loud: a bare track tells a reader nothing they can repeat. */}
        <span className="setting-volume-value">{value}%</span>

        {!readOnly && resettable && (
          <SettingReset
            label={label}
            title={`Reset to ${String(setting.default)}`}
            // Never ignored for a write under way: the default is one more
            // value the slider goes to, and waits its turn like any other.
            busy={false}
            onReset={() => {
              if (write(null)) setDraft(null);
              else setDraft(Number(setting.default));
            }}
          />
        )}
      </div>

      <div className="setting-control">
        <input
          className="range-input"
          id={inputId}
          aria-describedby={describedBy}
          type="range"
          min={0}
          max={100}
          step={1}
          value={value}
          disabled={readOnly}
          aria-busy={busy}
          aria-valuetext={`${value} percent`}
          onChange={(event) => setDraft(Number(event.target.value))}
        />
      </div>

      <p className="setting-description" id={describedBy}>
        {setting.description}
      </p>

      {error !== null && (
        <p className="error-notice setting-error" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
