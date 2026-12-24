---
title: See a party's scores and ranking
description: Open the Scores tab in Ultrastar Wingman for the karaoke party's leaderboard. Rank singers or songs, read the charts, and fix a score filed wrong.
---

# See a party's scores and ranking

The **Scores** tab in Ultrastar Wingman is the leaderboard of the karaoke party:
what the room sang, how it went, and who came out on top. Everybody at the party
can read it, guests included.

![The Scores tab with the party button, the figures under it, the All scores chart with its median line, and the ranked score rows](../assets/screenshots/scores/scores-party.png){ width="320" loading=lazy }
/// caption
Bender's 8,662 is the best score of the evening, so the chart draws it in gold.
///

## Pick a party

The tab opens on the newest party. Tap its name to pick another one. The first
row adds up every party you may open. It is called **All parties**, or **All my
scores** if you may open only your own. See
[Which parties you can open](index.md#which-parties-you-can-open).

The figures under the name count the evening:

| Figure | What it counts |
|---|---|
| :wingman-calendar: **Started** | The day of an earlier party |
| :wingman-hash: **Sings** | Songs sung and scored. A duet is one sing |
| :wingman-music: **Songs** | Different songs |
| :wingman-users: **Singers** | Different singers |
| :wingman-trophy: **Top score** | The best score |

## Rank singers or songs

**Group** decides what one row stands for:

| Group | One row is |
|---|---|
| **group by player** | A singer, with all their scores |
| **group by song** | A song, with everybody who sang it |
| **don't group** | A single score |

**Sort** decides the order: **alphabetically**, **average score**, **best
score**, **chronological**, or **worst score**. To see who is winning, group by
player and sort by **best score**.

Tap a row to open it. You see how many sings are behind it, its **Best**,
**Average**, and **Worst**, and every single score. From four scores on, a bar
chart shows where they land between 0 and 10,000.

## Read the charts

Tap a name above the chart to switch between the views. Tap a mark in a chart to
read its singer, song, score, and time.

| View | What it shows |
|---|---|
| **All scores** | Every score as a dot from 0 to 10,000. Gold is the best, the dashed line is the median |
| **The evening** | The same scores by time of day. The five best singers get a color each |
| **Spread** | The scores of each singer or song on a line of their own, for the first eight rows |

**Spread** shows who is steady and who is a gamble. It needs a grouped list with
at least two rows. **The evening** is there for a single party only.

![The Spread view grouped by player, with a box for Bender and for Fry, plain dots for Amy, Leela, and Zoidberg, and each singer's best at the right](../assets/screenshots/scores/scores-spread.png){ width="320" loading=lazy }
/// caption
Bender has enough scores for a box. Leela's two are plain dots.
///

- **The box** appears from five scores on. It holds the middle half of a singer's
  scores, and the line in it is their median.
- **The lines beside the box** reach to their usual best and worst. A dot beyond
  them is an outlier.
- **Dots alone** mean fewer than five scores.
- **Initials** mark the singers when you group by song.

## Open one sing

Tap a single score to see everybody who sang that song with you, best first, with
the place each one took.

![One sing on the blurred page: the cover of I Got You Babe over its title and artist, the day and time with the party's name, Leela first and Fry second with Fry's row lit, and Share under them](../assets/screenshots/scores/sing-view.png){ width="320" loading=lazy }
/// caption
Fry tapped his own score, so his row is lit.
///

Tap the cover to open the song. Tap a row, then :wingman-share: **Share**, to send
that singer's score to friends. The whole party and one singer's stats can be
shared too. See [Share scores as a picture](share.md).

## Fix up a party

Who can do this: helpers (the Trusted group) and administrators rename a party.
Only administrators take one off the list or correct a score.
{ .who }

### Rename a party

1. Pick the party.
2. Tap :wingman-pencil: **Rename party**.
3. Type a name, such as `Yannis' birthday`, and tap :wingman-check: **Save**.

Save an empty name to go back to the date.

### Take a party off the list

1. Tap the party's name to open the list.
2. Tap :wingman-eye-off: **Show every party**.
3. Tap :wingman-eye: beside the party. Tap it again to put the party back.

This shortens the list for everybody and changes nothing else. The party's scores
still count in **All parties**, in every singer's record, and for achievements.
The party going on now always stays on the list.

### Correct a score

Ultrastar Deluxe files a score under whoever was picked for that microphone. If
two people swapped, move the score:

1. Set **Group** to **don't group**.
2. Tap :wingman-pencil: **Correct the score** on the row.
3. Tap the player who really sang, then confirm with **Move**.

To take the score off the record instead, tap **Delete score** and confirm.

!!! warning
    A deleted score cannot be brought back. The badges it earned can go with it.

The number and the song cannot be changed. The places the singers took stay as
they were, even after a score is moved or deleted.

??? note "Less common cases"
    - **The party shows no scores.** Its songs were all stopped early. See
      [Why a song has no score](index.md#why-a-song-has-no-score).
    - **Sings says "2 scored of 4 started".** Two songs were stopped before the
      end.
    - **Sort has no chronological.** It is missing while you group by player.
    - **A label covers the chart.** Tap outside the chart to close it.
    - **A singer is missing from The evening's colors.** Everybody after the five
      best shares gray.
