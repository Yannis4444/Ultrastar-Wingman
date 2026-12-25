import { CAPABILITY_WORDS } from "./capabilities";
import { NOT_HELD } from "./groups";

/**
 * The generated client throws the parsed error body. FastAPI puts a
 * machine-readable slug in `detail` — except for validation errors and the
 * USDX path report, where `detail` is an object. `errorDetail` reports those as
 * `null`; the USDX report has its own extractor below.
 */
export function errorDetail(error: unknown): string | null {
  const detail = (error as { detail?: unknown } | null | undefined)?.detail;
  return typeof detail === "string" ? detail : null;
}

/** What pydantic puts in front of a message its own validator raised. */
const VALUE_ERROR = /^Value error, /;

/**
 * The sentence behind a 422, or `null` when the error is not one.
 *
 * FastAPI's validation body is `{detail: [{loc, msg, type}, …]}` — a list, so
 * `errorDetail` reports it as `null`, there being no slug in it. The first
 * `msg` is the refusal itself, and for a refusal a model raised by hand it is a
 * sentence somebody can act on: *"'(a+' is not a valid regular expression:
 * missing ), unterminated subpattern at position 0"*. There is exactly one
 * refusal a form cannot make for itself — a regular expression, Python's
 * dialect being the only authority on one (`achievements.ts`, `REGEX_NOTE`) —
 * and a generic "could not save" would leave its author with nothing to fix.
 *
 * The first message and not all of them: pydantic reports one entry per failed
 * union member as well, and a page has room for the thing that went wrong, not
 * for a schema.
 */
export function validationMessage(error: unknown): string | null {
  const detail = (error as { detail?: unknown } | null | undefined)?.detail;
  if (!Array.isArray(detail)) return null;
  const first = detail.find(
    (item): item is { msg: string } =>
      typeof (item as { msg?: unknown } | null)?.msg === "string",
  );
  const message = first?.msg.replace(VALUE_ERROR, "").trim() ?? "";
  if (message === "") return null;
  // Sentence-cased and stopped: it is written as a clause ("a regular
  // expression cannot be empty") and read as a notice.
  const stopped = /[.!?]$/.test(message) ? message : `${message}.`;
  return `${stopped[0].toUpperCase()}${stopped.slice(1)}`;
}

const MISSING_PERMISSION = "missing_permission:";

/** The capability a 403 was denied for, `null` for every other error. */
export function missingPermission(error: unknown): string | null {
  const detail = errorDetail(error);
  return detail?.startsWith(MISSING_PERMISSION)
    ? detail.slice(MISSING_PERMISSION.length)
    : null;
}

/**
 * Notice text for a failed request: a permission denial explains itself (the
 * UI hides most of them, but somebody's groups can change while a page is
 * open), everything else falls back to the caller's message. It says "you",
 * never a group: a caller holds rights through several groups at once, so no
 * one of them is "yours". `user` is who is reading, `null` for a guest, whom
 * logging in may help; left out, on a surface only an account reaches. The
 * right is named in words, never by its code, and a right this frontend has no
 * words for is not named at all.
 */
export function errorMessage(
  error: unknown,
  fallback: string,
  user?: object | null,
): string {
  const capability = missingPermission(error);
  if (capability === null) return fallback;
  const may = CAPABILITY_WORDS[capability]?.may ?? "do this";
  return `You may not ${may}. ${askForAccess(user)}`;
}

/**
 * A 4xx carries the backend's own complaint, worth showing verbatim on the
 * surfaces whose refusals are written as sentences. A refused archive is the
 * case this matters most for: the message names *which* file was wrong and
 * *what* about it, which is the difference between a fixable file and "invalid
 * archive".
 *
 * A permission denial is the exception: it explains itself, and its slug is not
 * a sentence.
 */
export function complaint(error: unknown, fallback: string): string {
  const detail = errorDetail(error);
  return detail !== null && missingPermission(error) === null
    ? detail
    : errorMessage(error, fallback);
}

/**
 * The way in, at the end of a page's "not open to you": logging in helps a
 * guest, and only the host helps somebody who has.
 */
export function askForAccess(user: object | null | undefined): string {
  return user === null
    ? "Log in or ask the host for access."
    : "Ask the host for access.";
}

