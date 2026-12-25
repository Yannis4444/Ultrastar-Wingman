# Documentation Guidelines

Binding rules for everything Wingman publishes in words: the website under `docs/user/`,
and the text the app itself shows. Read this file before you write a page. A page that
breaks a rule here is not done.

The site is the project's website and its documentation in one. Its front page is a landing
page for somebody who has never heard of Wingman. Everything behind it is the guide.

Two audiences, two places. Never mix them.

- **The site** (`docs/user/`) is for the people who run and attend karaoke parties, plus a
  small developer section for people building around Wingman.
- **`docs/dev/`** (this folder) is how we work on the code. It never ships to the site.

Build the site from `docs/`, and only from there. From the repository root:

```powershell
venv\Scripts\python.exe -m pip install -r docs\requirements.txt
cd docs
..\venv\Scripts\python.exe -m zensical build --strict --clean
cd ..
venv\Scripts\python.exe docs\tools\check_site_links.py docs\site
```

The working directory matters. Built from anywhere else, the Wingman icon shortcodes resolve
to nothing and `--strict` still reports success. See section 13.

The last command checks the links of the landing page and the 404 page. They are templates,
and `--strict` checks Markdown pages only. `.github/workflows/docs.yml` runs both before it
publishes.

`docs/zensical.toml` sets `docs_dir = "user"`. Zensical builds every Markdown file under
`docs_dir`, whether the navigation lists it or not. Scoping the directory is what keeps
`docs/dev/` off the site. Keep it that way.

Wrong docs are worse than no docs. Whoever changes behavior updates the page in the same
branch. A feature without its page is not finished.

## 1. Audiences and where things live

| Audience | Knows | Wants | Where |
|---|---|---|---|
| Newcomer | Karaoke, maybe Ultrastar Deluxe, not Wingman | To find out what Wingman does for their party | The landing page, `docs/user/guides/` |
| Guest at a party | Nothing about Wingman | To wish for a song and sing | `docs/user/`, phone pages |
| Host | Their own PC, Ultrastar Deluxe | To run the evening | `docs/user/`, setup and host pages |
| Administrator | The host's job, plus tags, groups, achievements | To set the party up for other people | `docs/user/`, management pages |
| Integrator | HTTP, JSON, a scripting language | To build a bot, an overlay, an importer | `docs/user/integrate/` |
| Us | The code | To change it safely | `docs/dev/`, never on the site |

Write for the newcomer, the guest, the host, and the administrator by default. Assume a
phone, a browser, and no computing vocabulary. Never assume the reader knows what a session,
a capability, or a source adapter is. If a backend word leaks into a user page, rewrite it in
party language.

The landing page is `docs/user/index.md`, front matter only, drawn by
`docs/overrides/home.html`. Section 2 says what it is for and what it may look like.

The developer section is the one place where HTTP, JSON, and SQLite are fair words. Its
index page says so in its first two sentences. It documents what people can build on. It
never documents how Wingman is built.

## 2. Information architecture

`docs/user/` stays the build root. Sections are folders inside it. Every section has an
`index.md`, which the navigation shows as the section's own landing page
(`navigation.indexes`). Navigation labels are tasks or plain nouns, in sentence case, never
component names.

**Tabs** across the top name what the reader came for: Get started, Sing, Host, Help,
Developers. The sidebar shows only the chapters of the open tab, so a guest never scrolls
past the settings. A **chapter** is a group of pages in the sidebar: its label links to its
index page and carries the app's glyph for it, set as `icon: wingman/<name>` in the front
matter of that index page (section 13 has the config). Pages inside a chapter carry no icon.

Every tab holds chapters, also **Help** and **Developers**, which hold one folder each. The
sidebar leaves a tab's own index page out, so an index that stood directly in its tab was
missing from its own sidebar. A chapter is never named like its tab: the breadcrumbs would
say the word twice. The chapter of the Quick start is **Quick start**, of `help/` **Fix a
problem**, of `integrate/` **API quick start**. One page stands in a tab without a chapter:
the FAQ, under **Help**. It carries an `icon` of its own, and the sidebar draws it like a
chapter of one page.

Previous and next at the foot of a page stay inside the open tab, and call an index page by
its chapter's label (`overrides/partials/footer.html`). The last page for guests does not
lead on to the first page for hosts.

A page's address follows its folder, not its tab. A page may therefore sit in a tab its
folder does not suggest: `songs/download.md` is a setup step under **Get started**, and
`party/music.md` is a host's job under **Host**. Move a page between tabs in the `nav` of
`docs/zensical.toml` and leave the file where it is, and no link breaks. A page stands in
exactly one tab, so a page that serves both a singer and an administrator is written for the
reader of its tab and links to the other.

Section index pages are short. They say what the section covers, who it is for, and link to
its pages in reading order. A section index is allowed to hold real content when the section
is small.

### Target structure

| Tab | Folder | File | Nav label | Audience | Purpose | Type |
|---|---|---|---|---|---|---|
| (none) | (root) | `index.md` | (not in the navigation) | Newcomer | What Wingman does for a party, and where to download it | Landing page |
| Get started | `start/` | `index.md` | Quick start | Host | The Quick start: from the download to the first song | How-to |
| Get started | `start/` | `install.md` | Install Wingman | Host | Which download, install, start, update, uninstall, bringing an Ultrastar Deluxe along | How-to |
| Get started | `start/` | `ultrastar-deluxe.md` | Use your own Ultrastar Deluxe | Host | Point Wingman at an installation, the song folder, evening out the volume | How-to |
| Get started | `songs/` | `download.md` | Download songs | Host | The USDB account, search, download, the queue | How-to |
| Get started | `start/` | `join.md` | Connect phones | Host | The QR code, the address, what a guest may do | How-to |
| Get started | `guides/` | `index.md` | Guides | Newcomer | Which guide answers which question | Index |
| Get started | `guides/` | `phone-remote.md` | Control it from your phone | Newcomer | What phones can do with Ultrastar Deluxe, what it needs, what it does not do | Explanation |
| Get started | `guides/` | `songs.md` | Where to get songs | Newcomer | What a song is, own folders, USDB, freely licensed songs | Explanation |
| Get started | `guides/` | `karaoke-party.md` | A karaoke party at home | Newcomer | The equipment, the evening, the cost, the limits | Explanation |
| Sing | `party/` | `index.md` | At the party | Everyone | Join, find a song, wish or sing, and where to read on | Index |
| Sing | `party/` | `wishlist.md` | Wish for a song | Everyone | Add a wish, read the list, take one back | How-to |
| Sing | `party/` | `sing.md` | Start a song | Everyone | Pick singers and colors, start it, what happens then | How-to |
| Sing | `party/` | `reel.md` | Pick a random song | Everyone | The reel on the phone and on the TV, and what it picks from | How-to |
| Sing | `songs/` | `index.md` | The song list | Everyone | Search, sort, filter, and the songs you do not see | How-to |
| Sing | `songs/` | `song.md` | Open a song | Everyone | What each button on a song does, tagging, commenting | How-to |
| Sing | `songs/` | `playlists.md` | Playlists | Everyone | Make one, fill it, share it, spin it | How-to |
| Sing | `scores/` | `index.md` | Scores | Everyone | Where scores come from, what a party is, which parties you see | Index |
| Sing | `scores/` | `party.md` | A party's scores | Everyone | The ranking, the charts, one sing, naming a party, correcting a score | How-to |
| Sing | `scores/` | `share.md` | Share a picture | Everyone | The cards of a party, a score, a singer's stats, and a badge | How-to |
| Sing | `scores/` | `your-scores.md` | Your own scores | Singer | The record on the user page and All my scores | How-to |
| Sing | `achievements/` | `index.md` | Achievements | Everyone | The 35 included achievements, why a badge did not come, your badges | Reference |
| Host | `host-screen/` | `index.md` | The host screen | Host | Putting it on the TV, what it shows, its controls and keys, managing from it | How-to |
| Host | `party/` | `music.md` | Background music | Host | Turning it on, the pool, the controls, the volumes, the song being picked | How-to |
| Host | `people/` | `index.md` | People | Everyone | Accounts, guests, players, and logging in | Index |
| Host | `people/` | `players.md` | Players and avatars | Host | Adding, pictures, hiding, deleting, a forgotten password | How-to |
| Host | `people/` | `groups.md` | Groups and permissions | Administrator | What a group is, the built-ins and Trusted, making and deleting one, and where the exact rights live | How-to |
| Host | `people/` | `single-sign-on.md` | Single sign-on | Administrator | Logging in through an identity provider | How-to |
| Host | `tags/` | `index.md` | Tags | Administrator | Making a tag, who sees it, hiding songs, the eight built-ins | How-to |
| Host | `songs/` | `fix-or-delete.md` | Fix or delete a song | Administrator | The details editor, deleting a song folder | How-to |
| Host | `achievements/manage/` | `index.md` | Achievements | Administrator | Settings, order, hiding, switching off, archives | How-to |
| Host | `achievements/manage/` | `create.md` | Make an achievement | Administrator | The editor and its conditions, with the worked example | How-to |
| Host | `achievements/manage/` | `picture.md` | Make a badge picture | Administrator | The prompt kit and the reference badge for a picture that matches the included set | How-to |
| Host | `selector/` | `index.md` | Player selector | Host | What the box is, how an evening runs with it, what it takes to build | Index |
| Host | `selector/` | `build.md` | Build the box | Host | Parts, the wiring table, the layouts, the hardware that gives trouble | How-to |
| Host | `selector/` | `setup.md` | Set up the box | Administrator | The wizard, a step that fails, updating the firmware | How-to |
| Host | `selector/` | `cards.md` | Cards and settings | Administrator | Assigning and claiming cards, unknown cards, the selector's settings | How-to |
| Host | `settings/` | `index.md` | Settings | Host | Every setting with its default, one table per group | Reference |
| Host | `settings/` | `backup.md` | Back up and restore | Administrator | Downloading a backup, restoring one, taking a restore back, moving to another PC | How-to |
| Help | `help/` | `index.md` | Fix a problem | Everyone | Symptom, cause, fix, and the way to the other help pages | Index |
| Help | `help/` | `ultrastar-deluxe.md` | Ultrastar Deluxe problems | Host | The setup and launch failures, missing scores, `config.ini` | How-to |
| Help | `help/` | `downloads.md` | Download problems | Host | A failed download's reason, a YouTube login for yt-dlp, the USDB login, yt-dlp options | How-to |
| Help | `help/` | `faq.md` | Questions and answers | Everyone | Short answers that link to the owner of each fact | FAQ |
| Developers | `integrate/` | `index.md` | API quick start | Integrator | The API quick start, and who the section is for | Index |
| Developers | `integrate/` | `recipes.md` | Recipes | Integrator | Four scripts to copy: Discord, OBS, a wish by title, a CSV export | How-to |
| Developers | `integrate/` | `rest-api.md` | The REST API | Integrator | The schema, the families of endpoints, starting a song, errors | Reference |
| Developers | `integrate/` | `authentication.md` | Authenticate a script | Integrator | Logging in, the guest cookie, the host token, capabilities | How-to |
| Developers | `integrate/` | `events.md` | Live events | Integrator | The WebSocket endpoint and its events | Reference |
| Developers | `integrate/` | `devices.md` | Player selector devices | Integrator | The device token, the report endpoint, and the serial console | Reference |
| Developers | `integrate/` | `files.md` | Files and configuration | Integrator | Environment variables, the data folder, backup, the database, song files | Reference |

