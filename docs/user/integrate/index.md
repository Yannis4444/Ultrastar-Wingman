---
icon: wingman/database
title: "Ultrastar Wingman API: quick start"
description: Control and read an Ultrastar Deluxe karaoke party from code. Ultrastar Wingman has a REST API and a WebSocket for bots, overlays, and scripts.
---

# Ultrastar Wingman API: quick start

Ultrastar Wingman opens an Ultrastar Deluxe (USDX) karaoke party to your own
code: a Discord bot, a stream overlay, or a bulk importer. It has a JSON REST
API and a WebSocket with live events, and this section assumes you know HTTP and
JSON.

The examples run on the karaoke PC itself, against `localhost:8080`. From
another machine on the same network, use the address under the QR code on the
TV. `GET /api/v1/join` returns the same one. It is plain `http`, not `https`.

## Make the first call

Ask Wingman for its name and version. In Windows PowerShell, write `curl.exe`.

```bash
curl http://localhost:8080/api/v1/health
```

```json
{"name": "Ultrastar Wingman", "version": "2.0.0-beta.1"}
```

## List the songs

A guest may read the library by default, so this call needs no login:

```bash
curl http://localhost:8080/api/v1/songs
```

The answer is one object with a `songs` list. Every song has an `id`, a `title`,
and an `artist`. Other endpoints take that `id` as the `song_id`.

## Follow the party live

Save this as `listen.mjs` and run `node listen.mjs` with Node 22 or later. The
same code runs in a browser.

```javascript
const socket = new WebSocket("ws://localhost:8080/api/v1/ws");

socket.onmessage = ({ data }) => {
  const message = JSON.parse(data);
  if (message.event === "karaoke.started") {
    const { song, slots } = message.sing;
    const singers = slots.filter((slot) => slot.player).map((slot) => slot.player.name);
    console.log(`${singers.join(" and ")}: ${song.title} by ${song.artist}`);
  }
};
```

Start a song in Wingman, and the line appears.

## Browser pages on another origin

Wingman sends no CORS headers. A page you serve from somewhere else, or open as
a local file, cannot read a REST answer. The WebSocket checks no origin, so the
same page can follow the events. Call the REST API from a script or a server
instead.

## The pages in this section

- [Recipes](recipes.md): a Discord bot, an OBS overlay, a wish from a script,
  and a CSV export, ready to run.
- [The REST API](rest-api.md): every family of endpoints, errors, and how to
  start a song.
- [Authenticate a script](authentication.md): what works without a login, and
  how to log in.
- [WebSocket events](events.md): every event and its payload.
- [Player selector protocol](devices.md): what a card reader device sends and
  gets back.
- [Data folder, backup and environment variables](files.md): the database, the
  song folders, and the startup options.

The OpenAPI schema the running app serves is the contract, and it moves with
the app.
