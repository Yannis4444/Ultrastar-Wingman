"""DB-backed settings registry.

Definitions are code, values are data: adding a setting means adding one
`SettingDefinition` below — no schema change and (from phase 7 on) no UI code.
"""

import json
import logging
import re
from collections.abc import Awaitable, Callable, Mapping
from dataclasses import dataclass

from sqlalchemy import String, Text, delete, select
from sqlalchemy.dialects.sqlite import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import Mapped, mapped_column

from .db import Base

# The definitions live here, so a rule that only a domain module can state has to be
# imported here. `karaoke.slots`, `karaoke.weighting`, `downloads.video_quality`,
# `downloads.ytdlp_arguments` and `updates.versions` are leaves on purpose — they must never
# import this module back, or the services that do close the circle.
from .downloads.video_quality import DEFAULT_VIDEO_FORMAT, validate_video_format
from .downloads.ytdlp_arguments import COOKIE_BROWSERS, validate_ytdlp_args
from .join_url import validate_base_url, validate_join_url, validate_web_address
from .karaoke.slots import DEFAULT_SLOT_COLORS_SETTING, validate_slot_colors
from .karaoke.weighting import FAIR_WISHES, REST_SKIPPED
from .sound import (
    EFFECTS_VOLUME,
    MASTER_VOLUME,
    MUSIC_VOLUME,
    PREVIEW_VOLUME,
    REEL_PREVIEW,
    SOUND_EFFECTS,
    VOLUME_KEYS,
    validate_volume,
)
from .updates.versions import CHECK_FOR_UPDATES

logger = logging.getLogger(__name__)

SettingValue = str | int | bool | float

# Beyond the type: raises `ValueError` when the value is of the right type but still
# unusable (a color list USDX could not be pointed at), with a whole sentence saying what
# to enter instead: the settings page shows it under the field. Kept as a plain callable so
# a domain module owns its own rules and the registry stays domain-agnostic.
Validator = Callable[[SettingValue], None]

# What a typed value is stored as, for one that comes in more forms than its reader takes.
Normalizer = Callable[[SettingValue], SettingValue]


class Setting(Base):
    """Stored value of a registered setting, JSON-encoded to stay type-agnostic."""

    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(128), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


@dataclass(frozen=True)
class SettingDefinition:
    key: str
    value_type: type[SettingValue]
    default: SettingValue
    group: str
    description: str
    secret: bool = False
    # A setting a host does not touch on a normal setup — an override of something that is
    # derived correctly on its own, or a knob only a broken environment needs. The UI folds
    # these away inside their group instead of putting them in a group of their own: what
    # they belong to does not change, only how loudly they are shown.
    advanced: bool = False
    # The only values a `str` setting takes, in the order the UI offers them: it draws a
    # select instead of a text box. Checked before `validate`, which then need not.
    choices: tuple[str, ...] | None = None
    # The least and the most an `int` setting takes. A stored number outside them, from before
    # there was a limit, reads as the nearer one; `validate` is what refuses a new one.
    bounds: tuple[int, int] | None = None
    validate: Validator | None = None
    # Applied to a written value before the checks, never to a stored one: what it returns is
    # what is stored, answered and shown.
    normalize: Normalizer | None = None


class UnknownSettingError(LookupError):
    def __init__(self, key: str) -> None:
        super().__init__(f"unknown setting '{key}'")
        self.key = key


# What a value of the wrong type is answered with, by the type the setting takes.
_TYPE_REASONS: dict[type[SettingValue], str] = {
    int: "Enter a whole number.",
    float: "Enter a number.",
    bool: "Choose on or off.",
    str: "Enter text.",
}


class SettingTypeError(TypeError):
    """`str()` names the key and the types, for a log; `reason` is for whoever typed it."""

    def __init__(self, key: str, expected: type[SettingValue], got: type[object]) -> None:
        super().__init__(f"setting '{key}' expects {expected.__name__}, got {got.__name__}")
        self.key = key
        self.reason = _TYPE_REASONS[expected]


