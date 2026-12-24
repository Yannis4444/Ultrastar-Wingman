---
title: Cards, players and selector settings
description: Link RFID cards to singers on the Ultrastar Wingman player selector, claim your own card, and set what the start and cancel buttons on the box do.
---

# Cards, players and selector settings

An RFID card on the player selector stands for one singer. You tell Ultrastar
Wingman once whose card it is, and from then on the card picks that singer for
the next song.

Who can do this: administrators. Anybody with an account can claim their own
card.
{ .who }

## Give a card to a singer

1. Put the card on a reader of the box.
2. Open **User** > **Player selector**.
3. Under **On the readers now**, tap the card. A card nobody holds reads
   **Unknown card**.
4. Tap the singer.

![The player selector page, with one named card and one Unknown card under the On the readers now heading](../assets/screenshots/selector/selector-admin.png){ width="320" loading=lazy }
/// caption
Two cards are lying on the box. Wingman knows one of them.
///

The singer needs no account and may have several cards. Each card belongs to one
singer.

To hand a card to somebody else, tap it under **On the readers now** again. To
take it back, tap :wingman-close: **Forget card** under **All cards**. The
singer keeps their scores.

## Claim your own card

If you have an account, you can take a free card without asking the host.

1. Put the card on a reader of the box.
2. Open the **User** tab on your phone and find the card's number under **My
   cards**.
3. Tap **This is mine**.

If somebody else already holds the card, an administrator has to move it. To
give up a card of your own, tap :wingman-close: **Forget card** beside it.

## When a card is unknown

An unknown card takes a slot, but no singer. The slot reads *Unknown card*, and
the song does not start on its own.

Give the card to a singer or claim it while it lies there. The slot fills with
that singer at once.

While a card lies on a slot's reader, nobody can change that slot from a phone.
Lift the card to free it.

## Selector settings

All of them are on **User** > **Player selector**.

| Setting | What it does | Default |
|---|---|---|
| **Start the song on its own** | Starts the song without a button once every slot holds a singer Wingman knows | Off |
| **Delay before the song starts** | How long that start waits, 0 to 30 seconds. Lifting a card stops the countdown | 3 |
| **Scanning a card again removes the singer** | On a reader set to **Everybody in turn**, a second scan takes the singer off their slot. When off, a second scan does nothing | On |
| **Time before an idle selection closes** | How long an untouched player selection stays open, 30 to 900 seconds | 120 |
| **When the start button is pressed with nothing open** | What **Start the song** does while nobody is picking singers: **Nothing happens**, **Start the most wished song**, or **Start a random song** | **Nothing happens** |
| **Pick the random song from** | What a random song comes from: **All songs**, **Wishlist**, **Wishlist (weighted)**, or **A playlist**. Shown for **Start a random song** | **All songs** |
| **Playlist to pick from** | The playlist for that. If it is empty or deleted, Wingman picks from all songs. Shown for **A playlist** | Empty |
| **When the cancel button is pressed with nothing open** | What **Cancel the selection** does while nobody is picking singers: **Skip to the next background song** or **Nothing happens** | **Skip to the next background song** |

## Start a song from the box

The start button can pick the song too, so nobody needs a phone:

- **Start the most wished song** starts the top of the wishlist at once. The
  singers are the cards on the colored readers. With no card there, nothing
  happens.
- **Start a random song** spins [the reel](../party/reel.md) on the TV. Press
  again to stop it early. Once it has landed, a press starts the song if a
  singer is on a slot, and spins again if not.

??? note "Less common cases"
    - The box never picks a song that a tag hides from guests.
    - After a random spin, **Start the song on its own** begins its countdown
      only when the reel has landed.
    - The cancel button skips nothing while the
      [background music](../party/music.md) is off, during a song, or in the
      pause after it. Paused music stays paused.
    - **My cards** appears while a box is online, or once you hold a card.
