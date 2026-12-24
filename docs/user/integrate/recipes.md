---
title: "Recipes: karaoke bots, overlays and exports"
description: "Four short scripts for Ultrastar Wingman: post the current song to Discord, show it in OBS, wish for a song by title, and export the scores to CSV."
---

# Recipes: karaoke bots, overlays and exports

These four scripts connect Ultrastar Wingman to Discord, OBS, and a spreadsheet.
Three run with Node 22 or later and need no packages. The overlay is one HTML
file.

They use `localhost`, so run them on the karaoke PC, or put in the address under
the QR code on the TV.

## Post the current song to Discord

Create a webhook in your Discord channel's settings, paste its address, and run
`node discord.mjs`. It posts one line whenever a song starts, and it connects
again when Wingman restarts.

```javascript
const WEBHOOK = "https://discord.com/api/webhooks/<id>/<token>";

function connect() {
  const socket = new WebSocket("ws://localhost:8080/api/v1/ws");
  socket.onclose = () => setTimeout(connect, 5000);
  socket.onmessage = async ({ data }) => {
    const message = JSON.parse(data);
    if (message.event !== "karaoke.started") return;
    const { song, slots } = message.sing;
    const singers = slots.filter((slot) => slot.player).map((slot) => slot.player.name);
    const content = `🎤 ${singers.join(" & ")}: ${song.title} by ${song.artist}`;
    const answer = await fetch(WEBHOOK, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
    });
    if (!answer.ok) console.error(`Discord answered ${answer.status}`);
  };
}

connect();
```

## Show the song in OBS

Save this as `now-singing.html` and add it to OBS as a browser source with
**Local file** on. It uses the WebSocket alone, because a page on another origin
[cannot read the REST API](index.md#browser-pages-on-another-origin). It stays
empty until the next song starts.

```html
<!DOCTYPE html>
<meta charset="utf-8">
<style>
  body { margin: 24px; color: white; font: bold 40px sans-serif; text-shadow: 0 2px 6px black; }
  #singers { font-size: 28px; }
</style>
<div id="song"></div>
<div id="singers"></div>
<script>
  const show = (id, text) => { document.getElementById(id).textContent = text; };
  function connect() {
    const socket = new WebSocket("ws://localhost:8080/api/v1/ws");
    socket.onclose = () => setTimeout(connect, 5000);
    socket.onmessage = ({ data }) => {
      const message = JSON.parse(data);
      if (message.event === "karaoke.started") {
        const { song, slots } = message.sing;
        show("song", `${song.title} by ${song.artist}`);
        show("singers", slots.flatMap((slot) => slot.player?.name ?? []).join(" & "));
      } else if (message.event === "karaoke.ended") {
        show("song", "");
        show("singers", "");
      }
    };
  }
  connect();
</script>
```

## Wish for a song by title

Run `node wish.mjs sandstorm`. It takes the first song whose artist or title
matches and puts it on the wishlist. A guest may wish by default, so it needs no
login. Every run counts as a new guest, so running it twice adds two wishes.

```javascript
const API = "http://localhost:8080/api/v1";
const wanted = process.argv.slice(2).join(" ").toLowerCase();

const { songs } = await (await fetch(`${API}/songs`)).json();
const song = songs.find(({ artist, title }) =>
  `${artist} ${title}`.toLowerCase().includes(wanted));

if (!wanted || !song) throw new Error("No song matches");

const answer = await fetch(`${API}/wishlist`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ song_id: song.id }),
});
const body = await answer.json();
console.log(answer.ok
  ? `${song.title} by ${song.artist}, wishes: ${body.count}`
  : `Refused: ${JSON.stringify(body.detail)}`);
```

## Export a party's scores to CSV

This writes the scores of the newest party to `party.csv`. Without a login,
Wingman shows the party only while it is still going. Past parties need an
account, because they take `stats.history`.

```javascript
import { writeFileSync } from "node:fs";

const API = "http://localhost:8080/api/v1";
const login = await fetch(`${API}/auth/login`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ username: "party-bot", password: process.env.BOT_PASSWORD }),
});
if (!login.ok) throw new Error(`Login answered ${login.status}`);
const headers = { Cookie: login.headers.getSetCookie()[0].split(";")[0] };
const get = async (path) => (await fetch(`${API}${path}`, { headers })).json();

const { sessions } = await get("/stats/sessions");
if (!sessions.length) throw new Error("No party yet");
const { scores } = await get(`/stats/sessions/${sessions[0].id}/scores`);
const rows = scores.map((score) => [
  score.sing_started_at, score.player_name, score.score,
  score.song?.artist ?? "", score.song?.title ?? "",
]);
const cell = (value) => `"${String(value).replaceAll('"', '""')}"`;
const lines = [["time", "player", "score", "artist", "title"], ...rows]
  .map((row) => row.map(cell).join(","));
writeFileSync("party.csv", lines.join("\n") + "\n");
console.log(`${scores.length} scores written to party.csv`);
```

Set the name in the script, put the password in the `BOT_PASSWORD` environment
variable, and run `node export.mjs`. The song is empty for one that has left the
library. For another party, pick it from `sessions` by its `name`.
