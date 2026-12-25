"""Karaoke read models. FastAPI-free on purpose: the service builds these for the
event bus, and the event bus must not depend on the routing layer."""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel

from ..auth.model import as_utc
from ..players.schema import PlayerRead
from ..songs.schema import SongRead
from .model import Score

# What the reel may pick a song out of. The phone's Random song page offers the first four
# and its playlist reel the fifth; the player selector's start button is limited to the ones
# that need no account (`devices.settings.RANDOM_SCOPES`).
Scope = Literal["all", "favorites", "wishlist", "weighted", "playlist"]

# Who spun the reel: a phone (`POST /karaoke/selection` with a spin) or the player selector's
# start button. The host screen draws the slot cards for the device's spin alone — a phone's
# spin shows the reel and its result, and the slots belong to the picker that follows.
SpinOrigin = Literal["phone", "device"]


class SlotRead(BaseModel):
    """A singing position of the running song: its color and who is on it."""

    color: str
    player: PlayerRead | None
    # The part of a duet this slot sings, 1 or 2 (`slots.duet_part`); None for any other song.
    # Defaulted so the generated client keeps the field optional, like `SelectionRead.spin`.
    part: int | None = None


class CurrentSing(BaseModel):
    sing_id: str
    song: SongRead
    started_at: datetime
    slots: list[SlotRead]


class CurrentSingRead(BaseModel):
    sing: CurrentSing | None


class SelectionSlotRead(BaseModel):
    """A singing position of the open player selection: its color, who stands on it, and
    whether a card lies on its reader.

    `has_card` without a `player` is a card Wingman does not know — somebody put a tag on
    the selector that belongs to nobody, and the slot says so instead of staying empty. The
    card's own number stays here: every anonymous socket gets this, and who holds which card
    is for the devices admin and the card's owner (`devices.api`).
    """

    color: str
    player: PlayerRead | None
    has_card: bool
    # The part of a duet this slot sings, 1 or 2 (`slots.duet_part`), on an empty slot too, so
    # that somebody sees where to stand for it. None while the song is no duet, which a respin
    # can change either way. Defaulted like `SlotRead.part`.
    part: int | None = None


class SpinRead(BaseModel):
    """The reel that picked the selection's song, for a selection the server spun.

    `id` is 1 on opening and one more on every respin: the host screen animates a new spin
    on a new id and nothing else, and `spun_at` is when it started — the phone reveals the
    song when the reel on the TV lands, a fixed few seconds after that. Whose hidden tags and
    hearts the pick was made with is not in here; that stays with the selection, and so does
    the playlist a `playlist` spin draws from, which may be a private one.

    `origin` says who spun (see `SpinOrigin`). `revealed` is set by a press that landed while
    the reel was still running — the room did not want to wait — and both screens settle
    the reel on it at once; false again on every spin and respin. A reel nobody cut short
    settles on its own clock, `spun_at` plus the reveal seconds, and this stays false.
    """

    id: int
    spun_at: datetime
    scope: Scope
    origin: SpinOrigin
    revealed: bool


class SelectionRead(BaseModel):
    """Who is about to sing what, while the song is being set up.

    The opener's token is not in here: this is what the host screen and every other phone
    get, and whoever holds the token is the only one who may move the slots.
    """

    song: SongRead
    slots: list[SelectionSlotRead]
    opened_at: datetime
    updated_at: datetime
    # When the player selector will start the song by itself, while such a countdown is
    # running. None whenever there is none.
    auto_start_at: datetime | None
    # The reel, for a selection whose song the server picked. None for one opened with a
    # song. Defaulted so the generated client keeps the field optional: a selection built by
    # hand (the frontend's tests) predates the spin and is still a selection.
    spin: SpinRead | None = None


class SelectionOpened(BaseModel):
    """The answer to opening a selection: the selection, plus the token that owns it. The
    only time that token is readable."""

    selection: SelectionRead
    token: str


class CurrentSelectionRead(BaseModel):
    selection: SelectionRead | None


class ScoreRead(BaseModel):
    id: int
    sing_id: str
    player_id: str | None
    player_name: str
    score: int
    difficulty: int | None
    # Where this score came in among the scores of its own sing (`1` is the best, ties share
    # it) and how many scores that sing had. Written when the sing was recorded and never
    # corrected afterwards, so they are what happened that evening and not what the rows say
    # today — see `model.Score`. Both NULL together for a score old enough that migration
    # 0026's backfill could not reach it.
    placement: int | None
    field_size: int | None
    recorded_at: datetime


def read_score(score: Score) -> ScoreRead:
    return ScoreRead(
        id=score.id,
        sing_id=score.sing_id,
        player_id=score.player_id,
        player_name=score.player_name,
        score=score.score,
        difficulty=score.difficulty,
        placement=score.placement,
        field_size=score.field_size,
        # SQLite drops the offset on write, so a score read back is naive. Everything we
        # write is UTC — see `as_utc`.
        recorded_at=as_utc(score.recorded_at),
    )
