"""Typed WebSocket event bus (server to client only)."""

import logging
from datetime import datetime
from typing import Literal

from fastapi import WebSocket
from pydantic import BaseModel

from .achievements.schema import EarnedByPlayer
from .downloads.schema import DownloadRead, LoudnessPassRead
from .karaoke.schema import CurrentSing, ScoreRead, SelectionRead
from .music.schema import MusicRead

logger = logging.getLogger(__name__)


class Event(BaseModel):
    """Base event. `event` is the name clients switch on."""

    event: str


class ServerReady(Event):
    event: Literal["server.ready"] = "server.ready"
    version: str


class SettingChanged(Event):
    """A setting was changed or reset. `value` is always null, for every setting: the socket is
    open to anonymous clients, while reading a setting takes `settings.view`, and a folder names
    the host's Windows account as surely as `usdb.username` names their USDB one. A listener
    asks again for what it may read. The field stays because it is documented; its type is what
    keeps a value from ever being put in it."""

    event: Literal["setting.changed"] = "setting.changed"
    key: str
    value: None = None


class SongsScanStarted(Event):
    event: Literal["songs.scan_started"] = "songs.scan_started"


class SongsScanFinished(Event):
    event: Literal["songs.scan_finished"] = "songs.scan_finished"
    added: int
    removed: int
    updated: int
    total: int


class SongDeleted(Event):
    """One song was deleted from the library, files and all. The id alone: every listing
    that carried it has to be fetched again anyway, and the row is gone from all of them.
    None for a song a tag hid from guests: its id would name it as much as before."""

    event: Literal["songs.deleted"] = "songs.deleted"
    song_id: str | None


class SongUpdated(Event):
    """A song's metadata was corrected — a wrong title, a missing year. No payload: every
    socket gets this, a guest's included, and a song a tag hides from guests must not ride
    along, not even as its id, which names the song at its source. A listener fetches
    `GET /songs` again, which leaves out what the caller may not see."""

    event: Literal["songs.updated"] = "songs.updated"


class DownloadUpdated(Event):
    """Every state change of a download, plus throttled progress while it runs.

    This and the download list (`GET /downloads`) name a song even when a tag hides it from
    guests, which is accepted (the owner's decision of 2026-12-24)."""

    event: Literal["download.updated"] = "download.updated"
    download: DownloadRead


class LoudnessChanged(Event):
    """The pass that evens out the loudness of the songs already in the library started,
    moved on to the next song, began or stopped waiting for a song being sung, was asked
    to stop, or ended. At most one message per song, which is a second or so.

    The state without the song in hand (`LoudnessPassRead`): every socket gets this, a
    guest's included, and a song a tag hides from guests must not ride along. The Settings
    page asks `GET /downloads/loudness` for the song."""

    event: Literal["loudness.changed"] = "loudness.changed"
    loudness: LoudnessPassRead


class KaraokeStarted(Event):
    event: Literal["karaoke.started"] = "karaoke.started"
    sing: CurrentSing


class KaraokeEnded(Event):
    event: Literal["karaoke.ended"] = "karaoke.ended"
    sing_id: str
    song_id: str


class SelectionChanged(Event):
    """The player selection changed, or there is none any more (`selection` is null).

    Sent on every change: a selection opened or taken over, a slot the phone moved, a card
    put on the selector or taken off it, the countdown before an automatic start, and the
    selection ending — started, cancelled, or dropped for standing untouched too long.

    The whole selection rides along, because both readers of it draw the thing itself: the
    host screen shows the song and the slots filling up, and a phone that reloaded catches
    up without asking. The opener's token stays out of it — the socket is open to anonymous
    clients, and that token is what may start the song — and so do the numbers of the cards
    on the slots and the playlist a spin draws from (`SelectionRead`).
    """

    event: Literal["selection.changed"] = "selection.changed"
    selection: SelectionRead | None


class ScoresRecorded(Event):
    """Sent right after `karaoke.ended`, and only when USDX actually scored something."""

    event: Literal["scores.recorded"] = "scores.recorded"
    sing_id: str
    scores: list[ScoreRead]


