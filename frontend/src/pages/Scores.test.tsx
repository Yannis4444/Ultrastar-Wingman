import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ScoreWithContext, SessionRead, SongRead } from "../api";
import { chartTheme } from "../chartTheme";
import { cardDate, shortDate, shortTime } from "../duration";
import { sessionLabel } from "../stats";
import { meResponse } from "../test/auth";
import { FakeSocket } from "../test/fakeSocket";
import { iconNames } from "../test/icons";
import Scores from "./Scores";

const {
  getMe,
  listSessions,
  listSessionScores,
  listAllScores,
  listPlayers,
  renameSession,
  setSessionHidden,
  reassignScore,
  deleteScore,
} = vi.hoisted(() => ({
  getMe: vi.fn(),
  listSessions: vi.fn(),
  listSessionScores: vi.fn(),
  listAllScores: vi.fn(),
  listPlayers: vi.fn(),
  renameSession: vi.fn(),
  setSessionHidden: vi.fn(),
  reassignScore: vi.fn(),
  deleteScore: vi.fn(),
}));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  getMe,
  listSessions,
  listSessionScores,
  listAllScores,
  listPlayers,
  renameSession,
  setSessionHidden,
  reassignScore,
  deleteScore,
}));

// The song modal has a page's worth of queries of its own and is tested where
// it lives; what matters here is that the scores view opens it for the right
// song.
vi.mock("../components/SongDetails", () => ({
  default: ({ song }: { song: SongRead }) => (
    <div data-testid="song-details">{song.title}</div>
  ),
}));

// The share panel is tested where it lives; here, only what opens it and what
// it is handed. The page opens it for a party and for one singer's stats: a
// score is shared from the sing view.
vi.mock("../components/ShareCardPanel", () => ({
  default: ({
    target,
    onClose,
  }: {
    target: {
      kind: string;
      scores?: ScoreWithContext[];
      session: SessionRead | null;
    };
    onClose: () => void;
  }) => (
    <div
      data-testid="share-panel"
      data-kind={target.kind}
      data-scores={(target.scores ?? []).map((entry) => entry.id).join(",")}
      data-session={target.session?.id ?? "none"}
    >
      <button type="button" onClick={onClose}>
        Close the share panel
      </button>
    </div>
  ),
}));

// The sing view reads its own sing and is tested where it lives; here, which
// row opens it on which score.
vi.mock("../components/SingView", () => ({
  default: ({
    score,
    onClose,
  }: {
    score: ScoreWithContext;
    onClose: () => void;
  }) => (
    <div
      data-testid="sing-view"
      data-score={score.id}
      data-sing={score.sing_id}
    >
      <button type="button" onClick={onClose}>
        Close the sing view
      </button>
    </div>
  ),
}));

/** Pick a value in one of the two compact selects above the list. */
function choose(control: "Group" | "Sort", value: string): void {
  fireEvent.change(screen.getByLabelText(control), { target: { value } });
}

/** The `<summary>` of a group row — the part that is visible while it is shut. */
function summaryOf(row: HTMLElement): HTMLElement {
  return row.querySelector("summary") as HTMLElement;
}

/** What a row prints: its title, the quiet line under it, and its score. */
function lines(row: HTMLElement): (string | null)[] {
  return [
    ".score-group-label",
    ".score-group-caption",
    ".score-group-score",
  ].map((selector) => row.querySelector(selector)?.textContent ?? null);
}

/**
 * The tile's overview as it reads: the head line, then the numbers — the one
 * line under four scores, the band's labels over the chart from four on.
 */
function overview(panel: HTMLElement): (string | null)[] {
  const head =
    panel.querySelector(".score-overview-counts")?.textContent ?? null;
  const numbers =
    panel.querySelector(".score-overview-line")?.textContent ??
    [...panel.querySelectorAll(".score-overview-mark")]
      .map((mark) => mark.textContent)
      .join(" · ");
  return [head, numbers];
}

/** Open the session picker and hand the panel back. */
async function openSessions(): Promise<HTMLElement> {
  const opener = await screen.findByRole("button", { name: /^Party/ });
  // A real press focuses the button before it clicks it, and that is what the
  // dialog reads to know where to give the focus back when it closes.
  opener.focus();
  fireEvent.click(opener);
  return screen.findByRole("dialog", { name: "Party" });
}

/** The picker's rows: the first line of each, in order. */
function sessionRows(panel: HTMLElement): (string | null)[] {
  return [...panel.querySelectorAll(".picker-row")].map(
    (row) => row.querySelector(".picker-row-title")?.textContent ?? null,
  );
}

/** The labels of the ranking rows, in the order the page draws them. */
function groupLabels(): (string | null)[] {
  return screen
    .getAllByTestId("score-group")
    .map((row) => row.querySelector(".score-group-label")?.textContent ?? null);
}

/** The wordings of one of the two compact selects, in order. */
function options(control: "Group" | "Sort"): (string | null)[] {
  return within(screen.getByLabelText(control))
    .getAllByRole("option")
    .map((option) => option.textContent);
}

function song(id: string, artist: string, title: string): SongRead {
  return {
    id,
    artist,
    title,
    duration_seconds: null,
    has_video: false,
    is_duet: false,
    created_at: "2026-01-01T12:00:00Z",
    language: null,
    genre: null,
    year: null,
    edition: null,
    creator: null,
    source: "usdb",
  };
}

function score(
  id: number,
  playerName: string,
  value: number,
  songRead: SongRead,
  singId: string,
  playerId: string | null = null,
  /** When it was sung — what the chronological order reads. */
  recordedAt = "2026-08-23T20:00:00Z",
): ScoreWithContext {
  return {
    id,
    sing_id: singId,
    player_id: playerId,
    player_name: playerName,
    score: value,
    difficulty: 1,
    placement: null,
    field_size: null,
    recorded_at: recordedAt,
    song: songRead,
    sing_started_at: "2026-08-23T19:55:00Z",
  };
}

const bohemian = song("usdb:1", "Queen", "Bohemian Rhapsody");
const wonderwall = song("usdb:2", "Oasis", "Wonderwall");

const tonight: SessionRead = {
  id: "session-new",
  name: null,
  started_at: "2026-08-23T18:00:00Z",
  last_activity_at: "2026-08-23T23:00:00Z",
  sing_count: 4,
  score_count: 4,
  singer_count: 3,
  hidden: false,
  current: true,
};
const lastYear: SessionRead = {
  id: "session-old",
  name: "New Year 2025",
  started_at: "2025-12-31T20:00:00Z",
  last_activity_at: "2026-01-01T03:00:00Z",
  sing_count: 9,
  score_count: 12,
  singer_count: 5,
  hidden: false,
  current: false,
};

/**
 * The listing as the backend answers it. The two figures count every party
 * this reader may open, the ones kept out of the picker included — pass them
 * by hand when the rows are not all of them.
 */
function sessionList(
  sessions: SessionRead[],
  totals?: { session_count: number; score_count: number },
) {
  return {
    data: {
      sessions,
      session_count: totals?.session_count ?? sessions.length,
      score_count:
        totals?.score_count ??
        sessions.reduce((sum, entry) => sum + entry.score_count, 0),
    },
  };
}

// Two duets: four scores out of two runs of a song. Two more songs were
// started and never scored, which is what `sing_count: 4` counts.
const tonightScores = [
  score(1, "Alice", 8000, bohemian, "sing-bohemian", "player-alice"),
  score(2, "Alice", 9000, wonderwall, "sing-wonderwall", "player-alice"),
  score(3, "Bob", 4000, bohemian, "sing-bohemian"),
  score(4, "Bob", 6000, wonderwall, "sing-wonderwall"),
];

const PLAYERS = [
  { id: "player-alice", name: "Alice", registered: true, has_avatar: true },
  { id: "player-bob", name: "Bob", registered: false, has_avatar: false },
];

// One score from a party that is over, so the head row is more than tonight.
const lastYearScore = score(
  9,
  "Alice",
  7000,
  bohemian,
  "sing-newyear",
  "player-alice",
);

