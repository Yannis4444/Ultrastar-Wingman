"""The host's own yt-dlp arguments (`downloads.ytdlp_arguments`): one line of text, split into
the argument list every download run gets ahead of Wingman's own. And the browser whose
cookies yt-dlp borrows (`downloads.cookies_from_browser`), which is one more argument in
front of those.

A leaf like `video_quality`: `settings.py` imports it for the validator, so it must never
import the registry back.

The rule is a shell's quoting without a shell's escaping. Whitespace separates arguments,
and double or single quotes keep one together across spaces — but a backslash is an
ordinary character, because the arguments this exists for are Windows paths
(`--cookies C:\\Users\\me\\cookies.txt`), and POSIX `shlex.split` would eat every backslash
in them. `#` is ordinary too: it starts no comment, so a password may hold one. The price is
that a quote character can only be written inside the other kind of quote (`'a"b'`).
"""

import json
import re
import shlex
import unicodedata
from collections.abc import Callable, Sequence

# Far below what Windows accepts on one command line (32767 characters) together with
# Wingman's own arguments, and far above anything a host types into one field.
MAX_LENGTH = 4000

# Ends yt-dlp's options: everything Wingman adds behind the host's arguments — the progress
# template, the format, the output file — would be read as URLs to download.
END_OF_OPTIONS = "--"

# What `downloads.cookies_from_browser` may hold: nothing chosen, or a browser yt-dlp can read.
# Firefox leads because it is the one that works on Windows. A keyring, a profile or a
# container is not offered here: that is what the host's own arguments are for.
COOKIE_BROWSERS = (
    "",
    "firefox",
    "brave",
    "chrome",
    "chromium",
    "edge",
    "opera",
    "safari",
    "vivaldi",
    "whale",
)

# How every option of yt-dlp's that names a cookie source starts, or refuses one: `--cookies`,
# `--cookies-from-browser` and their `--no-` forms, any prefix yt-dlp accepts included.
_COOKIE_OPTIONS = ("--cook", "--no-cook")

# What a value of the host's arguments reads as in anything Wingman shows or logs.
REDACTED = "***"

# shlex separates on ASCII whitespace alone, but a line pasted from a web page or typed on a
# phone keyboard can carry a no-break space between an option and its value — which would
# otherwise arrive as one argument yt-dlp calls "no such option". Every other character
# `str.isspace` knows separates too; inside quotes none of them splits anything.
_WHITESPACE = "".join(chr(code) for code in range(0x3001) if chr(code).isspace())


def split_ytdlp_args(value: str) -> list[str]:
    """The argument list `value` stands for. Raises `ValueError` with a sentence the
    settings page can show for a quote that is never closed."""
    lexer = shlex.shlex(value, posix=True)
    lexer.whitespace = _WHITESPACE
    lexer.whitespace_split = True
    lexer.escape = ""
    lexer.commenters = ""
    try:
        return list(lexer)
    except ValueError as error:
        raise ValueError(
            "A quote is never closed. End each quoted option with the quote it starts with."
        ) from error


def browser_cookie_args(browser: str, host_args: Sequence[str]) -> list[str]:
    """The arguments that make yt-dlp borrow the cookies of `browser`, to go in front of
    `host_args`. None without a browser, and none where the host's own arguments already say
    where cookies come from: yt-dlp would load both sources, and the host's word wins."""
    if not browser:
        return []
    if any(arg.partition("=")[0].startswith(_COOKIE_OPTIONS) for arg in host_args):
        return []
    return ["--cookies-from-browser", browser]