class ScoresChanged(Event):
    """A recorded score was put on another singer or removed (`stats.moderate`).

    Deliberately not `scores.recorded`: nothing was just sung, and that event un-dismisses
    the host screen's results panel — a correction hours later must not throw the last
    song's scoreboard back onto the TV. Ids only, like the other "something changed" events:
    every listener refetches whichever list it happens to have open.
    """

    event: Literal["scores.changed"] = "scores.changed"
    sing_id: str


class SessionsChanged(Event):
    """A party was named (`stats.manage`), or kept out of the Scores page's party picker,
    or put back (`stats.hide`).

    No payload, for the same reason `tags.changed` has none: what the listing holds is
    decided per caller — a reader without `stats.hide` never sees a hidden party, and one
    who holds it can ask for them — and the bus does not know who is on the other end.
    Every client fetches `GET /stats/sessions` again and gets its own answer.

    Deliberately not `scores.changed`: no score moved, and nothing about any party's
    numbers is different. Naming and hiding reach that one listing and nothing else.
    """

    event: Literal["sessions.changed"] = "sessions.changed"


class PlayersChanged(Event):
    """What `GET /players` answers is different: a player was added, hidden or put back,
    deleted, given a picture — uploaded, or the identity provider's — or became or stopped
    being an account's.

    No payload: the `tags.changed` reasoning, and the players list is small, so a listener
    refetches it. It exists for the host screen, which stays open all evening and draws the
    standing's and the results' avatars from that list: without this, somebody who joined
    or set a picture after the TV was turned on stayed an initial there until a reload,
    while the selection and the badges — which carry their own `PlayerRead` — drew the
    picture.
    """

    event: Literal["players.changed"] = "players.changed"


class AchievementsEarned(Event):
    """What a finished sing just earned, for everybody it earned something.

    One event per **sing**, not per player: the host screen choreographs the whole sequence
    out of one payload — whose badges come first, how long the row stays — and a stream of
    per-player events would make that animation racy, with the second singer's arrival
    landing in the middle of the first singer's row.

    The achievements in it are **unmasked**, `hidden` ones included: earning one is what
    reveals it, and the scores it was earned from are already on the bus. `definition` is
    left out all the same — the bus is open to anonymous clients, and what a hidden
    achievement asks for is the surprise itself.

    Sent only when something was newly earned; a party where nobody crossed a line is silent.
    """

    event: Literal["achievements.earned"] = "achievements.earned"
    sing_id: str
    players: list[EarnedByPlayer]


class AchievementsChanged(Event):
    """The catalogue itself changed: one was created, edited, deleted, had its picture
    replaced or removed, or the three options were retimed.

    No payload, for the same reason `tags.changed` has none: what a listener may see of the
    catalogue is masked per caller — a `hidden` one is blank for everybody who has not earned
    it — and the bus does not know who is on the other end. Every client refetches
    `GET /achievements`, which masks for whoever asks.

    Not the same event as `achievements.earned`: that one says somebody *reached* something
    and belongs to a sing. This one says the thing itself is different now. A recomputation
    pass finishing broadcasts neither — it has no sing to name, and the write that started it
    already sent this.
    """

    event: Literal["achievements.changed"] = "achievements.changed"


class WishlistUpdated(Event):
    """One song's wish count changed: somebody wished for it, took the wish back, or logged
    in and brought their guest wishes along — or the song started, or was taken off the
    wishlist for everybody, or deleted, which drop every wish for it — or a wisher's player
    was hidden or shown again, which takes their wish out of the count or puts it back, or a
    delete took the song off the list and left its files, which hides its wishes until the
    song is back.
    `count` is what everybody's listing counts, and 0 when the last such wish is gone.
    `song_id` is None for a song a tag hides from guests (`tags.service.public_song_id`):
    every socket gets this, so a listener fetches the wishlist again."""

    event: Literal["wishlist.updated"] = "wishlist.updated"
    song_id: str | None
    count: int
    latest: datetime | None = None


class PlaylistsChanged(Event):
    """A playlist was created, changed, shared, followed, copied or deleted. Ids only —
    the bus is anonymous, and who may see the list is decided when the client asks for it.
    `playlist_id` is None when several changed at once (an account being deleted)."""

    event: Literal["playlists.changed"] = "playlists.changed"
    playlist_id: str | None = None


