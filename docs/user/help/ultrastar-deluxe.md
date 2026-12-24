---
title: Ultrastar Deluxe does not start the song
description: Ultrastar Deluxe opens its menu, shows the whole song list, or saves no scores? Causes and fixes for songs started from Ultrastar Wingman.
---

# Ultrastar Deluxe does not start the song

When Ultrastar Deluxe (USDX) does not start a song from Ultrastar Wingman, it
is usually an old version, a wrong path, or an Ultrastar Deluxe that is still
open.

| What you see | Where to look |
|---|---|
| Ultrastar Deluxe opens its menu | [It opens its menu and plays nothing](#it-opens-its-menu-and-plays-nothing) |
| *No song can be started yet*, or a banner on **Home** | [Ultrastar Deluxe is not set up](#ultrastar-deluxe-is-not-set-up) |
| *Another song is playing*, but none is | [Another song is playing, and none is](#another-song-is-playing-and-none-is) |
| Ultrastar Deluxe shows your whole library | [It opens the whole song list](#it-opens-the-whole-song-list) |
| The browser covers Ultrastar Deluxe | [It opens behind the browser](#it-opens-behind-the-browser) |
| No scores after a song | [The scores did not arrive](#the-scores-did-not-arrive) |

## It opens its menu and plays nothing

Your Ultrastar Deluxe is too old. Wingman starts each song with the `-Song`
argument, which Ultrastar Deluxe knows from version 2026.12.1 on.

1. Start Ultrastar Deluxe and read the version at the bottom of its loading
   screen.
2. If it is older than 2026.12.1, close Ultrastar Deluxe and install the latest
   version from the
   [Ultrastar Deluxe releases](https://github.com/UltraStar-Deluxe/USDX/releases).
3. If the new version is in another folder, change **Ultrastar Deluxe folder**
   in the **Ultrastar Deluxe** settings group to it.

## Ultrastar Deluxe is not set up

**Home** shows a banner while no song can be started. Click **Fix it** there to
see what is missing. The dialog has a button for each setting to fix, and the
button opens that setting. The banner goes away once it is fixed.

On the settings page, the group with the problem is open, and the problem
stands under its field.

With **your own Ultrastar Deluxe**, check these settings:

| Check | Fix |
|---|---|
| **Ultrastar Deluxe folder** in the **Ultrastar Deluxe** group | The folder that holds `ultrastardx.exe` |
| **Program file** behind **Advanced** in that group | Empty, unless the program has another name. If the dialog says the program file does not exist, correct it or empty it |
| **Songs folder** in the **Songs** group | A folder that exists, on a drive that is connected |
| Windows starts the program | Start Ultrastar Deluxe by hand once, then try again |

With the **setup that includes Ultrastar Deluxe**:

| What is wrong | Fix |
|---|---|
| Ultrastar Deluxe is missing | `usdx\ultrastardx.exe` was moved or deleted. Run the setup again |
| The path has letters beyond A to Z, such as ä, é, or ß | Reinstall into a plain folder, see below |
| Wingman may not write to `usdx\songs` | Give your Windows account the right to change that folder, under **Security** in its **Properties** |

To move to a plain folder:

1. Uninstall Wingman. Your songs stay in the old `usdx\songs`.
2. Install it again into a folder such as `C:\Karaoke\Ultrastar Wingman`.
3. Move your song folders into the new `usdx\songs`.
4. Set **Songs folder** in the **Songs** group to that new folder.

If a song does not start and Wingman lists no problem,
[read the console](index.md#read-the-console).

## Another song is playing, and none is

An Ultrastar Deluxe that Wingman started is still open, on its result screen or
in its menu. Close it.

An account may also pick **Replace**, which closes Ultrastar Deluxe and starts
the new song.

## It opens the whole song list

Ultrastar Deluxe loads your library instead of the one song. There are three
causes:

- **Its songs are not in the Ultrastar Deluxe folder.** Type Ultrastar Deluxe's
  own songs folder into **Ultrastar Deluxe's songs folder** in the **Ultrastar
  Deluxe** group, behind **Advanced**.
- **It has an extra song folder.** Close Ultrastar Deluxe and remove the
  `SongDir1` line from its `config.ini`.
- **Its path has letters beyond A to Z.** Move Ultrastar Deluxe into a plain
  folder. Song folders such as `Björk - Jóga` are fine, because Wingman copies
  those songs under a plain name.

## It opens behind the browser

Windows sometimes keeps a new window in the background. Click the flashing
Ultrastar Deluxe button on the taskbar. If you opened it with **Open Ultrastar
Deluxe** on the host screen, click that again.

## The scores did not arrive

- **Ultrastar Deluxe is still open.** Wingman reads the scores when it closes.
- **The song was stopped.** Ultrastar Deluxe writes a score only for a song
  sung to the end.
- **The name was typed in Ultrastar Deluxe.** Such a score belongs to no
  player. Pick the singers in Wingman instead. See
  [Start a song from your phone](../party/sing.md).

## Wingman changed my config.ini

Wingman rewrites Ultrastar Deluxe's `config.ini` before every song. It sets:

- how many people sing, with their names, colors, and pictures,
- full screen,
- the **ReplayGain** sound option, while **Even out loudness** in the
  **Downloads** group is on. See
  [Even out the volume](../start/ultrastar-deluxe.md#even-out-the-volume).

Your other settings keep their values. Wingman saves your original once, as
`config.ini.wingman-backup` in the same folder. To restore it:

1. Close Ultrastar Deluxe and Wingman.
2. Delete `config.ini`.
3. Rename the backup to `config.ini`.

The next song you start from Wingman writes the file again.