An index page's label is the label of its chapter. The landing page and the FAQ are the two
pages outside the four types of section 3.

A page with less than about 25 lines of real content folds into its section index. Say so in
the bundle report instead of shipping a stub. Do not add a page outside this table without
the user's agreement.

### Every surface has a page

Each route in `frontend/src/App.tsx` is described somewhere in the table above. Check the
list before you claim a section is done:

| Route | Page that describes it |
|---|---|
| `/` | `party/index.md`, plus `party/wishlist.md` for the wishlist, `party/sing.md` for a running song, and `party/music.md` for the background music |
| `/spinner` | `party/reel.md` |
| `/songs` | `songs/index.md`, plus `songs/song.md` and `songs/fix-or-delete.md` for an open song |
| `/songs/playlists`, `/songs/playlists/:id` | `songs/playlists.md` |
| `/songs/playlists/:id/manage` | `songs/playlists.md` |
| `/songs/playlists/:id/spinner` | `party/reel.md`, linked from `songs/playlists.md` |
| `/usdb` | `songs/download.md` |
| `/scores` | `scores/party.md`, and `scores/share.md` for the cards |
| `/user` | `people/index.md` signed out, `scores/your-scores.md` and `achievements/index.md` signed in, and `selector/cards.md` for the **My cards** block |
| `/user/stats` | `scores/your-scores.md`, and `scores/share.md` for the cards |
| `/user/accounts` | `people/players.md`, and `people/groups.md` for who is in which group |
| `/user/groups`, `/user/groups/new`, `/user/groups/:id` | `people/groups.md` (`/user/permissions` redirects to `/user/groups`) |
| `/user/tags`, `/user/tags/new`, `/user/tags/:id` | `tags/index.md`, the built-ins included |
| `/user/achievements`, `/user/achievements/new`, `/user/achievements/:id` | `achievements/manage/index.md` and `achievements/manage/create.md` |
| `/user/devices` | `selector/cards.md` for the cards and the selector's settings, and `selector/setup.md` for the devices |
| `/user/devices/new` | `selector/setup.md` |
| `/user/devices/:id` | `selector/setup.md` |
| `/user/backup` | `settings/backup.md` |
| `/settings` | `settings/index.md` |
| `/host` | `host-screen/index.md`, and `selector/index.md` for the stage while the cards pick |
| `/host/manage` | `host-screen/index.md`, under "Manage from the TV" |

### Fact owners

A fact that several pages touch has one owner. The owner explains it, and every other page
says it in one sentence at most and links there. Change a fact on its owner first, then
search the other pages for it.

| Fact | Owner |
|---|---|
| A song from **Sing** to its results: picking singers, starting, stopping | `party/sing.md` |
| Where scores come from, six hours without a song end a party, a stopped song scores nothing | `scores/index.md` |
| Share cards | `scores/share.md` |
| What the reel picks from, weighted wishes | `party/reel.md` |
| Adding a wish, taking one back, the wishlist trash | `party/wishlist.md` |
| Background music, the song preview, the volumes | `party/music.md` |
| Search, sort, filter, and the songs a tag hides | `songs/index.md` |
| Heart, wish, and Sing on a song | `songs/song.md` |
| Making a tag, who sees it, the built-in marks | `tags/index.md` |
| The TV after a song, the host screen's keys | `host-screen/index.md` |
| What a guest may do without an account, the address in the QR code | `start/join.md` |
| The first account is the administrator, keeping scores sung as a guest | `people/index.md` |
| Hiding a player, a forgotten password | `people/players.md` |
| What a group may do | `people/groups.md` |
| Searching USDB, the USDB account, the download queue | `songs/download.md` |
| A failed download, yt-dlp options | `help/downloads.md` |
| Pointing Wingman at Ultrastar Deluxe, the song folder, loudness | `start/ultrastar-deluxe.md` |
| The Ultrastar Deluxe version Wingman needs, paths that are not plain ASCII, `config.ini`, the setup banner | `help/ultrastar-deluxe.md` |
| Wi-Fi, port, firewall, the host link | `help/index.md` |
| Cards and the selector's settings | `selector/cards.md` |
| Backing up and restoring, what is in a backup and what is not | `settings/backup.md` |
| Environment variables, the data folder, the backup file's format, how song folders are read | `integrate/files.md` |

The app links to `help/downloads.md` from the **Browser cookies** and **Extra yt-dlp
options** settings and from a failed download, to `start/join.md` from the **Address for
phones** setting, to `people/single-sign-on.md` from the **Offer single sign-on**
setting, to `selector/build.md` from the **Build** step of the player selector's setup, and
to `settings/backup.md` from the **Backup** page while it names the folder of replaced data
(`DOCS_LINKS` in `frontend/src/links.ts`). Keep those pages and the headings the
links name, or change `DOCS_LINKS` in the same commit: `links.test.ts` fails otherwise.

### Merged pages and their redirects

A page that is merged into another or moved leaves its address behind. Give it a line in
`[project.plugins.redirects.redirect_maps]` in `docs/zensical.toml`, old path to new path,
both relative to `docs_dir`. The build writes a stub at the old address that sends the
reader on and keeps the `#heading` they followed.

| Old page | Goes to |
|---|---|
| `songs/filter.md` | `songs/index.md` |
| `host-screen/manage.md` | `host-screen/index.md` |
| `settings/reference.md` | `settings/index.md` |
| `tags/built-in.md` | `tags/index.md` |

The old Overview needs no line, because the landing page took its address. What it said is
in `start/index.md` and `people/index.md`.

Keep the old text where it is still true and still short. Rewriting a correct paragraph into
a different correct paragraph wastes review time.

### The landing page and the guides

**The landing page** is for the host who has never heard of Wingman. Its headline and the
paragraph under it say what Wingman is, for what, and for whom: it names karaoke and
Ultrastar Deluxe, and it says that guests pick and start songs on their own phones. A slogan
is not a headline. The page leads to the download and the Quick start. Its text stands in
`docs/overrides/home.html`, its look in `docs/user/assets/landing/home.css`, and the scroll
reveals in `home.js` beside it. Its copy obeys section 4. Every claim on it has to be true
today and is verified against the running app, like a page of the guide.

What it holds and what it looks like was decided with the owner:

- A centered hero with the TV and one phone, standing side by side.
- **How it works**: the phones, the karaoke PC and the TV as three stations, with what
  connects them. It says that the microphones are connected to the PC and that a phone is
  not one. Under it, the credit: Ultrastar Deluxe and USDB are separate projects that
  Wingman builds on, each named with its link. The same credit stands in the footer.
- **Features**: cards with real screenshots, out of the manifest in section 6. Only the hero
  shows whole devices. A card shows pieces of a screen at close to their real size, so its
  text can be read: the part that proves the card's claim, and where the card says two
  things, a second piece in front of the first (a panel, or what the TV shows about it).
- **What your guests get**, a plain list, beside a share picture.
- **Set it up**: what you need (the PC, the microphones, the Wi-Fi), then three steps.
- **FAQ**, five to seven questions a host would ask before installing.
- **Download** at the end, and short: the heading, one line, and the button. **Star on
  GitHub** is not here: it is the hero's second, quiet button, beside **Download for
  Windows**, with no star count and no widget. Three short lines stand beside the download
  button: which file to take, that Windows asks before
  it runs the unsigned setup, and the beta note. Everything else about a download is on
  `start/install.md`, which owns those facts.
- Section headings are plain words a visitor scans for.
- Scroll reveals are subtle, and each block moves once. Without the script, or with reduced
  motion, the page is complete and still.
- No eyebrow lines above headings, no two-tone or gradient headings, no glow, no emoji, no
  row of numbers, no interactive demo.
- System fonts, and no request to a third party.

**The Download buttons** in the bar and the hero lead to the Download block on the page, and
only the button there leads to the releases page. The block says which file to take, so
nobody lands on a list of three files without a word. No link names a versioned file: it
would be stale after every release.

**The bar at the top** is shared with the documentation pages: the same height, color, logo
size, name, GitHub link, and Download button. Change it in `home.css` and in the
documentation header together.

**The beta note** is one calm line: Wingman is in beta, and the host screen says when an
update is out. It is never a warning. How to keep a way back is on
`start/install.md`, and where to report a bug on `help/index.md`.

The questions are data: the `faq` list in the front matter of `docs/user/index.md`. The page
prints them, and `partials/seo.html` turns the same list into the FAQPage structured data.
Change a question there and nowhere else. The long list of questions is `help/faq.md`.

Links inside a template are checked by `docs/tools/check_site_links.py`, not by `--strict`.
It checks every picture of a `srcset` too.