class SettingValueError(ValueError):
    """Right type, unusable value — the definition's own validator said no. `reason` is its
    sentence, without the key: what an API answers, because a page shows it under a label."""

    def __init__(self, key: str, reason: str) -> None:
        super().__init__(f"setting '{key}': {reason}")
        self.key = key
        self.reason = reason


@dataclass(frozen=True)
class ComputedDefault:
    """A default only the running Wingman knows, where a fresh install of it starts out with
    a value the definition cannot state: the songs folder of the Ultrastar Deluxe a bundled
    Wingman brought along.

    `value` answers it without touching anything — `None` while there is none, and then the
    definition's own default applies. `prepare` makes it usable before it is stored (that
    folder created) and says whether it could; nothing is stored when it could not.

    It is never read in place of a missing row: it is *stored* when it is applied — by a
    reset, and by a seed for a fresh install — so everything that reads the setting reads
    what was stored, and what a reset gives is exactly what a fresh install was given.
    Supplied by the domain module that knows it (`compute_default`), which imports this
    module, so the registry never imports it back."""

    value: Callable[[], SettingValue | None]
    prepare: Callable[[SettingValue], Awaitable[bool]] | None = None


DEFINITIONS: dict[str, SettingDefinition] = {}
COMPUTED_DEFAULTS: dict[str, ComputedDefault] = {}


def register(definition: SettingDefinition) -> SettingDefinition:
    if definition.key in DEFINITIONS:
        raise ValueError(f"setting '{definition.key}' is already registered")
    DEFINITIONS[definition.key] = definition
    return definition


def compute_default(key: str, computed: ComputedDefault) -> None:
    """Give a registered setting a `ComputedDefault`. Once per key, like `register`."""
    if key not in DEFINITIONS:
        raise UnknownSettingError(key)
    if key in COMPUTED_DEFAULTS:
        raise ValueError(f"setting '{key}' already has a computed default")
    COMPUTED_DEFAULTS[key] = computed


# Every worker runs its own yt-dlp and ffmpeg, and USDB is one small site: more than this
# at once only makes each of them slower.
MAX_PARALLEL_DOWNLOADS = 10


def _validate_parallel(value: SettingValue) -> None:
    if not 1 <= int(value) <= MAX_PARALLEL_DOWNLOADS:
        raise ValueError(f"Enter a whole number from 1 to {MAX_PARALLEL_DOWNLOADS}.")


def _path(value: SettingValue) -> SettingValue:
    """A path as a program takes it: Explorer's *Copy as path* puts it in quotes."""
    text = str(value).strip()
    if len(text) > 1 and text[0] == text[-1] == '"':
        text = text[1:-1].strip()
    return text


def _paths(value: SettingValue) -> SettingValue:
    return "\n".join(str(_path(line)) for line in str(value).splitlines())


# The program at the end of a path, as a shortcut's target has it.
_USDX_PROGRAM = re.compile(r"[\\/]+ultrastardx\.exe$", re.IGNORECASE)


def _usdx_folder(value: SettingValue) -> SettingValue:
    """The Ultrastar Deluxe folder, also from the path of the program in it."""
    text = str(_path(value))
    folder = _USDX_PROGRAM.sub("", text)
    if folder != text and (not folder or folder.endswith(":")):
        # A root keeps its slash: `C:` alone is whatever folder is current on that drive.
        return text[: len(folder) + 1]
    return folder


def _validate_issuer(value: SettingValue) -> None:
    if str(value).strip():  # empty is the default: no provider yet
        validate_web_address(value)


# The groups are named in the words the Settings page heads them with, and the page orders
# them by what a host needs first (`GROUP_ORDER` in `frontend/src/pages/Settings.tsx`).
# Inside a group the order is the one the settings are registered in below: what a normal
# host touches first, the `advanced` ones last. A description is one or two short sentences
# for somebody who has never heard of yt-dlp or OIDC (docs/dev/documentation.md section 11);
# the page's labels are `frontend/src/settings.ts`'s.

# --- Ultrastar Deluxe ------------------------------------------------------------------
# Not listed at all by a Wingman that brings its own Ultrastar Deluxe (`usdx_paths.KEYS`).

