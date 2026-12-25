---
icon: wingman/tv
title: The host screen on your TV
description: Put the Ultrastar Wingman host screen on the TV so guests can scan a QR code to join, follow tonight's standing, and see scores and badges after a song.
---

# The host screen on your TV

The host screen is the Ultrastar Wingman page you put on the TV, next to
Ultrastar Deluxe. Guests join by scanning its QR code, and between songs it is
the party's leaderboard.

## Put it on the TV

1. Start Wingman on the karaoke PC. See
   [Install Ultrastar Wingman on Windows](../start/install.md). The host
   screen opens in your browser.
2. Move that browser window to the TV.
3. Press ++f++ for full screen.

Keep the page open: it also plays the [background music](../party/music.md).

The browser Wingman opens has host rights. It may change every setting and stop
a song, without an account. If no browser opened, or the wrong one did, copy the
link after `Host UI:` from the console window. It works once. See
[The host link does not work](../help/index.md#the-host-link-does-not-work).

## What it shows

![The host screen on a TV, with the last song's result on the left and the QR card, Tonight, and Most wished down the right](../assets/screenshots/host-screen/host-screen.png){ width="720" loading=lazy }
/// caption
Between songs, the last result stays up beside the QR code.
///

- **Scan to join**: the QR code, with the address under it for guests who type.
  See [Connect phones](../start/join.md).
- **Tonight**: the strongest singers of this party, once two songs have been
  scored. Click **best score**, **average**, or **sings** to change the ranking.
  Six hours without a song end [the party](../scores/index.md), and the next one
  starts with an empty list.
- **Most wished**: the top of the [wishlist](../party/wishlist.md).
- **The song being sung**, with every singer in their microphone color.
- **The last result**, until the next song starts or the party ends.

## While singers are picked

When somebody picks singers on a phone or at the
[player selector](../selector/index.md), the host screen shows the song and who
stands on which microphone. The QR code returns when the song starts.

When [the reel](../party/reel.md) spins on the host screen, the covers scroll
past until it lands on a song. The TV then plays that song as a preview.

## When a song ends

1. New badges come first, one singer at a time. How long they stay is an option
   in [Manage achievements](../achievements/manage/index.md).
2. The results follow: one bar per singer, best first, with the song's all-time
   numbers. **New Highscore** marks a singer who beat the song's record.

A song you stop scores nothing. See
[Why a song has no score](../scores/index.md#why-a-song-has-no-score).

## Controls and keyboard shortcuts

Move the mouse or press a key to bring up the controls. They fade after a few
seconds.

| Control | Key | What it does |
|---|---|---|
| :wingman-gear: **Manage** | | Opens [the management pages](#manage-from-the-tv) |
| :wingman-fullscreen: **Full screen** | ++f++ | Turns full screen on or off. ++esc++ leaves it too. If the browser refuses, press ++f11++ |
| :wingman-stop: **Stop** | | Ends the song being sung, after asking |
| :wingman-power: **Open Ultrastar Deluxe** | | Opens Ultrastar Deluxe for its own settings, such as microphones |
| :wingman-info: **Documentation** | | Opens this documentation |
| **Download Wingman** | | Opens the download of a newer version, when there is one. See [Update Wingman](../start/install.md#update-wingman) |
| :wingman-pause: **Pause** / :wingman-play: **Play** | ++space++ or ++k++ | Pauses or resumes the background music |
| :wingman-skip: **Skip** | ++n++ | Skips to the next background song |
| :wingman-volume: Master volume | ++arrow-up++ / ++arrow-down++ | Turns everything the host screen plays up or down. A key press moves it by 5 |

**Pause** and **Skip** work while the background music is on, nobody is singing,
and Ultrastar Deluxe is closed.

## Manage from the TV

Click :wingman-gear: **Manage** to set up the party from the karaoke PC. The
pages are the same ones a phone opens from the **User** tab:

- **Settings**: [every Wingman setting](../settings/index.md)
- **Players & accounts**: [players and their pictures](../people/players.md)
- **Tags**: [labels on songs, marks, and filters](../tags/index.md)
- **Achievements**: [the badges of your party](../achievements/manage/index.md)
- **Player selector**: [the card reader and its cards](../selector/index.md)
- **Permissions**: [who may do what](../people/groups.md)
- **Backup**: [everything as one file, and back again](../settings/backup.md)

The host screen does not lead to the song list. To search, download, or edit
songs on the karaoke PC, open `http://localhost:8080` (or your own port) in a
second tab of the same browser. That tab has host rights too. Do not log in to an
account there: that ends the host rights of the whole browser.

## Sound effects

Each new badge flies in with a whoosh and lands with a thud. Switch that off with
**Sound effects** in the **Sound** group of the
[settings](../settings/index.md#sound), or change **Sound effects volume** there.
