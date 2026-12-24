import { errorMessage, missingPermission } from "../errors";
import "./LoadError.css";

interface LoadErrorProps {
  /** One sentence naming what is missing: "Could not load the scores." */
  message: string;
  /** What the request failed with. A right the reader does not hold explains
   *  itself, and asking again would only be refused again. */
  error?: unknown;
  /** Ask again. */
  onRetry: () => void;
  /** The caller's margins; the box itself has none. */
  className?: string;
}

/**
 * Something the page is about could not be fetched: the sentence that says so
 * and *Try again* beside it. It stands where the content would, so a failed
 * request is never drawn as an empty list.
 */
export default function LoadError({
  message,
  error,
  onRetry,
  className = "",
}: LoadErrorProps) {
  return (
    <div className={`error-notice load-error ${className}`.trimEnd()}>
      <p role="alert">{errorMessage(error, message)}</p>
      {missingPermission(error) === null && (
        <button type="button" className="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