/**
 * The refusals of the groups API and the membership write
 * (permission-groups.md §5, §6), in words.
 */
const GROUP_REFUSALS: Record<string, string> = {
  admin_required:
    "Only an administrator can change who is in Admin or delete an administrator.",
  built_in_group:
    "Guest, User, and Admin are built in. They keep their names and cannot be deleted.",
  admin_not_editable:
    "Admin holds every right, always. Its rights cannot be changed.",
  duplicate_group_name: "A group with that name already exists. Pick another.",
  unknown_group: "That group no longer exists. Reload the page and try again.",
  not_assignable:
    "Nobody is put in Guest or User. Every account is in User already.",
  last_admin: "There has to be one administrator left.",
};

/** Notice text for a failed write that names groups. */
export function groupMessage(error: unknown, fallback: string): string {
  return (
    GROUP_REFUSALS[errorDetail(error) ?? ""] ?? errorMessage(error, fallback)
  );
}

/**
 * The same for the two writes that hand rights out, saving a group and putting
 * somebody in one. `own` is the right the write itself needs: a 403 for any
 * other names a right that was to be handed out (rule 2), not something the
 * reader did.
 */
export function handOutMessage(
  error: unknown,
  fallback: string,
  own: "permissions.manage" | "users.manage",
): string {
  const missing = missingPermission(error);
  return missing !== null && missing !== own
    ? NOT_HELD
    : groupMessage(error, fallback);
}

/**
 * The USDX setup problems behind a 400 from the sing endpoint, or `null` for
 * every other error. The body is `{detail: {error, problems}}` — an object, so
 * `errorDetail` cannot carry it.
 */
export function usdxProblems(error: unknown): string[] | null {
  const detail = (error as { detail?: unknown } | null | undefined)?.detail;
  if (typeof detail !== "object" || detail === null) return null;
  const { error: code, problems } = detail as {
    error?: unknown;
    problems?: unknown;
  };
  if (code !== "usdx_not_configured" || !Array.isArray(problems)) return null;
  return problems.filter(
    (problem): problem is string => typeof problem === "string",
  );
}

/**
 * What a Wingman that brings its own Ultrastar Deluxe says where the USDX paths
 * would be asked for: the settings page's Ultrastar Deluxe group and the setup
 * dialog. Each adds what it needs after it; the phrase "comes with this
 * installation" is the one every surface uses for the fact.
 */
export const BUNDLED_USDX_NOTE =
  "Ultrastar Deluxe comes with this installation, so there are no paths to set for it.";

/**
 * Why a setting was not saved. The registry answers a value it refuses with a
 * whole sentence (backend `settings.py`), made to stand under the field; a
 * slug, a key or anything else that is no sentence is never drawn.
 */
export function settingMessage(error: unknown, fallback: string): string {
  const detail = errorDetail(error);
  if (detail === "usdx_bundled") return BUNDLED_USDX_NOTE;
  return detail !== null && /^[A-Z].*\.$/s.test(detail)
    ? detail
    : errorMessage(error, fallback);
}

/** The settings a setup problem can be fixed in. Spelled out here as well
 *  as in `settings.ts`, which imports nothing from this file and is imported
 *  by nothing here: a helper for errors stays a leaf. */
const USDX_FOLDER = "usdx.base_path";
const PROGRAM_FILE = "usdx.executable";
const SONGS_FOLDER = "songs.directory";

interface UsdxExplanation {
  pattern: RegExp;
  /** The problem in words a host understands, for a dialog or a notice. */
  sentence: string;
  /** The same in the few words of the closed settings group it belongs to. */
  state?: string;
  /** The setting that fixes it, where one does. A problem without one is not
   *  fixed on the Settings page, and nothing may send the host there for it. */
  setting?: string;
  /** The same problem said under that setting's own field, where "the songs
   *  folder" would only repeat the label above it. */
  atField?: string;
  /** The field is empty, which is a thing to do and not a mistake made. */
  missing?: boolean;
}

/** What an empty folder setting says under its field. */
const NOT_SET = "Needed before a song can start.";

/** No Ultrastar Deluxe folder and no program: nothing is set up yet. */
const NO_FOLDER =
  "Wingman does not know where Ultrastar Deluxe is installed. Fill in the Ultrastar Deluxe folder, the folder that contains ultrastardx.exe.";
