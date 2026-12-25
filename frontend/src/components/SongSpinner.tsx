import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { SongRead, SpinRequest, WishRead } from "../api";
import { listSongsOptions } from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import { useFavorites } from "../hooks/useFavorites";
import { useHostSpin } from "../hooks/useHostSpin";
import { useTags } from "../hooks/useTags";
import { useWishlist } from "../hooks/useWishlist";
import {
  DEFAULT_SPIN_SCOPE,
  readSpinScope,
  SPIN_SCOPES,
  writeSpinScope,
  type SpinScope,
} from "../spinScope";
import { LOST_LINES } from "../selectionErrors";
import {
  readSpinTarget,
  SPIN_TARGETS,
  writeSpinTarget,
  type SpinTarget,
} from "../spinTarget";
import { defaultTagCriteria, passesTagCriteria } from "../tags";
import { weightedPick } from "../weightedPick";
import ConfirmModal from "./ConfirmModal";
import { Icon } from "./icons";
import LoadError from "./LoadError";
import PlayerSelection from "./PlayerSelection";
import SongCover from "./SongCover";
import SongDetails from "./SongDetails";
import SongReel, { type Spin } from "./SongReel";
import SpinButton from "./SpinButton";
import "./SongSpinner.css";

/**
 * How long this screen's *Show it* holds still after SPIN started the reel:
 * the second tap of a double tap on SPIN lands inside it and is one spin, not a
 * spin and a landing. Half a second covers the platforms' double-tap and
 * double-click windows (300–500 ms), and it is the moment the reel is visibly
 * under way — the die is up to speed within it (`SpinButton.css`) — so a
 * deliberate second press, which comes after somebody has seen the covers
 * move, still lands it.
 */
export const SHOW_IT_DELAY_MS = 500;

