import type { SongRead } from "./api";

/** The part a slot sings: 1 or 2, and nothing for a song that is no duet. */
type Part = number | null | undefined;

/**
 * What a slot of a duet is called: *Part 1 · Barbie* where the song names the
 * singer of that part, *Part 1* where it does not, `null` without a part.
 */
export function partLabel(song: SongRead, part: Part): string | null {
  if (part === null || part === undefined) return null;
  const singer = part === 1 ? song.duet_singer_1 : song.duet_singer_2;
  return singer ? `Part ${part} · ${singer}` : `Part ${part}`;
}

/**
 * The line for two or more singers who all stand on slots of the same part, so
 * the other half of the duet would go unsung. `null` otherwise, for a singer
 * alone, who has nobody to share the song with, and while a card nobody owns
 * holds every slot of the other part, which leaves nowhere to move to.
 */
export function samePartHint(
  slots: readonly { player: unknown; part?: Part; has_card: boolean }[],
): string | null {
  const singers = slots.filter((slot) => slot.player !== null);
  const part = singers[0]?.part;
  if (part === null || part === undefined || singers.length < 2) return null;
  if (singers.some((slot) => slot.part !== part)) return null;
  const other = part === 1 ? 2 : 1;
  if (!slots.some((slot) => slot.part === other && !slot.has_card)) return null;
  return `Everybody is on part ${part}. Move a singer to a part ${other} slot to sing both parts.`;
}