register(
    SettingDefinition(
        key="usdx.base_path",
        value_type=str,
        default="",
        group="Ultrastar Deluxe",
        description=(
            "The folder that contains ultrastardx.exe. Wingman finds everything else in it."
        ),
        normalize=_usdx_folder,
    )
)
register(
    SettingDefinition(
        key="usdx.executable",
        value_type=str,
        default="",
        group="Ultrastar Deluxe",
        description="The program, if it is not ultrastardx.exe in that folder.",
        advanced=True,
        normalize=_path,
    )
)
register(
    SettingDefinition(
        key="usdx.config_file",
        value_type=str,
        default="",
        group="Ultrastar Deluxe",
        description=(
            "config.ini, where Wingman writes the singers, their colors, and their pictures."
        ),
        advanced=True,
        normalize=_path,
    )
)
register(
    SettingDefinition(
        key="usdx.avatars_dir",
        value_type=str,
        default="",
        group="Ultrastar Deluxe",
        description="The folder Ultrastar Deluxe reads player pictures from.",
        advanced=True,
        normalize=_path,
    )
)
register(
    SettingDefinition(
        key="usdx.songs_dir",
        value_type=str,
        default="",
        group="Ultrastar Deluxe",
        # Not the songs folder of the Songs group, which only says where Wingman looks.
        # When a song is copied: `karaoke.usdx._needs_copy`.
        description=(
            "The folder Ultrastar Deluxe loads songs from. Wingman copies a song in here to "
            "play it when the song lies outside this folder, or when a folder name on the way "
            "to it has characters beyond plain letters and digits, such as an ä or an "
            "apostrophe."
        normalize=_path,
        ),
        advanced=True,
    )
)
register(
    SettingDefinition(
        key="usdx.ultrastar_db",
        value_type=str,
        default="",
        group="Ultrastar Deluxe",
        normalize=_path,
        description="Ultrastar.db, where Wingman reads the scores after a song.",
        advanced=True,
    )
)

# --- Songs -----------------------------------------------------------------------------

register(
    SettingDefinition(
        key="songs.directory",
        value_type=str,
        default="",
        group="Songs",
        # No rescan follows a change (CLAUDE.md, `songs/`), so the sentence says to run one.
        description=(
            "Where Wingman looks for songs and saves downloads. Rescan on the Songs tab "
        normalize=_path,
            "after a change."
        ),
    )
)
register(
    SettingDefinition(
        key="songs.additional_directories",
        value_type=str,
        default="",
        group="Songs",
        description=(
            "More folders to look for songs in, one per line. Rescan on the Songs tab "
            "after a change."
        normalize=_paths,
        ),
        advanced=True,
    )
)

# --- Downloads -------------------------------------------------------------------------
# The USDB account first: nothing is searched or downloaded without it. Then the browser
# whose cookies most hosts need before a video downloads at all.

