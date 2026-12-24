import type { SettingRead } from "./api";
import { parseSlots } from "./karaokeSlots";
import { choiceLabel, COOKIES_SETTING, pathTail } from "./settings";

/** Everything a group's one line of state is worked out from. */
export interface SummaryInput {
  /** The whole settings list, as `GET /settings` answered it. */
  settings: SettingRead[];
  /** Ultrastar Deluxe comes with this installation (`GET /karaoke/status`). */
  bundled: boolean;
  /** The problems `GET /karaoke/status` reports, as the backend words them. */
  problems: string[];
  /** The address phones open (`GET /join`), `null` while it is not known. */
  joinUrl: string | null;
}

/** One closed group's line on the Settings page. */
export interface GroupSummary {
  text: string;
  /** The line names something that keeps a song from starting. */
  problem: boolean;
}

/**
 * A setting's value as text, and nothing at all for a secret: its value never
 * leaves the backend, and a summary must not be the first place that forgets
 * it. A secret's `is_set` is the only thing about it a line may say.
 */
function textOf(input: SummaryInput, key: string): string {
  const row = input.settings.find((setting) => setting.key === key);
  if (row === undefined || row.secret || typeof row.value !== "string")
    return "";
  return row.value.trim();
}

function valueOf(input: SummaryInput, key: string): SettingRead["value"] {
  const row = input.settings.find((setting) => setting.key === key);
  return row === undefined || row.secret ? null : row.value;
}

function isSet(input: SummaryInput, key: string): boolean {
  return input.settings.find((setting) => setting.key === key)?.is_set === true;
}

function reports(input: SummaryInput, pattern: RegExp): boolean {
  return input.problems.some((problem) => pattern.test(problem));
}

const fine = (text: string): GroupSummary => ({ text, problem: false });
const wrong = (text: string): GroupSummary => ({ text, problem: true });

function ultrastarDeluxe(input: SummaryInput): GroupSummary {
  if (input.bundled) {
    if (reports(input, /^the bundled Ultrastar Deluxe is missing/))
      return wrong("The program is missing");
    if (reports(input, /^the bundled Ultrastar Deluxe is in a folder/))
      return wrong("Cannot start songs from its folder");
    if (reports(input, /^the bundled songs folder cannot be written to/))
      return wrong("Its songs folder cannot be written to");
    return fine("Comes with this installation");
  }
  if (reports(input, /^'usdx\.executable' is not set/))
    return wrong("Folder not set");
  if (reports(input, /^'usdx\.executable' is not a file/))
    return wrong("No ultrastardx.exe in the folder");
  if (reports(input, /^'usdx\.\w+' is not set/))
    return wrong("A path is missing");
  const folder = textOf(input, "usdx.base_path");
  // No folder and no complaint: every path was typed in by hand.
  return fine(folder === "" ? "Paths set one by one" : pathTail(folder));
}

function songs(input: SummaryInput): GroupSummary {
  if (reports(input, /^'songs\.directory' is not set/))
    return wrong("Folder not set");
  if (reports(input, /^'songs\.directory' is not a directory/))
    return wrong("Folder not found");
  const folder = textOf(input, "songs.directory");
  if (folder === "") return fine("Folder not set");
  const more = textOf(input, "songs.additional_directories")
    .split("\n")
    .filter((line) => line.trim() !== "").length;
  return fine(
    more === 0
      ? pathTail(folder)
      : `${pathTail(folder)} · ${more} more ${more === 1 ? "folder" : "folders"}`,
  );
}

function downloads(input: SummaryInput): GroupSummary {
  const name = textOf(input, "usdb.username");
  const account =
    name === ""
      ? "No USDB account"
      : isSet(input, "usdb.password")
        ? `USDB: ${name}`
        : `USDB: ${name}, no password`;
  const browser = textOf(input, COOKIES_SETTING);
  return fine(
    `${account} · ${
      browser === ""
        ? "no browser cookies"
        : `${choiceLabel(COOKIES_SETTING, browser)} cookies`
    }`,
  );
}

function karaoke(input: SummaryInput): GroupSummary {
  const count = parseSlots(valueOf(input, "karaoke.player_colors")).length;
  return fine(count === 1 ? "1 singer at once" : `${count} singers at once`);
}

function sound(input: SummaryInput): GroupSummary {
  const volume = valueOf(input, "sound.master_volume");
  const parts = [typeof volume === "number" ? `Volume ${volume}%` : "Volume"];
  // Only what is off: both are on in a fresh install, and a line that lists
  // everything that is as it always is says nothing.
  if (valueOf(input, "sound.reel_preview") === false)
    parts.push("song preview off");
  if (valueOf(input, "sound.effects") === false)
    parts.push("sound effects off");
  return fine(parts.join(" · "));
}

function hostScreen(input: SummaryInput): GroupSummary | null {
  const parts: string[] = [];
  if (input.joinUrl !== null)
    // The address as somebody would type it: no scheme, no trailing slash.
    parts.push(
      `Phones open ${input.joinUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}`,
    );
  if (valueOf(input, "host.check_for_updates") === false)
    parts.push("update check off");
  return parts.length === 0 ? null : fine(parts.join(" · "));
}

function singleSignOn(input: SummaryInput): GroupSummary {
  if (valueOf(input, "auth.oidc_enabled") !== true) return fine("Off");
  const name = textOf(input, "auth.oidc_display_name");
  return fine(name === "" ? "On" : `On · ${name}`);
}

const SUMMARIES: Record<
  string,
  ((input: SummaryInput) => GroupSummary | null) | undefined
> = {
  "Ultrastar Deluxe": ultrastarDeluxe,
  Songs: songs,
  Downloads: downloads,
  Karaoke: karaoke,
  Sound: sound,
  "Host screen": hostScreen,
  "Single sign-on": singleSignOn,
};

/**
 * What one group of the Settings page says while it is closed: its current
 * state in a few words, so the page answers "how is this set" before anything
 * is opened. `null` for a group nobody wrote a line for (a new registry group
 * needs none to appear), and for a line with nothing to say yet.
 *
 * Pure, and fed only what the page already holds. A secret never reaches a
 * line: `textOf` and `valueOf` refuse one, whatever a later line asks for.
 */
export function groupSummary(
  group: string,
  input: SummaryInput,
): GroupSummary | null {
  return SUMMARIES[group]?.(input) ?? null;
}
