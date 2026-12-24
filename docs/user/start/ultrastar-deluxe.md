---
title: Use your own Ultrastar Deluxe (USDX)
description: Connect Ultrastar Wingman to an Ultrastar Deluxe you already have. Set its folder and the songs folder, and even out the volume of your songs.
---

# Use your own Ultrastar Deluxe (USDX)

If you installed the setup with Ultrastar Deluxe included, skip the first
section: Wingman already knows where everything is. Otherwise, two settings
connect Ultrastar Wingman to your Ultrastar Deluxe.

Who can do this: administrators, and the browser that shows the host screen.
{ .who }

## Point Wingman at the installation

!!! warning
    Wingman needs Ultrastar Deluxe 2026.12.1 or newer. An older one opens its
    menu and plays nothing. Get the latest from the
    [Ultrastar Deluxe releases](https://github.com/UltraStar-Deluxe/USDX/releases).

1. Open **User** > **Settings**. On the host screen, that is
   :wingman-gear: **Manage** > **Settings**.
2. In the **Ultrastar Deluxe** group, type the folder that holds
   `ultrastardx.exe` into **Ultrastar Deluxe folder**, and press ++enter++.
3. In the **Songs** group, type the folder that holds your songs into
   **Songs folder**, and press ++enter++.

Your songs then appear in the list on every phone. If **Home** still says
Ultrastar Deluxe is not set up, see
[Ultrastar Deluxe does not start the song](../help/ultrastar-deluxe.md).

## Your song folder

**Songs folder** can be any folder on any drive. Wingman looks through it at every
depth, and every folder with a song text file is one song. Add more folders,
such as an older installation's, to **Other song folders** behind **Advanced**,
one path per line.

A change adds new songs right away. Songs of a removed folder stay in the list
until the next :wingman-refresh: **Rescan** or start of Wingman.

!!! warning
    Songs on a missing drive leave the list at the next rescan or start. They
    come back without their scores, wishes, and favorites. Connect every drive
    with songs first.

A song outside Ultrastar Deluxe's own `songs` folder is copied there while it
plays. The copy is removed when Ultrastar Deluxe closes.

## Start Ultrastar Deluxe on its own

Some things are set in Ultrastar Deluxe itself, such as which microphone is
player one.

1. Move the mouse on the host screen and click :wingman-power: **Open Ultrastar
   Deluxe**.
2. Change what you need.
3. Close Ultrastar Deluxe. While it is open, a guest cannot start a song, and an
   account has to close it with **Replace**.

## Even out the volume

Wingman measures how loud each downloaded song is and writes the result into
its audio file as a ReplayGain tag. Ultrastar Deluxe and the
[background music](../party/music.md) use it to play every song at about the
same volume.

**Even out loudness** in the **Downloads** group controls it:

| | On (default) | Off |
|---|---|---|
| New downloads | Measured and tagged | Left as they are |
| **ReplayGain** in Ultrastar Deluxe | Switched on before every song | Yours to set, under **Options** > **Sound** |

### The songs you already have

Songs that did not come through Wingman's downloads are not measured yet.

1. In the **Downloads** group, find **Songs already in the library**.
2. Click **Even out**.

Wingman goes through every song without a measured loudness and writes the tag
into its audio file. It changes nothing else. It pauses while somebody sings,
and **Stop** ends it. Click **Even out** again to continue, or to retry failed
songs.

??? note "Less common cases"
    **The installation is spread over several folders.** Wingman derives the
    program, `config.ini`, `avatars`, `Ultrastar.db`, and `songs` from
    **Ultrastar Deluxe folder**. Each has its own override behind **Advanced**
    in the **Ultrastar Deluxe** group.

    **You have the setup with Ultrastar Deluxe and changed Songs folder.**
    :wingman-refresh: **Reset** on that setting puts the included `songs` folder
    back.

    **You want your config.ini back.** Wingman rewrites it before every song
    and keeps your original. See
    [Wingman changed my config.ini](../help/ultrastar-deluxe.md#wingman-changed-my-configini).
