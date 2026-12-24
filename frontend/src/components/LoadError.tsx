import { useEffect, useRef } from "react";
import { useAuth } from "../auth";
import { errorMessage, missingPermission } from "../errors";
import {
  focusIsInherited,
  headingBefore,
  surfaceOf,
  useFocusHeir,
} from "../focus";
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

/** A refusal, in the words that help this reader. Asking who they are also finds
 *  out that a session has ended since the page was opened. */
function Refused({ error }: { error: unknown }) {
  return errorMessage(error, "", useAuth().user);
}

/**
 * Something the page is about could not be fetched: the sentence that says so
 * and *Try again* beside it. It stands where the content would, so a failed
 * request is never drawn as an empty list.
 *
 * *Try again* goes away with the notice, so whoever pressed it goes on from the
 * heading of what arrives: the one the notice stands under, else the page's
 * first, else the page itself. A second try that failed too gives it back.
 */
export default function LoadError({
  message,
  error,
  onRetry,
  className = "",
}: LoadErrorProps) {
  const refused = missingPermission(error) !== null;
  const box = useRef<HTMLDivElement>(null);
  const button = useFocusHeir<HTMLButtonElement>((leaving) => {
    const surface = surfaceOf(leaving);
    return [
      headingBefore(leaving),
      () => surface?.querySelector<HTMLElement>("h1, h2") ?? null,
      surface,
    ];
  }, true);
  useEffect(() => {
    if (focusIsInherited()) box.current?.querySelector("button")?.focus();
  }, []);

  return (
    <div ref={box} className={`error-notice load-error ${className}`.trimEnd()}>
      <p role="alert">{refused ? <Refused error={error} /> : message}</p>
      {!refused && (
        <button ref={button} type="button" className="button" onClick={onRetry}>
          Try again
        </button>
      )}
    </div>
  );
}
