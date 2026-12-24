import { client } from "./api/client.gen";

/** Every query is asked four times at the most. */
const RETRIES = 3;

/**
 * The HTTP status behind an error the generated client threw. It throws the
 * parsed body alone, and "unknown playlist" and "USDB is unreachable" are both
 * a `detail` there: only the status tells a refusal from a failure.
 */
const STATUSES = new WeakMap<object, number>();

/** Has the client note the status of every error answer it throws. */
export function noteErrorStatuses(): void {
  client.interceptors.error.use(
    (error: unknown, response: Response | undefined) => {
      // No response is a network that failed, and has no status to note.
      if (typeof error === "object" && error !== null && response !== undefined)
        STATUSES.set(error, response.status);
      return error;
    },
  );
}

/**
 * Whether a failed query is asked again. Never after a 4xx: a right somebody
 * does not hold or a playlist that is gone will not appear by asking again, and
 * until the retries are over the page can only show that it is loading. A
 * network that dropped and a 5xx may well be better a second later.
 */
export function shouldRetry(failures: number, error: unknown): boolean {
  const status =
    typeof error === "object" && error !== null
      ? STATUSES.get(error)
      : undefined;
  const refused = status !== undefined && status >= 400 && status < 500;
  return !refused && failures < RETRIES;
}