function renderScores() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    // The router carries the empty state's "Browse songs" link.
    <MemoryRouter>
      <QueryClientProvider client={client}>
        <Scores />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  vi.stubGlobal("WebSocket", FakeSocket);
  getMe.mockReset();
  listSessions.mockReset();
  listSessionScores.mockReset();
  listAllScores.mockReset();
  listPlayers.mockReset();
  renameSession.mockReset();
  setSessionHidden.mockReset();
  reassignScore.mockReset();
  deleteScore.mockReset();
  getMe.mockResolvedValue(
    meResponse(["stats.view", "stats.manage", "players.view"]),
  );
  listSessions.mockResolvedValue(sessionList([tonight, lastYear]));
  listSessionScores.mockResolvedValue({ data: { scores: tonightScores } });
  listAllScores.mockResolvedValue({
    data: { scores: [...tonightScores, lastYearScore] },
  });
  listPlayers.mockResolvedValue({ data: { players: PLAYERS } });
  reassignScore.mockResolvedValue({
    data: { ...tonightScores[2], player_id: "player-alice" },
  });
  deleteScore.mockResolvedValue({ data: undefined });
});

afterEach(() => vi.unstubAllGlobals());

test("the picker lists every session and starts on the newest one", async () => {
  renderScores();

  const started = "2026-08-23T18:00:00Z";
  const label = `Party ${cardDate(started)}, ${shortTime(started)}`;
  // Newest first from the backend, so the bar opens on the first entry. The
  // name is the label and nothing else: a nameless party is already called
  // "Party <date>", and a hidden "Party: " in front of it would be read
  // out as "Party: Party 23 Aug 2026".
  expect(
    await screen.findByRole("button", { name: label }),
  ).toBeInTheDocument();

  const panel = await openSessions();
  // The head row first: everything at once, then the parties themselves. This
  // reader holds no `stats.history`, so what it adds up is their own parties.
  expect(sessionRows(panel)).toEqual(["All my scores", label, "New Year 2025"]);
  await waitFor(() =>
    expect(listSessionScores.mock.calls[0][0].path).toEqual({
      session_id: "session-new",
    }),
  );
});

test("a party's row says when it was and how big it was", async () => {
  renderScores();
  const panel = await openSessions();

  // A dropdown could only ever carry the name; this is why the picker is a
  // panel of rows.
  expect(
    within(panel).getByText(
      `${shortDate(tonight.started_at)} · 3 singers · 4 scores`,
    ),
  ).toBeInTheDocument();
  expect(
    within(panel).getByText(
      `${shortDate(lastYear.started_at)} · 5 singers · 12 scores`,
    ),
  ).toBeInTheDocument();
  // The head row adds those two parties up rather than dating itself, and the
  // stack of layers is what marks it as the row that is not a party.
  expect(within(panel).getByText("2 parties · 16 scores")).toBeInTheDocument();
  const rows = [...panel.querySelectorAll<HTMLElement>(".picker-row")];
  expect(iconNames(rows[0])).toEqual(["layers"]);
  expect(iconNames(rows[1])).toEqual([]);
  // The row the page stands on is the pressed one: the panel says where the
  // reader is, not only where they may go.
  expect(
    [...panel.querySelectorAll(".picker-row")].map((row) =>
      row.getAttribute("aria-pressed"),
    ),
  ).toEqual(["false", "true", "false"]);
});

test("picking another session loads that session's scores", async () => {
  renderScores();
  const panel = await openSessions();

  listSessionScores.mockResolvedValue({ data: { scores: [] } });
  fireEvent.click(within(panel).getByText("New Year 2025"));

  await waitFor(() =>
    expect(
      listSessionScores.mock.calls.map((call) => call[0].path.session_id),
    ).toContain("session-old"),
  );
  // The choice made, the panel is done: it closes behind it.
  expect(
    screen.queryByRole("dialog", { name: "Party" }),
  ).not.toBeInTheDocument();
  expect(await screen.findByText(/no scores yet/i)).toBeInTheDocument();
});

test("choosing another party hands the focus back to the session button", async () => {
  renderScores();
  const opener = await screen.findByRole("button", { name: /^Party/ });
  const panel = await openSessions();

  listSessionScores.mockResolvedValue({ data: { scores: [] } });
  fireEvent.click(within(panel).getByText("New Year 2025"));

  // The bar is not rebuilt around the new party, so the dialog still finds the
  // button it was opened from and a keyboard reader carries on from the bar
  // instead of re-tabbing from the top of the page.
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Party" }),
    ).not.toBeInTheDocument(),
  );
  expect(document.activeElement).toBe(opener);
  // A party with a name of its own says nothing about what it is, so the
  // hidden prefix stays there for it.
  expect(opener).toHaveAccessibleName("Party: New Year 2025");
});

test("a party whose own name holds the word still gets the hidden prefix", async () => {
  // The prefix is decided by whether the party is named at all, never by the
  // words in the name: "Christmas party" is exactly the case it exists for.
  listSessions.mockResolvedValue(
    sessionList([{ ...tonight, name: "Christmas party" }]),
  );
  renderScores();

  expect(
    await screen.findByRole("button", { name: "Party: Christmas party" }),
  ).toBeInTheDocument();
});

test("picking the session already shown closes the picker anyway", async () => {
  renderScores();
  const panel = await openSessions();

  // Nothing changes, so nothing re-renders: the panel has to close itself.
  fireEvent.click(within(panel).getAllByText(/^Party /)[0]);

  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Party" }),
    ).not.toBeInTheDocument(),
  );
});

test("the summary counts scored performances, not songs started", async () => {
  // Wonderwall a second time, solo: three scored sings of two songs. Four
  // songs were started, so the tooltip is what carries the session's 4.
  listSessionScores.mockResolvedValue({
    data: {
      scores: [
        ...tonightScores,
        score(
          5,
          "Alice",
          7000,
          wonderwall,
          "sing-wonderwall-2",
          "player-alice",
        ),
      ],
    },
  });
  renderScores();

  const summary = await screen.findByLabelText("Party summary");
  await waitFor(() =>
    expect(
      within(summary).getByTitle("Sings: 3 scored of 4 started"),
    ).toHaveTextContent("3"),
  );
  expect(within(summary).getByTitle("Songs")).toHaveTextContent(/^Songs2$/);
  expect(within(summary).getByTitle("Singers")).toHaveTextContent(/^Singers2$/);
});

test("the summary leaves out the sing count while it equals the song count", async () => {
  renderScores();

  // Two sings of two songs: the same figure twice would only look like a
  // mistake, so the row starts with the songs.
  const summary = await screen.findByLabelText("Party summary");
  await waitFor(() =>
    expect(within(summary).getByTitle("Songs")).toHaveTextContent(/^Songs2$/),
  );
  expect(within(summary).queryByTitle(/^Sings/)).not.toBeInTheDocument();
});

test("an older session is dated in the summary; today's is not", async () => {
  renderScores();

  // `tonight` is a fixture from August 2026 — by the time anybody runs this it
  // is a party from another day, and nothing else on the page would say when
  // it was: the picker prints a *named* session's name, not its date.
  const summary = await screen.findByLabelText("Party summary");
  await waitFor(() =>
    expect(within(summary).getByTitle("Started")).toHaveTextContent(
      shortDate(tonight.started_at),
    ),
  );

  // A party that is happening today needs no date: the reader is at it.
  const today = new Date().toISOString();
  listSessions.mockResolvedValue(
    sessionList([{ ...tonight, started_at: today }]),
  );
  cleanup();
  renderScores();

  const running = await screen.findByLabelText("Party summary");
  await waitFor(() =>
    expect(within(running).getByTitle("Songs")).toBeInTheDocument(),
  );
  expect(within(running).queryByTitle("Started")).not.toBeInTheDocument();
});

test("the summary names the evening's best score but not who sang it", async () => {
  renderScores();

  const summary = await screen.findByLabelText("Party summary");
  // The number is the headline; who got it and on what is the first row of the
  // ranking below, which is where the reader looks for a name.
  await waitFor(() =>
    expect(within(summary).getByTitle("Top score")).toHaveTextContent(
      /^Top score9000$/,
    ),
  );
  expect(within(summary).queryByText("Alice")).not.toBeInTheDocument();
  expect(
    within(summary).queryByText(/Oasis – Wonderwall/),
  ).not.toBeInTheDocument();
  expect(summary.querySelector("img")).toBeNull();
});

