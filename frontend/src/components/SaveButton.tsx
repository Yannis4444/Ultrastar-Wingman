import { useLayoutEffect, useRef, useState } from "react";

interface SaveButtonProps {
  /** Nothing to save, not savable, or being saved right now. */
  disabled: boolean;
  label?: string;
}

/** A *Save* that left the page with the focus on it, until the commit that
 *  took it is done: a create swaps its editor for the one of what it made. */
let leftFocused = false;

/**
 * The submit button of a form that stays on screen after a save. A save ends
 * with nothing left to save, and a button that goes `disabled` under the
 * keyboard drops its focus: while it is focused it is `aria-disabled` instead,
 * looks the same and does nothing.
 */
export default function SaveButton({
  disabled,
  label = "Save",
}: SaveButtonProps) {
  const button = useRef<HTMLButtonElement>(null);
  const [held, setHeld] = useState(false);

  useLayoutEffect(() => {
    if (leftFocused) setHeld(true);
    const own = button.current;
    return () => {
      if (own === null || document.activeElement !== own) return;
      leftFocused = true;
      queueMicrotask(() => {
        leftFocused = false;
      });
    };
  }, []);
  // Once it is held, so it is no longer `disabled` and takes the focus.
  useLayoutEffect(() => {
    if (held && document.activeElement !== button.current)
      button.current?.focus();
  }, [held]);

  return (
    <button
      ref={button}
      type="submit"
      className="button button-primary"
      disabled={disabled && !held}
      aria-disabled={disabled && held}
      onFocus={() => setHeld(true)}
      onBlur={() => {
        // Another window took over: the keyboard comes back to this button.
        if (document.activeElement !== button.current) setHeld(false);
      }}
      onClick={(event) => {
        if (disabled) event.preventDefault();
      }}
    >
      {label}
    </button>
  );
}
