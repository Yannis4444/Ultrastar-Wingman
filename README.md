<img src="docs/social-preview/social-preview@2x.png" width="1280" alt="Ultrastar Wingman, karaoke companion for Ultrastar Deluxe: the host screen on a TV with a song's results, the QR code to join and tonight's standing, and the song list on a phone standing beside it">

# Ultrastar Wingman

**Pick and start Ultrastar Deluxe karaoke songs from any phone.**

Ultrastar Wingman is a free, open-source companion app for the karaoke game
[Ultrastar Deluxe](https://usdx.eu) that lets party guests search songs, add
wishes, and start singing from their own phone's browser. They scan the QR code
on the TV and pick who sings, with nothing to install and no account needed.
Wingman starts the song in Ultrastar Deluxe and keeps the scores.

### [Website and documentation: yannis4444.github.io/Ultrastar-Wingman](https://yannis4444.github.io/Ultrastar-Wingman/)

**[Quick start](https://yannis4444.github.io/Ultrastar-Wingman/start/)** · **[Download](https://github.com/Yannis4444/Ultrastar-Wingman/releases)** · **[FAQ](https://yannis4444.github.io/Ultrastar-Wingman/help/faq/)** · **[API](https://yannis4444.github.io/Ultrastar-Wingman/integrate/)**

<p align="center">
  <img src="docs/user/assets/screenshots/songs/songs-filter.png" alt="The song list on a phone with the filter panel open" width="195">
  <img src="docs/user/assets/screenshots/party/player-selection.png" alt="Picking who sings on which microphone color" width="195">
  <img src="docs/user/assets/screenshots/party/reel.png" alt="The reel on a phone, landed on a random song" width="195">
  <img src="docs/user/assets/screenshots/scores/scores-party.png" alt="A party's scores on a phone, with a chart of every score" width="195">
</p>

## How it works

Wingman runs on the same PC as Ultrastar Deluxe. The phones pick the songs, and
Ultrastar Deluxe plays them and scores the singing.

- **The phones.** Guests scan the QR code, and Wingman opens in their browser.
  They search your songs, add wishes, pick the singers, and tap **Play**.
- **Your karaoke PC.** Wingman starts Ultrastar Deluxe with the song and the
  singers, and keeps the scores afterward. The microphones are connected here.
  A phone is not a microphone.
- **The TV.** Ultrastar Deluxe shows the lyrics and scores the singing. Between
  songs, Wingman's host screen shows the QR code, tonight's standing, and the
  most wished songs.

Wingman is a separate project that builds on two others:
[Ultrastar Deluxe](https://usdx.eu), the free karaoke game
([source](https://github.com/UltraStar-Deluxe/USDX)), and
[USDB](https://usdb.animux.de), the community database of Ultrastar songs.

## Features

- **Song list** on every phone: search, sort, filters, tags
- **Start a song** from the sofa: pick singers and microphone colors, tap **Play**
- **Wishlist** for the whole room, with the most wished songs on the TV
- **Host screen** for the TV: QR code to join, standing, top wishes, results
- **Random song reel** on a phone or the TV: all songs, the wishlist, or a playlist
- **Scores** per party and per singer: charts, and pictures to share
- **Song downloads** from [USDB](https://usdb.animux.de), with your own USDB account
- **Achievements**: 35 badges included, and you can create your own
- **Background music** from your library between the songs
- **Optional accounts**: favorites, playlists, groups, permissions, single sign-on
- **Player selector**: a DIY box with RFID cards that picks the singers
- **REST API** and WebSocket events for [your own tools](https://yannis4444.github.io/Ultrastar-Wingman/integrate/)

## Install

You need a PC with Windows 10 or 11 (64-bit) connected to your TV, microphones
connected to the PC, and a Wi-Fi that the PC and every phone can join.

Download from the [releases](https://github.com/Yannis4444/Ultrastar-Wingman/releases):

| Download | What it is |
|---|---|
| `UltrastarWingman-<version>-with-usdx-setup.exe` | Wingman with Ultrastar Deluxe included. Take this one if unsure |
| `UltrastarWingman-<version>-setup.exe` | Wingman alone, for your own Ultrastar Deluxe, version 2026.12.1 or newer |
| `UltrastarWingman.exe` | Portable, no install. Needs the same Ultrastar Deluxe version |

1. Run the setup. It is unsigned, so Windows asks before it runs: click
   **More info**, then **Run anyway**.
2. Start Wingman. The host screen opens in your browser. Create your account
   first, because the first account becomes the administrator.
3. Add songs, put the host screen on the TV, and let your guests scan the code.

The [Quick start](https://yannis4444.github.io/Ultrastar-Wingman/start/) has
every step.

Wingman is in beta. The host screen says when an update is out.

## Run it from source

Wingman also runs from source on Windows, macOS, and Linux, with your own
Ultrastar Deluxe. Only Windows is officially supported at the moment. Running
from source has been tried on a Mac.

- Setup, commands, and checks: [`backend/README.md`](backend/README.md) and
  [`frontend/README.md`](frontend/README.md)
- Building the exe and the installer, and cutting a release:
  [`docs/dev/building.md`](docs/dev/building.md)
- How the project works (style, architecture, git, testing):
  [`CLAUDE.md`](CLAUDE.md) and [`docs/dev/`](docs/dev/architecture.md)

## Contribute

Found a bug, or missing something? Open an
[issue](https://github.com/Yannis4444/Ultrastar-Wingman/issues). If you use
Wingman at your parties, a star on this repository helps other hosts find it.

## License

Wingman is free software under the [GNU General Public License v3](LICENSE).
The setup with Ultrastar Deluxe carries that program under its own license,
with a `SOURCE.txt` naming where its source is.
