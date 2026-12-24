import type { SongRead } from "./api";

/**
 * Letters Unicode does not take apart into a letter and an accent, spelled the
 * way somebody without them on the keyboard types them.
 */
const SPELLINGS: Record<string, string> = {
  ß: "ss",
  æ: "ae",
  œ: "oe",
  ø: "o",
  ł: "l",
  đ: "d",
};

/** Marks that belong to the word around them and are left out while typing. */
const APOSTROPHES = /['’‘‛ʼ`´′]/g;

/** Lower case, no accents, no apostrophes. Other punctuation is still there. */
function fold(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .replace(/[ßæœøłđ]/g, (letter) => SPELLINGS[letter])
    .replace(APOSTROPHES, "");
}

/** Every run of anything but letters and digits as one space. */
function spaced(folded: string): string {
  return folded.replace(/[^\p{L}\p{N}]+/gu, " ").trim();
}

/** The same with nothing where the punctuation was: "a-ha" is "aha". */
function joined(folded: string): string {
  return folded.replace(/[^\p{L}\p{N}\s]+/gu, "");
}

/** "Simon & Garfunkel" and "Simon and Garfunkel" are the same two people. */
function ampersandsSpelled(folded: string): string {
  return folded.replace(/&/g, " and ");
}

/** What a song is found by, in both readings of its punctuation. */
interface Words {
  spaced: string;
  joined: string;
}

// The library is hundreds of rows and the search runs on every keystroke, so
// each row is folded once. A row that changes is a new object.
const FOLDED = new WeakMap<SongRead, Words>();

function wordsOf(song: SongRead): Words {
  const known = FOLDED.get(song);
  if (known !== undefined) return known;
  const folded = ampersandsSpelled(fold(`${song.title} ${song.artist}`));
  const words = { spaced: spaced(folded), joined: joined(folded) };
  FOLDED.set(song, words);
  return words;
}

/**
 * Whether a song answers to what somebody typed.
 *
 * Case, accents and punctuation do not count, and every word may stand in the
 * title or in the artist: "abba dancing", "Don’t" with a phone's curly
 * apostrophe and "dont" without one all find their song. A word typed without
 * its punctuation finds it either way round, "aha" and "a ha" both a-ha.
 * Nothing typed matches everything, and a song's id matches that song.
 */
export function songMatcher(query: string): (song: SongRead) => boolean {
  const typed = query.trim().toLowerCase();
  if (typed === "") return () => true;

  const words = typed
    .split(/\s+/)
    .map(fold)
    // An "&" between two spaces is a word of its own and names nothing.
    .filter((word) => joined(word) !== "")
    .map(ampersandsSpelled)
    .map((word) => ({ spaced: spaced(word), joined: joined(word) }));

  // Punctuation alone, which a title may well be ("???"): taken as it stands.
  if (words.length === 0)
    return (song) =>
      `${song.title} ${song.artist}`.toLowerCase().includes(typed);

  return (song) => {
    if (song.id === typed) return true;
    const own = wordsOf(song);
    return words.every(
      (word) =>
        own.joined.includes(word.joined) ||
        own.spaced.includes(word.joined) ||
        // "a-ha" typed for a song filed under "A Ha": whole words only, or it
        // would find "A Hard Day's Night" as well.
        (word.spaced !== word.joined &&
          ` ${own.spaced} `.includes(` ${word.spaced} `)),
    );
  };
}
