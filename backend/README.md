# Ultrastar Wingman — backend

FastAPI + async SQLAlchemy backend. API lives under `/api/v1`, WebSocket events
under `/api/v1/ws`.

## Install

From the repo root, using the project venv (`venv\Scripts\python.exe`):

```powershell
venv\Scripts\python.exe -m pip install -e "backend[dev]"
```

## Run

```powershell
venv\Scripts\python.exe -m ultrastar_wingman
```

Serves on `http://0.0.0.0:8080`: Swagger UI at `/docs`, the schema at
`/api/v1/openapi.json` (the URL the frontend's client generator reads — keep it
versioned with the rest of the API). The SQLite database is created at
`<data_dir>/wingman.db` and migrated to head on startup.

### Bootstrap configuration

Only paths, the bind address, the open-browser switch, the log level and the
update check's release source are configured outside the database — via environment variables (prefix
`WINGMAN_`) or a `.env` file in the working directory:

| Variable | Default |
|---|---|
| `WINGMAN_DATA_DIR` | platform app-data dir for "Ultrastar Wingman" |
| `WINGMAN_HOST` | `0.0.0.0` |
| `WINGMAN_PORT` | `8080` |
| `WINGMAN_FRONTEND_DIR` | the PyInstaller bundle when frozen, else `frontend/dist` |
| `WINGMAN_OPEN_BROWSER` | `true` (open the host page at startup) |
| `WINGMAN_USDX_DIR` | frozen: the `usdx` folder beside the exe when it holds `ultrastardx.exe`; from source: none. Set, every USDX path is derived from it and the `usdx.*` settings are withheld; empty switches a frozen build's own copy off. `--usdx-dir <dir>` on the command line overrides it |
| `WINGMAN_LOG_LEVEL` | `info`. One of `debug` / `info` / `warning` / `error`, any case: the level of Wingman's and uvicorn's loggers (every other library stays at `warning`). `debug` also names the logger on every line and turns uvicorn's access log on, query strings stripped |
| `WINGMAN_RELEASES_URL` | GitHub's `/repos/Yannis4444/Ultrastar-Wingman/releases?per_page=20`. Where `updates` asks for the published releases; another address is for a stand-in serving GitHub's JSON shape, to see the notice without a release. The switch is the `host.check_for_updates` setting |

Everything else is a runtime setting: definitions live in
`src/ultrastar_wingman/settings.py`, values in the `settings` table, exposed via
`GET /api/v1/settings` and `PATCH /api/v1/settings/{key}`.

### Serving the frontend

When a built frontend is found, everything outside `/api` is served from it:
files as themselves, any other path as `index.html` so client-side routes
survive a reload. `WINGMAN_FRONTEND_DIR` is used alone — no fallback — so it can
also point at nothing on purpose. With no build anywhere the backend logs one
line and serves the API only, which is how `npm run dev` runs (vite serves the
UI and proxies `/api` here).

### Song library

`songs.directory` (the USDX songs dir) and `songs.additional_directories` (one
path per line) are the roots Wingman scans; every folder at any depth below them,
a root itself included, holding a song `.txt` is one song (`songs/folders.py`).
A song folder that moved keeps its row and id when its folder name, txt name and
artist/title still match (`scanner._moves`). The library is scanned once at
startup in the background, on `POST /api/v1/songs/rescan` (202, or 409 while a
scan runs), and by itself after a change of either folder setting
(`scanner.scan_changed_folders`). That last one adds new songs, updates changed
ones and recognises a move, but never takes a song out of the library: the songs
of a folder that is no longer configured stay, with their ids and scores, until
the next rescan or start. It looks through the folders that are there; one that
is not is a warning in the console and nothing else. A song that leaves the
library while Wingman did not delete its files is remembered in `removed_songs`,
and any later scan that finds its folder again gives the new row the old id, so
everything keyed by that id (scores, wishes, favorites, tags, comments, playlist
entries) fits again. A new folder is matched by its place first (the directory with
the txt name, or with the same artist and title), then by the same key as a move;
of several copies, the one whose path shares the longest end with the old one gets
the id and the others are new songs. The table also keeps the song fields the
achievement rules read, so scores on an away song count as before. Progress arrives as
`songs.scan_started` / `songs.scan_finished` websocket events. Scanning is
read-only: nothing is ever written into a song directory.

## Checks

Run from `backend/`:

```powershell
..\venv\Scripts\python.exe -m ruff check .
..\venv\Scripts\python.exe -m ruff format --check .
..\venv\Scripts\python.exe -m mypy src tests
..\venv\Scripts\python.exe -m pytest
```

## Migrations

Autogenerate against the models (the app itself upgrades to head on startup):

```powershell
..\venv\Scripts\python.exe -m alembic revision --autogenerate -m "add x"
```
