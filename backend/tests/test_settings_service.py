import asyncio
import json

import pytest
from httpx import AsyncClient
from sqlalchemy import func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from ultrastar_wingman.downloads.media import COOKIES_SETTING
from ultrastar_wingman.karaoke import usdx_paths  # noqa: F401 - gives songs.directory its default
from ultrastar_wingman.karaoke.weighting import FAIR_WISHES, REST_SKIPPED
from ultrastar_wingman.settings import (
    COMPUTED_DEFAULTS,
    DEFINITIONS,
    ComputedDefault,
    Setting,
    SettingDefinition,
    SettingsService,
    SettingTypeError,
    SettingValue,
    SettingValueError,
    UnknownSettingError,
    compute_default,
)


def _even(value: SettingValue) -> None:
    if int(value) % 2:
        raise ValueError("must be even")


TEST_DEFINITIONS = {
    definition.key: definition
    for definition in [
        SettingDefinition(
            key="test.text",
            value_type=str,
            default="hello",
            group="Test",
            description="A string.",
        ),
        SettingDefinition(
            key="test.count", value_type=int, default=3, group="Test", description="An int."
        ),
        SettingDefinition(
            key="test.enabled", value_type=bool, default=False, group="Test", description="A bool."
        ),
        SettingDefinition(
            key="test.ratio", value_type=float, default=0.5, group="Test", description="A float."
        ),
        SettingDefinition(
            key="test.pairs",
            value_type=int,
            default=2,
            group="Test",
            description="An int with a rule of its own.",
            validate=_even,
        ),
        SettingDefinition(
            key="test.choice",
            value_type=str,
            default="",
            group="Test",
            description="One of a list.",
            choices=("", "red", "blue"),
        ),
    ]
}


def make_service(session: AsyncSession) -> SettingsService:
    return SettingsService(session, TEST_DEFINITIONS)


async def test_get_falls_back_to_the_definition_default(session: AsyncSession) -> None:
    service = make_service(session)
    assert await service.get("test.text") == "hello"
    assert await service.get("test.count") == 3
    assert await service.get("test.enabled") is False
    assert await service.get("test.ratio") == 0.5


async def test_all_merges_stored_values_with_defaults(session: AsyncSession) -> None:
    service = make_service(session)
    await service.set("test.count", 7)
    assert await service.all() == {
        "test.text": "hello",
        "test.count": 7,
        "test.enabled": False,
        "test.ratio": 0.5,
        "test.pairs": 2,
        "test.choice": "",
    }


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("test.text", "changed"),
        ("test.count", 42),
        ("test.enabled", True),
        ("test.ratio", 1.25),
    ],
)
async def test_set_then_get_keeps_the_value_and_its_type(
    session: AsyncSession, key: str, value: SettingValue
) -> None:
    service = make_service(session)
    assert await service.set(key, value) == value
    stored = await service.get(key)
    assert stored == value
    assert type(stored) is type(value)


async def test_int_is_accepted_for_a_float_setting(session: AsyncSession) -> None:
    service = make_service(session)
    assert await service.set("test.ratio", 2) == 2.0
    assert type(await service.get("test.ratio")) is float


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("test.text", 5),
        ("test.count", "many"),
        ("test.count", True),  # a bool is not an int here
        ("test.enabled", 1),
        ("test.ratio", "fast"),
    ],
)
async def test_set_rejects_a_wrong_type(session: AsyncSession, key: str, value: object) -> None:
    with pytest.raises(SettingTypeError):
        await make_service(session).set(key, value)  # type: ignore[arg-type]


async def test_a_definitions_own_rule_is_enforced(session: AsyncSession) -> None:
    """The type is not always the whole truth — a definition may carry its own validator."""
    service = make_service(session)
    assert await service.set("test.pairs", 4) == 4

    with pytest.raises(SettingValueError, match="must be even"):
        await service.set("test.pairs", 5)
    assert await service.get("test.pairs") == 4


async def test_a_stored_value_the_rule_rejects_falls_back_to_the_default(
    session: AsyncSession,
) -> None:
    """Only reachable by editing the database by hand — but a bad row must not crash
    whatever reads the setting."""
    session.add(Setting(key="test.pairs", value="7"))
    await session.commit()

    assert await make_service(session).get("test.pairs") == 2