register(
    SettingDefinition(
        key="usdb.username",
        value_type=str,
        default="",
        group="Downloads",
        description=(
            "Your account at usdb.animux.de. Wingman searches and downloads songs with it."
        ),
    )
)
register(
    SettingDefinition(
        key="usdb.password",
        value_type=str,
        default="",
        group="Downloads",
        description="The password of that account. Never shown again once saved.",
        secret=True,
    )
)
register(
    SettingDefinition(
        key="downloads.cookies_from_browser",
        value_type=str,
        default="",
        group="Downloads",
        description=(
            "YouTube refuses many downloads unless it sees a signed-in browser. Choose the "
            "browser on the karaoke PC that is signed in to YouTube. On Windows, choose "
            "Firefox."
        ),
        choices=COOKIE_BROWSERS,
    )
)
register(
    SettingDefinition(
        key="downloads.video_format",
        value_type=str,
        default=DEFAULT_VIDEO_FORMAT,
        group="Downloads",
        # The presets and the string each one stands for are what the settings UI puts on
        # the screen; repeating them here would only be the same list twice.
        description="How sharp the video is. A smaller video downloads faster.",
        validate=validate_video_format,
    )
)
register(
    SettingDefinition(
        # `downloads.loudness.NORMALIZE_SETTING`; also what switches Ultrastar Deluxe's own
        # ReplayGain option on (`karaoke.usdx_config.write_player_config`).
        key="downloads.normalize_loudness",
        value_type=bool,
        default=True,
        group="Downloads",
        # New downloads only: the songs already there are `downloads.loudness_pass`, which a
        # host has to start, in a row a reader without `settings.manage` does not see. So the
        # sentence points at no row.
        description=(
            "Evens out how loud each new download is, so downloaded songs play equally loud "
            "in Ultrastar Deluxe. The row below does the songs already in the library."
        ),
    )
)
register(
    SettingDefinition(
        key="downloads.parallel",
        value_type=int,
        default=2,
        group="Downloads",
        description=(
        bounds=(1, MAX_PARALLEL_DOWNLOADS),
            "How many songs download at the same time. Close Wingman and start it again "
            "after a change."
        ),
        validate=_validate_parallel,
    )
)
register(
    SettingDefinition(
        key="usdb.base_url",
        value_type=str,
        default="https://usdb.animux.de",
        group="Downloads",
        description="Change this only if USDB moves to another address.",
        validate=validate_base_url,
        advanced=True,
    )
)
register(
    SettingDefinition(
        key="downloads.ffmpeg",
        value_type=str,
        default="ffmpeg",
        group="Downloads",
        description=(
            "The ffmpeg program, which takes the audio out of the video. Left as it is, "
        normalize=_path,
            "Wingman uses the system's ffmpeg or, on Windows, downloads its own."
        ),
        advanced=True,
    )
)
register(
    SettingDefinition(
        key="downloads.ytdlp_path",
        value_type=str,
        default="",
        normalize=_path,
        group="Downloads",
        description="The yt-dlp program. Left empty, Wingman downloads and updates its own.",
        advanced=True,
    )
)
register(
    SettingDefinition(
        key="downloads.ytdlp_arguments",
        value_type=str,
        default="",
        group="Downloads",
        description=(
            "Extra yt-dlp options for every download, such as --proxy and its address. A "
            "cookie option here replaces the Browser cookies setting. Quote an argument that "
            "holds a space. A backslash stays as typed. Never shown again, because it may "
            "hold a password."
        ),
        # A `--password` or `--video-password` here must not reach the settings page in
        # plain text, nor — above all — the websocket every guest phone holds, which only a
        # secret's masking keeps it off.
        secret=True,
        advanced=True,
        validate=validate_ytdlp_args,
    )
)

# --- Karaoke ---------------------------------------------------------------------------

register(
    SettingDefinition(
        key="karaoke.player_colors",
        value_type=str,
        default=DEFAULT_SLOT_COLORS_SETTING,
        group="Karaoke",
        # Stored as Ultrastar Deluxe color names separated by commas; the page draws a
        # count and a color per slot, and the sentence is about those.
        description="How many people sing at once, and the microphone color of each.",
        validate=validate_slot_colors,
    )
)
# Two switches and no `validate`: the registry's type check is the whole rule for a bool.
# Not advanced — a host who finds the wishlist unfair reaches for these.
register(
    SettingDefinition(
        key=FAIR_WISHES,
        value_type=bool,
        default=True,
        group="Karaoke",
        description=(
            "On Wishlist (weighted), each further wish of the same person counts a little less."
        ),
    )
)
register(
    SettingDefinition(
        key=REST_SKIPPED,
        value_type=bool,
        default=True,
        group="Karaoke",
        # The host screen's reel alone: a spin on a phone neither marks a song nor
        # weighs one down (`karaoke.reel`).
        description=(
            "A song the reel on the host screen landed on and the room spun past comes up "
            "less often there for half an hour. It is never left out."
        ),
    )
)

# --- Sound -----------------------------------------------------------------------------
# Each of the two switches stands right above the volume of what it switches.

