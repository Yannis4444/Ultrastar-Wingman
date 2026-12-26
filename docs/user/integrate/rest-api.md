---
title: The REST API of Ultrastar Wingman
description: The Ultrastar Wingman REST API lists songs, adds wishes, starts karaoke songs, and reads scores. Endpoints, permissions, and errors in one place.
---

# The REST API of Ultrastar Wingman

The Ultrastar Wingman REST API does everything the web app does: list songs, add
wishes, start a song in Ultrastar Deluxe, and read the scores. Every endpoint
sits under `/api/v1` on the address and port of the app.

!!! example "Find a song, then wish for it"
    List the library and copy the `id` of a song from the answer:

    ```bash
    curl http://localhost:8080/api/v1/songs
    ```

    Put that id into the second call:

    ```bash
    curl -X POST http://localhost:8080/api/v1/wishlist \
      -H "Content-Type: application/json" \
      -d '{"song_id": "<id>"}'
    ```

    It answers `201` with the `song`, the `count` of wishes for it, and
    `"mine": true`. Run it in a Bash shell. The quotes do not survive Windows
    PowerShell.

## The schema and the Swagger page

| Address | What it is |
|---|---|
| `http://localhost:8080/docs` | Swagger: every endpoint, with a button to try it |
| `http://localhost:8080/redoc` | The same reference as one long page |
| `http://localhost:8080/api/v1/openapi.json` | The OpenAPI document behind both |

The schema is the contract, and it moves with the app.

## The families of endpoints

[Authenticate a script](authentication.md) says how to get a capability.

| Path | What it holds | Capability |
|---|---|---|
| `/songs` | The library, with each song's cover and audio | `songs.view`, `songs.rescan`, `songs.edit`, `songs.delete` |
| `/songs/{song_id}/comments` | Comments on a song | `songs.view` to read, `comments.write`, `comments.moderate` |
| `/songs/{song_id}/tags/{tag_id}` | Putting a tag on a song, or taking it off | `songs.view`, plus the right to set that tag |
| `/tags` | Tags, their permissions, and which song carries which | `songs.view` to read, `tags.manage` |
| `/wishlist` | The wishes for tonight | `wishlist.view`, `wishlist.add`, `wishlist.manage` |
| `/favorites` | The caller's own favorites | None, but an account |
| `/playlists` | Playlists, their songs, and their members | `playlists.view`, `playlists.manage`, `playlists.moderate` |
| `/players` | The people scores are filed under, and their pictures | `players.view`, `players.manage`, `players.avatar` |
| `/karaoke` | The running song, the player selection, the microphone colors | `songs.view` and `players.view` to read, `karaoke.sing`, `karaoke.stop`. `settings.manage` to open Ultrastar Deluxe without a song |
| `/music` | The background music and its controls | `music.view`, `music.control`, `music.manage` |
| `/downloads` | The download queue | `downloads.view`, `downloads.manage` |
| `/downloads/loudness` | Evening out the songs already in the library | `settings.manage` |
| `/sources` | Searching USDB | `usdb.search` |
| `/stats` | Parties, sings, and scores | `stats.view`, `stats.history`, `stats.manage`, `stats.hide`, `stats.moderate` |
| `/achievements` | The catalog of achievements. What a player earned is `/players/{player_id}/achievements` | None to read, `achievements.manage` |
| `/devices` | Player selectors, their cards, and their firmware | `devices.manage`. `players.view` for `/devices/status`, an account for your own cards, a device token for `/devices/report` |
| `/settings` | Every setting | `settings.view`, `settings.manage` |
| `/auth` | Registering, logging in, and who you are | None |
| `/users` | Accounts and the groups they are in | `users.view`, `users.manage` |
| `/groups` | Groups and the capabilities they hold | `permissions.manage`. `users.view`, `users.manage`, or `tags.manage` is enough to read |
| `/backup` | Making a backup, and restoring one at the next start | `backup.manage` |
| `/updates` | The running version, and a newer one if there is one | `settings.manage` |
| `/join`, `/health` | The address in the QR code, and the app's name and version | None |

A party is a `session` in the API, as in `/stats/sessions`. One run of one song
is a `sing`, and every score names its `sing_id`.

## Start a song

`POST /api/v1/karaoke/sing` starts a song in Ultrastar Deluxe. A guest may call
it by default.

```json
{
  "song_id": "<id>",
  "slots": [
    {"color": "blue", "player_id": "<id>"},
    {"color": "red", "player_id": "<id>"}
  ]
}
```

- `song_id` comes from `GET /songs`, and `player_id` from `GET /players`.
- `color` is the `name` of a microphone slot from `GET /karaoke/slots`. At least
  one slot needs a player.
- In a duet, the order of `slots` decides the parts: the first, third, and fifth
  sing part 1, the others part 2. An empty slot (`"player_id": null`) keeps its
  place if its color is a configured one, and not a repeated one.
- `"force": true` stops the song that is playing, closes an open Ultrastar
  Deluxe, or takes over from whoever is picking singers. It takes `karaoke.stop`
  as well.

It answers `202` once Ultrastar Deluxe is launched, with the same object the
`karaoke.started` event carries as `sing`. These are the refusals to expect:

| Status | `detail` | Meaning |
|---|---|---|
| `409` | `already_playing` | A song is playing, or Wingman opened Ultrastar Deluxe without one |
| `409` | `selection_open` | Somebody is picking singers for a song |
| `400` | An object: `error` is `usdx_not_configured`, `problems` lists why. Without `settings.view` it is empty, or holds only `cannot start Ultrastar Deluxe` when the program did not start | Wingman cannot start Ultrastar Deluxe |
| `422` | A sentence or a list | No singer, an unknown color, or the same color twice |

`GET /karaoke/current` answers what is playing, and `{"sing": null}` when
nothing is. `POST /karaoke/stop` ends the song.

## Read an error

An error is an HTTP status and a JSON body with one `detail` field:

```json
{"detail": "missing_permission:settings.view"}
```

| Status | `detail` | What to do |
|---|---|---|
| `401` | `not_authenticated` | [Log in](authentication.md) first |
| `403` | `missing_permission:<capability>` | Log in, or get that capability for your account |
| `404` | A sentence such as `unknown song '<id>'`, or a slug such as `not_wished` | Check the id. A song that a tag hides from you answers the same way |
| `409` | A slug such as `already_wished` | The request conflicts with what is there |
| `422` | A list of objects naming the wrong fields, or one string | Fix the body |