async def test_reset_drops_the_stored_value(session: AsyncSession) -> None:
    service = make_service(session)
    await service.set("test.text", "changed")
    assert await service.stored_keys() == {"test.text"}

    assert await service.reset("test.text") == "hello"
    assert await service.get("test.text") == "hello"
    assert await service.stored_keys() == set()


async def test_reset_of_an_untouched_setting_is_a_no_op(session: AsyncSession) -> None:
    assert await make_service(session).reset("test.count") == 3


class Computed:
    """A computed default whose value and whose preparing a test steers."""

    def __init__(self, value: SettingValue | None, prepares: bool = True) -> None:
        self.value = value
        self.prepares = prepares
        self.prepared: list[SettingValue] = []

    def default(self) -> ComputedDefault:
        async def prepare(value: SettingValue) -> bool:
            self.prepared.append(value)
            return self.prepares

        return ComputedDefault(value=lambda: self.value, prepare=prepare)


def computed_service(session: AsyncSession, computed: Computed) -> SettingsService:
    return SettingsService(session, TEST_DEFINITIONS, {"test.text": computed.default()})


async def test_a_computed_default_is_what_a_reset_stores(session: AsyncSession) -> None:
    """What a fresh install of this Wingman starts out with: stored, so every reader reads it,
    and reported as the default, so nothing offers to reset it again."""
    computed = Computed("D:/usdx/songs")
    service = computed_service(session, computed)
    await service.set("test.text", "C:/elsewhere")

    assert service.default("test.text") == "D:/usdx/songs"
    assert await service.reset("test.text") == "D:/usdx/songs"
    assert computed.prepared == ["D:/usdx/songs"]
    assert await service.get("test.text") == "D:/usdx/songs"
    assert await service.stored_keys() == {"test.text"}


async def test_a_computed_default_that_cannot_be_prepared_stores_nothing(
    session: AsyncSession,
) -> None:
    computed = Computed("Z:/usdx/songs", prepares=False)
    service = computed_service(session, computed)
    await service.set("test.text", "C:/elsewhere")

    assert await service.reset("test.text") == "hello"
    assert await service.get("test.text") == "hello"
    assert await service.stored_keys() == set()
    # Still the default the page names: a reset is how the host tries again.
    assert service.default("test.text") == "Z:/usdx/songs"


async def test_without_a_computed_value_the_definition_s_default_applies(
    session: AsyncSession,
) -> None:
    computed = Computed(None)
    service = computed_service(session, computed)
    await service.set("test.text", "changed")

    assert service.default("test.text") == "hello"
    assert await service.store_computed_default("test.text") is None
    assert await service.get("test.text") == "changed"
    assert await service.reset("test.text") == "hello"
    assert computed.prepared == []
    assert await service.stored_keys() == set()


async def test_a_computed_default_is_held_to_the_definition(session: AsyncSession) -> None:
    service = computed_service(session, Computed(5))

    with pytest.raises(SettingTypeError):
        await service.reset("test.text")


def test_a_computed_default_belongs_to_a_registered_setting_once() -> None:
    with pytest.raises(UnknownSettingError):
        compute_default("test.nope", ComputedDefault(value=lambda: None))
    # `karaoke.usdx_paths` gives the songs folder its own, at import.
    assert "songs.directory" in COMPUTED_DEFAULTS
    with pytest.raises(ValueError, match="already has"):
        compute_default("songs.directory", ComputedDefault(value=lambda: None))


async def test_unknown_key_raises(session: AsyncSession) -> None:
    service = make_service(session)
    with pytest.raises(UnknownSettingError):
        await service.get("test.nope")
    with pytest.raises(UnknownSettingError):
        await service.set("test.nope", "x")
    with pytest.raises(UnknownSettingError):
        await service.reset("test.nope")


async def test_a_setting_with_choices_takes_those_and_nothing_else(session: AsyncSession) -> None:
    service = make_service(session)
    for choice in ("red", "", "blue"):
        assert await service.set("test.choice", choice) == choice

    with pytest.raises(SettingValueError, match="Choose one of: empty, red, blue"):
        await service.set("test.choice", "Red")
    with pytest.raises(SettingTypeError):
        await service.set("test.choice", 1)
    assert await service.get("test.choice") == "blue"


