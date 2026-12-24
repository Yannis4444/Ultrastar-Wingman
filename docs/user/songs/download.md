---
title: Download songs for Ultrastar Deluxe
description: Search USDB from your browser and download Ultrastar Deluxe songs with lyrics, cover, video, and audio straight into your song folder.
---

# Download songs for Ultrastar Deluxe

Ultrastar Wingman downloads songs for Ultrastar Deluxe from USDB, the community
song database at usdb.animux.de. Each song arrives with its lyrics, cover,
video, and audio, ready to sing.

Who can do this: everybody, unless the host
[took the right away](../people/groups.md#let-only-helpers-download-songs).
{ .who }

## Connect your USDB account

USDB needs a login, and an account is free. An administrator does this once.

1. Create an account at [usdb.animux.de](https://usdb.animux.de/).
2. In Wingman, open the **Songs** tab, tap :wingman-plus: **Add songs**, and
   pick **USDB**.
3. Type the USDB username and password, and tap **Log in**.

If the login fails, see
[The USDB login fails](../help/downloads.md#the-usdb-login-fails). To change the
account later, use **USDB username** and **USDB password** in the **Downloads**
group of the [settings](../settings/index.md).

## Search and download

1. On the **Songs** tab, tap :wingman-plus: **Add songs** and pick **USDB**.
2. Fill in **Artist**, **Title**, or both, and tap **Search**. **More filters**
   changes the order and the number of results.
3. Tap :wingman-download: beside a song.

![The USDB page with Queen in the artist box, over 9 results that each carry a cover, a star rating, and a mark](../assets/screenshots/songs/usdb-search.png){ width="320" loading=lazy }
/// caption
Bohemian Rhapsody carries a check, so that one is already in the library.
///

The song appears in the song list by itself when it is done. No rescan needed.

| Mark | What it means |
|---|---|
| :wingman-download: | Not in your library. Tap it to download the song |
| :wingman-clock: | Waiting in the queue |
| A turning ring | Downloading |
| :wingman-check: | In your library. Tap the row to open the song |
| :wingman-alert: | The download failed. Tap it to read why, and to try again |

## Follow the queue

:wingman-download: **Downloads** at the top of the **USDB** page lists every
download since Wingman started, with its progress. Queued downloads survive a
restart.

![The Downloads panel with one song waiting in the queue and another downloading the video at 60 percent](../assets/screenshots/songs/usdb-downloads.png){ width="320" loading=lazy }
/// caption
The clock marks a queued download, and the ring beside it marks the one running.
///

- :wingman-refresh: **Try again** fetches a failed song again.
- :wingman-close: **Dismiss** removes a finished or failed row for everybody.
- **Clear finished** removes every download that succeeded.

When a download fails, tap its reason to read all of it, then look it up in
[USDB and YouTube download problems](../help/downloads.md).

## Where songs land

Every download gets its own folder, `Artist - Title (USDB id)`, in the folder
the **Songs folder** setting names. Wingman also
[evens out the volume](../start/ultrastar-deluxe.md#even-out-the-volume) of the
new song.

Two settings in the **Downloads** group are worth knowing:

- **Video quality** sets how large the video may be. The default is **High
  (1080p)**.
- **Downloads at once** sets how many songs download at the same time. The
  default is 2, and a change applies after a restart.

To correct a misspelled artist or remove a bad song, see
[Fix a song's details or delete it](fix-or-delete.md).

??? note "Less common cases"
    **Wingman runs from source on Linux or macOS.** Install ffmpeg yourself. On
    Windows, Wingman fetches it during the first download that needs it.

    **You want older downloads too.** Turn off **Since Wingman started** in the
    **Downloads** panel.
