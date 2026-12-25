import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import type {
  PlayerRead,
  SelectionRead,
  SelectionSlotRead,
  SlotCreate,
  SongRead,
} from "../api";
import { AS, meResponse, userRead } from "../test/auth";
import { FakeSocket } from "../test/fakeSocket";
import { useSlotsChanged } from "../hooks/useKaraokeSlots";
import PlayerSelection from "./PlayerSelection";
import SongDetails from "./SongDetails";

// Same seam as the songs tests: the real TanStack wiring runs, only the
// transport is faked.
const {
  listKaraokeSlots,
  listPlayers,
  createPlayer,
  getMe,
  openPlayerSelection,
  getPlayerSelection,
  setPlayerSelectionSlots,
  startPlayerSelection,
  getDeviceStatus,
} = vi.hoisted(() => ({
  listKaraokeSlots: vi.fn(),
  listPlayers: vi.fn(),
  createPlayer: vi.fn(),
  getMe: vi.fn(),
  openPlayerSelection: vi.fn(),
  getPlayerSelection: vi.fn(),
  setPlayerSelectionSlots: vi.fn(),
  startPlayerSelection: vi.fn(),
  getDeviceStatus: vi.fn(),
}));

vi.mock("../api/sdk.gen", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../api/sdk.gen")>()),
  listKaraokeSlots,
  listPlayers,
  createPlayer,
  getMe,
  openPlayerSelection,
  getPlayerSelection,
  setPlayerSelectionSlots,
  startPlayerSelection,
  getDeviceStatus,
}));

const SONG: SongRead = {
  id: "usdb:1",
  source: "usdb",
  title: "Dancing Queen",
  artist: "ABBA",
  duration_seconds: 231,
  has_video: true,
  is_duet: false,
  created_at: "2026-01-01T12:00:00Z",
  language: "English",
  genre: "Pop",
  year: 1976,
  edition: null,
  creator: null,
};

function player(id: string, name: string, hidden = false): PlayerRead {
  return { id, name, registered: false, hidden, has_avatar: false };
}

const PLAYERS = [player("aaa", "Alice"), player("bbb", "Bob")];

/** The line a tap on a slot a card holds is answered with. */
const HELD = "That slot is held by a card on the player selector.";

/** The token the fake backend hands out. It is never drawn, only sent back. */
const TOKEN = "selection-token";

/** When the fake selection was opened: its identity, never its content. */
const OPENED_AT = "2026-09-06T20:00:00.000Z";

/**
 * A roster long enough to trip the filter threshold, with the two traps a
 * substring filter has to survive: a shared prefix and a match that is not at
 * the start of the name.
 */
function manyPlayers(count: number): PlayerRead[] {
  const named = [
    player("p1", "Anna"),
    player("p2", "Annalena"),
    player("p3", "Hannah"),
    player("p4", "Bob"),
  ];
  const filler = Array.from({ length: count - named.length }, (_, index) =>
    player(`f${index}`, `Filler ${index}`),
  );
  return [...named, ...filler];
}

/** The roster grid — the region that scrolls, so every button must be in it. */
function grid(): HTMLElement {
  const element = document.querySelector(".player-selection-players");
  if (element === null) throw new Error("no roster grid");
  return element as HTMLElement;
}

// Three configured slots: the component must render whatever the backend's
// slot configuration says, in that order, and never a hardcoded list.
const SLOTS = [
  { name: "blue", hex: "#048BB9" },
  { name: "red", hex: "#D00000" },
  { name: "green", hex: "#00AC00" },
];

/** Whoever `listPlayers` is answering with right now, so the fake can look ids up. */
let roster: PlayerRead[] = PLAYERS;

function setRoster(players: PlayerRead[]): void {
  roster = players;
  listPlayers.mockResolvedValue({ data: { players } });
}

/** Every answer is newer than the last, which is what the modal orders them by. */
let writes = 0;

function stamp(): string {
  writes += 1;
  return new Date(Date.parse(OPENED_AT) + writes * 1000).toISOString();
}

/**
 * The backend's answer to a body: the host's configured slots with whoever was
 * asked for on them. An echo, so a test asserts on what the modal drew rather
 * than on what it hoped the modal remembered.
 */
function selectionFrom(
  slots: SlotCreate[] | undefined,
  extra: Partial<SelectionRead> = {},
): SelectionRead {
  const asked = new Map(
    (slots ?? []).map((slot) => [slot.color, slot.player_id]),
  );
  return {
    song: SONG,
    slots: SLOTS.map((color): SelectionSlotRead => {
      const id = asked.get(color.name) ?? null;
      return {
        color: color.name,
        player: roster.find((person) => person.id === id) ?? null,
        has_card: false,
      };
    }),
    opened_at: OPENED_AT,
    updated_at: stamp(),
    auto_start_at: null,
    ...extra,
  };
}

/** A selection the way the event bus carries it: the read model, no token. */
function selectionWith(
  slots: SelectionSlotRead[],
  extra: Partial<SelectionRead> = {},
): SelectionRead {
  return {
    song: SONG,
    slots,
    opened_at: OPENED_AT,
    updated_at: stamp(),
    auto_start_at: null,
    ...extra,
  };
}

/** The app's one listener for the host's slot colors, which `App.tsx` mounts. */
function SlotsListener() {
  useSlotsChanged();
  return null;
}

function newClient(): QueryClient {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

function renderSelection(onClose = vi.fn(), client = newClient()) {
  // The setup guide links to /settings, so the selection needs a router around
  // it — the real app always has one.
  return render(
    <QueryClientProvider client={client}>
      <SlotsListener />
      <MemoryRouter>
        <PlayerSelection song={SONG} onClose={onClose} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The token the host spin hands on with its selection. */
const ADOPTED_TOKEN = "handed-on-token";

/**
 * The picker over a selection somebody else opened — the host spin's, once its
 * song is picked: no request opens anything, the token came with the props.
 */
function renderAdopted(selection: SelectionRead, onClose = vi.fn()) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <PlayerSelection
          song={selection.song}
          onClose={onClose}
          adopt={{ selection, token: ADOPTED_TOKEN }}
        />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function slot(color: string) {
  return screen.getByRole("button", { name: new RegExp(`^Slot ${color}:`) });
}

/** The body of the nth `PUT …/slots`, as colors and player ids. */
function putBody(index: number): SlotCreate[] {
  return setPlayerSelectionSlots.mock.calls[index][0].body.slots;
}

const fetchMock = vi.fn();

/** Every `DELETE …/selection` this modal has made so far. Cancel, the unmount
 *  and a closing tab all go through the one hand-written `fetch`. */
function releases(): unknown[][] {
  return fetchMock.mock.calls.filter((args) =>
    String(args[0]).startsWith("/api/v1/karaoke/selection"),
  );
}

/** What every close has to look like: the token in the header and nowhere else. */
function expectRelease(call: unknown[], token = TOKEN): void {
  // No query at all: a token in the URL lands in an access log.
  expect(call[0]).toBe("/api/v1/karaoke/selection");
  expect(call[1]).toMatchObject({
    method: "DELETE",
    keepalive: true,
    headers: { "X-Selection-Token": token },
  });
}

beforeEach(() => {
  window.localStorage.clear();
  writes = 0;
  // The song details subscribe to wishlist events: no test opens a real socket.
  vi.stubGlobal("WebSocket", FakeSocket);
  // The unmount close is a plain `fetch`; nothing in a test may reach a network.
  fetchMock.mockReset();
  fetchMock.mockRejectedValue(new Error("no network in tests"));
  vi.stubGlobal("fetch", fetchMock);
  listKaraokeSlots.mockResolvedValue({
    data: { slots: SLOTS, player_counts: [1, 2, 3, 4, 6] },
  });
  setRoster(PLAYERS);
  // Unanswered by default, which is what `useAuth` reads as "allow": every test
  // that does not care about a right sees the same component the host does.
  getMe.mockRejectedValue(new Error("no /auth/me in this test"));
  openPlayerSelection.mockReset();
  openPlayerSelection.mockImplementation(
    async (options: { body: { slots?: SlotCreate[] } }) => ({
      data: { selection: selectionFrom(options.body.slots), token: TOKEN },
    }),
  );
  setPlayerSelectionSlots.mockReset();
  setPlayerSelectionSlots.mockImplementation(
    async (options: { body: { slots?: SlotCreate[] } }) => ({
      data: selectionFrom(options.body.slots),
    }),
  );
  startPlayerSelection.mockReset();
  startPlayerSelection.mockResolvedValue({ data: {} });
  // No player selector in the room unless a test puts one there.
  getDeviceStatus.mockReset();
  getDeviceStatus.mockResolvedValue({ data: { online: false } });
  getPlayerSelection.mockReset();
  getPlayerSelection.mockResolvedValue({ data: { selection: null } });
  createPlayer.mockReset();
});

afterEach(() => vi.unstubAllGlobals());

/** The `selection.changed` broadcast, as the backend sends it. */
function broadcast(selection: SelectionRead | null): void {
  act(() => FakeSocket.deliver({ event: "selection.changed", selection }));
}

test("one slot per configured color, in the backend's order", async () => {
  renderSelection();

  const slots = await screen.findAllByRole("button", { name: /^Slot / });
  expect(slots.map((element) => element.getAttribute("aria-label"))).toEqual([
    "Slot blue: empty",
    "Slot red: empty",
    "Slot green: empty",
  ]);
  expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
  // Nothing was remembered, so the room's selection opens empty.
  expect(openPlayerSelection.mock.calls[0][0].body).toEqual({
    song_id: "usdb:1",
    slots: [],
  });
});

test("the remembered assignment opens the selection", async () => {
  window.localStorage.setItem(
    "wingman.playerSlots",
    JSON.stringify({ red: "bbb" }),
  );
  renderSelection();

  await waitFor(() =>
    expect(openPlayerSelection.mock.calls[0][0].body.slots).toEqual([
      { color: "red", player_id: "bbb" },
    ]),
  );
  // And what is drawn is the answer, not the request.
  expect(
    await screen.findByRole("button", { name: "Slot red: Bob" }),
  ).toBeInTheDocument();
});

test("tapping a slot and then a player writes it and draws the answer", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot red: empty" });

  fireEvent.click(slot("red"));
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));

  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(1));
  expect(setPlayerSelectionSlots.mock.calls[0][0].body.token).toBe(TOKEN);
  expect(putBody(0)).toEqual([{ color: "red", player_id: "bbb" }]);
  expect(slot("red")).toHaveAccessibleName("Slot red: Bob");
  expect(slot("blue")).toHaveAccessibleName("Slot blue: empty");
  expect(screen.getByRole("button", { name: "Play" })).toBeEnabled();

  // Tapping the slot's clear button frees it again.
  fireEvent.click(screen.getByRole("button", { name: "Clear slot red" }));
  await waitFor(() =>
    expect(slot("red")).toHaveAccessibleName("Slot red: empty"),
  );
  expect(putBody(1)).toEqual([]);
});