/** No folder, but a path or two typed in by hand under Advanced: the rest of
 *  the installation still has to come from the folder. */
const PARTLY_SET =
  "Ultrastar Deluxe is only partly set up. Fill in the Ultrastar Deluxe folder, the folder that contains ultrastardx.exe, and Wingman finds the rest in it.";

/**
 * Every problem `resolve_usdx_paths` (backend `karaoke/usdx_paths.py`) can
 * report, in words a host understands. The backend strings name settings keys
 * and paths, which is exactly what a report should say and exactly what a
 * dialog should not.
 */
const USDX_EXPLANATIONS: UsdxExplanation[] = [
  // Never from a Wingman that brings its own Ultrastar Deluxe, which works
  // every path out of its usdx folder: naming the folder setting is right here.
  {
    pattern: /^'usdx\.executable' is not set/,
    state: "Folder not set",
    sentence: NO_FOLDER,
    setting: USDX_FOLDER,
    atField: NOT_SET,
    missing: true,
  },
  // The program was looked for in the folder and is not there: the folder is
  // what is wrong.
  {
    pattern: /^'usdx\.base_path' holds no /,
    state: "No ultrastardx.exe in the folder",
    sentence:
      "There is no Ultrastar Deluxe program in the Ultrastar Deluxe folder. It has to be the folder that contains ultrastardx.exe.",
    setting: USDX_FOLDER,
    atField:
      "There is no Ultrastar Deluxe program in that folder. It has to be the folder that contains ultrastardx.exe.",
  },
  // The host named the program themselves, under Advanced, and that file is
  // not there. The folder may be right, so nothing here may blame it.
  {
    pattern: /^'usdx\.executable' is not a file/,
    state: "Program file not found",
    sentence:
      "The program file set for Ultrastar Deluxe does not exist. Correct Program file, or empty it and Wingman uses ultrastardx.exe in the Ultrastar Deluxe folder.",
    setting: PROGRAM_FILE,
    atField:
      "That file does not exist. Correct it, or empty the field and Wingman uses ultrastardx.exe in the Ultrastar Deluxe folder.",
  },
  // Only from a Wingman that brings its own Ultrastar Deluxe: no setting names
  // that path, so the sentence must not send the host looking for one. The
  // setup puts the program back, and nothing on the Settings page can.
  {
    pattern: /^the bundled Ultrastar Deluxe is missing/,
    state: "The program is missing",
    sentence:
      "The Ultrastar Deluxe that comes with this installation is missing. Its program was moved or deleted. Run the Wingman setup again to put it back.",
  },
  // The setup asks before it installs into such a folder, but a silent one goes
  // on, and the host may have said yes. Moving the folder by hand would break
  // the Start menu entries and the uninstaller.
  {
    pattern:
      /^the bundled Ultrastar Deluxe is in a folder that is not plain ASCII/,
    state: "Cannot start songs from its folder",
    sentence:
      "The Ultrastar Deluxe that comes with this installation is in a folder whose path has letters beyond A to Z, such as an ä in a Windows user name. It cannot start songs from there. Uninstall Wingman and install it again into a plain folder, such as C:\\Karaoke\\Ultrastar Wingman.",
  },
  {
    pattern: /^the bundled songs folder cannot be written to/,
    state: "Its songs folder cannot be written to",
    sentence:
      "Wingman may not write to the songs folder of the Ultrastar Deluxe that comes with this installation, and some songs have to be copied in there to start. Give your Windows account the right to change usdx\\songs in the install folder, under Security in the folder's properties.",
  },
  // The four paths below follow from the Ultrastar Deluxe folder like the
  // program does, so each is fixed there and marks that field. A list of
  // problems never says them one by one: `explainUsdxProblems` folds every
  // path that is not set into the one thing there is to do.
  {
    pattern: /^'usdx\.config_file' is not set/,
    state: "Folder not set",
    sentence:
      "Wingman cannot find Ultrastar Deluxe's config.ini, where it writes the singers and their colors.",
    setting: USDX_FOLDER,
    atField: NOT_SET,
    missing: true,
  },
  {
    pattern: /^'usdx\.avatars_dir' is not set/,
    state: "Folder not set",
    sentence:
      "Wingman does not know Ultrastar Deluxe's pictures folder, so player pictures cannot reach it.",
    setting: USDX_FOLDER,
    atField: NOT_SET,
    missing: true,
  },
  {
    pattern: /^'usdx\.ultrastar_db' is not set/,
    state: "Folder not set",
    sentence:
      "Wingman does not know where Ultrastar Deluxe keeps its scores (Ultrastar.db), so nothing would be recorded after a song.",
    setting: USDX_FOLDER,
    atField: NOT_SET,
    missing: true,
  },
  {
    pattern: /^'usdx\.songs_dir' is not set/,
    state: "Folder not set",
    sentence:
      "Wingman does not know Ultrastar Deluxe's own songs folder, and some songs have to be copied in there to start.",
    setting: USDX_FOLDER,
    atField: NOT_SET,
    missing: true,
  },
  {
    pattern: /^'songs\.directory' is not set/,
    state: "Folder not set",
    sentence:
      "Wingman does not know where your songs are. Fill in the songs folder.",
    setting: SONGS_FOLDER,
    atField: NOT_SET,
    missing: true,
  },
  {
    pattern: /^'songs\.directory' is not a directory/,
    state: "Folder not found",
    sentence:
      "The songs folder does not exist. Check the spelling, and whether the drive it is on is connected.",
    setting: SONGS_FOLDER,
    atField:
      "That folder does not exist. Check the spelling, and whether the drive it is on is connected.",
  },
  // Not a settings problem: `service.start_sing` reports a failed launch as a path
  // problem too, and its raw text carries a host path and a Windows error code.
  {
    pattern: /^cannot start /,
    sentence:
      "Ultrastar Deluxe is where Wingman expects it, but the program refused to start. Start Ultrastar Deluxe by hand once, then try again.",
  },
];