async def test_a_stored_value_that_is_no_choice_any_more_reads_as_the_default(
    session: AsyncSession,
) -> None:
    session.add(Setting(key="test.choice", value='"green"'))
    await session.commit()
    assert await make_service(session).get("test.choice") == ""


def test_the_cookies_browser_follows_the_usdb_account_and_is_no_secret() -> None:
    # The USDB account moved into Downloads and leads it: nothing is searched without it.
    # The browser comes next, before everything a host changes by taste.
    downloads = [one.key for one in DEFINITIONS.values() if one.group == "Downloads"]
    assert downloads[:3] == ["usdb.username", "usdb.password", COOKIES_SETTING]
    definition = DEFINITIONS[COOKIES_SETTING]
    assert definition.default == ""
    assert definition.choices is not None and definition.choices[:2] == ("", "firefox")
    assert not definition.advanced
    assert not definition.secret


@pytest.mark.parametrize(
    "value",
    ["Firefox", "firefox:Work", "firefox::Personal", "chrome+gnomekeyring", " ", "netscape"],
)
async def test_the_cookies_browser_is_a_plain_name_off_the_list(
    session: AsyncSession, value: str
) -> None:
    with pytest.raises(SettingValueError):
        await SettingsService(session).set(COOKIES_SETTING, value)


@pytest.mark.parametrize("value", [1, 2, 10])
async def test_downloads_at_once_takes_what_the_worker_can(
    session: AsyncSession, value: int
) -> None:
    assert await SettingsService(session).set("downloads.parallel", value) == value


@pytest.mark.parametrize("value", [0, -3, 11, 999])
async def test_a_number_of_downloads_out_of_range_is_refused(
    session: AsyncSession, value: int
) -> None:
    with pytest.raises(SettingValueError) as refused:
        await SettingsService(session).set("downloads.parallel", value)
    assert refused.value.reason == "Enter a whole number from 1 to 10."


@pytest.mark.parametrize(("stored", "read"), [("16", 10), ("0", 1), ("-3", 1), ("10", 10)])
async def test_a_number_of_downloads_stored_before_the_rule_reads_as_the_nearest_allowed(
    session: AsyncSession, stored: str, read: int
) -> None:
    session.add(Setting(key="downloads.parallel", value=stored))
    await session.commit()
    service = SettingsService(session)
    assert await service.get("downloads.parallel") == read
    assert (await service.all())["downloads.parallel"] == read


async def test_a_value_stored_before_its_rule_reads_as_the_default(session: AsyncSession) -> None:
    session.add(Setting(key="downloads.parallel", value='"many"'))
    session.add(Setting(key="usdb.base_url", value='"not a url"'))
    session.add(Setting(key="host.join_url", value='"htp:/bad"'))
    await session.commit()
    service = SettingsService(session)
    assert await service.get("downloads.parallel") == 2
    assert await service.get("usdb.base_url") == "https://usdb.animux.de"
    assert (await service.all())["host.join_url"] == ""


@pytest.mark.parametrize(
    ("key", "typed", "stored"),
    [
        ("usdx.base_path", r'"C:\Games\UltraStar Deluxe"', r"C:\Games\UltraStar Deluxe"),
        ("usdx.base_path", r"C:\Games\USDX\ultrastardx.exe", r"C:\Games\USDX"),
        ("usdx.base_path", r' "C:\Games\USDX\UltraStarDX.EXE" ', r"C:\Games\USDX"),
        ("usdx.base_path", "C:/Games/USDX/ultrastardx.exe", "C:/Games/USDX"),
        ("usdx.base_path", r"C:\ultrastardx.exe", "C:\\"),
        ("usdx.base_path", "/ultrastardx.exe", "/"),
        ("usdx.base_path", r"C:\Games\my-ultrastardx.exe", r"C:\Games\my-ultrastardx.exe"),
        ("usdx.base_path", "", ""),
        # The program is what this one is for.
        ("usdx.executable", r'"C:\USDX\ultrastardx.exe"', r"C:\USDX\ultrastardx.exe"),
        ("songs.directory", r'"D:\My Songs" ', r"D:\My Songs"),
        ("songs.additional_directories", '"D:\\a b"\n E:\\c ', "D:\\a b\nE:\\c"),
        ("downloads.ytdlp_path", r'"C:\my tools\yt-dlp.exe"', r"C:\my tools\yt-dlp.exe"),
        ("downloads.ffmpeg", "ffmpeg", "ffmpeg"),
        # Not a path, so stored as typed.
        ("usdb.password", ' "quoted" ', ' "quoted" '),
    ],
)
async def test_a_path_is_stored_the_way_a_program_takes_it(
    session: AsyncSession, key: str, typed: str, stored: str
) -> None:
    service = SettingsService(session)
    assert await service.set(key, typed) == stored
    assert await service.get(key) == stored


