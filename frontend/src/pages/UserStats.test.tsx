import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type { ScoreWithContext, SongRead } from "../api";
import { chartTheme } from "../chartTheme";
import { shortDate, shortTime } from "../duration";
import { AS, meResponse, userRead } from "../test/auth";
import { iconNames } from "../test/icons";
import UserStats from "./UserStats";

const { getMe, listPlayerScores, listPlayers } = vi.hoisted(() => ({
  getMe: vi.fn(),
  listPlayerScores: vi.fn(),
  listPlayers: vi.fn(),
}));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  getMe,
  listPlayerScores,
  listPlayers,
}));

vi.mock("../components/SongDetails", () => ({
  default: ({ song }: { song: SongRead }) => (
    <div data-testid="song-details">{song.title}</div>
  ),
}));

// Tested where it lives; here, what opens it and what it is handed.
vi.mock("../components/ShareCardPanel", () => ({
  default: ({
    target,
    players,
    onClose,
  }: {
    target: { kind: string; scores: ScoreWithContext[]; session: unknown };
    players: Map<string, unknown>;
    onClose: () => void;
  }) => (
    <div
      data-testid="share-panel"
      data-kind={target.kind}
      data-scores={target.scores.map((entry) => entry.id).join(",")}
      data-session={target.session === null ? "none" : "some"}
      data-players={[...players.keys()].join(",")}
    >
      <button type="button" onClick={onClose}>
        Close the share panel
      </button>
    </div>
  ),
}));

// Tested where it lives; here, which run opens it.
vi.mock("../components/SingView", () => ({
  default: ({ score }: { score: ScoreWithContext }) => (
    <div
      data-testid="sing-view"
      data-score={score.id}
      data-sing={score.sing_id}
    />
  ),
}));

const CAPABILITIES = ["songs.view", "players.view", "stats.view"];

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
  value: number,
  songRead: SongRead,
  singId: string,
): ScoreWithContext {
  return {
    id,
    sing_id: singId,
    player_id: "aaa",
    player_name: "Alice",
    score: value,
    difficulty: 1,
    placement: null,
    field_size: null,
    recorded_at: "2026-08-23T20:00:00Z",
    song: songRead,
    sing_started_at: "2026-08-23T19:55:00Z",
  };
}

const bohemian = song("usdb:1", "Queen", "Bohemian Rhapsody");
const wonderwall = song("usdb:2", "Oasis", "Wonderwall");

// Two songs, two runs each: Bohemian peaks higher, Wonderwall is the steadier
// of the two — enough for the four orders to disagree with each other.
const HISTORY = [
  score(1, 9500, bohemian, "sing-1"),
  score(2, 3000, bohemian, "sing-2"),
  score(3, 8000, wonderwall, "sing-3"),
  score(4, 7000, wonderwall, "sing-4"),
];

/** A logged-in account that owns player `aaa`. */
function loggedIn(
  capabilities = CAPABILITIES,
  playerId: string | null = "aaa",
) {
  getMe.mockResolvedValue(
    meResponse(capabilities, {
      user: userRead({ username: "Alice", player_id: playerId }),
      ...AS.user,
    }),
  );
}

function renderStats() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    // The router carries the back arrow and the empty state's link.
    <MemoryRouter initialEntries={["/user/stats"]}>
      <QueryClientProvider client={client}>
        <UserStats />
      </QueryClientProvider>
    </MemoryRouter>,
  );
}

/** The group rows in the order the page put them. */
function groupLabels(): (string | null)[] {
  return screen
    .getAllByTestId("score-group")
    .map((row) => row.querySelector(".score-group-label")?.textContent ?? null);
}

beforeEach(() => {
  vi.resetAllMocks();
  loggedIn();
  listPlayerScores.mockResolvedValue({ data: { scores: HISTORY } });
  listPlayers.mockResolvedValue({
    data: {
      players: [
        { id: "aaa", name: "Alice", registered: true, has_avatar: false },
      ],
    },
  });
});

test("the account's whole history is grouped by song, best first", async () => {
  renderStats();

  expect(
    await screen.findByRole("heading", { name: "Your scores" }),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Back" })).toHaveAttribute(
    "href",
    "/user",
  );
  await waitFor(() =>
    expect(listPlayerScores.mock.calls[0][0].path).toEqual({
      player_id: "aaa",
    }),
  );

  // One row per song, not per score, and the strongest song leads. The row is
  // headed by the title alone — the artist is the line under it, as in every
  // other song list.
  await waitFor(() =>
    expect(groupLabels()).toEqual(["Bohemian Rhapsody", "Wonderwall"]),
  );
  // A score is shared from its sing, never from a group.
  expect(
    screen.queryByRole("button", { name: "Share a score", hidden: true }),
  ).not.toBeInTheDocument();
});