/**
 * Whether Ultrastar Deluxe is set up and the program did not start: a launch
 * that failed, and nothing to set. The one problem the backend tells every
 * reader (`usdx_paths.UsdxStartError`), without the path and the Windows error
 * to one who may not see the settings.
 */
export function startFailed(problems: string[]): boolean {
  return problems.some((problem) => problem.startsWith("cannot start "));
}

function explanationOf(problem: string): UsdxExplanation | undefined {
  return USDX_EXPLANATIONS.find(({ pattern }) => pattern.test(problem));
}

/**
 * A backend USDX problem as a sentence. An unrecognised one is passed through
 * unchanged: a raw string still tells the host something, a swallowed problem
 * tells them nothing.
 */
export function explainUsdxProblem(problem: string): string {
  return explanationOf(problem)?.sentence ?? problem;
}

/** One setup problem as a surface draws it. */
export interface UsdxProblem {
  sentence: string;
  /** The key of the setting that fixes it, `null` where no setting does. */
  setting: string | null;
}

/** The program's own "is not set": no folder and no program file either. */
const NO_PROGRAM = /^'usdx\.executable' is not set/;
/** A path of Ultrastar Deluxe that is not set. Each follows from the Ultrastar
 *  Deluxe folder, so however many there are, they are one thing to do. */
const PATH_NOT_SET =
  /^'usdx\.(executable|config_file|avatars_dir|ultrastar_db|songs_dir)' is not set/;

/**
 * What the backend reported, as the list a host is shown: every problem in
 * words, with the setting that fixes it. The one helper behind the setup
 * dialog, the Open row of the settings and the host screen's refusal, so the
 * three never count differently.
 *
 * An empty Ultrastar Deluxe folder is reported as up to five problems, the
 * program and the four paths worked out from the same folder. They are one
 * thing to do, so they are one sentence, and it says to fill in the folder:
 * also where the program was typed in by hand and only the other four are
 * missing, which used to be four sentences about files and none about what
 * to do.
 */
export function explainUsdxProblems(problems: string[]): UsdxProblem[] {
  const noProgram = problems.some((problem) => NO_PROGRAM.test(problem));
  let folded = false;
  const list: UsdxProblem[] = [];
  for (const problem of problems) {
    if (PATH_NOT_SET.test(problem)) {
      if (!folded)
        list.push({
          sentence: noProgram ? NO_FOLDER : PARTLY_SET,
          setting: USDX_FOLDER,
        });
      folded = true;
      continue;
    }
    const known = explanationOf(problem);
    list.push({
      sentence: known?.sentence ?? problem,
      setting: known?.setting ?? null,
    });
  }
  return list;
}

