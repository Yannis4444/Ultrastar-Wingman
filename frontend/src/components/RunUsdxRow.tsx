import { useMutation, useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import {
  launchUsdxMutation,
  usdxStatusOptions,
} from "../api/@tanstack/react-query.gen";
import { errorMessage, usdxLaunchRefusal } from "../errors";
import { useWingmanEvent, type WingmanEvent } from "../hooks/useWingmanEvents";
import { movesStatus } from "../settings";
import { Icon } from "./icons";
import "./SettingField.css";
import "./RunUsdxRow.css";

interface SettingChanged extends WingmanEvent {
  key: string;
}

interface Props {
  /** Holds `settings.view` but not `settings.manage`: nothing to press. */
  readOnly: boolean;
  /** Ultrastar Deluxe comes with this installation, so there are no paths
      below this row for a failed start to point at. */
  bundled?: boolean;
}

/**
 * An action, not a setting: some of what a karaoke evening needs — which
 * microphone is player one, above all — can only be set inside Ultrastar
 * Deluxe, so the settings offer a way to get there. Named as the host screen
 * names the same action, *Open Ultrastar Deluxe*: one action, one name.
 */
export default function RunUsdxRow({ readOnly, bundled = false }: Props) {
  const launch = useMutation(launchUsdxMutation());

  // "Started"/"Running" acknowledges the press, like the "Saved" of a field —
  // it must not stay: nothing tells us when the host closes USDX again, so a
  // word that stood there would be claiming a state it cannot know. Failures
  // stay: their sentences are what the fields below have to be fixed against.
  // The word is the button's own for those two seconds: a slot of its own
  // beside the button did not fit a phone's line next to this label.
  const { isSuccess, isError, reset } = launch;
  useEffect(() => {
    if (!isSuccess) return;
    const timer = setTimeout(reset, 2000);
    return () => clearTimeout(timer);
  }, [isSuccess, reset]);

  // A refusal names what was wrong when Open was pressed. Once one of those
  // settings has changed, or the status reports something else (a drive that is
  // back), it may be fixed: the fields below say what is still wrong. The
  // page's own query, read here and never asked.
  const status = useQuery({ ...usdxStatusOptions(), enabled: false });
  const reported = status.data?.problems.join("\n");
  useEffect(() => {
    if (isError) reset();
    // Only a changed report, never the refusal that has just arrived.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reported]);
  useWingmanEvent<SettingChanged>("setting.changed", ({ key }) => {
    if (isError && movesStatus(key)) reset();
  });

  // The two refusals worth their own sentence: a song is playing (that USDX is
  // busy), and USDX is not set up yet (the fields right below this row, where
  // this installation has any).
  const refusal = launch.isError ? usdxLaunchRefusal(launch.error) : null;
  const acknowledged = !launch.isSuccess
    ? null
    : launch.data.started
      ? "Started"
      : "Running";

  return (
    <div className="setting-field">
      <div className="setting-row run-usdx-row">
        <Icon name="power" className="run-usdx-icon" />
        <span className="setting-label">Open Ultrastar Deluxe</span>
        {!readOnly && (
          <button
            type="button"
            className="button run-usdx-button"
            // Busy and not disabled, which would drop the keyboard's focus.
            aria-busy={launch.isPending}
            onClick={() => {
              if (!launch.isPending) launch.mutate({});
            }}
          >
            {launch.isPending ? "Opening…" : (acknowledged ?? "Open")}
          </button>
        )}
        {/* What the button shows is not announced: a live region says it. */}
        {acknowledged !== null && (
          <span className="visually-hidden" role="status">
            {acknowledged}
          </span>
        )}
      </div>

      <p className="setting-description">
        Some settings, like microphones, can only be changed in Ultrastar Deluxe
        itself.
      </p>

      {launch.isError && (
        <div className="error-notice setting-error" role="alert">
          {refusal !== null ? (
            refusal.map((sentence) => (
              <p className="run-usdx-problem" key={sentence}>
                {sentence}
              </p>
            ))
          ) : (
            <p className="run-usdx-problem">
              {errorMessage(
                launch.error,
                bundled
                  ? "Could not start Ultrastar Deluxe."
                  : "Could not start Ultrastar Deluxe. Check the folder below.",
              )}
            </p>
          )}
        </div>
      )}
    </div>
  );
}
