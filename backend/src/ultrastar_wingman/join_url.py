"""The address the host screen advertises — what the QR code encodes.

Wingman guesses it from the outgoing network interface, which is right on a normal
machine and wrong on one with a VPN, a Hyper-V switch or two NICs. `host.join_url`
overrides the guess, so this module owns what a usable override looks like.

A leaf on purpose: `settings.py` imports the validator and `api.py` the normaliser, and
neither of them may be imported back from here (the registry has to stay
domain-agnostic — same arrangement as `karaoke.slots` and `downloads.video_quality`).
"""

import re
from urllib.parse import SplitResult, urlsplit, urlunsplit

import httpx

# A join URL is an address on the local network, not a link with a query string; a value
# this long is a paste accident.
MAX_LENGTH = 200

# What a phone's browser can be handed. Anything else would produce a QR code that
# scans fine and then goes nowhere.
ALLOWED_SCHEMES = ("http", "https")

# A scheme with its slashes mistyped (`http:/host`, `htp:/host`, `https:host`). Taken for a
# bare address it would come out as a computer called "htp".
_BROKEN_SCHEME = re.compile(r"[a-z][a-z0-9+.-]*:/(?!/)|https?:(?!//)", re.IGNORECASE)


def _has_port(parts: SplitResult) -> bool:
    try:
        return parts.port is not None
    except ValueError:
        # A port that is not a number: refused at write time, and never something to
        # "fix" by appending a second one behind it.
        return True


def normalize_join_url(value: str, port: int | None = None) -> str:
    """The stored override in the form a phone should open, or `""` for "guess it".

    Three forgiving fixes, because a host types an address and not a URL:

    - a value without a scheme gets `http://`;
    - a trailing slash goes (the QR is read by a human as well, and
      `http://192.168.0.5:1234` is the shorter thing to compare with the router);
    - a value that is a bare address — no scheme *and* no port, i.e. `192.168.1.5` —
      gets `port` appended. Wingman does not listen on 80, so an address without one
      sends every guest nowhere, and "my PC is at 192.168.1.5" is the whole reason this
      setting exists. A **typed** scheme is left alone: `https://party.example` is a
      reverse proxy on its default port, and appending Wingman's own would break it.
    """
    text = value.strip()
    if not text:
        return ""
    typed_scheme = "://" in text
    if not typed_scheme:
        text = f"http://{text}"
    # Only a path's trailing slash may go: `http://` alone must not become `http:`.
    trimmed = text.rstrip("/")
    parts = urlsplit(trimmed)
    if not parts.hostname:
        return text
    if port is not None and not typed_scheme and not _has_port(parts):
        return urlunsplit(parts._replace(netloc=f"{parts.netloc}:{port}"))
    return trimmed


def validate_web_address(value: object) -> None:
    """Raise `ValueError`, with a sentence for the settings page, for anything that is not
    the whole address of a website: `http://` or `https://`, a host, maybe a port and a
    path."""
    text = str(value).strip()
    if len(text) > MAX_LENGTH:
        raise ValueError(f"The address can have {MAX_LENGTH} characters at most.")
    if any(character.isspace() for character in text):
        raise ValueError("Take the spaces out of the address.")
    try:
        parts = urlsplit(text)
    except ValueError as error:
        # An IPv6 host with a bracket missing.
        raise ValueError("That is not an address a browser can open. Check it.") from error
    if parts.scheme not in ALLOWED_SCHEMES or "://" not in text:
        raise ValueError("The address has to start with http:// or https://.")
    if not parts.hostname:
        raise ValueError("The address needs a name or a number after http://.")
    try:
        # urlsplit only parses the port when it is asked for it.
        _ = parts.port
    except ValueError as error:
        raise ValueError(
            "The port, after the colon, has to be a number from 0 to 65535."
        ) from error


def validate_base_url(value: object) -> None:
    """`validate_web_address` for an address Wingman builds its own requests on
    (`usdb.base_url`): the path of a request goes behind it, so it cannot end in a query or a
    fragment, and the HTTP client has to be able to look its host up."""
    validate_web_address(value)
    text = str(value).strip()
    if "?" in text or "#" in text:
        raise ValueError(
            "Leave out the ? or # and what follows it. "
            "Enter the start of the address, such as https://usdb.animux.de."
        )
    try:
        # Reading the host is what decodes an `xn--` name.
        _ = httpx.URL(text).host
    except (httpx.InvalidURL, UnicodeError) as error:
        raise ValueError("The name of that website is not a valid one. Type it again.") from error


def validate_join_url(value: object) -> None:
    """Raise `ValueError` for an override that could not be opened on a phone.

    Deliberately narrow: only what cannot be meant is refused (a wrong scheme, no host,
    whitespace inside, a non-numeric port, a colon without its port). A reachable-looking
    address Wingman cannot reach itself is still accepted — the host can see their own
    network, this process cannot.
    """
    text = str(value).strip()
    if not text:
        return  # empty is the default: pick the LAN address automatically
    if _BROKEN_SCHEME.match(text):
        raise ValueError("The address has to start with http:// or https://.")
    # What `normalize_join_url` makes of it, without its trailing-slash work: an address with
    # a bracket missing cannot be split, and has to be refused rather than raise there.
    if "://" in text:
        validate_web_address(text)
        return
    validate_web_address(f"http://{text}")
    # `normalize_join_url` puts Wingman's own port behind an address without one. With a typed
    # scheme it adds nothing, and a browser reads the lone colon as no port.
    if urlsplit(f"http://{text}").netloc.endswith(":"):
        raise ValueError("Enter the port after the colon, or leave the colon out.")
