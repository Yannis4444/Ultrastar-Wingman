---
title: "Build the RFID box: parts and wiring"
description: Wire up to six RC522 RFID readers, four buttons and a NeoPixel strip to one ESP32. Parts list, full pin table, and the RC522 clones to avoid.
---

# Build the RFID box: parts and wiring

The player selector is one ESP32 board with up to six RC522 RFID readers on a
shared SPI bus, plus optional buttons and lights. The firmware
comes with Ultrastar Wingman, and you flash it from the browser afterward.

## Before you buy readers

!!! warning
    Cheap RC522 clones can fail as soon as two or more share a board. They hold
    the shared MISO line while another reader is being read, so readers that
    work alone answer with garbage together.

For a box with several readers, do one of these:

- Buy modules whose chip reports version 0x91 or 0x92 (the `VersionReg` byte).
- Add a 74HC125 buffer chip to each reader's MISO line.

A box with a single reader does not have this problem.

## What you need

- One ESP32 DevKitC board with an ESP32-WROOM-32, 30 or 38 pins. Do not take a
  WROVER board: two of the reader pins are not free on it.
- One to six RC522 reader modules.
- One MIFARE Classic card or fob per singer. The card and the fob in an RC522
  kit are the right kind. A phone cannot stand in for a card.
- A 5 V power supply of at least 1 A.
- Jumper wires, and something to mount it all on.
- Optional: up to four push buttons.
- Optional: a WS2812 light strip, sold as NeoPixel, with one light per reader.

## Pick a layout

You choose the layout during setup, and the wiring is the same for both.

| Layout | Readers | How singers use it |
|---|---|---|
| One reader per slot | One per microphone | Each reader has a microphone color. The card lying on it is that singer |
| Everybody in turn | One | Each scan fills the next free slot |

## Wire it

The pins are fixed, so one firmware fits every build. Wire as many readers and
buttons as you want, starting at number 1.

!!! warning
    Putting 5 V on a reader's power pin destroys the module. An RC522 runs on
    3.3 V. The 5 V from your supply goes to VIN on the board, and to the light
    strip if you have one.

1. Connect SCK, MISO, and MOSI of every reader to GPIO 18, 19, and 23.
2. Connect each reader's SDA pin to its own pin from the table.
3. Connect 3.3 V and GND of every reader to 3.3 V and GND on the board.
4. Connect every reader's RST pin to 3.3 V, and leave IRQ unconnected.
5. Wire each button between its own pin and GND.
6. Feed 5 V into VIN, and the supply's GND into GND.
7. Write its number on each reader before you close the case. You map the
   readers by number later.

| Signal | Board pin | Note |
|---|---|---|
| SCK, on every reader | GPIO 18 | All readers share these three lines |
| MISO, on every reader | GPIO 19 | |
| MOSI, on every reader | GPIO 23 | |
| SDA, reader 1 | GPIO 5 | The SDA pin gives a reader its number |
| SDA, reader 2 | GPIO 17 | |
| SDA, reader 3 | GPIO 16 | |
| SDA, reader 4 | GPIO 4 | |
| SDA, reader 5 | GPIO 21 | |
| SDA, reader 6 | GPIO 22 | |
| RST, on every reader | 3.3 V | Needs no pin of its own |
| IRQ, on every reader | Not connected | |
| 3.3 V and GND, on every reader | 3.3 V and GND | Never 5 V |
| Button 1 | GPIO 32 | The other leg of every button goes to GND |
| Button 2 | GPIO 33 | |
| Button 3 | GPIO 25 | |
| Button 4 | GPIO 26 | |
| Light strip, data | GPIO 13 | Optional |
| Power | VIN and GND | 5 V from the supply |

Give the box its own supply rather than a laptop's USB port. A board that resets
when a card lands on a reader is short of power.

## Add lights

Connect the strip's data pin to GPIO 13,
and its 5 V and ground to the same supply and ground as the board. Light 1
belongs to reader 1, light 2 to reader 2, and so on.

| The light | Means |
|---|---|
| A slot color, dim | Nothing is on that slot's reader |
| A slot color, steady | A card Wingman knows is on it |
| A slot color, blinking | A card nobody has claimed is on it |
| Every slot color, pulsing | The song is about to start by itself |
| White, dim | The reader everybody scans in turn is waiting |
| White, pulsing | Singers are being picked. Scan now |
| Off | The reader is not mapped, or a song is playing |

## If the readers misbehave

| What you see | Cause | Fix |
|---|---|---|
| Setup says a reader answers with garbage | A clone that holds the MISO line, or a loose wire | Check the wiring, then see [Before you buy readers](#before-you-buy-readers) |
| Setup says a reader is not wired | Nothing answers on its SDA pin | Compare its wires with the table, then restart the board |
| A reader does not recognize a card | Two cards on one reader drown each other out | Put one card on each reader |
| Two cards pick the same singer | Cheap batches sometimes repeat a card number | Replace one of the two cards |

Next, [set up the player selector](setup.md) in the browser.