test("without an active slot a player lands on the first free one", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));
  await waitFor(() =>
    expect(slot("red")).toHaveAccessibleName("Slot red: Bob"),
  );
});

test("two taps inside one round trip are sent in order, and both land", async () => {
  let release: (() => void) | null = null;
  setPlayerSelectionSlots.mockImplementationOnce(
    async (options: { body: { slots?: SlotCreate[] } }) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { data: selectionFrom(options.body.slots) };
    },
  );
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(1));
  // The second tap has nowhere to go yet: one write is in flight.
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));
  expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(1);

  await act(async () => {
    release?.();
  });

  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(2));
  // Composed, not overwritten: Bob is added to Alice rather than replacing her.
  expect(putBody(1)).toEqual([
    { color: "blue", player_id: "aaa" },
    { color: "red", player_id: "bbb" },
  ]);
});

test("a slot the device filled redraws without a tap", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  broadcast(
    selectionWith([
      { color: "blue", player: null, has_card: false },
      { color: "red", player: PLAYERS[1], has_card: true },
      { color: "green", player: null, has_card: false },
    ]),
  );

  // The card that put him there is said as well as drawn, and the slot the
  // card holds has no clear button.
  expect(slot("red")).toHaveAccessibleName("Slot red: Bob, held by a card");
  expect(
    screen.queryByRole("button", { name: "Clear slot red" }),
  ).not.toBeInTheDocument();
  expect(setPlayerSelectionSlots).not.toHaveBeenCalled();
});

test("a card nobody owns says so on its slot", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  broadcast(
    selectionWith([
      { color: "blue", player: null, has_card: true },
      { color: "red", player: null, has_card: false },
      { color: "green", player: null, has_card: false },
    ]),
  );

  expect(slot("blue")).toHaveAccessibleName("Slot blue: Unknown card");
  // Nobody stands on it, so it is not somebody the song can be played with.
  expect(screen.getByRole("button", { name: "Play" })).toBeDisabled();
  expect(
    screen.queryByRole("button", { name: "Clear slot blue" }),
  ).not.toBeInTheDocument();
});

/** A selection with one card lying on the blue slot's reader. */
function withCardOnBlue(player: PlayerRead | null): SelectionRead {
  return selectionWith([
    { color: "blue", player, has_card: true },
    { color: "red", player: null, has_card: false },
    { color: "green", player: null, has_card: false },
  ]);
}

test("a slot a card holds cannot be cleared or picked", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  broadcast(withCardOnBlue(PLAYERS[1]));

  // The card decides who stands there, so there is nothing to clear and nothing
  // to point somewhere else.
  expect(
    screen.queryByRole("button", { name: "Clear slot blue" }),
  ).not.toBeInTheDocument();
  expect(slot("blue")).toHaveAttribute("aria-disabled", "true");

  fireEvent.click(slot("blue"));

  expect(slot("blue")).toHaveAttribute("aria-pressed", "false");
  expect(screen.getByText(HELD)).toBeInTheDocument();
  // Said, not only drawn: the slot list is above the roster and out of view.
  expect(screen.getByText(HELD)).toHaveAttribute("role", "status");

  // The next tap that does something puts the ordinary line back.
  fireEvent.click(slot("red"));
  expect(screen.queryByText(HELD)).not.toBeInTheDocument();
});

test("a tap on a player skips the slot a card holds", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  // An unknown card on blue: nobody stands there, and the next free slot is
  // still not blue.
  broadcast(withCardOnBlue(null));
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));

  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(1));
  expect(putBody(0)).toEqual([{ color: "red", player_id: "aaa" }]);
});

test("the slot a card holds is sent back unchanged", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  broadcast(withCardOnBlue(PLAYERS[1]));
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));

  // Bob rides along in the body: the backend keeps the card on a slot the phone
  // sends back as his, and drops it the moment the phone leaves him out.
  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(1));
  expect(putBody(0)).toEqual([
    { color: "blue", player_id: "bbb" },
    { color: "red", player_id: "aaa" },
  ]);
});

test("a card that lands mid-write rides along in the tap that follows", async () => {
  setRoster([...PLAYERS, player("ccc", "Cara")]);
  let release: (() => void) | null = null;
  setPlayerSelectionSlots.mockImplementationOnce(
    async (options: { body: { slots?: SlotCreate[] } }) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      return { data: selectionFrom(options.body.slots) };
    },
  );
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(1));

  // A card lands on red while that write is still in flight. The next tap is
  // computed from what this phone asked for last, which knows nothing of it.
  broadcast(
    selectionWith([
      { color: "blue", player: PLAYERS[0], has_card: false },
      { color: "red", player: PLAYERS[1], has_card: true },
      { color: "green", player: null, has_card: false },
    ]),
  );
  fireEvent.click(screen.getByRole("button", { name: "Cara" }));

  await act(async () => {
    release?.();
  });

  // Bob is in the body: a slot left out of one is how the backend is told the
  // card is gone, and the room would lose the singer their card put there.
  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(2));
  expect(putBody(1)).toEqual([
    { color: "blue", player_id: "aaa" },
    { color: "red", player_id: "bbb" },
    { color: "green", player_id: "ccc" },
  ]);
});

test("a singer their card put on a slot is not taken off by a tap", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  broadcast(withCardOnBlue(PLAYERS[1]));
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));

  expect(screen.getByText(HELD)).toBeInTheDocument();
  expect(setPlayerSelectionSlots).not.toHaveBeenCalled();
  expect(slot("blue")).toHaveAccessibleName("Slot blue: Bob, held by a card");
});

test("an older broadcast never overwrites a newer answer", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  const stale = selectionWith([
    { color: "blue", player: null, has_card: false },
    { color: "red", player: null, has_card: false },
    { color: "green", player: null, has_card: false },
  ]);
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );

  broadcast(stale);

  expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice");
});

test("play starts the selection with its token and remembers the group", async () => {
  const onClose = vi.fn();
  renderSelection(onClose);
  await screen.findByRole("button", { name: "Slot green: empty" });

  fireEvent.click(slot("green"));
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("green")).toHaveAccessibleName("Slot green: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play" }));

  await waitFor(() => expect(startPlayerSelection).toHaveBeenCalledTimes(1));
  expect(startPlayerSelection.mock.calls[0][0].body).toEqual({
    token: TOKEN,
    force: false,
  });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(
    JSON.parse(window.localStorage.getItem("wingman.playerSlots") ?? "{}"),
  ).toEqual({ green: "aaa" });
});

test("a song already playing is replaced only after confirmation", async () => {
  startPlayerSelection.mockRejectedValueOnce({ detail: "already_playing" });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play" }));

  const confirm = await screen.findByRole("dialog", {
    name: "Already playing",
  });
  expect(confirm).toHaveTextContent("Another song is playing");
  expect(startPlayerSelection).toHaveBeenCalledTimes(1);

  fireEvent.click(screen.getByRole("button", { name: "Replace" }));

  await waitFor(() => expect(startPlayerSelection).toHaveBeenCalledTimes(2));
  expect(startPlayerSelection.mock.calls[1][0].body).toEqual({
    token: TOKEN,
    force: true,
  });
});

