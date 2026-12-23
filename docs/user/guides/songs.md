---
title: Where to get songs for Ultrastar Deluxe
description: Songs for Ultrastar Deluxe come from folders you already have, from USDB at usdb.animux.de, or from the project's own freely licensed collection.
---

# Where to get songs for Ultrastar Deluxe

Songs for Ultrastar Deluxe (USDX) come from three places: folders you already
have, the community database USDB at usdb.animux.de, and the freely licensed
collection of the Ultrastar Deluxe project. Ultrastar Wingman, a free companion
app for Windows, reads all of them and downloads from USDB for you.

Wingman itself includes no songs, and its song list starts out empty.

## What is an Ultrastar Deluxe song?

A song is a folder on your disk. It holds:

| File | What it is for |
|---|---|
| A `.txt` file | The title, the artist, the lyrics, and the notes to sing |
| An audio file | The music |
| A cover picture (optional) | What the song list shows |
| A video (optional) | What plays behind the lyrics |

The text file names the other files. A text file on its own has no music, so
there is nothing to sing to. The headers Wingman reads are listed in
[Song txt headers Wingman reads](../integrate/files.md#song-txt-headers-wingman-reads).

## Can I use the songs I already have?

Yes. Wingman reads the same song folders as Ultrastar Deluxe, on any drive.

- **You installed the setup with Ultrastar Deluxe.** Open **Ultrastar Wingman
  songs** from the Start menu and copy the folders in. Then rescan on the
  **Songs** tab.
- **Your songs live somewhere else.** Point Wingman at that folder. See
  [Your song folder](../start/ultrastar-deluxe.md#your-song-folder).

## How do I download songs from USDB?

USDB is a community database of Ultrastar songs. You need an account there, and
it is free.

What USDB holds is the text file with lyrics and notes, not the music. Wingman
searches USDB from your browser and builds the whole folder for you:

1. It fetches the text file and the cover from USDB.
2. It downloads the YouTube video the entry names, with the open-source tool
   yt-dlp.
3. It makes the audio file from that video.

The song then appears in the song list by itself. See
[Download songs for Ultrastar Deluxe](../songs/download.md).

![Search results for Queen on the USDB page in Wingman, each with a cover, a star rating, and a download mark](../assets/screenshots/songs/usdb-search.png){ width="320" loading=lazy }
/// caption
A USDB search in Wingman. A check marks a song you already have.
///

Not every song works. An entry that names no YouTube video cannot be downloaded,
and a video can be private or gone. See
[USDB and YouTube download problems](../help/downloads.md).

## Are there free songs for Ultrastar Deluxe?

Yes. The Ultrastar Deluxe project publishes a collection of freely licensed songs
at [github.com/UltraStar-Deluxe/songs](https://github.com/UltraStar-Deluxe/songs).
Wingman does not download them for you. Copy their folders into your song folder,
then rescan.

## Is it legal to download songs?

Which songs you may download or perform in public depends on the rights where you
live.

## Next steps

- [Quick start](../start/index.md): install Wingman and sing the first song.
- [Download songs for Ultrastar Deluxe](../songs/download.md): connect USDB and
  search.
- [Find a song](../songs/index.md): search, sort, and filter what you have.
