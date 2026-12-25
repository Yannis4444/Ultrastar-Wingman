---
icon: wingman/comment
title: "Ultrastar Wingman FAQ: frequently asked questions"
description: Answers about Ultrastar Wingman, from phones and accounts to USDB songs, microphones, duets, scores, Windows, and your existing Ultrastar Deluxe.
---

# Ultrastar Wingman FAQ: frequently asked questions

Short answers about Ultrastar Wingman, the companion app for the karaoke game
Ultrastar Deluxe.

## What is Ultrastar Wingman?

Ultrastar Wingman is a free companion app for Ultrastar Deluxe (USDX), the
karaoke game for PC. Guests use their phones to search songs, make wishes, and
pick who sings. Wingman starts the song in Ultrastar Deluxe, keeps the scores,
and shows a host screen on the TV. See the [Quick start](../start/index.md).

## How do guests pick songs in Ultrastar Deluxe from their phone?

They scan the QR code on the TV. Wingman opens in the phone's browser, where
they search the song list, open a song, tap **Sing**, and pick the singers.
Ultrastar Deluxe then starts that song on the TV. See
[Connect phones to the karaoke party](../start/join.md).

## Do guests need an app or an account?

No. Wingman runs in the browser of any phone, and guests can search, wish, and
start songs without an account. An account adds favorites, playlists, comments,
and a page with your own scores. See
[What a guest may do](../start/join.md#what-a-guest-may-do).

## Is Ultrastar Wingman free?

Yes. Wingman is free and open source under the GNU General Public License v3.
The setup with Ultrastar Deluxe carries that program under its own license.

## Does it replace Ultrastar Deluxe?

No. Ultrastar Deluxe still shows the lyrics, listens to the microphones, and
scores the singing. Wingman adds everything around it: the phones, the
wishlist, song downloads, party scores, and the host screen.

## Does it work with my existing Ultrastar Deluxe?

Yes, from version 2026.12.1 on. An older Ultrastar Deluxe opens its menu and
plays nothing, because it cannot start a song from outside. If you have no
Ultrastar Deluxe yet, take the setup that includes it. See
[Use your own Ultrastar Deluxe](../start/ultrastar-deluxe.md).

## Can I keep the songs I already have?

Yes. Point the **Songs folder** setting at your song folder, or add it to
**Other song folders**. Wingman reads the same song folders as Ultrastar
Deluxe, on any drive and at any depth. See
[Your song folder](../start/ultrastar-deluxe.md#your-song-folder).

## Does Ultrastar Wingman include songs?

No. The song list is empty after the installation. Copy in songs you have, or
download some from USDB inside Wingman. See
[Download songs for Ultrastar Deluxe](../songs/download.md).

## What is USDB, and do I need an account?

USDB is the community database of Ultrastar songs at usdb.animux.de. You need a
free account there to search and download through Wingman. One account is enough
for the whole party. See
[Connect your USDB account](../songs/download.md#connect-your-usdb-account).

## Is downloading songs legal?

Wingman downloads what USDB lists with your own USDB account, and which songs
you may download or perform in public depends on the rights where you live.

## Does it run on Mac or Linux?

Not officially. The download is for 64-bit Windows 10 and 11 (x64), on the PC
that runs Ultrastar Deluxe. See
[Install Ultrastar Wingman on Windows](../start/install.md).

Wingman can also be run from source on macOS and Linux, with your own Ultrastar
Deluxe. That has been tried on a Mac. To run it from source, follow the
[repository README](https://github.com/Yannis4444/Ultrastar-Wingman#run-it-from-source).

Phones, tablets, and other computers of any kind can join in their browser.

## Why does Windows warn about the installer?

Because the setup is unsigned, and Windows warns about programs it does not
know. Download it only from the
[releases page](https://github.com/Yannis4444/Ultrastar-Wingman/releases). Then
click **More info** and **Run anyway**.

## Do the phones have to be on the same Wi-Fi?

Yes. The phones reach the karaoke PC over your local network, so mobile data
does not work. Guest networks often block it too. See
[Phones cannot open Wingman](index.md#phones-cannot-open-wingman).

## Does it work without internet?

Yes, once it is installed and has songs. Singing, wishes, and scores run on the
karaoke PC and your local network. USDB downloads, the update check, and a login
through an online provider need the internet.

## Is the wishlist a queue?

No. The wishlist collects song requests, and no song starts by itself when the
last one ends. Somebody picks the next song on a phone, spins
[the reel](../party/reel.md), or uses the
[player selector](../selector/index.md). A song leaves the wishlist when it
starts. See [Request a song with the wishlist](../party/wishlist.md).

## How many people can sing at once?

Up to six. Wingman starts with four microphone colors, and the host can set 1,
2, 3, 4, or 6 with **Singers at once** in the **Karaoke** group of the
[settings](../settings/index.md). Each singer needs a microphone.

## How do we sing a duet?

Open a song that was made as a duet, tap **Sing**, and pick two singers before
you tap **Play**. Every slot shows which of the two parts it sings, so put each
singer on the slot with their part. See
[Sing a duet](../party/sing.md#sing-a-duet).

## Why is my name not in the singer list?

Nobody has added it yet, and guests cannot add names themselves. Ask the host or
a helper to type yours into **New player**, or create an account, which adds you
by itself. If your name was there before, somebody may have hidden it. Logging
in to your account brings it back. See
[Take somebody out of the picker](../people/players.md#take-somebody-out-of-the-picker).

## I sang as a guest. How do I keep my scores?

Create an account under the name you sang as. That player becomes yours,
with every score on it. Capital letters make no difference. See
[Keep the scores you sang as a guest](../people/index.md#keep-the-scores-you-sang-as-a-guest).

## Why is there no score for my song?

Most likely the song was stopped. Ultrastar Deluxe scores only a song sung to
the end. Wingman reads the score when Ultrastar Deluxe closes, so an open
Ultrastar Deluxe holds it back too. See
[The scores did not arrive](ultrastar-deluxe.md#the-scores-did-not-arrive).

## Is this the same project as the older ultrastar-wingman?

No, it is the successor. Ultrastar Wingman 2 was rewritten from the ground up,
with the older project as inspiration for how it looks and works.
