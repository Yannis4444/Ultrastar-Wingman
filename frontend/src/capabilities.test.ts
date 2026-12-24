import { CAPABILITY_WORDS } from "./capabilities";
import { errorMessage } from "./errors";

/** The REST page of the documentation, whose table of paths names every
 *  capability in its last column. */
const REST_API = Object.values(
  import.meta.glob<string>("../../docs/user/integrate/rest-api.md", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];

function documented(): string[] {
  const names = new Set<string>();
  for (const line of (REST_API ?? "").split(/\r?\n/))
    if (line.startsWith("| `/"))
      for (const match of (line.split("|")[3] ?? "").matchAll(
        /`([a-z]+\.[a-z]+)`/g,
      ))
        names.add(match[1]);
  return [...names].sort();
}

test("every capability the documentation lists has its words, and no other", () => {
  expect(documented().length).toBeGreaterThan(30);
  expect(Object.keys(CAPABILITY_WORDS).sort()).toEqual(documented());
});

test("no refusal carries a capability's code", () => {
  const sentences = Object.keys(CAPABILITY_WORDS).map((capability) =>
    errorMessage({ detail: `missing_permission:${capability}` }, "Nope."),
  );
  for (const sentence of sentences)
    expect(sentence).toMatch(
      /^You may not [a-z][^.]*\. Ask the host for access\.$/,
    );
  // Two rights never read the same.
  expect(new Set(sentences).size).toBe(sentences.length);
});
