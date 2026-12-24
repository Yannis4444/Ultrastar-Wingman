---
icon: wingman/gear
title: All Ultrastar Wingman settings
description: Every Ultrastar Wingman setting with its default, from microphone colors and volumes to song folders, video quality, yt-dlp options, and single sign-on.
---

# All Ultrastar Wingman settings

You change every Ultrastar Wingman setting under **User** > **Settings**. The
page lists seven groups, each closed under one line that says how it is set.
Click a group to open it. A group that keeps a song from starting, such as a
missing songs folder, is open already.

Changes save as you make them. Most apply at once, and the tables name the ones
that need a restart. :wingman-refresh: **Reset** next to a changed
setting brings its default back. Next to a stored password or another hidden
value it is called **Clear**, and Wingman asks before it removes the value.
Wingman also asks before a reset empties a folder or another path.

Who can do this: administrators, and the browser that shows the host screen.
{ .who }

![The Settings page with the Ultrastar Deluxe group open and the six other groups closed, each with a line saying how it is set](../assets/screenshots/settings/settings.png){ width="320" loading=lazy }
/// caption
Click **Advanced** at the end of a group for the settings few people need. The
page remembers on each device which **Advanced** lines you left open.
///

Some options live with their feature instead: [background music](../party/music.md),
[achievements](../achievements/manage/index.md), [tags](../tags/index.md), and the
[player selector](../selector/cards.md).

## Ultrastar Deluxe

These settings are missing when Ultrastar Deluxe came with your Wingman, because
Wingman knows the paths. Otherwise, see
[Use your own Ultrastar Deluxe](../start/ultrastar-deluxe.md).

| Setting | What it does | Default |
|---|---|---|
| **Ultrastar Deluxe folder** | The folder that contains `ultrastardx.exe`. The path of that file works too. Wingman works out the five paths below from it | empty |

**Open** at the top of the group starts Ultrastar Deluxe without a song.

### Advanced

Leave these empty unless your Ultrastar Deluxe keeps a file somewhere else.

| Setting | What it does | Default |
|---|---|---|
| **Program file** | Replaces `ultrastardx.exe` in the Ultrastar Deluxe folder. Empty it to go back to that file | empty |
| **Config file** | Replaces `config.ini` in that folder, where Wingman writes the singers, their colors, and their pictures | empty |
| **Pictures folder** | Replaces `avatars` in that folder, where Ultrastar Deluxe reads player pictures from | empty |
| **Ultrastar Deluxe's songs folder** | Replaces `songs` in that folder, the folder Ultrastar Deluxe loads songs from. Wingman copies a song in there to play it when the song lies outside that folder. It also copies a song from a folder whose name has characters beyond plain letters and digits, such as an ä or an apostrophe | empty |
| **Scores file** | Replaces `Ultrastar.db` in that folder, where Wingman reads the scores | empty |

## Songs