register(
    SettingDefinition(
        key=MASTER_VOLUME,
        value_type=int,
        default=100,
        group="Sound",
        description="Everything the host screen plays. Ultrastar Deluxe has its own volume.",
        validate=validate_volume,
    )
)
register(
    SettingDefinition(
        key=MUSIC_VOLUME,
        value_type=int,
        default=100,
        group="Sound",
        description="The background music between songs.",
        validate=validate_volume,
    )
)
register(
    SettingDefinition(
        key=REEL_PREVIEW,
        value_type=bool,
        default=True,
        group="Sound",
        description=(
            "Plays the song being picked on the host screen while the singers are chosen."
        ),
    )
)
register(
    SettingDefinition(
        key=PREVIEW_VOLUME,
        value_type=int,
        default=100,
        group="Sound",
        description="How loud the song being picked plays.",
        validate=validate_volume,
    )
)
register(
    SettingDefinition(
        key=SOUND_EFFECTS,
        value_type=bool,
        default=True,
        group="Sound",
        description="A whoosh and a thud on the host screen for every new badge.",
    )
)
register(
    SettingDefinition(
        key=EFFECTS_VOLUME,
        value_type=int,
        default=100,
        group="Sound",
        description="How loud Wingman's sound effects are on the host screen.",
        validate=validate_volume,
    )
)

# --- Host screen -----------------------------------------------------------------------

register(
    SettingDefinition(
        key="host.join_url",
        value_type=str,
        default="",
        group="Host screen",
        # The page puts the address this comes out as in front of the sentence
        # (`JoinUrlField`): empty means "guess it", and the guess has to be readable.
        description=(
            "The address in the QR code on the host screen. Leave it empty unless phones "
            "cannot open Wingman."
        ),
        validate=validate_join_url,
    )
)
register(
    SettingDefinition(
        # `updates.service`: off, Wingman sends GitHub nothing at all.
        key=CHECK_FOR_UPDATES,
        value_type=bool,
        default=True,
        group="Host screen",
        description=(
            "Asks GitHub twice a day for a newer Wingman and says so in the corner of the "
            "host screen. Sends nothing about you or the party."
        ),
    )
)

# --- Single sign-on --------------------------------------------------------------------

register(
    SettingDefinition(
        key="auth.oidc_enabled",
        value_type=bool,
        default=False,
        group="Single sign-on",
        description=(
            "Adds a login button for your own login provider, next to Wingman's accounts. "
            "Needs the provider address and the client ID."
        ),
    )
)
register(
    SettingDefinition(
        key="auth.oidc_issuer",
        value_type=str,
        validate=_validate_issuer,
        default="",
        group="Single sign-on",
        description="The provider's issuer URL, such as https://login.example/realms/party.",
    )
)
register(
    SettingDefinition(
        key="auth.oidc_client_id",
        value_type=str,
        default="",
        group="Single sign-on",
        description="The client ID Wingman has at the provider.",
    )
)
register(
    SettingDefinition(
        key="auth.oidc_client_secret",
        value_type=str,
        default="",
        group="Single sign-on",
        # Wingman always sends PKCE, which is what protects the code exchange of a public
        # client: that is why the secret may stay empty.
        description="Leave it empty for a public client. Never shown again once saved.",
        secret=True,
    )
)
register(
    SettingDefinition(
        key="auth.oidc_display_name",
        value_type=str,
        default="SSO",
        group="Single sign-on",
        description="What the login button says, such as the name of your company login.",
    )
)
register(
    SettingDefinition(
        key="auth.oidc_scopes",
        value_type=str,
        default="openid profile",
        group="Single sign-on",
        # The name proposed at a first login is taken from `profile` and `email`.
        description=(
            "What Wingman asks the provider for, separated by spaces. openid is required."
        ),
        advanced=True,
    )
)