test("the one control is a quiet Sort select — this page never groups", async () => {
  renderStats();

  const sort = await screen.findByLabelText("Sort");
  expect(sort).toHaveClass("text-input-quiet");
  expect(sort).toHaveValue("best");
  expect(
    within(sort)
      .getAllByRole("option")
      .map((option) => option.textContent),
  ).toEqual(["Alphabetical", "Average score", "Best score", "Worst score"]);
  // Grouping is fixed: one singer grouped by player would be a single row.
  expect(screen.queryByLabelText("Group")).not.toBeInTheDocument();
});

test("sorting reorders the songs without touching the grouping", async () => {
  renderStats();
  await waitFor(() => expect(groupLabels()).toHaveLength(2));

  // Bohemian has the single best run; Wonderwall is the steadier song, so it
  // takes the lead the moment the average decides the order.
  fireEvent.change(screen.getByLabelText("Sort"), {
    target: { value: "average" },
  });
  await waitFor(() => expect(groupLabels()[0]).toBe("Wonderwall"));

  // "Worst score" sorts the other way round — the biggest flop leads.
  fireEvent.change(screen.getByLabelText("Sort"), {
    target: { value: "worst" },
  });
  await waitFor(() => expect(groupLabels()[0]).toBe("Bohemian Rhapsody"));

  // Still two songs, never four scores: the grouping is not a control here.
  expect(screen.queryAllByTestId("score-group")).toHaveLength(2);
});

test("the whole record is one strip of every score, the best in gold", async () => {
  renderStats();

  expect(
    await screen.findByRole("img", { name: "Every score you ever got" }),
  ).toBeInTheDocument();
  expect(
    screen.getByRole("heading", { name: "All scores" }),
  ).toBeInTheDocument();
  // Every score, not every song: four runs over two songs are four dots, and
  // exactly one of them — the 9500 — is the record's best.
  const dots = screen.getAllByTestId("strip-dot");
  expect(dots).toHaveLength(4);
  expect(
    dots.filter((dot) => dot.getAttribute("fill") === chartTheme.gold),
  ).toHaveLength(1);
  // The line over the strip gives the best as the bare number: every score
  // here is the reader's own, so their name beside their best would be the
  // same word this page never prints anywhere else.
  const figures = document.querySelector(".score-strip-figures") as HTMLElement;
  expect(figures.textContent).toBe("Median 7500 · Best 9500");
  expect(figures.querySelector(".score-strip-best")).toHaveTextContent("9500");
  // Flat like the Scores page's chart area, under the same quiet title.
  expect(figures.closest(".scores-chart")).not.toBeNull();
});

test("one song sung twice is still a picture", async () => {
  listPlayerScores.mockResolvedValue({
    data: {
      scores: [
        score(1, 9500, bohemian, "sing-1"),
        score(2, 3000, bohemian, "sing-2"),
      ],
    },
  });
  renderStats();

  // The strip counts scores, not songs: a single song's two runs say something
  // a spread of one row never could.
  await waitFor(() => expect(groupLabels()).toHaveLength(1));
  expect(
    screen.getByRole("img", { name: "Every score you ever got" }),
  ).toBeInTheDocument();
  expect(screen.getAllByTestId("strip-dot")).toHaveLength(2);
});

test("a single score gets the list alone", async () => {
  listPlayerScores.mockResolvedValue({
    data: { scores: [score(1, 9500, bohemian, "sing-1")] },
  });
  renderStats();

  await waitFor(() => expect(groupLabels()).toHaveLength(1));
  expect(
    screen.queryByRole("img", { name: "Every score you ever got" }),
  ).not.toBeInTheDocument();
});

test("a singer without a single score is asked to sing, not shown an empty list", async () => {
  listPlayerScores.mockResolvedValue({ data: { scores: [] } });
  renderStats();

  expect(
    await screen.findByText(
      "Sing a song and your whole record builds up here.",
    ),
  ).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Browse songs" })).toHaveAttribute(
    "href",
    "/songs",
  );
  expect(screen.queryByLabelText("Sort")).not.toBeInTheDocument();
});

test("a role without stats.view is told so and asks for nothing", async () => {
  loggedIn(CAPABILITIES.filter((name) => name !== "stats.view"));
  renderStats();

  expect(
    await screen.findByText(/Statistics are not open to you\./),
  ).toBeInTheDocument();
  expect(listPlayerScores).not.toHaveBeenCalled();
});

