---
template: home.html
title: "Ultrastar Wingman: Ultrastar Deluxe karaoke from any phone"
description: "Free companion app for Ultrastar Deluxe. Guests scan a QR code, search songs, add wishes, and start singing from their phone. Scores included. For Windows."
schema: home
search:
  exclude: true
# The questions of the landing page. home.html prints them and partials/seo.html
# turns the same text into the FAQPage data, so the two cannot drift. `answer` is
# plain text. `links` follow it on the page only.
faq:
  - question: Do guests need an app or an account?
    answer: No. Guests scan the QR code on the TV, and Wingman opens in their phone's browser. They can search songs, add wishes, and start singing without an account.
    links:
      - text: What a guest may do
        href: start/join/#what-a-guest-may-do
  - question: Do I need Ultrastar Deluxe already?
    answer: No. The setup with Ultrastar Deluxe included installs both. If you want to use your own Ultrastar Deluxe, it has to be the compatible build, because a stock one cannot start songs from Wingman.
    links:
      - text: The compatible Ultrastar Deluxe build
        href: https://github.com/Yannis4444/USDX
      - text: Use your own Ultrastar Deluxe
        href: start/ultrastar-deluxe/
  - question: Does Wingman replace Ultrastar Deluxe?
    answer: No. Ultrastar Deluxe shows the lyrics, listens to the microphones, and scores the singing. Wingman adds the phones, the wishlist, the song downloads, the scores of every party, and the host screen on the TV.
  - question: Where do the songs come from?
    answer: From your own song folders, or from USDB, the community database of Ultrastar songs. Downloads need a free USDB account. Wingman comes without songs.
    links:
      - text: Download songs
        href: songs/download/
  - question: Is Ultrastar Wingman free?
    answer: Yes. Wingman is free and open source under the GNU General Public License v3.
    links:
      - text: Read the source on GitHub
        href: https://github.com/Yannis4444/Ultrastar-Wingman
  - question: Does it run on Mac or Linux?
    answer: The download is for Windows 10 and 11 (64-bit), on the PC that runs Ultrastar Deluxe. Any phone can join in its browser, whether it is an iPhone or an Android phone.
  - question: Do the phones have to be on the same Wi-Fi?
    answer: Yes. Phones reach the karaoke PC over your own network, so they need to be in the same Wi-Fi as the PC.
    links:
      - text: If a phone cannot open Wingman
        href: help/#phones-cannot-open-wingman
  - question: Is the wishlist a queue?
    answer: No. It is a list of wishes, and no song starts by itself. Somebody picks the next song on a phone, spins the reel, or uses the player selector.
    links:
      - text: How the wishlist works
        href: party/wishlist/
---
