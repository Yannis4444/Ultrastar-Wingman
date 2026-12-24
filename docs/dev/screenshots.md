# Taking the documentation screenshots

Every picture on the user site comes from one repeatable run. Nobody captures one by
hand. When a surface changes, the manifest row changes and the run happens again.

The rules the pictures follow are section 6 of [documentation.md](documentation.md).
This page is how to produce them. The scripts live in `docs/screenshots/`, outside the
site build root, so none of them ever ships as a site asset.

## Prerequisites

- The repo venv: `D:\git\Ultrastar-Wingman-new\venv\Scripts\python.exe`. Never system
  Python. Every Python command on this page runs from the repository root, where the
  relative `venv\Scripts\python.exe` is that same file. No extra package is needed: `httpx`,
  `websockets` and SQLAlchemy come with the backend, which `pip install -e "backend[dev]"`
  already put there.
- A built frontend. Run `npm run build` in `frontend/` once. The scratch backend serves
  `frontend/dist`, so there is no vite in this loop.
- Chrome at `C:\Program Files (x86)\Google\Chrome\Application\chrome.exe`. Pass
  `--chrome <path>` if it is somewhere else.
- The character pictures in `docs/screenshots/avatars/` (see [Avatars](#avatars)).
- The bundled firmware image, which `firmware/build.py` makes ([firmware.md](firmware.md)).
  Without its `manifest.json` no update is on offer: `selector-device` fails, and
  `selector-admin` loses its *needs update*.

## The one command

```powershell
venv\Scripts\python.exe docs\screenshots\capture.py --all
```

That seeds a scratch Wingman, drives a headless Chrome through every manifest row,
writes the PNGs, then kills every process it started and deletes the scratch directory.
It prints one summary line per id: who was looking, whether it worked, the pixel size,
and the element it waited for. A failed id is named with its reason and no file is
written.

Useful flags:

| Flag | What it does |
|---|---|
| `--id <id>` | One manifest id, starting whatever it needs |
| `--keep` | Leave the scratch instance running afterwards, for a look |
| `--chrome <path>` | Another Chrome binary |
| `--data-dir <path>` | Another scratch directory |
| `--port` / `--usdb-port` / `--cdp-port` | Other ports |

## What it starts

These are the defaults. The flags above change any of them, and everything below assumes
the values the run actually used.

| Thing | Where |
|---|---|
| Scratch data directory | `%TEMP%\wingman-screenshots` |
| Wingman backend and UI | `http://127.0.0.1:8091` |
| Stand-in USDB server | `http://127.0.0.1:8092` |
| Headless Chrome, debugging port | `9346` |
| Chrome profile | inside the scratch directory |

None of that touches the developer's own Wingman on port 8080 or their real data
directory. See [verifying.md](verifying.md) for why that matters.

The scratch directory gets a `.wingman-screenshots` marker file the moment it is created,
and the scripts delete no directory that lacks it. A mistyped `--data-dir` therefore fails
loudly instead of taking somebody's live data with it.

## How the instance is filled

`docs/screenshots/seed.py` does the seeding, and `capture.py` calls it. The order is
fixed, because each step needs the one before it:

1. The fake song library is written to disk, then the stand-in launcher beside it.
2. The stand-in USDB server and the backend start.
3. The host token is read out of the backend log and exchanged for a cookie. It is
   single use per backend start, so the capture run never exchanges it again.
4. Accounts: Leela, then Fry, then Bender. The first account an instance ever has is its
   administrator, so Leela has to come first.
5. Guest players and everybody's avatar. Scruffy is then hidden.
6. Settings: the USDX paths, the stand-in USDB address, the join URL.
7. A library scan.
8. Two parties with their sings and scores, written straight into the database.
9. The party's own permission groups (*DJs*), then who is in which: Bender in Trusted and
   DJs. Before the tags, whose editor draws one row per group.
10. Wishes, favorites, playlists, tags, comments, achievements, the two download rows.
11. The player selector: the device is created, it reports once, and only then is its
    mapping written. A slot color on a reader that never answered is refused, so the
    report has to come first.
12. The run waits until the achievements pass has counted the history and left Bender
    one song short of *Iron Lungs*.

Everything the seed learns is written to `<data dir>\screenshots.json`. `capture.py`
reads playlist, tag, group, song and player ids from there and hardcodes none of them.

The seeded clock is relative to the moment of seeding, and one thing goes stale: the
second party ended five minutes ago, so it is the party that is still going, and a
party-scoped progress bar counts it (`docs/dev/achievements.md`, *A party-scoped bar
counts the party being sung*). More than `SESSION_GAP` — six hours — after `seed.py up`,
that party is over and every such bar reads `0 / N`. Capture against a fresh instance, or
seed again before the shots that show a bar.

Dates are American in every picture, whatever region the machine that takes them is set
to: `capture.py` gives each page a script that makes `en-US` the default of the two date
functions the app uses (`AMERICAN_DATES`).

Identities are per browser context, so several can be open at once. The host uses the
seed's cookie; Leela, Fry and Bender log in over `POST /auth/login` with the placeholder
passwords in `scenario.py`; the guest browser carries no cookie at all.

## The stand-in launcher

Four rows need Ultrastar Deluxe to look like it is running: `home-playing`,
`host-playing`, `host-results` and `host-achievements`. Wingman never launches the real
program for a screenshot. `docs/screenshots/standin_usdx.py` takes its place, and the
**Program file** setting in the **Ultrastar Deluxe** group points at it.

The stand-in holds the song until a sentinel file appears, which is what lets a picture
be taken of a song that is playing. `capture.py` runs two takes:

1. Fry and Leela sing "Walking on Sunshine", which earns nobody anything. `home-playing` and
   `host-playing` are taken while it holds. Then the song is released, and the results
   appear at once, which is `host-results`. The two always score 7,659 and 6,490
   (`RESULTS_SCORES`), because the alt text of the landing page's picture names those
   numbers: change both together.
2. The history is rewound, and Bender sings the duet with Leela. It is his tenth song
   tonight and his first duet, so it earns him *Iron Lungs* and *Better Together*, two
   achievements Wingman ships with a picture. Leela earns nothing and scores higher, so
   no third badge lands. The badges take the stage before the results do, which is
   `host-achievements`.

Release, never kill: a killed stand-in is still waiting for its sentinel. Both takes are
rewound afterwards, so the instance ends where it started.

## The player selector

Five rows need a device standing in the room: `selector-admin`, `selector-device`,
`user-my-cards`, `host-picking` and `host-reel`. There is no device, so the seed writes
one and sends its report over HTTP, exactly as a real one would.

A report buys fifteen seconds of being online and no more, which is shorter than one row
takes. Those rows are therefore captured over a heartbeat: `capture.py` sends the same
report every three seconds for as long as the picture is being taken (`device_online`),
and stops when it is done. `host-picking` also opens a player selection before the page
and gives it up afterwards (`selection_open`), and `host-reel` opens a *spun* one, which
always lands on "Zombie" by The Cranberries (`REEL_SONG` in `scenario.py`): the landing
page cuts the reel out of that picture 400 pixels wide, so the title has to be a short one,
and its alt text names the song. Change the song and that text together. The spin is the
selector's own, because the TV draws the slot cards for the selector's spin alone:
`one_song_reel` sets the start button to a random song out of a playlist that holds nothing
but that one (settings put back and playlist deleted afterwards), `press_start` sends the
device's report once with the start button's counter at 1 — the heartbeat's body,
changed in place and reset before the row ends, so the next heartbeat reads as a reboot
and not a press — and the host closes the selection with a token-less `DELETE`, the host
screen's own cancel, because nobody holds a selector's token. A selection left open
answers every later `POST /karaoke/sing` with 409, so the launcher rows would all fail
behind it.

Two consequences the run handles, and neither is luck:

- The five rows stand last in the manifest, so nothing that is not about the selector is
  captured while a device is online.
- After them the run waits sixteen seconds before the launcher rows. The host screen says
  *Player selector offline* once a device that was there is gone, and that line has no
  business in `host-results`.

One phone row holds the room too. `reel-host-spin` puts the Random song page on **Host
screen** and presses **Spin** in the page itself, so the phone holds the room's selection
lock, and the row's `after` step puts the pills back on **This screen** before the tab is
closed: that is the page's one way out, and closing a headless tab is not the `pagehide`
that would give the lock back. The choice is kept per device, so the `reel` and
`playlist-reel` rows pick **This screen** first too. **Pick from** is kept per device as
well, so `reel` puts it back on **All songs**, whichever row left it on the wishlist. The row waits about six seconds
between the press and the shutter, because the phone reveals the song when the TV's reel
lands, reduced motion or not; the TV in `host-reel` lands at once under the reduced motion
every capture asks for.

To look at one of those pages by hand, keep the device online yourself:

```powershell
venv\Scripts\python.exe docs\screenshots\seed.py report --hold 60
```

## The QR code on the TV

Somebody will scan a picture of the TV. Every picture of the host screen that shows the
QR code is taken with a code that encodes `SCANNED_QR_LINK` in `capture.py`, a video
link, instead of the instance's join address. The line printed under the code stays the
real join address, `192.168.1.42:8091`.

The app is not changed for it. The swap happens in the headless browser, for every page
opened at the host viewport:

1. The page's `GET /join` request never reaches the backend. Chrome's `Fetch` domain
   answers it with the instance's own answer, with the link in place of the address. The
   app's own QR component then draws the code for the link, at its own size, quiet zone,
   colours and error correction.
2. A script that runs before the app's own (`join_line_keeper`) puts the line under the
   code back to the real address the moment the app writes the link into it. That happens
   before the browser lays the page out, so the longer line never wraps and never moves
   the standing below it.
3. `shoot` waits for that to have happened before the shutter, so a code drawn for the
   address the page falls back on while the answer is out is never photographed. Then it
   checks the line once more.

Three rows show the code: `host-screen`, `host-playing` and `host-results`. The other host
rows are takeovers or the Manage page, with no rail.

## Capturing one id

```powershell
venv\Scripts\python.exe docs\screenshots\capture.py --id songs-filter
```

With no scratch instance around, that seeds one, takes the picture and tears it down
again. With one already up (from `--keep`, or from `seed.py up`), it uses that one and
leaves it standing.

## Where the files land

`docs/user/assets/screenshots/<section>/<id>.png`, where `<section>` is the first path
segment of the manifest row's **Page** column. `home` belongs to `party/index.md`, so it
is written to `party/home.png`. Only the captured PNGs go under `docs/user/`.

Section 6 owns what a page does with it: the markup, the width, the alt text, the caption.

## Avatars

`docs/screenshots/avatars/` holds one picture per character. Ten names are expected:
`amy`, `bender`, `farnsworth`, `fry`, `hermes`, `kif`, `leela`, `scruffy`, `zapp` and
`zoidberg`, each as `.jpg`, `.jpeg`, `.png` or `.webp`.

The folder is gitignored, so the pictures are never repository content. Each one is
uploaded as it lies on disk, never cropped or re-encoded, so crop a picture by hand if it
looks wrong in the round frame. A missing picture is not an error: the seed prints a line
naming the characters it found no file for, and those players keep the app's own initials
avatar. The social preview card is the exception and is not taken at all then (see
[The social preview card](#the-social-preview-card)).

## Adding a manifest row

Two places, and a check that they agree:

1. Add the row to the manifest table in [documentation.md](documentation.md) section 6.
   Give it an id, the page it belongs to, the route, the state, the viewport, and what
   has to be visible.
2. Add an entry under the same id to `ROWS` in `docs/screenshots/capture.py`: who is
   looking, the viewport, the route, the steps that put the surface in that state, and a
   JavaScript expression that is true once the picture can be taken.

A picture that starts at a heading or a block scrolls to it with `showAtTop`. The other
helper, `show`, is `scrollIntoView`, which stops 74px short of the top: the app's
`scroll-padding-top` keeps room for a bar that sticks there (`--top-bar-height` and 8px). On
a page without such a bar, the end of the section above shows in that room, and the last
thing the picture is about can slip under the fold.

`capture.py` parses the manifest table and refuses to start when the two lists differ.
It names what is missing on either side.

## Changing the fake data

- `docs/screenshots/scenario.py` is the story: the roster, both parties with every
  score, the wishes, favorites, playlists, tags, comments and achievements. Its module
  docstring names the two rules the numbers have to keep.
- `docs/screenshots/songs.json` is the library. Five entries are fixed Easter eggs and
  must not be renamed: Sandstorm, Tequila, Rap God, Walking on Sunshine and the duet I
  Got You Babe. Zombie has to stay too: it is the song of `host-reel` (`REEL_SONG`), and
  `capture.py` does not start without it.
- `docs/screenshots/usdb_catalogue.json` is what the stand-in USDB server offers.

Re-seed after any of these. The scratch instance is not migrated, it is rebuilt.

## Checking a file before committing

Open the PNG and look for:

- The right size. A phone shot is 780x1688 pixels, a host shot is 1280x720. `capture.py`
  refuses to write anything else, so this is a second pair of eyes rather than a test.
- No browser chrome, no desktop, no clock.
- Dark theme. The app has one.
- No real data. No real name, no real path, no address of the machine it was taken on.
  The join URL under the QR code has to read `192.168.1.42:8091`, and the code itself has
  to scan as the link in [The QR code on the TV](#the-qr-code-on-the-tv).
- The avatars are pictures, not initials. Initials mean the avatar folder was empty.
- What the manifest row says has to be visible really is on screen, not merely in the
  page somewhere below the fold.

## The social preview card

`render.py` draws `docs/social-preview/card.html` into two files:

| File | Size | Where it goes |
|---|---|---|
| `social-preview.png` | 1280x640, under 1 MB | uploaded to GitHub as the picture a link to the repository shows |
| `social-preview@2x.png` | 2560x1280, about 1.3 MB | the README's first image, shown at the column's width |

Both are the same card. `render.py` draws it once at four times its size and scales that
down to each file in Chrome's canvas. Drawn at its own size, the two screens come out
aliased: their 3D transforms resample the captures again, so the screens' small text and
the QR code look uneven and soft. Nothing is sharpened afterwards, because sharpening rings
round text. The README shows the 2x file because GitHub scales the README's images in the
browser, and on a high-density screen the 1280 file would be enlarged.

`render.py` refuses a card whose logo, name, tagline or screens leave GitHub's safe area, a
line of text whose glyphs leave that area or are cut by their own box (the gradient on
*Wingman* paints only inside its box, and once cut off the g's descender), a file of the
wrong size, or an upload file of 1 MB or more, GitHub's limit. It makes both files before it
writes either.

The card's two screens are `tv.png` and `phone.png`, taken by `capture_inputs.py`
through `capture.py` with the character pictures of
[Avatars](#avatars) and a QR code that encodes the same link as every documentation
picture. The line under the code reads `192.0.2.10:8080`, a documentation address that
leads nowhere. The script refuses to start unless all ten pictures are there, because a
card with some initials among the pictures is a mix nobody chose. Take the two screens
again when the host screen or the song list changes, then render.

The card runs on its own scratch directory and ports, and the scores after its song are its
own, named in `capture_inputs.py` (`RESULTS_SCORES`) so that the card's numbers are the same
on every machine.

```powershell
venv\Scripts\python.exe docs\social-preview\capture_inputs.py
venv\Scripts\python.exe docs\social-preview\render.py
```

Render on Windows, where the app's font stack is Segoe UI. GitHub does not read the social
preview from the repository: upload `social-preview.png` by hand under **Settings → General
→ Social preview**. Not the 2x file: it is over the 1 MB limit, and GitHub recommends
1280x640.

## Cleanup if the run dies

`capture.py` kills what it started, in a `finally` block, on failure as well. If it is
killed itself, clean up by hand:

```powershell
venv\Scripts\python.exe docs\screenshots\seed.py teardown
```

That kills the backend and the stand-in USDB by the process ids in `screenshots.json`,
reaps any stand-in launcher still waiting, and deletes the scratch directory.

`seed.py` takes `--data-dir` **before** the subcommand, unlike `capture.py`, so a run on
another directory ends with `seed.py --data-dir <path> teardown`.

Chrome is not in the state file, but `capture.py` prints its process id on the way up. Look
for a leftover on the ports the run used, `netstat -ano | findstr ":8091 :8092 :9346"` for
the defaults, and kill only a process id you can attribute to this run:
`taskkill /PID <pid> /T /F`. Never by name. See [verifying.md](verifying.md) for the full
cleanup rules.