test("an account without a player has nothing to total up", async () => {
  loggedIn(CAPABILITIES, null);
  renderStats();

  expect(
    await screen.findByText(/not linked to a player yet/),
  ).toBeInTheDocument();
  expect(listPlayerScores).not.toHaveBeenCalled();
});

test("nothing in the list repeats the one singer it is about", async () => {
  renderStats();
  await waitFor(() => expect(groupLabels()).toHaveLength(2));

  // Under a song the panel's best and worst name the singer who managed them —
  // but here every score is the reader's own, so the name would be the same
  // word twice. The numbers themselves stay.
  fireEvent.click(screen.getByText("Bohemian Rhapsody"));
  const panel = document.querySelector(".score-group-panel") as HTMLElement;
  expect(panel).not.toHaveTextContent("Alice");
  expect(panel).toHaveTextContent("9500");
  expect(panel).toHaveTextContent("3000");
  // And no Songs in the head line: every row of this list is one song, so it
  // would read "1 song" on every one of them. No Share stats either: this page
  // shares from its header.
  const head = panel.querySelector(".score-overview-head") as HTMLElement;
  expect(head.textContent).toMatch(/^\d+ sings?$/);
  expect(head).not.toHaveClass("score-overview-head-action");
});

test("a score is dated, not just clocked: this list spans parties", async () => {
  renderStats();

  fireEvent.click(await screen.findByText("Bohemian Rhapsody"));

  const rows = await screen.findAllByTestId("score-row");
  // The day, because two runs of one song can be months apart. Built the way
  // the page builds it: the rendered date is the runner's locale, not ours.
  expect(rows[0]).toHaveTextContent(shortDate("2026-08-23T20:00:00Z"));
});

test("a song sung once carries its artist, and its run one tap away", async () => {
  listPlayerScores.mockResolvedValue({
    data: { scores: [score(1, 9500, bohemian, "sing-1")] },
  });
  renderStats();

  await waitFor(() => expect(groupLabels()).toHaveLength(1));
  const row = screen.getAllByTestId("score-group")[0];
  expect(row.querySelector(".score-group-caption")).toHaveTextContent("Queen");

  // One score is its own best, worst and average, so the tile opens with no
  // overview at all — just the run behind it, which is what tells two apart.
  fireEvent.click(screen.getByText("Bohemian Rhapsody"));
  expect(document.querySelector(".score-overview")).toBeNull();
  expect(screen.getByTestId("score-row")).toHaveTextContent(
    shortDate("2026-08-23T20:00:00Z"),
  );
});

test("a visitor without an account is not shown someone else's history", async () => {
  getMe.mockResolvedValue(meResponse(CAPABILITIES));
  renderStats();

  // Nothing links a guest here; typing the URL must still land on a sentence
  // rather than on a request for a player that is not theirs. They have no
  // account at all, so nothing may say theirs is not linked to a player.
  expect(await screen.findByText(/to see your scores\./)).toHaveTextContent(
    "Log in to see your scores.",
  );
  const link = screen.getByRole("link", { name: "Log in" });
  expect(link).toHaveAttribute("href", "/user");
  // Never the browser's own violet.
  expect(link).toHaveClass("external-link");
  expect(screen.queryByText(/not linked to a player/)).toBeNull();
  expect(listPlayerScores).not.toHaveBeenCalled();
});

test("a cover opens the song modal from inside the history", async () => {
  renderStats();

  fireEvent.click(
    await screen.findByRole("button", {
      name: "Details for Bohemian Rhapsody",
    }),
  );

  expect(await screen.findByTestId("song-details")).toHaveTextContent(
    "Bohemian Rhapsody",
  );
});

test("an expanded row leads with the run, not with the reader's own name", async () => {
  renderStats();

  fireEvent.click(await screen.findByText("Bohemian Rhapsody"));
  const rows = await screen.findAllByTestId("score-row");

  // The singer is a given on this page; printing "Alice" plus her avatar once
  // per score says nothing and costs the row its whole left edge.
  expect(rows[0]).not.toHaveTextContent("Alice");
  expect(rows[0].querySelector(".player-avatar")).toBeNull();
  // What is left is when it happened and what it scored — under one song the
  // run is the only thing that tells two rows apart.
  expect(rows[0].querySelector(".score-entry-when")).toHaveTextContent(
    shortDate("2026-08-23T20:00:00Z"),
  );
  expect(rows[0]).toHaveTextContent("9500");
});

