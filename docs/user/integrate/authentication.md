---
title: Authenticate a script with Ultrastar Wingman
description: Many Ultrastar Wingman API calls work without a login. For the rest, a script logs in with a name and password and keeps the session cookie.
---

# Authenticate a script with Ultrastar Wingman

A script needs a login only for what a guest may not do. It logs in to Ultrastar
Wingman with a name and a password, and sends the session cookie with every
request after that. There are no API keys.

## Do you need to log in?

Without a cookie, your script is in the **Guest** group. By default that is
enough to:

- list the songs and the players (`songs.view`, `players.view`)
- start a song (`karaoke.sing`), but not stop one
- read the wishlist and add a wish (`wishlist.view`, `wishlist.add`)
- open shared playlists (`playlists.view`)
- search USDB and download songs (`usdb.search`, `downloads.view`,
  `downloads.manage`)
- read the scores of tonight's party (`stats.view`)
- see what the background music plays (`music.view`)

The [WebSocket](events.md) never needs a login. The host may change what guests
may do, and `GET /api/v1/auth/me` lists the `capabilities` you hold right now.

## Log in and keep the cookie

!!! example "Log in, then ask who you are"

    ```bash
    curl -c wingman.jar -X POST http://localhost:8080/api/v1/auth/login \
      -H "Content-Type: application/json" \
      -d '{"username": "party-bot", "password": "<the password>"}'

    curl -b wingman.jar http://localhost:8080/api/v1/auth/me
    ```

The answer sets the `wingman_session` cookie. The body carries the account, not
the token. The cookie lasts 90 days and renews itself while your script keeps
calling. An expired cookie makes the script a guest again, so a call that worked
before then answers `401` or `403`. Log in again when that happens.

A wrong name and a wrong password both answer `401` with `invalid_credentials`.
`POST /api/v1/auth/logout` ends the session.

## Create an account for the script

`POST /api/v1/auth/register` takes the same two fields, creates the account, and
logs it in. A name has 1 to 32 characters, and a password at least 8. A taken
name answers `409` with `duplicate_username`.

!!! warning
    The first account on an install becomes the administrator. Have the host
    register their own account before your script gets one.

## Give the script its capabilities

A capability is the exact name of one permission, such as `downloads.manage`. A
new account is in the **User** group and holds what that group holds.

1. Open **User** > **Permissions** as an administrator and make a group with the
   capabilities the script needs, and no more.
2. Open **User** > **Players & accounts** and put the script's account in it.

See [Groups and permissions](../people/groups.md) for the groups Wingman comes
with.

## When a request is refused

| Answer | Meaning |
|---|---|
| `401` `not_authenticated` | The endpoint wants an account, and your cookie is missing or expired |
| `403` `missing_permission:<capability>` | None of your groups holds that capability. Without a valid cookie, your only group is **Guest** |

## The guest cookie

The first wish without a login sets a second cookie, `wingman_guest`. It makes
the wish yours, so keep it if the script takes wishes back. Without it, every
wish counts as another guest's.

## The host token

The host link in the console window carries a one-time token that makes one
browser an administrator. It works once per start, so a script logs in with an
account instead.
