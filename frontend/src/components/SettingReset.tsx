import { useLayoutEffect, useRef, useState } from "react";
import ConfirmModal from "./ConfirmModal";
import { Icon } from "./icons";

const CONTROL =
  "input[type=radio]:checked, input:not([type=radio]), select, textarea";

interface Props {
  /** The setting's label: the button is named after it. */
  label: string;
  /** What the default is called, for the tooltip. */
  title: string;
  busy: boolean;
  onReset: () => void;
  /** Clears a stored secret, which nothing can show again: asked about first,
   *  in these words. */
  secret?: string;
  /** The question opens and closes, so a field can keep what was typed in it
   *  from being saved by the focus leaving it. */
  onAsking?: (asking: boolean) => void;
}

/**
 * The way back to a setting's default, at the end of its label's line. It is
 * there only while there is something to reset, so its own press takes it away:
 * a keyboard that was on it goes on to the field it just changed.
 */
export default function SettingReset({
  label,
  title,
  busy,
  onReset,
  secret,
  onAsking,
}: Props) {
  const button = useRef<HTMLButtonElement>(null);
  const [asking, setAsking] = useState(false);
  const ask = (now: boolean): void => {
    setAsking(now);
    onAsking?.(now);
  };

  // A layout effect's cleanup runs while the button is still in the page, the
  // last moment that knows whether it had the focus. Not in an answer to the
  // write: the broadcast of the same change may take the button away first.
  useLayoutEffect(() => {
    const own = button.current;
    const field = own?.closest(".setting-field");
    return () => {
      if (own !== null && document.activeElement === own)
        field
          ?.querySelector<HTMLElement>(CONTROL)
          ?.focus({ preventScroll: true });
    };
  }, []);

  const verb = secret === undefined ? "Reset" : "Clear";
  return (
    <>
      <button
        ref={button}
        type="button"
        className="icon-button icon-button-bordered"
        aria-label={`${verb} ${label}`}
        title={title}
        aria-busy={busy}
        // Keeps the focus where it is, so a half-typed value (a secret!) is
        // not saved by the blur this click would otherwise trigger.
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (busy) return;
          if (secret === undefined) onReset();
          else ask(true);
        }}
      >
        <Icon name="refresh" />
      </button>

      {asking && secret !== undefined && (
        <ConfirmModal
          title={`Clear ${label}`}
          message={secret}
          confirmLabel="Clear"
          danger
          onCancel={() => ask(false)}
          onConfirm={() => {
            ask(false);
            onReset();
          }}
        />
      )}
    </>
  );
}
