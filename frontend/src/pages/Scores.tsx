import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import type {
  ScoreWithContext,
  SessionList,
  SessionRead,
  SongRead,
} from "../api";
import {
  listAllScoresOptions,
  listAllScoresQueryKey,
  listPlayersOptions,
  listSessionScoresOptions,
  listSessionScoresQueryKey,
  listSessionsOptions,
  listSessionsQueryKey,
  renameSessionMutation,
  setSessionHiddenMutation,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import EveningTimeline from "../components/EveningTimeline";
import { Icon } from "../components/icons";
import Modal from "../components/Modal";
import ScoreGroupList from "../components/ScoreGroupList";
import ScoresEmpty from "../components/ScoresEmpty";
import ScoreStrip from "../components/ScoreStrip";
import SessionSummaryRow from "../components/SessionSummaryRow";
import ShareCardPanel, { type ShareTarget } from "../components/ShareCardPanel";
import SingView from "../components/SingView";
import SongDetails from "../components/SongDetails";
import SpreadRows from "../components/SpreadRows";
import LoadError from "../components/LoadError";
import Loading from "../components/Loading";
import { askForAccess, errorMessage } from "../errors";
import { usePageTitle } from "../hooks/usePageTitle";
import { useWingmanEvent } from "../hooks/useWingmanEvents";
import {
  allSessionsMeta,
  groupScores,
  isTucked,
  sessionLabel,
  sessionMeta,
  sortGroups,
  type Grouping,
  type Sorting,
} from "../stats";
// The picker's rows are the shape `PickerRow` draws — a title over a quiet line
// — so they wear its stylesheet rather than a second copy of it. Not the
// component: its trailing `list` mark says "already on the list", and a party
// is not something a song is on.
import "../components/PickerRow.css";
import "./Scores.css";

/** The old app's grouping choices. The select's own caption is *Group*, so no
 * option says the word again. */
const GROUPINGS: { value: Grouping; label: string }[] = [
  { value: "none", label: "Not grouped" },
  { value: "player", label: "By player" },
  { value: "song", label: "By song" },
];

/** The old app's four orders plus `chronological`, kept alphabetical by label
 * so a reader can find one in a five-option list without reading all five. */
const SORTINGS: { value: Sorting; label: string }[] = [
  { value: "alphabetically", label: "Alphabetical" },
  { value: "average", label: "Average score" },
  { value: "best", label: "Best score" },
  { value: "chronological", label: "Chronological" },
  { value: "worst", label: "Worst score" },
];

/**
 * The picker's head row: every party this reader may open, added up as one
 * list. A word and not an id — a session id is 32 hex characters, so the two
 * can never collide.
 */
export const ALL_SESSIONS = "all";

/**
 * What this reader asks the listing for. A `stats.hide` holder takes the
 * tucked-away parties along and filters them in the panel; everybody else gets
 * the default list, and the backend ignores the parameter for them anyway.
 *
 * One place, because it is also the cache key: a rename writes its answer
 * straight into the entry the page reads, and the two must be the same one.
 */
function sessionsRequest(canHide: boolean) {
  return { query: { include_hidden: canHide } };
}

/** What that head row is called for a reader who may open every party. It says
 *  what it is on its own, so the bar's hidden "Party: " prefix stays off it. */
const ALL_PARTIES = "All parties";

interface SessionRowProps {
  /**
   * Whether this is the head row — the one that is every party at once. It
   * wears the `layers` glyph in front of its name rather than the 40px square
   * an icon-led picker row leads with: a party row has no lead of its own, and
   * a square here would push one title 52px off every other one.
   */
  everything?: boolean;
  title: string;
  meta: string;
  /** Whether this is the row the page is currently showing. */
  pressed: boolean;
  /** Whether the row is one the default list leaves out — drawn quiet. */
  tucked?: boolean;
  /**
   * The eye pair, in show-all mode. Beside the row's button and never inside
   * it: a button inside a button is not a thing, and picking the party and
   * tucking it away are two different presses.
   */
  control?: ReactNode;
  onClick: () => void;
}

/** One row of the session picker: what the party was called, and what it was. */
function SessionRow({
  everything,
  title,
  meta,
  pressed,
  tucked,
  control,
  onClick,
}: SessionRowProps) {
  return (
    <li className="session-row-line">
      <button
        type="button"
        className="picker-row session-row"
        aria-pressed={pressed}
        onClick={onClick}
      >
        <span className="picker-row-text">
          <span
            className={
              tucked === true
                ? "picker-row-title session-row-title-tucked"
                : "picker-row-title"
            }
            title={title}
          >
            {everything === true && (
              <Icon name="layers" className="session-row-glyph" />
            )}
            {title}
          </span>
          <span className="picker-row-meta">{meta}</span>
        </span>
      </button>
      {control}
    </li>
  );
}

interface SessionBarProps {
  /** The party being shown, or `null` while the head row is selected. */
  session: SessionRead | null;
  /** What the picker stands on: a session id, or `ALL_SESSIONS`. */
  selected: string;
  /** Every party this reader may open — the tucked-away ones included, for a
   *  reader who holds `stats.hide`. The picker decides which of them it draws. */
  sessions: SessionRead[];
  /** The head row's wording, or `null` when there is no head row to draw. */
  metaLabel: string | null;
  /** What the head row's line says: every party this reader may open added up,
   *  tucked-away ones and all, because opening it opens them. */
  metaLine: string;
  onSelect: (id: string) => void;
  canManage: boolean;
  /** Whether this reader may keep a party out of the list (`stats.hide`). */
  canHide: boolean;
  /**
   * Opens the share panel for the party shown, or `null` where there is none
   * to share: the head row is every party at once and a card is one evening,
   * and a party with no score has nothing to put on one. No capability of its
   * own — whoever may open the party's scores may share them (share-cards.md
   * §1).
   */
  onShare: (() => void) | null;
}

/** The session bar, with an inline rename for whoever may manage stats. While
 * renaming, the input takes the picker button's place in the same row. */
function SessionBar({
  session,
  selected,
  sessions,
  metaLabel,
  metaLine,
  onSelect,
  canManage,
  canHide,
  onShare,
}: SessionBarProps) {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<string | null>(null);
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Whether the panel is showing every party or only the ones on the list.
  // Held out here rather than inside the panel, so a host who tucked three
  // parties away and closed the panel finds it as they left it.
  const [showAll, setShowAll] = useState(false);
  // The bar stays mounted across a change of party — a remount would hand the
  // picker's focus back to a button that is no longer in the document, and a
  // keyboard reader would land on `document.body` and re-tab from the top of
  // the page. So what belongs to *this* party is dropped by hand instead: an
  // open rename draft must never be carried to another party and saved there,
  // and a failure of the party just left is not this one's.
  const [shown, setShown] = useState(selected);
  if (shown !== selected) {
    setShown(selected);
    setDraft(null);
    setError(null);
  }

  const rename = useMutation({
    ...renameSessionMutation(),
    onSuccess: (updated) => {
      setDraft(null);
      // PATCH answers with the whole row, counts included — no refetch needed.
      queryClient.setQueryData<SessionList>(
        listSessionsQueryKey(sessionsRequest(canHide)),
        (old) =>
          old == null
            ? old
            : {
                ...old,
                sessions: old.sessions.map((entry) =>
                  entry.id === updated.id ? updated : entry,
                ),
              },
      );
    },
    onError: (failure) =>
      setError(errorMessage(failure, "Could not rename the party.")),
  });

  const [hideError, setHideError] = useState<string | null>(null);
  const setHidden = useMutation({
    ...setSessionHiddenMutation(),
    onSuccess: () => {
      setHideError(null);
      // Not a patch of the cached row: which parties the default list holds
      // changes with the flag, and so do the head row's figures. The refetch
      // is the same one `sessions.changed` triggers on every other screen.
      void queryClient.invalidateQueries({ queryKey: listSessionsQueryKey() });
    },
    onError: (failure) =>
      setHideError(errorMessage(failure, "Could not change the party.")),
  });

  // A refusal belongs to the panel it happened in: leaving takes it with it,
  // the way the rename form drops its own notice. `showAll` stays — that is
  // the mode this reader chose, not something that went wrong.
  const closePicker = () => {
    setHideError(null);
    setPicking(false);
  };

  // What the button stands on, and whether it needs saying what it is. The
  // hidden prefix is there for a party called "Yannis' birthday". A nameless
  // one is already called "Party 23 Aug 2026, 20:00" and the head row "All
  // parties", and "Party: Party 23 Aug 2026" is what a screen reader would
  // have to read out loud. Asked of the *source* rather than of the rendered
  // words: a party a host called "Christmas party" holds the word too, and
  // would lose the prefix that is there for exactly that case.
  const name = session === null ? (metaLabel ?? "") : sessionLabel(session);
  const namesItself =
    session === null
      ? metaLabel === ALL_PARTIES
      : session.name === null || session.name === "";

  return (
    <>
      {draft === null || session === null ? (
        <div className="scores-session">
          {/* A party is more than its name — a date, who was there, how much
              was sung — and none of that fits in an `<option>`. The button
              carries the name it stands on; the panel behind it carries the
              rest. */}
          <button
            type="button"
            className="scores-session-button"
            aria-haspopup="dialog"
            onClick={() => setPicking(true)}
          >
            {!namesItself && <span className="visually-hidden">Party: </span>}
            <span className="scores-session-name">{name}</span>
            <Icon name="chevron-right" className="scores-session-chevron" />
          </button>
          {/* Nothing to rename while the head row is selected: it is every
              party at once, not a party. */}
          {canManage && session !== null && (
            <button
              type="button"
              className="icon-button icon-button-bordered"
              aria-label="Rename party"
              onClick={() => {
                setError(null);
                setDraft(session.name ?? "");
              }}
            >
              <Icon name="pencil" />
            </button>
          )}
          {/* Last on the bar, and never in the picker's header, which holds
              the show-all eye alone (§5). */}
          {onShare !== null && (
            <button
              type="button"
              className="icon-button icon-button-bordered"
              aria-label="Share this party"
              title="Share this party"
              aria-haspopup="dialog"
              onClick={onShare}
            >
              <Icon name="share" />
            </button>
          )}
        </div>
      ) : (
        <form
          className="scores-session"
          onSubmit={(event) => {
            event.preventDefault();
            setError(null);
            rename.mutate({
              path: { session_id: session.id },
              // The backend stores an empty string verbatim; clearing means null.
              body: { name: draft.trim() === "" ? null : draft.trim() },
            });
          }}
        >
          <label>
            <span className="visually-hidden">Party name</span>
            <input
              className="text-input"
              value={draft}
              placeholder="Yannis' birthday"
              onChange={(event) => setDraft(event.target.value)}
              autoFocus
            />
          </label>
          <button
            type="submit"
            className="icon-button icon-button-bordered"
            aria-label="Save"
            disabled={rename.isPending}
          >
            <Icon name="check" />
          </button>
          <button
            type="button"
            className="icon-button icon-button-bordered"
            aria-label="Cancel"
            onClick={() => setDraft(null)}
          >
            <Icon name="close" />
          </button>
        </form>
      )}
      {error && (
        <p className="error-notice scores-session-error" role="alert">
          {error}
        </p>
      )}

      {picking && (
        <Modal
          title="Party"
          onClose={closePicker}
          headerAction={
            canHide ? (
              // The pair reads the state and not the action (ui-guidelines §3):
              // `eye-off` while the tucked-away parties are out of the list,
              // `eye` while they are in it.
              <button
                type="button"
                className="icon-button"
                aria-label="Show every party"
                aria-pressed={showAll}
                onClick={() => {
                  setHideError(null);
                  setShowAll(!showAll);
                }}
              >
                <Icon name={showAll ? "eye" : "eye-off"} />
              </button>
            ) : undefined
          }
        >
          {hideError !== null && (
            <p className="error-notice scores-picker-error" role="alert">
              {hideError}
            </p>
          )}
          <ul className="picker-list">
            {/* At the head, so "everything at once" is where the list starts
                rather than something to scroll past. Its line counts the
                tucked-away parties too, because opening it opens them. */}
            {metaLabel !== null && (
              <SessionRow
                everything
                title={metaLabel}
                meta={metaLine}
                pressed={selected === ALL_SESSIONS}
                onClick={() => {
                  onSelect(ALL_SESSIONS);
                  closePicker();
                }}
              />
            )}
            {(showAll
              ? sessions
              : sessions.filter((entry) => !isTucked(entry))
            ).map((entry) => {
              const name = sessionLabel(entry);
              return (
                <SessionRow
                  key={entry.id}
                  title={name}
                  meta={sessionMeta(entry)}
                  pressed={selected === entry.id}
                  tucked={isTucked(entry)}
                  control={
                    // Tonight's party is never hideable — the evening being
                    // sung is what this page is for — but one carrying a flag
                    // set before the room started singing into it again keeps
                    // the way back out.
                    showAll && (!entry.current || entry.hidden) ? (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Hide ${name} from the list`}
                        aria-pressed={entry.hidden}
                        disabled={setHidden.isPending}
                        onClick={() =>
                          setHidden.mutate({
                            path: { session_id: entry.id },
                            body: { hidden: !entry.hidden },
                          })
                        }
                      >
                        <Icon name={entry.hidden ? "eye-off" : "eye"} />
                      </button>
                    ) : undefined
                  }
                  onClick={() => {
                    // The choice made, the panel is done — and closing it is
                    // what gives the focus back to the button that opened it.
                    onSelect(entry.id);
                    closePicker();
                  }}
                />
              );
            })}
          </ul>
        </Modal>
      )}
    </>
  );
}

/** The chart area's views, in the order its switcher offers them. */
type SessionChart = "scores" | "evening" | "spread";

const CHART_VIEWS: { value: SessionChart; label: string }[] = [
  { value: "scores", label: "All scores" },
  { value: "evening", label: "The evening" },
  { value: "spread", label: "Spread" },
];

/** Statistics of one party: who sang what and how well it went. */
export default function Scores() {
  usePageTitle("Scores");
  const auth = useAuth();
  const queryClient = useQueryClient();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [grouping, setGrouping] = useState<Grouping>("player");
  // The old app's default order, and the one a scoreboard is read for.
  const [sorting, setSorting] = useState<Sorting>("best");
  // The chart area's view. Sticks across session changes on purpose: whoever
  // switched to the timeline is reading evenings, not one evening. It is the
  // reader's *choice*, kept while that view is not on offer (the head row has
  // no evening, ungrouped there is no spread), so it comes back the moment
  // the view does.
  const [sessionChart, setSessionChart] = useState<SessionChart>("scores");
  const [openSong, setOpenSong] = useState<SongRead | null>(null);
  // The score row whose sing is open; a score is shared from there.
  const [openScore, setOpenScore] = useState<ScoreWithContext | null>(null);
  // What the share panel is open on: the party, from the bar, or one
  // singer's stats, from their open group.
  const [sharing, setSharing] = useState<ShareTarget | null>(null);

  const canView = auth.can("stats.view");
  const canHide = auth.can("stats.hide");
  // A holder asks for every party in one go: the panel's show-all is then a
  // filter over what is already here, so a party they tuck away does not
  // vanish out from under the page they are reading.
  const sessions = useQuery({
    ...listSessionsOptions(sessionsRequest(canHide)),
    enabled: auth.loaded && canView,
  });

  // Only for the avatars: a singer without a player record — a guest, or a
  // deleted player — still gets the initial `PlayerAvatar` draws for them.
  const playerList = useQuery({
    ...listPlayersOptions(),
    enabled: auth.loaded && auth.can("players.view"),
  });
  const players = new Map(
    (playerList.data?.players ?? []).map((player) => [player.id, player]),
  );

  // Newest first from the backend, so the default selection is the first row.
  const all = sessions.data?.sessions ?? [];
  // What the page opens on, and what the picker's default list holds: a party
  // somebody tucked away is not where a reader lands.
  const listed = all.filter((entry) => !isTucked(entry));
  // The backend hands over exactly the parties this reader may open, so the
  // head row adds them all up — every party for a reader with the history
  // right, the ones they sang at for everybody else. Counted by the backend
  // rather than off this list, because it stands for `GET /stats/scores`,
  // which the tucking away does not touch. With a single party it would only
  // repeat that party, so it stays away.
  const total = sessions.data?.session_count ?? 0;
  const metaLabel =
    total < 2
      ? null
      : auth.can("stats.history")
        ? ALL_PARTIES
        : "All my scores";
  const found = all.find((entry) => entry.id === selectedId) ?? null;
  // The party the page is standing on, remembered across a listing that stops
  // holding it: somebody tucking a party away on another screen must not yank
  // a reader off the evening they are reading. It gives way the moment the
  // reader picks another row. Kept in state rather than derived, and synced
  // during render the way `SessionBar` syncs its draft.
  const [kept, setKept] = useState<SessionRead | null>(null);
  const standing =
    found ??
    (kept !== null && kept.id === selectedId ? kept : null) ??
    listed[0] ??
    all[0] ??
    null;
  // Every party at once — either because the reader picked that row, or
  // because there is no party row left to stand on: a reader whose whole
  // record was taken off the list still has a head row, and it still opens
  // every score they may read. Without this the page would answer "sing a
  // song and the results land here" over a full record.
  const meta =
    metaLabel !== null && (selectedId === ALL_SESSIONS || standing === null);
  const session = meta ? null : standing;
  if (session !== null && session !== kept) setKept(session);

  const sessionScores = useQuery({
    ...listSessionScoresOptions({ path: { session_id: session?.id ?? "" } }),
    enabled: session !== null,
  });
  const allScores = useQuery({ ...listAllScoresOptions(), enabled: meta });
  const scores = meta ? allScores : sessionScores;

  const refresh = () => {
    void queryClient.invalidateQueries({ queryKey: listSessionsQueryKey() });
    void queryClient.invalidateQueries({ queryKey: listAllScoresQueryKey() });
    if (session !== null) {
      void queryClient.invalidateQueries({
        queryKey: listSessionScoresQueryKey({
          path: { session_id: session.id },
        }),
      });
    }
  };

  // A finished song changes both the session's counts and its score list.
  useWingmanEvent("scores.recorded", refresh);
  // A moderator moved a score to another singer, or took one off the record —
  // possibly on another screen in the room.
  useWingmanEvent("scores.changed", refresh);
  // A party was named, kept out of the list, or put back. What the listing
  // holds is decided per reader, so the event carries nothing and every screen
  // asks again for itself.
  useWingmanEvent("sessions.changed", () =>
    queryClient.invalidateQueries({ queryKey: listSessionsQueryKey() }),
  );

  if (!canView) {
    return (
      <div className="scores-page">
        <h1 className="visually-hidden">Scores</h1>
        <p className="scores-notice">
          Statistics are not open to you. {askForAccess(auth.user)}
        </p>
      </div>
    );
  }

  if (sessions.isPending) return <Loading />;

  // Before the empty state, never instead of it: "No scores yet" is a lie about
  // a record nobody could fetch. A failed refetch keeps the parties it had.
  if (sessions.isError && sessions.data === undefined) {
    return (
      <div className="scores-page">
        <h1 className="visually-hidden">Scores</h1>
        <LoadError
          className="scores-load-error"
          message="Could not load the parties."
          error={sessions.error}
          onRetry={() => void sessions.refetch()}
        />
      </div>
    );
  }

  if (session === null && !meta) {
    return (
      <div className="scores-page">
        <h1 className="visually-hidden">Scores</h1>
        <ScoresEmpty>
          Sing a song and the results land here. One page per party.
        </ScoresEmpty>
      </div>
    );
  }

  const rows = scores.data?.scores ?? [];
  const groups = sortGroups(groupScores(rows, grouping), sorting);

  // What the chart area offers here. Every party at once is no evening; one
  // group's spread says nothing its single ranking row does not, and
  // ungrouped the strip already is every score.
  const views = CHART_VIEWS.filter(
    ({ value }) =>
      (value !== "evening" || !meta) &&
      (value !== "spread" || (grouping !== "none" && groups.length >= 2)),
  );
  // The choice as drawn: the strip while the chosen view is not on offer,
  // the choice itself left alone so it returns with its view.
  const drawn = views.some(({ value }) => value === sessionChart)
    ? sessionChart
    : "scores";
  const chartKey = session?.id ?? ALL_SESSIONS;

  // A time order says nothing about a *singer* — a player is not an event, and
  // "who sang first" is not a property of a person — so grouped by player the
  // option leaves the list rather than sitting there meaning nothing.
  const sortings = SORTINGS.filter(
    (option) => option.value !== "chronological" || grouping !== "player",
  );

  // Two quiet selects on one line: the reader sets these once an evening, so
  // they get a row, not the two blocks of radios that used to own the first
  // screen. The `<label>` wraps its select, which is what names it.
  const controls = (
    <div className="scores-controls">
      <label className="scores-control">
        <span className="scores-control-label">Group</span>
        <select
          className="text-input text-input-quiet"
          value={grouping}
          onChange={(event) => {
            const next = event.target.value as Grouping;
            setGrouping(next);
            // The order that is about to leave the list has to be *replaced*,
            // not merely hidden: a `<select>` whose value matches no option of
            // its own draws blank.
            if (next === "player" && sorting === "chronological")
              setSorting("best");
          }}
        >
          {GROUPINGS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
      <label className="scores-control">
        <span className="scores-control-label">Sort</span>
        <select
          className="text-input text-input-quiet"
          value={sorting}
          onChange={(event) => setSorting(event.target.value as Sorting)}
        >
          {sortings.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
      </label>
    </div>
  );

  return (
    <div className="scores-page page-foot">
      {/* The bottom nav already names the page; the heading stays for the
          document outline and for screen readers. */}
      <h1 className="visually-hidden">Scores</h1>

      <SessionBar
        session={session}
        selected={session?.id ?? ALL_SESSIONS}
        sessions={all}
        metaLabel={metaLabel}
        metaLine={allSessionsMeta(total, sessions.data?.score_count ?? 0)}
        onSelect={setSelectedId}
        canManage={auth.can("stats.manage")}
        canHide={canHide}
        onShare={
          session !== null && scores.isSuccess && rows.length > 0
            ? () => setSharing({ kind: "party", session, scores: rows })
            : null
        }
      />

      {scores.isPending ? (
        <Loading />
      ) : scores.isError ? (
        /* Before the empty state, never instead of it: a failed request also
           leaves `rows` empty, and "Sing a song" is a lie about a session that
           may be full of scores nobody could fetch. One party or every party at
           once — the bar right above says which, so the line does not. */
        <LoadError
          className="scores-session-error"
          message="Could not load the scores."
          error={scores.error}
          onRetry={() => void scores.refetch()}
        />
      ) : groups.length === 0 ? (
        <ScoresEmpty>
          {/* `sing_count` counts songs *started*, which is exactly the right
              number here: every one of them ended without a score. */}
          {session !== null && session.sing_count > 0
            ? `${session.sing_count} songs started so far, none scored. ` +
              "Ultrastar Deluxe reports a score when a song runs to the end."
            : "Pick a song, sing it, and the ranking builds itself."}
        </ScoresEmpty>
      ) : (
        <>
          {/* Every party at once is no party: it has no date to head, and the
              figures of the row below are one evening's. */}
          {session !== null && (
            <SessionSummaryRow session={session} scores={rows} />
          )}

          {/* Above the chart and the ranking, the two things they rebuild:
              the grouping decides whether there is a spread to show at all. */}
          {controls}

          {/* One chart area, flat on the page, behind one switcher: every
              score on one strip, the evening read forwards, or the spread per
              group. A single score is its own headline; the area waits for a
              second one. */}
          {rows.length >= 2 && (
            <div className="scores-chart">
              {views.length === 1 ? (
                // Nothing to switch between: the one view's name, quietly.
                <h2 className="scores-chart-title">{views[0].label}</h2>
              ) : (
                <fieldset className="scores-chart-switch">
                  <legend className="visually-hidden">Party chart</legend>
                  {views.map(({ value, label }) => (
                    <label key={value} className="scores-chart-tab">
                      <input
                        type="radio"
                        name="session-chart"
                        value={value}
                        className="visually-hidden"
                        checked={drawn === value}
                        onChange={() => setSessionChart(value)}
                      />
                      <span className="scores-chart-tab-text">{label}</span>
                    </label>
                  ))}
                </fieldset>
              )}
              {/* Keyed on what they draw, so a tip left open on one party,
                  grouping or order never floats over the next one's marks. */}
              {drawn === "evening" ? (
                <EveningTimeline
                  key={chartKey}
                  scores={rows}
                  label="The party's scores over the evening"
                />
              ) : drawn === "spread" && grouping !== "none" ? (
                <SpreadRows
                  key={`${chartKey}:${grouping}:${sorting}`}
                  groups={groups}
                  grouping={grouping}
                  label={`Score spread per ${grouping}`}
                  dated={meta}
                />
              ) : (
                <ScoreStrip
                  key={chartKey}
                  scores={rows}
                  label={
                    meta
                      ? "Every score, all parties"
                      : "Every score of the party"
                  }
                  dated={meta}
                />
              )}
            </div>
          )}

          <ScoreGroupList
            groups={groups}
            grouping={grouping}
            sorting={sorting}
            players={players}
            onOpenSong={setOpenSong}
            onOpenScore={setOpenScore}
            canModerate={auth.can("stats.moderate")}
            onModerated={refresh}
            /* A singer's stats at this party, or over every party the head
               row holds — the card says *All parties* there. */
            onShareStats={(group) =>
              setSharing({ kind: "player", scores: group.scores, session })
            }
          />
        </>
      )}

      {openSong !== null && (
        <SongDetails song={openSong} onClose={() => setOpenSong(null)} />
      )}

      {openScore !== null && (
        <SingView score={openScore} onClose={() => setOpenScore(null)} />
      )}

      {sharing !== null && (
        <ShareCardPanel
          target={sharing}
          players={players}
          onClose={() => setSharing(null)}
        />
      )}
    </div>
  );
}
