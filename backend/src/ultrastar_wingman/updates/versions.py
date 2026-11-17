"""Version numbers the way this project writes them, and which one is newer.

A leaf: `settings.py` imports the switch's key from here, so this module imports nothing of
Wingman's.

Versions are semantic versions (docs/dev/building.md): `2.0.0-beta.1`, `2.0.0-rc.1`, `2.0.0`, and
a release tag is the version behind a `v`. Precedence is semver 2.0's, which is what makes
`beta.10` newer than `beta.2` and `rc.1` newer than both, except that a pre-release's words
compare in lower case. Written out rather than taken from
`packaging`, which only pytest and PyInstaller bring along here: a clean install of Wingman does
not have it.
"""

import re
from dataclasses import dataclass
from functools import total_ordering

# The registered setting that switches the check on and off (`settings.py`).
CHECK_FOR_UPDATES = "host.check_for_updates"

# Major.minor.patch, an optional pre-release after a hyphen, and build metadata after a plus,
# which counts for nothing. Numbers carry no leading zero, as semver says, and are ASCII
# digits: `\d` would also take every other script's.
_NUMBER = r"0|[1-9][0-9]*"
_IDENTIFIER = r"[0-9A-Za-z-]+"
_PATTERN = re.compile(
    rf"(?P<major>{_NUMBER})\.(?P<minor>{_NUMBER})\.(?P<patch>{_NUMBER})"
    rf"(?:-(?P<pre>{_IDENTIFIER}(?:\.{_IDENTIFIER})*))?"
    rf"(?:\+{_IDENTIFIER}(?:\.{_IDENTIFIER})*)?"
)
# Longer than any version this project will write. A tag past it is no version: Python turns
# no string of more than 4300 digits into a number, and a tag is whatever the answer says.
_MAX_LENGTH = 128


@total_ordering
@dataclass(frozen=True)
class Version:
    """One parsed version. Compares by semver precedence; `text` is what was parsed, the
    leading `v` taken off."""

    release: tuple[int, int, int]
    pre: tuple[int | str, ...]
    text: str

    @property
    def is_prerelease(self) -> bool:
        return bool(self.pre)

    def __eq__(self, other: object) -> bool:
        if not isinstance(other, Version):
            return NotImplemented
        return self.release == other.release and self.pre == other.pre

    def __hash__(self) -> int:
        return hash((self.release, self.pre))

    def __lt__(self, other: object) -> bool:
        if not isinstance(other, Version):
            return NotImplemented
        if self.release != other.release:
            return self.release < other.release
        # A pre-release comes before its release: 2.0.0-rc.1 < 2.0.0.
        if not self.pre or not other.pre:
            return bool(self.pre) and not other.pre
        return _pre_before(self.pre, other.pre)


def _pre_before(left: tuple[int | str, ...], right: tuple[int | str, ...]) -> bool:
    for mine, theirs in zip(left, right, strict=False):
        if mine == theirs:
            continue
        # Numbers compare as numbers, words as text, and a number comes before a word.
        if isinstance(mine, int) and isinstance(theirs, int):
            return mine < theirs
        if isinstance(mine, int) != isinstance(theirs, int):
            return isinstance(mine, int)
        return str(mine) < str(theirs)
    # Everything shared is equal: the shorter one comes first (`beta` < `beta.1`).
    return len(left) < len(right)


def parse_version(text: str) -> Version | None:
    """`None` for anything that is no version of this kind: a tag named `latest`, a PEP 440
    spelling, an empty string. Never raises."""
    candidate = text.strip()
    if candidate[:1] in ("v", "V"):
        candidate = candidate[1:]
    if len(candidate) > _MAX_LENGTH:
        return None
    match = _PATTERN.fullmatch(candidate)
    if match is None:
        return None
    pre_text = match.group("pre")
    pre: tuple[int | str, ...] = ()
    if pre_text is not None:
        parts = pre_text.split(".")
        # Semver forbids a leading zero on a numeric identifier.
        if any(part.isdigit() and len(part) > 1 and part[0] == "0" for part in parts):
            return None
        # Words compare in lower case, where semver would compare ASCII: a tag spelt
        # `-RC.1` is still newer than `-beta.10`, never older because capitals sort first.
        pre = tuple(int(part) if part.isdigit() else part.lower() for part in parts)
    release = (int(match.group("major")), int(match.group("minor")), int(match.group("patch")))
    return Version(release=release, pre=pre, text=candidate)
