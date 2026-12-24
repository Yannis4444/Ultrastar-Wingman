import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { SettingRead } from "../api";
import { listVideoQualityPresetsOptions } from "../api/@tanstack/react-query.gen";
import { useSettingSave } from "../hooks/useSettingSave";
import { settingRowId } from "../settings";
import CheckOption from "./CheckOption";
import { SettingSaved } from "./SettingField";
import SettingError from "./SettingError";
import SettingReset from "./SettingReset";
import "./SettingField.css";
import "./VideoQualityField.css";

interface Props {
  setting: SettingRead;
  /** Holds `settings.view` but not `settings.manage`: everything read-only. */
  readOnly: boolean;
}

const CUSTOM = "custom";

/**
 * `downloads.video_format` is a yt-dlp format string, which nobody should have
 * to write to pick "1080p". The presets come from the backend and each one is
 * simply a value for this setting, so what is stored stays readable — a preset
 * is recognised by its own format string coming back. The string itself is on
 * screen for *Custom* alone, where it is the thing being typed: under a preset
 * it was three lines of code in front of a host who picked "1080p".
 */
export default function VideoQualityField({ setting, readOnly }: Props) {
  const presets = useQuery(listVideoQualityPresetsOptions());
  // Sticky: picking "Custom" stores nothing until something is typed, so the
  // radio cannot be derived from the value alone.
  const [pickedCustom, setPickedCustom] = useState(false);
  const [draft, setDraft] = useState<string | null>(null);

  const options = presets.data?.presets ?? [];
  const stored = setting.value === null ? "" : String(setting.value);

  /** What the draft would change the setting to, `undefined` for nothing. */
  const unsaved = (): string | undefined =>
    draft === null || draft.trim() === "" || draft === stored
      ? undefined
      : draft;

  const {
    busy,
    saving,
    saved,
    error,
    invalid,
    lost,
    write,
    writeNext,
    tried,
    dismiss,
  } = useSettingSave(setting, {
    onSaved: () => setDraft(null),
    unsaved,
    typed: draft !== null,
  });

  // The option being saved is the chosen one for the length of the request,
  // so the mark does not stay behind on the old one while the keyboard is
  // already on the new. A refused one goes back.
  const shown = typeof saving === "string" ? saving : stored;
  // Until the presets arrive there is nothing to match against, so the raw
  // format string is the only honest control.
  const selected =
    options.find((preset) => preset.video_format === shown)?.key ??
    (options.length === 0 ? null : CUSTOM);
  const custom = pickedCustom || selected === CUSTOM || selected === null;

  // A refused option is not the chosen one any more, and the keyboard may
  // still be on it. When the write ends the focus goes to the option that is:
  // of a list of radios, the one that has the focus is the one a reader takes
  // for the answer.
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (busy) return;
    const active = document.activeElement;
    if (
      !(active instanceof HTMLInputElement) ||
      active.type !== "radio" ||
      active.checked ||
      list.current?.contains(active) !== true
    )
      return;
    list.current
      .querySelector<HTMLInputElement>("input[type=radio]:checked")
      ?.focus();
  }, [busy, stored]);

  const labelId = `setting-${setting.key}-label`;
  const descriptionId = `setting-${setting.key}-description`;
  const errorId = `setting-${setting.key}-error`;
  const describedBy =
    error === null ? descriptionId : `${descriptionId} ${errorId}`;
  const disabled = readOnly;

  const commit = (): void => {
    if (draft === null || busy) return;
    if (unsaved() === undefined) {
      setDraft(null);
      dismiss();
      return;
    }
    write(draft);
  };

  return (
    <div className="setting-field" id={settingRowId(setting.key)}>
      <div className="setting-row">
        <span className="setting-label" id={labelId}>
          Video quality
        </span>

        <SettingSaved shown={saved && draft === null} />

        {!readOnly && setting.value !== setting.default && (
          <SettingReset
            label="Video quality"
            // The default by the name it has on this list, never the yt-dlp
            // format string it stands for.
            title={`Reset to ${
              options.find((preset) => preset.video_format === setting.default)
                ?.label ?? "the default"
            }`}
            busy={busy}
            onReset={() => {
              setDraft(null);
              setPickedCustom(false);
              write(null);
            }}
          />
        )}
      </div>

      <div
        ref={list}
        className="video-quality-options"
        role="radiogroup"
        aria-labelledby={labelId}
        aria-describedby={describedBy}
      >
        {options.map((preset) => (
          <div className="video-quality-option" key={preset.key}>
            <CheckOption
              name={`${setting.key}-preset`}
              value={preset.key}
              label={preset.label}
              checked={!custom && selected === preset.key}
              disabled={disabled}
              onChange={() => {
                setPickedCustom(false);
                setDraft(null);
                // Leaving the format box for this press may have started a
                // write of what was typed there: the option pressed last wins.
                writeNext(preset.video_format);
              }}
            />
            <p className="video-quality-hint">{preset.description}</p>
          </div>
        ))}

        {options.length > 0 && (
          <div className="video-quality-option">
            <CheckOption
              name={`${setting.key}-preset`}
              value={CUSTOM}
              label="Custom"
              checked={custom}
              disabled={disabled}
              onChange={() => setPickedCustom(true)}
            />
            <p className="video-quality-hint">
              Write a yt-dlp format string yourself.
            </p>
          </div>
        )}
      </div>

      {custom && (
        <div className="video-quality-custom">
          <input
            className="text-input text-input-quiet"
            type="text"
            aria-label="yt-dlp format string"
            aria-describedby={error === null ? undefined : errorId}
            aria-invalid={invalid && draft !== null}
            value={draft ?? stored}
            disabled={disabled}
            readOnly={busy}
            aria-busy={busy}
            onChange={(event) => setDraft(event.target.value)}
            // As in `SettingField`: the blur after an Enter has nothing left
            // to write.
            onBlur={() => {
              if (draft !== null && !tried(draft)) commit();
            }}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault();
                commit();
              }
            }}
          />
          <p className="setting-description">
            For example <code>bestvideo[height&lt;=720]+bestaudio/best</code>.
          </p>
        </div>
      )}

      <p className="setting-description" id={descriptionId}>
        {setting.description}
      </p>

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
