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

1. Open **User** > **Backup**.
2. Tap :wingman-upload: **Choose a backup** and pick the file.
3. Tap **Restore**.
4. Close the Wingman window on the karaoke PC.
5. Start Wingman again.

The host screen opens in the PC's browser with its rights, as on every start. On
any other browser, log in to an account from the backup.

Nothing changes before Wingman starts again. Until then, **Cancel restore** keeps
everything as it is. Afterward the page says what was restored.

If a restore fails, Wingman starts with the data it had, and the page says why.

## Take back a restore

Wingman keeps what a restore replaced in the `before-restore` folder of its
[data folder](../integrate/files.md#the-data-folder). The next restore replaces
that copy.

1. Close Wingman.
2. Open the data folder and delete `wingman.db`, `avatars`, and
   `achievement_icons`.
3. Move everything from `before-restore` into the data folder.
4. Start Wingman.

## Move to another karaoke PC

1. Install Wingman on the other PC and start it.
2. Copy your song folders over.
3. Restore the backup there.
4. Open **User** > **Settings** and correct the folders under **Ultrastar
   Deluxe** and **Songs**, because they are the ones of the old PC.

Songs come back with their scores, wishes, and tags as soon as Wingman finds
their folders.

??? note "Less common cases"
    - **The backup is older than Wingman.** That works. Wingman brings it up to
      date.
    - **The backup was made by a newer Wingman.** Wingman refuses it. Update
      Wingman first.
    - **Downloads that were waiting** when you made the backup show up as failed.
      Retry the ones you still want.
    - **Player selectors** keep working on the same PC. On a PC with another
      address, [set up the box](../selector/setup.md) again.
    - **Another person** can do this if one of their
      [groups](../people/groups.md) has **Manage** under **Backup**. That right
      reaches every account and password.
