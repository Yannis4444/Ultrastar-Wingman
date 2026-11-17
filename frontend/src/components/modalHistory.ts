import { flushSync } from "react-dom";

/**
 * The browser's Back closes the topmost dialog (ui-guidelines §5).
 *
 * Every open `Modal` is a **layer**, and the history carries one entry per
 * layer above the page's own: the same URL, the page's `history.state` spread
 * into it — React Router's `key`, `idx` and `usr`, so the router reads the very
 * same location off it — plus {@link MARK}, how many layers deep the entry is.
 * Back then lands on the entry under it, and the layer that entry no longer
 * counts is closed through its own `onClose`, exactly as its close button would.
 *
 * **Reconciled, never paired.** Nothing pushes on a mount and goes back on an
 * unmount: what a dialog's mount or unmount does is ask for a `sync`, one
 * microtask later, which compares the layers open (*wanted*) with the marker of
 * the entry the browser stands on (*actual*) and pushes or goes back by the
 * difference. A mount and an unmount in one commit — React's StrictMode double
 * mount, the song modal's Sing handing over to the player selection, a picker
 * closing into a confirmation — therefore net to nothing and keep the one
 * entry there is. Going back is asynchronous, so nothing is pushed while a
 * traversal of ours is still on its way: a close followed by an open waits for
 * the first to land, then pushes.
 *
 * **The router never sees a dialog's entry.** The `popstate` of our own
 * traversals, and of a Back between two entries of the same router entry, is
 * stopped in the capture phase before React Router's listener: no POP for the
 * page under the dialog, no re-render, no `ScrollToTop`, no request.
 *
 * What the history can hold besides, and what is done about it:
 * - an entry deeper than the layers open — Forward onto the entry a closed
 *   dialog left, a reload with a dialog open, the page a dialog's link left
 *   (the router pushed the next page on top of the dialog's entry) — is gone
 *   back over at once, so Back from that next page lands on the page the
 *   dialog was on, closed;
 * - a router REPLACE over a dialog's entry (a page redirecting while a dialog
 *   is open) is noticed at the next sync — the marker gone, the router's `idx`
 *   the same — and the replacing entry is put where the page's own was, so no
 *   stale page entry is left under it;
 * - a router navigation made while a close of ours is still on its way (a
 *   confirmation closes, its request answers, the page moves on): Chrome lets
 *   our Back land and drops a `pushState` made in the few milliseconds before,
 *   so `history.pushState` and `replaceState` are watched — passed straight
 *   through, never changed — and a write that did not survive our landing is
 *   made again, which puts the browser where the router already is;
 * - a layer whose `onClose` refuses (nothing closed) gets its entry back.
 *
 * Only a page somebody has interacted with takes part
 * (`navigator.userActivation.hasBeenActive`): Chrome's Back button skips a
 * page that pushed entries without ever being touched, which would turn a
 * dialog that opened on its own into a Back that leaves the page. Such a
 * dialog keeps the old behaviour.
 */

/** The `history.state` field an entry's layer depth is kept under. */
export const MARK = "wingmanDialog";

/** How long a traversal of ours may take before it is given up on. */
const TRAVERSAL_TIMEOUT_MS = 1000;

/** How long after our landing a write made meanwhile is looked for. */
const OVERTAKEN_SETTLE_MS = 100;

interface Layer {
  /** The dialog's current `onClose`. */
  close: () => void;
  /** 1, or 2 for a sub-view, which stands for the view under it as well. */
  count: () => number;
}

interface Snapshot {
  depth: number;
  key: unknown;
  idx: unknown;
  length: number;
}

interface Traversal {
  /** Run once it has landed, unless somebody else wrote meanwhile. */
  after?: () => void;
  timer: ReturnType<typeof setTimeout>;
}

type Method = "pushState" | "replaceState";

/** A history write of somebody else's — the router's — and where it led. */
interface Write {
  method: Method;
  state: unknown;
  href: string;
}

