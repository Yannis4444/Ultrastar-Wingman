import type { SongRead } from "./api";
import { partLabel, samePartHint } from "./duet";

const SONG: SongRead = {
  id: "usdb:1",
  source: "usdb",
  title: "Barbie Girl",
  artist: "Aqua",
  duration_seconds: 197,
  has_video: false,
  is_duet: true,
  created_at: "2026-01-01T12:00:00Z",
  language: null,
  genre: null,
  year: null,
  edition: null,
  creator: null,
  duet_singer_1: "Barbie",
  duet_singer_2: "Ken",
};

const on = (part: number | null | undefined, has_card = false) => ({
  player: {},
  part,
  has_card,
});
const empty = (part: number | null, has_card = false) => ({
  player: null,
  part,
  has_card,
});

test("a part carries its singer's name where the song has one", () => {
  expect(partLabel(SONG, 1)).toBe("Part 1 · Barbie");
  expect(partLabel(SONG, 2)).toBe("Part 2 · Ken");
  expect(partLabel({ ...SONG, duet_singer_2: null }, 2)).toBe("Part 2");
  expect(partLabel({ ...SONG, duet_singer_1: undefined }, 1)).toBe("Part 1");
});

test("a slot without a part has no label", () => {
  expect(partLabel(SONG, null)).toBeNull();
  expect(partLabel(SONG, undefined)).toBeNull();
});

test("two singers on the same part are told about the other one", () => {
  expect(samePartHint([on(1), empty(2), on(1), empty(2)])).toBe(
    "Everybody is on part 1. Move a singer to a part 2 slot to sing both parts.",
  );
  expect(samePartHint([empty(1), on(2), empty(1), on(2)])).toBe(
    "Everybody is on part 2. Move a singer to a part 1 slot to sing both parts.",
  );
});

test("no hint while unknown cards hold every slot of the other part", () => {
  expect(samePartHint([on(1), empty(2, true), on(1)])).toBeNull();
  // One of them is free, and that is enough.
  expect(samePartHint([on(1), empty(2, true), on(1), empty(2)])).not.toBeNull();
  // The singers' own cards can be moved, which is what the hint asks for.
  expect(samePartHint([on(1, true), empty(2), on(1, true)])).not.toBeNull();
});

test("no hint while both parts are sung, for one singer, or without parts", () => {
  expect(samePartHint([on(1), on(2), on(1)])).toBeNull();
  expect(samePartHint([on(1), empty(2)])).toBeNull();
  expect(samePartHint([empty(1), empty(2)])).toBeNull();
  expect(samePartHint([on(null), on(null)])).toBeNull();
  expect(samePartHint([on(undefined), on(undefined)])).toBeNull();
});