function pool(
  scope: SpinScope,
  songs: SongRead[],
  favorites: SongRead[],
  wishes: WishRead[],
): SongRead[] {
  if (scope === "all") return songs;
  if (scope === "favorites") return favorites;
  if (scope === "wishlist") return wishes.map((wish) => wish.song);
  // Weighted: a song wished for three times gets three tickets — for the
  // covers that fly past alone. The winner is drawn with the server's
  // `weight` (`weightedPick` in `startSpin`), which a ticket per wish is not.
  return wishes.flatMap((wish) => Array<SongRead>(wish.count).fill(wish.song));
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/**
 * What the reel can land on, in one line under the *Pick from* select. The
 * empty cases say what to do about it — an empty scope is an invitation, not a
 * shrug.
 */
function poolCaption(
  scope: SpinScope,
  songs: SongRead[],
  favorites: SongRead[],
  wishes: WishRead[],
): string {
  if (scope === "all") {
    return songs.length === 0
      ? "No songs in the library yet"
      : count(songs.length, "song", "songs");
  }
  if (scope === "favorites") {
    return favorites.length === 0
      ? "Nothing favorited yet"
      : count(favorites.length, "favorite", "favorites");
  }
  if (wishes.length === 0) return "Nothing on the wishlist yet";
  const wished = count(wishes.length, "wished song", "wished songs");
  if (scope === "wishlist") return wished;
  const tickets = wishes.reduce((sum, wish) => sum + wish.count, 0);
  return `${wished} · ${count(tickets, "wish", "wishes")}`;
}

/** The two wishlist pools, the only ones a landed song can come off. */
function isWishScope(scope: SpinRequest["scope"] | undefined): boolean {
  return scope === "wishlist" || scope === "weighted";
}

interface SongSpinnerProps {
  /**
   * A fixed pool to spin — the songs of one playlist. The *Pick from* select
   * then has nothing to choose between and goes away, and neither the library
   * nor the favorites are fetched: the caller already holds the songs.
   */
  songs?: SongRead[];
  /**
   * The playlist the fixed pool is, for the reel on the host screen: the
   * server picks from that playlist where the phone's reel picks from `songs`.
   */
  playlistId?: string;
}

/**
 * The Random song page's column (ui-guidelines §7), one layout for both places
 * the reel runs: the *This screen* · *Host screen* pills, the *Pick from*
 * select and the pool size, the reel's window, the result — with the wishlist
 * take-off beside it where there is one — and one action row of SPIN and Play.
 *
 * On *This screen* the reel is this phone's (`SongReel`, which owns the
 * animation): the winner is picked here the instant SPIN is pressed, and Play
 * opens the player selection over the landed song. On *Host screen* the room's
 * one selection is spun on the TV (`useHostSpin`): the window keeps the reel's
 * empty tile until the TV has landed, then shows the cover; Play moves the
 * room on to its singers over that same selection.
 *
 * SPIN reads *Show it* while a reel runs — this phone's own or the TV's — and
 * a press lands it at once. On this screen it is held, lit and focusable, for
 * the first `SHOW_IT_DELAY_MS`, so a double tap on SPIN is one spin; on the
 * TV's spin only the open's round trip holds it, which on a fast network is
 * shorter than a double tap. A finished spin never opens the song modal by
 * itself: in both modes the landed cover and the result line are the way in,
 * and the user takes it. While this phone holds the TV's spin, the modal's
 * Sing is handed `onSing`, so it moves the room on exactly as Play does.
 */
export default function SongSpinner({
  songs: fixed,
  playlistId,
}: SongSpinnerProps) {
  const auth = useAuth();
  // The pool this device picked last (`spinScope.ts`), read once per visit and
  // only for the library's reel: a playlist's pool is the playlist.
  const [kept] = useState<SpinScope>(() =>
    fixed === undefined ? readSpinScope() : DEFAULT_SPIN_SCOPE,
  );
  // The pool this visit stands on: a hand pick, or what the kept one settled
  // into once the page could tell whether it can offer it. `null` until then.
  const [chosen, setChosen] = useState<SpinScope | null>(null);
  const [spin, setSpin] = useState<Spin | null>(null);
  const [spinning, setSpinning] = useState(false);
  // *Show it* was pressed while this phone's reel runs: the reel lands at once
  // on the winner it already has (`SongReel`'s `settled` turning true).
  const [showIt, setShowIt] = useState(false);
  // The spin whose *Show it* may be pressed: `SHOW_IT_DELAY_MS` after it
  // started. Keyed on the spin, not a bare flag, so the next spin never
  // inherits the last one's for a frame.
  const [landableFor, setLandableFor] = useState<number | null>(null);
  const [winner, setWinner] = useState<SongRead | null>(null);
  const [details, setDetails] = useState<SongRead | null>(null);
  // The landed song this phone is picking singers for, on this screen.
  const [singing, setSinging] = useState<SongRead | null>(null);
  const [askTakeOver, setAskTakeOver] = useState(false);
  const [keptTarget, setKeptTarget] = useState<SpinTarget>(readSpinTarget);

  const canSing = auth.can("karaoke.sing");
  // The host reel needs the right to start a song; a fixed pool without a
  // playlist to name has nothing the server could spin.
  const hostOffered =
    canSing && (fixed === undefined || playlistId !== undefined);
  // Without the pills the reel is this screen's, whatever this device kept.
  const target: SpinTarget = hostOffered ? keptTarget : "local";
  const onHost = target === "host";
  const host = useHostSpin({ active: onHost });
  // The question is over with the selection it asked about, and must not come
  // back up over the next one.
  const blocked = host.phase === "blocked";
  useEffect(() => {
    if (!blocked) setAskTakeOver(false);
  }, [blocked]);

  const libraryQuery = useQuery({
    ...listSongsOptions(),
    enabled: fixed === undefined,
  });
  const library = libraryQuery.data?.songs;
  const wishlist = useWishlist();
  const wishes = wishlist.wishes;
  const favoriteList = useFavorites({ enabled: fixed === undefined });
  const favoriteIds = favoriteList.ids;
  const tags = useTags();
  // The reel is the song list in another shape, so it hides the same songs
  // (§7). Only the library scope: a wish and a playlist are somebody's own
  // choice, and hiding what they deliberately asked for would be a bug.
  const criteria = useMemo(() => defaultTagCriteria(tags.tags), [tags.tags]);
  const songs = useMemo(
    () =>
      // Nothing to land on until the tags are in: the criteria are empty while
      // they load, so every hidden song would be a candidate — and the reel
      // picks the instant SPIN is pressed. An empty pool disables SPIN exactly
      // as an unloaded library does, which is the state this already is in.
      tags.isPending
        ? []
        : (library ?? []).filter((song) =>
            passesTagCriteria(song.id, tags.bySong, criteria),
          ),
    [library, criteria, tags.bySong, tags.isPending],
  );
  // The favorites come off the *unfiltered* library, like the wishes: somebody
  // hearted these songs on purpose, and a tag folding them away would be a bug
  // (§7). So this pool also never waits for the tag listings.
  const favorites = useMemo(
    () => (library ?? []).filter((song) => favoriteIds.has(song.id)),
    [library, favoriteIds],
  );
  /** An option with nothing behind it cannot be picked; *All songs* always can
      — an empty library is the library's state, not a closed door. */
  const empty = (value: SpinScope): boolean =>
    value === "all"
      ? false
      : (value === "favorites" ? favorites : wishes).length === 0;
  /** Whether the reader may spin this pool at all: favorites belong to an
      account, the wishlist to `wishlist.view`. Known before anything is
      fetched, so a kept pool the reader has lost is never asked for. */
  const allowed = (value: SpinScope): boolean =>
    value === "all" ||
    (value === "favorites"
      ? favoriteList.available
      : auth.can("wishlist.view"));
  /** Whether this pool has arrived, so that its being empty is the truth. */
  const known = (value: SpinScope): boolean =>
    value === "all" ||
    (value === "favorites"
      ? !libraryQuery.isPending && favoriteList.loaded
      : !wishlist.isPending);
  /** Whether this pool could not be read, so that its being empty says nothing. */
  const failed = (value: SpinScope): boolean =>
    (value === "favorites" &&
      ((libraryQuery.isError && library === undefined) ||
        favoriteList.loadError !== null)) ||
    (isWishScope(value) && wishlist.loadError !== null);
  // A kept pool the page cannot offer — not the reader's, or empty once it has
  // arrived, which the select would draw disabled — is a first visit's *All
  // songs*. Only for this visit: the stored choice stays for the one that can.
  // One that could not be read is neither: the page says so and settles nothing
  // until it has been.
  // Nothing is decided before /auth/me has answered: until then there is no
  // account, and a kept *Favorites* would be settled away from its owner.
  const keptSettled: SpinScope | null = !auth.loaded
    ? null
    : !allowed(kept)
      ? DEFAULT_SPIN_SCOPE
      : !known(kept) || failed(kept)
        ? null
        : empty(kept)
          ? DEFAULT_SPIN_SCOPE
          : kept;
  // Settled once, the way a hand pick is: a pool arriving or emptying later in
  // the visit never moves the select (a wish taken off the landed song leaves
  // it on the wishlist).
  if (chosen === null && keptSettled !== null) setChosen(keptSettled);
  const scope = chosen ?? keptSettled ?? kept;
  const candidates = fixed ?? pool(scope, songs, favorites, wishes);

  // Until then the caption stays empty, its line held: "No songs in the library
  // yet" over a list that is on its way is wrong a moment later.
  const arrived =
    scope === "all" ? !libraryQuery.isPending && !tags.isPending : known(scope);
  /** What the chosen pool could not be read from, `null` for a pool that is
      there: an empty reel over a failed request must not say the library, or
      the wishlist, is empty. */
  const unread =
    fixed !== undefined
      ? null
      : isWishScope(scope)
        ? wishlist.loadError !== null
          ? {
              message: "Could not load the wishlist.",
              error: wishlist.loadError,
              retry: wishlist.retry,
            }
          : null
        : libraryQuery.isError && library === undefined
          ? {
              message: "Could not load the songs.",
              error: libraryQuery.error,
              retry: () => void libraryQuery.refetch(),
            }
          : scope === "favorites" && favoriteList.loadError !== null
            ? {
                message: "Could not load your favorites.",
                error: favoriteList.loadError,
                retry: favoriteList.retry,
              }
            : null;

  /** The same pool for the TV: the playlist where there is one, else the select's scope. */
  const request: SpinRequest =
    fixed !== undefined && playlistId !== undefined
      ? { scope: "playlist", playlist_id: playlistId }
      : { scope };

  const startSpin = () => {
    if (candidates.length === 0) return;
    if (onHost) {
      host.press(request);
      return;
    }
    if (spinning) {
      // *Show it*: the winner is already drawn, so this only stops the covers
      // — once the double tap's window is over.
      if (landable) setShowIt(true);
      return;
    }
    // The winner is decided here, and the reel gets the same pool for the
    // covers that fly past — with its duplicates on the weighted scope. That
    // scope's winner is drawn with what each song's wishes weigh, as the
    // server works it out (`WishRead.weight`), so a long wishlist does not
    // drown out a short one; every other pool is a uniform draw. Under reduced
    // motion the reel lands in the same breath and `spinning` is over before
    // the die's first roll is due, and before *Show it* is ever painted.
    const uniform = () =>
      candidates[Math.floor(Math.random() * candidates.length)];
    const drawn =
      fixed === undefined && scope === "weighted"
        ? (weightedPick(wishes, (wish) => wish.weight)?.song ?? uniform())
        : uniform();
    setShowIt(false);
    setSpin({ id: (spin?.id ?? 0) + 1, winner: drawn });
    setSpinning(true);
  };

  // Under reduced motion the reel lands in the press, so `spinning` is false
  // again before this runs and no timer is ever set.
  const spinId = spin?.id ?? null;
  useEffect(() => {
    if (!spinning || spinId === null) return;
    const timer = setTimeout(() => setLandableFor(spinId), SHOW_IT_DELAY_MS);
    return () => clearTimeout(timer);
  }, [spinning, spinId]);
  const landable = spinning && landableFor === spinId;

  const settle = (song: SongRead) => {
    setWinner(song);
    setSpinning(false);
    setShowIt(false);
  };

  /** The pills: back on this screen gives the room back — the one way out. */
  const chooseTarget = (next: SpinTarget) => {
    if (next === target) return;
    if (onHost) host.release();
    setKeptTarget(next);
    writeSpinTarget(next);
  };

  const settled = spinning ? null : winner;
  const hostSpun = host.phase === "spun" && host.selection !== null;
  /** The song the reel has landed on, here or on the TV, to be read out. */
  const landedSong = onHost ? (hostSpun ? host.shown : null) : settled;
  // The song modal's Sing while this phone holds the TV's spin (§7): Play's
  // own path — `/pick`, then the hand-over — and never a second selection,
  // which this phone's own lock would answer with a take-over of itself. Live
  // while Play is and the held song is the modal's; a respin from the room
  // turns it off rather than singing another song. `undefined` — the page
  // holds nothing — is the ordinary Sing.
  const holding = onHost && (host.phase === "opening" || hostSpun);
  const singHeld =
    details !== null &&
    host.playable &&
    host.selection !== null &&
    host.selection.song.id === details.id
      ? host.play
      : null;
  // The wishlist tile's take-off for everybody, offered where the reel landed
  // on a wish: the host who spun the wishlist and will not sing this one says
  // so here instead of going back to Home. Only on the two wishlist pools —
  // never on a playlist's reel — and only while the song is still wished for,
  // so the button goes with the wish and the result stays. On the TV's spin
  // the pool is the selection's own, or what this phone asked for in the
  // frames where `/pick` has already taken the spin off.
  const landedWish: SongRead | null = onHost
    ? hostSpun &&
      host.revealed &&
      isWishScope(host.selection?.spin?.scope ?? host.asked?.scope)
      ? host.shown
      : null
    : fixed === undefined && isWishScope(scope)
      ? settled
      : null;
  const takeOff =
    landedWish !== null &&
    auth.can("wishlist.manage") &&
    wishes.some((wish) => wish.song.id === landedWish.id)
      ? landedWish
      : null;

  /** The result slot's sentence on the TV's spin, one per state. */
  const hostLine = (() => {
    if (host.shown !== null) return null;
    if (hostSpun) {
      // Said, not only drawn: the phone is in the singer's hand while
      // everybody looks at the TV.
      return (
        <p className="spinner-state" role="status">
          Spinning on the host screen…
        </p>
      );
    }
    if (blocked) {
      return (
        <p className="spinner-state">
          {host.blockedTitle === undefined ? (
            "Somebody else is picking singers."
          ) : (
            <>
              Somebody is picking singers for <em>{host.blockedTitle}</em>.
            </>
          )}
        </p>
      );
    }
    if (host.emptyLine !== null) {
      return <p className="spinner-state">{host.emptyLine}</p>;
    }
    if (host.phase === "lost") {
      return <p className="spinner-state">{LOST_LINES[host.lostBy]}</p>;
    }
    return null;
  })();

  // Live while this phone's reel runs, that press being *Show it* — except for
  // its first `SHOW_IT_DELAY_MS`, held: lit (the die still rolls), focusable
  // and `aria-disabled`, so the second tap of a double tap on SPIN lands
  // nothing and a keyboard's focus stays on the button. On the TV's spin it is
  // `busy` until the open's answer, and nothing more.
  const spinDisabled = onHost
    ? host.busy || !host.ready(request) || candidates.length === 0
    : candidates.length === 0;
  const spinHeld = !onHost && spinning && !landable;

  return (
    <>
      <div className="spinner">
        {/* Where the reel runs: two words, centred over the pool, never a bank
            of choices. The way out of the TV's spin is the first of them. */}
        {hostOffered && (
          <fieldset className="spinner-target">
            <legend className="visually-hidden">Where the reel runs</legend>
            {SPIN_TARGETS.map(({ value, label }) => (
              <label key={value} className="spinner-target-pill">
                <input
                  type="radio"
                  name="spin-target"
                  value={value}
                  className="visually-hidden"
                  checked={target === value}
                  disabled={spinning}
                  onChange={() => chooseTarget(value)}
                />
                <span className="spinner-target-text">
                  {value === "host" && <Icon name="tv" />}
                  {label}
                </span>
              </label>
            ))}
          </fieldset>
        )}

        {/* One quiet select, not a bank of pills: four choices made once an
            evening must not compete with the reel and the SPIN below (§7).
            The `<label>` wraps the select, which is what names it. On the TV's
            spin it stays live: a pool changed under a held selection leaves
            the TV on it until the next press. Kept per device, so the next
            visit opens on the pool picked last. */}
        {fixed === undefined && (
          <label className="spinner-pick">
            <span className="spinner-pick-label">Pick from</span>
            <select
              className="text-input text-input-quiet spinner-pick-select"
              value={scope}
              disabled={onHost ? host.busy : spinning}
              onChange={(event) => {
                // Only a hand pick is kept, never a fallback: a visit without
                // an account must not erase a remembered *Favorites*.
                const next = event.target.value as SpinScope;
                setChosen(next);
                writeSpinScope(next);
              }}
            >
              {SPIN_SCOPES.map(({ value, label }) => (
                <option key={value} value={value} disabled={empty(value)}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}
        {/* The count stays in a fixed pool: it is what the reel can land on,
            not a setting. */}
        {unread !== null ? (
          <LoadError
            className="spinner-notice"
            message={unread.message}
            error={unread.error}
            onRetry={unread.retry}
          />
        ) : (
          <p className="spinner-pool">
            {fixed
              ? count(fixed.length, "song", "songs")
              : arrived
                ? poolCaption(scope, songs, favorites, wishes)
                : ""}
          </p>
        )}

        {onHost ? (
          <>
            {/* The reel is the TV's alone: the empty window's tile until it
                has landed there, then the cover at rest. Remounted between
                the two, so every wait starts from the tile again — and for
                every other landed song, because a respin the room has already
                revealed goes from one song to the next with no wait between,
                and a reel keyed on the landing alone would keep the last
                cover, its door opening the last song. The landed cover is the
                song modal's door; the logo tile never is. */}
            <SongReel
              key={
                host.shown === null
                  ? "host-waiting"
                  : `host-landed:${host.shown.id}`
              }
              spin={host.shown === null ? null : { id: 1, winner: host.shown }}
              fillers={[]}
              settled
              onOpen={host.shown === null ? undefined : setDetails}
            />
            {/* Loaded under the tile while the TV spins, so the cover is there
                the moment it lands instead of popping in after. */}
            {host.selection !== null && host.shown === null && (
              <SongCover
                song={host.selection.song}
                className="spinner-preload"
                loading="eager"
              />
            )}
          </>
        ) : (
          <SongReel
            key="local"
            spin={spin}
            fillers={candidates}
            // Remounted on the way back from the TV: a reel that had landed is
            // drawn landed, not spun again. Turning true mid-spin is *Show
            // it*: the reel lands at once and `onSettled` stops the die.
            settled={!spinning || showIt}
            onSettled={settle}
            onOpen={setDetails}
          />
        )}

        {/* The slot is held open before the first spin so SPIN never jumps —
            but it stays empty: the page title already says "Random song". A
            three-cell grid, so the take-off stands beside the song it takes
            off and the title stays centred whether it is there or not. */}
        <div className="spinner-result">
          {onHost
            ? (hostLine ??
              (host.shown && (
                // The second door to the song modal, from the landing on.
                <button
                  type="button"
                  className="spinner-winner"
                  onClick={() => setDetails(host.shown)}
                >
                  <span className="spinner-winner-title">
                    {host.shown.title}
                  </span>
                  <span className="spinner-winner-artist">
                    {host.shown.artist}
                  </span>
                </button>
              )))
            : winner && (
                <button
                  // Remounted when a spin starts and again when it lands, so
                  // the rise-in plays for every reveal, not only the first —
                  // the previous winner steps back with it while the reel runs.
                  key={`${spin?.id ?? 0}-${spinning ? "spinning" : "settled"}`}
                  type="button"
                  className="spinner-winner"
                  disabled={settled === null}
                  onClick={() => setDetails(settled)}
                >
                  <span className="spinner-winner-title">{winner.title}</span>
                  <span className="spinner-winner-artist">{winner.artist}</span>
                </button>
              )}
          {/* The wishlist tile's own trash, beside the song and never inside
              its button: no confirmation, and it goes with the wish. */}
          {takeOff && (
            <button
              type="button"
              className="icon-button icon-button-bordered spinner-take-off"
              aria-label={`Take ${takeOff.title} off the wishlist for everybody`}
              onClick={() => wishlist.clear(takeOff.id)}
            >
              <Icon name="trash" />
            </button>
          )}
        </div>
        {/* Mounted before the reveal and filled on it: a live region that
            appears with its text in it is not reliably read out. On this
            screen the focus stays on SPIN, so nothing else says the song. */}
        <p className="visually-hidden" aria-live="polite">
          {landedSong !== null
            ? `${landedSong.title} by ${landedSong.artist}`
            : ""}
        </p>

        {onHost && host.notice && (
          <p className="error-notice spinner-notice" role="alert">
            {host.notice}
          </p>
        )}

        {/* One action row: SPIN, the page's gesture, and beside it Play — the
            way on to the singers in both modes. */}
        <div className="spinner-actions">
          {/* Uppercased in CSS: the caps are the look, "Spin" is the name. It
              is live while a reel runs, here or on the TV — once the double
              tap's moment is over — the press that shows the result. */}
          <SpinButton
            spinning={onHost ? host.rolling : spinning}
            disabled={spinDisabled}
            held={spinHeld}
            onClick={startSpin}
          >
            {onHost ? host.label : spinning ? "Show it" : "Spin"}
          </SpinButton>
          {canSing &&
            (onHost && blocked ? (
              <button
                type="button"
                className="button spinner-play"
                onClick={() => setAskTakeOver(true)}
              >
                Take over
              </button>
            ) : (
              <button
                type="button"
                className="button spinner-play"
                disabled={onHost ? !host.playable : settled === null}
                onClick={() => {
                  if (onHost) host.play();
                  else if (settled !== null) setSinging(settled);
                }}
              >
                <Icon name="play" className="spinner-play-icon" />
                Play
              </button>
            ))}
        </div>
      </div>

      {details && (
        <SongDetails
          song={details}
          onClose={() => setDetails(null)}
          onSing={holding ? singHeld : undefined}
        />
      )}

      {singing && (
        <PlayerSelection song={singing} onClose={() => setSinging(null)} />
      )}

      {host.adoption && (
        <PlayerSelection
          song={host.adoption.selection.song}
          adopt={host.adoption}
          onClose={host.handedOver}
        />
      )}

      {askTakeOver && blocked && (
        <ConfirmModal
          title="Take over the selection"
          message="Whoever is picking now loses their singers."
          confirmLabel="Take over"
          danger
          held={!host.ready(request)}
          onConfirm={() => {
            setAskTakeOver(false);
            host.takeOver(request);
          }}
          onCancel={() => setAskTakeOver(false)}
        />
      )}
    </>
  );
}