test("cancelling the replace prompt does not start the song", async () => {
  startPlayerSelection.mockRejectedValueOnce({ detail: "already_playing" });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play" }));
  // The selection itself also has a Cancel button, so scope to the prompt.
  const confirm = await screen.findByRole("dialog", {
    name: "Already playing",
  });
  fireEvent.click(within(confirm).getByRole("button", { name: "Cancel" }));

  expect(
    screen.queryByRole("dialog", { name: "Already playing" }),
  ).not.toBeInTheDocument();
  expect(startPlayerSelection).toHaveBeenCalledTimes(1);
});

test("an unconfigured USDX opens the setup guide instead of an error", async () => {
  startPlayerSelection.mockRejectedValueOnce({
    detail: {
      error: "usdx_not_configured",
      problems: ["'songs.directory' is not set"],
    },
  });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play" }));

  const guide = await screen.findByRole("dialog", {
    name: "No song can be started yet",
  });
  expect(guide).toHaveTextContent(/does not know where your songs are/);
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("any other failure is still a plain notice", async () => {
  startPlayerSelection.mockRejectedValueOnce({ detail: "launch_failed" });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play" }));

  // In words: the backend's own detail is never drawn.
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not start the song. Try again.",
  );
  expect(
    screen.queryByRole("dialog", { name: "No song can be started yet" }),
  ).not.toBeInTheDocument();
});

test("the automatic start counts down under the slots", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  broadcast(
    selectionWith(
      [
        { color: "blue", player: PLAYERS[0], has_card: true },
        { color: "red", player: null, has_card: false },
        { color: "green", player: null, has_card: false },
      ],
      { auto_start_at: new Date(Date.now() + 3000).toISOString() },
    ),
  );

  expect(await screen.findByText(/^Starting in \d…$/)).toBeInTheDocument();

  // The countdown ends with the selection it belongs to.
  broadcast(
    selectionWith([
      { color: "blue", player: PLAYERS[0], has_card: true },
      { color: "red", player: null, has_card: false },
      { color: "green", player: null, has_card: false },
    ]),
  );
  expect(screen.queryByText(/^Starting in/)).not.toBeInTheDocument();
});

test("somebody else picking singers is named, and can be taken over", async () => {
  openPlayerSelection.mockRejectedValueOnce({ detail: "selection_open" });
  getPlayerSelection.mockResolvedValue({
    data: {
      selection: selectionWith([
        { color: "blue", player: PLAYERS[1], has_card: false },
      ]),
    },
  });
  renderSelection();

  expect(
    await screen.findByText(/Somebody is picking singers for/),
  ).toHaveTextContent("Somebody is picking singers for Dancing Queen.");
  // Nothing to tap until the room's selection is this phone's.
  expect(screen.queryByRole("button", { name: "Alice" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Play" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Take over" }));
  const confirm = await screen.findByRole("dialog", {
    name: "Take over the selection",
  });
  expect(confirm).toHaveTextContent("loses their singers");
  fireEvent.click(within(confirm).getByRole("button", { name: "Take over" }));

  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalledTimes(2));
  expect(openPlayerSelection.mock.calls[1][0].body.force).toBe(true);
  expect(
    await screen.findByRole("button", { name: "Slot blue: empty" }),
  ).toBeInTheDocument();
});

test("a selection taken away says so and offers a fresh one", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );

  // No selection at all: closed on the host screen, or by itself after two idle
  // minutes. Nobody took anything, so nobody is blamed for it.
  broadcast(null);

  expect(screen.getByText("The selection was closed.")).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Play" })).toBeNull();

  fireEvent.click(screen.getByRole("button", { name: "Pick again" }));

  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalledTimes(2));
  // The people already on the board come back with it.
  expect(openPlayerSelection.mock.calls[1][0].body.slots).toEqual([
    { color: "blue", player_id: "aaa" },
  ]);
  expect(
    await screen.findByRole("button", { name: "Slot blue: Alice" }),
  ).toBeInTheDocument();
});

test("a selection replaced by another one is treated as taken away", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  // A take-over is a *new* selection, so the broadcast carries one — with
  // another `opened_at`, which is the only thing that tells them apart.
  broadcast(
    selectionWith([{ color: "blue", player: PLAYERS[1], has_card: false }], {
      opened_at: "2026-09-06T20:05:00.000Z",
    }),
  );

  expect(
    screen.getByText("Somebody else took over the selection."),
  ).toBeInTheDocument();
});

test("cancel gives the room's selection back", async () => {
  const onClose = vi.fn();
  renderSelection(onClose);
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  await waitFor(() => expect(releases()).toHaveLength(1));
  expectRelease(releases()[0]);
  expect(onClose).toHaveBeenCalled();
});

test("the browser's Back is Cancel: the room is given back once", async () => {
  const onClose = vi.fn();
  const { unmount } = renderSelection(onClose);
  await screen.findByRole("button", { name: "Slot blue: empty" });

  window.history.back();
  await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(releases()).toHaveLength(1));
  expectRelease(releases()[0]);

  // The unmount that follows finds the token gone.
  unmount();
  expect(releases()).toHaveLength(1);
});

test("a selection that opens after cancel is given straight back", async () => {
  let land: (() => void) | null = null;
  openPlayerSelection.mockImplementationOnce(
    async (options: { body: { slots?: SlotCreate[] } }) => {
      await new Promise<void>((resolve) => {
        land = resolve;
      });
      return {
        data: { selection: selectionFrom(options.body.slots), token: TOKEN },
      };
    },
  );
  renderSelection();
  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalled());

  // Cancelled before the room answered: there is no token to send yet, and the
  // one that lands a moment later would otherwise lock the room for two minutes
  // over a song nobody is picking.
  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
  await act(async () => {
    land?.();
  });

  await waitFor(() => expect(releases()).toHaveLength(1));
  expectRelease(releases()[0]);
});

test("a modal that simply goes away gives it back too", async () => {
  const { unmount } = renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  unmount();

  // The page may be going away with the request, so it has to outlive it.
  await waitFor(() => expect(releases()).toHaveLength(1));
  expectRelease(releases()[0]);
});

function pageTransition(name: string, persisted: boolean): void {
  const event = new Event(name);
  Object.defineProperty(event, "persisted", { value: persisted });
  act(() => {
    window.dispatchEvent(event);
  });
}

/** A page ending, the way a closing tab or a navigation away announces it. */
const pageHide = (persisted: boolean) => pageTransition("pagehide", persisted);

test("a tab that closes gives the room's selection back", async () => {
  const { unmount } = renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  // No effect cleanup runs on a closing tab, so the room would stay locked for
  // the two minutes the selection takes to expire.
  pageHide(false);

  expect(releases()).toHaveLength(1);
  expectRelease(releases()[0]);

  // The unmount that follows finds the token gone: the room is given back once.
  unmount();
  expect(releases()).toHaveLength(1);
});

test("a page back out of the back/forward cache offers to pick again", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  // Left for another site: the room is free at once, not in two minutes.
  pageHide(true);
  expect(releases()).toHaveLength(1);
  expectRelease(releases()[0]);

  // And back: this modal's token is spent, so it says so instead of offering
  // slots no tap can move.
  pageTransition("pageshow", true);
  expect(
    await screen.findByText("The selection was closed."),
  ).toBeInTheDocument();

  fireEvent.click(screen.getByRole("button", { name: "Pick again" }));
  expect(
    await screen.findByRole("button", { name: "Slot blue: empty" }),
  ).toBeInTheDocument();
  expect(openPlayerSelection).toHaveBeenCalledTimes(2);
});

test("a Play that failed while the page was away leaves nothing to press Play on", async () => {
  let refuse: (() => void) | null = null;
  startPlayerSelection.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => {
      refuse = resolve;
    });
    // Not `no_selection`, which says by itself that the selection is gone.
    throw { detail: "already_playing" };
  });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play" }));
  await waitFor(() => expect(refuse).not.toBeNull());

  pageHide(true);
  pageTransition("pageshow", true);
  await act(async () => refuse?.());

  expect(
    await screen.findByRole("button", { name: "Pick again" }),
  ).toBeInTheDocument();
  expect(screen.getByText("The selection was closed.")).toBeInTheDocument();
  // Nothing of this phone's is left that could replace the running song.
  expect(
    screen.queryByRole("dialog", { name: "Already playing" }),
  ).not.toBeInTheDocument();
});

test("a tap that failed while the page was away keeps the reason on screen", async () => {
  let refuse: (() => void) | null = null;
  setPlayerSelectionSlots.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => {
      refuse = resolve;
    });
    throw new TypeError("Failed to fetch");
  });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() => expect(refuse).not.toBeNull());

  pageHide(true);
  pageTransition("pageshow", true);
  await screen.findByText("The selection was closed.");
  await act(async () => refuse?.());

  expect(screen.getByText("The selection was closed.")).toBeInTheDocument();
  expect(
    screen.queryByText("Could not move the singers."),
  ).not.toBeInTheDocument();
});

test("a tap that failed for an earlier selection leaves the fresh one alone", async () => {
  let refuse: (() => void) | null = null;
  setPlayerSelectionSlots.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => {
      refuse = resolve;
    });
    throw { detail: "no_selection" };
  });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() => expect(refuse).not.toBeNull());

  pageHide(true);
  pageTransition("pageshow", true);
  openPlayerSelection.mockResolvedValueOnce({
    data: { selection: selectionFrom([]), token: "fresh-token" },
  });
  fireEvent.click(await screen.findByRole("button", { name: "Pick again" }));
  await screen.findByRole("button", { name: "Play" });
  await act(async () => refuse?.());

  expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
});

