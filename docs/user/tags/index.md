---
title: Tag and hide karaoke songs
description: Label songs in Ultrastar Wingman for the whole party. Hide broken files from guests, keep Christmas songs out until December, and choose filters.
icon: wingman/tag
---

# Tag and hide karaoke songs

A tag in Ultrastar Wingman is a label on a song that the whole party shares, and
it can hide the songs that carry it. Two examples:

- **Broken songs.** Put **broken** on a file that does not play. Only helpers and
  administrators can still find it, through the filter. Wingman brings this tag
  along.
- **Seasonal songs.** Put a *Christmas* tag on the songs nobody wants in July.
  They stay out of the song list until somebody asks for them.

Who can do this: helpers (the Trusted group) and administrators.
{ .who }

## Make a tag

1. Open **User** > **Tags** and tap :wingman-plus: **New tag**.
2. Type a **Name** of up to 32 characters.
3. Pick an **Icon** and a **Color**.
4. Turn on the options you want:
    - **Show in song list** puts the icon on every song with the tag.
    - **Hide songs by default** keeps the songs out of the song list and the
      reel until somebody turns the tag on in the filter.
5. Under **Permissions**, tick who the tag is for.
6. Tap **Save**.

A new tag starts open: everybody sees it and its songs, and Trusted may put it on
a song.

## Who sees a tag and its songs

Each group has three boxes under **Permissions**.

| Right | What it allows |
|---|---|
| **See tag** | Know that the tag exists, filter on it, and see it on a song |
| **See songs** | See the songs that carry the tag. Without it, they are gone from the list, the search, the reel, and every playlist |
| **Tag songs** | Put the tag on a song and take it off. Needs **See tag** too |

![The tag editor's Permissions rows for Guest, User, DJs, and Trusted with the three rights as columns, and a Specific people row giving Fry all three rights](../assets/screenshots/tags/tag-editor.png){ width="320" loading=lazy }
/// caption
Fry may tag songs here, although no group of his may.
///

A right you tick for **User** holds for every account, whatever other groups it
is in. To give a right to one account alone, search for it under **Specific
people**. Administrators always see every tag and every song.

!!! example "Hide a tag's songs, softly or for good"
    For *Christmas*, turn on **Hide songs by default** and leave the boxes as
    they are. Everybody can bring the songs back with the filter.

    To hide songs for good, untick **See songs** for **Guest** and **User**.
    Then tick it for **Trusted**, so your helpers still find them.

## Put a tag on a song

1. Open a song and tap :wingman-tag: **Tags**.
2. Tap a tag with :wingman-plus: to put it on. Tap one with :wingman-check: to
   take it off.

You can set a tag here when you hold its **Tag songs** right. See
[the song's page](../songs/song.md).

## Change or delete a tag

Tap a tag on **User** > **Tags** to edit it. **Delete tag** takes it off every
song. The songs stay in the library. The ones it hid are visible to everybody
again, unless another tag hides them.

## Built-in marks and filters

Under **Built-in** on the same page are eight labels Wingman sets by itself, from
your own activity and from what the song files say.

| Built-in | Which songs | What you can set |
|---|---|---|
| :wingman-heart: **Favorites** | The songs you marked as favorites | Color, Show in song list |
| :wingman-mic: **Sung** | The songs you have a score on | Color, Show in song list |
| :wingman-users: **Duet** | Written for two singers | Color, Show in song list, Show in filter |
| :wingman-video: **Video** | The song folder holds a video | Color, Show in song list, Show in filter |
| :wingman-music: **Genre** | By the genre in the song file | Show in filter |
| :wingman-flag: **Language** | By the language in the song file | Show in filter |
| :wingman-disc: **Edition** | By the edition, such as a SingStar set | Show in filter |
| :wingman-calendar: **Decade** | By the year. 1985 is the **1980s** | Show in filter |

**Color** and **Show in song list** decide how the mark looks on a song and
whether it is there at all. **Show in filter** decides whether the **Filter**
panel offers it. Tap a row to change its options, and the change applies to
everybody.

To use them, see [Filter the song list](../songs/index.md#filter).
