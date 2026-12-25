---
title: Data folder, backup and environment variables
description: Where Ultrastar Wingman keeps its data, what a backup holds, which environment variables it reads, and which song txt headers it understands.
---

# Data folder, backup and environment variables

Ultrastar Wingman keeps everything it remembers in one folder on the karaoke PC.

## Environment variables

Wingman reads these when it starts. Everything else is a setting inside the app.

| Variable | What it does | Default |
|---|---|---|
| `WINGMAN_DATA_DIR` | The data folder | `C:\Users\<you>\AppData\Local\Ultrastar Wingman` |
| `WINGMAN_PORT` | The port for the web app, the REST API, and the WebSocket | `8080` |
| `WINGMAN_HOST` | The address to listen on | `0.0.0.0`, every address the PC has |
| `WINGMAN_OPEN_BROWSER` | Open the host screen in a browser at startup | `true` |
| `WINGMAN_USDX_DIR` | An Ultrastar Deluxe folder Wingman treats as its own. The `--usdx-dir` argument does the same and wins | The `usdx` folder next to the exe if it holds `ultrastardx.exe`, otherwise none |
| `WINGMAN_LOG_LEVEL` | How much the console window says: `debug`, `info`, `warning`, or `error` | `info` |
| `WINGMAN_FRONTEND_DIR` | The built web app to serve | The copy that comes with Wingman |
| `WINGMAN_RELEASES_URL` | Where the update check looks. Only for testing against a server of your own | GitHub's releases of Wingman |

A file called `.env` in the folder Wingman is started from does the same, one
variable per line. For the Start menu entry, that is the folder that holds
`UltrastarWingman.exe`. A real environment variable wins over the file.

```text
WINGMAN_PORT=9000
WINGMAN_OPEN_BROWSER=false
```

`warning` and `error` also hide the startup lines, host link included.

## The data folder

The console window names the folder at startup: `Data folder: ...`.

| Name | What it holds |
|---|---|
| `wingman.db` | Players, scores, wishes, playlists, settings: everything Wingman remembers |
| `avatars\` | One picture per player |
| `achievement_icons\` | Uploaded achievement pictures |
| `bin\` | The yt-dlp and ffmpeg builds Wingman fetched |
| `restore-pending\` | A backup the next start restores |
| `before-restore\`, or `before-restore-new\` | What the last restore replaced |
| `restore-applying\` | A restore was cut off, and `before-restore-new\` may hold your data. Delete nothing. Starting Wingman puts it back |
| `restore-failed\` | A backup that failed to restore |
| `last-restore.json` | How the last restore went |

Names that start with `backup-tmp-` are work under way.

## Back up Wingman

A script downloads the [**Backup** page](../settings/backup.md)'s file with:

```bash
curl --fail -X POST -b wingman.jar -o wingman-backup.zip \
  http://localhost:8080/api/v1/backup/export
```

[Authenticate a script](authentication.md) makes `wingman.jar`. The account needs
`backup.manage`.

| In the `.zip` | What it is |
|---|---|
| `manifest.json` | `format` (`1`), `app_version`, `schema_revision`, and `created_at` in UTC |
| `wingman.db` | The database without open logins |
| `avatars/`, `achievement_icons/` | The pictures |

To copy the data folder by hand, or put a copy back in the same place, stop
Wingman first.

!!! warning
    Both hold passwords from the settings in plain text.

## Read the database

`wingman.db` is SQLite. Open it read only. Its tables change, so prefer the
[REST API](rest-api.md).

!!! example "List five songs with the sqlite3 command"
    The path needs forward slashes.

    ```bash
    sqlite3 "file:C:/Users/you/AppData/Local/Ultrastar Wingman/wingman.db?mode=ro" \
      "select artist, title from songs order by artist limit 5;"
    ```

## How Wingman reads song folders

Wingman scans the folders in the **Songs folder** and **Other song folders**
settings of the **Songs** group.

- A folder at any depth is one song if it holds a song file.
- The song file is the first `.txt`, in alphabetical order, with both `#TITLE`
  and `#ARTIST`. Wingman lists one song per folder.
- Links and junctions are followed. Folders Windows marks hidden and system are
  skipped.
- UTF-8 and the older Windows encodings are detected.
- The id is `usdb:<number>` for a song from USDB, and `local:<random>` for any
  other.
- A song keeps its id when its folder moves, as long as the folder name, the
  file name, the title, and the artist stay the same.
- A song that a scan takes off the list gets its id back when its folder is found
  again, in the old place or, by the same rule, in another. Of several copies,
  the one whose path fits the old one best gets the id. Scores, wishes,
  favorites, tags, comments, and playlist entries refer to that id. See
  [Your song folder](../start/ultrastar-deluxe.md#your-song-folder) for the
  exceptions.

## Song txt headers Wingman reads

| Header | What Wingman does with it |
|---|---|
| `#TITLE`, `#ARTIST` | The song's name. Both are required |
| `#AUDIO`, or `#MP3` in older files | The audio file |
| `#COVER` | The cover picture |
| `#VIDEO` | The video file, and `has_video` in the API |
| `#BACKGROUND` | The background picture, left to Ultrastar Deluxe |
| `#LANGUAGE`, `#GENRE`, `#YEAR`, `#EDITION` | What the filters use. `None` counts as empty |
| `#CREATOR` | Who made the karaoke file |
| `#START`, `#END` | The part Ultrastar Deluxe plays, and so the length. `#START` is in seconds, `#END` in milliseconds |
| `#PREVIEWSTART` | Where the song preview starts, in seconds |
| `#GAP`, `#BPM` | Without `#PREVIEWSTART`, they place the preview two seconds before the first note |
| `#P1` and `#P2`, or `#DUETSINGERP1` and `#DUETSINGERP2` in older files | The names of a duet's two parts, `duet_singer_1` and `duet_singer_2` in the API. The headers alone make no duet: lines for two singers (`P1` and `P2`) among the notes do |

A file header names a file inside the same folder.

## What Wingman writes to song folders

- A download creates a new song folder.
- **Edit details** rewrites `#TITLE`, `#ARTIST`, `#LANGUAGE`, `#GENRE`, `#YEAR`,
  and `#EDITION`, and leaves the rest of the file alone.
- Evening out the loudness writes `REPLAYGAIN_TRACK_GAIN` and
  `REPLAYGAIN_TRACK_PEAK` into the audio file's tags.
- Deleting a song deletes its folder from the disk. A song whose folder is no
  longer one of your song folders, or is on a drive that is not connected, only
  leaves the list, and its files stay.