const FRESH_TOKEN = "fresh-token";

/** Another phone takes the room, and this one takes it back: a fresh selection
 *  with its own token and `opened_at`, nobody on its slots. */
async function takenOverAndPickedAgain(): Promise<void> {
  broadcast(selectionWith([], { opened_at: "2026-09-06T20:05:00.000Z" }));
  await screen.findByText("Somebody else took over the selection.");
  openPlayerSelection.mockResolvedValueOnce({
    data: {
      selection: selectionFrom([], { opened_at: "2026-09-06T20:06:00.000Z" }),
      token: FRESH_TOKEN,
    },
  });
  fireEvent.click(screen.getByRole("button", { name: "Pick again" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: empty"),
  );
}

test("a tap for an earlier selection leaves the fresh one's queue alone", async () => {
  const answers: ((fail: boolean) => void)[] = [];
  setPlayerSelectionSlots.mockImplementation(
    async (options: { body: { slots?: SlotCreate[] } }) => {
      const fail = await new Promise<boolean>((resolve) => {
        answers.push(resolve);
      });
      if (fail) throw new TypeError("Failed to fetch");
      return { data: selectionFrom(options.body.slots) };
    },
  );
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() => expect(answers).toHaveLength(1));
  await takenOverAndPickedAgain();
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() => expect(answers).toHaveLength(2));

  // The old tap fails while the fresh one is still on its way.
  await act(async () => answers[0](true));
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));
  await act(async () => {});
  // One at a time: Bob waits for Alice's answer.
  expect(answers).toHaveLength(2);

  await act(async () => answers[1](false));
  await waitFor(() => expect(answers).toHaveLength(3));
  expect(setPlayerSelectionSlots.mock.calls[2][0].body.token).toBe(FRESH_TOKEN);
  expect(putBody(2)).toEqual([
    { color: "blue", player_id: "aaa" },
    { color: "red", player_id: "bbb" },
  ]);
});

/** Play with Alice on blue, answered only when the test says so: `null` is a
 *  started song, anything else what the start is refused with. */
async function pressHeldPlay(
  onClose = vi.fn(),
): Promise<(refusal: unknown) => Promise<void>> {
  let answer: ((refusal: unknown) => void) | null = null;
  startPlayerSelection.mockImplementationOnce(async () => {
    const refusal = await new Promise<unknown>((resolve) => {
      answer = resolve;
    });
    if (refusal !== null) throw refusal;
    return { data: {} };
  });
  renderSelection(onClose);
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play" }));
  await waitFor(() => expect(answer).not.toBeNull());
  return (refusal) => act(async () => answer?.(refusal));
}

test.each([
  ["no_selection", { detail: "no_selection" }],
  ["already_playing", { detail: "already_playing" }],
  [
    "a setup problem",
    {
      detail: {
        error: "usdx_not_configured",
        problems: ["'songs.directory' is not set"],
      },
    },
  ],
  ["a network failure", new TypeError("Failed to fetch")],
])(
  "an old Play refused with %s leaves the fresh selection alone",
  async (_, refusal) => {
    const onClose = vi.fn();
    const answer = await pressHeldPlay(onClose);
    await takenOverAndPickedAgain();

    await answer(refusal);

    // Still picking: no other dialog, no notice, and the room still held.
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(releases()).toHaveLength(0);
    fireEvent.click(screen.getByRole("button", { name: "Bob" }));
    await waitFor(() =>
      expect(setPlayerSelectionSlots.mock.lastCall?.[0].body.token).toBe(
        FRESH_TOKEN,
      ),
    );
    await waitFor(() =>
      expect(screen.getByRole("button", { name: "Play" })).toBeEnabled(),
    );
  },
);

/** The group the next picker opens with. */
function remembered(): unknown {
  return JSON.parse(
    window.localStorage.getItem("wingman.playerSlots") ?? "null",
  );
}

test("an old Play that starts after all gives the fresh selection back", async () => {
  const onClose = vi.fn();
  const answer = await pressHeldPlay(onClose);
  await takenOverAndPickedAgain();
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Bob"),
  );

  await answer(null);

  // Alice is who sings, whoever stands on the fresh selection.
  expect(remembered()).toEqual({ blue: "aaa" });

  expect(onClose).toHaveBeenCalledTimes(1);
  expect(releases()).toHaveLength(1);
  expectRelease(releases()[0], FRESH_TOKEN);
});

test("a fresh selection that is closed says so while an old Play still waits", async () => {
  const answer = await pressHeldPlay();
  await takenOverAndPickedAgain();

  broadcast(null);

  expect(screen.getByText("The selection was closed.")).toBeInTheDocument();
  await answer({ detail: "no_selection" });
  expect(screen.getByText("The selection was closed.")).toBeInTheDocument();
});

test("a Play that starts with no selection left remembers its own group", async () => {
  const onClose = vi.fn();
  const answer = await pressHeldPlay(onClose);
  await takenOverAndPickedAgain();
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Bob"),
  );
  broadcast(null);

  await answer(null);

  expect(remembered()).toEqual({ blue: "aaa" });
  expect(onClose).toHaveBeenCalledTimes(1);
  // Closed by the room, so there was nothing to give back.
  expect(releases()).toHaveLength(0);
});

test("a tap after Play is not who is remembered as singing", async () => {
  const answer = await pressHeldPlay();
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));
  await waitFor(() =>
    expect(slot("red")).toHaveAccessibleName("Slot red: Bob"),
  );

  await answer(null);

  expect(remembered()).toEqual({ blue: "aaa" });
});

/** The two ways this phone hears that its selection is gone while Play waits. */
const CLOSED_MEANWHILE: [string, () => Promise<void>][] = [
  ["the room says so", async () => broadcast(null)],
  [
    "a tap is told so",
    async () => {
      setPlayerSelectionSlots.mockRejectedValueOnce({ detail: "no_selection" });
      fireEvent.click(screen.getByRole("button", { name: "Bob" }));
      await waitFor(() =>
        expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(2),
      );
      await act(async () => {});
    },
  ],
];

const REFUSALS: [string, unknown][] = [
  ["already_playing", { detail: "already_playing" }],
  ["a network failure", new TypeError("Failed to fetch")],
  [
    "a setup problem",
    {
      detail: {
        error: "usdx_not_configured",
        problems: ["'songs.directory' is not set"],
      },
    },
  ],
  ["no_selection", { detail: "no_selection" }],
];

test.each(
  CLOSED_MEANWHILE.flatMap(([how, close]) =>
    REFUSALS.map(([what, refusal]) => ({ how, close, what, refusal })),
  ),
)(
  "closed while Play waits ($how), then $what: it says closed",
  async ({ close, refusal }) => {
    const answer = await pressHeldPlay();
    await close();
    // Until the answer it may be this phone's own song that closed it.
    expect(
      screen.queryByText("The selection was closed."),
    ).not.toBeInTheDocument();

    await answer(refusal);

    expect(screen.getByText("The selection was closed.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Pick again" })).toBeEnabled();
    expect(screen.queryByRole("button", { name: "Play" })).toBeNull();
    // Neither *Already playing* nor the setup guide over a selection that is gone.
    expect(screen.getAllByRole("dialog")).toHaveLength(1);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  },
);

test.each(CLOSED_MEANWHILE)(
  "closed while Play waits (%s), then the song starts: the picker closes",
  async (_, close) => {
    const onClose = vi.fn();
    const answer = await pressHeldPlay(onClose);
    await close();
    expect(
      screen.queryByText("The selection was closed."),
    ).not.toBeInTheDocument();

    await answer(null);

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(remembered()).toEqual({ blue: "aaa" });
    expect(releases()).toHaveLength(0);
  },
);

test("a tap refused for a closed selection still says so once Play is over", async () => {
  const answer = await pressHeldPlay();
  await answer({ detail: "already_playing" });
  const question = screen.getByRole("dialog", { name: "Already playing" });
  fireEvent.click(within(question).getByRole("button", { name: "Cancel" }));
  setPlayerSelectionSlots.mockRejectedValueOnce({ detail: "no_selection" });
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));

  expect(
    await screen.findByText("The selection was closed."),
  ).toBeInTheDocument();
});

test("a Play that landed while the page was away closes the picker", async () => {
  const onClose = vi.fn();
  const answer = await pressHeldPlay(onClose);
  pageHide(true);
  pageTransition("pageshow", true);
  // Not lost yet: only the answer tells whether the song started.
  expect(
    screen.queryByText("The selection was closed."),
  ).not.toBeInTheDocument();

  await answer(null);

  expect(onClose).toHaveBeenCalledTimes(1);
  // The one the page sent when it was left.
  expect(releases()).toHaveLength(1);
  expectRelease(releases()[0]);
});