| Setting | What it does | Default |
|---|---|---|
| **Songs folder** | The folder Wingman scans for songs and downloads into. A change adds the songs of the new folder right away, and the songs of the old one stay until the next rescan or start. Wingman skips a folder that does not exist, and the next rescan or start takes its songs off the list. They return when a scan finds the folder again. See [Your song folder](../start/ultrastar-deluxe.md#your-song-folder) | empty, or the `songs` folder of the Ultrastar Deluxe that came with Wingman |

### Advanced

| Setting | What it does | Default |
|---|---|---|
| **Other song folders** | More folders to scan, one path per line. A change or a missing folder works as for the **Songs folder**. See [Your song folder](../start/ultrastar-deluxe.md#your-song-folder) | empty |

## Downloads

| Setting | What it does | Default |
|---|---|---|
| **USDB username** | Your account at usdb.animux.de, for [searching and downloading songs](../songs/download.md) | empty |
| **USDB password** | The password of that account. Never shown again once saved | empty |
| **Browser cookies** | The browser whose cookies yt-dlp uses, for videos YouTube shows only to a signed-in account. On Windows, sign in to YouTube with **Firefox** on the karaoke PC, then choose it. A cookie option in **Extra yt-dlp options** replaces it. See [Use a browser's cookies](../help/downloads.md#use-a-browsers-cookies) | Not selected |
| **Video quality** | *Best available*, *High (1080p)*, *Medium (720p)*, *Small (480p)*, or *Custom* with a yt-dlp format string of your own | High (1080p) |
| **Even out loudness** | Makes new downloads play at about the same volume in Ultrastar Deluxe. **Even out** below it does the same for songs you already have. See [Even out the volume](../start/ultrastar-deluxe.md#even-out-the-volume) | on |
| **Downloads at once** | How many songs download at the same time, from 1 to 10. Restart Wingman after a change | 2 |

### Advanced

| Setting | What it does | Default |
|---|---|---|
| **USDB address** | The address of the USDB site | `https://usdb.animux.de` |
| **ffmpeg program** | The ffmpeg program. The default uses the one on your system or, on Windows, a copy Wingman downloads | `ffmpeg` |
| **yt-dlp program** | The yt-dlp program. Empty, Wingman downloads and updates its own copy | empty |
| **Extra yt-dlp options** | Extra yt-dlp options for every download. Never shown again once saved. See [Pass your own options to yt-dlp](../help/downloads.md#pass-your-own-options-to-yt-dlp) | empty |

## Karaoke

| Setting | What it does | Default |
|---|---|---|
| **Singers at once** | How many people can sing at once: 1, 2, 3, 4, or 6 | 4 |
| **Slot 1** to **Slot n** | The microphone color of each singer. Picking a color another slot has swaps the two | blue, red, green, yellow |
| **Fair wishes** | On **Wishlist (weighted)**, each further wish of the same person counts a little less. See [the reel](../party/reel.md) | on |
| **Give skipped songs a rest** | A song the reel on the host screen landed on, and the room spun past, comes up less often there for half an hour. It is never left out. Spins on a phone are not affected | on |

## Sound

| Setting | What it does | Default |
|---|---|---|
| **Master volume** | Scales everything the host screen plays | 100 |
| **Music volume** | The [background music](../party/music.md), which you switch on with :wingman-gear: **Background music** on **Home** | 100 |
| **Song preview** | Plays [the song being picked](../party/music.md#the-song-being-picked) on the host screen while somebody picks the singers | on |
| **Song preview volume** | The song being picked | 100 |
| **Sound effects** | Plays a whoosh and a thud on the host screen for each new badge | on |
| **Sound effects volume** | The [sound effects](../host-screen/index.md#sound-effects) | 100 |

Volumes are percentages. None of them changes how loud Ultrastar Deluxe is.

## Host screen

| Setting | What it does | Default |
|---|---|---|
| **Address for phones** | The address in the QR code on the host screen. Empty, Wingman uses the karaoke PC's address on your network. See [Connect phones](../start/join.md) | empty |
| **Check for updates** | Asks GitHub twice a day whether a newer Wingman is out, and says so in the corner of the host screen. Sends nothing about you or your party. See [Update Wingman](../start/install.md#update-wingman) | on |

## Single sign-on

See [Single sign-on](../people/single-sign-on.md) for the whole setup.

| Setting | What it does | Default |
|---|---|---|
| **Offer single sign-on** | Offers a login through your own login provider, next to Wingman's accounts. The button appears once **Provider address** and **Client ID** are filled in too | off |
| **Provider address** | The provider's issuer URL | empty |
| **Client ID** | The client ID of Wingman at the provider | empty |
| **Client secret** | The client secret. Leave it empty for a public client. Never shown again once saved | empty |
| **Login button name** | The name on the login button | `SSO` |

### Advanced

| Setting | What it does | Default |
|---|---|---|
| **Scopes** | The scopes requested at login, separated by spaces. `openid` is required | `openid profile` |
