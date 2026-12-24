---
title: Manage achievements
description: Arrange, hide, and switch off the karaoke achievements in Ultrastar Wingman, reset the 35 included ones, and carry your own to another party.
icon: wingman/trophy
---

# Manage achievements

Ultrastar Wingman comes with 35 achievements, and you can add your own. Arrange
them, hide them, switch them off, and carry them to another party under
**User** > **Achievements**, the row under **Manage** and not your own badges.

Who can do this: administrators.
{ .who }

- [Create an achievement](create.md): a badge with your own conditions.
- [Make a badge picture](picture.md): a picture in the style of the included
  ones.

![The Achievements page with the three options at the top and one list of achievements under them, two the party made and then the ones Wingman ships](../../assets/screenshots/achievements/achievements-admin.png){ width="320" loading=lazy }
/// caption
*Included* marks an achievement Wingman brings along. The gray one is switched
off.
///

## The three settings

| Setting | What it does | Default |
|---|---|---|
| **Enabled** | Achievements for the whole app. Off, nobody earns anything and no badge is drawn | On |
| **How long a row of badges stays on the host screen** | Seconds, 0 to 60 | 4 |
| **Added for each badge in the row** | Extra seconds for every badge in the row, 0 to 60 | 2 |

By default, a row of three badges stays for ten seconds.

## Arrange the order

The order applies to the host screen and to every singer's own page.

1. Tap :wingman-drag-handle: **Arrange the order**.
2. Drag a row, or tap :wingman-arrow-up: and :wingman-arrow-down:.
3. Tap the button again when you are done.

Every move is saved as you make it.

## Hide or switch off an achievement

1. Tap the achievement.
2. Turn on **Hidden until earned** to keep it a surprise. Singers see a locked
   badge until they earn it.
3. Turn off **Enabled** to take it out of the game. Nobody can earn it, and its
   badge is drawn nowhere.
4. Tap **Save**.

## The ones Wingman ships

You can rename, recolor, hide, and switch off an included achievement. Its
conditions are fixed, and it cannot be deleted. **Reset achievement** puts its
name, description, look, conditions, and whether it is hidden back the way your
version of Wingman ships them. A picture you uploaded is dropped. Whether the
achievement is switched on and its place in the list stay as they are.

An update of Wingman never changes the achievements you already have. A reset is
how you get an improved one.

!!! warning
    A reset works out everybody's badges again. If the shipped version asks for
    more than yours did, singers who only met the easier one lose the badge.

## Carry achievements to another party

An archive is one `.tar.gz` file with the achievements you chose, their
conditions, and their pictures.

To export:

1. Under **Import and export**, tap :wingman-download: **Export**.
2. Select the achievements.
3. Tap **Export** again.

To import:

1. Tap :wingman-upload: **Import archive**.
2. Pick the file, at most 32 MB.

Wingman adds the achievements this party does not have and updates the ones it
has. If anything in the file is wrong, nothing changes and Wingman names the
problem.

??? note "Less common cases"
    - **How an import matches.** By the achievement's id, which is the folder
      name in the archive, and never by its name. Importing the same archive
      twice makes no copies.
    - **What an update overwrites.** The name, description, look, conditions,
      place in the list, and whether it is hidden or switched on. An included
      achievement keeps its conditions.
    - **Pictures.** An entry without a picture removes the one you uploaded. An
      included achievement then shows its original badge again.
    - **Old scores count.** After you create, change, reset, or import an
      achievement, Wingman checks everybody who ever sang. Singers who already
      met the conditions get the badge a moment later.
    - **"The achievements changed somewhere else, so this order no longer
      fits".** Somebody added or deleted one while you were arranging. Arrange
      them again.