def redactor(args: Sequence[str], places: Sequence[str] = ()) -> Callable[[str], str]:
    """What turns a line of yt-dlp's output into one that may be shown: every value among
    `args` — an argument that is not an option, what follows the `=` of a long one, or a
    short one with its value attached — replaced by `REDACTED` wherever it stands as a word
    of its own.

    yt-dlp says nothing about a password it is handed, but it does repeat a value it took
    for something else: a `--password my secret` without quotes leaves `secret` to be read
    as a URL, and `'secret' is not a valid URL` is the error. That error is the download's
    message, which the console prints and the websocket hands every guest phone. Which
    option takes a value is yt-dlp's grammar and not Wingman's, so every value is hidden —
    a `firefox` included, which costs a message one word and the host nothing, since the
    arguments are their own.

    A value is also hidden the way Python and JSON print it, backslashes doubled: yt-dlp
    hides `--username` and `--password` in its `--verbose` command line itself, but not a
    `--cookies` path or a `--proxy`, and a traceback quotes them in that form — a
    `FileNotFoundError: ... 'C:\\\\My Files\\\\c.txt'` among the last lines of stderr.

    A value that names something and then a place behind a colon has that place hidden on its
    own too, because yt-dlp quotes it alone: `--cookies-from-browser firefox:C:\\...\\profile`
    fails with `could not find firefox cookies database in 'C:\\\\...\\\\profile'`, a folder
    that names the host's Windows account. The name stays: it is yt-dlp's word (`firefox`,
    `node`, or `youtube` in `--extractor-args youtube:...`, which every YouTube message
    carries), never the host's.

    `places` are folders hidden with everything they contain left readable. yt-dlp quotes
    paths Wingman or the host never typed out, such as the profile of a browser whose
    cookies it cannot read, and `C:\\Users\\me\\AppData` names the host's Windows account
    where `***\\AppData` does not (`_place_pattern`)."""
    plain = {value for arg in args for value in _values_of(arg) if value}
    plain |= {place for value in plain for place in _places_of(value) if place}
    values = sorted(
        plain
        | {repr(value)[1:-1] for value in plain}
        | {json.dumps(value)[1:-1] for value in plain},
        # The longest first, so a value that contains another one is hidden whole.
        key=len,
        reverse=True,
    )
    patterns = []
    if values:
        patterns.append(r"(?<!\w)(?:" + "|".join(re.escape(value) for value in values) + r")(?!\w)")
    patterns += [found for place in places if (found := _place_pattern(place)) is not None]
    if not patterns:
        return lambda line: line
    compiled = [re.compile(pattern) for pattern in patterns]
    return lambda line: _hide(line, compiled)


def _hide(line: str, patterns: Sequence[re.Pattern[str]]) -> str:
    """Every match of any of `patterns` in `line` replaced, overlapping ones as one. Each
    pattern looks at the line as it came: a value of the host's that is part of a place
    (`C:`, `Users`) would otherwise cut the place apart and leave the rest of it standing."""
    spans = sorted(match.span() for pattern in patterns for match in pattern.finditer(line))
    shown: list[str] = []
    end = 0
    for start, stop in spans:
        if start >= end:
            shown += [line[end:start], REDACTED]
        end = max(end, stop)
    return "".join([*shown, line[end:]])


# A character outside ASCII in every form yt-dlp's output may give it: itself, the
# replacement character of a line that was not UTF-8 or a `?`, an escape (`\xfc`, `\u0142`),
# or the bytes of a URL (`%C3%BC`). Every form starts with another character and has one
# length, so a run of them is read in one way only.
_NON_ASCII = (
    r"[^\x00-\x7f]|\?|%[0-9a-fA-F]{2}"
    r"|\\+(?:x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|U[0-9a-fA-F]{8})"
)


def _place_pattern(place: str) -> str | None:
    """A folder at the start of a longer path, however it is written: any run of slashes or
    backslashes separates two names, which covers a `repr`'s doubled backslashes and a URL's
    forward slashes, and the case does not count, as on Windows. `None` for a bare root or
    drive, which names nobody and would hide the start of every path."""
    names = re.split(r"[\\/]+", unicodedata.normalize("NFC", place).rstrip("\\/"))
    if not any(name for name in names if not name.endswith(":")):
        return None
    written = [
        "".join(
            # A URL's space.
            re.escape(run).replace(r"\ ", "(?: |%20)") if run.isascii() else _non_ascii(run, name)
            for run in re.findall(r"[\x00-\x7f]+|[^\x00-\x7f]+", name)
        )
        for name in names
    ]
    return r"(?i:" + r"[\\/]+".join(written) + r")(?!\w)"


