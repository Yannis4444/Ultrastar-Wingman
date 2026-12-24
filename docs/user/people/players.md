---
title: Manage players, avatars and passwords
description: Add singers to Ultrastar Wingman, change their pictures, hide who went home, delete players or accounts, and help with a forgotten password.
---

# Manage players, avatars and passwords

Ultrastar Wingman keeps everybody who sings under **User** > **Players &
accounts**. Add a singer there, give them a picture, hide them when they go home,
or help them back in after a forgotten password.

Who can do this: helpers (the Trusted group) and administrators. Deleting an
account takes an administrator.
{ .who }

![The Players and accounts page with Bender, Fry, and Leela under Accounts, each with their groups beside the name, the guests under that, and Scruffy's row grayed out](../assets/screenshots/people/people-admin.png){ width="320" loading=lazy }
/// caption
**Accounts** log in. **Guests** only sing, until somebody registers that name.
///

To change what an account may do, see
[Put somebody in a group](groups.md#put-somebody-in-a-group).

## Add a player

1. Open **User** > **Players & accounts**.
2. Type the name into **New player**.
3. Tap **Add**.

A name has 1 to 32 characters, and two players cannot share one. Capitals make
no difference, except on letters such as Ä and É. During the party, the same box
in the singer picker adds a player without leaving the song. See
[Start a song from your phone](../party/sing.md).

## Change a picture

The picture shows up in the singer picker and in Ultrastar Deluxe while the
player sings.

1. Tap the picture on the player's row.
2. Choose a jpeg, png, or webp file of at most 5 MB.

The new picture replaces the old one at once. Everybody can change their own
picture on the **User** tab.

## Take somebody out of the picker

Hide a singer who went home, so the singer picker stays short.

1. Find their row.
2. Tap :wingman-eye: **Hide from player selection**.

Tap it again to bring them back. They also come back by themselves the next time
they log in.

Hiding also takes the wishes of their account off the wishlist and out of the
reel until they return. Their scores stay where they are.

## Forgot a password

Wingman has no password reset. Delete the account and register the same name
again. The scores and badges survive, because they belong to the player.

1. On the account's row, tap :wingman-trash: **Delete account**.
2. Confirm with **Delete**.
3. Let the singer register the same name on their own phone. See
   [Log in or register](index.md#log-in-or-register).
4. [Put the account in its groups](groups.md#put-somebody-in-a-group) again.

!!! warning
    Deleting an account deletes its wishes, favorites, comments, and playlists.
    A playlist somebody else has **Manage** access to goes to that person instead.
    The account also loses its groups, the playlists shared with it, and the tag
    rights given to it alone.

An account that logs in through [single sign-on](single-sign-on.md) has no
password in Wingman. Reset it at the provider.

## Delete a player

A player with an account is deleted in two steps, because deleting the account
keeps the player as a guest.

1. If the player has an account, tap :wingman-trash: **Delete account** on the
   row and confirm. The player moves to **Guests**.
2. Tap :wingman-trash: **Delete** on the guest's row and confirm.

You cannot undo this. Recorded scores keep the name and belong to nobody, and
the player's badges and cards are gone. Adding or registering the same name later
starts with an empty player.

??? note "Less common cases"
    - **The last administrator** cannot be deleted. Put another account in
      **Admin** first. If the only administrator forgot their password, do that
      in the host screen's browser, which holds every right.
    - **A picture is refused** although it ends in `.png` or `.jpg`. The file
      has to really be a jpeg, png, or webp picture.
    - **A picture from single sign-on** is replaced by one you upload, and later
      logins leave yours alone.
