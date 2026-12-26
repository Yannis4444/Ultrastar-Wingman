---
icon: wingman/alert
title: Fix a problem with Ultrastar Wingman
description: Phones cannot connect, the song list is empty, the host link is dead, or a song will not start? Find the symptom and fix Ultrastar Wingman fast.
---

# Fix a problem with Ultrastar Wingman

Find what Ultrastar Wingman does wrong, then follow the link to the fix.

| What you see | Where to look |
|---|---|
| A phone cannot open Wingman | [Phones cannot open Wingman](#phones-cannot-open-wingman) |
| Wingman closes or complains when it starts | [Wingman does not start](#wingman-does-not-start) |
| *That host link does not work any more* | [The host link does not work](#the-host-link-does-not-work) |
| *This browser is not the host* | [The host link does not work](#the-host-link-does-not-work) |
| The song list is empty, or a song is missing | [Songs are missing](#songs-are-missing) |
| A song does not start, or its scores are missing | [Ultrastar Deluxe does not start the song](ultrastar-deluxe.md) |
| A download or the USDB login fails | [USDB and YouTube download problems](downloads.md) |
| A name is missing from the singer list | [A singer is missing](#a-singer-is-missing) |
| Somebody else became the administrator | [You are not the administrator](#you-are-not-the-administrator) |
| A button is missing for somebody | [Somebody may not do something](#somebody-may-not-do-something) |
| The background music is silent | [Play background music](../party/music.md) |

Settings are under **User** > **Settings** on a phone, and under
:wingman-gear: **Manage** > **Settings** on the host screen.

## Phones cannot open Wingman

1. **Same Wi-Fi.** The phone and the karaoke PC have to be on the same network.
2. **No guest Wi-Fi.** Many routers keep devices on a guest network apart. Put
   the phones and the PC on the main one.
3. **The port.** A typed address needs it: `http://192.168.1.20:8080`, not
   `192.168.1.20`.
4. **The firewall.** Windows asks the first time Wingman starts. If somebody
   refused, open **Windows Security** > **Firewall & network protection**, then
   **Allow an app through firewall**. Click **Change settings**, which needs
   Windows administrator rights, and allow Ultrastar Wingman for the kind of
   network you are on, private or public.
5. **The address.** A VPN can put the wrong address into the QR code. See
   [The QR code has the wrong address](../start/join.md#the-qr-code-has-the-wrong-address).

## Wingman does not start

The console window stays open and says why.

| The console says | What to do |
|---|---|
| *Wingman is already running, or port 8080 is taken* | Use the Wingman window on the taskbar. If there is none, another program has the port. Set a different `WINGMAN_PORT`, see [Environment variables](../integrate/files.md#environment-variables) |
| *Can't locate revision* | An older Wingman met the database of a newer one. Install the newer version again, or put back a [copy of the data folder](../integrate/files.md#back-up-wingman) from before the update. With only a backup file, [start with an empty data folder](../settings/backup.md#go-back-to-an-older-wingman) |

## The host link does not work

The host link works once. A browser that used it stays the host until somebody
logs in to an account there. To make a browser the host again:

1. Close Wingman and start it again.
2. Copy the new link from the `Host UI:` line in the console window.
3. Open it in the browser for the host screen.

## Songs are missing

- **The list is empty.** Check **Songs folder** in the **Songs** group of the
  settings. The setup with Ultrastar Deluxe starts with an empty folder. Open
  it with **Ultrastar Wingman songs** in the Start menu and copy songs in.
- **You copied songs in by hand.** Tap :wingman-refresh: **Rescan** on the
  **Songs** tab.
- **The songs of a whole drive are gone.** Connect the drive and tap **Rescan**.
  They return [with their scores](../start/ultrastar-deluxe.md#your-song-folder).
- **One song never appears.** Its folder needs a song text file with a title
  and an artist. Give each song a folder of its own.
- **Others see the song and you do not.** A tag hides it. See
  [Songs you do not see](../songs/index.md#songs-you-do-not-see).

## A singer is missing

- **They are new.** Guests cannot add names. The host or a helper types the
  name into **New player** while picking singers, or the guest creates an
  account.
- **They are hidden.** Show them again under **Players & accounts**, or let
  them log in. See
  [Take somebody out of the picker](../people/players.md#take-somebody-out-of-the-picker).

## You are not the administrator

The first account created is. The host screen can change that:

1. On the host screen, click :wingman-gear: **Manage** > **Players &
   accounts**.
2. Click the groups beside your account and pick **Admin**.
3. Take the other account out of **Admin** the same way.

## Somebody may not do something

Put their account in a group that has the right, such as **Trusted**, under
**Players & accounts**. See [Groups and permissions](../people/groups.md).

## Read the console

In the console window, look for lines marked **WARNING** or **ERROR**:

```text
21:20:11  Queen - Bohemian Rhapsody is over: Anna 8,940, Ben 7,120
21:22:40  WARNING  Download of USDB song 12345 failed: yt-dlp failed with exit code 1: …
```

For more detail, set `WINGMAN_LOG_LEVEL=debug`. See
[Environment variables](../integrate/files.md#environment-variables). To
report a problem, open the
[issues on GitHub](https://github.com/Yannis4444/Ultrastar-Wingman/issues), with
those lines and the version from the foot of the **User** tab.
