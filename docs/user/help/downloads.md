---
title: USDB and YouTube download problems
description: Fix failed song downloads in Ultrastar Wingman. YouTube asks you to sign in, the USDB login fails, or yt-dlp needs a browser's cookies.
---

# USDB and YouTube download problems

Most failed song downloads in Ultrastar Wingman come from YouTube, which holds
the videos for USDB songs. YouTube often wants a login first. To give yt-dlp
one, [use a browser's cookies](#use-a-browsers-cookies).

Who can do this: helpers (the Trusted group) retry downloads. Only
administrators change the settings on this page.
{ .who }

## A download fails

Open :wingman-download: **Downloads** on the **USDB** page and tap the reason to
read all of it. yt-dlp is the program that fetches the video.

If the reason mentions signing in, a bot, or cookies, set **Browser cookies**
first. Often that is all it takes.

| The reason says | What to do |
|---|---|
| *Sign in to confirm you're not a bot*, *Sign in to confirm your age*, or it names `--cookies` | [Use a browser's cookies](#use-a-browsers-cookies) |
| *Could not copy Chrome cookie database*, *failed to decrypt with DPAPI*, or *could not find firefox cookies database* | yt-dlp cannot read the browser you chose. [Use Firefox](#use-a-browsers-cookies) and sign in to YouTube there |
| The video is for members only | Pick another version of the song, or [use the cookies](#use-a-browsers-cookies) of an account that is a member |
| *This content isn't available, try again later* | YouTube limits how many videos you fetch in an hour. Wait, then retry |
| The video is private, gone, or blocked in your country | Pick another version of the song |
| *The USDB entry names no YouTube video*, or *The lyrics on USDB name no title or no artist* | Pick another version of the song |
| *USDB sent no lyrics for this song* | Check [the USDB login](#the-usdb-login-fails), then retry |
| *Wingman does not know where to put songs*, or *The songs folder is not set* | Set **Songs folder** in the **Songs** group of the settings, then retry |
| *No supported JavaScript runtime could be found* | [Install Deno](#videos-come-in-low-quality) |
| *could not download yt-dlp* | Check the internet connection, then retry. If you set **yt-dlp program** yourself, check that the file is there |
| *could not download ffmpeg* | Check the internet connection, then retry, or type the path of your own copy into **ffmpeg program** |
| *This song's folder already exists* | The folder is already in your library. [Delete the song](../songs/fix-or-delete.md), or delete the folder if Wingman does not list it. Then retry |
| *interrupted by restart* | Wingman was closed during the download. Retry |
| It ends in *check them too* | Your own **Extra yt-dlp options** were in use. [Check them for a typo](#pass-your-own-options-to-yt-dlp) |

**yt-dlp program** and **ffmpeg program** are in the **Downloads** group of the
settings, behind **Advanced**.

## Use a browser's cookies

YouTube shows some videos only to somebody who is signed in, and it often takes
yt-dlp for a bot. yt-dlp gets past both with the cookies of a browser that is
signed in to YouTube. Cookies are how a browser stays signed in to a site.

1. On the karaoke PC, sign in to YouTube in Firefox.
2. In Wingman, open **User** > **Settings**. On the host screen, that is
   **Manage** > **Settings**.
3. In the **Downloads** group, set **Browser cookies** to **Firefox**.
4. Retry the download.

On Windows, choose Firefox. The other browsers in the list, except Safari, are
built on Chromium, and yt-dlp usually cannot read their cookies there:

- [The browser locks its cookies](https://github.com/yt-dlp/yt-dlp/issues/7271)
  while it runs. The reason says *Could not copy Chrome cookie database*.
- [Chrome encrypts them](https://github.com/yt-dlp/yt-dlp/issues/10927) for
  itself alone. The reason says *failed to decrypt with DPAPI*.

Safari works on a Mac only.

!!! warning
    YouTube can ban an account that is used with yt-dlp, for a while or for
    good. Choose a browser only if downloads fail without one, and consider a
    second account for it.

Wingman uses the browser profile you used last. For another profile or a cookies
file, [pass your own options](#pass-your-own-options-to-yt-dlp). If those name a
cookie source, Wingman ignores **Browser cookies**.

## The USDB login fails

| Message | What to do |
|---|---|
| *Wingman has no USDB account yet* | Fill in the username and the password. See [Download songs for Ultrastar Deluxe](../songs/download.md#connect-your-usdb-account) |
| *USDB rejected those credentials* | The username or the password is wrong. Try the same login on usdb.animux.de in a browser |
| *The USDB login failed* | USDB dropped the login right after accepting it. Try again in a minute |
| *USDB could not be reached* | Check the internet connection. USDB itself may be down |

When a USDB login expires during a party, Wingman logs in again by itself.

## Videos come in low quality

yt-dlp needs a JavaScript runtime to see all of a video's formats. Without one,
a video can come in lower quality than you set.

Install Deno. yt-dlp's
[EJS page](https://github.com/yt-dlp/yt-dlp/wiki/EJS) says where to get it. If
Node.js is already installed, add `--js-runtimes node` to **Extra yt-dlp
options** instead.

## Pass your own options to yt-dlp

**Extra yt-dlp options**, in the **Downloads** group behind **Advanced**, adds
options to every download. Type them the way they follow `yt-dlp` on a command
line.

| Option | What it does |
|---|---|
| `--cookies <file>` | Reads the cookies from a file |
| `--cookies-from-browser <browser>:<profile>` | Reads them from another profile of a browser |
| `--proxy <address>` | Fetches through an HTTP, HTTPS, or SOCKS proxy |
| `--js-runtimes node` | Uses Node.js as the JavaScript runtime |

yt-dlp's README lists them all under
[Usage and options](https://github.com/yt-dlp/yt-dlp#usage-and-options).

An option for cookies here replaces the **Browser cookies** setting. YouTube
replaces the cookies of an open tab now and then, so follow yt-dlp's steps for
[exporting YouTube cookies](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies)
to get a file that lasts.

!!! example "Use another Firefox profile"
    Type the profile's name or folder after the colon. Use quotes if the path
    holds a space:

    ```text
    --cookies-from-browser "firefox:C:\Users\you\AppData\Roaming\Mozilla\Firefox\Profiles\abcd1234.default-release"
    ```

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
