---
icon: wingman/gear
title: All Ultrastar Wingman settings
description: Every Ultrastar Wingman setting with its default, from microphone colors and volumes to song folders, video quality, yt-dlp options, and single sign-on.
---

# All Ultrastar Wingman settings

You change every Ultrastar Wingman setting under **User** > **Settings**, and each
one saves when you leave its field. Most apply at once, and the tables name the
ones that need a restart or a rescan. :wingman-refresh: **Reset** next to a
changed setting brings its default back.

Who can do this: administrators, and the browser that shows the host screen.
{ .who }

![The Settings page with the Karaoke, Host, Sound, Songs, and USDX group headings, the Base path field, and the Advanced line under it](../assets/screenshots/settings/settings.png){ width="320" loading=lazy }
/// caption
Click **Advanced** at the end of a group for the settings few people need.
///

Some options live with their feature instead: [background music](../party/music.md),
[achievements](../achievements/manage/index.md), [tags](../tags/index.md), and the
[player selector](../selector/cards.md).

## Karaoke

| Setting | What it does | Default |
|---|---|---|
| **Players** | How many people can sing at once: 1, 2, 3, 4, or 6 | 4 |
| **Slot 1** to **Slot n** | The microphone color of each singer. Picking a color another slot has swaps the two | blue, red, green, yellow |
| **Fair wishes** | On **Wishlist (weighted)**, each further wish of the same person counts a little less. See [the reel](../party/reel.md) | on |
| **Rest skipped songs** | A song the reel landed on, and the room spun past, comes up less often for half an hour | on |

## Host

| Setting | What it does | Default |
|---|---|---|
| **Join URL** | The address in the QR code on the host screen. Empty, Wingman uses the karaoke PC's address on your network. See [Connect phones](../start/join.md) | empty |
| **Check for updates** | Asks GitHub twice a day whether a newer Wingman is out, and says so on the host screen. Sends nothing about you or your party. See [Update Wingman](../start/install.md#update-wingman) | on |

## Sound

| Setting | What it does | Default |
|---|---|---|
| **Master volume** | Scales everything the host screen plays | 100 |
| **Music volume** | The [background music](../party/music.md) | 100 |
| **Preview volume** | The song being picked | 100 |
| **Effects volume** | The [sound effects](../host-screen/index.md#sound-effects) | 100 |
| **Song preview** | Plays [the song being picked](../party/music.md#the-song-being-picked) on the host screen while somebody picks the singers | on |
| **Sound effects** | Plays a whoosh and a thud on the host screen for each new badge | on |

Volumes are percentages. None of them changes how loud Ultrastar Deluxe is.

## Songs

| Setting | What it does | Default |
|---|---|---|
| **Directory** | The folder Wingman scans for songs and downloads into. After a change, tap :wingman-refresh: **Rescan** on the **Songs** tab | empty, or the `songs` folder of the Ultrastar Deluxe that came with Wingman |

### Advanced

| Setting | What it does | Default |
|---|---|---|
| **Additional directories** | More folders to scan, one path per line. Rescan after a change | empty |

## USDX

These settings are missing when Ultrastar Deluxe came with your Wingman, because
Wingman knows the paths. Otherwise, see
[Use your own Ultrastar Deluxe](../start/ultrastar-deluxe.md).

| Setting | What it does | Default |
|---|---|---|
| **Base path** | The folder that contains `ultrastardx.exe`. Wingman works out the five paths below from it | empty |

### Advanced

| Setting | What it does | Default |
|---|---|---|
| **Executable** | Replaces `<base path>\ultrastardx.exe` | empty |
| **Config file** | Replaces `<base path>\config.ini`, where Wingman writes the singers, their colors, and their pictures | empty |
| **Avatars directory** | Replaces `<base path>\avatars`, where Ultrastar Deluxe reads pictures from | empty |
| **Songs directory** | Replaces `<base path>\songs`, the folder Ultrastar Deluxe loads songs from | empty |
| **Ultrastar DB** | Replaces `<base path>\Ultrastar.db`, where Wingman reads the scores | empty |

## USDB

| Setting | What it does | Default |
|---|---|---|
| **Username** | Your account at usdb.animux.de, for [searching and downloading songs](../songs/download.md) | empty |
| **Password** | The password of that account. Never shown again once saved | empty |

### Advanced

| Setting | What it does | Default |
|---|---|---|
| **Base URL** | The address of the USDB site | `https://usdb.animux.de` |

## Downloads

| Setting | What it does | Default |
|---|---|---|
| **Browser cookies** | The browser whose cookies yt-dlp uses, for videos YouTube shows only to a signed-in account. On Windows, choose **Firefox**. See [Use a browser's cookies](../help/downloads.md#use-a-browsers-cookies) | Not selected |
| **Parallel** | How many songs download at the same time. Restart Wingman after a change | 2 |
| **Normalize loudness** | Makes downloaded songs play at about the same volume. **Even out** below it does the same for songs you already have. See [Even out the volume](../start/ultrastar-deluxe.md#even-out-the-volume) | on |
| **Video quality** | *Best available*, *High (1080p)*, *Medium (720p)*, *Small (480p)*, or *Custom* with a yt-dlp format string of your own | High (1080p) |

### Advanced

| Setting | What it does | Default |
|---|---|---|
| **ffmpeg** | The ffmpeg program. The default uses the one on your system or, on Windows, a copy Wingman downloads | `ffmpeg` |
| **yt-dlp path** | The yt-dlp program. Empty, Wingman downloads and updates its own copy | empty |
| **yt-dlp arguments** | Extra yt-dlp options for every download. Never shown again once saved. See [Pass your own options to yt-dlp](../help/downloads.md#pass-your-own-options-to-yt-dlp) | empty |

## Auth

See [Single sign-on](../people/single-sign-on.md) for the whole setup.

| Setting | What it does | Default |
|---|---|---|
| **OIDC enabled** | Offers a login through your own login provider, next to Wingman's accounts | off |
| **OIDC issuer** | The provider's issuer URL | empty |
| **OIDC client ID** | The client ID of Wingman at the provider | empty |
| **OIDC client secret** | The client secret. Leave it empty for a public client. Never shown again once saved | empty |
| **OIDC display name** | The name on the login button | `SSO` |

### Advanced

| Setting | What it does | Default |
|---|---|---|
| **OIDC scopes** | The scopes requested at login, separated by spaces. `openid` is required | `openid profile` |