test.each([
  [
    "closed",
    () => FakeSocket.deliver({ event: "selection.changed", selection: null }),
  ],
  [
    "left and come back to",
    () => {
      pageHide(true);
      pageTransition("pageshow", true);
    },
  ],
])("a selection %s takes the replace prompt with it", async (_, lose) => {
  startPlayerSelection.mockRejectedValueOnce({ detail: "already_playing" });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play" }));
  await screen.findByRole("dialog", { name: "Already playing" });

  act(lose);

  expect(
    await screen.findByText("The selection was closed."),
  ).toBeInTheDocument();
  expect(
    screen.queryByRole("dialog", { name: "Already playing" }),
  ).not.toBeInTheDocument();
});

test("the countdown never reads zero", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  // The moment the selector starts the song, and the second before it: the line
  // is still on the screen, so it may not say the countdown is over.
  broadcast(
    selectionWith(
      [
        { color: "blue", player: PLAYERS[0], has_card: false },
        { color: "red", player: PLAYERS[1], has_card: false },
        { color: "green", player: null, has_card: false },
      ],
      { auto_start_at: new Date(Date.now() - 500).toISOString() },
    ),
  );

  expect(await screen.findByText("Starting in 1…")).toBeInTheDocument();
});

test("the selection this phone starts is not read as a take-over", async () => {
  let land: (() => void) | null = null;
  startPlayerSelection.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => {
      land = resolve;
    });
    return { data: {} };
  });
  const onClose = vi.fn();
  renderSelection(onClose);
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  fireEvent.click(screen.getByRole("button", { name: "Play" }));
  await waitFor(() => expect(startPlayerSelection).toHaveBeenCalled());

  // Starting the song closes the selection, and the room hears that before the
  // phone that asked for it does. Reading it as somebody else's take-over would
  // put "Pick again" on the screen for the whole time USDX takes to come up.
  broadcast(null);
  expect(
    screen.queryByText("Somebody else took over the selection."),
  ).not.toBeInTheDocument();

  await act(async () => {
    land?.();
  });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
});

test("the last configuration comes back preselected", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot red: empty" });
  fireEvent.click(slot("red"));
  fireEvent.click(screen.getByRole("button", { name: "Bob" }));
  await waitFor(() =>
    expect(slot("red")).toHaveAccessibleName("Slot red: Bob"),
  );
  // The group is remembered when it sings, not when it is picked: a selection
  // somebody gave up says nothing about who is standing at the microphones.
  fireEvent.click(screen.getByRole("button", { name: "Play" }));
  await waitFor(() => expect(startPlayerSelection).toHaveBeenCalled());

  renderSelection();

  await waitFor(() =>
    expect(
      screen.getAllByRole("button", { name: "Slot red: Bob" }),
    ).toHaveLength(2),
  );
});

test("a deleted player is not restored from the stored configuration", async () => {
  window.localStorage.setItem(
    "wingman.playerSlots",
    JSON.stringify({ blue: "gone", red: "bbb" }),
  );
  renderSelection();

  // Filtered before the request, not after the answer: an unknown player is a
  // 404 from the backend, and the room's selection would never open at all.
  await waitFor(() =>
    expect(openPlayerSelection.mock.calls[0][0].body.slots).toEqual([
      { color: "red", player_id: "bbb" },
    ]),
  );
  expect(
    await screen.findByRole("button", { name: "Slot red: Bob" }),
  ).toBeInTheDocument();
  expect(slot("blue")).toHaveAccessibleName("Slot blue: empty");
});

test("a hidden player is not offered", async () => {
  setRoster([player("aaa", "Alice"), player("bbb", "Bob", true)]);
  renderSelection();

  expect(await screen.findByRole("button", { name: "Alice" })).toBeVisible();
  expect(screen.queryByRole("button", { name: "Bob" })).toBeNull();
});

test("a hidden player is not restored from the stored configuration either", async () => {
  // The same trap a deleted player is: the assignment outlives the roster.
  window.localStorage.setItem(
    "wingman.playerSlots",
    JSON.stringify({ blue: "bbb", red: "aaa" }),
  );
  setRoster([player("aaa", "Alice"), player("bbb", "Bob", true)]);
  renderSelection();

  await waitFor(() =>
    expect(openPlayerSelection.mock.calls[0][0].body.slots).toEqual([
      { color: "red", player_id: "aaa" },
    ]),
  );
  expect(
    await screen.findByRole("button", { name: "Slot red: Alice" }),
  ).toBeInTheDocument();
  expect(slot("blue")).toHaveAccessibleName("Slot blue: empty");
});

test("a roster that is entirely hidden says so, not 'no players yet'", async () => {
  setRoster([player("aaa", "Alice", true)]);
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  expect(
    await screen.findByText(/Everybody is hidden. Show somebody/),
  ).toBeInTheDocument();
});

test("somebody who cannot reach the players page is not sent to it", async () => {
  // The page is shut under `players.manage`, so both empty lines have to split
  // on that right — "show somebody there" would be an errand this reader cannot
  // run.
  getMe.mockResolvedValue(meResponse(["players.view", "karaoke.sing"]));
  setRoster([player("aaa", "Alice", true)]);
  renderSelection();

  expect(
    await screen.findByText(/Everybody is hidden. Ask the host/),
  ).toBeInTheDocument();
});

test("a new player is created and put straight on the active slot", async () => {
  createPlayer.mockResolvedValue({ data: player("ccc", "Chris") });
  roster = [...PLAYERS, player("ccc", "Chris")];
  listPlayers
    .mockResolvedValueOnce({ data: { players: PLAYERS } })
    .mockResolvedValue({ data: { players: roster } });
  renderSelection();
  await screen.findByRole("button", { name: "Slot green: empty" });

  fireEvent.click(slot("green"));
  fireEvent.change(screen.getByLabelText("New player name"), {
    target: { value: "  Chris  " },
  });
  fireEvent.click(screen.getByRole("button", { name: "Add" }));

  await waitFor(() =>
    expect(createPlayer.mock.calls[0][0].body).toEqual({ name: "Chris" }),
  );
  await waitFor(() =>
    expect(slot("green")).toHaveAccessibleName("Slot green: Chris"),
  );
});

test("with a slot picked an already assigned player moves instead of dropping out", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );

  // Picking green first makes the tap mean "stand here", not "step off".
  fireEvent.click(slot("green"));
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));

  await waitFor(() =>
    expect(slot("green")).toHaveAccessibleName("Slot green: Alice"),
  );
  expect(slot("blue")).toHaveAccessibleName("Slot blue: empty");
});

test("the hint says what a tap does, including on a full board", async () => {
  listKaraokeSlots.mockResolvedValue({
    data: { slots: [SLOTS[0]], player_counts: [1, 2] },
  });
  openPlayerSelection.mockImplementation(
    async (options: { body: { slots?: SlotCreate[] } }) => ({
      data: {
        selection: {
          ...selectionFrom(options.body.slots),
          slots: selectionFrom(options.body.slots).slots.slice(0, 1),
        },
        token: TOKEN,
      },
    }),
  );
  setPlayerSelectionSlots.mockImplementation(
    async (options: { body: { slots?: SlotCreate[] } }) => ({
      data: {
        ...selectionFrom(options.body.slots),
        slots: selectionFrom(options.body.slots).slots.slice(0, 1),
      },
    }),
  );
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  expect(screen.getByText(/Tap a player to fill/)).toBeInTheDocument();

  fireEvent.click(slot("blue"));
  expect(screen.getByText(/Pick a player for the outlined slot/)).toBeVisible();

  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  expect(await screen.findByText(/All slots are full/)).toBeVisible();
});

test("an empty roster says so instead of showing a void", async () => {
  setRoster([]);
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  expect(await screen.findByText(/No players yet/)).toBeInTheDocument();
});

test("a long roster stays whole and still leaves the actions in reach", async () => {
  setRoster(manyPlayers(40));
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  // Every player renders, and all of them inside the one region that scrolls —
  // nothing is dropped, and nothing lands next to the pinned actions.
  const players = within(grid()).getAllByRole("button");
  expect(players).toHaveLength(40);
  expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Play" })).toBeInTheDocument();
  // The add form stays reachable next to them, however long the roster is.
  expect(screen.getByLabelText("New player name")).toBeInTheDocument();
  // Backend order, untouched: a roster that re-sorts itself is how the wrong
  // person gets picked.
  expect(players[0]).toHaveAccessibleName("Anna");
  expect(players[3]).toHaveAccessibleName("Bob");
});

test("the roster filter narrows the grid and gives it all back", async () => {
  setRoster(manyPlayers(40));
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  const filter = screen.getByLabelText("Filter players");
  // Case-insensitive substring: "Hannah" matches on the middle of the name.
  fireEvent.change(filter, { target: { value: "AnN" } });
  const matches = within(grid()).getAllByRole("button");
  expect(
    matches.map(
      (button) => button.querySelector("span:last-child")?.textContent,
    ),
  ).toEqual(["Anna", "Annalena", "Hannah"]);

  fireEvent.change(filter, { target: { value: "" } });
  expect(within(grid()).getAllByRole("button")).toHaveLength(40);
});

