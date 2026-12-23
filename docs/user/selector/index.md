---
title: "Player selector: a DIY RFID karaoke box"
description: Build an ESP32 box with RC522 RFID readers for your karaoke party. Singers put a card on a colored slot and Ultrastar Wingman picks them to sing.
icon: wingman/users
---

# Player selector: a DIY RFID karaoke box

The player selector is a box you build from an ESP32 and RFID readers: singers
put their card on it, and Ultrastar Wingman picks them for the next Ultrastar
Deluxe song. Each reader can stand for one microphone color. The box is
optional. Without it, somebody picks the singers on a phone.

![The host screen picking singers for I Got You Babe, with two of the four slots taken by the cards on the box](../assets/screenshots/selector/host-picking.png){ width="720" loading=lazy }
/// caption
The TV while the room picks singers. Two cards are down, two slots are free.
///

## How an evening runs with it

1. Somebody picks a song on their phone. The TV shows the song and one slot per
   microphone color.
2. The singers put their cards on the colored slots. Their names and pictures
   appear on the TV.
3. Somebody presses the start button on the box, and Ultrastar Deluxe starts the
   song. **Play** on the phone does the same.

The box can do more on its own. It can start the song once every slot is filled,
start the most wished song, or spin the reel, Wingman's random song picker. You
choose on [Cards, players and selector settings](cards.md).

An optional strip of lights glows in the slot colors. A steady light is a card
Wingman knows, and a blinking one is a card nobody has claimed.

## What you need

| What | Details |
|---|---|
| **Board** | One ESP32 DevKitC with an ESP32-WROOM-32 |
| **Readers** | One to six RC522 RFID modules |
| **Cards** | One MIFARE Classic card or fob per singer |
| **Power** | A 5 V supply of at least 1 A |
| **Optional** | Up to four push buttons, and a WS2812 (NeoPixel) light strip |
| **Skills** | Wiring modules to a board by a pin table. No programming |
| **Tools** | A USB cable, and a browser that supports Web Serial on the karaoke PC |

One reader is enough for a first box. Everybody scans at it in turn, and each
scan fills the next free slot.

The firmware comes with Wingman, and you flash it from the browser. After that,
the box talks to Wingman over your Wi-Fi.

## Build it in this order

1. [Build the RFID box](build.md): which RC522 modules to buy, the pin table,
   and the lights.
2. [Set up the player selector](setup.md): flash the firmware, connect the
   Wi-Fi, and map readers to microphone colors.
3. [Cards, players and selector settings](cards.md): say whose card is whose,
   and what the buttons do between songs.
