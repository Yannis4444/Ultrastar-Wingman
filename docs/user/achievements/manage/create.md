---
title: Create a karaoke achievement
description: Build your own karaoke achievement in Ultrastar Wingman. A worked example, plus every condition for scores, songs, artists, years, and wins.
---

# Create a karaoke achievement

An achievement in Ultrastar Wingman is a badge plus the conditions that earn it.
You pick the conditions from lists, and Wingman checks them after every song.

Who can do this: administrators.
{ .who }

!!! example "Sing 10 songs from the 80s in one evening"
    1. Open **User** > **Achievements** and tap :wingman-plus: **New
       achievement**.
    2. Type a **Name**, such as `Eighties Marathon`.
    3. Type a **Description** that tells singers what to do, such as `Sing 10
       songs from the 80s in one evening`.
    4. Pick a glyph under **Icon** and a **Color**.
    5. Tap **Add condition**, then **One party**.
    6. Set **What is measured** to **Number of sings**. Singing one 80s song
       twice counts twice. **Different songs** would count it once.
    7. Leave **Has to be** on *at least* and type `10`.
    8. Set **Songs that count** to **Songs matching**.
    9. Tap **Add song rule**. Set the field to **Year**, the test to
       *at least*, and the value to `1980`.
    10. Tap **Add song rule** again. Set the field to **Year**, the test to
        *at most*, and the value to `1989`.
    11. Read the sentence over the condition: *"In one party, at least 10 sings,
        on songs where the year is 1980 or later and the year is 1989 or
        earlier."*
    12. Tap **Save**.

    The badge lands on the host screen the night somebody gets there.

![Condition 1 of the 80s achievement, headed by its plain sentence, over One party, Number of sings, at least, and 10](../../assets/screenshots/achievements/achievement-editor.png){ width="320" loading=lazy }
/// caption
If the sentence says what you meant, the condition is right.
///

Old scores count too. Singers who already met the conditions get the badge
shortly after you save.

## Name, look, and visibility

| Field | What it does |
|---|---|
| **Name** and **Description** | What singers read on the badge |
| **Icon** and **Color** | A glyph in **Neutral**, **Blue**, **Pink**, or **Gold** |
| **Use a picture instead** | A jpeg, png, or webp of at most 5 MB in place of the glyph. Save a new achievement first |
| **Hidden until earned** | Singers see a locked badge without a name until they earn it |
| **Enabled** | Off, nobody can earn it and it is drawn nowhere |

To draw the picture, see [Make a badge picture](picture.md).

## Conditions

With two or more conditions, **Conditions that have to hold** says whether a
singer needs **All of them** or **Any of them**.

### When it counts

| Scope | What it looks at |
|---|---|
| **All time** | Everything the singer ever sang |
| **One party** | A single evening. If all conditions have to hold, every **One party** condition has to come true in the same evening |

### What is measured

| Measure | What it counts |
|---|---|
| **Any score** | One single score: the singer's best with *at least* or *more than*, their worst with *at most* or *less than* |
| **Sum of scores** | Every score added up |
| **Number of sings** | Songs sung, repeats included. A duet scored twice is one |
| **Number of scores** | How many scores there are |
| **Different songs** | Each song once |
| **Different artists** | Each artist once |
| **Different genres** | Each genre once. Songs without a genre do not count |
| **Different decades** | Each decade once. Songs without a year do not count |
| **Sings of one song** | How often the singer sang the song they sang most |
| **Number of wins** | How often the singer had the best score of a song. Singing alone is not a win, and a tie for the top counts for both |
| **Average score** | The mean, rounded down |

### Has to be

Pick *at least*, *more than*, *exactly*, *at most*, or *less than*. Only *at least* and *more than* give singers a progress bar.

### Only count scores

**At least** and **At most** leave out every score outside that range. For "ten
scores of 9,000 or more", measure **Number of scores**, *at least* `10`, and set
**At least** here to `9000`.

### Songs that count

Count **All songs**, **Chosen songs** you pick one by one, or **Songs matching**
your rules. **Songs have to match** says whether a song needs **All of them** or
**Any of them**.

| Field | Tests | Value |
|---|---|---|
| **Title**, **Artist**, **Genre**, **Language**, **Edition** | *contains*, *is*, *starts with*, *matches regex* | Text |
| **Year** | *is*, *at least*, *at most* | A number |
| **Duet**, **Video** | *is* | **Yes** or **No** |

A song with an empty field never matches a rule about that field.

## Change or delete an achievement

Tap it on **User** > **Achievements** to edit it. **Delete achievement** removes
it together with everybody's badge for it. The scores stay.

!!! warning
    Changing the conditions works out everybody's badges again. Make an
    achievement harder, and singers who no longer meet it lose the badge.

Included achievements have fixed conditions. See
[The ones Wingman ships](index.md#the-ones-wingman-ships).

??? note "Less common cases"
    - **matches regex** takes a regular expression, such as `queen|abba` for
      either artist. It matches anywhere in the field and ignores case.
    - **Songs that left the library** still count under **All songs**, and never
      under the other two choices.
    - **A win stays a win.** Deleting or reassigning a losing score later does
      not take it from the winner.
    - **Progress for One party** starts again at zero with the next party. With
      **Any of them**, the bar follows the condition the singer is closest to.
