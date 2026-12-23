---
icon: wingman/rocket
title: "Quick start: Ultrastar Deluxe karaoke with phones"
description: Go from download to the first song in Ultrastar Deluxe, with every guest picking songs on their own phone. Windows only, free, no app to install.
---

# Quick start: Ultrastar Deluxe karaoke with phones

Ultrastar Wingman runs on the PC that plays Ultrastar Deluxe (USDX). Guests
join in their phone's browser, and nobody installs an app. These steps take you
from the download to the first song.

You need:

- a PC with 64-bit Windows 10 or 11 (x64), connected to a TV,
- microphones,
- a Wi-Fi that the PC and every phone can join.

## From download to the first song

1. **Download** `UltrastarWingman-<version>-with-usdx-setup.exe` from the
   [releases page](https://github.com/Yannis4444/Ultrastar-Wingman/releases).
   It includes Ultrastar Deluxe.
2. **Run it.** If Windows says **Windows protected your PC**, click
   **More info**, then **Run anyway**. The setup is unsigned. If it warns about
   the folder, pick a plain one such as `C:\Karaoke\Ultrastar Wingman`.
3. **Start Wingman.** Leave **Launch Ultrastar Wingman** checked at the end of
   the setup. Allow it when Windows asks about the firewall. A console window
   opens. Leave it open, because it is Wingman. The host screen opens in your
   browser.
4. **Create your account.** Scan the QR code with your own phone, open the
   **User** tab, and tap **New account**. Do this before any guest does: the
   first account becomes the administrator.
5. **Add songs.** The song folder starts out empty.
    - To use songs you have, open **Ultrastar Wingman songs** from the Start
      menu and copy their folders in. Then tap :wingman-refresh: **Rescan** on
      the **Songs** tab of your phone.
    - To get songs, [download them from USDB](../songs/download.md).
6. **Set up the microphones.** Move the mouse on the host screen and click
   :wingman-power: **Open Ultrastar Deluxe**. Set up the microphones there,
   then close it.
7. **Put the host screen on the TV.** Press ++f++ for full screen.
8. **Let the guests in.** They scan the QR code on the TV.
9. **Sing.** Open a song on a phone, tap :wingman-play: **Sing**, pick the
   singers, and tap **Play**. If a name is missing, type it into
   **New player** on your phone and tap **Add**, or let the guest create an
   account.

![The host screen on a TV, with the last song's result on the left and the QR card, Tonight, and Most wished down the right](../assets/screenshots/host-screen/host-screen.png){ width="720" loading=lazy }
/// caption
The host screen between two songs. The QR code stays up for latecomers.
///

!!! tip "Use the whole app on the karaoke PC"
    The host screen has no tabs. Open `http://localhost:8080` in a second tab
    of the same browser to get **Home**, **Songs**, **Scores**, and **User**
    there, with every right. Do not log in to an account in that browser: it
    would stop being the host.

Already have Ultrastar Deluxe? From version 2026.12.1 on, it works with Wingman.
See [Use your own Ultrastar Deluxe](ultrastar-deluxe.md).

## Something wrong?

- [Phones cannot open Wingman](../help/index.md#phones-cannot-open-wingman)
- [Ultrastar Deluxe does not start the song](../help/ultrastar-deluxe.md)
- [A download fails](../help/downloads.md#a-download-fails)