async def test_a_path_stored_before_is_read_as_it_is(session: AsyncSession) -> None:
    session.add(Setting(key="songs.directory", value=json.dumps('"D:/songs"')))
    await session.commit()
    assert await SettingsService(session).get("songs.directory") == '"D:/songs"'


async def test_the_answer_to_a_write_is_the_path_that_was_stored(client: AsyncClient) -> None:
    """The settings page puts the answer in the field."""
    response = await client.patch(
        "/api/v1/settings/usdx.base_path", json={"value": '"C:/USDX/ultrastardx.exe"'}
    )
    assert response.json()["value"] == "C:/USDX"


def test_a_description_is_short_enough_to_stand_under_its_field() -> None:
    """docs/dev/documentation.md section 11 asks for about 90 characters."""
    assert {key: d.description for key, d in DEFINITIONS.items() if len(d.description) > 120} == {}


async def test_two_first_writes_of_one_setting_at_once_both_succeed(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    """Enter and the blur that followed it once sent two PATCHes for a setting without a
    row: both looked, both inserted, and one died on the primary key."""

    async def write(number: int) -> SettingValue:
        async with session_factory() as session:
            return await make_service(session).set("test.count", number)

    assert await asyncio.gather(*(write(number) for number in range(8))) == list(range(8))

    async with session_factory() as session:
        assert await session.scalar(select(func.count()).select_from(Setting)) == 1
        assert await make_service(session).get("test.count") in range(8)


async def test_a_write_reaches_a_row_the_session_has_read_already(session: AsyncSession) -> None:
    service = make_service(session)
    await service.set("test.count", 5)
    assert await service.get("test.count") == 5
    await service.set("test.count", 6)
    assert await service.get("test.count") == 6
    assert (await service.all())["test.count"] == 6


async def test_value_survives_a_new_session(
    session_factory: async_sessionmaker[AsyncSession],
) -> None:
    async with session_factory() as session:
        await make_service(session).set("test.text", "persisted")
    async with session_factory() as session:
        assert await make_service(session).get("test.text") == "persisted"


@pytest.mark.parametrize("key", [FAIR_WISHES, REST_SKIPPED])
def test_the_reel_s_two_switches_are_karaoke_booleans_on_by_default(key: str) -> None:
    """Drawn as two plain toggles under Karaoke: no rule beyond the type, nothing folded
    away, and on — the rule the party asked for, not one it has to find."""
    definition = DEFINITIONS[key]
    assert definition.value_type is bool
    assert definition.default is True
    assert definition.group == "Karaoke"
    assert definition.validate is None
    assert not definition.advanced
    assert not definition.secret


def test_the_reel_s_switches_follow_the_player_colors() -> None:
    keys = list(DEFINITIONS)
    start = keys.index("karaoke.player_colors")
    assert keys[start + 1 : start + 3] == [FAIR_WISHES, REST_SKIPPED]


@pytest.mark.parametrize(
    "stored",
    [
        "[" * 200_000,
        "1" * 5000,
        '"\\ud800"',
        "",
        b"\xff\xfe\xfd",
    ],
)
async def test_a_value_nothing_can_read_is_the_default(
    session: AsyncSession, stored: str | bytes, caplog: pytest.LogCaptureFixture
) -> None:
    """The start reads settings, and must not end over one."""
    await session.execute(
        text("INSERT INTO settings (key, value) VALUES ('test.text', :value)"), {"value": stored}
    )
    service = SettingsService(session, TEST_DEFINITIONS)

    assert await service.get("test.text") == "hello"
    assert (await service.all())["test.text"] == "hello"
    assert "does not match its definition" in caplog.text