**The landing page's pictures** are its own files, not the documentation screenshots. A
screenshot is a whole screen, 780 or 1280 pixels wide, and a card shows a piece of one at
400 pixels at the most. `docs/tools/make_landing_images.py` cuts each piece out of its
screenshot (a crop box in the screenshot's own pixels), resizes it to the widths its
`srcset` names, and writes WebP files to `docs/user/assets/landing/img/` as
`<name>-<width>.webp`. The whole page weighs about 250 KB at 1x that way, against 3 MB with
the PNGs.

- The outputs are committed, and the build never runs the script. Run it again when a
  screenshot the page uses is taken anew, or when a badge picture or the logo changes.
- Pillow is not a dependency. Install it into a throwaway folder outside the repository and
  point `PYTHONPATH` at it, as `installer/make_icon.py` does. The script's first lines show
  the commands.
- A new picture on the page is a new entry in the script's `PICTURES` list, at the widths
  the template's `srcset` asks for. Give every `<img>` its `width` and `height`, a `sizes`
  that matches the layout, and `loading="lazy" decoding="async"`. Only the hero pictures
  load eagerly, and the TV there carries `fetchpriority="high"` and a preload link with the
  same `imagesrcset` and `imagesizes`.
- A phone or a TV is the `.device` component of `home.css`, and only the hero uses it: the
  frame is the picture's own border in container units, so the bezel and the corner scale
  with the device. Do not give a frame a pixel radius.
- A card's picture is a `.piece`: no device around it, a hairline, a corner like the app's
  own panels, and a soft shadow. These rules keep the grid one system:
    - Cut a piece along the app's own lines: a panel's edge, or the hairline between two
      rows. Never through a row or a line of text.
    - Every piece is whole. The card never cuts one, and nothing fades out.
    - At most two pieces on a card. The second stands in front of the lower right corner
      of the first, and its top edge falls between two rows of the piece behind it (the
      `lap` of the template's `piece` macro, in percent of the card's width).
    - A piece is a real part of a real screenshot. Nothing is redrawn, recolored, tilted,
      or put together from two states the app never shows.
    - No picture twice. The hero shows the results screen whole, so the host screen card
      shows its stage alone: the song and the singers' scores. The picture of a badge
      moment and the row of badges beside it show different badges.
    - The `alt` text says what the piece shows, not which screen it was cut from.
  When a screenshot is taken anew and the screen's layout has moved, check the crop boxes:
  look at the written files before committing them.

**The guides** (`guides/`) answer a search question for somebody who has never heard of
Wingman: how to control Ultrastar Deluxe from a phone, where songs come from, what a karaoke
party at home needs. They explain and link. They never repeat a step list that a how-to
owns. The tone is neutral, and what Wingman or Ultrastar Deluxe cannot do is stated plainly.
No comparison with another product without the user's agreement.

## 3. Page types and skeletons

Four types, after Diataxis. One type per page. A page that teaches and lists at the same time
is two pages.

**How-to.** Most user pages. Title names the task with a verb: "Download songs", "Fix or
delete a song". Skeleton:

1. `# Title` in sentence case.
2. One or two sentences: what this does and when you want it. No history, no promises.
3. A screenshot, if the surface is new to the reader (see section 6).
4. Numbered steps. One action per step. The condition first: "If the song has no video, pick
   another version." Bold every label exactly as the app spells it.
5. What you see when it worked.
6. The exceptions, as short `##` sections or a note.

**Reference.** Settings, the list of achievements, the event list. Title is a plain noun phrase.
Skeleton: one sentence saying what the table covers, then the table, then nothing. Reference
pages describe. They do not instruct. Link to the how-to instead.

**Explanation.** The guides. Skeleton: what the thing is, how the pieces relate, links
onward. No steps.

**Index.** One per folder. Two to five sentences, then a list of the section's pages with a
half-line each. An index may carry real content, and then it follows the rules of the type
the structure table gives it.

Rules for every type:

- One topic per page, and the title names it ("Front matter" below has its length).
- **Word budgets**, counted over the Markdown source without front matter: a how-to
  holds at most 600 words, an index or an explanation 300, a quick start 450. A
  reference page has no budget, but its tables come first and its prose stays under
  200 words. Four kinds of page may run to 1,000: a Fix a problem page and the FAQ
  (one page per symptom would send the reader hunting), a page built around a worked
  example or a prompt (`achievements/manage/create.md`, `picture.md`), a parts and
  wiring page (`selector/build.md`), and a developer page in `integrate/`. So may
  `scores/party.md`, which holds the charts for singers and the corrections for
  helpers. A page over its budget loses text before it gains a second page: see
  "Focus" below. A split that adds a page needs the user's agreement.
- A page under about 25 lines belongs in its section index.
- At most two heading levels (`##`, then `###` only when a `##` really splits).
- End a page with content, not with a summary of itself. A "See also" list of two or three
  links is allowed when the next step lives elsewhere.
- Never number the headings.

### Front matter

Every page carries a `title` and a `description`:

```yaml
---
title: Download songs for Ultrastar Deluxe
description: Search USDB from your browser and download Ultrastar Deluxe songs with lyrics, cover, video and audio straight into your song folder.
---
```

- `title` is what a search result shows: under 60 characters, and it says the task in
  the words somebody types. The navigation label in `zensical.toml` stays short
  ("Download songs"); the two do not have to match. The `# H1` repeats the `title`.
- `description` is one or two plain sentences, 120 to 155 characters, that answer the
  query on their own. No two pages share one.
- A section index keeps its `icon` key beside them.

### Focus

The documentation was once twice as long as it is, and the missing half is not missed.
These rules are why:

- **Answer first.** The first sentence of a page answers the question in its title and
  names what it is about in full: "Wingman downloads Ultrastar Deluxe songs from USDB,
  the community song database." A reader, a search engine, and an assistant quoting the
  page all get the answer without the rest.
- **Tasks, not surfaces.** A page says how to do something. It never tours a screen:
  no sentence about where a control stands, what color it has, how a row looks, or
  what a disabled control looks like.
- **Nothing the screen already says.** Do not quote a setting's explaining line, a
  dialog's sentence, or an empty state back at the reader. One exception: an error
  message somebody will search for is quoted exactly, in Fix a problem.
- **No absences and no rationale.** Do not explain why something is not there, why a
  design is the way it is, or what Wingman does internally on a timer.
- **Main path first, edge cases last.** What nine of ten readers need is the page. What
  the tenth needs goes into one collapsible block at the end (`??? note "Less common
  cases"`), or into Fix a problem. Never between two steps.
- **One owner per fact.** A fact is explained on one page. Every other page says it in
  one sentence at most and links. Section 2 names the owners.
- **Who can do this.** A page whose task needs a permission says so in one line under
  the intro, always in this form: "Who can do this: helpers (the Trusted group) and
  administrators." Never repeat it further down, and never as a clause inside a step.
  The paragraph ends in a line of its own that reads `{ .who }`, which is what draws it
  as the quiet line with a rule before it (section 13).
- **The words people search for.** The terminology table in section 4 still rules the
  prose. But a title, a description, or a first paragraph may carry the common word
  once, beside the house word: "the reel, Wingman's random song picker", "the wishlist
  (song requests)", "the scores, a leaderboard of the party", "Ultrastar Deluxe (USDX)".

## 4. Tone and language

American English. Short sentences. Second person. Present tense. Active voice.

- Write to the reader as **you**. Never "we", never "the user", never "one".
- Present tense only. Wingman "opens", never "will open".
- Active voice: "Wingman reads the scores", not "the scores are read".
- One idea per sentence. Aim for 15 words. Anything over 25 words is two sentences.
- Paragraphs of at most four sentences. Then a break, a list, or a heading.
- Put the condition before the instruction: "To sing a duet, pick two singers."
- Start a step with its verb. Drop "you can" when it adds nothing.

### Punctuation

- **No em-dashes.** The character `—` never appears in Wingman's text. Neither does a spaced
  hyphen standing in for one. Use a colon, parentheses, or two sentences.
    - Not: `Pick a singer — the colors are fixed.`
    - Write: `Pick a singer. The colors are fixed.`
- No semicolons joining two clauses. Write two sentences.
- Serial comma in a list of three or more: "songs, players, and scores".
- One space after a period. No period at the end of a heading.
- Straight quotes and straight apostrophes.
- Ranges use "to": "3 to 5 singers".

### Words

American spellings, always: **color** (not colour), **favorite**, **gray**, **behavior**,
**organize**, **recognize**, **canceled**, **catalog**, **toward**, **license**.
Two more house spellings: **log in** is the verb and **login** the noun, **set up** the verb
and **setup** the noun.

Never write these:

| Do not write | Write instead |
|---|---|
| simply, just, easy, easily, obviously, of course | Nothing. Delete the word |
| currently, at the moment, for now | Nothing. The docs describe today |
| new, soon, coming, planned, eventually | Nothing. Ship the page when the feature ships |
| powerful, seamless, rich, blazing, magic | What it does |
| utilize, leverage, perform a search | use, use, search |
| please, note that, in order to | Nothing, nothing, to |
| kill, abort, execute (about processes) | stop, cancel, run |
| the user, one, we | you, Wingman |

Contractions are welcome: "it's", "you'll", "don't". One exception: in a warning about
losing something, write the negative out in full, or turn it around into a positive
sentence. "Deleting a song removes its folder from the disk" beats "the folder isn't kept".

Humor is allowed in an example's data. It is never allowed in an instruction.

### Terminology

Use the left column. Never the right column. One exception: the search words that "Focus" in
section 3 allows, and only in a title, a description, or a first paragraph.

| Use | Means | Never |
|---|---|---|
| host | The person running Wingman on the karaoke PC | admin, DJ, operator |
| guest | Somebody at the party without an account | anonymous user, visitor |
| singer | Whoever is singing a song right now | performer |
| administrator | Somebody in the Admin group | superuser, root, sysadmin |
| account | A name and password somebody registered | user, profile |
| player | The name a score is filed under, with or without an account | user, participant |
| party | One evening of singing, with its own scores | session, event |
| sing | One run of one song by the chosen singers | play, performance, run |
| wish | A song somebody put on the wishlist | request |
| wishlist | The list of wishes for tonight | queue, playlist |
| favorite | A song somebody marked for themselves | liked song, star |
| playlist | A named list of songs somebody made | collection, set |
| tag | A label on a song | category, label |
| achievement | The thing you earn by singing | trophy, award |
| badge | The picture of an achievement | medal, icon |
| the host screen | The Wingman page on the TV | host view, presenter mode |
| Manage (on the host screen) | The management page behind the host screen | admin panel |
| Ultrastar Deluxe | The karaoke program itself, in prose | UltraStar, US, the game |
| USDX | Only in a file, folder, or repository name that is spelled that way, such as `usdx\songs`. The app says Ultrastar Deluxe everywhere, the settings group included | a name for Ultrastar Deluxe in prose |
| USDB | The song database Wingman downloads from | usdb.animux, the database |
| the reel | The random song picker | spinner, wheel, slot machine |
| background music | The songs Wingman plays while nobody is singing | filler, radio, the playlist |
| the player | The block at the top of Home that shows what is playing | now playing, the widget |
| microphone color | The color a singer's microphone is assigned | mic colour, channel |
| permission | What somebody is allowed to do, in user pages | capability |
| capability | The exact name of a permission, in the integration section only | permission |
| group | Guest, User, Admin, and the ones the host makes | role, level |

Three notes on that table.

**"The spinner" is the route's name in code.** In user pages the feature is **the reel**. The
page is **Random song**, and its button is **Spin**. The app draws that button in capitals
through CSS, so write **Spin** and never SPIN.

**A group keeps its own name.** The built-in group with every right is **Admin**, and a page
that names the group writes **Admin**. Somebody in it is an administrator, and the person
running the evening is the host. Do not call the host an admin. Trusted is a group the host
may rename, so a page names it as the app ships it, **Trusted**.

**"Session" means three different things in the app today.** Only one of them is a party.
Never carry the word into a user page without saying which one you mean:

| Where the app says it | What it means | Word to use |
|---|---|---|
| The Scores page ("All parties", "Rename party", "Party name") | One evening of singing | party |
| The downloads panel ("Since Wingman started") | Downloads since Wingman was started | this run of Wingman |
| The user page's tile for the host's browser ("Host screen") | This browser holds host rights | host rights |

The UI copy pass has renamed all three, so the labels above are what the app says today.
Only the first row is a party. Write the third column, never "session".

### Naming what the reader touches

- Bold every visible label, spelled exactly as the app spells it, without a trailing
  ellipsis: press **Play**, open **Filter**, turn on **Hidden until earned**.
- Say **tap** on phone pages and **click** on the host screen and other PC surfaces. Use
  **select** for a checkbox or an option in a list, and **type** or **enter** for text.
- Name an icon-only button with its glyph and its name: "tap :wingman-pencil: **Edit**". The
  name comes from the button's `aria-label` in the code. Never call it "the pencil icon".
- A path through the app is two labels at most, joined by a chevron: **User** > **Tags**.
  Anything longer is a step list.
- Name a setting by its label and its group: the **Songs folder** setting in the **Songs**
  group. The label is what the settings page prints, and `KEY_LABELS` in
  `frontend/src/settings.ts` is where almost every one is written in the words of the
  person setting it (`usdx.base_path` is **Ultrastar Deluxe folder**, `sound.reel_preview`
  is **Song preview**). A key without an entry there reads as the last part of the key,
  sentence cased. Say when a setting is behind **Advanced**.
- File paths and folder names go in code font: `C:\Users\you\AppData\Local\Ultrastar Wingman`.
- Numbers: numerals for anything the app shows and for measurements. Spell out one to nine in
  ordinary prose. Scores keep their thousands separator: 9,842.
- Where a label in the app contradicts the terminology table, the label is what changes. Write
  the page against the target spelling and see section 11.
- Headings and labels are sentence case. Product names keep their capitals.

## 5. Admonitions

Four types, and no others:

| Type | For | Example content |
|---|---|---|
| `note` | A fact that would break the step list, and that the reader still needs | "A guest keeps their name for the evening on the same phone." |
| `tip` | An optional shortcut nobody has to know | "Hold the reel's button to spin again without leaving the page." |
| `warning` | Something irreversible, something that stops the party, something that loses data | "Deleting a song removes its folder from the disk." |
| `example` | Every worked example on the site | The 80s achievement, built condition by condition |

Markup, verified against the installed zensical:

```markdown
!!! note
    One short paragraph.

!!! example "Sing 10 songs from the 80s in one evening"
    Steps that build the example.

??? note "Log in through Keycloak"
    Long, optional material that most readers skip.
```

Rules:

- At most three admonitions on a page. Two in a row is one too many.
- Never open a page with one. The reader gets the first sentence first.
- Never put a step of the main task inside one. Steps live in the numbered list.
- A warning names the consequence in its first sentence.
- A collapsible block (`???`) needs a title and holds material most readers skip. Never use
  `???+`. If it should stand open, it is not collapsible.
- Do not use an admonition to make a paragraph look important. Rewrite the paragraph.
- No other type. `info`, `danger`, `abstract`, `question`, and the rest stay out.
- Examples only where they explain something a sentence cannot. An example always sits in an
  `example` admonition, with a title naming the case.
- `achievements/manage/create.md` carries the worked example "Sing 10 songs from the 80s in one
  evening", built condition by condition, in one `example` admonition.

## 6. Screenshots

A screenshot earns its place when it does one of three things:

1. It introduces a surface the reader has not seen: the song list, the host screen, an
   editor.
2. It points at a control that words cannot locate on their own.
3. It shows a state the reader has to recognize: a download in progress, a masked badge, a
   score row waiting to be corrected.

No screenshot for a list of text, a settings field, a confirmation dialog, or anything a
sentence already covers. Never open a page with a decorative screenshot. Two or three per
page is plenty.

Placement: after the sentence that introduces the surface and before the steps, or right
after the step it illustrates. Never between two steps it does not belong to.

### Capture rules

- Phone surfaces: viewport 390 x 844, device pixel ratio 2, dark theme.
- The host screen: viewport 1280 x 720, device pixel ratio 1, dark theme.
- Crop to the surface being discussed. A modal shot keeps the modal and a hand's width of the
  page behind it. Never include browser chrome, the desktop, or the clock.
- Keep the bottom tab bar only when the page's place in the app matters.
- Dark theme only. The app has one theme and pretending otherwise would be a lie.
- PNG. Store under `docs/user/assets/screenshots/<section>/<id>.png`, where `<id>` is the
  manifest's id.

### In the page

```markdown
![The song list with the filter chips](../assets/screenshots/songs/songs-list.png){ width="320" loading=lazy }
/// caption
The song list. The chips under the search box are the quick filters.
///
```

- `width="320"` for a phone shot, `width="720"` for a host shot.
- Alt text is one sentence, under 155 characters, saying what the reader should see. Never
  start it with "Screenshot of".
- The caption is one short sentence and never repeats the alt text word for word.
- The lightbox is automatic. Never wrap an image in a link.

### Fake data

Every screenshot is taken against a scratch data directory on an alternate port. The user's
own library, names, and scores never appear.

- Players are Futurama characters. The roster is the ten pictures in
  `docs/screenshots/avatars/`: Fry, Leela, Bender, Zoidberg, Amy, Hermes, Farnsworth, Zapp,
  Kif, and Scruffy. Leela holds the administrator account, so management surfaces are
  reachable in a shot. Fry and Bender have accounts. The other seven are guests. Bender is
  in Trusted and in DJs, a group the seed makes, so the groups surfaces have a helper and a
  group of the party's own to show. Fry is in no group: the tag editor's picture gives him
  on one tag what no group of his gives.
- Those files are the avatars. The seeding script uploads each picture as it lies on disk,
  through the avatar endpoint. It neither crops nor redraws: the repository has no image
  library, and the app accepts a jpeg, png or webp of any shape. Add a character by putting
  a picture in that directory and naming the file after them. Crop it yourself first if it
  looks wrong in the round frame.
- A missing picture is not an error. The script prints which characters have no file, and
  those players keep the app's own initials avatar.
- The folder is gitignored, so the pictures never enter the repository. `docs/.gitignore`
  carries the rule.
- The join address is `192.168.1.42:8091`, and that is what every picture of the TV prints
  under its QR code. The code itself is swapped while the picture is taken, so scanning a
  screenshot opens a video link instead (see
  [screenshots.md](screenshots.md#the-qr-code-on-the-tv)). The app is not changed for it.
- The song list is about 40 plausible entries. Five of them are fixed Easter eggs.
  "Sandstorm" by Darude and "Tequila" by The Champs are both terrible karaoke songs, and both
  are wished for. "Rap God" by Eminem carries an implausible 9,842 for Bender. The one duet is
  "I Got You Babe" by Sonny and Cher, sung by Fry and Leela. "Walking on Sunshine" by Katrina
  and the Waves is the song Fry sings on the TV in the launcher pictures.
- Scores are believable otherwise: most between 3,000 and 8,000, Zoidberg last.
- Two parties, not one. An older one from a week ago, and the one going tonight. A singer
  needs a history before "All my scores" and a progress bar mean anything. The Scores page
  needs a second party before its party selector is worth a look. Both carry a name, so a
  picture never reads back the hour the seed happened to run at.
- Bender is left one song short of *Iron Lungs* and has never sung a duet. The sing captured
  for `host-achievements` is the duet with Leela. It earns him *Iron Lungs* and *Better
  Together*, two achievements Wingman ships with a picture. The party's own *Eighties
  Marathon*, which has a glyph and no picture, stays one song short.
- One player selector, called *The box by the TV*. Six reader positions, the first two
  wired with a card lying on each: one card is Leela's, the other belongs to nobody. It
  reports a firmware one version behind the bundled image, so its page offers the update
  over Wi-Fi. Leela holds the known card, which is why the **My cards** block is
  photographed on her page.
- Ultrastar Deluxe is set up on the scratch instance, so the setup banner on Home stays
  hidden. Point the **Ultrastar Deluxe folder** setting in the **Ultrastar Deluxe** group at
  the stand-in launcher's folder before capturing anything.
- No real names, no real email addresses, no real USDB account.

### The script

Every screenshot comes from one repeatable procedure. Nobody captures one by hand. When a
surface changes, the manifest row changes and the procedure runs again.

That procedure is [screenshots.md](screenshots.md), next to the scripts it describes. It
covers all of this:

1. The scratch `WINGMAN_DATA_DIR` and the alternate ports the run uses. The user's own data
   directory and the instance on port 8080 are never touched. See
   [verifying.md](verifying.md).
2. How to start the backend and the frontend against that scratch directory.
3. The seeding order, because each step needs the one before it: accounts, then players and
   their avatars, then songs, then a party with its scores, then wishes, then tags,
   playlists, and achievements.
4. How to drive the stand-in launcher for the shots that need a song playing or a song just
   finished.
5. How to capture one manifest id on its own, so a single changed surface does not cost a
   full re-run.
6. What to check in a captured file before committing it: the right viewport, no real data,
   no browser chrome.

The script's own inputs live in `docs/screenshots/`, outside `docs_dir`, so they never ship as
site assets. `docs/screenshots/avatars/` already holds the character pictures. Only the
captured PNGs go under `docs/user/assets/screenshots/`.

Four shots need Ultrastar Deluxe to look like it is running: the stage on a phone, the stage
on the TV, the results after a song, and a badge earned on the TV. Those are the rows marked
**launcher** in the manifest. Wingman never launches the real program for a screenshot. The
script writes a stand-in launcher into the scratch directory and points the **Program file**
setting in the **Ultrastar Deluxe** group at it. Model that stand-in on `FAKE_USDX` in
`backend/tests/test_karaoke_api.py`, which is a Python source string inside the test module
rather than a file you can run. Copy the behavior, not the path.

### Screenshot manifest

The list of screenshots the site needs. Capture exactly these.

The **Page** column names every page that uses the picture, all in one pair of backticks.
`capture.py` reads that cell, and what stands before its first slash is the folder the file
lands in. So the cell starts with that folder, also for a picture that only the landing page
uses and for one that no page uses. A row marked "unused since the 2026-12 overhaul" keeps
its file until the owner decides about it.

Every row names a route and the state to put the app in. A row marked **launcher** cannot be
seeded from the database alone. It needs the stand-in launcher running, described above.

A row asks only for what one viewport holds. Nothing is stitched together and nothing is
captured past the fold. A form several screens long is photographed at the part the page is
about, and the **Must be visible** column names that part alone.

| Id | Page | Route | State to seed | Viewport | Must be visible |
|---|---|---|---|---|---|
| `home` | `party/index.md` | `/` | Signed in as Leela, four wishes | 390x844 | The Wingman tile, the wishlist, the Random song entry |
| `home-playing` | `party/: unused since the 2026-12 overhaul` | `/` | **launcher**: a song playing | 390x844 | The stage showing cover, title, artist, song controls |
| `songs-list` | `songs/index.md, guides/phone-remote.md, index.md (landing page)` | `/songs` | Seeded library, two favorites, two sung | 390x844 | Search box, chip row, the order select beside the song count, rows with marks |
| `songs-filter` | `songs/index.md, index.md (landing page)` | `/songs` | Filter panel open, Video on Yes, Decade set to 1980s | 390x844 | The hint line, both chip clouds, Video on Yes, the Decade chip showing 1980s, and a tag struck through on No |
| `song` | `songs/song.md` | `/songs` | Song modal open on "I Got You Babe" | 390x844 | Cover hero, the four facts and the pencil under the artist, the three song controls with their captions, the action bar, and the fine print as its USDB link |
| `song-comments` | `songs/song.md` | `/songs` | Song modal, comments sub-view, three comments | 390x844 | The comment list and the composer |
| `song-edit` | `songs/fix-or-delete.md` | `/songs` | Song modal, details editor open | 390x844 | The six labeled inputs, the save row, and **Delete song** under it |
| `player-selection` | `party/sing.md, index.md (landing page)` | `/songs` | Song modal, player selection open | 390x844 | Two singers picked on their microphone colors |
| `wishlist` | `party/wishlist.md, index.md (landing page)` | `/` | Not signed in, on the browser of a guest who made one of the wishes. Six wishes, two of them wished twice | 390x844 | The wishlist rows, a wish count, the take-back button on the guest's own wish, no trash button, and no picture on the **User** tab |
| `playlists` | `songs/playlists.md` | `/songs/playlists` | Three playlists, one global | 390x844 | The cover mosaics, the meta lines, the globe mark |
| `playlist` | `songs/: unused since the 2026-12 overhaul` | `/songs/playlists/:id` | A playlist with eight songs | 390x844 | Header with the dice, the action row, song rows |
| `playlist-manage` | `songs/playlists.md` | `/songs/playlists/:id/manage` | Same playlist, two members | 390x844 | Name, description, global checkbox, member rows |
| `reel` | `party/reel.md, index.md (landing page)` | `/spinner` | **This screen**, **Pick from** set back to **All songs** (kept per device, and `reel-host-spin` leaves it on **Wishlist**), reel landed on "Sandstorm" by Darude | 390x844 | The **This screen** · **Host screen** pills, the **Pick from** select, the landed frame, the **Spin** button, and **Play** beside it |
| `playlist-reel` | `party/: unused since the 2026-12 overhaul` | `/songs/playlists/:id/spinner` | The same playlist as `playlist`, **This screen**, landed on one of its eight songs | 390x844 | The playlist's name in the header, the pills, the landed frame, **Spin** and **Play** |
| `reel-host-spin` | `party/reel.md` | `/spinner` | Signed in as Leela, **Host screen**, **Pick from** on **Wishlist** (which the phone keeps afterwards), **Spin** pressed, the reel on the TV landed on a wish | 390x844 | **Host screen** chosen, the cover in the frame, the title and the artist of the song the TV picked with the wishlist trash beside them, the **Spin again** die and **Play**, and no close or **Cancel** |
| `usdb-search` | `songs/download.md, guides/songs.md, index.md (landing page)` | `/usdb` | Search results for a common artist | 390x844 | Result rows and the download buttons |
| `usdb-downloads` | `songs/download.md, index.md (landing page)` | `/usdb` | One download at 60 percent, one queued | 390x844 | The downloads panel with both bars |
| `tags-admin` | `tags/: unused since the 2026-12 overhaul` | `/user/tags` | Three tags of the party's own, beside Wingman's own `broken` | 390x844 | Tag rows, the Built-in heading, the eight built-in rows |
| `tag-editor` | `tags/index.md` | `/user/tags/:id` | An existing tag with people rows | 390x844 | The **Permissions** rows, one per group with the three rights as columns, and the **Specific people** row |
| `built-in-tags` | `tags/: unused since the 2026-12 overhaul` | `/user/tags/decade` | The Decade built-in | 390x844 | The reduced editor and the line saying why it is reduced |
| `scores-party` | `scores/party.md, index.md (landing page)` | `/scores` | One party, 23 scores, five singers | 390x844 | The party selector at the top, the strip chart, the score rows |
| `scores-spread` | `scores/party.md` | `/scores` | Same party, grouped by player, **Spread** picked | 390x844 | The **Spread** view with a box row, a plain-dot row, and the gold best column |
| `sing-view` | `scores/party.md` | `/scores` | Signed in as Fry, grouped by song, his score of tonight's "I Got You Babe" duet tapped | 390x844 | The cover over the title and artist, the day and time with the party's name, Leela and Fry ranked with Fry's row lit and marked **You**, and **Share** under the rows |
| `scores-share` | `scores/share.md, index.md (landing page)` | `/scores` | Signed in as Bender, **Share this party** pressed on the party that is still going | 390x844 | The party card's Podium slide with the Strip slide peeking in at the right edge, the arrows around the five dots under it with the two format glyphs after a rule, and the row of two symbol toggles over its line |
| `user` | `scores/your-scores.md` | `/user` | Signed in as Bender | 390x844 | Identity tile, the head line of sings and songs, the histogram with Best, Average and Worst marked on it |
| `user-stats` | `scores/: unused since the 2026-12 overhaul` | `/user/stats` | Bender's own record across both seeded parties | 390x844 | The **Your scores** header, the charts of his own record |
| `stats-share` | `scores/: unused since the 2026-12 overhaul` | `/user/stats` | Signed in as Bender, **Share my stats** pressed | 390x844 | The player card's Histogram slide with his picture, **All parties** and the four figures, the Strip slide peeking in at the right edge, the arrows around the three dots with the two format glyphs after a rule, and the row of two symbol toggles over its line |
| `user-achievements` | `achievements/index.md` | `/user` | Signed in as Fry, whose earned badges leave room for a bar below them | 390x844 | The open badge strip, its count, one row with a progress bar |
| `achievement-modal` | `achievements/: unused since the 2026-12 overhaul` | `/user` | Signed in as Fry, one of his badges opened large | 390x844 | The badge at hero size, its name, its sentence, how many players hold it, the day it was earned, and **Share** under them |
| `achievement-share` | `achievements/: unused since the 2026-12 overhaul` | `/user` | Signed in as Fry, the same badge opened large and **Share** pressed | 390x844 | The achievement card's one Badge slide with the badge picture, its name, Fry's picture and the day, the two format glyphs alone under it with no arrows or dots, and the row of two symbol toggles over its line |
| `achievements-admin` | `achievements/manage/index.md` | `/user/achievements` | Two of the party's own achievements, one switched off | 390x844 | The three settings, the one list over the whole catalogue, an *Included* row, a lock mark, the off row |
| `achievement-editor` | `achievements/manage/create.md` | `/user/achievements/:id` | The 80s achievement from the worked example | 390x844 | The condition block and its plain sentence |
| `people-admin` | `people/players.md` | `/user/accounts` | Three accounts, seven guests, one of them hidden, Bender in Trusted and DJs | 390x844 | Both sections, the groups buttons, a hidden row |
| `groups` | `people/groups.md` | `/user/groups` | Trusted and DJs with Bender in both | 390x844 | Every group's row with its line, Admin last without a chevron, and the note over the rows |
| `group-editor` | `people/groups.md` | `/user/groups/:id` | The DJs group | 390x844 | The name, the first areas of rights with a box ticked and grayed out because User holds it, and the save row |
| `login` | `people/: unused since the 2026-12 overhaul` | `/user` | Signed out | 390x844 | Name, Password, **Log in**, and the **New account** switch |
| `settings` | `settings/index.md` | `/settings` | Ultrastar Deluxe group open, its Advanced line folded, the other groups closed | 390x844 | The group header and its icon, the Ultrastar Deluxe folder field, the Advanced line, and the closed groups with the line that says how each is set |
| `host-screen` | `host-screen/index.md, start/index.md` | `/host` | A party going, four wishes, five singers scored | 1280x720 | QR card, join address, standing, most wished |
| `host-playing` | `host-screen/: unused since the 2026-12 overhaul` | `/host` | **launcher**: a song playing | 1280x720 | The stage with the cover and the singers |
| `host-results` | `scores/index.md, guides/karaoke-party.md, index.md (landing page)` | `/host` | **launcher**: the song just finished and its scores were written | 1280x720 | The results of the song that finished, the score summary beside its cover |
| `host-achievements` | `achievements/: index.md (landing page)` | `/host` | **launcher**: Bender's tenth song tonight and his first duet, sung with Leela, who earns nothing by it | 1280x720 | Two badges landing for Bender alone, *Iron Lungs* and *Better Together*, both with the picture Wingman ships, each with how many players hold it under its description, over the whole screen with no rail beside them, before the results appear |
| `host-manage` | `host-screen/: unused since the 2026-12 overhaul` | `/host/manage` | Host rights on that browser | 1280x720 | The management rows the host reaches from the TV |
| `selector-admin` | `selector/cards.md` | `/user/devices` | The seeded device online, one known card and one unknown one on its readers | 390x844 | The **On the readers now** list, a named card and an **Unknown card** row |
| `selector-device` | `selector/setup.md` | `/user/devices/:id` | The same device, running one firmware version behind the bundled image | 390x844 | The status lines, **Update firmware** and **Update over Wi-Fi**, the reader rows |
| `user-my-cards` | `selector/: unused since the 2026-12 overhaul` | `/user` | Signed in as Leela, her own card and an unknown card both on a reader | 390x844 | The **My cards** heading, the unknown card's number with **This is mine**, and Leela's card with its glyph lit |
| `host-picking` | `selector/index.md` | `/host` | A selection open while the device is online, both cards on their slots | 1280x720 | The song in one centered column over *Picking singers*, the slots with the card holder and **Unknown card**, and no rail |
| `host-reel` | `host-screen/: index.md (landing page)` | `/host` | The selector's start button pressed while the device is online, with **Start a random song** set to a playlist that holds only "Zombie" by The Cranberries: a spun selection over both cards, the reel landed on it | 1280x720 | The reel at rest where the cover stands, the title and artist under it, *Picking singers*, the slots along the foot, and no rail |

## 7. Links and cross references

- Relative Markdown links between pages, with the `.md` extension:
  `[Download songs](../songs/download.md)`. They work on the site and on GitHub.
- Link text names the target: `see [Groups and permissions](../people/groups.md)`. Never "click
  here", never a bare URL, never the whole sentence.
- Link a page the first time it is relevant on the current page, then stop. Three links to
  the same page is two too many.
- Repeat one sentence rather than sending the reader away for one sentence. Link when the
  reader would need a whole page.
- Do not link to `docs/dev/` or to source files from a user page. A user page may link into
  the developer section where that section owns the fact (section 10).
- Outside links are few, and each has a job. These are the ones in use, and a new one needs
  the user's agreement:
    - the repository's releases page, where the downloads are
    - the repository's README, for running from source (`start/install.md`, and the
      question about Mac and Linux in `help/faq.md` and on the landing page)
    - the repository's issues page, for reporting a bug (`help/index.md`)
    - the repository itself, in the bar and the footer of every page, and its license file in
      the footer. The button that asks for a star is on the landing page alone
    - https://usdx.eu, Ultrastar Deluxe's own site: the credit in the footer of every page,
      and the landing page's text
    - https://github.com/UltraStar-Deluxe/USDX, its source: the credit under **How it works**
      on the landing page
    - https://usdb.animux.de, USDB's own site: the credit in the footer of every page, and
      wherever the landing page names USDB as the place to get songs
    - https://zensical.org, the last line of the footer on the documentation pages
    - https://github.com/UltraStar-Deluxe/USDX/releases, for updating your own
      Ultrastar Deluxe (`start/ultrastar-deluxe.md`, `help/ultrastar-deluxe.md`)
    - https://github.com/UltraStar-Deluxe/songs, the freely licensed songs
      (`guides/songs.md`)
    - usdb.animux.de, to make the USDB account (`songs/download.md`)
    - yt-dlp's own documentation and issues, for options and cookies (`help/downloads.md`)
- The releases link goes to the list, never to `/releases/latest`. That address is a 404
  while every release is a pre-release.
- Do not link to a heading in another page unless the heading is the answer.
- The app links into the site too, and only through `DOCS_LINKS` in `frontend/src/links.ts`,
  which names a page by its source path and a heading by its id. `links.test.ts` reads
  `docs/user/` and fails when such a page or heading is renamed or removed: change the entry
  in the same branch as the page. It also reads `docs/zensical.toml` and fails when
  `site_url` and `DOCS_URL` part.

## 8. Tables, lists, code blocks and keys

- Wrap the Markdown source at about 80 columns, the width the pages already use. Table rows,
  code lines, config lines, and URLs stay on one line, however long they get. Do not rewrap a
  paragraph you are keeping. A rewrap with no text change is noise in the diff.
- Numbered list for a sequence. Bulleted list for a set. Never a bulleted list of one item.
- A step is one action. If a step has a screenshot, the screenshot follows the step.
- Table when every row answers the same two or three questions. Three to six columns. First
  column is what the reader looks up.
- A settings table has exactly these columns: **Setting**, **What it does**, **Default**. Say
  the default as the app shows it, and write "empty" for a blank one. Advanced settings go in
  their own table under an `### Advanced` heading, in the same order as the app.
- Code blocks for commands, file contents, and JSON. Always with a language:
  ```powershell```, ```json```, ```text```. Never for a UI label.
- Keyboard keys use the keys extension: `++ctrl+alt+del++`. Verified in the build.
- Content tabs for the same task on two platforms, and for nothing else:

  ```markdown
  === "Phone"

      Tap **Filter**.

  === "Host screen"

      Click **Filter**.
  ```

  Tabs stay linked across the site through the `content.tabs.link` feature, so label them the
  same way everywhere.

## 9. What not to document

- Internals: modules, classes, tables, event names, the words `service`, `adapter`, `seam`.
  The integration section is the exception, and even there the subject is the interface.
- Code walkthroughs of any kind.
- History and version archaeology. No "as of version", no changelog inside a page, no "this
  used to be". Git has the history.
- What the UI already says. If a field's description on the Settings page is enough, the docs
  table says the same thing once and moves on. If it is not enough, fix the UI copy too.
- The rights of each group, row by row. The app renders them live on **User** >
  **Permissions**, where they always match the
  build. `people/groups.md` says what a group is and what each of the starting groups is for,
  then sends the reader to that page for the exact ticks.
- Anything unreleased, planned, or speculative.
- Anything you have not seen work. If you cannot verify a claim, ask, or leave it out.

## 10. The integration section

The site carries one section for developers. It documents what somebody can build on, and
nothing about how Wingman is built. No module names, no class names, no code walkthroughs.

It lives inside `docs_dir` because zensical has one build root, so a second site is not an
option. Separation is by section instead: its own tab, **Developers**, and its own audience
statement on its index page. A user page may link into it where a page there owns the fact:
the environment variables, the data folder, the song folder rules. It links instead of
repeating them, and for nothing else. The landing page names the API as a feature and links
to the section's index.

`docs/user/integrate/` is for people building around Wingman: a Discord bot, a stream
overlay, a bulk importer. Its index page states that audience in the first two sentences.

It covers exactly this:

- The REST API: the `/api/v1` base path, the OpenAPI schema the app serves under it, and the
  Swagger page the app exposes. Read the paths out of `backend/src/ultrastar_wingman/app.py`
  and open each one before publishing it.
- How a script authenticates: an account session, the host token, and what a capability means
  for a script that holds one. Capability names are copied from `auth/permissions.py`,
  spelled exactly.
- The WebSocket endpoint and the events it sends. Names and payload fields come from
  `events.py` and the schema classes, never from memory. Say that the socket is server to
  client only.
- The data directory and its SQLite file: where it is, what lives in it, and that outside
  tools read it and never write it. Include how to take a backup.
- The song folder and the txt headers Wingman reads, taken from `songs/folders.py` and
  `songs/txt.py`.
- The `WINGMAN_*` environment variables, taken from `config.py`.
- The player selector's device protocol: the token, the report, the answer, and the serial
  console, taken from `devices/protocol.py` and [firmware.md](firmware.md).
- Recipes: a few short scripts that do one useful thing each, ready to copy.

Its own rules:

- Every fact comes from the code, and the writer has seen the code.
- Name endpoints as the router registers them. Name payload fields as the schema spells them.
- Give one short, runnable example per page, in an `example` admonition, using `curl` or
  plain fetch. No framework, no client library, no project scaffolding. `integrate/index.md`
  and `integrate/recipes.md` are made of examples, so theirs stand in the page itself.
- Promise nothing about stability that is not already true. Say that the schema is the
  contract and that it moves with the app.
- No code walkthroughs, no architecture, no file layout of the repository.
- The same language rules apply. The reader knows HTTP. They still deserve short sentences.

## 11. In-app UI copy

Section 4 binds the text inside the app as well: button labels, the explaining line under a
checkbox, empty states, error sentences, setting names and descriptions, and confirmation
dialogs. Same American English, same short sentences, same terminology table, no em-dashes.

Three UI-specific exceptions:

- A label is a fragment, not a sentence, and takes no period: **Hide songs by default**.
- Space is tight, so a label may drop an article that a sentence would keep: **Add songs**.
- An explaining line stays under about 90 characters, so it fits on a phone in two lines.
  Cut the sentence rather than wrapping to three.

The app's own labels follow section 4, and a page uses the label the app renders. Neither
side gets to drift: a label that breaks a rule here is a bug in the app, not a license for a
page to bold a word this file forbids. Fix the label, then write the page against it.

The copy pass that made the two agree renamed labels as well as sentences. These are the
ones a page written against an older draft still gets wrong:

- **Colour** over the color picker in both editors is **Color**.
- The Scores page called a party a session. It says party.
- The downloads panel's filter is **Since Wingman started**, not a party.
- The host screen carries no line about host rights, and never "Host session active". The
  user page names the browser that holds them **Host screen**, with **Admin** under it, and
  its button is **Log in as a user**, no longer "Log in as a user instead".
- The USDB sort options spell the range out: **Artist A to Z**, never an en dash.
- The shipped achievement is **Well Traveled**. Migration 0025 renamed it in every database
  that the built-in seed had already run on.

Renaming a label changes the queries in the tests that look for it. Update the tests, never
delete them.

An error sentence says what happened and what to do next, in that order, without blame:
"That name is taken. Pick another one." A confirmation dialog names the consequence in one
sentence, and its button is the bare verb of the action the dialog is titled after:
**Delete**, never **OK** and never a second copy of the title ("Delete song"). The control
that opened it is what says the whole thing — the form's own **Delete song** button.

The look rules for the same surfaces live in [ui-guidelines.md](ui-guidelines.md).

## 12. Review checklist

Before a page is done:

1. One topic, and the title names it.
2. The page type is clear, and the page does not mix two.
3. The first sentence answers the question in the title and names its subject in full.
4. Steps are numbered, one action each, conditions first.
5. Every label is bold and spelled exactly as the app spells it. Every icon-only control is
   named with its glyph and its name.
6. American English. No em-dash, no spaced hyphen, no semicolon joining clauses.
7. No banned word from section 4, no jargon from the codebase.
8. Sentences are short. Nothing runs past 25 words.
9. Admonitions: at most three, right type, none at the top of the page.
10. Screenshots: each earns its place, sits after the sentence that introduces its surface,
    has alt text and a caption, and comes from the manifest and the script.
11. Links are relative, named, and not repeated.
12. Everything on the page was verified against the running app, not remembered.
13. `zensical build --strict --clean` and `check_site_links.py` pass, and the page appears in
    the navigation where the structure table says it does.
14. Front matter: a `title` under 60 characters that the `# H1` repeats, and a `description`
    of 120 to 155 characters that no other page has.
15. The page is inside its word budget (section 3).
16. If the task needs a permission, one "Who can do this" line stands under the intro, and
    nowhere else. Its paragraph ends in `{ .who }`.
17. Edge cases stand in the closing collapsible block, never between two steps.
18. A fact another page owns is one sentence and a link (section 2).
19. A renamed or removed heading had its inbound links checked, `DOCS_LINKS` included. A
    merged page got its redirect.

## 13. Theme, branding and the light scheme

The documentation pages and the landing page are one site. They share the bar at the top,
the footer, the blue, the surfaces, and the system fonts. The landing page's look is
`docs/user/assets/landing/home.css`. The look of every page behind it is
`docs/user/assets/stylesheets/wingman.css`, on top of the theme. Change a shared part in
both.

**The light scheme stays, with branded colors only.** Both palettes carry
`primary = "custom"` and `accent = "custom"`. Only the dark scheme takes the app's own
background and surfaces, under `[data-md-color-scheme="slate"]`. The dark scheme is the
default, so the first thing a reader sees matches the app.

The rejected option was dropping light mode entirely. It would make every screenshot match
its page, but it forces one appearance on readers who need a bright screen. The cost we
accept instead: dark screenshots sit on a light page for those readers. Captions and the
figure frame keep them readable as pictures of the app.

**One accent, the blue.** `--md-primary-fg-color` is `--highlight-blue-light` (`#4b92cd`):
the Download button and the line under the open tab. The theme draws hover states, focus
rings, and the selected sidebar row from the accent variables, and those are steps of the
same blue: `#8cc0ee` on the dark page, `#1f5584` on white. A link is `#6fb0e3` on the dark
page and `#2f6da3` on white. The app's pink is not used: the landing page has one hue, and a
link that turned pink under the pointer said nothing.

**Contrast.** Every text pair is AA in both schemes, and the comments in `wingman.css` name
the ratios. Body text on the dark page is a step under white (`#dbe3e9`, 14.1:1), so a
heading and a bold label, which stay white, stand out of a paragraph. Check a new color
with the ratio, not by eye.

### The bar and the footer

`overrides/partials/header.html` is the landing page's bar with the theme's controls in it,
in one row: the logo and the name as one link to the landing page, the tabs, the palette
toggle, the search, the menu button of the drawer, GitHub, and **Download**.

- The bar is 64px high from 721px of window and 56px below. The sidebars stick under it
  through `--wm-header`.
- The logo and the Download button stand at the same pixel as on the landing page, at
  every width, so nothing jumps on the way from one to the other. The bar's row is the
  landing page's `.wrap`: 1200px at the most, with 24px of padding at the sides, and 16px
  up to 680px. Change those numbers in `home.css` and in `wingman.css` together, and
  measure both pages afterwards in a window with a real scrollbar.
- One scale and one width. The theme raises its root font size from 1600px of window and
  again from 2000px, and the landing page does not, so `wingman.css` holds the root at
  20px. The grid is 1192px, which puts the sidebar's text under the logo. From 681px to
  1219px the article starts 24px from the edge, under the logo too.
- The menu button stands after the search, not before the logo: the landing page has no
  menu, and the logo keeps the left edge. `order` in `wingman.css` moves it, and the
  template keeps the theme's order.
- The tabs stand in the bar from 1220px. Below that the theme moves them into the drawer.
  `navigation.tabs.sticky` stays in `features` although the header no longer reads it: the
  theme's script hides the tabs on scroll without it.
- The name is never replaced by the page title. The theme's `header-title` component, which
  does that swap, is left out of the template.
- **Download** leads to the Download block of the landing page, like the landing page's own
  button: that block says which file to take. It shows from 480px, GitHub from 721px. A
  phone has both at the top of the drawer (`overrides/partials/nav.html`), and the footer
  links to GitHub at every width.
- The theme's repository widget is left out, in the header and in the drawer. It asks
  `api.github.com` for star counts on every page. GitHub is a plain link.
- The script looks up `[data-md-component=header]` and throws when no element carries it.
  Keep that attribute, the two labels (`for="__drawer"`, `for="__search"`), the palette form
  with its script, and `partials/search.html`. `header-title`, `source`, and `logo` are
  optional to the script.

`overrides/partials/footer.html` replaces the theme's footer and its copyright line.
Previous and next stay inside the open tab (section 2). Under them stand the license line
and the credit to Ultrastar Deluxe and USDB, word for word as in the landing page's footer,
then the same two links as there: **Docs** and **Source on GitHub**. A footer holds no more
than that. The tabs, Download, and the way home are in the bar and the drawer. "This site is
made with Zensical" is a courtesy the theme's MIT license does not ask for, and it stays as
a quiet last line.

### How a page reads

`wingman.css` says why beside each rule. The decisions:

- **Type.** 16px on 26px with no letter spacing. The theme's 15px with tight tracking is
  tuned for Inter, and Segoe UI, San Francisco, and Roboto want neither. Tables are 14.4px
  and notes 14.8px, not the theme's 12.8px.
- **The "Who can do this:" line** is a quiet line with a rule before it, through the
  `{ .who }` that ends its paragraph (section 3).
- **Tables** are as wide as the column and carry a head on the card surface. Code in a
  first column never wraps, so an event name or a setting stays whole. On a phone a wide
  table scrolls inside its own frame and the page does not.
- **Code in a sentence** stays on one line from 720px, so `--password` never reads as two
  words. The longest one on the site has to fit the narrowest line (590px): check with a
  long path before you add one. On a phone it wraps.
- **A collapsible block** ("Less common cases") is a plain frame without a tint or an icon.
  The four admonition types keep the theme's tints.
- **A link that leaves the site** carries the app's `external-link` glyph after it, as a
  link out of the app does. The stylesheet tests for `http` at the start of the address, so
  keep links between pages relative (section 7).
- **Focus** is one 2px ring in the accent blue on everything a keyboard reaches.
- **Nothing floats over the text.** Below 960px the page's contents are a bar that sticks
  under the header: "On this page" opens the list, and "Back to top" shows at the bar's
  other end while the reader scrolls up. The theme's round button covered the ends of the
  lines. A few lines of script in `main.html` close the list after a pick. From 960px
  "Back to top" stands at the foot of the contents column.
- **Print** uses the light colors from either scheme, without the bar, the sidebars, the
  breadcrumbs, and the copy buttons.

### Screenshots in a page

Every picture is the app on its own background, which is the dark page's background too. A
hairline ring says where the picture stops: a `box-shadow` on `.md-typeset figure img`, not
a border, so it costs the picture no width. A phone's picture (`width="320"`) takes a
phone's corner radius and is never taller than 76% of the window, so it fits one screen
with its caption. A caption is small, upright, and quiet.

**The lightbox** is `overrides/partials/lightbox.html`: a native `<dialog>` and forty lines
of script, included by `main.html` on a page that holds a `<figure>`. The script turns each
figure's picture into a link to its own file. Escape, the close button, and a click outside
the picture close it, and the arrow keys step through the page's pictures. The theme's
`glightbox` plugin is off: its script and stylesheet come from unpkg.com at run time, and
no page of this site asks another host for anything. Never wrap an image in a link by hand.

### Config facts

All verified against zensical 0.1.1, the pinned version.

- Setting `[project.markdown_extensions]` replaces zensical's defaults completely. List every
  extension the site uses: `admonition`, `attr_list`, `md_in_html`, `pymdownx.blocks.caption`,
  `pymdownx.details`, `pymdownx.emoji`, `pymdownx.highlight`, `pymdownx.inlinehilite`,
  `pymdownx.keys`, `pymdownx.superfences`, `pymdownx.tabbed` with `alternate_style = true`,
  and `toc.permalink`. Keep `pymdownx.highlight` and `pymdownx.inlinehilite` on the list.
  Without them, fenced code loses its syntax highlighting.
- Replacing the table also drops the options zensical sets on an extension. Give
  `pymdownx.highlight` the three it ships with: `anchor_linenums = true`,
  `line_spans = "__span"`, and `pygments_lang_class = true`. The theme's stylesheet styles
  code lines through the `__span` ids, so a code block loses that styling without them.
- `toc` and `tables` are always on, whatever the list says. Do not add them.
- `attr_list` gives a paragraph a class through a last line of its own: `{ .who }`.
- Custom icons go through the emoji extension's **`options`** table, not a top-level key:
  `"pymdownx.emoji" = { emoji_index = "zensical.extensions.emoji.twemoji", emoji_generator = "zensical.extensions.emoji.to_svg", options = { custom_icons = ["overrides/.icons"] } }`.
  A top-level `custom_icons` key raises `KeyError` at build time.
- The icon path resolves against the working directory of the build, not against the folder
  holding `zensical.toml`. Always build from `docs/`. Built from anywhere else, every Wingman
  shortcode is left in the page as literal text, and `--strict` reports no issue.
- Put the SVGs in `docs/overrides/.icons/wingman/`, outside `docs_dir`, or they ship as site
  assets. A file `wingman/heart.svg` becomes the shortcode `:wingman-heart:`, and the SVG is
  inlined, so `attr_list` classes color it. A template includes one as
  `{% include ".icons/wingman/github.svg" %}`.
- The Wingman SVGs are generated from `ICON_PATHS` in `frontend/src/components/icons.tsx` by
  a script, and never copied by hand. One glyph in the docs means the same thing as in the
  app. The script is `docs/tools/export_icons.py`. Rerun it from the repository root with
  `venv\Scripts\python.exe docs\tools\export_icons.py` whenever an icon changes.
- The modern theme gives its bars and its admonitions no variable of their own. `.md-header`
  takes `--md-default-bg-color--light` and `.md-footer-meta` takes
  `--md-default-fg-color--lightest`, both shared with other elements. That is why
  `wingman.css` sets `background-color` on those two selectors directly. An admonition has
  one extra trap: the stylesheet defines `--md-admonition-bg-color` and never reads it, so
  setting that variable does nothing at all.
- The theme's root font size is 20px, and its own sizes are rem. It would be 22px from
  1600px of window and 24px from 2000px: `wingman.css` holds it at 20px ("The bar and the
  footer" above).
- The theme reserves the room of the scrollbar on every page (`scrollbar-gutter: stable`).
  A headless browser with hidden scrollbars still leaves that room empty, so measure a
  position against the landing page with scrollbars shown.
- The search dialog lives in a shadow root. Only variables reach it: `--color-background`,
  `--color-background-subtle`, and `--color-backdrop` as bare RGB triplets (`11 36 51`),
  and `--md-accent-fg-color` for its marks and its focus ring.
- Theme features to use: `navigation.tabs`, `navigation.tabs.sticky`,
  `navigation.sections`, `navigation.indexes`, `navigation.top`, `navigation.footer`,
  `navigation.tracking`, `navigation.path`, `toc.follow`, `content.code.copy`,
  `content.tabs.link`, `search.highlight`. With tabs and sections on together, the first
  nav level is the tab row, the second level renders as the sidebar's chapters, and the
  sidebar shows the open tab alone.
- A chapter's icon is the `icon` key in the front matter of its index page, for example
  `icon: wingman/music`. The sidebar template includes `.icons/<that path>.svg`, which
  resolves through `theme.custom_dir = "overrides"` (relative to `zensical.toml`) into
  `docs/overrides/.icons/wingman/`. A wrong name fails the build. The same key on a page
  that is not an index puts the glyph on that page's own row. Only `help/faq.md` uses that.
- `extra_css` paths are relative to `docs_dir`, so the stylesheet lives in the built site.
  Put it at `docs/user/assets/stylesheets/wingman.css` and write
  `extra_css = ["assets/stylesheets/wingman.css"]`.
- `theme.logo` and `theme.favicon` are also relative to `docs_dir`. The logo is
  `assets/landing/logo.png`, a 180px file drawn at 32px in the bar and in the drawer. The
  landing page draws the same picture from its own `img/logo-<width>.webp`. The favicon has
  its own file in the app, `frontend/public/favicon-32x32.png`, and that is the source for
  `theme.favicon`.
- A chapter is a nested list whose first entry is the bare path of its index page. A tab
  holds chapters, so it nests twice:

```toml
nav = [
  { "Get started" = [
    { "Quick start" = [
      "start/index.md",
      { "Install Wingman" = "start/install.md" },
    ] },
  ] },
  { "Help" = [
    { "Fix a problem" = [
      "help/index.md",
      { "Download problems" = "help/downloads.md" },
    ] },
    { "Questions and answers" = "help/faq.md" },
  ] },
]
```

  With `navigation.indexes` on, the chapter's own label links to that index page. An index
  page that stands directly in its tab is the tab's link and is missing from the sidebar.
- A page outside `nav` still builds and lands in the sitemap. The landing page is one: the
  logo leads to it, and a tab for it would show no chapters.
- TOML order matters. Plain keys such as `extra_css` and `nav` must stand before the first
  `[table]` or `[[table]]` header, or they become part of that table and are silently
  ignored.
- `font = false` under `[project.theme]` keeps the theme from loading web fonts. `wingman.css`
  sets `--md-text-font` and `--md-code-font` to the app's own system stacks instead, so no
  page asks Google for anything.

### Templates and plugins

As the site uses them on zensical 0.1.1. A partial under `overrides/partials/` with the
name of one of the theme's replaces it. Each of ours is written from the theme's own file
(`venv\Lib\site-packages\zensical_ui\templates\partials\`): compare them after an update of
zensical.

- `main.html` is every documentation page. It extends the theme's `base.html`, puts
  `partials/seo.html` into the `extrahead` block (the Open Graph, Twitter, and JSON-LD
  tags), includes `partials/lightbox.html` after the theme's script, and writes the tab
  title: the page's title, then the site's name unless the title already holds it. It also
  holds the script that closes the contents list of a narrow window.
- `partials/header.html`, `partials/nav.html`, and `partials/footer.html` are described
  under "The bar and the footer" above.
- `partials/path.html` replaces the theme's breadcrumbs so the way home reads "Ultrastar
  Wingman".
- `template: home.html` in a page's front matter picks another template. `home.html` is a
  complete document of its own and does not extend `base.html`.
- `navigation.instant` stays off. It swaps pages without loading them, and the landing page
  shares neither stylesheet nor script with the rest.
- A template reads front matter as `page.meta.<key>` and the `[project.extra]` table as
  `config.extra.<key>`. The navigation is `nav.items`: each item has a `title`, a `url`,
  `children`, `is_index`, and `active`, which is true along the branch of the open page.
  Reading a key of a value that is not there fails the build.
- To tell the landing page from the others, compare `page.canonical_url` with
  `config.site_url`, as `seo.html` does. Do not rely on `page.is_homepage`.
- The 404 page is `overrides/404.html`, a template, not a `404.md`. It has no `page`, so
  whatever it includes needs an `{% if page %}` guard. GitHub Pages serves it at any depth,
  so its links go through the `url` filter, which writes absolute addresses there.
- Links inside a template also go through `url`, because the site lives under a project path.
  `--strict` does not check them. `docs/tools/check_site_links.py` checks the landing page
  and the 404 page.
- A file under `docs_dir` that is not Markdown is copied as it is. That is how
  `assets/landing/` reaches the site, and `assets/social-preview.png`, the picture of a shared
  link. That one is a copy of `docs/social-preview/social-preview.png`: copy it again when
  the card is rendered anew.
- Two plugins are on, each with its own table.
  `[project.plugins.redirects.redirect_maps]` maps a merged page to its new one.
  `[project.plugins.llmstxt]` writes `llms.txt` and, through `full_output`, `llms-full.txt`.
  Its `sections` table lists pages by path or pattern, so a page added to a folder without a
  pattern needs its own entry (`party/` and `songs/`).
- No page asks another host for anything: no web font, no script or stylesheet from a CDN,
  no call to GitHub's API. Keep it that way, and check the network tab after an update of
  zensical or a new plugin.
- No `robots.txt` is shipped. A crawler reads it at the root of the host only, and the site
  lives under a project path, so the file would have no effect.

## Sources

- Google developer documentation style guide, highlights: https://developers.google.com/style/highlights
- Google style guide, images and screenshots: https://developers.google.com/style/images
- Google style guide, UI elements: https://developers.google.com/style/ui-elements
- Google style guide, timeless documentation: https://developers.google.com/style/timeless-documentation
- Google style guide, dashes: https://developers.google.com/style/dashes
- Microsoft Writing Style Guide, top 10 tips: https://learn.microsoft.com/en-us/style-guide/top-10-tips-style-voice
- Diataxis, the framework: https://diataxis.fr/
- Diataxis, how-to guides: https://diataxis.fr/how-to-guides/
- Diataxis, reference: https://diataxis.fr/reference/
- Digital.gov plain language guide: https://digital.gov/guides/plain-language
- Write the Docs, beginner's guide to documentation: https://www.writethedocs.org/guide/writing/beginners-guide-to-docs/
- Mailchimp content style guide, voice and tone: https://styleguide.mailchimp.com/voice-and-tone/
- Apple Support, an article read for consumer help tone: https://support.apple.com/en-us/104987
- Material for MkDocs, admonitions: https://squidfunk.github.io/mkdocs-material/reference/admonitions/
- Material for MkDocs, images: https://squidfunk.github.io/mkdocs-material/reference/images/
- Material for MkDocs, icons and emojis: https://squidfunk.github.io/mkdocs-material/reference/icons-emojis/
- Material for MkDocs, content tabs: https://squidfunk.github.io/mkdocs-material/reference/content-tabs/