/** What is wrong, for a reader who is told no more than that. */
export const NOT_SET_UP = "Ultrastar Deluxe is not set up yet.";
/** The same for a program that is set up and did not start. */
export const NOT_STARTED = "Ultrastar Deluxe could not be started.";

/**
 * The setup banner's one line: the problem, named. The dialog its button opens
 * is titled by what follows from it and lists the details, so nothing is said
 * twice. Only what is true: a songs folder that is missing says nothing about
 * Ultrastar Deluxe, and a problem no setting fixes (the bundled one's program
 * is gone) is no setup the host left unfinished.
 */
export function setupHeadline(problems: string[]): string {
  const listed = explainUsdxProblems(problems);
  if (listed.length === 0) return NOT_SET_UP;
  if (listed.every(({ setting }) => setting === SONGS_FOLDER))
    return "Wingman cannot find your songs.";
  return listed.some(({ setting }) => setting === null)
    ? "Ultrastar Deluxe is not ready."
    : NOT_SET_UP;
}

/** What a setting's own field says about its stored value. */
export interface FieldProblem {
  text: string;
  /** Nothing is stored yet. Said quietly: an empty box on a first visit is a
   *  thing to do. A stored value that does not work is said as an error. */
  missing: boolean;
}

/**
 * What to say under a setting's own field, by setting key: the problems of
 * `GET /karaoke/status` that one field fixes. A field that was just saved
 * with a folder that is not there says so itself, where *Saved* alone would
 * have been the page's only answer. Each problem stands under the field that
 * fixes it: a program file that is not there under Program file, never under
 * the folder, and every path that is not set under the folder it follows
 * from. The first problem of a field wins, and a problem no field fixes (a
 * bundled one) is left to `usdxGroupProblems`.
 */
export function usdxFieldProblems(
  problems: string[],
): Record<string, FieldProblem> {
  const byField: Record<string, FieldProblem> = {};
  for (const problem of problems) {
    const known = explanationOf(problem);
    if (known?.setting === undefined || known.atField === undefined) continue;
    byField[known.setting] ??= {
      text: known.atField,
      missing: known.missing === true,
    };
  }
  return byField;
}

/**
 * The problems of `GET /karaoke/status` no field shows, as sentences, for the
 * head of the Ultrastar Deluxe group: a bundled program gone missing, a folder
 * it cannot start songs from. Never repeating what `usdxFieldProblems` put
 * under a field.
 */
export function usdxGroupProblems(problems: string[]): string[] {
  return problems
    .filter((problem) => explanationOf(problem)?.atField === undefined)
    .map(explainUsdxProblem);
}

/**
 * What the closed Songs or Ultrastar Deluxe group of the Settings page says
 * about the problems reported for it, `null` without any. A path that is not
 * set comes first: it is the one thing to do. A problem nobody has words for
 * belongs to Ultrastar Deluxe, whose head shows it (`usdxGroupProblems`), and
 * still keeps a song from starting, so it is never passed over.
 */
export function usdxGroupState(
  problems: string[],
  group: "usdx" | "songs",
): string | null {
  const known = problems
    .map(explanationOf)
    .filter((e) => (e?.setting === SONGS_FOLDER) === (group === "songs"));
  if (known.length === 0) return null;
  const said = known.filter((e) => e?.state !== undefined);
  return (said.find((e) => e?.missing) ?? said[0])?.state ?? "Not ready";
}

/**
 * Why `POST /karaoke/usdx/launch` was refused, as sentences: a song is playing
 * (that Ultrastar Deluxe is busy), or each setup problem in a host's words.
 * `null` for every other failure, which each caller words for where it stands:
 * the Settings row points at the paths below it, the host screen has none.
 */
export function usdxLaunchRefusal(error: unknown): string[] | null {
  if (errorDetail(error) === "already_playing")
    return ["A song is playing right now. Ultrastar Deluxe is busy with it."];
  const problems = usdxProblems(error);
  return problems === null
    ? null
    : explainUsdxProblems(problems).map(({ sentence }) => sentence);
}
