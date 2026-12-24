---
title: USDB and YouTube download problems
description: Fix failed song downloads in Ultrastar Wingman. YouTube asks you to sign in, the USDB login fails, or yt-dlp needs your own options.
---

# USDB and YouTube download problems

Most failed song downloads in Ultrastar Wingman come from YouTube, which holds
the videos for USDB songs. YouTube often wants a login first. See
[YouTube asks you to sign in](#youtube-asks-you-to-sign-in).

Who can do this: helpers (the Trusted group) retry downloads. Only
administrators change the settings on this page.
{ .who }

## A download fails

Open :wingman-download: **Downloads** on the **USDB** page and tap the reason to
read all of it. yt-dlp is the program that fetches the video.

| The reason says | What to do |
|---|---|
| *Sign in to confirm you're not a bot*, or it names `--cookies` | [Lend yt-dlp a YouTube login](#youtube-asks-you-to-sign-in) |
| *This content isn't available, try again later* | YouTube limits how many videos you fetch in an hour. Wait, then retry |
| The video is private, gone, or blocked in your country | Pick another version of the song |
| *the USDB entry names no YouTube video* | Pick another version of the song |
| *No supported JavaScript runtime could be found* | [Install Deno](#videos-come-in-low-quality) |
| *could not download yt-dlp* | Check the internet connection, then retry. If you set **yt-dlp path** yourself, check that the file is there |
| *could not download ffmpeg* | Check the internet connection, then retry, or type the path of your own copy into **ffmpeg** |
| *directory_exists* | The folder is already in your library. [Delete the song](../songs/fix-or-delete.md), or delete the folder if Wingman does not list it. Then retry |
| *interrupted by restart* | Wingman was closed during the download. Retry |
| It ends in *check them too* | Your own **yt-dlp arguments** were in use. [Check them for a typo](#pass-your-own-options-to-yt-dlp) |

**yt-dlp path** and **ffmpeg** are in the **Downloads** group of the settings,
behind **Advanced**.

## YouTube asks you to sign in

YouTube shows some videos only to a signed-in account. yt-dlp can borrow the
login of a browser on the karaoke PC. Firefox works best on Windows.

1. On the karaoke PC, sign in to YouTube in Firefox.
2. In Wingman, open **User** > **Settings**. On the host screen, that is
   **Manage** > **Settings**.
3. In the **Downloads** group, unfold **Advanced**.
4. Type `--cookies-from-browser firefox` into **yt-dlp arguments**, and press
   ++enter++.
5. Retry the download.

!!! example "Borrow the login of another Firefox profile"
    yt-dlp reads the profile you used last. For another one, add its name or
    folder after a colon. Use quotes if the path holds a space:

    ```text
    --cookies-from-browser "firefox:C:\Users\you\AppData\Roaming\Mozilla\Firefox\Profiles\abcd1234.default-release"
    ```

yt-dlp also reads chrome, edge, brave, opera, and others. On Windows, it
[often cannot read Chrome's cookies](https://github.com/yt-dlp/yt-dlp/issues/10927).

A cookies file works too: `--cookies` followed by its path. YouTube replaces
the cookies of an open tab now and then, so follow yt-dlp's steps for
[exporting YouTube cookies](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies)
to get a file that lasts.

## The USDB login fails

| Message | What to do |
|---|---|
| *Wingman has no USDB account yet* | Fill in the username and the password. See [Download songs for Ultrastar Deluxe](../songs/download.md#connect-your-usdb-account) |
| *USDB rejected those credentials* | The username or the password is wrong. Try the same login on usdb.animux.de in a browser |
| *The USDB login failed* | USDB dropped the login right after accepting it. Try again in a minute |
| *USDB could not be reached* | Check the internet connection. USDB itself may be down |
| *The song library directory is not configured yet* | Set **Directory** in the **Songs** group of the settings |

When a USDB login expires during a party, Wingman logs in again by itself.

## Videos come in low quality

yt-dlp needs a JavaScript runtime to see all of a video's formats. Without one,
a video can come in lower quality than you set.

Install Deno. yt-dlp's
[EJS page](https://github.com/yt-dlp/yt-dlp/wiki/EJS) says where to get it. If
Node.js is already installed, add `--js-runtimes node` to **yt-dlp arguments**
instead.

## Pass your own options to yt-dlp

**yt-dlp arguments**, in the **Downloads** group behind **Advanced**, adds
options to every download. Type them the way they follow `yt-dlp` on a command
line.

| Option | What it does |
|---|---|
| `--cookies-from-browser firefox` | Borrows Firefox's logins |
| `--cookies <file>` | Reads the logins from a cookies file |
| `--proxy <address>` | Fetches through an HTTP, HTTPS, or SOCKS proxy |
| `--js-runtimes node` | Uses Node.js as the JavaScript runtime |

yt-dlp's README lists them all under
[Usage and options](https://github.com/yt-dlp/yt-dlp#usage-and-options).

How Wingman reads the field:

- Spaces separate options. Put quotes around a value with a space in it, such as
  `"C:\My Files\cookies.txt"`.
- A backslash is an ordinary character, so type Windows paths as they are. To
  type a quote character, put it inside the other kind of quotes.
- Wingman refuses a quote that is never closed, a bare `--`, and a `--username`
  without its `--password`.
- Wingman's own options for the format, the file name, and the progress win over
  yours.
- Options that leave no video, such as `--extract-audio` or `--recode-video`,
  make the download fail.

The field may hold a password, so Wingman never shows it again. To change it,
type the whole line anew. In the console window and in a failed download's
reason, your values read as `***`.

!!! warning
    yt-dlp's `--exec` option runs any program. Whoever may change settings can
    therefore run programs on the karaoke PC. Give that right only to people you
    trust.