test("a session whose sings were all scored says only 'Sings'", async () => {
  listSessions.mockResolvedValue(
    sessionList([{ ...tonight, sing_count: 3 }, lastYear]),
  );
  listSessionScores.mockResolvedValue({
    data: {
      scores: [
        ...tonightScores,
        score(
          5,
          "Alice",
          7000,
          wonderwall,
          "sing-wonderwall-2",
          "player-alice",
        ),
      ],
    },
  });
  renderScores();

  const summary = await screen.findByLabelText("Party summary");
  await waitFor(() =>
    expect(within(summary).getByTitle("Sings")).toHaveTextContent(/^Sings3$/),
  );
});

test("summary, controls, the one chart area, ranking — in that order", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");

  // The two dropdowns sit above both things they rebuild — the chart area,
  // whose Spread view the grouping decides, and the ranking.
  const summary = document.querySelector(".session-summary");
  const controls = document.querySelector(".scores-controls");
  const charts = document.querySelectorAll(".scores-chart");
  const list = document.querySelector(".score-groups");
  for (const element of [summary, controls, list]) {
    expect(element).not.toBeNull();
  }
  // One chart area, not a card per chart.
  expect(charts).toHaveLength(1);
  const [chart] = charts;
  const follows = (first: Element | null, second: Element | null): boolean =>
    Boolean(
      (first as Element).compareDocumentPosition(second as Element) &
      Node.DOCUMENT_POSITION_FOLLOWING,
    );
  expect(follows(summary, controls)).toBe(true);
  expect(follows(controls, chart)).toBe(true);
  expect(follows(chart, list)).toBe(true);
  expect(chart.querySelector(".scores-chart-switch")).not.toBeNull();
});

test("both controls are quiet selects that never say Group twice", async () => {
  renderScores();

  const group = await screen.findByLabelText("Group");
  const sort = screen.getByLabelText("Sort");
  expect(group).toHaveClass("text-input-quiet");
  expect(sort).toHaveClass("text-input-quiet");
  expect(options("Group")).toEqual(["Not grouped", "By player", "By song"]);
  // Grouped by player, which is where the page opens, a time order says
  // nothing — so the list is the old app's four.
  expect(options("Sort")).toEqual([
    "Alphabetical",
    "Average score",
    "Best score",
    "Worst score",
  ]);
  // The defaults the page has always opened on.
  expect(group).toHaveValue("player");
  expect(sort).toHaveValue("best");
});

test("chronological joins the sort list for every grouping but by player", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");

  choose("Group", "song");
  await waitFor(() =>
    expect(options("Sort")).toEqual([
      "Alphabetical",
      "Average score",
      "Best score",
      "Chronological",
      "Worst score",
    ]),
  );

  choose("Group", "none");
  await waitFor(() => expect(options("Sort")).toContain("Chronological"));
});

test("going back to group by player takes chronological's place, not just its option", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "song");
  choose("Sort", "chronological");
  await waitFor(() =>
    expect(screen.getByLabelText("Sort")).toHaveValue("chronological"),
  );

  choose("Group", "player");

  // A `<select>` whose value matches no option of its own draws blank, so the
  // order has to be replaced and not merely hidden.
  await waitFor(() => expect(options("Sort")).not.toContain("Chronological"));
  expect(screen.getByLabelText("Sort")).toHaveValue("best");
});

test("chronological reads the party forwards, from the song sung first", async () => {
  listSessionScores.mockResolvedValue({
    data: {
      scores: [
        // Bohemian Rhapsody scored higher but came second.
        score(
          1,
          "Alice",
          9000,
          bohemian,
          "sing-b",
          "player-alice",
          "2026-08-23T21:00:00Z",
        ),
        score(
          2,
          "Bob",
          4000,
          wonderwall,
          "sing-w",
          null,
          "2026-08-23T19:00:00Z",
        ),
      ],
    },
  });
  renderScores();
  await screen.findAllByTestId("score-group");

  choose("Group", "song");
  choose("Sort", "chronological");

  await waitFor(() =>
    expect(groupLabels()).toEqual(["Wonderwall", "Bohemian Rhapsody"]),
  );
});

test("the chart area opens on the strip — every score a dot, the best in gold", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");

  // Four scores, four dots; nothing scrolls sideways.
  const dots = screen.getAllByTestId("strip-dot");
  expect(dots).toHaveLength(4);
  expect(
    dots.filter((dot) => dot.getAttribute("fill") === chartTheme.gold),
  ).toHaveLength(1);
  // The median and the best are a line of text over it, the best named.
  expect(document.querySelector(".score-strip-figures")?.textContent).toBe(
    "Median 7000 · Best 9000 Alice",
  );
  expect(document.querySelector(".scores-chart-scroll")).toBeNull();
});

test("the switcher offers all three views of one party, grouped", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");

  expect(
    within(document.querySelector(".scores-chart-switch") as HTMLElement)
      .getAllByRole("radio")
      .map((radio) => radio.closest("label")?.textContent),
  ).toEqual(["All scores", "The evening", "Spread"]);
  expect(screen.getByRole("radio", { name: "All scores" })).toBeChecked();
});

test("the switcher swaps the strip for the evening, the spread, and back", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");

  fireEvent.click(screen.getByRole("radio", { name: "The evening" }));
  expect(screen.getAllByTestId("timeline-dot")).toHaveLength(4);
  expect(screen.queryByTestId("strip-dot")).not.toBeInTheDocument();
  expect(document.querySelector(".timeline-legend")).toHaveTextContent("Alice");

  fireEvent.click(screen.getByRole("radio", { name: "Spread" }));
  expect(document.querySelector(".spread-rows")).not.toBeNull();
  expect(screen.queryByTestId("timeline-dot")).not.toBeInTheDocument();

  fireEvent.click(screen.getByRole("radio", { name: "All scores" }));
  expect(screen.getAllByTestId("strip-dot")).toHaveLength(4);
  expect(document.querySelector(".spread-rows")).toBeNull();
});

test("switching the grouping redraws the spread rows", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  fireEvent.click(screen.getByRole("radio", { name: "Spread" }));

  const rowLabels = () =>
    [...document.querySelectorAll(".spread-row-label")].map((label) =>
      label.textContent?.replace(/\s+/g, " ").trim(),
    );
  // Too few scores each for a box, so the rows are plain marks — but they are
  // the singers', best first, exactly like the ranking below.
  expect(rowLabels()).toEqual(["Alice ×2", "Bob ×2"]);

  choose("Group", "song");

  // The name column is a hundred pixels, so a song row is its title; the
  // artist is on the ranking row below.
  await waitFor(() =>
    expect(rowLabels()).toEqual(["Wonderwall", "Bohemian Rhapsody"]),
  );
});

test("a tip left open never floats over the next grouping's marks", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  fireEvent.click(screen.getByRole("radio", { name: "Spread" }));
  fireEvent.click(
    screen.getAllByTestId("spread-dot")[0].nextElementSibling as Element,
  );
  expect(document.querySelector(".chart-tip")).not.toBeNull();

  // The select sits right above the chart: regrouping redraws every row, so
  // the tip that named a mark of the old rows goes with them.
  choose("Group", "song");
  await waitFor(() =>
    expect(document.querySelectorAll(".spread-row-label")[0]).toHaveTextContent(
      "Wonderwall",
    ),
  );
  expect(document.querySelector(".chart-tip")).toBeNull();
});

test("a chosen view that goes away draws the strip, and comes back with it", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  fireEvent.click(screen.getByRole("radio", { name: "Spread" }));
  expect(document.querySelector(".spread-rows")).not.toBeNull();

  // Ungrouped there is no spread: the strip stands in, and the switcher no
  // longer offers the view.
  choose("Group", "none");
  await waitFor(() =>
    expect(screen.getAllByTestId("strip-dot")).toHaveLength(4),
  );
  expect(
    screen.queryByRole("radio", { name: "Spread" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "All scores" })).toBeChecked();

  // The choice was kept: grouping again brings the spread back, chosen.
  choose("Group", "player");
  await waitFor(() =>
    expect(screen.getByRole("radio", { name: "Spread" })).toBeChecked(),
  );
  expect(document.querySelector(".spread-rows")).not.toBeNull();
});

