import { getPlaylist } from "./api/sdk.gen";
import { client } from "./api/client.gen";
import { noteErrorStatuses, shouldRetry } from "./queryRetry";

noteErrorStatuses();

/** What the client throws for this answer, the way a query sees it. */
async function thrownBy(answer: () => Promise<Response>): Promise<unknown> {
  client.setConfig({ baseUrl: "http://wingman.test", fetch: answer });
  try {
    await getPlaylist({ path: { playlist_id: "x" }, throwOnError: true });
  } catch (error) {
    return error;
  }
  throw new Error("the request did not fail");
}

const refusal = (status: number, detail: string) => () =>
  Promise.resolve(Response.json({ detail }, { status }));

test.each([
  [404, "unknown playlist 'x'"],
  [403, "missing_permission:playlists.view"],
  [409, "selection_open"],
])("a %i is not asked again", async (status, detail) => {
  const error = await thrownBy(refusal(status, detail));

  expect(error).toEqual({ detail });
  expect(shouldRetry(0, error)).toBe(false);
});

test("a server that failed is asked three more times", async () => {
  // USDB's own trouble carries a `detail` too, so the body alone cannot tell.
  const error = await thrownBy(refusal(502, "unreachable"));

  expect(shouldRetry(0, error)).toBe(true);
  expect(shouldRetry(2, error)).toBe(true);
  expect(shouldRetry(3, error)).toBe(false);
});

test("a crash without a body and a dropped network are asked again", async () => {
  const crash = await thrownBy(() =>
    Promise.resolve(new Response("Internal Server Error", { status: 500 })),
  );
  expect(shouldRetry(0, crash)).toBe(true);

  const dropped = await thrownBy(() =>
    Promise.reject(new TypeError("Failed to fetch")),
  );
  expect(shouldRetry(0, dropped)).toBe(true);
});
