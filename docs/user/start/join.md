---
title: Connect phones to the karaoke party
description: Guests scan the QR code on the TV and join Ultrastar Wingman in their phone's browser. They need the same Wi-Fi, but no app and no account.
---

# Connect phones to the karaoke party

Guests join Ultrastar Wingman by scanning the QR code on the TV. It opens in
their phone's browser, with no app and no account.

1. Put the [host screen](../host-screen/index.md) on the TV.
2. Connect every phone to the same Wi-Fi as the karaoke PC.
3. Scan the QR code with the phone's camera, or type the address below it into
   a browser, port included.

The first time Wingman starts, Windows asks about the firewall. Allow it, or no
phone gets through. If a phone still cannot connect, see
[Phones cannot open Wingman](../help/index.md#phones-cannot-open-wingman).

!!! warning
    The first account anybody creates becomes the administrator. Create yours
    before the guests arrive. See
    [Accounts, guests and players](../people/index.md).

## What a guest may do

| Without an account | With an account |
|---|---|
| Search the songs, and download new ones from USDB | Mark favorites |
| Add wishes to the wishlist | Make playlists |
| Start a song with any listed player | Stop a song, and control the background music |
| Open shared playlists | Write comments |
| See tonight's scores | See past parties, and a page with their own scores and badges |

A guest cannot add a name to the singer list. They create an account under
that name, or ask the host or a helper. The host can change what each
group may do. See [Groups and permissions](../people/groups.md).

## Wishes on a guest's phone

A guest's first wish stores a cookie in their browser, which lasts a year and
holds only an id. Registering or logging in on the same
browser moves the wishes to the account.

## The QR code has the wrong address

A VPN or a second network adapter can make Wingman pick the wrong address of
your PC.

1. Open **User** > **Settings**, or :wingman-gear: **Manage** > **Settings** on
   the host screen.
2. In the **Host screen** group, type the right address into **Address for
   phones**, such as
   `192.168.1.20`. Wingman adds `http://` and the port.

Behind a reverse proxy, type the whole address, such as
`https://party.example`. Empty the field to let Wingman pick again.