test("the evening, chosen, waits out the head row and returns with a party", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  fireEvent.click(screen.getByRole("radio", { name: "The evening" }));
  expect(screen.getAllByTestId("timeline-dot")).toHaveLength(4);

  const panel = await openSessions();
  fireEvent.click(within(panel).getByText("All my scores"));
  // Every party at once is no evening: the strip, and no evening to pick.
  await waitFor(() =>
    expect(screen.getAllByTestId("strip-dot")).toHaveLength(5),
  );
  expect(
    screen.queryByRole("radio", { name: "The evening" }),
  ).not.toBeInTheDocument();

  const again = await openSessions();
  fireEvent.click(within(again).getByText(sessionLabel(tonight)));
  await waitFor(() =>
    expect(screen.getAllByTestId("timeline-dot")).toHaveLength(4),
  );
  expect(screen.getByRole("radio", { name: "The evening" })).toBeChecked();
});

test("sorting by worst score puts the evening's flop first", async () => {
  renderScores();

  // Best score first by default: Alice's 9000 leads.
  await waitFor(() => expect(groupLabels()[0]).toBe("Alice"));

  choose("Sort", "worst");
  await waitFor(() => expect(groupLabels()[0]).toBe("Bob"));

  choose("Sort", "alphabetically");
  await waitFor(() => expect(groupLabels()).toEqual(["Alice", "Bob"]));
});

test("'Not grouped' leaves every score standing on its own", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");

  choose("Group", "none");

  // One row per score, headed by its song and best score first.
  await waitFor(() =>
    expect(screen.getAllByTestId("score-group")).toHaveLength(4),
  );
  const first = screen.getAllByTestId("score-group")[0];
  expect(first.querySelector(".score-group-label")?.textContent).toBe(
    "Wonderwall",
  );
  // A single score has nothing behind it to unfold, so the row is a plain song
  // row that opens the modal — and the singer, who has nowhere else to go,
  // joins the artist on the line under the title.
  expect(first.querySelector(".score-group-caption")?.textContent).toBe(
    "Oasis · Alice",
  );
  expect(first.closest("details")).toBeNull();
});

test("an ungrouped row opens the sing it is a score of", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "none");

  // No disclosure on these rows: the row is one score, so it is the way into
  // its sing, and the song is one tap further there.
  const row = await waitFor(() => {
    const first = screen.getAllByTestId("score-group")[0];
    expect(first.tagName).toBe("BUTTON");
    return first;
  });
  fireEvent.click(row);

  const view = await screen.findByTestId("sing-view");
  expect(view).toHaveAttribute("data-score", "2");
  expect(view).toHaveAttribute("data-sing", "sing-wonderwall");
  expect(screen.queryByTestId("song-details")).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Close the sing view" }));
  expect(screen.queryByTestId("sing-view")).toBeNull();
});

test("an ungrouped score whose song has left the library still opens its sing", async () => {
  listSessionScores.mockResolvedValue({
    data: { scores: [{ ...tonightScores[2], song: null }] },
  });
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "none");

  const row = await waitFor(() => {
    const first = screen.getAllByTestId("score-group")[0];
    expect(first.tagName).toBe("BUTTON");
    return first;
  });
  fireEvent.click(row);
  expect(await screen.findByTestId("sing-view")).toHaveAttribute(
    "data-score",
    "3",
  );
});

test("ungrouped there is no spread — the strip already shows every score", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "none");

  await waitFor(() =>
    expect(screen.getAllByTestId("score-group")).toHaveLength(4),
  );
  expect(document.querySelector(".spread-rows")).toBeNull();
  expect(
    screen.queryByRole("radio", { name: "Spread" }),
  ).not.toBeInTheDocument();
  // The strip stays: it *is* the ungrouped view, and the evening is still
  // there to switch to.
  expect(screen.getAllByTestId("strip-dot")).toHaveLength(4);
  expect(
    screen.getByRole("radio", { name: "The evening" }),
  ).toBeInTheDocument();
});

test("one group is no spread either", async () => {
  listSessionScores.mockResolvedValue({
    data: {
      scores: tonightScores.filter((entry) => entry.player_name === "Alice"),
    },
  });
  renderScores();
  await screen.findAllByTestId("score-group");

  expect(screen.getAllByTestId("score-group")).toHaveLength(1);
  expect(
    screen.queryByRole("radio", { name: "Spread" }),
  ).not.toBeInTheDocument();
  expect(
    screen.getByRole("radio", { name: "The evening" }),
  ).toBeInTheDocument();
});

test("every party at once is no evening — the strip, and the spread beside it", async () => {
  renderScores();
  const panel = await openSessions();
  fireEvent.click(within(panel).getByText("All my scores"));

  await screen.findAllByTestId("score-group");
  // No timeline to switch to; the spread still is — the parties' scores
  // grouped by player — and the tooltips date their scores.
  expect(
    screen.queryByRole("radio", { name: "The evening" }),
  ).not.toBeInTheDocument();
  expect(screen.getByRole("radio", { name: "All scores" })).toBeChecked();
  expect(screen.getByRole("radio", { name: "Spread" })).toBeInTheDocument();
  // Five scores over two parties, all on the one strip.
  expect(screen.getAllByTestId("strip-dot")).toHaveLength(5);
});

test("with one view on offer the area is named, not switched", async () => {
  renderScores();
  const panel = await openSessions();
  fireEvent.click(within(panel).getByText("All my scores"));
  await screen.findAllByTestId("score-group");
  choose("Group", "none");

  // Every party at once, ungrouped: neither the evening nor a spread, so a
  // plain quiet title stands where the switcher would.
  await waitFor(() =>
    expect(document.querySelector(".scores-chart-switch")).toBeNull(),
  );
  expect(
    screen.getByRole("heading", { name: "All scores" }),
  ).toBeInTheDocument();
  expect(screen.queryByRole("radio")).not.toBeInTheDocument();
  expect(screen.getAllByTestId("strip-dot")).toHaveLength(5);
});

test("a score whose song has left the library keeps its place in the row", async () => {
  listSessionScores.mockResolvedValue({
    data: {
      scores: [
        ...tonightScores,
        { ...score(5, "Bob", 5000, bohemian, "sing-gone"), song: null },
      ],
    },
  });
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "song");

  // No cover to show and no modal to open, but the 40px square stays so the
  // text column of every row still lines up.
  const gone = await waitFor(() => {
    const row = screen
      .getAllByTestId("score-group")
      .find((entry) => entry.textContent?.includes("Unknown song"));
    expect(row).toBeDefined();
    return row as HTMLElement;
  });
  expect(gone.querySelector(".score-group-cover")).toHaveClass(
    "song-cover-fallback",
  );
});

test("a group's scores are listed as the song rows they are", async () => {
  renderScores();

  // Best score first: Alice's group leads, and her 9000 leads inside it. Title
  // over artist, exactly as in the song list — no difficulty, no clock time.
  const rows = await screen.findAllByTestId("score-row");
  expect(lines(rows[0])).toEqual(["Wonderwall", "Oasis", "9000"]);
  expect(lines(rows[1])).toEqual(["Bohemian Rhapsody", "Queen", "8000"]);
});

test("under a song, the scores are the singers behind them", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "song");

  // A name is a name: no second line under it, and an avatar in front of it.
  const rows = await waitFor(() => {
    const found = screen.getAllByTestId("score-row");
    expect(lines(found[0])[0]).toBe("Alice");
    return found;
  });
  expect(lines(rows[0])).toEqual(["Alice", null, "9000"]);
  expect(rows[0].querySelector(".score-entry-avatar")).not.toBeNull();
});

test("a collapsed row carries a list row's two lines, not a spread", async () => {
  renderScores();

  const alice = (await screen.findAllByTestId("score-group"))[0];
  expect(lines(summaryOf(alice))).toEqual(["Alice", "2 scores", "9000"]);
  // The numbers moved into the tile the row unfolds.
  expect(within(summaryOf(alice)).queryByText(/Average/)).toBeNull();

  choose("Group", "song");
  await waitFor(() => {
    const wonderwall = summaryOf(screen.getAllByTestId("score-group")[0]);
    expect(lines(wonderwall)).toEqual(["Wonderwall", "Oasis", "9000"]);
  });
});

