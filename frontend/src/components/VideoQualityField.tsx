import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { SettingRead } from "../api";
import {
  listSettingsQueryKey,
  listVideoQualityPresetsOptions,
  updateSettingMutation,
} from "../api/@tanstack/react-query.gen";
import { errorDetail, errorMessage, missingPermission } from "../errors";
import { settingRowId } from "../settings";
import CheckOption from "./CheckOption";
import { Icon } from "./icons";
import { SettingSaved } from "./SettingField";
import "./SettingField.css";
import "./VideoQualityField.css";

interface Props {
  setting: SettingRead;
  /** Holds `settings.view` but not `settings.manage`: everything read-only. */
  readOnly: boolean;
}

const CUSTOM = "custom";

/** A 422 carries the registry's own complaint — worth showing verbatim. */
function saveError(error: unknown): string {
  const detail = errorDetail(error);
  return detail !== null && missingPermission(error) === null
    ? detail
    : errorMessage(error, "Could not save the video quality.");
}

/**
 * `downloads.video_format` is a yt-dlp format string, which nobody should have
 * to write to pick "1080p". The presets come from the backend and each one is
 * simply a value for this setting, so what is stored stays readable — a preset
 * is recognised by its own format string coming back. The string itself is on
 * screen for *Custom* alone, where it is the thing being typed: under a preset
 * it was three lines of code in front of a host who picked "1080p".
 */
export default function VideoQualityField({ setting, readOnly }: Props) {
  const queryClient = useQueryClient();
  const presets = useQuery(listVideoQualityPresetsOptions());
  // Sticky: picking "Custom" stores nothing until something is typed, so the
  // radio cannot be derived from the value alone.
  const [pickedCustom, setPickedCustom] = useState(false);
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

  // "Saved" is an acknowledgement, not a state — it fades after a moment.
  const { isSuccess, reset } = save;
  useEffect(() => {
    if (!isSuccess) return;
    const timer = setTimeout(reset, 2000);
    return () => clearTimeout(timer);
  }, [isSuccess, reset]);

  const options = presets.data?.presets ?? [];
  const stored = setting.value === null ? "" : String(setting.value);
  // The option being saved is the chosen one for the length of the request,
  // so the mark does not stay behind on the old one while the keyboard is
  // already on the new. A refused one goes back.
  const busy = save.isPending;
  const saving = busy ? save.variables.body.value : null;
  const shown = typeof saving === "string" ? saving : stored;
  // Until the presets arrive there is nothing to match against, so the raw
  // format string is the only honest control.
  const selected =
    options.find((preset) => preset.video_format === shown)?.key ??
    (options.length === 0 ? null : CUSTOM);
  const custom = pickedCustom || selected === CUSTOM || selected === null;

  // One write at a time, and the options stay focusable while it is under
  // way (`SettingField`: a disabled control drops the keyboard's focus).
  const store = (value: string): void => {
    if (busy) return;
    save.mutate({ path: { key: setting.key }, body: { value } });
  };

  // Whatever was pressed while a write was under way was not written, and may
  // have left the keyboard on an option that is not the chosen one. When the
  // write ends the focus goes to the option that is: of a list of radios, the
  // one that has the focus is the one a reader takes for the answer.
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
  const describedBy = `setting-${setting.key}-description`;
  const disabled = readOnly;

  const commit = (): void => {
    if (draft === null || busy) return;
    if (draft.trim() === "" || draft === stored) {
      setDraft(null);
      return;
    }
    store(draft);
  };

  return (
    <div className="setting-field" id={settingRowId(setting.key)}>
      <div className="setting-row">
        <span className="setting-label" id={labelId}>
          Video quality
        </span>

        <SettingSaved shown={save.isSuccess && draft === null} />

        {!readOnly && setting.value !== setting.default && (
          <button
            type="button"
            className="icon-button icon-button-bordered"
            aria-label="Reset Video quality"
            // The default by the name it has on this list, never the yt-dlp
            // format string it stands for.
            title={`Reset to ${
              options.find((preset) => preset.video_format === setting.default)
                ?.label ?? "the default"
            }`}
            disabled={save.isPending}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => {
              setDraft(null);
              setPickedCustom(false);
              save.mutate({
                path: { key: setting.key },
                body: { value: null },
              });
            }}
          >
            <Icon name="refresh" />
          </button>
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
                store(preset.video_format);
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
            value={draft ?? stored}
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
          <p className="setting-description">
            For example <code>bestvideo[height&lt;=720]+bestaudio/best</code>.
          </p>
        </div>
      )}

      <p className="setting-description" id={describedBy}>
        {setting.description}
      </p>

      {save.isError && (
        <p className="error-notice setting-error" role="alert">
          {saveError(save.error)}
        </p>
      )}
    </div>
  );
}