class TagsChanged(Event):
    """A tag was created, edited, deleted, or had its permission rows replaced. No payload:
    what a listener may see of the tags depends on who it is, which the bus does not know."""

    event: Literal["tags.changed"] = "tags.changed"


class GroupsChanged(Event):
    """A permission group was created, renamed, had its capabilities set or was deleted, or
    somebody was put in a group or taken out of one (docs/dev/permission-groups.md §4). No
    payload, the `tags.changed` precedent: what a reader may know about groups depends on who
    they are. Every open page reads `/auth/me` again on it, so a right given or taken shows
    without a reload. Not sent when an account is registered or deleted: that moves only a
    member count, and `players.changed` already goes out for both."""

    event: Literal["groups.changed"] = "groups.changed"


class SongTagsChanged(Event):
    """One song was tagged or untagged. Ids only, for the same reason: a client that may
    not view the tag learns nothing from the pair it cannot resolve. `song_id` is None for
    a song a tag hides from guests before or after the change."""

    event: Literal["song_tags.changed"] = "song_tags.changed"
    song_id: str | None
    tag_id: str


class CommentsChanged(Event):
    """One song's comments changed: somebody said something, took it back, or a moderator
    removed it. `count` is what the song's badge shows — the bodies themselves are not on
    the bus, so a listener refetches the list it happens to have open. `song_id` is None for
    a song a tag hides from guests."""

    event: Literal["comments.changed"] = "comments.changed"
    song_id: str | None
    count: int


class DevicesChanged(Event):
    """Something about the player selector devices is different: one was added, renamed,
    mapped or forgotten, a card was assigned or forgotten, one of the three options was
    changed, a device came online or went offline, or a report moved a card or a button
    counter.

    No payload, the `tags.changed` reasoning again: the whole answer of `GET /devices` is
    live state stitched onto rows, so a listener refetches it (and `GET /devices/settings`
    beside it) rather than patching a row it holds. Two listeners exist, the admin page and
    the setup wizard, and both hold the whole list open. A heartbeat that says nothing new
    is never broadcast: a device reports every five seconds, and a socket message per device
    per five seconds is a busy TV for nothing.
    """

    event: Literal["devices.changed"] = "devices.changed"


class MusicChanged(Event):
    """The background music is doing something else: another song, paused or playing again,
    the speakers taken by Ultrastar Deluxe or given back, the host screen arriving or going
    quiet, or one of the options changed.

    The whole state rides along, the `selection.changed` reasoning: the host screen drives
    its audio element straight off this, and a phone that just reloaded catches up without
    asking. Nothing in `MusicRead` is something a guest may not see — the song was picked as
    a guest, and the sink's own id is only ever answered to the tab that registered.

    A plain progress report is never broadcast. The host reports every five seconds, phones
    work the position out from `position_at` themselves, and a socket message per report is
    the same busy TV `devices.changed` refuses to be. The one exception is the report that
    first carries the song's real length, because that is what a progress bar needs.
    """

    event: Literal["music.changed"] = "music.changed"
    music: MusicRead


class UpdatesChanged(Event):
    """The version check's answer moved: a newer Wingman was found, or the answer was dropped
    because the check was switched off. No payload, the `tags.changed` precedent: the socket
    is open to everybody, and only a reader who may change the settings is told what it
    means (`GET /updates`). The host screen is opened before the first check has answered, so
    without this it would never learn of a release."""

    event: Literal["updates.changed"] = "updates.changed"


class EventBus:
    """Fans events out to all connected sockets."""

    def __init__(self) -> None:
        self._connections: set[WebSocket] = set()

    @property
    def connection_count(self) -> int:
        return len(self._connections)

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        self._connections.add(websocket)

    def disconnect(self, websocket: WebSocket) -> None:
        self._connections.discard(websocket)

    async def broadcast(self, event: Event) -> None:
        message = event.model_dump(mode="json")
        for websocket in list(self._connections):
            try:
                await websocket.send_json(message)
            except Exception:
                # A socket that died between connect and send must not abort the fan-out.
                logger.debug("dropping unreachable websocket", exc_info=True)
                self._connections.discard(websocket)


event_bus = EventBus()
