import type { SongRead } from "./api";
import { songMatcher } from "./songSearch";

function song(title: string, artist: string, id = "usdb:1"): SongRead {
  return {
    id,
    source: "usdb",
    title,
    artist,
    duration_seconds: 200,
    has_video: false,
    is_duet: false,
    created_at: "2026-01-01T12:00:00Z",
    language: null,
    genre: null,
    year: null,
    edition: null,
    creator: null,
  };
}

const LIBRARY = [
  song("Take On Me", "a-ha"),
  song("Don't Stop Me Now", "Queen"),
  song("Livin’ on a Prayer", "Bon Jovi"),
  song("Dancing Queen", "ABBA"),
  song("Bohemian Rhapsody", "Queen"),
  song("I Got You Babe", "Sonny and Cher"),
  song("The Sound of Silence", "Simon & Garfunkel"),
  song("Thunderstruck", "AC/DC"),
  song("Déjà Vu", "Beyoncé"),
  song("Straße der Lieder", "Øystein"),
  song("A Hard Day's Night", "The Beatles"),
  song("R&B Junkie", "Janet Jackson"),
  song("???", "Nobody", "usdb:1403"),
];

function found(query: string): string[] {
  const matches = songMatcher(query);
  return LIBRARY.filter(matches).map((each) => each.title);
}

test.each([
  // Straight, curly and missing, on either side.
  ["Don't", "Don't Stop Me Now"],
  ["Don’t", "Don't Stop Me Now"],
  ["dont", "Don't Stop Me Now"],
  ["livin'", "Livin’ on a Prayer"],
  ["livin", "Livin’ on a Prayer"],
  // Title and artist together, in any order.
  ["abba dancing", "Dancing Queen"],
  ["dancing queen abba", "Dancing Queen"],
  ["queen bohemian", "Bohemian Rhapsody"],
  ["bon jovi livin", "Livin’ on a Prayer"],
  ["bohemian  rhapsody", "Bohemian Rhapsody"],
  // Punctuation inside a name.
  ["aha", "Take On Me"],
  ["a-ha", "Take On Me"],
  ["acdc", "Thunderstruck"],
  ["ac/dc", "Thunderstruck"],
  ["ac dc", "Thunderstruck"],
  // An ampersand is an "and", whichever of the two was typed.
  ["sonny & cher", "I Got You Babe"],
  ["simon and garfunkel", "The Sound of Silence"],
  ["simon & garfunkel", "The Sound of Silence"],
  // Without spaces around it too, on either side.
  ["simon&garfunkel", "The Sound of Silence"],
  ["sonny&cher", "I Got You Babe"],
  ["r&b", "R&B Junkie"],
  ["junkie r&", "R&B Junkie"],
  // Accents, and the letters Unicode does not take apart.
  ["deja vu beyonce", "Déjà Vu"],
  ["strasse oystein", "Straße der Lieder"],
  // An id, and a title with nothing to fold.
  ["usdb:1403", "???"],
  ["???", "???"],
])("%s finds %s and nothing else", (query, title) => {
  expect(found(query)).toEqual([title]);
});

test("a ha in two words finds a-ha", () => {
  expect(found("a ha")).toContain("Take On Me");
});

test("every typed word has to match", () => {
  expect(found("queen thunderstruck")).toEqual([]);
  expect(found("queen")).toEqual([
    "Don't Stop Me Now",
    "Dancing Queen",
    "Bohemian Rhapsody",
  ]);
});

test("nothing typed matches everything", () => {
  expect(found("   ")).toHaveLength(LIBRARY.length);
});
