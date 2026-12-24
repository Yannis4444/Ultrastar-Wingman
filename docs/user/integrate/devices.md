---
title: "Player selector devices: the device protocol"
description: Build your own karaoke player selector for Ultrastar Wingman. The device token, the JSON report over HTTP, the LED answer and the serial console.
---

# Player selector devices: the device protocol

A player selector device tells Ultrastar Wingman over HTTP which cards lie on
its readers and how often each button was pressed. Wingman turns that into the
singers of the next song. The device holds no players, no slot colors, and no
song. Send the same report to build your own device, or to bridge one you
already have.

## Get a token

`POST /api/v1/devices` with a `name` creates a device and answers with its
bearer token, `wd_` and 40 hex characters. The call takes the `devices.manage`
capability, which administrators hold by default. See
[Authenticate a script](authentication.md) for the session cookie.

That answer is the only time the token is readable, and the setup wizard in the
app never shows it. If you lose the token, `POST /api/v1/devices/{id}/token`
mints another one and the old one stops working.

The token stands for the device, not for an account. It opens the report
endpoint and the firmware files, and nothing else.

!!! example "Create a device and send its first report"
    One reader with a card on it, one button. `wingman.jar` holds the session of
    an administrator.

    ```bash
    curl -b wingman.jar -X POST http://localhost:8080/api/v1/devices \
      -H "Content-Type: application/json" \
      -d '{"name": "My bridge"}'

    curl -X POST http://localhost:8080/api/v1/devices/report \
      -H "Content-Type: application/json" \
      -H "Authorization: Bearer <the token>" \
      -d '{"protocol": 1, "firmware": "1.0.0", "uptime_s": 12, "rssi": -55, "readers": [{"index": 0, "state": "wired", "version": "92", "uid": "A1B2C3D4"}], "buttons": [{"index": 0, "presses": 0}]}'
    ```

    The device then stands on **User** > **Player selector**. Open it there to
    give its readers and buttons something to do.

## Send a report

`POST` the whole state to `/api/v1/devices/report`, with the token in an
`Authorization: Bearer` header:

```json
{
  "protocol": 1, "firmware": "0.1.0", "uptime_s": 1234, "rssi": -61,
  "readers": [
    {"index": 0, "state": "wired", "version": "92", "uid": "A1B2C3D4"},
    {"index": 1, "state": "wired", "version": "92", "uid": null},
    {"index": 2, "state": "fault", "version": "3a", "uid": null},
    {"index": 3, "state": "none", "version": "00", "uid": null}
  ],
  "buttons": [{"index": 0, "presses": 3}, {"index": 1, "presses": 0}]
}
```

| Field | Holds |
|---|---|
| `protocol` | The version of this format, `1` |
| `firmware` | Your own version string, up to 32 characters |
| `uptime_s` | Seconds since the device started |
| `rssi` | Wi-Fi signal in dBm |
| `readers[].index` | The reader position, from 0 to 15. Reader 1 in the app is `index` 0 |
| `readers[].state` | `wired`, `none` when nothing answers there, or `fault` when the answer is unreadable. Only a `wired` reader can be mapped |
| `readers[].version` | The reader chip's version byte, two lowercase hex characters |
| `readers[].uid` | The card on the reader, 8 to 20 uppercase hex characters, or `null` |
| `buttons[].index` | The button position, from 0 to 15 |
| `buttons[].presses` | Presses since the device started |

List each position once. The bundled firmware always sends six readers and four
buttons, wired or not.

Send a report as soon as a card or a counter changes, and at the latest after
the `interval_s` of the last answer. Wingman calls a device offline when its last
report is more than 15 seconds old.

A report is a snapshot, so never queue or replay one. If a request fails, send
the current state next time.

!!! warning
    Never reset `presses` to 0 between presses. Wingman acts only when the
    number grows. It reads a smaller number as a restart and takes it as the new
    starting point. The first report after Wingman starts also only sets the
    starting point.

## Read the answer

| Status | Body | Means |
|---|---|---|
| `200` | The answer below | Taken |
| `401` | `{"detail": "unknown_device"}` | The token is wrong, or the device was deleted |
| `422` | The fields that are wrong | The body is not a valid report |
| `426` | `{"detail": "protocol_unsupported", "supported": 1}` | Wingman speaks another version of this format. The device is listed as needing an update |

