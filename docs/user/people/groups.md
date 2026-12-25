---
title: Groups and permissions for a karaoke party
description: Groups decide what each person may do in Ultrastar Wingman. Give guests, accounts, and helpers their rights, or make a group of your own.
---

# Groups and permissions for a karaoke party

A group in Ultrastar Wingman is a set of rights, and it decides what the people
in it may do. Phones without an account are in **Guest**, and every account is in
**User**. An account can be in more groups on top, and each one adds its rights.

Who can do this: administrators.
{ .who }

## The groups Wingman starts with

| Group | Who is in it | What it is for |
|---|---|---|
| **Guest** | Everybody without an account | Taking part: browse songs, download new ones from USDB, wish, sing, and see tonight's scores |
| **User** | Every account | Taking part under a name: the same, plus playlists, comments, past parties, the background music, and stopping a song |
| **Trusted** | The helpers you put in it | Helping you run the evening: rescan and correct songs, look after players, tags, and wishes, and choose the background music |
| **Admin** | The first account ever created, and whoever an administrator adds | Running Wingman: every right, always. That includes the settings, the groups, backups, deleting songs, and correcting scores |

Two rules protect the host, whatever you tick:

- Only an administrator changes who is in **Admin**.
- Nobody hands out a right they do not hold themselves. Administrators hold
  every right, so this binds helpers alone.

For the exact rights of a group, open **User** > **Permissions** and tap the
group. Guest, User, and Admin keep their names and cannot be deleted. Trusted is
an ordinary group that you may rename, change, or delete.

![The Permissions page with Guest, User, DJs, Trusted, and Admin, each with a line saying who is in it and how many rights it adds](../assets/screenshots/people/groups.png){ width="320" loading=lazy }
/// caption
A group of your own counts only the rights it adds to User's.
///

## Make a group

1. Open **User** > **Permissions**.
2. Tap :wingman-plus: **New group**.
3. Type a **Name** of up to 32 characters.
4. Tick the rights the group adds.
5. Tap **Save**.

!!! example "Friends who look after the music"
    Make a group called *DJs* and tick **Manage** under **Music** and under
    **Wishlist**. Put two friends in it. They choose the background music and
    tidy the wishlist during the party, and get none of Trusted's other rights.

## Put somebody in a group

Only accounts can be in a group. A guest has to register first.

1. Open **User** > **Players & accounts**.
2. On the account's row, tap the button that names its groups. It says **User**
   when the account is in no other.
3. Tap a group to add the account to it. Tap it again to take the account out.

Every tap applies at once, on that person's phone too.

## Change what a group may do

1. Open **User** > **Permissions** and tap the group.
2. Tick or untick rights. In a group of your own, a ticked box you cannot change
   is a right every account already has through User.
3. Tap **Save**.

![The group editor for DJs, with its name over the achievements and comments rights, and Write ticked and grayed out because every account already holds it](../assets/screenshots/people/group-editor.png){ width="320" loading=lazy }
/// caption
Each right says in one line what it allows.
///

Guest and User are separate. To give a right to everybody, tick it in both. To
keep something for people with an account, tick it in User alone.

!!! warning
    A right ticked under **Guest** goes to every phone in the room. Keep
    managing accounts, editing groups, and backups out of Guest and User. A
    [backup](../settings/backup.md) holds passwords, and a restore replaces every
    account and group.

## Let only helpers download songs

Everybody may search USDB and download songs from the start. If the song list
grows faster than you like, take the right away:

1. Open **User** > **Permissions** and tap **Guest**.
2. Untick **Search** under **USDB**, and **View** and **Manage** under
   **Downloads**.
3. Tap **Save**, and do the same in **User**.

**Trusted** keeps the rights.

## Delete a group

1. Open the group.
2. Tap **Delete group**, then **Delete**.

Its members keep their accounts and lose the rights the group gave them. The
group also disappears from every [tag](../tags/index.md) that named it.

??? note "Less common cases"
    - **Guests cannot download songs.** Their group lacks the rights. Tick
      **Search** under **USDB**, and **View** and **Manage** under
      **Downloads**, in **Guest** and in **User**.
    - **A helper who may manage accounts or groups** can always take a right
      away, except from Admin. Only an administrator can delete an
      administrator's account.
    - **The last administrator** cannot leave Admin. Add somebody else first.
    - **Moderate** under **Playlists** needs **Manage** as well. It reaches
      shared playlists, never a private one.
    - **Your own things need no right.** Everybody may change their own picture,
      keep favorites, and delete their own comments.
    - **The host screen's browser** counts as an administrator without an
      account.
