---
template: home.html
title: "Ultrastar Wingman: Ultrastar Deluxe karaoke from any phone"
description: "Free companion app for the karaoke game Ultrastar Deluxe. Guests scan a QR code, pick songs, add wishes, and start singing from their phone. For Windows."
schema: home
search:
  exclude: true
# The questions of the landing page. home.html prints them and partials/seo.html
# turns the same text into the FAQPage data, so the two cannot drift. `answer` is
# plain text. `links` follow it on the page only.
faq:
  - question: Do I need Ultrastar Deluxe already?
    answer: No. The setup with Ultrastar Deluxe included installs both. If you want to use your own Ultrastar Deluxe, it has to be version 2026.12.1 or newer, because an older one cannot start songs from Wingman.
    links:
      - text: Use your own Ultrastar Deluxe
        href: start/ultrastar-deluxe/
  - question: Do I need microphones?
    answer: Yes. Ultrastar Deluxe listens to microphones that are connected to the PC, and each singer needs one. Up to six people can sing at once. The phones pick the songs, and they are not microphones.
  - question: Does it come with songs?
    answer: No. The song list is empty after the installation. Copy in the song folders you have, or download songs from USDB, the community database of Ultrastar songs. A USDB account is free.
    links:
      - text: Where to get songs
        href: guides/songs/
  - question: Do my guests have to install anything?
    answer: No. They scan the QR code on the TV, and Wingman opens in their phone's browser. They need no account either. Their phone has to be in the same Wi-Fi as the PC.
    links:
      - text: Connect phones
        href: start/join/
  - question: Why does Windows warn about the setup?
    answer: Because the setup is unsigned, and Windows warns about programs it does not know. Download it only from the releases page on GitHub. Then click More info and Run anyway.
    links:
      - text: Install Wingman
        href: start/install/
  - question: Does it run on Mac or Linux?
    answer: Not officially. The download is for 64-bit Windows 10 and 11. Wingman can also be run from source on macOS and Linux, with your own Ultrastar Deluxe. That has been tried on a Mac. Phones, tablets, and other computers of any kind can join in their browser.
    links:
      - text: Run Wingman from source
        href: https://github.com/Yannis4444/Ultrastar-Wingman#run-it-from-source
  - question: Does it work without internet?
    answer: Yes, once it is installed and has songs. Singing, wishes, and scores run on the karaoke PC and your own network. Downloading songs and the update check need the internet.
---
