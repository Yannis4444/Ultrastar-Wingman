# Achievements

What a player earns by singing. This guide is the design: the data model, the
evaluation engine and when it runs, the progress rules, and the import/export
format. Read it before touching `backend/src/ultrastar_wingman/achievements/`
or any of the frontend surfaces that draw a badge.

## What an achievement is

One row in `achievements`, made of two halves:

* **presentation** — name, description, icon, colour, `hidden`, `enabled`;
* **definition** — a list of *conditions*, stored as one JSON column, and
  `combine` beside it: `all` of them must hold, or `any` one of them is enough
  (see [All of them, or any of them](#all-of-them-or-any-of-them)).

The definition is never queried in SQL. It is evaluated in Python against the
scores a player already has, so a relational table per condition would buy
nothing and cost a migration every time an operator is added. The JSON is
exactly what the export archive carries, which makes export → hand-edit →
import a round trip.

## Conditions

```json
{
  "scope": "session",
  "metric": "any_score",
  "comparator": ">=",
  "value": 9000,
  "score_filter": { "min": 9000, "max": null },
  "songs": { "ids": ["usdb:1234"] },
  "match": { "combine": "all", "clauses": [] }
}
```

| Field | Meaning |
|---|---|
| `scope` | `global` — every score the player ever got. `session` — the condition has to hold inside **one** party. Under `all` which party is the same for every condition of the achievement (a `GROUP BY session HAVING …`, not one party per condition); under `any` each condition is an alternative of its own and holds or not inside a party of its own. |
| `metric` | What is measured over the scores the filters left. See the table below. |
| `comparator` | `>` `>=` `=` `<=` `<` |
| `value` | The number compared against. |
| `score_filter` | Optional `min` / `max` — drops scores outside the range **before** the metric is computed. "Ten scores above 9000" is `number_of_scores >= 10` with `score_filter.min = 9000`. A `min` above the `max` is refused: no score survives it, so the condition could never be satisfied by anybody. |
| `songs` | Optional. An explicit list of song ids the scores must be on. |
| `match` | Optional. A selector over song metadata instead of a list. `songs` and `match` are mutually exclusive — the editor switches between them. |

### All of them, or any of them

`achievements.combine` (migration 0038) says how the conditions of one
achievement are put together: `all` — every one of them has to hold, the only
meaning a definition had before the column existed — or `any` — one of them
holding is enough. "A score of exactly 1111, or of exactly 2222, or …" is the
shape that asked for it: no list of conditions that all have to hold can say
it.

* **Its own column, not a second shape of `definition`.** The definition stays
  the list it always was in the API, in an archive and in every row, so
  `parse_definition`, the definition comparison in `update_achievement` and the
  `definition` type of the generated client are untouched; the column arrived with `all` as its server
  default, so every row already in a database — the built-ins among them —
  means exactly what it meant. `schema.parse_combine` reads it back the way
  `parse_definition` reads a definition: anything but the two words was written
  straight into the database, and that row is never satisfied rather than an
  exception.
* **The session rule stays honest under `any`.** A session-scoped condition
  still has to hold inside one party — three scores spread over two parties are
  not three scores in a party — but each alternative holds or not in a party of
  its own: there is nothing for two alternatives to agree on. A global one is
  checked over everything, as ever. `session_id` is the earliest party a
  session-scoped condition held in, and `None` when only global ones hold.
* **No conditions is never satisfied** under either word.
* `combine` is half of what an achievement asks for, so it travels with the
  definition everywhere: in the managing listing beside it and in no other
  answer, in `POST` / `PATCH` (`all` when a create leaves it out), in the
  archive, and under every built-in rule below — a built-in's is `all` and
  Wingman's, a `PATCH` that would move it is the same 409 a definition is, an
  import reads it and never applies it, and a reset puts `all` back.

### Metrics

| Metric | Over the surviving scores |
|---|---|
| `any_score` | The best one for `>` / `>=`, the worst one for `<` / `<=`, and with `=` the question "does some score equal this" — *any* is the word in all three cases. There is no separate "highest"/"lowest" metric: which end is meant is what the comparator already says. |
| `sum_of_scores` | Their total. |
| `average_score` | Their mean, rounded down. Zero scores never satisfy it — an average of nothing is not a number. |
| `number_of_scores` | How many there are. |
| `number_of_sings` | How many distinct sings they belong to. A duet scored twice is one sing. |
| `different_songs` | How many distinct `song_id`s. |
| `different_artists` | How many distinct artists, compared case-insensitively. A song that has left the library carries no artist and counts for nothing. |
| `different_genres` | How many distinct genres, stripped and compared case-insensitively. A song with no genre counts for nothing — and so does one whose genre is the literal `None`, which is what USDB writes into a file it has no genre for. `songs/txt.py` reads that as no genre at parse time (`no_value`), and the metric refuses it a second time so that a row scanned before that rule existed does not become a genre of its own. |
| `different_decades` | How many distinct decades, `year // 10 * 10`. A song with no year belongs to no decade and counts for nothing — "the unknowns" is not a decade. |
| `most_sings_of_one_song` | How often the *most* sung song was sung: the highest number of sings any single `song_id` of the surviving scores has. "Sing the same song three times" is this metric at 3, over any number of parties, and the other songs in between do not matter. Sings and not scores, like `number_of_sings`. |
| `number_of_wins` | How many of them came first in their own sing — `scores.placement == 1` with a `scores.field_size` of at least 2. A song nobody else sang is not a win (the field was one), and a tie for the top is a win for everybody holding it (standard competition ranking: both are `1`, and the next one is `3`). Both columns are written when the sing is scored and are never recomputed, so a win survives the losing score being deleted or moved to another singer — which is the whole reason they are stored. A score too old for migration 0026's backfill carries neither and is not a win. |

### The song selector

```json
{
  "combine": "all",
  "clauses": [
    { "field": "genre", "op": "equals", "value": "Rock" },
    { "field": "title", "op": "contains", "value": "love" }
  ]
}
```

`combine` is `all` or `any` — one flat list, no nesting. Fields are the ones
`SongRead` already carries: `title`, `artist`, `genre`, `language`, `edition`,
`year`, `is_duet`, `has_video`. Operators are `contains`, `equals`,
`starts_with`, `regex` for text (all case-insensitive), `equals` for the two
booleans, and `=` `>=` `<=` for `year`.

A clause whose field is missing on the song never matches — a song with no
genre is not "genre equals anything". That holds for `regex` too: `^$` matches
no song, rather than every song without a genre.

#### `regex`

```json
{ "field": "title", "op": "regex", "value": "^(?-i:Live) at .*\\d{4}$" }
```

**Python's dialect**, `re`, and nothing else — the editor is TypeScript and the
two disagree (`(?P<name>…)` is Python's named group and throws in a browser;
`(?<name>…)` is the browser's and `re` refuses it), so the backend is the only
authority on whether a pattern is one. `achievements.ts`'s `conditionProblem`
therefore mirrors only the two refusals no dialect can disagree about — empty,
and longer than `MAX_PATTERN_LENGTH` — and never compiles the pattern to decide.

* **`re.search`, not `fullmatch`**: it matches anywhere in the field, which is
  what makes it the analogue of `contains`. `^` and `$` are how the whole field
  is asked for.
* **`re.IGNORECASE`** (`schema.PATTERN_FLAGS`), because the other three text
  operators casefold both sides and a fourth that alone cared about capitals
  would be a trap. An author who does care writes `(?-i:Live)` — the *scoped*
  form, a bare `(?-i)` being something `re` does not accept.
* The pattern is **never casefolded**. `"\D".casefold()` is `"\d"`: folding a
  pattern the way `contains` folds its value would silently invert it.
* `SelectorClause` **checks it at validation time** (`schema.check_pattern`), so
  the API answers 422 and an archive names the achievement its bad pattern is
  in — carrying `re`'s own message, which is the only thing that says *where*.
  Note that `re.compile` does not refuse only with `re.error`:
  `(a){4294967296}` raises `OverflowError` and a deeply nested pattern can raise
  `RecursionError`, and either escaping would be a 500 at the API and an
  exception thrown out of `parse_definition`, whose whole contract is that it
  throws none. A pattern that reaches `evaluate` uncompilable — a row edited
  straight into the database, the one door a validator cannot guard — never
  matches and is logged, exactly as an unreadable definition is "never
  satisfied".

### What stops a pattern that never finishes

`(a+)+b` is eleven characters and `.*` twelve times over is twenty-six, and
either of them on a subject of a couple of dozen characters asks `re` for more
steps than there are seconds in a year. Python's `re` cannot be interrupted:
there is no timeout, and a thread running a match holds the GIL, so the rest of
the process does not even tick while it runs (measured — the main thread got
zero of three seconds). One such pattern in a definition would therefore hold
`service._write_lock` and the event loop for good, on every pass, past every
restart — and an *imported archive* is a definition somebody else wrote.

So a pattern is refused by its **shape**, at the same door, and there are three
numbers behind it:

* `MAX_PATTERN_LENGTH` (200) — a bound in the spirit of `archive.py`'s caps.
  Length says nothing about cost on its own.
* `MAX_SUBJECT_LENGTH` (200) — how much of a field `_matches_pattern` searches.
  What an open-ended repetition costs is the length of what it repeats over, so
  the budget below only means something if the field has a length too.
* `MAX_PATTERN_COMBINATIONS` (1 000 000) — `schema._combinations` walks `re`'s
  own parse tree and multiplies out how many ways the pattern can try to match
  one field: one per literal, class or anchor; a sum over an alternation's
  branches; and for a repetition, the lengths it may consume times what it
  repeats, once per repetition (saturating, so `(a+)+` is not actually computed
  to `200²⁰⁰`). Anything unrecognised — a backreference, whatever a later Python
  adds — counts as past the budget rather than as free.

That refuses every shape of catastrophic backtracking there is (a repetition
around a repetition, a repetition around an overlapping alternation, a chain of
`.*`, a chain of `a?`) and leaves everything an ordinary rule wants: two
open-ended repetitions and an alternation between them is ~200 000. The parse
tree is walked rather than the pattern's characters because a `*` inside `[…]`
read as a repetition would be a hole, and only the engine's parser cannot
misread the engine's syntax. It is a private module (`re._parser`, `sre_parse`
before 3.11); the tests fail loudly if a future Python moves it.

What is left is a bound, not a promise of speed: the slowest pattern that gets
past the budget takes a couple of seconds against a 200-character field
(`a?` nineteen times, measured), and a pass runs a clause per score. Seconds per
field rather than never, which is the whole difference. `conditionProblem` in
`achievements.ts` does not mirror this refusal — it is structural, not textual,
and a second regex parser in TypeScript would be the hole again — so it is one
of the refusals an author meets on Save, in the sentence `validationMessage`
puts on the page.

## Who earns them

**Players**, not accounts: `scores.player_id` is what an achievement is keyed
on, so a guest player who sang tonight earns badges the host screen can show,
and a registered account sees them on its user page through its player.

Two scores earn nothing and this is deliberate:

* a score whose `player_id` is NULL — USDX scored under a name matching no
  launched slot, and Wingman has no idea who that was;
* a score on a song that has left the library, **for a condition that filters
  by song** — the metadata row it would be matched against is gone. Unfiltered
  conditions still count it: it was still a score somebody got.

A song that is only **away** is another matter: off the list after a rescan or a
start that did not find its folder, but remembered in `removed_songs` so that it
gets its id back. Its scores still earn nothing new, but "could not look" is not
"gone": a pass leaves an **earned** row exactly as it is (date, party, numbers)
while one of its conditions asks about the song (`songs`, `match`, or one of the
`different_artists` / `different_genres` / `different_decades` metrics) and the
player holds a score on an away song that might have counted for it
(`evaluate.could_not_look`). An unplugged drive therefore revokes no badge and
announces none a second time. A song deleted with its files is gone, and costs
the badge as before.

## When achievements are evaluated

Evaluation is **recomputation from the scores**, never an incremental counter.
For one player it is one query and a pass in memory, and it is what makes the
following correct for free — a counter would drift on every one of them:

* the global toggle being switched off and on again;
* an achievement's definition being edited, or a new one imported;
* `stats.moderate` reassigning a score to another singer, or deleting one.

### The triggers

| When | Who is re-evaluated |
|---|---|
| A sing finishes (`karaoke.service._finish`, right after `scores.recorded`) | Every player scored in that sing. |
| A score is reassigned (`PATCH /stats/scores/{id}`) | The old player **and** the new one. |
| A score is deleted (`DELETE /stats/scores/{id}`) | The player it was on. |
| An achievement is created, edited, imported, reset, enabled or disabled | Every player, as a background pass. |
| The global toggle is switched **on** | Every player, as a background pass. |

Three of those are worth spelling out.

* **Deleting** one starts no pass: its `player_achievements` rows go with it,
  and nothing about anybody else changed.
* **An icon** — uploaded or removed — starts none either. What an achievement
  looks like has nothing to do with who has earned it.
* Switching the toggle **off** starts none: nothing is evaluated while it is
  off, and the badges are kept. Switching it back on is the pass that brings
  them up to date.

The background pass is a tracked `asyncio.Task` per write (`start_full_pass`),
logged on failure and cancelled at shutdown before the engine goes — never
fire-and-forget. A module-level `asyncio.Lock` serialises the write half of
every pass: a finishing sing and a `stats.moderate` correction can otherwise
both find no row for a player and both insert the same composite primary key.

Nothing is broadcast when a pass *finishes*. `achievements.earned` belongs to a
sing, and a pass over the whole record has no sing to name — the write that
started it has already said what a client needs to hear.

### The pass

For each player: one query pulls their scores joined to their sings and to the
songs those sings were on, and the rows are grouped by `session_id` in memory.
Every enabled achievement is then evaluated against that set. A party of four
with a few hundred scores each and fifty achievements is a few hundred
thousand comparisons — microseconds, and no cache to invalidate.

`session`-scoped achievements are satisfied when **any one** session satisfies
every session-scoped condition of that achievement; global conditions in the
same achievement are checked over everything. An achievement mixing both is
legal and means "this much tonight, by somebody who has also done that much
overall". That is `all`; under `any` the achievement is satisfied the moment
one condition is — a session-scoped one inside some single party, a global one
over everything (see [All of them, or any of them](#all-of-them-or-any-of-them)).

### Revocation

Recomputation is the truth. An achievement whose conditions no longer hold has
its `earned_at` cleared — the only way a mis-attributed score can be fully
corrected. The row itself stays, because it still carries the progress; and
one that is earned again is stamped with a **fresh** `earned_at`. There is no
memory of the first time: the moment an achievement was earned is not derivable
from the scores, so a date that survived its own revocation would be a claim
the data cannot back.

## Progress

Stored per (achievement, player) so the user page never recalculates.

A condition has a progress fraction only when it is **monotone in the right
direction**: a growing metric (every one but `any_score` with a `<`
comparator) compared with `>` or `>=`. `=`, `<` and `<=` have none — there is
no progressing toward *fewer*, and a bar that fills as you get worse would be
a lie.

* A condition's progress is `min(current, target) / target`.
* An achievement's progress is its **least complete** condition — all of them
  have to hold, so the weakest is the honest number.
* For `session` scope it is measured in **one** party: the party that satisfied
  the session-scoped conditions, or the player's **newest** party while none
  has. Never the best one they ever had. See below.
* Under `any` it is the mirror image: the **most complete** condition, because
  one route is enough and the closest one is the honest number
  (`evaluate._evaluate_any`). A tie keeps the condition listed first, as a tie
  for the weakest does. A session-scoped condition is measured in the party it
  holds in, or the player's newest party while it holds in none — the rule
  above, condition by condition — and `progress_session_id` is the party the
  winning condition was measured in. Once the achievement is **earned** only
  the conditions that hold are weighed, so the number beside the badge is a
  route that earned it; when none of those has a target the row stores `NULL`,
  rather than a half-full bar of a route nobody took beside a won badge.
* An achievement with no progressible condition stores `NULL` and draws no
  bar.
* A `hidden` achievement draws no bar until it is earned — a bar would leak
  what it is for.

### A party-scoped bar counts the party being sung

"Ten songs in one evening" is ten songs again tomorrow, so its bar is about
*this* evening. A bar stuck at 9 of 10 from an evening in September says the
singer is one song away when they are ten, and it can never move again.

The engine has no clock (nothing in `evaluate.py` does), so this is answered in
two halves:

1. `evaluate._progress` measures a session-scoped condition in the **last**
   party in row order — the newest one the player has scores in, since
   `service.load_rows` orders them chronologically and two parties never
   interleave — and carries out which party that was as
   `Outcome.progress_session_id`. `service._write` stores it in
   `player_achievements.progress_session_id`. The exception is a party that has
   already satisfied every session-scoped condition (`earned_in`): that party
   is the one measured, for good, because the number beside an earned badge is
   a record of how it was reached. An earned "ten songs in one evening"
   therefore reads 10 of 10 whatever is sung tonight, and it is also what puts
   the remaining global condition on the bar of a *mixed* achievement whose
   one-evening half is already done.
2. `achievements/api.py` (`_read_row` → `_current`) compares that against
   `stats.service.current_session()`, the party that is still going. While
   they are the same party the stored number is what the bar says; once the
   party is over the answer is `0`, with `progress_target` kept — so the row
   still draws a bar, at nothing.

`0` and never `NULL`: `NULL` is how a row with no progress at all says it has
no bar, and a row that had one last night still has one tonight. An **earned**
achievement is left exactly as it is — the number beside a badge is a record of
how it was reached, not an invitation.

Two consequences worth knowing:

* Progress from a **global** condition carries no `progress_session_id` and is
  never zeroed. Where an achievement mixes the two scopes, the stored party is
  the *weakest* condition's (the *closest* one's under `any`) — so a mixed achievement can perfectly well read a
  global number that stands still between parties. Progress is one condition's
  number, and that is the condition it came from. (No shipped achievement
  mixes scopes.)
* Under `any` the closest condition is picked when the pass runs, while the
  party it was counted in may still be going. Once that party is over the row
  reads `0` of that condition's target — even where a global alternative is
  further along — until the next pass picks again. The engine has no clock, so
  it cannot know the evening will end; the bar is wrong in the safe direction.
* A row written before migration 0029 carries `NULL` and therefore shows the
  old best-party figure until the next pass rewrites it — a sing the player is
  scored in, or any edit to the catalogue. Nothing runs a pass at startup, and
  a migration inventing a party id would be a claim about an evening the
  column was not written in.

## Hidden achievements

`hidden` is enforced by the API, not by the UI. `GET /achievements` blanks
`name`, `description` and `icon` (and `has_image` / `icon_version`, and
`holder_count`) on a hidden achievement the caller has not earned. A client that
ignored the flag would otherwise spoil every surprise. How many people found
one says it can be found, and how often, so the count goes with the name.

"The caller" is the caller's **own player**, resolved the way `stats/api.py`
resolves one: an account linked to a player. A guest phone and the host screen
have no player and have therefore earned nothing.

That is the answer **everybody** gets, an administrator and the host screen
included. Holding `achievements.manage` is not the same as using it: the same
listing feeds the user page and the TV, and a hidden achievement spelled out
there — on the phone of the one person who is always signed in as an
administrator, or across the room on the projector — is the surprise gone for
the whole party.

Unmasking is therefore something a caller *asks* for:
`GET /achievements?manage=true` answers with every row whole and every row's
`definition`, takes `achievements.manage` (403 without it), and is asked for by
exactly two surfaces — the achievements admin page and its editor
(`achievements.MANAGE_CATALOGUE` in the frontend). It is a separate query, so
the masked listing and the managing one are two cache entries rather than one
overwriting the other.

`GET /players/{id}/achievements` masks over the **subject** instead — it is
that player's record, not the reader's, and a manager reading it is a reader
like any other — and nulls `progress_current` / `progress_target` on a masked
row as well, because a bar that filled would say what the badge is for as
loudly as its name would. It carries no `definition` for anybody: what an
achievement asks for is the management page's business, and that page reads the
catalogue.

`definition` is never in a masked row, and never on the event bus either: the
bus is open to anonymous clients, and what a hidden achievement asks for is the
surprise itself.

`GET /achievements/{id}/icon` is masked as well — a masked row still carries
its id, so "you would have to know the id" protects nothing, and an uploaded
picture gives the surprise away as loudly as the name would. It is the one
place where the rule is "once **anybody** has earned it" rather than "once the
caller has": earning one announces it to every socket, and a phone drawing
somebody else's badges has to be able to draw this one. A kept-back picture is
the same 404 as no picture at all.

It is also the one place where holding `achievements.manage` is still enough on
its own, with no `manage=true` to ask with: an `<img>` src carries no query of
the client's, and the management page has to be able to draw the picture of the
achievement it is editing. Nothing leaks by it — a masked row answers
`has_image: false`, so no singer-facing surface ever builds this URL for a
hidden achievement.

## How many hold one

`AchievementRead.holder_count` is how many players hold an achievement: rows
with `earned_at` set, joined to `players` so the rows a deleted player leaves
behind are not counted, while a player out of the singer picker
(`players.hidden`) is. One GROUP BY (`service.holder_counts`) per answer, never
a query per achievement. It is in the catalogue (masked and managing), in a
player's record (masked over the subject, like the rest of it) and in
`achievements.earned`. It is `None` on a masked row and on the answer to a
single write (create, edit, reset, the icon routes), which counts nothing: a
client reads `None` as "no line", never as "nobody".

Only `AchievementModal` and `HostAchievements` draw it (ui-guidelines §5, §7).
A phone whose player did not sing refetches nothing on `achievements.earned`,
so the modal's number is as of its last fetch.

## The order of the catalogue

`achievements.sort_order` is one integer column over the whole table, and every
listing reads it: `GET /achievements`, a player's own record
(`rows_of_player`), and the achievements an `achievements.earned` payload
carries (`by_ids`). The evaluation pass reads it too (`_enabled`), and that is
what puts the payload's badges in this order rather than `by_ids` — a pass
answers with what it newly earned in the order it walked, and the host screen
throws them in exactly that order. There is one order, and it is the order
badges appear in everywhere. `created_at` breaks a tie, so two rows sorted the
same keep the order they were made in instead of shuffling between requests.

`PUT /achievements/order`, `achievements.manage`:

```json
{ "ids": ["a-own", "builtin-first-song", "…"] }
```

The **whole** catalogue, every id exactly once. Anything else — one left out, an
id nothing holds, the same id twice — is a 422 `order_mismatch` and nothing is
renumbered, the same refusal `PUT /playlists/{id}/entries/order` gives for the
same reason: a partial order would silently decide where everything it left out
belongs. The management page holds every row already, so sending the lot costs
it nothing, and there is nothing per caller to work out — a manager sees the
catalogue whole, disabled and hidden rows included.

The numbers are handed out 0, 1, 2 … in the order sent rather than nudged, so
the stored column *is* the order rather than an arithmetic accident of what the
rows held before. The route answers the managing listing, so the page that
reordered can hold what it drew, and broadcasts `achievements.changed` like
every other catalogue write. **No background pass:** where an achievement sits
in the list has nothing to do with who has earned it.

**It is the only write a caller aims at one row.** Neither `POST /achievements`
nor `PATCH /achievements/{id}` carries a `sort_order`: a new achievement lands at
the end of the list (`_next_sort_order`), and where a row sits after that is this
route's business alone. Two writers of one column with different rules — one permutation of the
whole table against one row set to any number — is a bug waiting for the day two
rows share a number, and the order is the host's arrangement of the catalogue
rather than a field of one achievement anyway. A body that names the field is
the no-op Pydantic makes of a field the model does not declare, not a 422:
refusing a whole edit over a number is no help to anybody, and an older client
is the likeliest sender.

One write over the column is left besides it, and deliberately: an **import**
takes the places its archive carries (see [Import](#import)). That is the same
kind of write as a permutation — a whole set of rows with a coherent order, carried over from the
instance that exported them — rather than a single-row poke, and dropping it
would make export → import stop being a fixed point over the order. What it can
leave behind is two rows on one number, which every listing settles the same way
each time (`sort_order`, then `created_at`) and which the next arrangement
washes out.

The admin page draws the catalogue as **one list** over all of it and sends that
list exactly as drawn, so a built-in may sit between two rows somebody made here
and one of those may lead the whole catalogue. The page adds no rule of its own
on top of the single column: what the host arranges is what is stored, and there
is nowhere in the app a shipped achievement and a party's own are kept apart.

Undoing a refused order is the page's business, and what it goes back to is the
order **the server still has** — never "the order before this move": a drag
rearranges the rows as the finger crosses them and saves once, at the end, so
the move before the refused one *is* the refused one. On `order_mismatch` it
also asks for the catalogue again, that refusal meaning somebody else created,
imported or deleted an achievement while this page held the old list; without
the fresh listing every further gesture is refused for the same stale reason.

A **reset** therefore leaves `sort_order` alone (see below): the order belongs
to the host, not to the achievement.

## Settings

The global toggle and the host-screen timing are **not** on the Settings page.
They live in a private `SettingDefinition` dict inside `achievements/`, exactly
like `tags/builtin.py`: read by everybody on `GET /achievements` (the host
screen and every phone need them), written only through `achievements.manage`.

| Key | Default | What |
|---|---|---|
| `achievements.enabled` | `true` | Achievements for the whole app. Off: nobody earns anything and no badge is drawn. |
| `achievements.host_seconds_base` | `4` | Seconds a row of badges stays on the host screen. |
| `achievements.host_seconds_per_badge` | `2` | Added to it for each badge in the row. |

## Permission

One capability, `achievements.manage`, in no role bundle — like
`songs.delete` and `stats.moderate` it starts with nobody but the
administrator. Reading the catalogue and a player's badges needs no capability
at all: the host screen and every guest phone draw them.

It still needs a seeding migration (0024). An administrator holds every
capability because `ADMIN` is `ALL_CAPABILITIES` and not because a row says so,
but `role_permissions` is seeded literally for every role including `admin`
(migrations 0006 to 0020 do the same), and `test_permissions` compares the two.

## The events

Two of them, and they say different things. `achievements.earned` says somebody
*reached* one; `achievements.changed` says the catalogue itself is different now.

### `achievements.earned`

One per **sing**, not per player, so the host screen's choreography cannot race:

```json
{
  "event": "achievements.earned",
  "sing_id": "…",
  "players": [
    { "player": { … }, "achievements": [ { … } ] }
  ]
}
```

Broadcast from `_finish` after `scores.recorded`. It goes to every socket:
earning a hidden achievement reveals it, and the scores it was earned from are
already on the bus.

Each badge in it carries its `holder_count` as of the pass that earned it, the
singer included: `earned_by_players` counts after `evaluate_players` has
committed, on the same session. The host screen reads the count off the payload
and not off its cached catalogue, because an earn broadcasts no
`achievements.changed`, and a catalogue refetch on every sing would be a request
from every phone in the room. So one holder is the singer, and the TV says
*First to earn it*. Two singers of one duet who both earn it read *Earned by 2
players*. See [How many hold one](#how-many-hold-one).

### `achievements.changed`

```json
{ "event": "achievements.changed" }
```

No payload at all, for the same reason `tags.changed` has none: what a listener
may see of the catalogue is masked **per caller**, and the bus does not know who
is on the other end. A row that is whole for the player who earned it is blank
for the stranger beside them, so there is nothing one payload could carry that
would be right for both. Every client refetches `GET /achievements`, which masks
for whoever asks.

Broadcast from every write that changes what `GET /achievements` answers, and
from nothing else:

| Write | Why it changes the answer |
|---|---|
| `POST /achievements` | A row appeared. |
| `PATCH /achievements/{id}` | Any field of it, the `enabled` flag included. |
| `POST /achievements/{id}/reset` | A built-in is back to what Wingman ships — a new name, a new colour and new conditions in one write. |
| `DELETE /achievements/{id}` | A row went. |
| `PUT /achievements/{id}/icon` | `has_image` flipped, and the picture behind it is a different one. |
| `DELETE /achievements/{id}/icon` | `has_image` flipped back. |
| `PUT /achievements/order` | The listing is in `sort_order`, so the answer's own order moved. |
| `PATCH /achievements/settings` | The settings ride along in the same answer — and `enabled` decides whether anything is drawn at all. |

A refused write sends nothing: a 409 on a built-in delete, a 409 on a
`definition` or a `combine` that would change a built-in, a 409 on a reset of something nobody ships, a
422 on a definition the models reject, a 422 on an order that is no permutation
of the catalogue and a 404 on an unknown id all changed no row. Neither does a
settings PATCH that named no field.

## Import and export

A `.tar.gz` holding one directory per achievement:

```
builtin-score-9000/achievement.json
builtin-score-9000/icon.png          (only when the achievement has an uploaded icon)
```

`achievement.json` is the presentation fields plus the definition, in the
shape this document describes. **JSON, not YAML** — a YAML emitter is not a
few lines of code and the project takes no dependency it can avoid
(code-style.md).

The format layer is `achievements/archive.py` and knows nothing of FastAPI, of
the database or of the filesystem: it turns rows into bytes and a stranger's
bytes back into achievements. `service.export_archive` /
`service.import_archive` are what read the icons off the disk and write the
rows; `POST /achievements/export` and `POST /achievements/import` are the two
routes over them.

### The file

```json
{
  "id": "builtin-score-9000",
  "name": "Golden Voice",
  "description": "Score 9,000 or more in a song.",
  "icon": "trophy",
  "color": "gold",
  "hidden": false,
  "enabled": true,
  "sort_order": 3,
  "combine": "all",
  "definition": [ … ]
}
```

`combine` is always written by an export, right above the conditions it is
about, and may be left out of a file: absent means `all`, which is what every
archive exported before the field existed meant, so those import exactly as
they did. A value that is neither word is refused like any other bad field.
Like a missing picture, a missing `combine` is part of the whole description an
entry is: importing it over a row that said `any` puts that row on `all`.

Two spaces of indent, no escaped non-ASCII and a trailing newline: the point
of a directory of small files is that a person opens one, understands it and
edits it. Unknown keys are **refused**, not ignored — a `"colour"` that was
quietly dropped is exactly the mistake a hand-edited file invites, and a
rejection that names the key is one keystroke from a fix. A UTF-8 BOM is read
past rather than refused — a Windows editor writes one in front of what it
saved, and a format meant to be hand-edited cannot fall over it.

The directory name is the id and has to equal the `id` in the file. That is
what stops two directories being the same achievement, and what catches a
directory copied to make a new achievement whose id was never changed with it.

`built_in` is **not a field**. An imported achievement is one of the shipped
set if and only if its *id* is one Wingman ships (`builtin.BY_ID`) — a flag in
a file a stranger wrote would otherwise be a way to mint an undeletable row.
Writing `"built_in"` into the JSON is therefore a rejection like any other
unknown key rather than a field that silently does nothing.

Export is **deterministic**: members sorted by id, no gzip filename, and a
zeroed mtime, owner and mode on every tar header. The same catalogue exported
twice is the same bytes, so two archives are diffable.

### Export

`POST /achievements/export`, `achievements.manage`. The body names the ids
(at least one); an id the catalogue does not hold is a 404 naming it, rather
than an archive quietly missing one of the achievements that were asked for.
The answer is the archive as an attachment.

It needs the *write* capability although it only reads, because an archive
carries the two things `GET /achievements` deliberately keeps back: every
achievement's `definition`, and the unmasked name and description of a
`hidden` one.

An export is a faithful copy of the row, definition column included — one
somebody hand-edited into a shape the condition models refuse comes out as it
stands, so it can be fixed in the archive.

### Import

`POST /achievements/import`, `achievements.manage`, one multipart file.
Matched **by id**: a known id is updated in place, an unknown one is created.
That is what makes export → hand-edit → import a round trip and what lets a
built-in be shared between instances. The answer names what happened —
`{"created": [...], "updated": [...]}` — so the page can say something true
rather than "done".

The one field an archive cannot carry into the catalogue is a **built-in's**
`definition` — and its `combine`, the other half of what it asks for. It is still in the file — an export is a faithful copy of the row,
and that is what keeps the round trip a fixed point — it simply has no effect on
one of the shipped ids. See the table.

| What it meets | What it does |
|---|---|
| An existing ordinary row | Updates every presentation field **and** the definition and `combine`, exactly as `PATCH` would — plus, where the file carries one, the place in the list a `PATCH` cannot touch (below). |
| An existing **built-in** | Updates every presentation field the same way and **leaves its conditions where they are**, `built_in` included: what one of the shipped built-ins asks for is `builtin.py`'s, and an `achievement.json` in a text file would otherwise be the way straight round the 409 `PATCH` gives. The row still counts as updated — it really did change, only not there — and the skipped definition is logged. |
| An unknown id that Wingman ships | Creates it **as a built-in**, with the conditions out of `builtin.py` rather than out of the file, and `combine` `all`. The id is the only thing that may say a row is one of the shipped set, which is what lets a shipped achievement be handed from one instance to another. |
| Any other unknown id | Creates it as an ordinary row. An archive cannot mint an undeletable achievement of its own. |
| An entry with an `icon.<ext>` | Stores it through `images.py` — the same allowlist, byte cap and pixel cap an upload goes through. |
| An entry **without** one | **Clears** whatever picture the row had. The archive is the whole description of the achievement it names, and anything else would make importing the same archive twice mean two different things. |
| A `sort_order` in the file | **Taken.** An existing row moves to the place the archive gives it, a created one starts there. The one write over that column besides `PUT /achievements/order` — see [The order of the catalogue](#the-order-of-the-catalogue) for why an archive is allowed it where a `PATCH` is not. |
| `sort_order` left out of the file | A new achievement lands at the end of the list; an existing one keeps the place it has. |

The whole archive is parsed and every picture validated **before a row is
written**, so a broken file changes nothing at all. One
`achievements.changed` for the whole archive, not one per row, and then the
same background re-evaluation pass a create or an edit starts: an imported
achievement that is already true of what somebody sang is earned the moment it
exists.

Icons cannot join that transaction, so they are **staged**: every picture the
archive brought is written to a directory of its own beside the icons *before*
the commit, and moved into place after it. Nothing that is already being
served is touched until the commit has gone through. Writing is the step that
runs out of disk, so it has to be the one that happens while rolling back is
still free — otherwise a full disk on the fifteenth achievement answers
"nothing happened" having already deleted the first fourteen pictures. A
rename that fails *after* the commit leaves a row naming a file that is not
there, which is the state a picture deleted behind Wingman's back already
leaves: the icon endpoint answers 404 and re-importing puts it right. Failing
the request instead would say the import did not happen, which by then would
be untrue.

### Reading a stranger's archive

The upload is a file somebody else wrote, so the reader is the defensive half:

* **nothing is ever extracted to a path from the tar** — members are read in
  memory with `extractfile`, so no member name can become a path on this
  machine;
* a member that is not a regular file — a symlink, a hardlink, a device, a
  fifo — is refused. A *directory* member is skipped, because other tar
  writers emit one per directory;
* a member name that is absolute, that names a drive, that holds a backslash,
  a `..` or a `.`, or that has anything but the two segments this format
  allows, is refused; so is the same member twice;
* an id is checked as strictly as a filename, because it *is* one: it is the
  directory in the archive and the stem of the icon file on disk. Lowercase
  letters, digits and dashes, at most 64 of them, no dots and no separators —
  and not one of the names Windows resolves to a device in every directory
  (`con`, `nul`, `com1`, …), which would send `con.png` to the console rather
  than to the icons directory.

The caps, all in `archive.py` as module attributes:

| Cap | Value | Why |
|---|---|---|
| `MAX_ARCHIVE_BYTES` | 32 MB | The upload. Icons are 5 MB apiece at most, so this is a few dozen of them and every JSON beside them. The route reads one byte past it, so an oversized upload is never buffered whole. |
| `MAX_UNCOMPRESSED_BYTES` | 128 MB | What it may **decompress** to, counted *while* it is read. This is the cap that matters: the ratio between the two is where a gzip bomb lives, and a limit checked afterwards is not a limit. |
| `MAX_MEMBERS` | 512 | Two per achievement plus a directory entry apiece — well past any catalogue somebody hand-maintains. |
| `MAX_JSON_BYTES` | 256 KB | One `achievement.json`. A definition is a few hundred bytes; this only stops one member eating the whole budget. |
| `images.MAX_IMAGE_BYTES` / `MAX_IMAGE_PIXELS` | 5 MB / 50 MP | One icon, through the very same rules an upload goes through. |

Every refusal is a specific exception (`ArchiveTooLargeError` → 413,
everything else under `ArchiveError` → 422) carrying a sentence that names the
member or the achievement it was about. Somebody who exported from one
instance and imported into another has to be told *which* achievement and
*what* was wrong, never "invalid archive".

## Icons

An achievement's icon is either one of the app's own glyphs (`ICON_PATHS`) in
one of the four tag colours, or a picture that replaces it: an uploaded one,
or — for a built-in — the one Wingman ships. Uploads go through the same
validation as player avatars — the same code, factored into `images.py`: a
content-type allowlist the bytes have to agree with, a byte cap and a pixel
cap read out of the file's own header, and no image library. One file per
achievement under `<data dir>/achievement_icons`, the previous one dropped
even when it had another extension.

**The shipped pictures** (`pictures.py`) live in the package at
`achievements/images/<id>.png`, full size, with `images/small/` the same at
256 px; how they are made is [achievement-artwork.md](achievement-artwork.md).
`picture_of(achievement, size)` is the one rule: the upload if the row has
one, else the shipped file if the row is a built-in and the file exists, else
nothing. That rule feeds `has_image`, `icon_version` and the icon endpoint, so
a fresh database draws a built-in whose artwork exists with that artwork, an
upload stands in front of it, and removing the upload (or a reset) goes *back*
to it rather than to a glyph — a built-in is never drawn with a glyph while its
picture ships. "And the file exists" is not a formality, even though all
thirty-five have their artwork since 2026-09-05
([achievement-artwork.md](achievement-artwork.md) §9): a built-in arrives
before its picture does, and for that span it is drawn with its glyph. The disk
is asked and not `builtin.py`, which is what makes that the ordinary answer
rather than a broken one. `AchievementRead.image_shipped` says which of
the two is drawn, which is what lets the editor offer **Back to the included
picture** instead of a glyph. Export carries uploads only: every instance has
the shipped files, and an archive that carried one would come back through
import as an uploaded copy, breaking the fixed point the archive promises. The
frozen build lists the directory in the installer's `datas`; `images_dir()`
looks in the unpacked bundle first, the way `db.migrations_dir()` does.

`GET /achievements/{id}/icon?size=small|full` (default `full`) picks the
variant: `small` is what every badge the app draws asks for
(`achievementIconUrl`'s default), because the originals are over a megabyte
each and the user page draws the whole catalogue; an upload has no variant and
answers either size with itself, the browser scaling it — nothing resizes on the
server, that would take an image library. `full` is for a view that shows one
badge large, and `AchievementModal` is the one that does — the only caller that
passes `resolution="full"`, and only while it is open, so the megabyte is
fetched when somebody has asked to look at one badge rather than on every page
that draws a strip of them.

`AchievementRead.icon_version` is the cache buster for
`GET /achievements/{id}/icon`, the same field `PlayerRead.avatar_version` is
for an avatar and out of the same helper (`images.image_version`). Replacing a
picture changes neither the URL nor `has_image`, so without it a browser draws
the copy it already has until that copy goes stale. It is the stored file's
modification time in milliseconds — **derived, not a column**: a column would
have to be moved by hand at every write, and a picture that arrived through an
archive import or a restored data directory would leave it lying. `None` when
there is no picture, when the file behind it is gone, and on a **masked** row:
a version that moved would say a hidden achievement has a picture just as
loudly as `has_image` would.

The badge is a rounded square (`border-radius: 0.5em` on a 2.5em side, so the
proportion holds from a 40 px row to the TV): a plate in the achievement's
colour with the glyph centred, or the picture cropped to that shape. Square
rather than round because the pictures are full-bleed squares
([achievement-artwork.md](achievement-artwork.md)); a glyph badge keeps its
coloured plate because a tag's square is `--input-bg` under a coloured glyph,
and the plate is what tells the two apart. Earned draws it in full colour;
unearned draws `--color-darkerer` on `--input-bg`, a picture drained to grey;
hidden-and-unearned draws `lock` with "Hidden achievement" where the name would
be.

## The included set

Thirty-five of them, declared as data in `achievements/builtin.py` and seeded as
ordinary rows with `built_in = true` and **stable slug ids**
(`builtin-score-9000`), which is what import/export needs to recognise one.
Three migrations seed them, in the batches they arrived in: 0023 the first
seventeen, 0030 the seventeen added on 2026-09-04 — a ladder of wins, one badge
per decade, two hidden ones about the range of an evening, and eight nods to
songs and bands, two of those hidden as well, which makes four hidden in that
batch — and 0031 *All Night Long*, twenty songs in one party, the third rung of
*Five in a Night* → *Iron Lungs*.

The order the file lists them in is what a **fresh** database is seeded with,
and it is not the order they arrived in: the six that are **hidden until
earned** stand at the end of it, so *Brave Soul* — first batch — sits behind the
second, and a rung added to a ladder later stands with its ladder rather than
behind everything (*All Night Long*, directly after *Iron Lungs*). A catalogue
read as a list of things to go for should have neither locked holes nor a broken
ladder in the middle of it. Which ids a seed revision is responsible for is
frozen in that revision (0030's and 0031's `NEW_IDS`) rather than read as a
slice of `BUILT_INS`, and that is what makes ordering the file by what it means
safe; what such an order may not do is renumber the rows an older revision
already seeded, and it does not — the order of an existing catalogue is the
host's. So the same achievement lands in two different places depending on the
database it reaches, and both are intended: behind *Iron Lungs* on a fresh one,
at the end of the host's arrangement on one that was already seeded.

`built_in = true` buys exactly three things:

| | |
|---|---|
| `DELETE /achievements/{id}` | A 409. An instance always has the set it ships with; it may switch one off instead. |
| Its **conditions** | `builtin.py`'s, and nothing else's — every one of them asks for `all` of its conditions. A `definition` or a `combine` that would change them is a 409 from `PATCH`, and an import writes every other field of a built-in but leaves its stored conditions and `combine` alone. *Golden Voice* therefore means the same thing at every party, whatever it has been renamed to. |
| `POST /achievements/{id}/reset` | Only a built-in has one — see below. |

Everything else about one is as editable as any other achievement's: the name,
the description, the glyph, an uploaded picture, the colour, `hidden`, the place
in the list and whether it is on at all.

A seed migration reads `builtin.py` rather than repeating the list, so the set
exists once — but it names its own columns, and what it seeds is what a
**fresh** database starts with. Adding a built-in later therefore needs its own
revision, and that revision has to be **insert-if-absent**: 0023 imports the
file live, so a database created after `builtin.py` grew was seeded with the
whole of it there, while an older one holds only what the file said at its
time. 0030 is the worked example — the ids it is responsible for are frozen in
the revision itself, the values still come out of `builtin.py`, and
`sort_order` continues after the highest in the table, because the order of the
catalogue is the host's and the numbers already in it are theirs. 0031 is that
revision at one row.

So adding a built-in is `builtin.py`, a revision in that shape — and then the
**mirrors** of the list, which are where the time actually goes: the fixture
`frontend/src/test/achievements.ts` (id, name, glyph, colour and `hidden`, in
`BUILT_INS` order — nothing compares it against `builtin.py`, so it drifts
silently), `PICTURES_PENDING` in `backend/tests/test_achievements_api.py` until
the two PNGs exist (the one mirror a test does hold to: the picture test asks
the disk for every id outside that set — and the set is empty today, so a new
built-in puts its id in and takes it out again a picture later), an entry in
§4 of [achievement-artwork.md](achievement-artwork.md) with its row in §9, the
table in `docs/user/achievements/index.md`, and every count in the
documentation — thirty-five shipped, twenty-nine of them visible.

A seed migration inserts rows and **starts no pass**, which matters the moment
one runs on a database that already has a history. An achievement nobody has
been measured against holds no `player_achievements` row, so it is drawn in the
off state with no bar for everybody until something recomputes them, and
nothing about starting the app does. Every catalogue write does
(`start_full_pass`) — switching the feature off and on is the quickest of them
— and a singer's next sing recomputes that singer over their whole record. So a
badge somebody already deserved before the upgrade is awarded late rather than
never.

### Reset

`POST /achievements/{achievement_id}/reset`, `achievements.manage`. Puts one of
the shipped built-ins back the way Wingman ships it. Anything else in the
catalogue is a 409: an achievement somebody made here has nothing to be put
back to.

| Field | What a reset does |
|---|---|
| `name`, `description`, `icon`, `color`, `hidden` | Back to `builtin.py`. |
| `definition` | Back to `builtin.py`, written raw exactly as the seed migration writes it — so a reset row and a freshly seeded one are the same row. `combine` back to `all` with it. |
| `sort_order` | **Left exactly as it is.** The order of the catalogue is the host's — they arranged it with `PUT /achievements/order`, which numbers the whole table — so this row's index in `BUILT_INS` means nothing beside the numbers the others now hold, and putting it back would drop the row at an arbitrary spot rather than "where Wingman had it". A reset restores what an achievement *is*, not where it is filed. |
| `icon_file` | **Dropped**, file and all — which is what puts the shipped picture back in front (or, for a built-in whose artwork does not exist yet, the restored glyph). An upload left standing would make the reset look as though it had done nothing. |
| `enabled` | **Left exactly as it is.** Switching a built-in off is the one thing a party is told it may do to one, and undoing that would be unwelcome. |

Then `achievements.changed` and a background pass over every player, like any
other catalogue write: restored conditions can award a badge and can take one
away.

Because no other write may touch a built-in's conditions, a reset is also the
**only** way an improved definition in `builtin.py` ever reaches a database that
was seeded with the old one — the seed migration runs once. That is a known
limitation of shipping the set as ordinary rows, and reset is what an operator
does about it.

The presentation half of an improvement travels the same way, and deliberately:
`description` and `hidden` are the host's to edit, so a migration rewriting them
would overwrite a party's own words, while one rewriting the definition alone
would leave a sentence asking for a number the conditions no longer compare
against. And a definition raised in a migration would revoke the badge from
everybody who earned it under the old number without a host ever pressing
anything. So a **tuning of the shipped set is `builtin.py` and nothing else**,
and an existing party picks it up one reset at a time. The 2026-09-04 tuning is
the worked example: two raised numbers (*Well Traveled* 10 → 20 artists, *Roll
the Credits* 15,000 → 20,000 points), two new `hidden` flags (*Well Traveled*,
*Groundhog Day*), five reworded descriptions and the hidden-last order — all of
it in `builtin.py` and no revision at all. A revision is for a built-in that is
**new** (0023, 0030, 0031), never for one that changed. The one exception ever
made is a **name**: 0025's *Well Travelled* → *Well Traveled*, which revokes
nothing and is conditional on the row still holding the seeded spelling.
