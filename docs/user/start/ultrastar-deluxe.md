---
title: Use your own Ultrastar Deluxe (USDX)
description: Connect Ultrastar Wingman to an Ultrastar Deluxe you already have. Set its folder and the songs folder, and even out the volume of your songs.
---

# Use your own Ultrastar Deluxe (USDX)

Two settings connect Ultrastar Wingman to your Ultrastar Deluxe. If you installed
the setup that includes Ultrastar Deluxe, skip the first section.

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

Your songs then appear on every phone. If **Home** still says
Ultrastar Deluxe is not set up, see
[Ultrastar Deluxe does not start the song](../help/ultrastar-deluxe.md).

## Your song folder

**Songs folder** can be any folder on any drive. Wingman looks through it at every
depth, and every folder with a song text file is one song. Add more folders to
**Other song folders** behind **Advanced**, one path per line.

A change adds new songs right away. Songs of a removed folder stay listed
until the next :wingman-refresh: **Rescan** or start of Wingman.

Songs on a drive that is not connected leave the list then too. Put the folder
back, or connect the drive and rescan. The songs return with their scores, wishes,
favorites, tags, comments, and playlist entries.

To move your library, move the files or change the setting to the new place. Do
not list both and remove the old one later: the scores stay with the old copy.

## Start Ultrastar Deluxe on its own

Some things are set in Ultrastar Deluxe itself, such as which microphone is
player one.

1. Move the mouse on the host screen and click :wingman-power: **Open Ultrastar
   Deluxe**.
2. Change what you need.
3. Close Ultrastar Deluxe. While it is open, a guest cannot start a song, and an
   account has to close it with **Replace**.

## Even out the volume

Wingman measures how loud each downloaded song is and writes a ReplayGain tag
into its audio file. Ultrastar Deluxe and the
[background music](../party/music.md) then play every song at about the same
volume.

**Even out loudness** in the **Downloads** group controls it:

| | On (default) | Off |
|---|---|---|
| New downloads | Measured and tagged | Left as they are |
| **ReplayGain** in Ultrastar Deluxe | Switched on before every song | Yours to set, under **Options** > **Sound** |

### The songs you already have

Songs you added yourself are not measured yet.

1. In the **Downloads** group, find **Songs already in the library**.
2. Click **Even out**.

Wingman measures these songs and writes the tag into their audio files. It
changes nothing else. It pauses while somebody sings, and **Stop** ends it. Click
**Even out** again to continue or retry failed songs.

??? note "Less common cases"
    **A song came back without its scores.** A song of your own that you deleted
    in Wingman and copied in again is a new song. So is one whose folder was
    renamed, or that moved and got another title or artist. Of several copies,
    one keeps the scores.

    **The installation is spread over several folders.** Each file and folder has
    its own setting behind **Advanced** in the **Ultrastar Deluxe** group.

    **You have the setup with Ultrastar Deluxe and changed Songs folder.**
    :wingman-refresh: **Reset** on that setting brings the included one back.