test("filtering hides players, it never unassigns them", async () => {
  setRoster(manyPlayers(40));
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.click(screen.getByRole("button", { name: "Anna" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Anna"),
  );

  fireEvent.change(screen.getByLabelText("Filter players"), {
    target: { value: "bob" },
  });
  expect(within(grid()).getAllByRole("button")).toHaveLength(1);
  // Still standing on the slot, out of sight.
  expect(slot("blue")).toHaveAccessibleName("Slot blue: Anna");
  expect(screen.getByRole("button", { name: "Play" })).toBeEnabled();
});

test("a filter that matches nobody says so and still offers the add form", async () => {
  setRoster(manyPlayers(40));
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  fireEvent.change(screen.getByLabelText("Filter players"), {
    target: { value: "nobody" },
  });

  // Spoken, not just drawn: the reader is in the field with the grid out of
  // view, so the one thing that changed has to reach a screen reader.
  expect(screen.getByText("No player matches that.")).toHaveAttribute(
    "role",
    "status",
  );
  expect(document.querySelector(".player-selection-players")).toBeNull();
  // Adding is exactly what an empty result invites, so the form stays.
  expect(screen.getByLabelText("New player name")).toBeInTheDocument();
  expect(screen.getByLabelText("Filter players")).toHaveValue("nobody");
});

test("a roster that never arrives is not reported as a failed search", async () => {
  // Pending forever: not the reader having mistyped a name, so it may not claim
  // nobody matched — and with no roster there is nothing to open a selection
  // with either.
  listPlayers.mockReturnValue(new Promise(() => {}));
  renderSelection();

  expect(await screen.findByRole("status", { name: "Loading" })).toBeVisible();
  expect(screen.queryByText("No player matches that.")).not.toBeInTheDocument();
  expect(openPlayerSelection).not.toHaveBeenCalled();
});

test("a short roster is offered no filter", async () => {
  setRoster(manyPlayers(12));
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  expect(within(grid()).getAllByRole("button")).toHaveLength(12);
  expect(screen.queryByLabelText("Filter players")).not.toBeInTheDocument();
});

test("the sing button in the song details opens the player selection", async () => {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  render(
    <QueryClientProvider client={client}>
      <SongDetails song={SONG} onClose={vi.fn()} />
    </QueryClientProvider>,
  );

  fireEvent.click(screen.getByRole("button", { name: "Sing" }));

  expect(
    await screen.findByRole("dialog", { name: "Player selection" }),
  ).toHaveTextContent("Dancing Queen");
});

/** The line that says the room is picking with cards. */
const SELECTOR_LINE = /A player selector is connected/;

test("a connected selector is said out loud under the slots", async () => {
  getDeviceStatus.mockResolvedValue({ data: { online: true } });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  expect(await screen.findByText(SELECTOR_LINE)).toHaveTextContent(
    "You can still change it here.",
  );
});

test("no selector in the room, nothing about one", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });

  expect(screen.queryByText(SELECTOR_LINE)).not.toBeInTheDocument();
});

/** The selection the host spin hands on: its song, Bob already on red. */
function adopted(): SelectionRead {
  return selectionWith([
    { color: "blue", player: null, has_card: false },
    { color: "red", player: PLAYERS[1], has_card: false },
    { color: "green", player: null, has_card: false },
  ]);
}

test("an adopted selection is drawn as it came, and nothing is opened", async () => {
  // Remembered slots would be what a fresh open sends; an adopted selection
  // already has its slots, and they are the room's, not this phone's memory.
  window.localStorage.setItem(
    "wingman.playerSlots",
    JSON.stringify({ blue: "aaa" }),
  );
  renderAdopted(adopted());

  expect(
    await screen.findByRole("button", { name: "Slot red: Bob" }),
  ).toBeInTheDocument();
  expect(slot("blue")).toHaveAccessibleName("Slot blue: empty");
  // Straight to picking: no request, no spinner, and Play is live on Bob.
  expect(screen.getByRole("button", { name: "Play" })).toBeEnabled();
  expect(openPlayerSelection).not.toHaveBeenCalled();
  expect(
    screen.queryByRole("status", { name: "Loading" }),
  ).not.toBeInTheDocument();
});

test("an adopted selection is written to with the token it came with", async () => {
  renderAdopted(adopted());
  // The slots are on the screen before the roster arrives — the selection came
  // with the props — so it is the roster that has to be waited for.
  fireEvent.click(await screen.findByRole("button", { name: "Alice" }));

  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(1));
  expect(setPlayerSelectionSlots.mock.calls[0][0].body.token).toBe(
    ADOPTED_TOKEN,
  );
  // Composed on what came in: Alice joins Bob rather than replacing him.
  expect(putBody(0)).toEqual([
    { color: "blue", player_id: "aaa" },
    { color: "red", player_id: "bbb" },
  ]);
});

test("play on an adopted selection starts it with that token", async () => {
  const onClose = vi.fn();
  renderAdopted(adopted(), onClose);
  await screen.findByRole("button", { name: "Slot red: Bob" });

  fireEvent.click(screen.getByRole("button", { name: "Play" }));

  await waitFor(() => expect(startPlayerSelection).toHaveBeenCalledTimes(1));
  expect(startPlayerSelection.mock.calls[0][0].body).toEqual({
    token: ADOPTED_TOKEN,
    force: false,
  });
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  // Started, so nothing is given back — and the group is remembered as usual.
  expect(releases()).toHaveLength(0);
  expect(
    JSON.parse(window.localStorage.getItem("wingman.playerSlots") ?? "{}"),
  ).toEqual({ red: "bbb" });
});

test("cancelling an adopted selection gives it back with its token", async () => {
  const onClose = vi.fn();
  renderAdopted(adopted(), onClose);
  await screen.findByRole("button", { name: "Slot red: Bob" });

  fireEvent.click(screen.getByRole("button", { name: "Cancel" }));

  await waitFor(() => expect(releases()).toHaveLength(1));
  expectRelease(releases()[0], ADOPTED_TOKEN);
  expect(onClose).toHaveBeenCalled();
});

test("an adopted selection that simply goes away is given back too", async () => {
  const { unmount } = renderAdopted(adopted());
  await screen.findByRole("button", { name: "Slot red: Bob" });

  unmount();

  await waitFor(() => expect(releases()).toHaveLength(1));
  expectRelease(releases()[0], ADOPTED_TOKEN);
});

test("an adopted selection taken over offers a fresh one on its song", async () => {
  renderAdopted(adopted());
  await screen.findByRole("button", { name: "Slot red: Bob" });

  // Another `opened_at`: a take-over, and the handed-on token died with it.
  broadcast(
    selectionWith([{ color: "blue", player: PLAYERS[0], has_card: false }], {
      opened_at: "2026-09-06T20:05:00.000Z",
    }),
  );

  expect(
    screen.getByText("Somebody else took over the selection."),
  ).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Pick again" }));

  // The adopted song and the slots as they stood, the ordinary way in.
  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalledTimes(1));
  expect(openPlayerSelection.mock.calls[0][0].body).toEqual({
    song_id: "usdb:1",
    slots: [{ color: "red", player_id: "bbb" }],
    force: false,
  });
  expect(
    await screen.findByRole("button", { name: "Slot red: Bob" }),
  ).toBeInTheDocument();
  // And the token is the new one from then on.
  fireEvent.click(await screen.findByRole("button", { name: "Alice" }));
  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(1));
  expect(setPlayerSelectionSlots.mock.calls[0][0].body.token).toBe(TOKEN);
});

test("a respin under an adopted selection renames the song the picker is about", async () => {
  // The host spin's selection came with the reel's first pick on it.
  const spun = (id: number, song: SongRead, slots: SelectionSlotRead[]) =>
    selectionWith(slots, {
      song,
      spin: {
        id,
        spun_at: stamp(),
        scope: "all",
        origin: "phone",
        revealed: false,
      },
    });
  const AFRICA: SongRead = { ...SONG, id: "usdb:2", title: "Africa" };
  renderAdopted(spun(1, SONG, adopted().slots));
  await screen.findByRole("button", { name: "Slot red: Bob" });
  expect(screen.getByText("Dancing Queen")).toBeInTheDocument();

  // Nobody stood on a slot when the selector's start button was pressed, so
  // the room spun again: the same selection, another song on it. Play starts
  // *that* song, so the head must say so.
  broadcast(
    spun(2, AFRICA, [
      { color: "blue", player: null, has_card: false },
      { color: "red", player: null, has_card: false },
      { color: "green", player: null, has_card: false },
    ]),
  );

  expect(screen.getByText("Africa")).toBeInTheDocument();
  expect(screen.queryByText("Dancing Queen")).not.toBeInTheDocument();
  // And a selection lost after that is picked again on the song that is up.
  broadcast(null);
  fireEvent.click(screen.getByRole("button", { name: "Pick again" }));
  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalledTimes(1));
  expect(openPlayerSelection.mock.calls[0][0].body.song_id).toBe("usdb:2");
});

