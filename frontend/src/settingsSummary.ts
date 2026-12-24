import type { SettingRead } from "./api";
import { parseSlots } from "./karaokeSlots";
import {
  choiceLabel,
  COOKIES_SETTING,
  pathTail,
  YTDLP_OPTIONS_SETTING,
} from "./settings";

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

/**
 * One piece of a group's line. A line that does not fit gives way in the
 * piece that is a name (a folder, an account, a login provider), never in
 * the piece that says how the group is set: "2 more folders", "no password"
 * and "On" are what the line is for.
 */
export interface SummaryPart {
  text: string;
  /**
   * Where the piece is cut when it has to be: a path at its `start`, because
   * its end is the folder's own name, any other name at its `end`. `null` for
   * a piece that carries the state and stays whole.
   */
  cut: "start" | "end" | null;
}

/** One closed group's line on the Settings page. */
export interface GroupSummary {
  /** The whole line, its pieces joined by a middle dot. */
  text: string;
  /** The same line in pieces, in the order they are read. */
  parts: SummaryPart[];
  /** The line names something that keeps a song from starting: the group
   *  opens by itself. */
  problem: boolean;
  /**
   * Switched on and not finished: nothing breaks, but what the host turned on
   * does not work yet. Marked like a problem, and never opened by itself,
   * since no song waits for it.
   */
  unfinished: boolean;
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

const state = (text: string): SummaryPart => ({ text, cut: null });
const name = (text: string): SummaryPart => ({ text, cut: "end" });
const path = (text: string): SummaryPart => ({ text, cut: "start" });

function line(
  parts: SummaryPart[],
  mark: "problem" | "unfinished" | null = null,
): GroupSummary {
  return {
    text: parts.map((part) => part.text).join(" \u00b7 "),
    parts,
    problem: mark === "problem",
    unfinished: mark === "unfinished",
  };
}

const fine = (...parts: SummaryPart[]): GroupSummary => line(parts);
const wrong = (text: string): GroupSummary => line([state(text)], "problem");

function ultrastarDeluxe(input: SummaryInput): GroupSummary {
  if (input.bundled) {
    if (reports(input, /^the bundled Ultrastar Deluxe is missing/))
      return wrong("The program is missing");
    if (reports(input, /^the bundled Ultrastar Deluxe is in a folder/))
      return wrong("Cannot start songs from its folder");
    if (reports(input, /^the bundled songs folder cannot be written to/))
      return wrong("Its songs folder cannot be written to");
    return fine(state("Comes with this installation"));
  }
  // Any path of it that is not set is fixed by the one folder they all
  // follow from (`errors.ts` `explainUsdxProblems`).
  if (reports(input, /^'usdx\.\w+' is not set/)) return wrong("Folder not set");
  if (reports(input, /^'usdx\.base_path' holds no /))
    return wrong("No ultrastardx.exe in the folder");
  // The override under Advanced, not the folder: the line must not blame a
  // folder that may be right.
  if (reports(input, /^'usdx\.executable' is not a file/))
    return wrong("Program file not found");
  const folder = textOf(input, "usdx.base_path");
  // No folder and no complaint: every path was typed in by hand.
  return fine(
    folder === "" ? state("Paths set one by one") : path(pathTail(folder)),
  );
}

function songs(input: SummaryInput): GroupSummary {
  if (reports(input, /^'songs\.directory' is not set/))
    return wrong("Folder not set");
  if (reports(input, /^'songs\.directory' is not a directory/))
    return wrong("Folder not found");
  const folder = textOf(input, "songs.directory");
  if (folder === "") return fine(state("Folder not set"));
  const more = textOf(input, "songs.additional_directories")
    .split("\n")
    .filter((entry) => entry.trim() !== "").length;
  return more === 0
    ? fine(path(pathTail(folder)))
    : fine(
        path(pathTail(folder)),
        state(`${more} more ${more === 1 ? "folder" : "folders"}`),
      );
}

function downloads(input: SummaryInput): GroupSummary {
  const account = textOf(input, "usdb.username");
  const parts: SummaryPart[] =
    account === ""
      ? [state("No USDB account")]
      : isSet(input, "usdb.password")
        ? [name(`USDB: ${account}`)]
        : [name(`USDB: ${account}`), state("no password")];
  // The host's own yt-dlp options may name a cookie source, and then the
  // browser chosen here is not used at all. They are a secret, so the page
  // cannot look: while they are set the line claims nothing about cookies,
  // which would be a guess either way.
  if (isSet(input, YTDLP_OPTIONS_SETTING)) {
    parts.push(state("own yt-dlp options"));
    return line(parts);
  }
  const browser = textOf(input, COOKIES_SETTING);
  parts.push(
    state(
      browser === ""
        ? "no browser cookies"
        : `${choiceLabel(COOKIES_SETTING, browser)} cookies`,
    ),
  );
  return line(parts);
}

function karaoke(input: SummaryInput): GroupSummary {
  const count = parseSlots(valueOf(input, "karaoke.player_colors")).length;
  return fine(
    state(count === 1 ? "1 singer at once" : `${count} singers at once`),
  );
}

function sound(input: SummaryInput): GroupSummary {
  const volume = valueOf(input, "sound.master_volume");
  const parts = [
    state(typeof volume === "number" ? `Volume ${volume}%` : "Volume"),
  ];
  // Only what is off: both are on in a fresh install, and a line that lists
  // everything that is as it always is says nothing.
  if (valueOf(input, "sound.reel_preview") === false)
    parts.push(state("song preview off"));
  if (valueOf(input, "sound.effects") === false)
    parts.push(state("sound effects off"));
  return line(parts);
}

function hostScreen(input: SummaryInput): GroupSummary | null {
  const parts: SummaryPart[] = [];
  if (input.joinUrl !== null)
    // The address as somebody would type it: no scheme, no trailing slash.
    parts.push(
      name(
        `Phones open ${input.joinUrl.replace(/^https?:\/\//, "").replace(/\/$/, "")}`,
      ),
    );
  if (valueOf(input, "host.check_for_updates") === false)
    parts.push(state("update check off"));
  return parts.length === 0 ? null : line(parts);
}

/**
 * The settings the login button waits for, beside the switch: the backend
 * offers single sign-on only while it is switched on *and* knows the provider
 * and the client (`auth/oidc.py` `load_config`).
 */
export const SINGLE_SIGN_ON_NEEDS = ["auth.oidc_issuer", "auth.oidc_client_id"];

/** What each of them says under its field while it is the one missing. */
export const SINGLE_SIGN_ON_NEEDED = "Needed before the login button appears.";

/**
 * Which of those are still empty while single sign-on is switched on: the
 * fields the page marks, and the reason the line says *not set up*. Empty
 * while it is off, when nothing waits for them.
 */
export function singleSignOnGaps(settings: SettingRead[]): string[] {
  const row = (key: string) => settings.find((setting) => setting.key === key);
  if (row("auth.oidc_enabled")?.value !== true) return [];
  return SINGLE_SIGN_ON_NEEDS.filter((key) => {
    const value = row(key)?.value;
    return typeof value !== "string" || value.trim() === "";
  });
}

function singleSignOn(input: SummaryInput): GroupSummary {
  if (valueOf(input, "auth.oidc_enabled") !== true) return fine(state("Off"));
  // "On" alone would be false: the login page offers no button yet.
  if (singleSignOnGaps(input.settings).length > 0)
    return line([state("On, but not set up")], "unfinished");
  const provider = textOf(input, "auth.oidc_display_name");
  return provider === ""
    ? fine(state("On"))
    : fine(state("On"), name(provider));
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