/** Oldest first, like `openModals`. */
const layers: Layer[] = [];
let scheduled = false;
/** Ours, on its way. */
let traversal: Traversal | null = null;
/** The wait after a landing somebody else's write overtook. */
let holding: ReturnType<typeof setTimeout> | null = null;
/** The last write somebody else made while a traversal of ours was out. */
let overtaken: Write | null = null;
/** Set around our own writes, which are never somebody else's. */
let writingOurs = false;
/** The entry the browser stood on when this module last looked. */
let seen: Snapshot = snapshot();

function currentState(): Record<string, unknown> | null {
  const state: unknown = window.history.state;
  return typeof state === "object" && state !== null
    ? (state as Record<string, unknown>)
    : null;
}

function snapshot(): Snapshot {
  const state = currentState();
  const depth = state?.[MARK];
  return {
    depth: typeof depth === "number" && depth > 0 ? depth : 0,
    key: state?.key,
    idx: state?.idx,
    length: window.history.length,
  };
}

function wanted(): number {
  return layers.reduce((sum, layer) => sum + layer.count(), 0);
}

function write(method: Method, state: unknown, url?: string): void {
  writingOurs = true;
  try {
    window.history[method](state, "", url);
  } finally {
    writingOurs = false;
  }
}

function scheduleSync(): void {
  if (scheduled) return;
  scheduled = true;
  queueMicrotask(sync);
}

/** Waits `ms` for our traversal's `popstate`; none means it is not coming. */
function giveUpAfter(ms: number): ReturnType<typeof setTimeout> {
  const timer = setTimeout(() => {
    // Nothing was there to go to, or a write cancelled it (jsdom always does,
    // Chrome sometimes). Start from what is.
    if (traversal?.timer !== timer) return;
    traversal = null;
    landed(null);
  }, ms);
  return timer;
}

function traverse(delta: number, after?: () => void): void {
  overtaken = null;
  traversal = { after, timer: giveUpAfter(TRAVERSAL_TIMEOUT_MS) };
  window.history.go(delta);
}

/** Our traversal is done (`after` says what it was for). */
function landed(after: (() => void) | undefined | null): void {
  const theirs = overtaken;
  overtaken = null;
  if (theirs === null) {
    seen = snapshot();
    after?.();
    scheduleSync();
    return;
  }
  // Somebody navigated while we were on our way. Give the browser a moment to
  // settle the two, then make sure it stands where that write put it — which
  // is also why `after` is dropped: their write says where the browser belongs.
  holding = setTimeout(() => {
    holding = null;
    // Their latest word: a push and then a redirect's replace both count.
    const last = overtaken ?? theirs;
    overtaken = null;
    const state = currentState();
    const lastKey =
      typeof last.state === "object" && last.state !== null
        ? (last.state as Record<string, unknown>).key
        : undefined;
    if (window.location.href !== last.href || state?.key !== lastKey)
      write(last.method, last.state, last.href);
    seen = snapshot();
    scheduleSync();
  }, OVERTAKEN_SETTLE_MS);
}

function sync(): void {
  scheduled = false;
  if (traversal !== null || holding !== null) return;
  const now = snapshot();
  if (
    seen.depth > 0 &&
    now.depth === 0 &&
    now.idx !== undefined &&
    now.idx === seen.idx &&
    now.key !== seen.key
  ) {
    // The router replaced a dialog's entry with a page of its own. Step back
    // onto the page's entry and put the new one in its place.
    const state: unknown = window.history.state;
    const url = window.location.href;
    traverse(-seen.depth, () => write("replaceState", state, url));
    return;
  }
  seen = now;
  const want = wanted();
  if (want > now.depth) {
    try {
      for (let depth = now.depth + 1; depth <= want; depth++)
        write("pushState", { ...currentState(), [MARK]: depth });
    } catch {
      // Safari refuses a burst of pushes; the dialog closes the old way then.
    }
    seen = snapshot();
  } else if (want < now.depth) {
    traverse(want - now.depth);
  }
}

