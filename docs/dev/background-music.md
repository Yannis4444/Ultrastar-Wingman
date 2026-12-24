# Background music

*Design, 2026-09-11. Branch `feat/background-music`. The user's decisions are in §1; everything
else is the plan the implementation builds from. Where this document and the code disagree
after the round, the code is right and this document is updated: §7 is what shipped and where
it departs from §§2–6.*

Wingman is silent between songs. A party has long gaps — somebody is picking a singer, scores
are being read, nobody has pressed Play yet — and the room goes quiet. This round plays random
songs out of the library while nobody is singing, gives the Home page's stage a **compact
player** with three modes, and puts the volumes on the Settings page in the shape sound effects
will want later.

## 1. Decisions

Made by the user, 2026-09-11:

1. **The sound comes out of the host screen browser.** One `<audio>` element on the TV's
   browser follows backend state. No server-side audio and no new dependency.
2. After a sing, the music comes back **after a configurable pause** (default 10 s), with a
   **fresh random song from the beginning**. A song interrupted by a sing is never resumed.
3. The pools are **all songs, the wishlist, the wishlist weighted, one playlist** — the reel's
   own scopes minus *favorites*, which needs an account the music does not have.
4. The Home stage becomes **one compact player**: the art on the left at 88 px, the text
   beside it, the controls underneath, and **the same height in all three modes** — a sing, the
   background song, and idle. Idle fills the art square with the Wingman logo.
