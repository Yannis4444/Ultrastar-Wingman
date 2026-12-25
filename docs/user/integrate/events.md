---
title: WebSocket events of Ultrastar Wingman
description: Follow a karaoke party live. Ultrastar Wingman sends an event when a song starts, a score is recorded, or a wish is added, over one WebSocket.
---

# WebSocket events of Ultrastar Wingman

Ultrastar Wingman pushes everything that happens at the party over one
WebSocket: the song that starts, the scores, the wishes. Connect here:

```text
ws://localhost:8080/api/v1/ws
```

It needs no login, and it checks no origin. Traffic goes one way, from Wingman
to you, and anything you send is ignored.

!!! example "Print every song that starts"
    Run it with Node 22 or later, or paste it into a browser console.

    ```javascript
    const socket = new WebSocket("ws://localhost:8080/api/v1/ws");

    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.event === "karaoke.started") {
        const { song, slots } = message.sing;
        console.log(`${song.artist}: ${song.title}, ${slots.length} microphones`);
      }
    };
    ```

## Connect and catch up

1. Open the socket. The first message is `server.ready`, with the `version` of
   the app, and only you get it.
2. Fetch what you show. `GET /api/v1/karaoke/current` answers the running song,
   or `{"sing": null}` when nobody is singing.
3. Follow the events from there.

Nothing is replayed. After a lost connection, connect again and fetch again when
`server.ready` arrives.

## The message

Every message is one JSON object. `event` names it, and the other fields are its
payload. This is a song that starts:

```json
{
  "event": "karaoke.started",
  "sing": {
    "sing_id": "022a13ad3b56479a95e54f13c78f5fb6",
    "song": {
      "id": "usdb:1101", "source": "usdb",
      "title": "Sandstorm", "artist": "Darude",
      "duration_seconds": 233, "has_video": true, "is_duet": false,
      "language": "English", "genre": "Dance", "year": 1999,
      "edition": "Party Classics", "creator": "Wingman documentation",
      "created_at": "2026-12-23T22:16:19.733056Z",
      "duet_singer_1": null, "duet_singer_2": null
    },
    "started_at": "2026-12-23T22:18:04.119793Z",
    "slots": [
      {
        "color": "blue",
        "player": {
          "id": "df11aea258c749b1b96679f6c11f85e9", "name": "Fry",
          "registered": true, "hidden": false,
          "has_avatar": false, "avatar_version": null
        },
        "part": null
      }
    ]
  }
}
```

`player` is `null` on a slot nobody sings on. In a duet, `part` is the part the
slot sings, `1` or `2`, and `duet_singer_1` and `duet_singer_2` name the two
parts if the song file does. The slots of `selection.changed` carry `part` too.

The scores follow when the song is over:

```json
{
  "event": "scores.recorded",
  "sing_id": "022a13ad3b56479a95e54f13c78f5fb6",
  "scores": [
    {
      "id": 40, "sing_id": "022a13ad3b56479a95e54f13c78f5fb6",
      "player_id": "df11aea258c749b1b96679f6c11f85e9", "player_name": "Fry",
      "score": 7421, "difficulty": 1, "placement": 1, "field_size": 1,
      "recorded_at": "2026-12-23T22:18:14Z"
    }
  ]
}
```

`placement` is the rank within that song, and `field_size` is how many scores it
got. `player_id` can be `null`, so show `player_name`.

An event marked "Fetch" carries no payload, because the answer depends on who
asks. Call the endpoint again.

Everybody who is connected gets every event. So the `song_id` of
`wishlist.updated`, `songs.deleted`, `song_tags.changed`, and
`comments.changed` is `null` when a tag hides the song from guests. Fetch what
you show again.

### The song

| Event | When | Payload |
|---|---|---|
| `karaoke.started` | A song started | `sing`, as above |
| `karaoke.ended` | The song is over or was stopped | `sing_id`, `song_id` |
| `scores.recorded` | Right after `karaoke.ended`, if there are scores | `sing_id`, `scores` |
| `achievements.earned` | The song earned somebody an achievement | `sing_id`, `players`: a list of `player` and their `achievements` |
| `scores.changed` | A recorded score moved to another player or was deleted | `sing_id` |

### The room

| Event | When | Payload |
|---|---|---|
| `selection.changed` | Somebody picks singers, moves one, spins the reel on the TV, or is done | `selection` as in `GET /karaoke/selection`, `null` when done |
| `wishlist.updated` | The wishes for a song changed | `song_id`, `count`, `latest` (time of the newest wish or `null`) |
| `music.changed` | The background music changed: another song, a pause, a volume | `music` as in `GET /music` |
| `players.changed` | A player was added, changed, hidden, or deleted | Fetch `GET /players` |
| `sessions.changed` | A party was named, or taken off the list or put back | Fetch `GET /stats/sessions` |

Starting a song drops every wish for it, so `wishlist.updated` arrives with a
`count` of 0. It does the same when a song with wishes is deleted. A scan sends
no `wishlist.updated`, so fetch the wishlist again on `songs.scan_finished`.

### The library

| Event | When | Payload |
|---|---|---|
| `songs.scan_started` | A library scan started | None |
| `songs.scan_finished` | The scan ended, failed ones included | `added`, `removed`, `updated`, `total` |
| `songs.updated` | A song's details were edited | Fetch `GET /songs` |
| `songs.deleted` | A song was deleted | `song_id` |
| `download.updated` | A download changed state or made progress | `download`, as in `GET /downloads` |
| `loudness.changed` | Evening out the library started, moved on, waits, or ended | `loudness`: `state`, `waiting`, `total`, `done`, `counts`, `ended`, `error` |
| `playlists.changed` | A playlist was created, changed, shared, or deleted | `playlist_id`, `null` when several changed |
| `tags.changed` | A tag was created, edited, or deleted | Fetch `GET /tags` |
| `song_tags.changed` | A tag was put on a song or taken off | `song_id`, `tag_id` |
| `comments.changed` | A comment was added or deleted | `song_id`, `count` |

### Administration

| Event | When | Payload |
|---|---|---|
| `server.ready` | Your socket opened | `version` |
| `setting.changed` | A setting was changed or reset | `key`. `value` is always `null`: fetch `GET /settings`, which needs `settings.view` |
| `groups.changed` | A group or its members changed | Fetch `GET /groups`, and `GET /auth/me` for yourself |
| `achievements.changed` | The catalog of achievements changed | Fetch `GET /achievements` |
| `devices.changed` | A player selector, a card, or a selector option changed | Fetch `GET /devices` |
| `updates.changed` | The update check found a newer Wingman, or was switched off | Fetch `GET /updates` |

## Where the fields are described

The [OpenAPI document](rest-api.md#the-schema-and-the-swagger-page) covers the
REST API and not the socket. It still describes the objects both share: the
song, the player, the score, the download, the selection, and the music. The
wrapper around each event, the `players` of `achievements.earned`, and the
`loudness` object without its song are only on this page.
