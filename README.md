<img src="docs/social-preview/social-preview@2x.png" width="1280" alt="Ultrastar Wingman, karaoke companion for Ultrastar Deluxe: the host screen on a TV with a song's results, the QR code to join and tonight's standing, and the song list on a phone standing beside it">

# Ultrastar Wingman

Ultrastar Wingman is a free, open-source companion app for the karaoke game
[Ultrastar Deluxe](https://usdx.eu) that lets party guests search songs, add
wishes and start singing from their own phone's browser. They scan the QR code
on the TV and pick who sings, with nothing to install and no account needed.
Wingman starts the song in Ultrastar Deluxe and keeps the scores.

**[Website](https://yannis4444.github.io/Ultrastar-Wingman/)** · **[Quick start](https://yannis4444.github.io/Ultrastar-Wingman/start/)** · **[Questions and answers](https://yannis4444.github.io/Ultrastar-Wingman/help/faq/)** · **[Download](https://github.com/Yannis4444/Ultrastar-Wingman/releases)**

![The host screen on the TV after a song: the scores of the two singers, the QR code to join, tonight's standing, and the most wished song](docs/user/assets/screenshots/scores/host-results.png)

<p align="center">
  <img src="docs/user/assets/screenshots/party/home.png" alt="Home on a phone, with the wishlist and the Random song button" width="195">
  <img src="docs/user/assets/screenshots/party/reel.png" alt="The reel on a phone, landed on a random song" width="195">
  <img src="docs/user/assets/screenshots/party/player-selection.png" alt="Picking who sings on which microphone color" width="195">
  <img src="docs/user/assets/screenshots/scores/scores-party.png" alt="A party's scores on a phone, with a chart of every score" width="195">
</p>

## What it does

- **Song list** on every phone: search, sort, filters, tags
- **Wishlist** for the whole room
- **Start a song** from a phone: pick singers and microphone colors, tap **Play**
- **Random song reel** on a phone or the TV: all songs, the wishlist, or a playlist
- **Scores** per party and per singer: charts, images to share
- **Achievements**: 35 badges included, create your own
- **Host screen** for the TV: QR code to join, standing, top wishes, results
- **Song downloads** from [USDB](https://usdb.animux.de), with your USDB account
- **Background music** from your library between songs, at an even loudness
- **Optional accounts**: favorites, playlists, groups, permissions, single sign-on
- **Player selector**: a DIY box with RFID cards that picks the singers
- **REST API** and WebSocket events for [your own tools](https://yannis4444.github.io/Ultrastar-Wingman/integrate/)
- Free and open source

## Get it

Windows 10 and 11 (64-bit, x64), on the PC that runs Ultrastar Deluxe. Download
from the [releases](https://github.com/Yannis4444/Ultrastar-Wingman/releases).

| Download | What it is |
|---|---|
| `UltrastarWingman-<version>-with-usdx-setup.exe` | Wingman with Ultrastar Deluxe included. Take this one if unsure |
| `UltrastarWingman-<version>-setup.exe` | Wingman alone, for your own Ultrastar Deluxe, version 2026.12.1 or newer |
| `UltrastarWingman.exe` | Portable, no install. Needs the same Ultrastar Deluxe version |

1. Run a setup. No administrator rights needed. It is unsigned: on **Windows
   protected your PC**, click **More info**, then **Run anyway**.
2. Start Wingman. The host screen opens in your browser. Phones on the same
   network join through its QR code.
3. Add your songs, and with Wingman alone, point it at Ultrastar Deluxe:
   [Quick start](https://yannis4444.github.io/Ultrastar-Wingman/start/).

> [!NOTE]
> Wingman is in beta. The host screen says when a newer version is out. Back
> up your data folder before you update, and report
> what breaks in the [issues](https://github.com/Yannis4444/Ultrastar-Wingman/issues).

Full guide: <https://yannis4444.github.io/Ultrastar-Wingman/start/>

## Develop it

Wingman runs from source on Windows, macOS, and Linux. Only Windows is
officially supported: the downloads are for Windows, and elsewhere you bring
your own Ultrastar Deluxe.

Setup, commands, and checks: [`backend/README.md`](backend/README.md) and
[`frontend/README.md`](frontend/README.md). Building the exe and the installer,
and cutting a release: [`docs/dev/building.md`](docs/dev/building.md). How we
work (style, architecture, git, testing): [`CLAUDE.md`](CLAUDE.md) and
[`docs/dev/`](docs/dev/architecture.md).

## License

Wingman is free software under the [GNU General Public License v3](LICENSE).
The setup with Ultrastar Deluxe carries that program under its own license,
with a `SOURCE.txt` naming where its source is.
