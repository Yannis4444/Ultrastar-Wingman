---
title: Install Ultrastar Wingman on Windows
description: Pick the right Ultrastar Wingman download for Windows 10 or 11, install it, start it, update it, and uninstall it without losing songs or scores.
---

# Install Ultrastar Wingman on Windows

To install Ultrastar Wingman, run its setup on the PC that plays Ultrastar
Deluxe. It needs 64-bit Windows 10 or 11 (x64) and no administrator rights.

## Pick a download

All are on the
[releases page](https://github.com/Yannis4444/Ultrastar-Wingman/releases).

| Download | What you get |
|---|---|
| `UltrastarWingman-<version>-with-usdx-setup.exe` | Wingman with Ultrastar Deluxe. **Take this one if unsure** |
| `UltrastarWingman-<version>-setup.exe` | Wingman alone, for [your own Ultrastar Deluxe](ultrastar-deluxe.md), version 2026.12.1 or newer |
| `UltrastarWingman.exe` | Wingman alone in one file, with nothing to install. It uses the same data folder as an installed Wingman |

## Install Wingman

1. Double-click the setup. If Windows says **Windows protected your PC**, click
   **More info** > **Run anyway**.
2. Accept the license and pick a folder.
3. Leave **Launch Ultrastar Wingman** checked and click **Finish**.

!!! warning
    Ultrastar Deluxe cannot start songs from a path with letters beyond A to Z.
    The default folder contains your Windows user name, so a name like `Jürgen`
    is enough. If the setup warns you, pick a plain folder such as
    `C:\Karaoke\Ultrastar Wingman`.

## Start Wingman

Open **Ultrastar Wingman** from the Start menu. A console window opens, and the
[host screen](../host-screen/index.md) opens in your browser.

!!! warning
    The console window is Wingman. Closing it stops the program, and a song
    that was running then scores nothing. Minimize the window instead.

| Console line | What it tells you |
|---|---|
| `Data folder: …` | Where Wingman keeps accounts, players, and scores. See [The data folder](../integrate/files.md#the-data-folder) |
| `Host UI: http://localhost:8080/host?hostToken=…` | The link that makes a browser the host. It works once. See [The host link does not work](../help/index.md#the-host-link-does-not-work) |
| `Guests join at http://…` | The address in the QR code |
| `Wingman is running at http://localhost:8080 …` | Wingman is ready |

## Update Wingman

When a newer version is out, the host screen says *Update available.* once you
move the mouse. Wingman never updates itself.

1. Finish the song and close Wingman.
2. Copy the [data folder](../integrate/files.md#the-data-folder) somewhere safe.
   An older Wingman cannot open a database that a newer one has updated, so this
   copy is your way back.
3. Run the new setup, or replace `UltrastarWingman.exe` with the new one.

If an update stops halfway, run the setup again.

A [backup](../settings/backup.md) from the **Backup** page is a way back too: an
older Wingman restores the ones it made itself, once its data folder is empty.

| You run | What happens to Ultrastar Deluxe |
|---|---|
| The setup with Ultrastar Deluxe, over the same | It is updated too. Its `config.ini`, scores, and songs stay |
| The setup with Ultrastar Deluxe, over Wingman alone | It is added, and Wingman uses it from now on instead of your own |
| The setup of Wingman alone | It stays as it is |

## Uninstall Wingman

1. Close Wingman and Ultrastar Deluxe.
2. Open **Settings** > **Apps** in Windows, pick **Ultrastar Wingman**, and
   click **Uninstall**.

Your data folder stays, and so do the songs, the scores, and `config.ini` in
the `usdx` folder.

!!! warning
    Deleting the program folder by hand deletes the songs in `usdx\songs` too.
    Move them first.

## Bring your own Ultrastar Deluxe along

Wingman can treat one folder as its included Ultrastar Deluxe. The first of
these that applies wins:

1. the folder after the `--usdx-dir` argument,
2. the folder in the `WINGMAN_USDX_DIR` variable,
3. a `usdx` folder next to `UltrastarWingman.exe` that holds `ultrastardx.exe`.

Wingman then works out every path itself. An empty `WINGMAN_USDX_DIR=` line in
the `.env` file switches this off.

For the port, the data folder, and the `.env` file, see
[Environment variables](../integrate/files.md#environment-variables). To run
Wingman from source, follow the
[repository README](https://github.com/Yannis4444/Ultrastar-Wingman#run-it-from-source).
