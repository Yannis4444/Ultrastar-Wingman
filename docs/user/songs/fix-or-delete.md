---
title: Fix a song's details or delete it
description: Correct the title, artist, language, genre, year, or edition of an Ultrastar Deluxe song in Ultrastar Wingman, or delete the song from the disk.
---

# Fix a song's details or delete it

Ultrastar Wingman corrects a song's title, artist, language, genre, year, and
edition in the song's own file, so Ultrastar Deluxe shows the change too. The
same form deletes a song from the disk.

Who can do this: helpers (the Trusted group) and administrators fix details.
Only administrators delete songs, until the host gives
[another group](../people/groups.md) that permission.
{ .who }

## Fix a song's details

1. [Open the song](song.md) and tap :wingman-pencil: **Edit details**.
2. Correct **Title**, **Artist**, **Language**, **Genre**, **Year**, or
   **Edition**. Only the title and the artist are required.
3. Tap **Save**.

![The Edit details form on I Got You Babe, with Title, Artist, Language, Genre, Year, and Edition filled in over Save and Delete song](../assets/screenshots/songs/song-edit.png){ width="320" loading=lazy }
/// caption
Wingman writes these six values into the song's file.
///

The lyrics, the timing, the audio, the video, and the cover stay as they were.
So do the song's scores, tags, favorites, wishes, playlists, and comments.

## Delete a song

!!! warning
    Deleting a song removes its whole folder from the disk: the lyrics, the
    audio, the video, and the cover. You cannot undo it.

1. Open the song and tap :wingman-pencil: **Edit details**.
2. Tap **Delete song**.
3. Read the confirmation, then tap **Delete**.

Scores stay and still count for the singers. Wishes for the song are removed.
Tags, comments, favorites, and playlist entries are hidden. They come back if
you download the same song from USDB again.

A song whose folder is no longer one of your song folders, or is on a drive that
is not connected, only leaves the list. Its files stay on the disk. It comes back
with its scores and wishes when Wingman finds
[its folder](../start/ultrastar-deluxe.md#your-song-folder) again.

## When Wingman refuses

When you see one of these messages, Wingman did not finish the edit or the
deletion.

| Message | What to do |
|---|---|
| *This song's file changed while the editor was open.* | Close the song and open it again to see what the file says now |
| *Its file is still open.* | Close Ultrastar Deluxe, or wait for the song to end, and save again |
| *Its files are still open.* | Close Ultrastar Deluxe and every other program that uses them, then delete the song again. Some of its files may already be gone |
| *This file cannot spell one of those values* | Convert the song's `.txt` file to UTF-8, or use other letters |
| *Wingman cannot write this file back without garbling the rest of it.* | Convert the song's `.txt` file to UTF-8, or download the song again |
| *The song's file is not there any more.* | Tap :wingman-refresh: **Rescan** on the **Songs** tab |
| *That song is playing right now.* | Stop the song first |
| *This song's folder holds your whole song library* | Move the song's files into a folder of their own, then rescan |
| *This song's folder holds other songs too* | Move the other songs out of the folder first |