test("a waiting phone hears that nobody is picking any more", async () => {
  openPlayerSelection.mockRejectedValueOnce({ detail: "selection_open" });
  getPlayerSelection.mockResolvedValue({
    data: { selection: selectionWith([]) },
  });
  renderSelection();
  await screen.findByText(/Somebody is picking singers for/);
  fireEvent.click(screen.getByRole("button", { name: "Take over" }));

  broadcast(null);

  expect(
    await screen.findByText("Nobody else is picking singers any more."),
  ).toBeInTheDocument();
  // The threat is over with the selection it was about.
  expect(screen.queryByRole("dialog", { name: /Take over/ })).toBeNull();
  expect(screen.queryByRole("button", { name: "Take over" })).toBeNull();
  // Offered, not taken: the phone may be back in a pocket by now.
  expect(openPlayerSelection).toHaveBeenCalledTimes(1);

  // Somebody else was faster: the wait is back, over their song.
  broadcast(
    selectionWith([], { song: { ...SONG, id: "usdb:2", title: "Africa" } }),
  );
  expect(
    await screen.findByText(/Somebody is picking singers for/),
  ).toHaveTextContent("Somebody is picking singers for Africa.");
  expect(screen.queryByRole("dialog", { name: /Take over/ })).toBeNull();

  broadcast(null);
  const pick = await screen.findByRole("button", { name: "Pick singers" });
  // Beside Cancel, where Play is.
  expect(pick.parentElement).toBe(
    screen.getByRole("button", { name: "Cancel" }).parentElement,
  );
  fireEvent.click(pick);
  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalledTimes(2));
  expect(openPlayerSelection.mock.calls[1][0].body.force).toBe(false);
  expect(
    await screen.findByRole("button", { name: "Slot blue: empty" }),
  ).toBeInTheDocument();
});

test("a guest who may not start songs is offered to log in", async () => {
  getMe.mockResolvedValue(meResponse(["songs.view"], AS.guest));
  openPlayerSelection.mockRejectedValue({
    detail: "missing_permission:karaoke.sing",
  });
  renderSelection();
  // The first refusal may be worded before `/auth/me` has said who this is.
  fireEvent.click(await screen.findByRole("button", { name: "Pick again" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "You may not start songs. Log in or ask the host for access.",
  );
});

test("a song that has left the library offers no second try", async () => {
  openPlayerSelection.mockRejectedValueOnce({
    detail: "unknown song 'usdb:1'",
  });
  renderSelection();

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "This song is no longer in the library. Pick another one.",
  );
  expect(screen.queryByRole("button", { name: "Pick again" })).toBeNull();
  expect(screen.getByRole("button", { name: "Cancel" })).toBeInTheDocument();
});

test("a player who was deleted meanwhile is left out of the next try", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  broadcast(null);
  setRoster([PLAYERS[1]]);
  openPlayerSelection.mockRejectedValueOnce({
    detail: "unknown player 'aaa'",
  });
  fireEvent.click(screen.getByRole("button", { name: "Pick again" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "One of the singers is no longer in the player list.",
  );

  const calls = openPlayerSelection.mock.calls.length;
  await waitFor(() => expect(listPlayers.mock.calls.length).toBeGreaterThan(1));
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Pick again" }));
  await waitFor(() =>
    expect(openPlayerSelection).toHaveBeenCalledTimes(calls + 1),
  );
  expect(openPlayerSelection.mock.calls[calls][0].body.slots).toEqual([]);
});

test("clearing a slot leaves the focus on that slot", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  const clear = await screen.findByRole("button", { name: "Clear slot blue" });

  clear.focus();
  fireEvent.click(clear);

  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: empty"),
  );
  expect(slot("blue")).toHaveFocus();
});

test.each([
  [
    "a guest",
    meResponse(["songs.view", "karaoke.sing", "players.view"], AS.guest),
    "Not in the list? Ask the host to add you, or create an account on the User tab.",
  ],
  [
    "an account",
    meResponse(["songs.view", "karaoke.sing", "players.view"], {
      ...AS.user,
      user: userRead({ id: "u1", username: "Fry", player_id: "aaa" }),
    }),
    "Somebody missing? Ask the host to add them.",
  ],
])(
  "%s who may add nobody reads how to get on the list",
  async (_who, me, line) => {
    getMe.mockResolvedValue(me);
    renderSelection();

    expect(await screen.findByText(line)).toBeInTheDocument();
    expect(screen.queryByLabelText("New player name")).toBeNull();
  },
);

test("a song already playing is something to wait for, without the right to stop it", async () => {
  getMe.mockResolvedValue(
    meResponse(["karaoke.sing", "players.view", "wishlist.add"], AS.guest),
  );
  startPlayerSelection.mockRejectedValueOnce({ detail: "already_playing" });
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  await screen.findByText(/Not in the list/);
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );

  fireEvent.click(screen.getByRole("button", { name: "Play" }));

  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Another song is playing. Wait until it is over, or put this one on the wishlist.",
  );
});

test("a player the host has just added is in the open list, the slots untouched", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(screen.getByRole("button", { name: "Alice" }));
  await waitFor(() =>
    expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice"),
  );
  const writesBefore = setPlayerSelectionSlots.mock.calls.length;

  setRoster([...PLAYERS, { ...PLAYERS[0], id: "new", name: "Zed" }]);
  act(() => FakeSocket.deliver({ event: "players.changed" }));

  expect(await screen.findByRole("button", { name: "Zed" })).toBeEnabled();
  expect(slot("blue")).toHaveAccessibleName("Slot blue: Alice");
  expect(openPlayerSelection).toHaveBeenCalledTimes(1);
  expect(setPlayerSelectionSlots).toHaveBeenCalledTimes(writesBefore);
});

const DUET: SongRead = {
  ...SONG,
  id: "usdb:3",
  title: "Barbie Girl",
  artist: "Aqua",
  is_duet: true,
  duet_singer_1: "Barbie",
  duet_singer_2: "Ken",
};

/** The three slots of the duet, with whoever is given on them in order. */
function duetSlots(...on: (PlayerRead | null)[]): SelectionSlotRead[] {
  return SLOTS.map((color, index) => ({
    color: color.name,
    player: on[index] ?? null,
    has_card: false,
    part: (index % 2) + 1,
  }));
}

const SAME_PART =
  "Everybody is on part 1. Move a singer to a part 2 slot to sing both parts.";

test("every slot of a duet says which part it sings, the empty ones too", async () => {
  renderAdopted(
    selectionWith(
      duetSlots(PLAYERS[0], null, PLAYERS[1]).map((slot) => ({
        ...slot,
        has_card: slot.color === "green",
      })),
      { song: DUET },
    ),
  );

  const slots = await screen.findAllByRole("button", { name: /^Slot / });
  expect(slots.map((element) => element.getAttribute("aria-label"))).toEqual([
    "Slot blue: Alice, Part 1 · Barbie",
    "Slot red: empty, Part 2 · Ken",
    "Slot green: Bob, Part 1 · Barbie, held by a card",
  ]);
  expect(slots[1]).toHaveTextContent("Part 2 · Ken");
});

test("a duet that names nobody still says the parts, and no other song does", async () => {
  renderAdopted(
    selectionWith(duetSlots(), {
      song: { ...DUET, duet_singer_1: null, duet_singer_2: null },
    }),
  );
  expect(
    await screen.findByRole("button", { name: "Slot red: empty, Part 2" }),
  ).toBeInTheDocument();

  // A respin from the room can land on a song that is no duet.
  broadcast(
    selectionWith(
      duetSlots().map((slot) => ({ ...slot, part: null })),
      { song: SONG },
    ),
  );
  expect(
    await screen.findByRole("button", { name: "Slot red: empty" }),
  ).toBeInTheDocument();
  expect(screen.queryByText(/^Part /)).not.toBeInTheDocument();
});

test("two singers on one part of a duet are told so, and Play stays on", async () => {
  renderAdopted(
    selectionWith(duetSlots(PLAYERS[0], null, PLAYERS[1]), { song: DUET }),
  );

  expect(await screen.findByText(SAME_PART)).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Play" })).toBeEnabled();

  broadcast(selectionWith(duetSlots(...PLAYERS), { song: DUET }));
  await waitFor(() =>
    expect(screen.queryByText(SAME_PART)).not.toBeInTheDocument(),
  );
});

test("a singer alone on a duet gets no hint", async () => {
  renderAdopted(selectionWith(duetSlots(PLAYERS[0]), { song: DUET }));

  await screen.findByRole("button", { name: /^Slot blue: Alice/ });
  expect(screen.queryByText(/Everybody is on part/)).not.toBeInTheDocument();
});

test("a tap that puts the second singer on the first one's part brings the hint", async () => {
  openPlayerSelection.mockImplementation(async () => ({
    data: {
      selection: selectionWith(duetSlots(), { song: DUET }),
      token: TOKEN,
    },
  }));
  setPlayerSelectionSlots.mockImplementation(
    async (options: { body: { slots: SlotCreate[] } }) => ({
      data: selectionWith(
        duetSlots(
          ...SLOTS.map(({ name }) => {
            const id = options.body.slots.find(
              (slot) => slot.color === name,
            )?.player_id;
            return PLAYERS.find((person) => person.id === id) ?? null;
          }),
        ),
        { song: DUET },
      ),
    }),
  );
  renderSelection();
  await screen.findByRole("button", { name: /^Slot blue: empty/ });

  fireEvent.click(within(grid()).getByRole("button", { name: "Alice" }));
  await screen.findByRole("button", { name: /^Slot blue: Alice/ });
  expect(screen.queryByText(SAME_PART)).not.toBeInTheDocument();

  fireEvent.click(slot("green"));
  fireEvent.click(within(grid()).getByRole("button", { name: "Bob" }));

  expect(await screen.findByText(SAME_PART)).toBeInTheDocument();
});