class SettingsService:
    """Typed access to setting values. Unknown keys and wrong types raise."""

    def __init__(
        self,
        session: AsyncSession,
        definitions: Mapping[str, SettingDefinition] | None = None,
        computed_defaults: Mapping[str, ComputedDefault] | None = None,
    ) -> None:
        self._session = session
        self._definitions = DEFINITIONS if definitions is None else definitions
        self._computed = COMPUTED_DEFAULTS if computed_defaults is None else computed_defaults

    @property
    def definitions(self) -> Mapping[str, SettingDefinition]:
        return self._definitions

    def definition(self, key: str) -> SettingDefinition:
        definition = self._definitions.get(key)
        if definition is None:
            raise UnknownSettingError(key)
        return definition

    def default(self, key: str) -> SettingValue:
        """What a reset gives: the computed default where there is one now, else the
        definition's own."""
        definition = self.definition(key)
        computed = self._computed.get(key)
        value = None if computed is None else computed.value()
        return definition.default if value is None else value

    async def get(self, key: str) -> SettingValue:
        definition = self.definition(key)
        row = await self._session.get(Setting, key)
        return definition.default if row is None else self._decode(definition, row.value)

    async def all(self) -> dict[str, SettingValue]:
        stored = {row.key: row.value for row in (await self._session.scalars(select(Setting)))}
        return {
            key: self._decode(definition, stored[key]) if key in stored else definition.default
            for key, definition in self._definitions.items()
        }

    async def stored_keys(self) -> set[str]:
        """Keys that have a stored value — the rest answer with their default."""
        return set(await self._session.scalars(select(Setting.key)))
        if definition.normalize is not None and type(value) is definition.value_type:
            value = definition.normalize(value)

    async def set(self, key: str, value: SettingValue) -> SettingValue:
        definition = self.definition(key)
        checked = self._check(definition, value)
        await self._store(key, checked)
        # The name only, never the value: a password and a client secret are settings too. A
        # volume is a slider on every phone's player, written on each pause in the drag, so a
        # line per write is noise and not news.
        logger.log(
            logging.DEBUG if key in VOLUME_KEYS else logging.INFO, "Setting '%s' changed", key
        )
        return checked

    async def store_computed_default(self, key: str) -> SettingValue | None:
        """Store the setting's `ComputedDefault` once it has been prepared, and return it.
        `None`, with nothing written, while there is none or it could not be prepared."""
        definition = self.definition(key)
        computed = self._computed.get(key)
        value = None if computed is None else computed.value()
        if computed is None or value is None:
            return None
        checked = self._check(definition, value)
        if computed.prepare is not None and not await computed.prepare(checked):
            return None
        await self._store(key, checked)
        return checked

    async def _store(self, key: str, value: SettingValue) -> None:
        """One statement, never a look and then an insert: two browsers may write the same
        setting for the first time at once, and the second one is an update."""
        stored = json.dumps(value)
        statement = (
            insert(Setting)
            .values(key=key, value=stored)
            .on_conflict_do_update(index_elements=[Setting.key], set_={"value": stored})
            .returning(Setting)
        )
        # `populate_existing`: a row this session has read already takes the new value.
        await self._session.scalars(statement, execution_options={"populate_existing": True})
        await self._session.commit()

    async def reset(self, key: str) -> SettingValue:
        """Back to what a fresh install has: the computed default stored where there is one
        and it could be prepared, otherwise no stored value, so the definition's applies."""
        definition = self.definition(key)
        value = await self.store_computed_default(key)
        if value is None:
            await self._session.execute(delete(Setting).where(Setting.key == key))
            await self._session.commit()
            value = definition.default
        logger.info("Setting '%s' reset to its default", key)
        return value

    @staticmethod
    def _check(definition: SettingDefinition, value: object) -> SettingValue:
        checked: SettingValue
        # `type() is` on purpose: isinstance(True, int) is True, and a bool is not an int here.
        if type(value) is definition.value_type:
            checked = value
        elif definition.value_type is float and type(value) is int:
            checked = float(value)
        else:
            raise SettingTypeError(definition.key, definition.value_type, type(value))
        if definition.choices is not None and checked not in definition.choices:
            offered = ", ".join(choice or "empty" for choice in definition.choices)
            raise SettingValueError(definition.key, f"Choose one of: {offered}.")
        if definition.validate is not None:
            try:
                definition.validate(checked)
            except ValueError as error:
                raise SettingValueError(definition.key, str(error)) from error
        return checked

    def _decode(self, definition: SettingDefinition, raw: str) -> SettingValue:
        try:
            value = json.loads(raw)
            if definition.bounds is not None and type(value) is int:
                least, most = definition.bounds
                value = min(max(value, least), most)
            return self._check(definition, value)
        except (json.JSONDecodeError, SettingTypeError, SettingValueError):
            logger.warning(
                "stored value of '%s' does not match its definition, falling back to the default",
                definition.key,
            )
            return definition.default
