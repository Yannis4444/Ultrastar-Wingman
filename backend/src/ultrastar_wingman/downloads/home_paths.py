"""The home directory in what a client is told: a path below it names the host's account on
this machine, and a failed download's reason reaches every guest's phone.

A leaf: `schema.py` imports it, and the event bus imports that."""

import contextlib
import tempfile
from functools import cache
from pathlib import Path

from .ytdlp_arguments import redactor


@cache
def home_directories() -> tuple[str, ...]:
    """The home directory, and the other spelling a temporary folder below it may have:
    Windows gives `TEMP` in the short form (`C:\\Users\\LONGNA~1\\...`) for a longer account
    name, and a download's work folder is made there. Empty for an account without a home."""
    try:
        home = Path.home()
    except RuntimeError:
        return ()
    found = [str(home)]
    for folder in Path(tempfile.gettempdir()).parents:
        with contextlib.suppress(OSError):
            if folder != home and folder.samefile(home):
                found.append(str(folder))
    return tuple(found)


def hide_home(text: str) -> str:
    """`text` with the home directory hidden, and what is below it left readable."""
    return redactor((), places=home_directories())(text)
