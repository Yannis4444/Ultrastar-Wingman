import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { SettingRead } from "../api";
import {
  listKaraokeColorsOptions,
  listKaraokeSlotsOptions,
  listKaraokeSlotsQueryKey,
} from "../api/@tanstack/react-query.gen";
import { useSettingSave } from "../hooks/useSettingSave";
import { parseSlots, recolored, resized } from "../karaokeSlots";
import { settingRowId } from "../settings";
import { SettingSaved } from "./SettingField";
import SettingReset from "./SettingReset";
import "./SettingField.css";
import "./KaraokeSlotsField.css";

interface Props {
  setting: SettingRead;
  /** Holds `settings.view` but not `settings.manage`: everything read-only. */
  readOnly: boolean;
}

/**
 * The one setting that is a list: `karaoke.player_colors`. Shown as what it
 * means — how many people sing at once, and which color each of them gets —
 * instead of the comma-separated string it is stored as.
 */
export default function KaraokeSlotsField({ setting, readOnly }: Props) {
  const queryClient = useQueryClient();
  // The whole palette to choose from, and the counts USDX accepts. Both come
  // from the backend: no color and no count is ever hardcoded here.
  const colors = useQuery(listKaraokeColorsOptions());
  const slotConfig = useQuery(listKaraokeSlotsOptions());

  const { busy, saving, saved, error, write } = useSettingSave(setting, {
    onSaved: () => {
      // The player selection reads the same slots — it must not keep offering
      // a color that is no longer one.
      void queryClient.invalidateQueries({
        queryKey: listKaraokeSlotsQueryKey(),
      });
    },
  });

  const palette = colors.data?.colors ?? [];
  const hexOf = (name: string): string =>
    palette.find((color) => color.name === name)?.hex ?? "transparent";
  const counts = slotConfig.data?.player_counts ?? [];

  // What is being saved while a write is under way, so a select does not jump
  // back to the stored slots until the answer. A refused one does go back.
  const slots = parseSlots(
    saving === undefined
      ? setting.value
      : saving === null
        ? setting.default
        : saving,
  );
  // Never for a write under way, which only makes the controls busy: a
  // disabled select drops the keyboard's focus (`SettingField`).
  const disabled = readOnly;
  const resettable = setting.value !== setting.default;

  // `next` was worked out from slots a write under way may not get stored: a
  // second change is not taken until its answer (`write`).
  const store = (next: string[]) => write(next.join(","));

  const countId = `setting-${setting.key}-count`;
  const descriptionId = `setting-${setting.key}-description`;
  const errorId = error === null ? undefined : `setting-${setting.key}-error`;

  return (
    <div className="karaoke-slots" id={settingRowId(setting.key)}>
      <div className="setting-field">
        <div className="setting-row">
          <label className="setting-label" htmlFor={countId}>
            Singers at once
          </label>

          <SettingSaved shown={saved} />

          {!readOnly && resettable && (
            <SettingReset
              label="Singers at once"
              title={`Reset to ${parseSlots(setting.default).join(", ")}`}
              busy={busy}
              onReset={() => write(null)}
            />
          )}
        </div>

        <div className="setting-control">
          <select
            className="text-input text-input-quiet setting-input"
            id={countId}
            aria-describedby={
              errorId === undefined
                ? descriptionId
                : `${descriptionId} ${errorId}`
            }
            value={slots.length}
            // Without the palette there are no colors to grow into, and raising
            // the count would quietly save fewer slots than it shows.
            disabled={disabled || counts.length === 0 || palette.length === 0}
            aria-busy={busy}
            onChange={(event) =>
              store(
                resized(
                  slots,
                  Number(event.target.value),
                  palette.map((color) => color.name),
                ),
              )
            }
          >
            {/* A stored count the backend no longer offers still has to show. */}
            {(counts.includes(slots.length)
              ? counts
              : [...counts, slots.length].sort((a, b) => a - b)
            ).map((count) => (
              <option key={count} value={count}>
                {count}
              </option>
            ))}
          </select>
        </div>

        <p className="setting-description" id={descriptionId}>
          {setting.description}
        </p>
      </div>

      {slots.map((name, index) => {
        const slotId = `setting-${setting.key}-${index}`;
        return (
          <div className="setting-field" key={slotId}>
            {/* One line per slot: the name, its color and the select that
                changes it. A color name is one short word, so the select
                needs no line of its own, and six slots stay one screen. */}
            <div className="setting-row karaoke-slot-row">
              <label className="setting-label" htmlFor={slotId}>
                Slot {index + 1}
              </label>
              <span
                className="karaoke-slot-swatch"
                style={{ backgroundColor: hexOf(name) }}
                aria-hidden="true"
              />
              <select
                className="text-input text-input-quiet karaoke-slot-select"
                id={slotId}
                aria-describedby={errorId}
                value={name}
                disabled={disabled || palette.length === 0}
                aria-busy={busy}
                onChange={(event) =>
                  store(recolored(slots, index, event.target.value))
                }
              >
                {/* Until the palette arrives, the slot's own color is the only
                    option there can be — a select whose value is not among its
                    options would show up blank. */}
                {(palette.length === 0 ? [{ name, hex: "" }] : palette).map(
                  (color) => (
                    <option key={color.name} value={color.name}>
                      {color.name.replace("_", " ")}
                    </option>
                  ),
                )}
              </select>
            </div>
          </div>
        );
      })}

      {error !== null && (
        <p
          className="error-notice setting-error karaoke-slots-error"
          id={errorId}
          role="alert"
        >
          {error}
        </p>
      )}
    </div>
  );
}