const YELLOW = { name: "yellow", hex: "#E7E700" };

/** The host stores other slot colors, and every phone hears of it. */
function hostSets(...slots: typeof SLOTS): void {
  listKaraokeSlots.mockResolvedValue({
    data: { slots, player_counts: [1, 2, 3, 4, 6] },
  });
  act(() =>
    FakeSocket.deliver({
      event: "setting.changed",
      key: "karaoke.player_colors",
      value: null,
    }),
  );
}

/** The element that carries a slot's color bar. */
function slotRow(color: string): HTMLElement {
  const row = slot(color).closest<HTMLElement>("[style]");
  if (row === null) throw new Error(`no color bar on ${color}`);
  return row;
}

/** The bar of that color, spelled the way jsdom reads a style back. */
function barOf(hex: string): string {
  const probe = document.createElement("div");
  probe.style.boxShadow = `inset 4px 0 0 ${hex}`;
  return probe.style.boxShadow;
}

test("a slot the host takes away while it is picked is not filled", async () => {
  renderSelection();
  await screen.findByRole("button", { name: "Slot red: empty" });
  fireEvent.click(slot("red"));

  // The host leaves two slots, one of them new.
  const reads = listKaraokeSlots.mock.calls.length;
  hostSets(YELLOW, SLOTS[0]);
  broadcast(
    selectionWith(
      ["yellow", "blue"].map((color) => ({
        color,
        player: null,
        has_card: false,
      })),
    ),
  );
  await waitFor(() =>
    expect(
      screen.queryByRole("button", { name: /^Slot red/ }),
    ).not.toBeInTheDocument(),
  );
  // The new slot has its color bar, for one read of the slots: the selection's
  // own changes cost none.
  await waitFor(() =>
    expect(slotRow("yellow").style.boxShadow).toBe(barOf(YELLOW.hex)),
  );
  expect(listKaraokeSlots).toHaveBeenCalledTimes(reads + 1);

  fireEvent.click(within(grid()).getByRole("button", { name: "Alice" }));
  await waitFor(() => expect(setPlayerSelectionSlots).toHaveBeenCalled());
  expect(putBody(0)).toEqual([{ color: "yellow", player_id: "aaa" }]);
});

test("Pick again offers no slot the host has taken away since", async () => {
  window.localStorage.setItem(
    "wingman.playerSlots",
    JSON.stringify({ blue: "bbb", red: "aaa" }),
  );
  renderSelection();
  await screen.findByRole("button", { name: "Slot red: Alice" });

  // The selection is over before the host changes the slots, so nothing brings
  // the new ones to the board that is still drawn.
  broadcast(null);
  const reads = listKaraokeSlots.mock.calls.length;
  hostSets(SLOTS[0], YELLOW);
  await waitFor(() =>
    expect(listKaraokeSlots).toHaveBeenCalledTimes(reads + 1),
  );
  await act(async () => {});
  fireEvent.click(screen.getByRole("button", { name: "Pick again" }));

  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalledTimes(2));
  expect(openPlayerSelection.mock.calls[1][0].body.slots).toEqual([
    { color: "blue", player_id: "bbb" },
  ]);
});

/** The next read of the slots stays open until the returned function is called. */
function holdSlots(...slots: typeof SLOTS): () => Promise<void> {
  let answer: () => void = () => {};
  listKaraokeSlots.mockImplementationOnce(async () => {
    await new Promise<void>((resolve) => {
      answer = resolve;
    });
    return { data: { slots, player_counts: [1, 2] } };
  });
  return () => act(async () => answer());
}

test("Pick again waits for the slots the host has just changed", async () => {
  window.localStorage.setItem(
    "wingman.playerSlots",
    JSON.stringify({ blue: "bbb", red: "aaa" }),
  );
  renderSelection();
  await screen.findByRole("button", { name: "Slot red: Alice" });
  broadcast(null);
  const answer = holdSlots(SLOTS[0], YELLOW);
  act(() =>
    FakeSocket.deliver({
      event: "setting.changed",
      key: "karaoke.player_colors",
      value: null,
    }),
  );
  const again = screen.getByRole("button", { name: "Pick again" });
  await waitFor(() => expect(again).toHaveAttribute("aria-disabled", "true"));
  fireEvent.click(again);
  await act(async () => {});
  expect(openPlayerSelection).toHaveBeenCalledTimes(1);

  await answer();
  await waitFor(() => expect(again).not.toHaveAttribute("aria-disabled"));
  fireEvent.click(again);
  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalledTimes(2));
  expect(openPlayerSelection.mock.calls[1][0].body.slots).toEqual([
    { color: "blue", player_id: "bbb" },
  ]);
});

test("Take over waits for the slots the host has just changed", async () => {
  window.localStorage.setItem(
    "wingman.playerSlots",
    JSON.stringify({ blue: "bbb", red: "aaa" }),
  );
  openPlayerSelection.mockRejectedValueOnce({ detail: "selection_open" });
  getPlayerSelection.mockResolvedValue({
    data: { selection: selectionFrom([]) },
  });
  renderSelection();
  fireEvent.click(await screen.findByRole("button", { name: "Take over" }));
  const confirm = within(
    await screen.findByRole("dialog", { name: "Take over the selection" }),
  ).getByRole("button", { name: "Take over" });
  const answer = holdSlots(SLOTS[0], YELLOW);
  act(() =>
    FakeSocket.deliver({
      event: "setting.changed",
      key: "karaoke.player_colors",
      value: null,
    }),
  );
  await waitFor(() => expect(confirm).toHaveAttribute("aria-disabled", "true"));
  fireEvent.click(confirm);
  await act(async () => {});
  expect(openPlayerSelection).toHaveBeenCalledTimes(1);

  await answer();
  await waitFor(() => expect(confirm).not.toHaveAttribute("aria-disabled"));
  fireEvent.click(confirm);
  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalledTimes(2));
  expect(openPlayerSelection.mock.calls[1][0].body).toMatchObject({
    force: true,
    slots: [{ color: "blue", player_id: "bbb" }],
  });
});

test("a picker opened after the slots changed waits for the new ones", async () => {
  window.localStorage.setItem(
    "wingman.playerSlots",
    JSON.stringify({ blue: "bbb", red: "aaa" }),
  );
  const client = newClient();
  const first = renderSelection(vi.fn(), client);
  await screen.findByRole("button", { name: "Slot red: Alice" });
  first.rerender(
    <QueryClientProvider client={client}>
      <SlotsListener />
    </QueryClientProvider>,
  );

  // Nobody reads the slots now, so the change costs no request yet.
  const reads = listKaraokeSlots.mock.calls.length;
  hostSets(SLOTS[0], YELLOW);
  expect(listKaraokeSlots).toHaveBeenCalledTimes(reads);

  let answer: () => void = () => {};
  listKaraokeSlots.mockImplementation(async () => {
    await new Promise<void>((resolve) => {
      answer = resolve;
    });
    return { data: { slots: [SLOTS[0], YELLOW], player_counts: [1, 2] } };
  });
  renderSelection(vi.fn(), client);
  await waitFor(() =>
    expect(listKaraokeSlots).toHaveBeenCalledTimes(reads + 1),
  );
  await act(async () => {});
  // The old list is still in the cache, and known to be out of date.
  expect(openPlayerSelection).toHaveBeenCalledTimes(1);

  await act(async () => answer());
  await waitFor(() => expect(openPlayerSelection).toHaveBeenCalledTimes(2));
  expect(openPlayerSelection.mock.calls[1][0].body.slots).toEqual([
    { color: "blue", player_id: "bbb" },
  ]);
});

test("a tap that lands takes the last one's failure off the screen", async () => {
  setPlayerSelectionSlots.mockRejectedValueOnce(new TypeError("no network"));
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(within(grid()).getByRole("button", { name: "Alice" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not move the singers.",
  );

  fireEvent.click(within(grid()).getByRole("button", { name: "Alice" }));

  await screen.findByRole("button", { name: "Slot blue: Alice" });
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

test("a tap leaves the reason Play was refused on the screen", async () => {
  startPlayerSelection.mockRejectedValueOnce(new TypeError("no network"));
  renderSelection();
  await screen.findByRole("button", { name: "Slot blue: empty" });
  fireEvent.click(within(grid()).getByRole("button", { name: "Alice" }));
  await screen.findByRole("button", { name: "Slot blue: Alice" });
  fireEvent.click(screen.getByRole("button", { name: "Play" }));
  expect(await screen.findByRole("alert")).toHaveTextContent(
    "Could not start the song.",
  );

  fireEvent.click(within(grid()).getByRole("button", { name: "Bob" }));

  await screen.findByRole("button", { name: "Slot red: Bob" });
  expect(screen.getByRole("alert")).toHaveTextContent(
    "Could not start the song.",
  );
});
