---
title: Back up and restore Ultrastar Wingman
description: Download everything Ultrastar Wingman remembers as one file, restore it after a mistake or on another karaoke PC, and keep the file private.
---

# Back up and restore Ultrastar Wingman

Ultrastar Wingman saves everything it remembers in one `.zip` file: accounts,
players and their pictures, scores, wishes, playlists, tags, achievements,
settings, and player selectors with their cards. Restore it after a mistake, or
on another karaoke PC.

Who can do this: administrators, and the browser that shows the host screen.
{ .who }

## Download a backup

1. Open **User** > **Backup**.
2. Tap :wingman-download: **Download backup**.

The browser saves `wingman-backup-<date>.zip`. Make one before you update
Wingman, and after a party worth remembering.

!!! warning
    The file holds passwords. The ones from the settings, such as the USDB
    login, are in it in plain text. Keep it where only you can open it, and never
    send it to anybody.

Three things are not in it:

- **Your songs.** Copy your song folders yourself.
- **Ultrastar Deluxe's own files**, such as its `config.ini`.
- **Who is logged in.** Everybody logs in again after a restore.

## Restore a backup

A restore replaces everything in Wingman, also what happened since the backup.
Restore only a backup you made yourself or whose maker you trust: it brings its
own program paths and yt-dlp options.

1. Open **User** > **Backup**.
2. Tap :wingman-upload: **Choose a backup** and pick the file.
3. Tap **Restore**.
4. Close the Wingman window on the karaoke PC.
5. Start Wingman again.

The host screen opens on the PC with its rights. If it does not, open the host
link from the Wingman window. On any other browser, log in to an account from the
backup.

Nothing changes before Wingman starts again. Until then, **Cancel restore** keeps
everything as it is.

If a restore fails, Wingman keeps its data and the page says why.

## Take back a restore

Wingman keeps what a restore replaced in its
[data folder](../integrate/files.md#the-data-folder). The next restore replaces
that copy.

Taking it back loses everything done since the restore.

1. Open **User** > **Backup**. If a backup is waiting, tap **Cancel restore**.
2. Note the folder the page names, `before-restore` or `before-restore-new`.
3. Close Wingman.
4. In the data folder, delete `avatars`, `achievement_icons`,
   `last-restore.json`, and every file whose name starts with `wingman.db`.
5. Move everything from the folder you noted into the data folder.
6. Start Wingman.

## Go back to an older Wingman

An older Wingman cannot open a newer one's data.

1. Close Wingman and move everything out of its data folder.
2. Install the older version.
3. Start it and restore a backup that version made. If it has no **Backup** page,
   put your copy of the data folder back before you start it.

## Move to another karaoke PC

1. Install Wingman on the other PC and start it.
2. Copy your song folders over.
3. Restore the backup there.
4. Open **User** > **Settings** and correct what belongs to the old PC: the
   folders under **Ultrastar Deluxe** and **Songs**, **Address for phones**, and
   **yt-dlp program** and **ffmpeg program**.

Songs come back with their scores, wishes, and tags as soon as Wingman finds
their folders.

??? note "Less common cases"
    - **The backup is older than Wingman.** That works.
    - **The backup was made by a newer Wingman.** Update Wingman first.
    - **Downloads that were waiting** when you made the backup show up as failed.
      Retry the ones you still want.
    - **Player selectors** keep working on the same PC. On a PC with another
      address, [set up the box](../selector/setup.md) again.
    - **Another person** can do this if one of their
      [groups](../people/groups.md) has **Manage** under **Backup**. That right
      reaches every account, group, and password.