test("an opened group states its whole spread in one tile", async () => {
  renderScores();

  const alice = (await screen.findAllByTestId("score-group"))[0];
  fireEvent.click(within(summaryOf(alice)).getByText("Alice"));

  const panel = alice.querySelector(".score-group-panel") as HTMLElement;
  // A singer's evening was made of songs, so the head line counts them; the
  // peaks stay unnamed, the row above already being her name. Two scores are
  // no chart: the numbers are one line.
  expect(overview(panel)).toEqual([
    "2 sings · 2 songs",
    "Best 9000 · Average 8500 · Worst 8000",
  ]);
  // The scores are part of that tile, not a list left behind under it.
  expect(panel.querySelector(".score-group-scores")).not.toBeNull();
});

test("the tile's chart waits for the fourth score, its rows do not", async () => {
  // Alice sang four times, Bob three: one group over the threshold and one
  // under it, in the same list (§7).
  listSessionScores.mockResolvedValue({
    data: {
      scores: [
        ...tonightScores,
        score(5, "Alice", 7000, bohemian, "sing-3", "player-alice"),
        score(6, "Alice", 5000, wonderwall, "sing-4", "player-alice"),
        score(7, "Bob", 3000, bohemian, "sing-3"),
      ],
    },
  });
  renderScores();

  const [alice, bob] = await screen.findAllByTestId("score-group");
  fireEvent.click(within(summaryOf(alice)).getByText("Alice"));
  fireEvent.click(within(summaryOf(bob)).getByText("Bob"));

  expect(
    within(alice).getByRole("img", { name: "Score distribution for Alice" }),
  ).toBeInTheDocument();
  expect(
    within(bob).queryByRole("img", { name: "Score distribution for Bob" }),
  ).toBeNull();
  // From four the numbers are marks on the chart, Best first.
  expect(
    overview(alice.querySelector(".score-group-panel") as HTMLElement),
  ).toEqual(["4 sings · 2 songs", "Best 9000 · Average 7250 · Worst 5000"]);
  expect(alice.querySelector(".score-overview-line")).toBeNull();
  // The list under the overview is drawn either way, and so is the overview —
  // its numbers one line.
  expect(bob.querySelectorAll(".score-entry")).toHaveLength(3);
  expect(
    overview(bob.querySelector(".score-group-panel") as HTMLElement),
  ).toEqual(["3 sings · 2 songs", "Best 6000 · Average 4333 · Worst 3000"]);
  expect(bob.querySelector(".score-overview-band")).toBeNull();
});

test("under a song, best and worst still name the singer who managed them", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "song");

  // The account's own history switches this off — every score there is the
  // reader's. On a party page the name is the interesting half and must stay.
  const wonderwall = (await screen.findAllByTestId("score-group"))[0];
  await waitFor(() =>
    expect(
      overview(wonderwall.querySelector(".score-group-panel") as HTMLElement),
    ).toEqual([
      // One run of Wonderwall with two people on it: one sing, two scores.
      // And no Songs under a song, which would read "1 song" on every row.
      "1 sing",
      "Best 9000 Alice · Average 7500 · Worst 6000 Bob",
    ]),
  );
});

test("a player's avatar stands next to their name, an initial when there is none", async () => {
  renderScores();

  const [alice, bob] = await screen.findAllByTestId("score-group");
  // Alice has an uploaded avatar; Bob sang as a guest, so he gets his initial.
  expect(alice.querySelector("img.score-group-avatar")).toHaveAttribute(
    "src",
    "/api/v1/players/player-alice/avatar",
  );
  expect(bob.querySelector(".score-group-avatar")).toHaveTextContent("B");
});

test("a collapsed group row points its chevron right, like every other row", async () => {
  renderScores();

  const alice = (await screen.findAllByTestId("score-group"))[0];
  expect(alice).not.toHaveAttribute("open");
  // The disclosure and nothing else. Collapsed it points the same way as every
  // option row in the song modal; the open state turns this one glyph 90° in
  // CSS rather than swapping in a second path.
  expect(iconNames(summaryOf(alice))).toEqual(["chevron-right"]);
});

test("a song's cover opens its details instead of expanding the row", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "song");

  const cover = await screen.findByRole("button", {
    name: "Details for Wonderwall",
  });
  fireEvent.click(cover);

  expect(await screen.findByTestId("song-details")).toHaveTextContent(
    "Wonderwall",
  );
  // The cover sits inside the `<summary>`, whose default action is the toggle.
  expect(cover.closest("details")).not.toHaveAttribute("open");
});

test("a song under a player opens its sing when the row is tapped", async () => {
  renderScores();

  // Alice's group leads; its first row is her Wonderwall, score 2.
  fireEvent.click(
    (await screen.findAllByRole("button", { name: /Wonderwall/ }))[0],
  );

  const view = await screen.findByTestId("sing-view");
  expect(view).toHaveAttribute("data-score", "2");
  expect(view).toHaveAttribute("data-sing", "sing-wonderwall");
  // The song is the sing view's title away, never the row's own.
  expect(screen.queryByTestId("song-details")).toBeNull();
});

test("a singer under a song opens that singer's score of the sing", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "song");

  // Under a song the rows are the singers; every one of them is a button.
  const wonderwall = screen
    .getAllByTestId("score-group")
    .find((group) => group.textContent?.includes("Wonderwall")) as HTMLElement;
  const rows = within(wonderwall).getAllByTestId("score-row");
  for (const row of rows)
    expect(row.querySelector("button.score-entry-button")).not.toBeNull();
  const bob = rows.find((row) => row.textContent?.includes("Bob"));
  fireEvent.click(bob?.querySelector("button") as HTMLElement);

  expect(await screen.findByTestId("sing-view")).toHaveAttribute(
    "data-score",
    "4",
  );
});

test("the head row's scores open their sings too", async () => {
  renderScores();
  const panel = await openSessions();
  fireEvent.click(within(panel).getByText("All my scores"));
  await waitFor(() => expect(listAllScores).toHaveBeenCalled());
  await screen.findAllByTestId("score-group");
  choose("Group", "none");

  const newYear = await waitFor(() => {
    const row = screen
      .getAllByTestId("score-group")
      .find((entry) => entry.textContent?.includes("7000"));
    expect(row).toBeDefined();
    return row as HTMLElement;
  });
  fireEvent.click(newYear);
  expect(await screen.findByTestId("sing-view")).toHaveAttribute(
    "data-sing",
    "sing-newyear",
  );
});