/** Closes layers from the top until no more than `depth` are open. */
function closeTo(depth: number): void {
  let tries = wanted();
  while (layers.length > 0 && wanted() > depth && tries-- > 0) {
    const before = wanted();
    // Synchronously, so the layer it took away is gone before the next look.
    flushSync(() => layers[layers.length - 1].close());
    if (wanted() >= before) break;
  }
}

function onPopState(event: PopStateEvent): void {
  if (traversal !== null) {
    const ours = traversal;
    traversal = null;
    clearTimeout(ours.timer);
    event.stopImmediatePropagation();
    landed(ours.after);
    return;
  }
  if (holding !== null) {
    // The reader moved on before the overtaken write was looked at: the router
    // follows their move, and so does this module.
    clearTimeout(holding);
    holding = null;
    seen = snapshot();
    scheduleSync();
    return;
  }
  // A Back (or Forward) by the reader. Between two entries of one router entry
  // it is a dialog's business alone; anything else is the router's.
  const now = snapshot();
  const withinPage =
    layers.length > 0 &&
    now.key === seen.key &&
    now.idx === seen.idx &&
    now.length === seen.length;
  seen = now;
  if (withinPage) {
    event.stopImmediatePropagation();
    closeTo(now.depth);
  }
  scheduleSync();
}

/** Lets every history write through, noting one made while we traverse. */
function watch(method: Method): void {
  const native = History.prototype[method];
  window.history[method] = function (
    this: History,
    ...args: Parameters<History[Method]>
  ) {
    native.apply(this, args);
    if (writingOurs || (traversal === null && holding === null)) return;
    overtaken = {
      method,
      state: window.history.state,
      href: window.location.href,
    };
    // A traversal a write overtook lands within milliseconds or never: waiting
    // the full second would read the reader's own next Back as ours.
    if (traversal !== null) {
      clearTimeout(traversal.timer);
      traversal.timer = giveUpAfter(OVERTAKEN_SETTLE_MS);
    }
  };
}

function activated(): boolean {
  const activation = (navigator as { userActivation?: UserActivation })
    .userActivation;
  return activation === undefined || activation.hasBeenActive;
}

/**
 * Adds an open dialog as the topmost layer. Returns what takes it away again.
 * `close` and `count` are read when needed, so they may follow the dialog's
 * latest props.
 */
export function openLayer(close: () => void, count: () => number): () => void {
  if (!activated()) return () => {};
  const layer: Layer = { close, count };
  layers.push(layer);
  scheduleSync();
  return () => {
    const at = layers.indexOf(layer);
    if (at !== -1) layers.splice(at, 1);
    scheduleSync();
  };
}

/** A layer's `count` changed: a sub-view opened or closed. */
export function layersChanged(): void {
  scheduleSync();
}

/** Forgets every layer and traversal — the tests' clean slate. */
export function resetModalHistory(): void {
  layers.length = 0;
  if (traversal !== null) clearTimeout(traversal.timer);
  traversal = null;
  if (holding !== null) clearTimeout(holding);
  holding = null;
  overtaken = null;
  scheduled = false;
  seen = snapshot();
}

watch("pushState");
watch("replaceState");
// Capture, and registered at import — before React Router's listener, which is
// added when the router mounts — so a dialog's entry can be kept from it.
window.addEventListener("popstate", onPopState, true);
// A page loaded on a dialog's entry (a reload with a dialog open) has no
// dialog: the sync steps back off it.
scheduleSync();

if (import.meta.hot)
  import.meta.hot.dispose(() => {
    window.removeEventListener("popstate", onPopState, true);
    // The prototype's own methods again.
    delete (window.history as Partial<History>).pushState;
    delete (window.history as Partial<History>).replaceState;
  });
