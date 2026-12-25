import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import type { PlayerRead, SelectionRead, SongRead } from "../api";
import {
  listPlayersOptions,
  listPlayersQueryKey,
  openPlayerSelectionMutation,
  setPlayerSelectionSlotsMutation,
  startPlayerSelectionMutation,
} from "../api/@tanstack/react-query.gen";
import { useAuth } from "../auth";
import { partLabel, samePartHint } from "../duet";
import { parseServerTime } from "../duration";
import { errorDetail, usdxProblems } from "../errors";
import { useKaraokeSlots } from "../hooks/useKaraokeSlots";
import { useOtherSelection } from "../hooks/useOtherSelection";
import {
  latest,
  useSelectionLock,
  type SelectionAdoption,
  type SelectionLostReason,
} from "../hooks/useSelectionLock";
import { useSelectorStatus } from "../hooks/useSelectorStatus";
import { useWingmanEvent } from "../hooks/useWingmanEvents";
import {
  rememberedAssignment,
  slotBody,
  writeAssignment,
  type Assignment,
} from "../playerSlots";
import {
  LOST_LINES,
  lostReason,
  playerIsGone,
  selectionMessage,
  songIsGone,
} from "../selectionErrors";
import AddPlayerForm from "./AddPlayerForm";
import ConfirmModal from "./ConfirmModal";
import { Icon } from "./icons";
import Loading from "./Loading";
import Modal from "./Modal";
import PlayerAvatar from "./PlayerAvatar";
import UsdxSetupGuide from "./UsdxSetupGuide";
import "./PlayerSelection.css";

/** The hint a tap on a slot a card holds is answered with. */
const HELD_HINT = "That slot is held by a card on the player selector.";

/**
 * Above this many players the roster gets a filter field. Under it the grid is
 * two or three flicks long and a field would only be one more thing to skip —
 * on the keyboard as much as under the thumb.
 */
const FILTER_FROM = 12;

/**
 * What the modal is doing. `opening` is the request that takes the room's
 * selection lock, `blocked` is somebody else holding it, `lost` is this phone's
 * selection gone out from under it — taken over, or closed — and `gone` is the
 * song having left the library, which no retry gets past. Only `picking` shows
 * a roster: in the others there is nothing to tap.
 */
type Phase = "opening" | "picking" | "blocked" | "lost" | "gone";

/**
 * Whole seconds left until `target`, at least one, `null` without one. The
 * floor is one rather than zero: the last tick before the song starts is a
 * second long like every other, and "Starting in 0…" is a line that says the
 * countdown is over while it is still on the screen.
 */
function useSecondsUntil(target: string | null): number | null {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (target === null) return;
    setNow(Date.now());
    const ticker = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(ticker);
  }, [target]);

  if (target === null) return null;
  return Math.max(1, Math.ceil((parseServerTime(target) - now) / 1000));
}

interface PlayerSelectionProps {
  /** The song being set up — in adopt mode, the adopted selection's song. It
      is what a fresh selection is opened with after this one is lost. */
  song: SongRead;
  onClose: () => void;
  /**
   * A selection already open, with its token: the host spin's, once its song
   * is picked and Play is pressed. The picker then opens nothing on mount and
   * carries on with this selection — everything else, the writes, Play and
   * giving the room back on close, is as if it had opened it itself.
   */
  adopt?: SelectionAdoption;
}

/**
 * Who sings the song, picked on the room's one shared selection: the phone
 * opens it, everybody's screen draws it, and the player selector device fills
 * slots in while the picking goes on. The token that comes back with it is what
 * makes this phone the opener; it stays in this component and is never drawn.
 */
