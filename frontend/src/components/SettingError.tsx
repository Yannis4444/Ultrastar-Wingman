import { useFocusHeir } from "../focus";
import "./LoadError.css";

interface Props {
  /** For the control's `aria-describedby`. */
  id: string;
  message: string;
  /** Sends what is typed again. Only where it never got an answer: a refused
   *  value has to be changed first, and its sentence says to what. */
  onRetry?: () => void;
  /** That is under way: the notice stays, and so does the keyboard. */
  busy: boolean;
}

/**
 * Why a typed value is not saved, under its box, with `LoadError`'s way out of
 * a request that failed. *Try again* goes away with the notice, and a keyboard
 * that was on it goes back to the box.
 */
export default function SettingError({ id, message, onRetry, busy }: Props) {
  const button = useFocusHeir<HTMLButtonElement>((leaving) => [
    leaving
      .closest(".setting-field")
      ?.querySelector<HTMLElement>(".text-input") ?? null,
  ]);

  if (onRetry === undefined)
    return (
      <p className="error-notice setting-error" id={id} role="alert">
        {message}
      </p>
    );
  return (
    <div className="error-notice load-error setting-error">
      <p id={id} role="alert">
        {message}
      </p>
      <button
        ref={button}
        type="button"
        className="button"
        aria-busy={busy}
        onClick={onRetry}
      >
        Try again
      </button>
    </div>
  );
}