test("renaming a session patches it and shows the new name", async () => {
  renameSession.mockResolvedValue({
    data: { ...tonight, name: "Yannis' birthday" },
  });
  renderScores();

  fireEvent.click(await screen.findByRole("button", { name: "Rename party" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Party name" }), {
    target: { value: "Yannis' birthday" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() =>
    expect(renameSession.mock.calls[0][0]).toMatchObject({
      path: { session_id: "session-new" },
      body: { name: "Yannis' birthday" },
    }),
  );
  expect(
    await screen.findByRole("button", { name: "Party: Yannis' birthday" }),
  ).toBeInTheDocument();
});

test("clearing the name sends null, not an empty string", async () => {
  renameSession.mockResolvedValue({ data: { ...lastYear, name: null } });
  renderScores();

  const panel = await openSessions();
  fireEvent.click(within(panel).getByText("New Year 2025"));
  fireEvent.click(screen.getByRole("button", { name: "Rename party" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Party name" }), {
    target: { value: "  " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Save" }));

  await waitFor(() =>
    expect(renameSession.mock.calls[0][0].body).toEqual({ name: null }),
  );
});

test("a session change drops an open rename draft instead of moving it", async () => {
  renderScores();

  fireEvent.click(await screen.findByRole("button", { name: "Rename party" }));
  fireEvent.change(screen.getByRole("textbox", { name: "Party name" }), {
    target: { value: "Yannis' birthday" },
  });
  // While renaming, the input takes the picker button's place in the row…
  expect(
    screen.queryByRole("button", { name: /^Party/ }),
  ).not.toBeInTheDocument();

  // …so the session changes under the form: a websocket refresh reorders the
  // list and another session becomes the default selection.
  listSessions.mockResolvedValue(sessionList([lastYear, tonight]));
  FakeSocket.deliver({ event: "scores.recorded", sing_id: "sing-5" });

  // Otherwise Save would rename the other session with this session's name.
  await waitFor(() =>
    expect(
      screen.queryByRole("textbox", { name: "Party name" }),
    ).not.toBeInTheDocument(),
  );
  expect(
    screen.getByRole("button", { name: "Rename party" }),
  ).toBeInTheDocument();
});

test("a role without stats.view gets an explanation, not a chart", async () => {
  getMe.mockResolvedValue(meResponse(["songs.view"]));
  renderScores();

  expect(await screen.findByText(/not open to you\./i)).toBeInTheDocument();
  expect(listSessions).not.toHaveBeenCalled();
});

test("a finished song refreshes the session list and its scores", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  const scoreCalls = listSessionScores.mock.calls.length;
  const sessionCalls = listSessions.mock.calls.length;

  FakeSocket.deliver({
    event: "scores.recorded",
    sing_id: "sing-5",
    scores: [],
  });

  await waitFor(() => {
    expect(listSessionScores.mock.calls.length).toBeGreaterThan(scoreCalls);
    expect(listSessions.mock.calls.length).toBeGreaterThan(sessionCalls);
  });
});

test("a failed score request says so instead of claiming nobody sang", async () => {
  listSessionScores.mockRejectedValue({ detail: "boom" });
  renderScores();

  const alert = await screen.findByRole("alert");
  // One party or every party at once: the bar above says which, so the line
  // fits both rather than claiming a session that may not be one.
  expect(alert).toHaveTextContent("Could not load the scores.");
  // The empty state would be a lie here: the session may be full of scores.
  expect(
    screen.queryByRole("heading", { name: "No scores yet" }),
  ).not.toBeInTheDocument();
});

test("a denied score request says in words what the reader may not do", async () => {
  listSessionScores.mockRejectedValue({
    detail: "missing_permission:stats.view",
  });
  renderScores();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "You may not see the scores.",
  );
});

test("the head row adds every party the reader may open into one list", async () => {
  renderScores();
  const panel = await openSessions();

  fireEvent.click(within(panel).getByText("All my scores"));

  await waitFor(() => expect(listAllScores).toHaveBeenCalled());
  // "All my scores" says nothing about what the button picks, so the hidden
  // prefix stays in front of it.
  expect(
    screen.getByRole("button", { name: "Party: All my scores" }),
  ).toBeInTheDocument();
  // Five scores over two parties, grouped by player: Alice and Bob.
  const rows = await screen.findAllByTestId("score-group");
  expect(rows.map((row) => lines(summaryOf(row))[0])).toEqual(["Alice", "Bob"]);
  // Every party at once is no party: nothing to rename, and no evening's
  // figures to head the list with.
  expect(
    screen.queryByRole("button", { name: "Rename party" }),
  ).not.toBeInTheDocument();
  expect(document.querySelector(".session-summary")).toBeNull();
});

test("the head row is All parties for a reader who holds the history right", async () => {
  getMe.mockResolvedValue(
    meResponse(["stats.view", "stats.history", "players.view"]),
  );
  renderScores();

  const panel = await openSessions();
  expect(sessionRows(panel)).toContain("All parties");
  expect(sessionRows(panel)).not.toContain("All my scores");
  // The whole history added up says so on its own line.
  expect(within(panel).getByText("2 parties · 16 scores")).toBeInTheDocument();

  // And this one names sessions itself, so it is read out as it is written.
  fireEvent.click(within(panel).getByText("All parties"));
  expect(
    await screen.findByRole("button", { name: "All parties" }),
  ).toBeInTheDocument();
});

test("a single party gets no head row — it would only repeat itself", async () => {
  listSessions.mockResolvedValue(sessionList([tonight]));
  renderScores();

  const panel = await openSessions();
  expect(sessionRows(panel)).toHaveLength(1);
  expect(screen.queryByText("All my scores")).not.toBeInTheDocument();
});

/** A party somebody kept out of the picker. Only a `stats.hide` holder is ever
 *  handed one — the backend leaves it out of everybody else's listing. */
const tucked: SessionRead = {
  ...lastYear,
  id: "session-tucked",
  name: "Tucked away",
  score_count: 3,
  hidden: true,
};

/** Ask the listing the way a `stats.hide` holder does, and answer with all of
 *  it: the panel is what decides which of the rows it draws. */
function withTuckedParty(): void {
  getMe.mockResolvedValue(
    meResponse(["stats.view", "stats.history", "stats.hide", "players.view"]),
  );
  listSessions.mockResolvedValue(sessionList([tonight, lastYear, tucked]));
}

/** The panel's header toggle, or `null` for a reader who may not use it. */
function showAllToggle(panel: HTMLElement): HTMLElement | null {
  return within(panel).queryByRole("button", { name: "Show every party" });
}

test("without stats.hide the picker has no way to show every party", async () => {
  renderScores();

  const panel = await openSessions();

  expect(showAllToggle(panel)).toBeNull();
  // And the listing was never asked for the parties that are off it.
  expect(listSessions.mock.calls[0][0]).toMatchObject({
    query: { include_hidden: false },
  });
});

test("stats.hide switches the panel to every party, off the list included", async () => {
  withTuckedParty();
  renderScores();
  const panel = await openSessions();

  // Off the list to begin with, however the backend answered.
  expect(sessionRows(panel)).toEqual([
    "All parties",
    sessionLabel(tonight),
    "New Year 2025",
  ]);
  expect(listSessions.mock.calls[0][0]).toMatchObject({
    query: { include_hidden: true },
  });

  const toggle = showAllToggle(panel);
  expect(toggle).not.toBeNull();
  expect(toggle).toHaveAttribute("aria-pressed", "false");
  expect(iconNames(toggle as HTMLElement)).toEqual(["eye-off"]);

  fireEvent.click(toggle as HTMLElement);

  expect(sessionRows(panel)).toContain("Tucked away");
  expect(showAllToggle(panel)).toHaveAttribute("aria-pressed", "true");
  expect(iconNames(showAllToggle(panel) as HTMLElement)).toEqual(["eye"]);
  // The one that is off the list says so by being quiet.
  expect(within(panel).getByText("Tucked away").className).toContain(
    "session-row-title-tucked",
  );
});

test("the eye beside a party takes it off the list and asks the listing again", async () => {
  withTuckedParty();
  setSessionHidden.mockResolvedValue({ data: { ...lastYear, hidden: true } });
  renderScores();
  const panel = await openSessions();
  fireEvent.click(showAllToggle(panel) as HTMLElement);
  const calls = listSessions.mock.calls.length;

  fireEvent.click(
    within(panel).getByRole("button", {
      name: "Hide New Year 2025 from the list",
    }),
  );

  await waitFor(() =>
    expect(setSessionHidden.mock.calls[0][0]).toMatchObject({
      path: { session_id: "session-old" },
      body: { hidden: true },
    }),
  );
  // What the default list holds changed, and so did the head row's figures.
  await waitFor(() =>
    expect(listSessions.mock.calls.length).toBeGreaterThan(calls),
  );
});

test("the eye on a party that is off the list puts it back", async () => {
  withTuckedParty();
  setSessionHidden.mockResolvedValue({ data: { ...tucked, hidden: false } });
  renderScores();
  const panel = await openSessions();
  fireEvent.click(showAllToggle(panel) as HTMLElement);

  const control = within(panel).getByRole("button", {
    name: "Hide Tucked away from the list",
  });
  expect(control).toHaveAttribute("aria-pressed", "true");
  expect(iconNames(control)).toEqual(["eye-off"]);

  fireEvent.click(control);

  await waitFor(() =>
    expect(setSessionHidden.mock.calls[0][0]).toMatchObject({
      path: { session_id: "session-tucked" },
      body: { hidden: false },
    }),
  );
});

test("the party being sung carries no eye — it is what the page is for", async () => {
  withTuckedParty();
  renderScores();
  const panel = await openSessions();

  fireEvent.click(showAllToggle(panel) as HTMLElement);

  expect(
    within(panel).queryByRole("button", {
      name: `Hide ${sessionLabel(tonight)} from the list`,
    }),
  ).toBeNull();
  // The other two are still there to be tucked away.
  expect(
    within(panel).getAllByRole("button", { name: /from the list$/ }),
  ).toHaveLength(2);
});

test("the head row counts the parties that are off the list too", async () => {
  // One row for this reader, two parties behind "All my scores": the head row
  // stands for every party they may open, and opening it opens them.
  listSessions.mockResolvedValue(
    sessionList([tonight], { session_count: 2, score_count: 16 }),
  );
  renderScores();

  const panel = await openSessions();

  expect(sessionRows(panel)).toEqual(["All my scores", sessionLabel(tonight)]);
  expect(within(panel).getByText("2 parties · 16 scores")).toBeInTheDocument();
});

test("with every party off the list the page opens on the head row", async () => {
  // The morning after a tidy-up: a reader without `stats.hide` is handed no
  // party row at all, and their whole record is still behind "All my scores".
  listSessions.mockResolvedValue(
    sessionList([], { session_count: 2, score_count: 16 }),
  );
  renderScores();

  expect(
    await screen.findByRole("button", { name: /All my scores$/ }),
  ).toBeInTheDocument();
  await waitFor(() => expect(listAllScores).toHaveBeenCalled());
  // Never the "sing a song and the results land here" line over a full record.
  expect(screen.queryByText(/Sing a song/)).not.toBeInTheDocument();
});

test("a party taken off the list elsewhere stays on the page it is open on", async () => {
  renderScores();
  const panel = await openSessions();
  fireEvent.click(within(panel).getByText("New Year 2025"));
  expect(
    await screen.findByRole("button", { name: "Party: New Year 2025" }),
  ).toBeInTheDocument();

  listSessions.mockResolvedValue(
    sessionList([tonight], { session_count: 2, score_count: 16 }),
  );
  FakeSocket.deliver({ event: "sessions.changed" });

  await waitFor(() =>
    expect(listSessions.mock.calls.length).toBeGreaterThan(1),
  );
  // Still reading last year's party: a tidy-up on another screen does not move
  // the reader off the evening they are looking at.
  expect(
    screen.getByRole("button", { name: "Party: New Year 2025" }),
  ).toBeInTheDocument();
});

test("a moderator moves a score to the singer who really sang it", async () => {
  getMe.mockResolvedValue(
    meResponse(["stats.view", "stats.moderate", "players.view"]),
  );
  renderScores();
  await screen.findAllByTestId("score-group");
  // Ungrouped, every row is one score — the rows that carry the corrections.
  choose("Group", "none");

  fireEvent.click(
    await screen.findByRole("button", { name: "Correct the score 4000" }),
  );
  // Inside the panel: the list behind it names Alice on her own rows too.
  const picker = await screen.findByRole("dialog", {
    name: "Correct this score",
  });
  fireEvent.click(within(picker).getByRole("button", { name: /Alice/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Move" }));

  await waitFor(() =>
    expect(reassignScore).toHaveBeenCalledWith(
      expect.objectContaining({
        path: { score_id: 3 },
        body: { player_id: "player-alice" },
      }),
    ),
  );
});

test("a score row carries one control, and the panel holds both repairs", async () => {
  getMe.mockResolvedValue(
    meResponse(["stats.view", "stats.moderate", "players.view"]),
  );
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "none");

  // One 40px button per row (§7), never a pencil and a trash side by side.
  const row = (
    await screen.findByRole("button", { name: "Correct the score 4000" })
  ).closest(".score-actions") as HTMLElement;
  expect(within(row).getAllByRole("button")).toHaveLength(1);
});

test("deleting a score asks first and then takes it off the record", async () => {
  getMe.mockResolvedValue(
    meResponse(["stats.view", "stats.moderate", "players.view"]),
  );
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "none");

  fireEvent.click(
    await screen.findByRole("button", { name: "Correct the score 4000" }),
  );
  const panel = await screen.findByRole("dialog", {
    name: "Correct this score",
  });
  fireEvent.click(within(panel).getByRole("button", { name: "Delete score" }));
  expect(await screen.findByText(/gone for good/i)).toBeInTheDocument();
  fireEvent.click(
    within(
      screen.getByRole("dialog", { name: "Delete this score?" }),
    ).getByRole("button", { name: "Delete" }),
  );

  await waitFor(() =>
    expect(deleteScore).toHaveBeenCalledWith(
      expect.objectContaining({ path: { score_id: 3 } }),
    ),
  );
  // The row the panel belonged to is leaving the list, so both layers go with
  // it rather than standing over a score that is no longer there.
  await waitFor(() =>
    expect(
      screen.queryByRole("dialog", { name: "Correct this score" }),
    ).toBeNull(),
  );
  expect(
    screen.queryByRole("dialog", { name: "Delete this score?" }),
  ).toBeNull();
});

test("a refused deletion says so inside the panel it started in", async () => {
  getMe.mockResolvedValue(
    meResponse(["stats.view", "stats.moderate", "players.view"]),
  );
  deleteScore.mockRejectedValue({ detail: "boom" });
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "none");

  fireEvent.click(
    await screen.findByRole("button", { name: "Correct the score 4000" }),
  );
  const panel = await screen.findByRole("dialog", {
    name: "Correct this score",
  });
  fireEvent.click(within(panel).getByRole("button", { name: "Delete score" }));
  fireEvent.click(
    within(
      screen.getByRole("dialog", { name: "Delete this score?" }),
    ).getByRole("button", { name: "Delete" }),
  );

  // The confirmation goes, the panel stays, and the message lands where the
  // reader can act on it: there is no other surface left to say it on.
  expect(await within(panel).findByRole("alert")).toHaveTextContent(
    "Could not delete that score.",
  );
  expect(
    screen.queryByRole("dialog", { name: "Delete this score?" }),
  ).toBeNull();
  expect(
    within(panel).getByRole("button", { name: "Delete score" }),
  ).toBeEnabled();
});

test("backing out of the deletion comes back to the players", async () => {
  getMe.mockResolvedValue(
    meResponse(["stats.view", "stats.moderate", "players.view"]),
  );
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "none");

  fireEvent.click(
    await screen.findByRole("button", { name: "Correct the score 4000" }),
  );
  const panel = await screen.findByRole("dialog", {
    name: "Correct this score",
  });
  fireEvent.click(within(panel).getByRole("button", { name: "Delete score" }));
  fireEvent.click(
    within(
      screen.getByRole("dialog", { name: "Delete this score?" }),
    ).getByRole("button", { name: "Cancel" }),
  );

  expect(deleteScore).not.toHaveBeenCalled();
  // The confirmation stood over the panel, so cancelling leaves it standing.
  expect(
    screen.getByRole("dialog", { name: "Correct this score" }),
  ).toBeInTheDocument();
});

test("without stats.moderate a score row carries no corrections", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");

  choose("Group", "none");

  expect(await screen.findAllByTestId("score-group")).not.toHaveLength(0);
  expect(
    screen.queryByRole("button", { name: /Correct the score/ }),
  ).not.toBeInTheDocument();
  expect(document.querySelector(".score-actions")).toBeNull();
});

/** The controls on the session bar, in order, by their accessible names. */
function barControls(): string[] {
  const bar = document.querySelector(".scores-session") as HTMLElement;
  return within(bar)
    .getAllByRole("button")
    .map((button) => button.getAttribute("aria-label") ?? "picker");
}

test("a party with scores carries Share this party last on its bar", async () => {
  renderScores();
  const share = await screen.findByRole("button", {
    name: "Share this party",
  });
  expect(share).toHaveClass("icon-button", "icon-button-bordered");
  expect(barControls()).toEqual(["picker", "Rename party", "Share this party"]);

  fireEvent.click(share);
  const panel = screen.getByTestId("share-panel");
  expect(panel).toHaveAttribute("data-kind", "party");
  expect(panel).toHaveAttribute("data-session", "session-new");
  // Exactly the scores the page showed.
  expect(panel).toHaveAttribute("data-scores", "1,2,3,4");

  fireEvent.click(
    screen.getByRole("button", { name: "Close the share panel" }),
  );
  expect(screen.queryByTestId("share-panel")).toBeNull();
});

test("sharing a party takes no right beyond reading its scores", async () => {
  getMe.mockResolvedValue(meResponse(["stats.view"]));
  renderScores();
  expect(
    await screen.findByRole("button", { name: "Share this party" }),
  ).toBeInTheDocument();
  // Nothing else is on the bar for a reader who may only read.
  expect(barControls()).toEqual(["picker", "Share this party"]);
});

test("the head row is no evening, so it has no party to share", async () => {
  renderScores();
  const panel = await openSessions();
  // Never in the picker's header either: that holds the show-all eye alone.
  expect(
    within(panel).queryByRole("button", { name: "Share this party" }),
  ).toBeNull();
  fireEvent.click(within(panel).getByText("All my scores"));
  await waitFor(() => expect(listAllScores).toHaveBeenCalled());
  await screen.findAllByTestId("score-group");
  expect(
    screen.queryByRole("button", { name: "Share this party" }),
  ).not.toBeInTheDocument();
});

test("the rename form carries no share", async () => {
  renderScores();
  await screen.findByRole("button", { name: "Share this party" });
  fireEvent.click(screen.getByRole("button", { name: "Rename party" }));
  expect(screen.getByLabelText("Party name")).toBeInTheDocument();
  expect(
    screen.queryByRole("button", { name: "Share this party" }),
  ).not.toBeInTheDocument();
});

test("a party without a score has nothing to put on a card", async () => {
  listSessionScores.mockResolvedValue({ data: { scores: [] } });
  renderScores();
  await screen.findByText(/songs started so far, none scored/);
  expect(
    screen.queryByRole("button", { name: "Share this party" }),
  ).not.toBeInTheDocument();
});

test("no group carries Share a score: a score is shared from its sing", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  expect(
    screen.queryByRole("button", { name: "Share a score", hidden: true }),
  ).not.toBeInTheDocument();
  choose("Group", "none");
  expect(await screen.findAllByTestId("score-group")).toHaveLength(4);
  expect(
    screen.queryByRole("button", { name: "Share a score", hidden: true }),
  ).not.toBeInTheDocument();
});

test("an open player group's head line ends in Share stats, a card of that singer at this party", async () => {
  renderScores();
  const groups = await screen.findAllByTestId("score-group");
  // One per player group, at the far end of the overview's head line — never
  // a line of its own between the numbers and the scores.
  for (const group of groups) {
    const head = group.querySelector(".score-overview-head") as HTMLElement;
    expect(head).toHaveClass("score-overview-head-action");
    expect(head.closest(".score-overview")?.nextElementSibling).toHaveClass(
      "score-group-scores",
    );
    const button = within(head).getByRole("button", {
      name: "Share stats",
      hidden: true,
    });
    expect(head.lastElementChild).toBe(button);
    // The glyph alone, the gear's weight: no fill, no word beside it.
    expect(button).toHaveClass("icon-button");
    expect(button).not.toHaveClass("button");
    expect(button).toHaveAttribute("title", "Share stats");
    expect(button.textContent).toBe("");
    expect(iconNames(button)).toEqual(["share"]);
  }
  const alice = groups.find((group) => lines(group)[0] === "Alice")!;
  fireEvent.click(
    within(alice).getByRole("button", { name: "Share stats", hidden: true }),
  );
  const panel = screen.getByTestId("share-panel");
  expect(panel).toHaveAttribute("data-kind", "player");
  expect(panel).toHaveAttribute("data-session", "session-new");
  // That singer's scores exactly as their group holds them, best first.
  expect(panel).toHaveAttribute("data-scores", "2,1");
});

test("on the head row Share stats hands over every party's scores and no party", async () => {
  renderScores();
  const picker = await openSessions();
  fireEvent.click(within(picker).getByText("All my scores"));
  await waitFor(() => expect(listAllScores).toHaveBeenCalled());
  const groups = await screen.findAllByTestId("score-group");
  const alice = groups.find((group) => lines(group)[0] === "Alice")!;
  fireEvent.click(
    within(alice).getByRole("button", { name: "Share stats", hidden: true }),
  );
  const panel = screen.getByTestId("share-panel");
  expect(panel).toHaveAttribute("data-kind", "player");
  expect(panel).toHaveAttribute("data-session", "none");
  expect(panel).toHaveAttribute("data-scores", "2,1,9");
});

test("a song group and an ungrouped row carry no Share stats", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  choose("Group", "song");
  const songs = await screen.findAllByTestId("score-group");
  expect(groupLabels()).toEqual(
    expect.arrayContaining(["Bohemian Rhapsody", "Wonderwall"]),
  );
  for (const group of songs) {
    expect(group.querySelector(".score-group-share")).toBeNull();
    // The head line is the counts alone, at its own height.
    expect(group.querySelector(".score-overview-head-action")).toBeNull();
  }
  choose("Group", "none");
  await screen.findAllByTestId("score-group");
  expect(
    screen.queryByRole("button", { name: "Share stats", hidden: true }),
  ).not.toBeInTheDocument();
});

test("a player group no design can draw carries no Share stats", async () => {
  // Alice once, Bob three times on one song: neither has four scores or two
  // songs, so either panel would be dimmed slots and no button.
  listSessionScores.mockResolvedValue({
    data: {
      scores: [
        tonightScores[0],
        score(3, "Bob", 4000, bohemian, "sing-bohemian"),
        score(5, "Bob", 5000, bohemian, "sing-bohemian-2"),
        score(6, "Bob", 6000, bohemian, "sing-bohemian-3"),
      ],
    },
  });
  renderScores();
  const groups = await screen.findAllByTestId("score-group");
  expect(groups).toHaveLength(2);
  for (const group of groups) {
    expect(group.querySelector(".score-group-share")).toBeNull();
    expect(group.querySelector(".score-overview-head-action")).toBeNull();
    // The scores are still there to open, and the one-score tile opens on
    // its single row.
    expect(group.querySelector(".score-group-scores")).not.toBeNull();
  }
  expect(
    screen.queryByRole("button", { name: "Share stats", hidden: true }),
  ).not.toBeInTheDocument();
});

test("the moderator's pencil opens its panel and never the sing view", async () => {
  getMe.mockResolvedValue(
    meResponse(["stats.view", "stats.moderate", "players.view"]),
  );
  renderScores();
  await screen.findAllByTestId("score-group");

  // Inside an open group: the pencil stands beside the row's button.
  const pencils = await screen.findAllByRole("button", {
    name: "Correct the score 4000",
  });
  const pencil = pencils[0];
  const row = pencil.closest("[data-testid='score-row']") as HTMLElement;
  expect(row.querySelector("button.score-entry-button")).not.toBeNull();
  expect(pencil.closest("button.score-entry-button, .score-entry")).toBeNull();
  fireEvent.click(pencil);
  expect(
    await screen.findByRole("dialog", { name: "Correct this score" }),
  ).toBeInTheDocument();
  expect(screen.queryByTestId("sing-view")).toBeNull();

  // And ungrouped, where the whole row is the button.
  fireEvent.keyDown(document, { key: "Escape" });
  choose("Group", "none");
  fireEvent.click(
    await screen.findByRole("button", { name: "Correct the score 6000" }),
  );
  expect(
    await screen.findByRole("dialog", { name: "Correct this score" }),
  ).toBeInTheDocument();
  expect(screen.queryByTestId("sing-view")).toBeNull();
});

test("a moved score reaches the other screens in the room", async () => {
  renderScores();
  await screen.findAllByTestId("score-group");
  const scoreCalls = listSessionScores.mock.calls.length;

  FakeSocket.deliver({ event: "scores.changed", sing_id: "sing-bohemian" });

  await waitFor(() =>
    expect(listSessionScores.mock.calls.length).toBeGreaterThan(scoreCalls),
  );
});

test("parties that could not be loaded are an error, never an empty record", async () => {
  listSessions.mockRejectedValue(new TypeError("Failed to fetch"));
  renderScores();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load the parties.",
  );
  expect(screen.queryByText("No scores yet")).not.toBeInTheDocument();
});