5. The host TV **keeps its brand and its QR rail** and gains one quiet line naming the
   background song along the foot of the whole screen — centred on the TV, not on the stage's
   column (the user's ask of 2026-09-12), under the brand and under the scores alike, gone
   while a screen takes the whole TV. Nothing else about the idle screen changes.
6. Three capabilities: **`music.view`** (guest and up), **`music.control`** — play, pause,
   skip, volume — (account and up), **`music.manage`** — turn it on, the pool, the playlist,
   the pause — (trusted and up).
7. The **four volumes are ordinary Settings-page settings** (master, background music, the
   reel's song, sound effects), and so is the **reel switch** `sound.reel_preview` — the user
   moved it out of the gear on 2026-09-12: it is about the reel, not the background music, and
   its volume sits there (`settings.manage`, therefore, not `music.manage`; since 2026-10-22 it
   covers every selection with a song and reads *Song preview*, §3.3); **everything else
   lives on the player itself**, behind a gear.
8. A **progress line for the background song only**. A running sing still shows no time on
   phones, as it does today.

Assumptions made here, to veto — they are also listed in §7:

- The audio file plays **from byte 0**; `#START` and `#END` are karaoke marks and are ignored.
- A song with no audio file is never picked, rather than picked and skipped.
- The picker avoids the song that just played whenever the pool has another candidate.
- Only USDX takes the speakers. Music keeps playing while the room picks singers and while the
  reel spins on the TV.
- **Pause is global and survives a sing:** a room somebody silenced stays silent afterwards.
- An empty pool — a deleted playlist, every wish granted — **says so and retries**, rather than
  falling back to the whole library the way the selector's start button does.
- Changing the pool lets the current song finish; the new pool decides the next pick.
- No countdown on the phones during the pause after a sing, only a line saying it comes back.
- The progress bar does not seek, and there is no mute button: §1.6 reads play, pause, skip,
  volume.

## 2. The model

The backend owns two things: a **track** (a song, and where in it we are) and a **sink lease**
(which host tab is making the sound).

**Nothing advances a track on a timer.** `Song.duration_seconds` is `scanner.played_seconds`,
narrowed by `#START` / `#END`, so it is *not* the audio file's length and cannot drive a clock.
Only the sink's own `ended` report advances a track. Everything else in the module is a
deadline plus a one-second tick, the `devices` watchdog shape, so a test moves `_now()` and
calls `tick()` rather than sleeping.

There is **no new table**. The playing state is module state — there is one pair of speakers,
exactly as there is one `karaoke.service._running` — and the options are rows in the existing
`settings` table.

### 2.1 Import direction

The one order that works, and the reason it is worth writing down:

```
karaoke.service  ->  music.service  ->  karaoke.reel  ->  {library, songs, tags}
```

`karaoke/service.py` imports `music.service` at module level, the way it already imports
`achievements.service`. `music/service.py` imports **only the leaves** `karaoke.reel` and
`karaoke.schema` — never `karaoke.service`, and never `karaoke.selection`, which does import
`service` and would close the cycle. `karaoke/__init__.py` is a docstring, so importing `reel`
executes nothing else.

`selection._GUEST` therefore cannot be reused where it stands. It is promoted to
`tags.service.GUEST_VIEWER` and both modules read it, rather than keeping a second copy of a
constant that decides what a stranger may see.

## 3. Backend

```
sound.py                 the three volume keys and their validator (a leaf, the join_url.py rule:
                         a validator may not import settings.py back)
music/__init__.py        docstring only
music/schema.py          the read models (FastAPI-free, so events.py may import them)
music/settings.py        the private definitions (the devices/settings.py pattern)
music/service.py         the state machine, the sink lease, the tick, the four karaoke hooks
music/api.py             the ten routes
```

### 3.1 State

Module globals plus one `asyncio.Lock` and a `_now()` the tests move: `_track`, `_sink`,
`_sink_generation`, `_paused`, `_sing_running`, `_usdx_open`, `_resume_at`, `_retry_at`,
`_options`, `_volumes`.

```python
@dataclass
class _Track:
    id: str                   # the token every sink report carries
    song: SongRead            # a snapshot, like CurrentSing.song
    song_id: str
    started_at: datetime
    position_s: float         # the last known position
    position_at: datetime     # when position_s was true
    duration_s: float | None  # the real file length, once the sink says
```

One `_evaluate()` runs after every mutation and every tick and settles the status in this
order:

| status | when |
|---|---|
| `off` | `music.enabled` is false |
| `blocked` | a sing is running, or USDX stands open in its own menus (`blocked_by`) |
| `waiting` | the pause after a sing has not run out |
| `empty` | nothing to pick, and the retry deadline has not come |
| `paused` | somebody pressed pause |
| `playing` | otherwise |

The position is **extrapolated only while a sink is online and playing**. When the sink goes
away the extrapolated value is written back into `position_s` and the track **freezes** — it
must not march past its own end on a clock nobody is listening to. The track is kept, not
dropped, so `playing` with `sink_online == false` is exactly the state the phone turns into
*No screen is playing the music*.

### 3.2 Picking

`reel.pick_song(session, scope, tags.GUEST_VIEWER, playlist_id=...)`, up to three attempts,
rejecting the song that just played and any song whose `audio_file` is null. `pick_song` grows
two optional keyword arguments that default to today's behaviour:

```python
async def pick_song(session, scope, viewer, *, playlist_id=None,
                    exclude=frozenset(), require_audio=False) -> Song | None
```

The **guest viewer** is not a detail: `music.changed` rides the anonymous WebSocket, so a song
a tag hides from guests must never be in it.

*The wishlist weighted* is a weighted draw over what each song's wishes weigh, the fair-wishes
rule of [reel-weighting.md](reel-weighting.md) §3. The signature has since gained `rest_at`,
which the music never passes: the rest rule for skipped songs is the host spins' alone.

An empty pool sets `_retry_at` 30 s out and reports `empty`. A playlist that was deleted is
the same thing and **does not fall back to the whole library** — a one-off button press falling
back is a kindness, an hour of music out of the pool the host excluded is not.

### 3.3 The four hooks, and the selection's

`karaoke/service.py` calls, with no arguments and no database:

| where | call |
|---|---|
| `start_sing`, after `_running = running` and before the `KaraokeStarted` broadcast | `music.sing_started()` |
| `_finish`'s `finally`, after the `KaraokeEnded` broadcast | `music.sing_ended()` |
| `open_usdx`, after `_standalone = standalone` | `music.usdx_opened()` |
| `_standalone_exited`, after `_standalone = None` | `music.usdx_closed()` |

They **never raise** — each guards its own body and logs — because two of them run on the
launcher's exit path and music must not be able to swallow the end of a song, for the reason
`_award_achievements` already states. One guard inside music beats four `try` blocks in
karaoke.

A **forced** start runs `_stop_and_wait -> _finish -> sing_ended` (which sets the countdown)
and only then reaches `sing_started` (which clears it). That sequence is pinned by a test.

**The fifth, from `karaoke/selection.py`** (added 2026-09-12 for the reel, grown to every
selection on 2026-10-22): `music.selection_changed(selection)` from `_broadcast_locked`, the one
place every change of the room's selection passes. `selection` is a `music.SelectionPreview` —
the song being picked, `key`, `start_s` (`Song.preview_start_seconds`, read off the row in the
selection so the music needs no query under two locks), `reveal_at` and `has_audio` — or None
once there is no selection. Two kinds of selection have a song to hand over:

- **spun**: `key` `opened_at:spin.id`, new on every respin; `reveal_at` `spun_at +
  REVEAL_SECONDS`, or the moment a press landed the reel early (`_Spin.revealed_at`).
  `pick_singers` takes the spin off the selection but keeps its key and landing
  (`_Selection.preview`), so the song plays on where it is while the singers are picked — a
  landing still ahead (the route taken while the reel runs; the phone's Play waits for it)
  moves to the pick, because the TV shows the song from that moment;
- **opened with a song** (a phone's Sing, and the selector's `top_wish` press — which starts
  its selection before anybody is told it exists, so it is never heard): `key`
  `opened_at:song`, `reveal_at` the moment it opened, so the host fades it in at once.

The music keeps what it was handed (`_selection`) and works the **preview** out of it in one
step, `_settle_preview`, called from `selection_changed` and from every `_evaluate`: wanted
while the host wants it (`sound.reel_preview`, a registered Sound setting the service caches
beside the volumes), the song has a file and the speakers are free — freezing the background
track first, so it comes back where it stopped — ended otherwise. **Idempotent**: the same key,
song, start and landing again (a slot moved, a card put down, a spin moving on) leave the
preview untouched and `selection_changed` returns before reading or broadcasting anything,
which matters because a phone moving slots broadcasts the selection several times a second.
A new key — a respin, a new selection, even of the same song — is a new preview from
`start_s`. Because `_evaluate` settles it too, a sing starting ends the preview, the switch
going back on brings back the one of a selection still standing, and a selection that stood
through a sing (the next singers lined up during the song) is heard once the pause after the
song is over — `_held` keeps that one key back until `resume_delay_s`, at least
`PREVIEW_HOLD_MIN` (2 s), and the tick brings it in. Without the hold a **forced** start, which
runs `sing_ended` and then `sing_started` while the selection still stands, would swell the
next song in for the second Ultrastar Deluxe takes to open; a selection opened after the sing
is not held. The preview is independent of `enabled` and of
`status`: it is about the selection, not the soundtrack, so it plays with the music switched
off. Never raises, the hooks' rule. Import direction: `selection` → `music`, the same way as
`service` → `music`; `music` still imports only the `karaoke` leaves.

### 3.4 The sink protocol

| step | call |
|---|---|
| the host has unlocked audio and registers | `POST /music/sink` -> `{sink_id, heartbeat_interval_s, music}` |
| every 5 s | `POST /music/sink/report {sink_id, track_id, event: "progress", position_s, duration_s?}` |
| the element fired `ended` | the same route, `event: "ended"` |
| the element fired `error`, or the file 404s | the same route, `event: "error", detail` |
| `pagehide` | `POST /music/sink/release {sink_id}` -> 204, always |

All three take **`music.manage`**, not `music.control`: any phone could otherwise register
itself as the sink and pull the audio off the TV. The host session is an administrator, so this
costs it nothing.

The rules, each covering a race:

- **Every report carries the `track_id`.** A report for a track that is no longer current is
  *ignored* — 200 with the current state, never an error. That makes a retried `ended`, and an
  `ended` for a track a phone has just skipped past, harmless.
- **A report never broadcasts.** Phones extrapolate the position themselves; a WebSocket message
  per sink per five seconds is the "busy TV for nothing" `devices.changed` already refuses. The
  one exception is the first report that turns `duration_s` from null into a number, because
  that is what lets a progress bar be drawn at all.
- **Newest registration wins**, unconditionally. A host page that reloaded must not wait out a
  timeout in silence. `_sink_generation` rises, the old tab silences itself on the broadcast,
  and a 409 `not_the_sink` on its next report catches it otherwise. Releasing a stale id is a
  204 no-op — the tab is going away, an error helps nobody.
- **No report for 15 s** ends the lease. The position freezes, `sink_online` goes false, the
  track stays.
- **Only the tab holding the lease makes a sound.** The element follows the state *and* the
  lease: without a lease — a second host tab of the same browser, a claim that failed — it
  stays silent, and a broadcast carrying a `sink_generation` **newer** than its own (never
  merely different: the page's first `GET /music` may land after the claim, carrying the number
  from before it) drops the lease and unloads the file. Every report carries the lease's id, so
  `sink_online` is the app's promise that sound comes out. The lease effect keeps everything
  in its own closure — StrictMode's mount, cleanup, mount in development once left a lease
  claimed, discarded and never reported on under audible music, which read as *No screen is
  playing the music*, a position stuck at 0 that every broadcast seeked back to, and a song
  whose end nobody reported.
- **A dead lease is dropped, not nursed.** `server.ready` — the socket's first message on every
  connection — on a tab that holds a lease *may* mean the backend restarted and forgot it (a
  fresh server numbers its leases from one again, which the *newer* check above cannot see).
  The tab **probes**: one progress report, and only a 409 on that report drops the lease and
  claims a new one — never the event alone, because at load the first `server.ready` and the
  claim's own answer race, and a blind re-claim would restart the song a moment into every page
  load. A 409 `not_the_sink` on an ordinary heartbeat drops the lease and claims **nothing**,
  because two screens that both re-claimed would trade the sound every five seconds — the
  newest registration wins, and it was not ours.
- **The heartbeat goes out with or without a track.** With none — a song being sung, the
  wait after it, an empty pool — the report names no track (`"none"`), which the backend
  answers with its state and a touched lease. A heartbeat that needed a track let the lease
  lapse fifteen seconds into every sing, and the music never came back: the first report
  afterwards was the 409 that means *another screen has it*, and the tab went quiet.
- **`play()` on the element is never blind.** The autoplay unlock — the *Turn on sound* button
  and any press on the page — plays only while the state says the music should be playing, so a
  click during a sing or a pause starts nothing; and clearing the track calls `load()` after
  removing `src`, because the removed attribute alone leaves the resource in the element.
- An `error` counts as `ended` and advances; five in a row back off for a minute, so a library
  of broken files cannot spin at request speed.

### 3.5 Routes

| method | path | capability |
|---|---|---|
| GET | `/music` | `music.view` |
| POST | `/music/play` · `/music/pause` · `/music/skip` | `music.control` |
| PUT | `/music/volume` | `music.control` |
| GET · PATCH | `/music/settings` | `music.manage` |
| POST | `/music/sink` · `/music/sink/report` · `/music/sink/release` | `music.manage` |

`play` clears the pause **and** the countdown, because play means now. `pause` works in every
state, including during the countdown ("do not come back on"), and is idempotent. `skip` takes
a new track at position 0 and **keeps the paused state**. All three answer 409
`music_disabled` / `music_blocked` / `empty_pool` rather than succeeding silently: the phone
has to be able to say why nothing happened.

The two write bodies follow `devices/api.py` exactly — `model_fields_set`, then
`SettingTypeError` / `SettingValueError` mapped to 422 with the registry's own sentence.

### 3.6 Schema and the event

```python
MusicStatus = Literal["off", "blocked", "waiting", "empty", "playing", "paused"]

class MusicTrackRead:   id, song, started_at, position_s, position_at, duration_s,
                        gain_db, peak
class MusicPreviewRead: id, song, start_s, reveal_at, gain_db, peak
class MusicVolumeRead:  master, music, preview, effects
class MusicRead:        status, track, preview, blocked_by, resume_at, retry_at,
                        sink_online, sink_generation, volume, sound_effects, scope
class MusicSettings:    enabled, scope, playlist, resume_delay_s    # music.manage only
```

`music.changed` carries the whole `MusicRead`, the `selection.changed` reasoning: the host
drives its element from it and a phone that reloaded catches up without asking.

Nothing in it is guest-secret. The song was picked as a guest; the `sink_id` is only ever
returned to the tab that registered; and **`playlist_id` is deliberately left out** — an id on
an open bus could name a private list. It lives in `MusicSettings`, behind `music.manage`.

### 3.7 Settings

Registered in `settings.py`, group **Sound**, so the Settings page renders them with no new
code:

| key | type | default | says |
|---|---|---|---|
| `sound.master_volume` | int 0–100 | 100 | everything Wingman plays on the host screen |
| `sound.music_volume` | int 0–100 | 100 | the background music |
| `sound.effects_volume` | int 0–100 | 100 | the sound effects, with the switch `sound.effects` beside it (both in [sound-effects.md](sound-effects.md)) |

Private in `music/settings.py`, behind `music.manage`:

| key | type | default |
|---|---|---|
| `music.enabled` | bool | **false** |
| `music.scope` | str | `all` |
| `music.playlist` | str | `""` |
| `music.resume_delay_s` | int 0–120 | 10 |

Whether the host plays the song being picked is **not** here: `sound.reel_preview` (bool,
**true**) is a registered setting under **Sound** beside its volume `sound.preview_volume`, the
user's ruling of 2026-09-12 (it was `music.preview_on_spin` behind the gear for a day). It kept
its key when it grew from the reel's song to every selection's (2026-10-22), and the Settings
page labels it *Song preview* through `KEY_LABELS` in `frontend/src/settings.ts`, the one
exception to labels derived from the key; the service caches it as `_Options.song_preview`.
`api.update_setting` refreshes the music's caches for every `sound.MUSIC_KEYS` write, which is
what ends a playing preview when the switch goes off — and brings back the one of a selection
still standing when it goes on again.

`MUSIC_SCOPES` is the same four as `devices.settings.RANDOM_SCOPES` but declared here: the two
are free to diverge, and importing `devices` from `music` is a coupling neither needs.

`PUT /music/volume` writes the `sound.*` keys through `SettingsService` — which is how a
`music.control` holder moves a registry value without holding `settings.manage` — and emits one
`setting.changed` per key so an open Settings page stays in step. The root
`PATCH /settings/{key}` calls `music.apply_settings` for a `sound.*` key, so a volume set there
reaches the TV at once rather than at the next restart.

### 3.8 Permissions, migration, lifespan

`music.view` / `music.control` / `music.manage` go into `CAPABILITIES` and into
`_GUEST_`, `_USER_` and `_TRUSTED_CAPABILITIES` respectively. Seeing the player is a guest's,
because it is the room's own soundtrack; pausing it or turning it down is an account's, because
it silences the room for everybody; turning it on and choosing the pool is a decision about the
evening.

Migration **0034** seeds `role_permissions` per role on `0032`'s insert-if-absent pattern —
required, because `test_permissions` proves the table matches the module defaults — and creates
no table, which its docstring explains.

`app.py`'s lifespan starts the watchdog after the devices one and stops it **before
`karaoke.shutdown()`**, which kills the running song and would otherwise fire `sing_ended` into
closing sockets.

### 3.9 Tests

`conftest.py` gets an autouse `fresh_music_state`, the `fresh_devices_state` reasoning.
`test_music_state.py` drives the machine with `_now()` monkeypatched and explicit `tick()`
calls, never a sleep: a sing drops the track at once; the countdown comes due and a *different*
track starts at position 0; the forced-sing sequence clears the countdown; a second `ended` for
the same track changes nothing; a sink that stops reporting freezes the position; an empty pool
retries on its own deadline and not every tick; a song with no audio file is never picked; a
song a tag hides from guests never appears; hooks after `stop_watchdog()` are no-ops.
`test_music_api.py` covers the routes, the 409s, the two sink generations, and that a progress
report broadcasts nothing while the first `duration_s` does. The preview: the track
freezes and comes back where it stopped, the preview stands with the music off, none without
a file or with the switch off or under a sing, a sing ends it, a file naming no start plays
from 0, the same selection handed over again broadcasts nothing and re-freezes nothing, an
early landing moves `reveal_at` under the same id while a new key replaces it, a selection
lined up during a sing is heard once the pause after it is over and one under the switch
turned off once it is back on, a forced start's `sing_ended` / `sing_started` pair broadcasts
no preview in between, and a selection opened after a sing is heard at once
(`test_music_state.py`); the settings carry the switch
(`test_music_api.py`); a spun selection reaches the music with the song, its start and its
landing, survives the spin coming off with its id and landing (a pick before the landing
landing it at the pick), is restarted by a respin, and goes with the selection; a selection
opened with a song is heard at once, keeps its preview through slot writes and a card, is
replaced by a new selection of the same song, follows the switch off and on through the
Settings route and goes when the watchdog expires it; the
selector's spin is heard until its start, and `top_wish` leaves nothing behind
(`test_karaoke_selection.py`).

## 4. Frontend

### 4.1 The compact player

`components/HomeStage.tsx` and its stylesheet are rewritten in place. The file keeps its name
and its `.home-stage` class, so ui-guidelines §1.2's `--tile-bg` whitelist is untouched.
`CurrentlyPlaying.tsx` loses its `"stage"` variant and everything stage-only and becomes what
its name says: the TV's block.

> **Redesigned 2026-09-12.** The first version (264 px in every mode, a blue Sing lead over a
> separate transport row, a *Background music* eyebrow) shipped with the merge and the user
> rejected it on first sight: the head took a third of the tile and two control bars floated
> under it. What follows is the layout he chose out of three.

```
+--------------------------------------+  16px padding              [gear] top-right
| +------+  Bohemian Rhapsody          |  88px art | title (2 lines), artist, bar
| | art  |  Queen                      |
| | 88px |  ====o--------------- 1:12  |
| +------+                             |
|  (heart) [||] [>>] (o)------- (wish) |  48px row: the music's own transport
+--------------------------------------+

  over a sing: the eyebrow *Now playing* over the title, no bar, and the row is
  the song modal's heart / pink Stop / wish (SongControls.css, untouched)

  idle:            [ logo 88px ]
                  Ultrastar Wingman
        Nothing is playing. Pick a song and press play.
```

**One height in every mode**, 200 px: 16 of padding, the 88 px head, 8, and the 72 px the sing's
lead control needs — the music mode's 48 px row and the idle brand block centre in that second
track. (A first cut let the tile follow its content, 176 for the music and a little more for a
sing; the user asked for one height the same day.) Every text row carries a **declared px
`line-height`**, never `normal` (§4's warning: the same caption is 16 px in Segoe UI and 14 px in
Roboto). The head is a flex row — the art, then one column of text rows **centred beside it**,
nothing reserved for a second title line — and not a grid the art spans, because a spanned grid
hands the art's height to the rows and spreads the text down the tile. The eyebrow sets
`text-align: left` against the global centred `h1`.

| slot | singing | background music | idle |
|---|---|---|---|
| art, 88 px | `SongCover` in a button opening the song modal | the same | `LogoTile` without its black plate, centred |
| the page's `h1` | the eyebrow *Now playing* | *Background music*, `visually-hidden` — the row says what this is | *Ultrastar Wingman*, the brand line |
| title | 2 clamped lines at 1.15em | 2 clamped lines at 1.3em (the eyebrow's line is its own) | — |
| artist | the song's | the song's | the hint line |
| progress | — | the bar and the elapsed time, or *No host screen is open* | — |
| the one row | heart / pink Stop (`karaoke.stop`) / wish | heart / play-pause / skip / volume (`music.control`) / wish | none |
| the gear | top-right, `music.manage` | the same | the same |

**No blue Sing.** Singing the background song is tapping its cover: the song modal opens and
its Play is the one sing path in the app. A reader **without `music.view`** gets the hint line
alone, never *Nothing is playing* — that reader cannot know whether music is playing, so the
tile must not claim it is not.

The elapsed time ticks through a `useNow(active)` hook lifted out of `CurrentlyPlaying`'s
private `useElapsedSeconds`, so the host's sing clock and the player's music clock are one
implementation. It is **not** a live region: a per-second `role="status"` is a screen-reader
denial of service.

At 360 px: 296 px of content, less 88 art and a 12 gap, leaves 196 for the text column and 168
for the slider. Nothing wraps and nothing scrolls sideways.

### 4.2 The sink

`components/MusicSink.tsx`, mounted once in **`App.tsx`**, outside `<Routes>`, for
`auth.loaded && auth.isHost`.

**Not on the host page.** `/host/manage` is a sibling route and the host walks from it into
`/settings` and `/user/*`; a sink under any page unmounts and the music stops mid-song.
`isHost` is precisely "the host screen browser" — the flag the one-time `?hostToken=` exchange
sets — and an administrator session, so it holds the `music.manage` the sink routes want.

- **Autoplay first, registration second.** `play()` rejecting sets `blocked` in a small module
  store (`hooks/useMusicSink.ts`, the `useWingmanEvents.ts` idiom) that `Host.tsx` reads. While
  blocked the sink also installs a one-shot document `pointerdown` / `keydown` that calls
  `play()` **synchronously** — an `await` before the call spends the gesture — so any click on
  the karaoke PC unblocks it. The explicit button exists because a TV gets no clicks.
- The `sink_id` is **minted by the server**, so the page needs no random of its own
  (`crypto.randomUUID` is undefined on the plain `http://` LAN origin a host page is opened at).
  A `navigator.locks` exclusive lock named `wingman-music-sink` keeps a second tab of the same
  browser from claiming at all; across machines the newest claim wins and the loser silences
  itself when `sink_generation` moves.
- A new `track.id` sets `src` and seeks — but **only when the gap is over ~1.5 s**, so a
  heartbeat's own round trip never nudges a playing element. A host page reloaded mid-song
  comes back in the right place.
- `volume = master / 100 * music / 100`, one line in `music.ts` with its own test; the reel's
  element uses `master × preview` (`sound.preview_volume`) the same way, its own ref. A linear
  product, not a perceptual curve: any gamma makes the printed number a lie in the other
  direction, and both controls are trimmed by ear anyway.
- **The song's own loudness** (2026-10-23, [loudness.md](loudness.md) §5): each element plays
  through a Web Audio `GainNode` set to `replayGainFactor(gain_db, peak)` off the track or the
  preview — USDX's own rule, so the background, the reel and the sing are one level. A third
  multiplier, never printed, beside the plain product above. One `AudioContext` for the page
  (`musicGraph.ts`), one source node per element for its life; the node changes when the
  element is given a file (a step: the new file has paused it), glides when the same song's
  numbers move while it sounds, and never moves under a song fading out. Every play resumes
  the context (a press made before anything has played creates it, born running), the
  unlock press does it inside the gesture, and a play that resolved into a context that is not
  `running` reports `blocked` like a refused one. Without Web Audio the factor goes into
  `volume`, down only.
- The fade keys on the **state's own `playing` going true -> false**, not on `karaoke.started`:
  one code path for a sing starting, a pause, and a lost sink. ~600 ms down with
  `requestAnimationFrame`, ~300 ms back up, cancelling any running ramp. A fade **the reel
  causes** — the background going under a spin, the last reel song going under a respin — takes
  `SPIN_FADE_OUT_MS` (2.5 s) instead, the user's ask of 2026-09-12: the reel is the room's cue
  that the music is going, and the 5.5 s spin has the time. A consequence, accepted: the server
  froze the background where the spin arrived, the element plays on for the fade, and on the
  way back `seekIfDrifted` (1.5 s) seeks it *back* to the frozen spot, so the room hears the
  covered seconds again. **No reduced-motion branch** — §1.9 governs visual animation, and cutting a volume ramp makes the room's
  experience worse rather than calmer. The comment says so, so a reviewer does not "fix" it.

**The reel's song** (2026-09-12): a second hidden `<audio>` (`data-role="preview"`) for the
state's `preview`. Loaded and seeked to `start_s` the moment the preview arrives, so the file
buffers while the reel spins; at `reveal_at` on the server's clock (`parseServerTime`, already
past for a host that loaded mid-selection) it rises in over `PREVIEW_FADE_IN_MS` (1.5 s, inside
the parser's two-second lead-in); the landing timer is keyed on `id@reveal_at`, so a respin and
an early reveal both re-arm it, and a respin under a playing song fades it out (the long
fade) before the new file is cued. Since 2026-10-22 the same element plays a selection opened
with a song, whose `reveal_at` is the moment it opened — at once — and a state carrying the
same preview again leaves it alone, which is what keeps the song playing through a slot moved
or a spin moving on. A landing that comes while the last song is still fading out — a new
selection over a playing one, an early reveal inside the fade — does not cut it: the timer
marks the key due (`previewDueRef`) and the end of the fade cues and starts it. An element
with no file is never faded first, whatever its `paused` says. The background element's `shouldPlay` is false while a preview is set — it
fades out under the reel and comes back where the server froze it — and `musicPosition` on the
phones stands still for the same reason. The preview element reports nothing: the lease is
about the background track. The gesture unlock plays whichever element should be sounding.

### 4.3 The rest

- `hooks/useMusic.ts` — one shared `GET /music`, gated on `auth.loaded && can("music.view")`,
  patched from `music.changed` and never refetched.
- `music.ts` — `playerMode`, `musicPosition` (skew-safe and clamped), `effectiveVolume`,
  `replayGainFactor`, `progressPercent`, `seekIfDrifted`, so the player's branching is tested
  without rendering it.
- `musicGraph.ts` — the sink's loudness graph: the page's one `AudioContext`, the per-element
  routes, `levelOf` (the fallback's volume) and `audible`.
- `components/MusicSettingsPanel.tsx` — the gear's §5 panel modal, not an inline block: a
  fixed-height tile has no room, and §7 says complex settings get their own surface. Four rows:
  on/off, *Pick songs from*, *Playlist* (that scope only), *Wait before the music comes back*.
- `components/PrivateSettingRow.tsx` — `DeviceSettingRow` and `SecondsInput` lifted out of
  `pages/Devices.tsx` verbatim, because this is their third caller. `Devices.test.tsx` passing
  unchanged is what proves the extraction.
- `pages/Settings.tsx` — `GROUP_ORDER` gains `Sound` after `Host`, `GROUP_ICONS.Sound =
  "volume"`, and `CUSTOM_FIELDS` points all four volume keys at one `VolumeField`; the reel
  switch is an ordinary checkbox row, its label out of `labelize`'s `KEY_LABELS` (*Song
  preview*, since 2026-10-22; *Reel preview* off the key before), the sentence in its
  description.
- `pages/Host.tsx` — one quiet line, `.host-music-line`, a child of `.host-page` fixed along
  the foot of the screen: centred on the TV, as wide as the page's padding allows (one line,
  ellipsis only for the pathological title), under *Turn on sound*, and the page
  reserves its height as bottom padding (`:has(> .host-music-line)`) so tall score bars on a
  short TV shrink above it; the narrow-screen query puts it back in the flow. Under whatever
  the stage shows — the brand, the scores — and not drawn during a takeover (the badges, the
  selection), which already hide the rail. It is content, not a control, so it is not wrapped
  in the reveal-on-move overlay and adds no second idle timer. *Turn on sound* is not in the
  overlay for the same reason — `.host-controls` is invisible the moment the mouse stops
  moving, which on a TV is always — and, since 824bd65, not in `.host-rail` either, which is
  down while the room picks singers: it is fixed at the bottom centre of the screen, large and
  pulsing, over the music line, and the stage ends above it while it is drawn (ui-guidelines §7).
- `icons.tsx` — `pause`, `skip`, `volume`. No mute, so no `volume-off`. Control glyphs, so none
  joins `PICKER_ICON_NAMES`.
- `index.css` — one shared `.range-input`; there is no slider in the app today and §1.7 forbids
  a second bespoke rule per page.

## 5. Documentation

`docs/user/party/music.md` under *At the party*; a `## Sound` section in
`settings/reference.md`; a *Background music* paragraph in `people/roles.md`; the *Turn on
sound* press and the song line in `host-screen/index.md`; the new event and routes in
`integrate/events.md` and `rest-api.md`. `ui-guidelines.md` §7's *Home* and *Host* bullets and
§3's glyph table; `documentation.md`'s terminology table gains *background music*. The
CLAUDE.md map gains the module and the new frontend entries. The Home tile and the idle host
screen are both redrawn, so their screenshots are recaptured.

## 6. Order of work

1. This document.
2. Capabilities, migration 0034, the Sound settings group.
3. The `music/` module, the four hooks, the two `pick_song` arguments, the `GUEST_VIEWER`
   promotion, the lifespan wiring, and the backend tests.
4. Regenerate the API client.
5. The icons, `.range-input`, `music.ts`, `useNow`, `useMusic`, `useMusicSink`.
6. `MusicSink` and its mount — before the UI, because it is the risky half and it proves the
   contract.
7. `PrivateSettingRow`, `MusicSettingsPanel`, `VolumeField`, the Settings group.
8. `HomeStage` rewritten, `CurrentlyPlaying` stripped to the host, and the tests that break.
9. The host's quiet line and *Turn on sound*; `RolePermissions`.
10. The documentation, the map, the ADR, the docs build, the screenshots.

## 7. What shipped, and where it departs from the plan

All of §§2 to 5, with these differences, every one of them found while building it:

1. **`GET /music` picks nothing.** The plan had it settling the state, which would have been
   a song picked and never broadcast: the host screen would not have heard about it, and the
   next tick would see nothing changed and stay quiet. Picking out of nowhere is the tick's
   job alone; every other pick is somebody pressing something, and the route that served the
   press broadcasts it.
2. **The four hooks broadcast only on a visible change.** With the music switched off, which
   is the default, a sing changed nothing in `MusicRead` and still sent two `music.changed`
   messages to every phone in the room. `_changed` now guards them, the same rule the report
   path already had.
3. **`_freeze` exists, and is called *before* whatever stops the music.** Pausing and losing
   the sink both worked the position out *after* flipping the flag, and `_position` reads the
   current status, so both stored a standstill. Three call sites, one helper, and the
   docstring says which side of the change it belongs on.
4. **`_learn_duration` runs before the payload is built.** It was evaluated inside the same
   tuple as `_read()`, so the one report worth broadcasting announced the null it had just
   replaced.
5. **`_last_song_id`.** Every path to the next song clears the track first, so the picker had
   nothing to avoid repeating and `skip` could land on the song it just left.
6. **The error counter is not cleared by picking.** Every failure advances, so forgiving the
   run on each advance pinned the counter at one and a library where nothing plays would have
   spun at request speed. Playing is what forgives it.
7. **`tags.GUEST_VIEWER`** rather than a second copy in `music`: `karaoke.selection` imports
   `karaoke.service`, so its `_GUEST` could not be reached from here without closing the
   cycle §2.1 describes.

### Verified in a browser, 2026-09-12

Against a scratch instance on :8081 with three generated songs, driven in headless Chrome
over CDP (the extension was not connected):

- The host screen's `<audio>` really plays: `readyState` 4, `paused` false, `currentTime`
  advancing, `volume` 0.6 for the default 100 × 60, and the file's own duration reported back
  to the server, which is not the stored `duration_seconds`.
- Songs advance on their own: the browser played each to the end, reported `ended`, and the
  server picked another.
- `GET /songs/{id}/audio` answers `206` to a `Range` request, so seeking works.
- The player measured **264px in every mode** and scrolled nothing sideways at 390px. (That
  fixed height went with the 2026-09-12 redesign; the redesigned tile was checked at 390px in
  headless Chrome in its music and idle modes, the sing mode by its tests alone.)
- With `--autoplay-policy=document-user-activation-required` the element stays paused and the
  host screen offers **Turn on sound**; a trusted click starts it and the button goes.
- A guest was refused `PATCH /music/settings` with `missing_permission:music.manage`.

A live sing was **not** run: it starts the real Ultrastar Deluxe. The transition is covered by
`test_music_state.py` instead (the speakers go, the countdown runs, a *different* track starts
at position 0), and it stays the one thing only a real party can prove.