def _non_ascii(run: str, name: str) -> str:
    """The characters outside ASCII in a row in `name`, also with the accents written on their
    own behind the plain letters (`u` and a combining mark) and also left out, as a code page
    without them does. Not left out of a name that would then say nothing."""
    letters = {char for char in unicodedata.normalize("NFD", run) if char.isascii()}
    plain = "".join(f"{re.escape(letter)}|" for letter in sorted(letters))
    may_be_missing = re.search(r"[A-Za-z0-9]", name) is not None
    return f"(?:{plain}{_NON_ASCII})" + ("*" if may_be_missing else "+")


def _values_of(arg: str) -> tuple[str, ...]:
    if not arg.startswith("-"):
        return (arg,)
    if not arg.startswith("--"):
        # A short option takes its value attached as well (`-psecret`), which yt-dlp's own
        # `--verbose` masking does not recognise: the whole argument is hidden, and the
        # value on its own. A cluster of flags (`-vU`) is hidden alike, which costs a
        # message nothing anybody needs to read.
        return (arg, arg[2:]) if len(arg) > 2 else ()
    _, _, value = arg.partition("=")
    return (value,)


# A name of two characters or more, then a colon that starts no `//`: yt-dlp's
# `BROWSER[+KEYRING][:PROFILE][::CONTAINER]` and `RUNTIME[:PATH]`. Never a drive letter
# (`C:\...`, a whole path hidden as itself) and never a URL's scheme.
_NAMED_VALUE = re.compile(r"[A-Za-z][\w+]+:(?!//)(.*)", re.DOTALL)


def _places_of(value: str) -> tuple[str, ...]:
    """What follows the name of a `name:place` value — the profile and the container, each
    on its own, and both together. `firefox::Personal` is a container and no profile."""
    match = _NAMED_VALUE.fullmatch(value)
    if match is None:
        return ()
    place = match.group(1)
    return (place, *place.removeprefix(":").split("::"))


# yt-dlp asks for the password of a login given without one, and it asks the console
# itself (`getpass`), not its input: a closed stdin does not end the question, and the
# download would wait for an answer nobody sees. These are its only two such questions.
# An option is named by its short form (`-u`, its value attached or not), by its full long
# form, or by a prefix of that no shorter than the given one — yt-dlp takes any prefix that
# is not ambiguous (`--usern`), and the shortest is set past every other option's name.
_Option = tuple[str | None, str, str]
_PROMPTING_LOGINS: tuple[tuple[_Option, _Option], ...] = (
    (("-u", "--usern", "--username"), ("-p", "--passw", "--password")),
    ((None, "--ap-u", "--ap-username"), (None, "--ap-p", "--ap-password")),
)


def _names(args: Sequence[str], option: _Option) -> bool:
    short, shortest, full = option
    for arg in args:
        if arg.startswith("--"):
            name = arg.partition("=")[0]
            if full.startswith(name) and len(name) >= len(shortest):
                return True
        elif short is not None and arg.startswith(short):
            return True
    return False


def _asks_for_a_password(args: Sequence[str]) -> bool:
    return any(
        _names(args, user) and not _names(args, password) for user, password in _PROMPTING_LOGINS
    )


def validate_ytdlp_args(value: object) -> None:
    text = str(value)
    if len(text) > MAX_LENGTH:
        raise ValueError(f"The options are at most {MAX_LENGTH} characters long.")
    # A NUL cannot be handed to a program at all (the download would fail on an exception
    # rather than a message), and no other control character is meant either. Whitespace
    # is the separator, so a pasted tab or line break is just that.
    if any(not character.isprintable() and not character.isspace() for character in text):
        raise ValueError("Take the control characters out of the options.")
    args = split_ytdlp_args(text)
    if END_OF_OPTIONS in args:
        raise ValueError(
            "Take out the bare --. It would end yt-dlp's options before Wingman's own."
        )
    if _asks_for_a_password(args):
        raise ValueError(
            "Give the password with the username: --password, or --ap-password for "
            "--ap-username. Without it yt-dlp stops to ask, and the download waits forever."
        )