```json
{
  "ok": true, "protocol": 1, "interval_s": 1,
  "leds": [
    {"index": 0, "rgb": "048bb9", "mode": "on"},
    {"index": 1, "rgb": "d00000", "mode": "dim"}
  ],
  "update": {"file": "wingman-esp32-ota.bin", "version": "0.3.0"}
}
```

| Field | Holds |
|---|---|
| `interval_s` | The seconds until Wingman wants the next report: `1` while singers are being picked, otherwise `5` |
| `leds` | What each light shows until the next answer, one entry per reader in the report |
| `update` | Firmware to fetch, or `null` |

Ignore the fields you have no hardware for.

### The lights

`rgb` is six lowercase hex digits without a `#`. `mode` is `off`, `dim`, `on`,
`blink`, or `pulse`. The first row that matches a reader wins:

| Reader state | Color | Mode |
|---|---|---|
| Not `wired`, or mapped to nothing | `000000` | `off` |
| Any reader, while a song plays | Any | `off` |
| Slot reader, while the song is about to start by itself | The slot's color | `pulse` |
| Slot reader, empty | The slot's color | `dim` |
| Slot reader, with a card somebody holds | The slot's color | `on` |
| Slot reader, with a card nobody holds | The slot's color | `blink` |
| Everybody in turn, while singers are being picked | `ffffff` | `pulse` |
| Everybody in turn, otherwise | `ffffff` | `dim` |

Turn off every light the list leaves out.

### The firmware update

Wingman offers its bundled ESP32 firmware after somebody clicks **Update over
Wi-Fi** on the device's page. Ignore the offer on other hardware.

1. Fetch `GET /api/v1/devices/firmware/{file}` with the device's bearer token.
2. Flash the image and restart.
3. Report the new `version` as `firmware`. That ends the offer.

An offer expires after 10 minutes. Wait that long before you retry a failed
flash.

## Cards

A card is linked to a player, not to a device. The first three routes need a
logged-in account and no capability. They take a session cookie, not a device
token.

| Route | Does |
|---|---|
| `GET /api/v1/devices/cards/unknown` | Lists the cards on the readers that belong to nobody: `{"uids": ["A1B2C3D4"]}` |
| `GET /api/v1/devices/cards/mine` | Lists your own cards. `on_reader` says whether one lies on a reader now |
| `POST /api/v1/devices/cards/{uid}/claim` | Makes a card yours. Somebody else's is `409` with `card_taken` |
| `PUT /api/v1/devices/cards/{uid}` | Gives a card to the `player_id` in the body. Takes `devices.manage` |
| `DELETE /api/v1/devices/cards/{uid}` | Forgets a card: your own, or any card with `devices.manage` |

A card that is claimed or assigned while it lies on a slot puts its player on
that slot at once.

## The serial console

The setup wizard configures the bundled firmware over USB, through Web Serial. You
need this only to write your own flasher or configuration tool.

??? note "Serial console reference"
    The console speaks one JSON object per line at 115200 baud, in both
    directions. A line to the device may hold up to 511 characters.

    The device sends `hello` when it starts. Opening the port can reset the
    board, so send `hello` once a second for up to 10 seconds before you give
    up.

    | Line in | Line out |
    |---|---|
    | `{"cmd":"hello"}` | `{"type":"hello","firmware":"0.1.0","protocol":1,"chip":"ESP32","mac":"…","configured":false,"build":"…"}` |
    | `{"cmd":"scan"}` | `{"type":"networks","networks":[{"ssid":"…","rssi":-50,"secure":true}]}` |
    | `{"cmd":"configure","ssid":"…","password":"…","server_url":"http://192.168.0.5:8080","token":"wd_…"}` | `{"type":"ok"}`, then the device connects |
    | `{"cmd":"status"}` | A `status` line with the state of the Wi-Fi |

    `configure` needs all four fields. Only `password` may be empty, for an open
    network.

    The device also sends `{"type":"status","state":"…"}` on its own:

    | State | Extra field |
    |---|---|
    | `wifi_connecting` | None |
    | `wifi_connected` | `ip` |
    | `wifi_failed` | `reason`: `auth_failed`, `not_found`, `not_configured`, or `reason_` and a number |
    | `server_ok`, `server_failed` | `http`, the status of the last report. Zero or less means no answer |
    | `updating` | `version` |
    | `update_failed` | `error` |

    A line it refuses is answered with `{"type":"error","error":"…"}`. The error
    is `bad_json`, `bad_command`, `unknown_command`, `missing_field`,
    `empty_field`, `store_failed`, or `line_too_long`.