export default function PlayerSelection({
  song,
  onClose,
  adopt,
}: PlayerSelectionProps) {
  const queryClient = useQueryClient();
  const auth = useAuth();
  // Whether the room is picking with cards. It is why the board opened empty
  // (the backend drops the remembered slots while a device is online), so the
  // picker says so rather than leaving the reader to wonder.
  const selector = useSelectorStatus();
  // The host's setting decides how many people sing and in which colors. The
  // open selection carries the same colors; this is what has their hex, and
  // what seeds the very first request. The host can change them under the open
  // picker: the selection brings the new ones along, and the app's one listener
  // has these read again.
  const slots = useKaraokeSlots();
  const players = useQuery(listPlayersOptions());
  // The line under the list sends whoever is missing to the host: once the host
  // has added them, they are here without the picker being opened again.
  useWingmanEvent("players.changed", () => {
    void queryClient.invalidateQueries({ queryKey: listPlayersQueryKey() });
  });

  // An adopted selection is already open: straight to picking on it.
  const [phase, setPhase] = useState<Phase>(adopt ? "picking" : "opening");
  const [selection, setSelection] = useState<SelectionRead | null>(
    adopt?.selection ?? null,
  );
  // The slot the next tap on a player fills. Read through `activeColor` below:
  // a card can land on it after it was picked.
  const [pickedColor, setPickedColor] = useState<string | null>(null);
  // True for as long as the hint answers the tap on a slot a card holds. The
  // next tap that does something clears it.
  const [heldNotice, setHeldNotice] = useState(false);
  const [askReplace, setAskReplace] = useState(false);
  const [askTakeOver, setAskTakeOver] = useState(false);
  const [filter, setFilter] = useState("");
  const [notice, setNotice] = useState<string | null>(null);
  const [lostBy, setLostBy] = useState<SelectionLostReason>("closed");
  // Non-null while the setup guide is up: the backend's problem list.
  const [setupProblems, setSetupProblems] = useState<string[] | null>(null);

  // What Play went out with, until its answer: the token, because the selection
  // can be taken over and a fresh one opened before an old start answers, and
  // the group on the slots, which is who sings whatever the slots say by then.
  // The start closes the selection, so hearing meanwhile that there is none is
  // most likely this phone's own doing. `closed` keeps it in mind: a start that
  // is refused has closed nothing, so then somebody else did.
  const startingRef = useRef<{
    token: string;
    group: Assignment;
    closed: boolean;
  } | null>(null);
  // The mount effect runs twice under React's development double-invoke, and
  // the second run would take the room's lock off the first. An adopted
  // selection is open already, so the effect has nothing to do at all.
  const openedRef = useRef(adopt !== undefined);
  // One write at a time, in order. `queued` is the tap that came in while a PUT
  // was in flight (the newest one wins), `desired` what this phone last asked
  // for — the base the next tap is computed from, so two taps inside one round
  // trip compose instead of overwriting each other.
  const pendingRef = useRef(false);
  const queuedRef = useRef<Assignment | null>(null);
  const desiredRef = useRef<Assignment | null>(null);
  // What the last refused write said, until one succeeds.
  const refusedWriteRef = useRef<string | null>(null);

  // What somebody else is picking, so the blocked head can name their song and
  // move on once they are done.
  const other = useOtherSelection(phase === "blocked");
  const waiting = phase === "blocked" && !other.gone;
  // The question is over with the selection it asked about, and must not come
  // back up over the next one.
  useEffect(() => {
    if (!waiting) setAskTakeOver(false);
  }, [waiting]);

  const drawn = selection?.slots ?? [];
  const colorNames = drawn.map((slot) => slot.color);
  const assignment: Assignment = {};
  for (const slot of drawn) {
    if (slot.player !== null) assignment[slot.color] = slot.player.id;
  }

  // The slots a card is lying on. Whoever stands on one stands there because
  // somebody put a card down in the room, and the phone neither empties it nor
  // points it at somebody else: the backend keeps the card either way, and the
  // phone would only be pretending.
  const heldColors = new Set(
    drawn.filter((slot) => slot.has_card).map((slot) => slot.color),
  );
  // A card can land on the slot that is picked. It stops being the phone's the
  // moment it does, so the tap on a player that follows fills a free slot
  // instead of repointing a card. The same for a slot the host has taken away.
  const activeColor =
    pickedColor !== null &&
    colorNames.includes(pickedColor) &&
    !heldColors.has(pickedColor)
      ? pickedColor
      : null;

  // This is the one surface hiding a player is for: somebody put out of sight
  // for the evening is not offered here and not standing on a slot either.
  const roster = (players.data?.players ?? []).filter(
    (player) => !player.hidden,
  );
  const takenColor = (playerId: string): string | undefined =>
    colorNames.find((color) => assignment[color] === playerId);

  /** Draw what the server says, never an older state than what is on the screen. */
  const apply = (next: SelectionRead): void => {
    setSelection((previous) => latest(previous, next));
  };

  // The token, the close that gives the room back, and the reading of
  // `selection.changed` — shared with the host spin, which holds the same lock.
  const lock = useSelectionLock({
    adopt,
    onLost: (reason) => {
      // Play closes the selection, so its answer tells what this was. With no
      // token left the page was away meanwhile, and the same goes for that.
      const starting = startingRef.current;
      const token = lock.token();
      if (
        reason === "closed" &&
        starting !== null &&
        (token === null || token === starting.token)
      ) {
        starting.closed = true;
        return;
      }
      lose(reason);
    },
    onChanged: apply,
  });

  /** The selection is not this phone's any more: the token is dead, say so. */
  const lose = (reason: SelectionLostReason): void => {
    lock.forget();
    setLostBy(reason);
    queuedRef.current = null;
    desiredRef.current = null;
    pendingRef.current = false;
    setPickedColor(null);
    setHeldNotice(false);
    // There is nothing left to replace the running song with.
    setAskReplace(false);
    // Whatever the last write complained about is over with the selection it
    // was about, and the head has one line to say.
    setNotice(null);
    setPhase("lost");
  };

  /** Says why a request was refused, and has whatever it proved stale read
   *  again. Returns the sentence. */
  const refuse = (error: unknown, fallback: string): string => {
    const message = selectionMessage(error, fallback, auth.user);
    setNotice(message);
    if (playerIsGone(error))
      void queryClient.invalidateQueries({ queryKey: listPlayersQueryKey() });
    if (songIsGone(error)) setPhase("gone");
    return message;
  };

  const open = useMutation({
    ...openPlayerSelectionMutation(),
    onSuccess: (opened) => {
      // Cancelled while this was in flight: the lock gave the token back.
      if (!lock.hold(opened)) return;
      setNotice(null);
      setSelection(opened.selection);
      setPhase("picking");
    },
    onError: (error) => {
      if (errorDetail(error) === "selection_open") {
        setPhase("blocked");
        return;
      }
      setPhase("lost");
      refuse(error, "Could not start picking singers.");
    },
  });

  const write = useMutation({
    ...setPlayerSelectionSlotsMutation(),
    onSuccess: (next) => {
      apply(next);
      // The singers have moved, so the line that they could not is over. Only
      // that one: a tap says nothing about why Play was refused.
      const refused = refusedWriteRef.current;
      refusedWriteRef.current = null;
      if (refused !== null)
        setNotice((shown) => (shown === refused ? null : shown));
    },
    onError: (error, { body }) => {
      // The selection this write was for is not this phone's any more, and the
      // head already says why, or a fresh one has been opened since.
      if (body.token !== lock.token()) return;
      const reason = lostReason(error);
      const starting = startingRef.current;
      if (reason === "closed" && starting?.token === body.token) {
        // Play is on its way and may be what closed it: its answer tells.
        starting.closed = true;
        return;
      }
      if (reason !== null) {
        lose(reason);
        return;
      }
      refusedWriteRef.current = refuse(error, "Could not move the singers.");
    },
    onSettled: (_data, _error, { body }) => {
      // The queue is the fresh selection's by now: `lose` emptied the old one.
      if (body.token !== lock.token()) return;
      pendingRef.current = false;
      const queued = queuedRef.current;
      queuedRef.current = null;
      if (queued !== null) send(queued);
      else desiredRef.current = null;
    },
  });

  /** One PUT at a time: a second tap waits for the first answer, and wins. */
  function send(next: Assignment): void {
    const token = lock.token();
    if (token === null) return;
    desiredRef.current = next;
    if (pendingRef.current) {
      queuedRef.current = next;
      return;
    }
    pendingRef.current = true;
    write.mutate({ body: { token, slots: slotBody(colorNames, next) } });
  }

  const start = useMutation({
    ...startPlayerSelectionMutation(),
    onSuccess: (_data, { body }) => {
      // The group that just started is the group the next song opens with.
      if (startingRef.current !== null)
        writeAssignment(startingRef.current.group);
      // The start closed the selection: there is nothing to give back. Unless it
      // was taken over before it started, and picked again since: the song is
      // on, and the room goes back to whoever is next.
      if (lock.token() === body.token) lock.forget();
      else void lock.close();
      onClose();
    },
    onError: (error, { body }) => {
      // The selection this start was for is gone: there is nothing to fix or to
      // start again, and a fresh one opened since has nothing to do with it. Still
      // picking without a token, the page was away meanwhile and says so now.
      const token = lock.token();
      if (token !== body.token) {
        if (token === null && phase === "picking") lose("closed");
        return;
      }
      const reason =
        lostReason(error) ?? (startingRef.current?.closed ? "closed" : null);
      if (reason !== null) {
        lose(reason);
        return;
      }
      if (errorDetail(error) === "already_playing") {
        // Replacing means stopping the running song, which is its own
        // capability. Everybody else waits, as one does.
        if (auth.can("karaoke.stop")) setAskReplace(true);
        else
          setNotice(
            auth.can("wishlist.add")
              ? "Another song is playing. Wait until it is over, or put this one on the wishlist."
              : "Another song is playing. Wait until it is over.",
          );
        return;
      }
      // USDX not being set up is not the singer's mistake to read as an error —
      // it gets the guide that says what is missing.
      const problems = usdxProblems(error);
      if (problems !== null) {
        setSetupProblems(problems);
        return;
      }
      refuse(error, "Could not start the song. Try again.");
    },
    // The selection stands again once a failed start is over, so a slot the
    // device fills after it is drawn instead of read as a take-over.
    onSettled: () => {
      startingRef.current = null;
    },
  });

  const { mutate: openSelection } = open;
  const playerRows = players.data?.players;
  const slotColors = slots.data?.slots;
  const slotsCurrent = slots.current;
  // Opening again waits like the first open does, but not for a list that
  // cannot be had: the drawn slots stand in for it.
  const reopenHeld = !slotsCurrent && !slots.failed;

  // Opened once both lists are in and the slots are not known to be out of
  // date: the remembered assignment is filtered
  // against them first, so a player who left the party since cannot 404 the
  // request that opens the evening's next song. Not in adopt mode: the
  // selection is open, and `openedRef` says so from the start.
  useEffect(() => {
    if (openedRef.current) return;
    if (playerRows === undefined || slotColors === undefined) return;
    if (!slotsCurrent) return;
    openedRef.current = true;
    const colors = slotColors.map((color) => color.name);
    openSelection({
      body: {
        song_id: song.id,
        slots: slotBody(colors, rememberedAssignment(playerRows, colors)),
      },
    });
  }, [openSelection, playerRows, slotColors, slotsCurrent, song.id]);

  /**
   * What the next tap builds on: what this phone last asked for, with every
   * slot a card holds put back the way the room has it.
   *
   * A card can land while a write is in flight, and the tap that follows is
   * computed from what this phone asked for last — which knows nothing of it.
   * The body of that write would leave the slot out, and a slot left out of a
   * body is exactly how the backend is told the card is gone (`_keep_cards`):
   * the singer their card put there would be taken off by somebody else's tap.
   */
  const baseAssignment = (): Assignment => {
    const base: Assignment = { ...(desiredRef.current ?? assignment) };
    for (const slot of drawn) {
      if (!slot.has_card) continue;
      if (slot.player === null) {
        // An unknown card, which the phone can only send back as an empty slot.
        delete base[slot.color];
        continue;
      }
      // One person stands on one slot: theirs is the one the card is on.
      for (const [color, id] of Object.entries(base))
        if (id === slot.player.id) delete base[color];
      base[slot.color] = slot.player.id;
    }
    return base;
  };

  /** Puts a player on the active slot (or the first free one) and nowhere else. */
  const assign = (playerId: string): void => {
    setHeldNotice(false);
    const base = baseAssignment();
    // The first free slot is the first with neither a player nor a card on it:
    // a card holds its slot, and a tap on a player skips past it.
    const target =
      activeColor ??
      colorNames.find(
        (color) => base[color] === undefined && !heldColors.has(color),
      );
    if (target === undefined) return;
    const next: Assignment = {};
    for (const [color, id] of Object.entries(base)) {
      if (id !== playerId && color !== target) next[color] = id;
    }
    next[target] = playerId;
    send(next);
    setPickedColor(null);
  };

  const clear = (color: string): void => {
    setHeldNotice(false);
    const next = baseAssignment();
    delete next[color];
    send(next);
  };

  /**
   * A tap on a player row. With a slot picked, the tap always means "put them
   * here" — even for someone already standing on another slot, who then moves
   * instead of dropping out. Without a picked slot it is a plain toggle.
   */
  const toggle = (playerId: string): void => {
    const on = takenColor(playerId);
    // Their own card is on the reader: taking them off the slot, or moving them
    // to another one, is the one thing this tap may not do.
    if (on !== undefined && heldColors.has(on)) {
      setHeldNotice(true);
      return;
    }
    if (on !== undefined && (activeColor === null || activeColor === on))
      clear(on);
    else assign(playerId);
  };

  const play = (force: boolean): void => {
    const token = lock.token();
    if (token === null) return;
    startingRef.current = {
      token,
      group: desiredRef.current ?? assignment,
      closed: false,
    };
    start.mutate({ body: { token, force } });
  };

  /**
   * The song Play starts: the selection's own once there is one. On a selection
   * opened with a song the two never differ; on an adopted *spun* one the
   * selector's start button can spin the reel again under this picker (nobody
   * on a slot yet), and the head has to name the song the room is looking at.
   */
  const current = selection?.song ?? song;

  /**
   * Take the room's lock, either from somebody else or after losing it. With a
   * selection on the screen whoever stood on it comes back; without one —
   * nothing was ever drawn here — the remembered group does. The slots are the
   * host's, who may have changed them since that selection went: its own are
   * only used while the list has not answered.
   */
  const reopen = (force: boolean): void => {
    const colors = slotColors?.map((color) => color.name) ?? colorNames;
    const next =
      desiredRef.current ??
      (selection !== null
        ? assignment
        : rememberedAssignment(playerRows ?? [], colors));
    // Somebody deleted since would refuse the open, this time and every time.
    const there: Assignment = {};
    for (const [color, id] of Object.entries(next))
      if (playerRows?.some((player) => player.id === id)) there[color] = id;
    setNotice(null);
    setPhase("opening");
    openSelection({
      body: { song_id: current.id, slots: slotBody(colors, there), force },
    });
  };

  const cancel = (): void => {
    void lock.close();
    onClose();
  };

  const hexFor = (color: string): string | undefined =>
    slots.data?.slots.find((slot) => slot.name === color)?.hex;

  const chosen = drawn.filter((slot) => slot.player !== null).length;
  // Full means there is nowhere left for a tap to put somebody, which a slot an
  // unknown card holds is as much as a slot somebody stands on.
  const full =
    drawn.length > 0 &&
    !drawn.some((slot) => slot.player === null && !slot.has_card);
  // A duet whose singers all stand on one part leaves the other one unsung. Said
  // and not prevented: a song is theirs to sing as they like.
  const partHint = samePartHint(drawn);
  const countdown = useSecondsUntil(selection?.auto_start_at ?? null);
  const picking = phase === "picking";

  // Whether the field is offered is decided by the *whole* roster, so it cannot
  // disappear under the cursor the moment a query narrows the list past twelve.
  const filtering = roster.length > FILTER_FROM;
  const needle = filter.trim().toLowerCase();
  // Backend order throughout: a filter hides rows, it never reorders them —
  // rows that move under the finger are how the wrong person gets picked.
  const shown =
    filtering && needle !== ""
      ? roster.filter((player) => player.name.toLowerCase().includes(needle))
      : roster;
  // Only a query that came up empty says so. An empty `shown` also means "the
  // roster has not arrived yet" — the loading and the failed fetch both land
  // here, and neither is the reader having mistyped a name.
  const noMatch = filtering && needle !== "" && shown.length === 0;

  // One line that always says what a tap on a player will do — the two-step
  // "pick a slot, then a person" is invisible without it, and a full board
  // would otherwise swallow taps in silence.
  const hint = heldNotice
    ? HELD_HINT
    : activeColor !== null
      ? "Pick a player for the outlined slot."
      : full
        ? "All slots are full. Tap a slot to change it."
        : "Tap a player to fill the next free slot.";

  const slotName = (player: PlayerRead | null, hasCard: boolean): string =>
    player?.name ?? (hasCard ? "Unknown card" : "empty");

  return (
    <>
      <Modal title="Player selection" onClose={cancel} fullscreen>
        <div className="player-selection">
          <div className="player-selection-head">
            <p className="player-selection-song">{current.title}</p>
            {notice && (
              <p className="error-notice player-selection-error" role="alert">
                {notice}
              </p>
            )}
            {waiting && (
              <div className="player-selection-taken">
                <p className="player-selection-taken-line">
                  {other.title === undefined ? (
                    "Somebody else is picking singers."
                  ) : (
                    <>
                      Somebody is picking singers for <em>{other.title}</em>.
                    </>
                  )}
                </p>
                <button
                  type="button"
                  className="button"
                  onClick={() => setAskTakeOver(true)}
                >
                  Take over
                </button>
              </div>
            )}
            {/* Offered, never taken by itself: a phone put away while it waited
                would otherwise lock the room for nobody. */}
            {phase === "blocked" && other.gone && (
              <div className="player-selection-taken">
                <p className="player-selection-taken-line" role="status">
                  Nobody else is picking singers any more.
                </p>
              </div>
            )}
            {phase === "lost" && notice === null && (
              <div className="player-selection-taken">
                <p className="player-selection-taken-line">
                  {LOST_LINES[lostBy]}
                </p>
              </div>
            )}
          </div>

          {phase === "opening" && <Loading />}

          {picking && (
            <ul className="player-selection-slots">
              {drawn.map((slot) => {
                const active = activeColor === slot.color;
                const held = slot.has_card;
                const unknown = slot.player === null && held;
                const name = slotName(slot.player, slot.has_card);
                // Which half of a duet this slot sings, on an empty one too: it
                // is where to stand for that part.
                const part = partLabel(current, slot.part);
                const spoken = `Slot ${slot.color}: ${name}${
                  part === null ? "" : `, ${part}`
                }`;
                return (
                  <li
                    key={slot.color}
                    className={`player-selection-slot${
                      active ? " player-selection-slot-active" : ""
                    }${unknown ? " player-selection-slot-card" : ""}`}
                    // The slot's USDX color as a bar on the leading edge: readable
                    // on every hue, unlike a wash behind the name.
                    style={{
                      boxShadow: `inset 4px 0 0 ${hexFor(slot.color) ?? "transparent"}`,
                    }}
                  >
                    <button
                      type="button"
                      className="player-selection-slot-button"
                      // The card is what "Unknown card" already says, so only a
                      // named singer needs telling that a card put them there.
                      aria-label={
                        held && slot.player !== null
                          ? `${spoken}, held by a card`
                          : spoken
                      }
                      aria-pressed={active}
                      aria-disabled={held || undefined}
                      onClick={() => {
                        if (held) {
                          setHeldNotice(true);
                          return;
                        }
                        setHeldNotice(false);
                        setPickedColor(active ? null : slot.color);
                      }}
                    >
                      <PlayerAvatar player={slot.player} />
                      <span className="player-selection-slot-text">
                        <span className="player-selection-slot-label">
                          <span
                            className={
                              slot.player !== null
                                ? "player-selection-slot-name"
                                : "player-selection-slot-name player-selection-empty"
                            }
                          >
                            {name}
                          </span>
                          {held && (
                            <Icon
                              name="card"
                              className="player-selection-slot-held"
                            />
                          )}
                        </span>
                        {part !== null && (
                          <span className="player-selection-slot-part">
                            {part}
                          </span>
                        )}
                      </span>
                    </button>
                    {slot.player !== null && !held && (
                      <button
                        type="button"
                        className="icon-button"
                        aria-label={`Clear slot ${slot.color}`}
                        onClick={(event) => {
                          // This button goes with the singer, and the focus it
                          // holds would fall to the page behind the dialog.
                          const slotButton =
                            event.currentTarget.previousElementSibling;
                          if (slotButton instanceof HTMLElement)
                            slotButton.focus();
                          clear(slot.color);
                        }}
                      >
                        <Icon name="close" />
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}

          {picking && partHint !== null && (
            <p className="player-selection-parts" role="status">
              {partHint}
            </p>
          )}

          {/* The cards are picking too. Said under the slots, where the reader
              is looking when somebody they did not tap appears on one, and
              said at all because it is also why the board opened empty: the
              backend drops the remembered slots while a device is online. */}
          {picking && selector.online && (
            <p className="player-selection-selector" role="status">
              A player selector is connected. The cards decide who sings. You
              can still change it here.
            </p>
          )}

          {picking && countdown !== null && (
            <p className="player-selection-countdown" aria-live="polite">
              Starting in {countdown}…
            </p>
          )}

          {picking && (
            <div className="player-selection-pick">
              {players.isSuccess && roster.length === 0 ? (
                <p className="player-selection-none">
                  {/* "Nobody yet" would be a lie with a roster full of hidden
                    players, and the way out of it is a different one. Both
                    lines split on `players.manage`, because that is the right
                    behind the eye that shows somebody again and behind the row
                    that adds one — the Players & accounts page itself opens on
                    any of four rights, but the other three lead to nothing that
                    would help here. */}
                  {(players.data?.players.length ?? 0) > 0
                    ? auth.can("players.manage")
                      ? "Everybody is hidden. Show somebody on the players page."
                      : "Everybody is hidden. Ask the host to show somebody."
                    : auth.can("players.manage")
                      ? "No players yet. Add the first one below."
                      : "No players yet. Ask the host to add one."}
                </p>
              ) : (
                <>
                  <p className="player-selection-hint" role="status">
                    {hint}
                  </p>
                  {filtering && (
                    <input
                      className="text-input text-input-quiet player-selection-filter"
                      value={filter}
                      placeholder="Filter players"
                      aria-label="Filter players"
                      autoComplete="off"
                      maxLength={64}
                      onChange={(event) => setFilter(event.target.value)}
                    />
                  )}
                  {noMatch ? (
                    // A status region, not a plain line: the reader who typed the
                    // query is in the field with the grid out of view, so the one
                    // thing that changed has to be spoken.
                    <p className="player-selection-none" role="status">
                      No player matches that.
                    </p>
                  ) : (
                    <div className="player-selection-players">
                      {shown.map((player) => {
                        const on = takenColor(player.id);
                        return (
                          <button
                            key={player.id}
                            type="button"
                            className={
                              on
                                ? "player-selection-player player-selection-player-on"
                                : "player-selection-player"
                            }
                            aria-pressed={on !== undefined}
                            onClick={() => toggle(player.id)}
                          >
                            <PlayerAvatar player={player} />
                            <span>{player.name}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          <div className="player-selection-foot">
            {picking && auth.can("players.manage") && (
              <AddPlayerForm onAdded={(player) => assign(player.id)} />
            )}
            {/* Where the form above stands for whoever may add a name: without
                it a singer nobody has added yet was at a dead end. An empty
                roster has its own line. */}
            {picking &&
              auth.loaded &&
              !auth.can("players.manage") &&
              roster.length > 0 && (
                <p className="player-selection-hint">
                  {auth.user === null
                    ? "Not in the list? Ask the host to add you, or create an account on the User tab."
                    : "Somebody missing? Ask the host to add them."}
                </p>
              )}

            <div className="player-selection-actions">
              <button type="button" className="button" onClick={cancel}>
                Cancel
              </button>
              {((phase === "blocked" && other.gone) || phase === "lost") && (
                <button
                  type="button"
                  className="button button-primary"
                  aria-disabled={reopenHeld || undefined}
                  onClick={() => {
                    if (!reopenHeld) reopen(false);
                  }}
                >
                  {phase === "lost" ? "Pick again" : "Pick singers"}
                </button>
              )}
              {picking && (
                <button
                  type="button"
                  className="button button-primary"
                  // Off while a tap is still on its way: Play and a `PUT` take
                  // separate connections, and the song must not start with the
                  // slots as they were before the last tap.
                  disabled={chosen === 0 || start.isPending || write.isPending}
                  onClick={() => play(false)}
                >
                  Play
                </button>
              )}
            </div>
          </div>
        </div>
      </Modal>

      {askReplace && (
        <ConfirmModal
          title="Already playing"
          message="Another song is playing. Replace it?"
          confirmLabel="Replace"
          danger
          onConfirm={() => {
            setAskReplace(false);
            play(true);
          }}
          onCancel={() => setAskReplace(false)}
        />
      )}

      {askTakeOver && waiting && (
        <ConfirmModal
          title="Take over the selection"
          message="Whoever is picking now loses their singers."
          confirmLabel="Take over"
          danger
          held={reopenHeld}
          onConfirm={() => {
            setAskTakeOver(false);
            reopen(true);
          }}
          onCancel={() => setAskTakeOver(false)}
        />
      )}

      {setupProblems !== null && (
        <UsdxSetupGuide
          problems={setupProblems}
          onClose={() => setSetupProblems(null)}
        />
      )}
    </>
  );
}