test("a run opens its sing, the song staying one tap further", async () => {
  renderStats();

  fireEvent.click(await screen.findByText("Bohemian Rhapsody"));
  const rows = await screen.findAllByTestId("score-row");
  // A button, so the keyboard reaches it; the best run of the song first.
  const run = rows[0].querySelector("button.score-entry-button") as HTMLElement;
  expect(run).not.toBeNull();
  fireEvent.click(run);

  const view = await screen.findByTestId("sing-view");
  expect(view).toHaveAttribute("data-score", "1");
  expect(view).toHaveAttribute("data-sing", "sing-1");
  expect(screen.queryByTestId("song-details")).toBeNull();
});

test("the roster is not fetched for a list of avatars nobody draws", async () => {
  renderStats();
  await waitFor(() => expect(groupLabels()).toHaveLength(2));

  expect(listPlayers).not.toHaveBeenCalled();
});

test("Share my stats trails the header and opens a card of the whole record", async () => {
  renderStats();
  const share = await screen.findByRole("button", { name: "Share my stats" });
  expect(share).toHaveClass("icon-button", "icon-button-bordered");
  expect(share.closest(".page-header")).not.toBeNull();
  expect(iconNames(share)).toEqual(["share"]);
  // Nothing about the card is asked for before it is wanted.
  expect(listPlayers).not.toHaveBeenCalled();

  fireEvent.click(share);
  const panel = await screen.findByTestId("share-panel");
  expect(panel).toHaveAttribute("data-kind", "player");
  // Every party: the card says All parties.
  expect(panel).toHaveAttribute("data-session", "none");
  expect(panel).toHaveAttribute("data-scores", "1,2,3,4");
  // The roster came first, for the reader's own picture.
  expect(listPlayers).toHaveBeenCalledTimes(1);
  expect(panel).toHaveAttribute("data-players", "aaa");

  fireEvent.click(
    screen.getByRole("button", { name: "Close the share panel" }),
  );
  expect(screen.queryByTestId("share-panel")).toBeNull();
});

test("a reader who may not list players still shares, with their initial", async () => {
  loggedIn(["songs.view", "stats.view"]);
  renderStats();
  fireEvent.click(
    await screen.findByRole("button", { name: "Share my stats" }),
  );
  const panel = await screen.findByTestId("share-panel");
  expect(panel).toHaveAttribute("data-players", "");
  expect(listPlayers).not.toHaveBeenCalled();
});

test("with no score there is no Share my stats", async () => {
  listPlayerScores.mockResolvedValue({ data: { scores: [] } });
  renderStats();
  await screen.findByText(/Sing a song and your whole record builds up here/);
  expect(
    screen.queryByRole("button", { name: "Share my stats" }),
  ).not.toBeInTheDocument();
});

test("a record no player design can draw has no Share my stats", async () => {
  // Three runs of one song: no histogram, no strip, no list of songs — the
  // panel would be three dimmed slots and no button (share-cards §9).
  listPlayerScores.mockResolvedValue({
    data: {
      scores: [
        score(1, 9500, bohemian, "sing-1"),
        score(2, 8000, bohemian, "sing-2"),
        score(3, 7000, bohemian, "sing-3"),
      ],
    },
  });
  renderStats();
  await waitFor(() => expect(groupLabels()).toHaveLength(1));
  expect(
    screen.queryByRole("button", { name: "Share my stats" }),
  ).not.toBeInTheDocument();
});

test("a record that could not be read has nothing to share", async () => {
  listPlayerScores.mockRejectedValue({ detail: "boom" });
  renderStats();
  await screen.findByRole("alert");
  expect(
    screen.queryByRole("button", { name: "Share my stats" }),
  ).not.toBeInTheDocument();
});

test("a failed history request says so instead of claiming nothing was sung", async () => {
  listPlayerScores.mockRejectedValue({ detail: "boom" });
  renderStats();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not load your scores.",
  );
  expect(
    screen.queryByRole("heading", { name: "No scores yet" }),
  ).not.toBeInTheDocument();
});

test("a run is dated by the start of its sing, as the view it opens dates it", async () => {
  listPlayerScores.mockResolvedValue({
    data: {
      scores: [
        {
          ...HISTORY[0],
          sing_started_at: "2026-08-23T19:12:00Z",
          recorded_at: "2026-08-23T19:47:00Z",
        },
      ],
    },
  });
  renderStats();

  fireEvent.click(await screen.findByText("Bohemian Rhapsody"));
  expect(
    screen.getByTestId("score-row").querySelector(".score-entry-when"),
  ).toHaveTextContent(
    `${shortDate("2026-08-23T19:12:00Z")}, ${shortTime("2026-08-23T19:12:00Z")}`,
  );
});
