# Download problems

What goes wrong when Wingman downloads a song, and what fixes it. For the
search and the queue themselves, see [Download songs](../songs/download.md).

## The USDB login fails

The **USDB** page says what went wrong.

| Message | What it means |
|---|---|
| *Wingman has no USDB account yet* | The username or the password is empty. |
| *USDB rejected those credentials* | The account or the password is wrong. Try them on usdb.animux.de in a browser. |
| *The USDB login failed* | USDB answered, but never as logged in. Usually a wrong password, sometimes USDB being unhappy. Try again in a minute. |
| *USDB could not be reached* | No internet, or USDB is down. |
| *The song library directory is not configured yet* | Set **Directory** in the **Songs** group. A download needs somewhere to go. |

Wingman remembers the login. If it expires mid-party, saving the credentials
again logs in fresh.

## A download fails

The download row in the **Downloads** panel carries the first part of the
reason. Tap it to unfold the full text. On the **USDB** page, a failed song's
:wingman-alert: opens the same first part. When yt-dlp itself failed, that
part is the first sentence of what yt-dlp said, such as *yt-dlp: Sign in to
confirm you're not a bot*. A reason that names yt-dlp, the
program that fetches the video, comes with a **Help with failed downloads**
link to this section.

- **YouTube wants you to sign in.** The full reason asks you to sign in, or
  names `--cookies`. See
  [YouTube asks you to sign in](#youtube-asks-you-to-sign-in).
- **The video is gone, private, or region-locked.** Pick another version of the
  song.
- **This content isn't available, try again later.** YouTube limits how many
  videos one visitor fetches in an hour. Wait a while, then retry.
- **Something about a JavaScript runtime.** See
  [Videos come in low quality](#videos-come-in-low-quality).
- **Something about ffmpeg.** Wingman fetches ffmpeg itself on Windows, so this
  usually means that fetch failed: no internet, or GitHub was unreachable. Try
  again. On Linux and macOS, install ffmpeg yourself. Either way you can point
  Wingman at a copy you already have with the **ffmpeg** setting in the
  **Downloads** group, behind **Advanced**. A path you fill in there is used as
  it is, with no fallback.
- **Could not download yt-dlp.** Wingman manages yt-dlp itself and needs
  internet to fetch and update it. If you filled in the **yt-dlp path** setting
  in the **Downloads** group, behind **Advanced**, check that the file is there
  and current.
- **The song directory already exists.** That folder is already in your song
  library, and Wingman never writes over it. If Wingman lists it as a song,
  [delete the song](../songs/fix-or-delete.md). Otherwise delete the folder
  yourself. Then retry, and run a rescan afterwards.
- **Interrupted by restart.** Wingman was restarted while the download ran.
  Download it again.

A full reason that ends in *check them too* means **yt-dlp arguments** was set
during that download. A mistyped option there often fails with a message that
names nothing you typed. See
[Pass your own options to yt-dlp](#pass-your-own-options-to-yt-dlp).

## YouTube asks you to sign in

YouTube shows some videos only to a signed-in account. yt-dlp can borrow the
YouTube login of a browser on the PC that runs Wingman.

1. Sign in to YouTube in Firefox on that PC.
2. Open **User** > **Settings**, and unfold **Advanced** in the **Downloads**
   group.
3. Type `--cookies-from-browser firefox` into **yt-dlp arguments**, and press
   ++enter++.
4. Retry the download.

yt-dlp reads the cookies of the Firefox profile you used last.

!!! example "Borrow the login of another Firefox profile"
    Add the profile's name or folder after a colon. Put the whole value in
    quotes whenever the folder's path holds a space:

    ```text
    --cookies-from-browser "firefox:C:\Users\you\AppData\Roaming\Mozilla\Firefox\Profiles\abcd1234.default-release"
    ```

yt-dlp also reads brave, chrome, chromium, edge, opera, safari, vivaldi, and
whale. On Windows, Chrome locks its cookies away, and yt-dlp often cannot read
them. That is
[a known yt-dlp problem](https://github.com/yt-dlp/yt-dlp/issues/10927), so
prefer Firefox there.

A cookies file works too: `--cookies` followed by the file's path. yt-dlp's
FAQ explains the file's format and how to export one, in
[How do I pass cookies to yt-dlp?](https://github.com/yt-dlp/yt-dlp/wiki/FAQ#how-do-i-pass-cookies-to-yt-dlp).
YouTube replaces the cookies of an open YouTube tab now and then, so a file
exported from your everyday window stops working. yt-dlp's
[YouTube notes](https://github.com/yt-dlp/yt-dlp/wiki/Extractors#exporting-youtube-cookies)
show how to export one that lasts.

## Videos come in low quality

yt-dlp needs a JavaScript runtime to get past YouTube's checks. Without one,
some of a video's formats are missing, so it may come in a lower quality than
the **Video quality** setting asks for. The full reason of a failed download
may say *No supported JavaScript runtime could be found*.

Install Deno, the runtime yt-dlp uses by default. yt-dlp's
[EJS page](https://github.com/yt-dlp/yt-dlp/wiki/EJS) says which versions work
and where to get them. It also says yt-dlp finds Deno on the `PATH`, and on
Windows in the folder that holds `yt-dlp.exe`. Wingman's own copy of
yt-dlp sits in `bin` in the data folder, `%LOCALAPPDATA%\Ultrastar Wingman`
unless you moved it.

## Pass your own options to yt-dlp

**yt-dlp arguments**, in the **Downloads** group behind **Advanced**, holds
options Wingman adds to every download. Type them the way they follow `yt-dlp`
on a command line. Wingman's own options for the format, the file name, and
the progress come after yours and win. The settings reference spells out how
the field reads what you type. See
[All settings](../settings/reference.md#downloads).

The field may hold a password, so it is never shown again. To change it, type
the whole line anew. In the console window and in a failed download's reason,
every value you typed reads as `***`, so with
`--cookies-from-browser firefox` a reason says `***` where `firefox` stood.

These options come up most:

| Option | What it does |
|---|---|
| `--cookies-from-browser firefox` | Borrows Firefox's logins, see [YouTube asks you to sign in](#youtube-asks-you-to-sign-in) |
| `--cookies <file>` | Reads the logins from a cookies file |
| `--proxy <address>` | Fetches through an HTTP, HTTPS, or SOCKS proxy |
| `--js-runtimes node` | Lets yt-dlp use Node.js as its JavaScript runtime when Deno is not installed |

yt-dlp's own list says what every option does. See
[Usage and options](https://github.com/yt-dlp/yt-dlp#usage-and-options) in its
README.
