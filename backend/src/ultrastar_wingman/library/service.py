"""Wishlist, favorites and playlists. Knows nothing about FastAPI.

A wishlist owner is passed around as the pair `(user_id, guest_id)` with exactly one of
them set — the FastAPI dependency that resolves it lives in `auth.deps`, which this module
must not import.
"""

import logging
from collections import Counter
from collections.abc import Collection, Sequence
from dataclasses import dataclass
from datetime import datetime
from typing import cast

from sqlalchemy import ColumnElement, delete, false, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..auth.model import User, as_utc
from ..events import PlaylistsChanged, WishlistUpdated, event_bus
from ..karaoke.weighting import FAIR_WISHES, wish_weight
from ..players.model import Player
from ..settings import SettingsService
from ..songs.model import Song
from ..songs.schema import read_song
from ..tags import service as tags
from .model import Favorite, Playlist, PlaylistEntry, PlaylistMember, Wish
from .schema import (
    MemberAccess,
    PlaylistAccess,
    PlaylistDetail,
    PlaylistEntryRead,
    PlaylistMemberRead,
    PlaylistRead,
    WishRead,
)

logger = logging.getLogger(__name__)

# Row-level, so it can never be a route dependency: it widens what its holder may do to
# every playlist they can already see, and to none they cannot.
MODERATE_CAPABILITY = "playlists.moderate"

# The member accesses that may add, remove and reorder songs. `admin` also renames,
# shares and deletes; the owner always does everything.
_EDITORS: tuple[str, ...] = ("write", "admin")

# The longest a playlist name may get, copies included.
MAX_NAME_LENGTH = 64

_COPY_SUFFIX = " (copy)"

# How many covers a playlist row's mosaic holds — the client draws a 2x2 of them.
COVER_SONGS = 4


class AlreadyWishedError(ValueError):
    def __init__(self, song_id: str) -> None:
        super().__init__(f"'{song_id}' is already wished for by this caller")
        self.song_id = song_id


class NotWishedError(LookupError):
    def __init__(self, song_id: str) -> None:
        super().__init__(f"this caller has no wish for '{song_id}'")
        self.song_id = song_id


class DuplicateEntryError(ValueError):
    def __init__(self, song_id: str) -> None:
        super().__init__(f"'{song_id}' is already in this playlist")
        self.song_id = song_id


class UnknownEntryError(LookupError):
    def __init__(self, song_id: str) -> None:
        super().__init__(f"'{song_id}' is not in this playlist")
        self.song_id = song_id


class OrderMismatchError(ValueError):
    def __init__(self) -> None:
        super().__init__("the new order must be a permutation of the playlist's songs")


class AlreadyOwnerError(ValueError):
    """The owner is the implicit admin of their own list; a member row would say less."""

    def __init__(self, user_id: str) -> None:
        super().__init__(f"'{user_id}' already owns this playlist")
        self.user_id = user_id


class NotAMemberError(LookupError):
    def __init__(self, user_id: str) -> None:
        super().__init__(f"'{user_id}' is not a member of this playlist")
        self.user_id = user_id


def _owner(user_id: str | None, guest_id: str | None) -> ColumnElement[bool]:
    """Match the wishes of one owner."""
    if user_id is not None:
        return Wish.user_id == user_id
    if guest_id is not None:
        return Wish.guest_id == guest_id
    # An anonymous browser with no cookie yet owns nothing. Falling through to
    # `guest_id IS NULL` would match every account's wishes instead.
    return false()


async def _find_wish(
    session: AsyncSession, song_id: str, user_id: str | None, guest_id: str | None
) -> Wish | None:
    return await session.scalar(
        select(Wish).where(Wish.song_id == song_id, _owner(user_id, guest_id))
    )


def _counted(caller_user_id: str | None) -> ColumnElement[bool]:
    """The wishes that count: every guest's, every account's whose player is not hidden,
    and — for the caller alone — the caller's own, hidden or not.

    A hidden player (`players.service.set_hidden`) is somebody who went home, so their
    wishes leave the shared list and every spin pool. They are filtered, never deleted:
    logging in un-hides the player (`auth.service.start_session`) and the wishes are simply
    back. Only an account's wish leads to a player — `Player.user_id` — so a guest's wish,
    which has no player behind it, always counts, and a player without an account owns no
    wishes to hide. The caller's own wish counts for the caller, so a hidden singer's phone
    still marks what it wished for and can take it back; the reel, the start button and the
    background music pass no caller and never see it.
    """
    hidden_accounts = select(Player.user_id).where(
        Player.hidden.is_(True), Player.user_id.is_not(None)
    )
    counted = or_(Wish.user_id.is_(None), Wish.user_id.not_in(hidden_accounts))
    if caller_user_id is None:
        return counted
    return or_(counted, Wish.user_id == caller_user_id)


async def _aggregate(
    session: AsyncSession, song_id: str, caller_user_id: str | None = None
) -> tuple[int, datetime | None]:
    """A song's wish count and newest wish, under `_counted`'s rule. None at all for a song
    that is not in the library: its wishes wait for it, and no listing has them meanwhile."""
    count, latest = (
        await session.execute(
            select(func.count(), func.max(Wish.created_at))
            .select_from(Wish)
            .join(Song, Song.id == Wish.song_id)
            .where(Wish.song_id == song_id, _counted(caller_user_id))
        )
    ).one()
    return count, None if latest is None else as_utc(latest)


async def _weights(session: AsyncSession, caller_user_id: str | None) -> dict[str, float]:
    """What every wished song weighs on *Wishlist (weighted)*, by song id.

    With `karaoke.fair_wishes` on, one wish weighs `weighting.wish_weight(n)`, `n` being how
    many wishes its owner holds — an account, or a guest's cookie as its own owner — and a
    song weighs the sum of its wishes. Off, a song weighs its count, one per wish.

    `n` is the owner's wishes under `_counted` (so a hidden player owns none in the room's
    pool, but the caller's own count for the caller) whose song is still in the library. It
    does not depend on what a tag hides from whoever reads: a weight is the same number on
    every phone, and whatever a caller leaves out is dropped after the weights are known.
    """
    rows = (
        await session.execute(
            select(Wish.song_id, Wish.user_id, Wish.guest_id)
            .join(Song, Song.id == Wish.song_id)
            .where(_counted(caller_user_id))
        )
    ).all()
    if not await SettingsService(session).get(FAIR_WISHES):
        counts: dict[str, float] = {}
        for song_id, _, _ in rows:
            counts[song_id] = counts.get(song_id, 0.0) + 1.0
        return counts
    owners = [
        ("user", user_id) if user_id is not None else ("guest", guest_id)
        for _, user_id, guest_id in rows
    ]
    held = Counter(owners)
    weights: dict[str, float] = {}
    for (song_id, _, _), owner in zip(rows, owners, strict=True):
        weights[song_id] = weights.get(song_id, 0.0) + wish_weight(held[owner])
    return weights


async def _broadcast(session: AsyncSession, song_id: str) -> None:
    """Announce a song's new wish count, as everybody counts it. `count` is 0 once the last
    counted wish for a song is gone — the UI has to drop the row."""
    count, latest = await _aggregate(session, song_id)
    named = await tags.public_song_id(session, song_id)
    await event_bus.broadcast(WishlistUpdated(song_id=named, count=count, latest=latest))


async def announce_wishes_of(session: AsyncSession, user_id: str) -> None:
    """Announce every song an account wished for, after its player was hidden or shown
    again: those wishes just left the shared count, or came back to it. Nothing goes out
    for an account that wished for nothing."""
    song_ids = set(await session.scalars(select(Wish.song_id).where(Wish.user_id == user_id)))
    for song_id in sorted(song_ids):
        await _broadcast(session, song_id)


async def wishlist(
    session: AsyncSession, user_id: str | None, guest_id: str | None, hidden: frozenset[str]
) -> list[WishRead]:
    """Every wished song, most-wanted first. Aggregated in SQL: the counts are what the
    party votes with, and `mine` is the only per-caller part.

    `hidden` is what a tag's `view_songs` keeps back (`auth.deps.HiddenSongsDep`): such a
    wish drops out of this listing exactly like one whose song left the library. A hidden
    player's wishes are not counted at all (`_counted`), except the caller's own — so the
    reel, the start button and the background music, which pass no caller, never see them.
    """
    mine = set(await session.scalars(select(Wish.song_id).where(_owner(user_id, guest_id))))
    counts = {
        song_id: (count, as_utc(latest))
        for song_id, count, latest in await session.execute(
            select(Wish.song_id, func.count(), func.max(Wish.created_at))
            .where(_counted(user_id))
            .group_by(Wish.song_id)
        )
    }
    weights = await _weights(session, user_id)
    # A wish whose song left the library keeps its row but drops out of the listing.
    songs = await session.scalars(select(Song).where(Song.id.in_(counts)))
    wishes = [
        WishRead(
            song=read_song(song),
            count=counts[song.id][0],
            weight=weights.get(song.id, float(counts[song.id][0])),
            latest=counts[song.id][1],
            mine=song.id in mine,
        )
        for song in songs
        if song.id not in hidden
    ]
    # Most wished for first, then most recently wished for; the id only breaks ties so the
    # order is stable across requests.
    wishes.sort(key=lambda wish: (-wish.count, -wish.latest.timestamp(), wish.song.id))
    return wishes


async def add_wish(
    session: AsyncSession, song: Song, user_id: str | None, guest_id: str | None
) -> WishRead:
    """Wish for a song. Raises `AlreadyWishedError` — two different people wishing for the
    same song is the normal case, the same one twice is not."""
    if await _find_wish(session, song.id, user_id, guest_id) is not None:
        raise AlreadyWishedError(song.id)
    wish = Wish(song_id=song.id, user_id=user_id, guest_id=guest_id)
    session.add(wish)
    await session.commit()
    await _broadcast(session, song.id)
    # Counted as the caller's own listing counts it, which a hidden caller's wish is part of.
    count, _ = await _aggregate(session, song.id, user_id)
    weight = (await _weights(session, user_id)).get(song.id, float(count))
    # Nothing can be newer than the row just written, so this is the aggregate's `latest`.
    return WishRead(
        song=read_song(song),
        count=count,
        weight=weight,
        latest=as_utc(wish.created_at),
        mine=True,
    )


async def remove_wish(
    session: AsyncSession, song_id: str, user_id: str | None, guest_id: str | None
) -> None:
    """Take back the caller's own wish, never anybody else's. Raises `NotWishedError`."""
    wish = await _find_wish(session, song_id, user_id, guest_id)
    if wish is None:
        raise NotWishedError(song_id)
    await session.delete(wish)
    await session.commit()
    await _broadcast(session, song_id)


async def clear_wishes(session: AsyncSession, song_id: str) -> int:
    """Drop every wish for a song, whoever made it, and announce its count of 0 — the
    moderation counterpart to `remove_wish`, and what a starting song does to its wishes
    (`karaoke.service._clear_wishes`). Returns how many went; 0 means the song was not
    wished for at all, and then nothing is announced either.
    """
    wish_ids = list(await session.scalars(select(Wish.id).where(Wish.song_id == song_id)))
    if not wish_ids:
        return 0
    await session.execute(delete(Wish).where(Wish.id.in_(wish_ids)))
    await session.commit()
    await _broadcast(session, song_id)
    logger.debug("every wish for '%s' cleared (%d)", song_id, len(wish_ids))
    return len(wish_ids)


async def announce_song_gone(session: AsyncSession, song_id: str) -> None:
    """Announce that a wished song dropped off the wishlist because it left the library. Its
    wishes stay and are listed again once the song is back. Nothing goes out for a song nobody
    wished for."""
    if await session.scalar(select(Wish.id).where(Wish.song_id == song_id).limit(1)) is None:
        return
    await _broadcast(session, song_id)


async def merge_guest_wishes(session: AsyncSession, guest_id: str, user_id: str) -> None:
    """Hand the wishes of a browser to the account that just logged in from it.

    Called from both the login and the register handler. A song both already had keeps the
    older timestamp, so the wishlist order the party is looking at does not jump around.
    """
    guest_wishes = list(await session.scalars(select(Wish).where(Wish.guest_id == guest_id)))
    if not guest_wishes:
        return
    owned = {
        wish.song_id: wish
        for wish in await session.scalars(select(Wish).where(Wish.user_id == user_id))
    }
    for wish in guest_wishes:
        existing = owned.get(wish.song_id)
        if existing is None:
            wish.user_id = user_id
            wish.guest_id = None
        else:
            existing.created_at = min(as_utc(existing.created_at), as_utc(wish.created_at))
            await session.delete(wish)
    await session.commit()
    logger.debug("merged %d guest wishes into user %s", len(guest_wishes), user_id)
    for song_id in {wish.song_id for wish in guest_wishes}:
        await _broadcast(session, song_id)


async def favorite_song_ids(session: AsyncSession, user_id: str) -> list[str]:
    return list(
        await session.scalars(
            select(Favorite.song_id)
            .where(Favorite.user_id == user_id)
            .order_by(Favorite.created_at, Favorite.song_id)
        )
    )


async def add_favorite(session: AsyncSession, user_id: str, song_id: str) -> None:
    """Idempotent: marking a favorite twice is the same as marking it once."""
    if await session.get(Favorite, (user_id, song_id)) is not None:
        return
    session.add(Favorite(user_id=user_id, song_id=song_id))
    await session.commit()


async def remove_favorite(session: AsyncSession, user_id: str, song_id: str) -> None:
    favorite = await session.get(Favorite, (user_id, song_id))
    if favorite is None:
        return
    await session.delete(favorite)
    await session.commit()


@dataclass(frozen=True)
class Rights:
    """What one caller may do with one playlist.

    Ownership and membership are properties of the row, so none of this can be a route
    dependency — `library.api` builds a `Rights` per request and the routes branch on it.
    """

    # False means the caller is told the playlist does not exist: whose lists exist is
    # not a stranger's business either.
    visible: bool
    my_access: PlaylistAccess | None
    followed: bool
    # Add, remove and reorder songs.
    can_edit: bool
    # Name, description, global flag, members, delete.
    can_manage: bool


def rights_for(
    playlist: Playlist,
    user_id: str | None,
    capabilities: Collection[str],
    member: PlaylistMember | None,
) -> Rights:
    """`member` is the caller's own row, or None — the host session and every guest have
    none, and neither does a stranger looking at a global list."""
    owner = user_id is not None and playlist.owner_user_id == user_id
    access: PlaylistAccess | None = None
    if owner:
        access = "owner"
    elif member is not None:
        access = cast(PlaylistAccess, member.access)
    visible = owner or playlist.is_global or member is not None
    # Moderation follows what can be looked at, so it never opens a list its holder could
    # not already read.
    moderates = visible and MODERATE_CAPABILITY in capabilities
    return Rights(
        visible=visible,
        my_access=access,
        followed=True if owner else (member.followed if member is not None else False),
        can_edit=owner or access in _EDITORS or moderates,
        can_manage=owner or access == "admin" or moderates,
    )


async def member_row(
    session: AsyncSession, playlist_id: str, user_id: str | None
) -> PlaylistMember | None:
    """The caller's own membership of one playlist, or None."""
    if user_id is None:
        return None
    return await session.get(PlaylistMember, (playlist_id, user_id))


async def _owners(
    session: AsyncSession, user_ids: Collection[str]
) -> dict[str, tuple[str, str | None]]:
    """owner id -> (username, player id). Missing when the account was deleted."""
    if not user_ids:
        return {}
    players = {
        user_id: player_id
        for user_id, player_id in await session.execute(
            select(Player.user_id, Player.id).where(Player.user_id.in_(user_ids))
        )
        if user_id is not None
    }
    return {
        user.id: (user.username, players.get(user.id))
        for user in await session.scalars(select(User).where(User.id.in_(user_ids)))
    }


async def _entry_totals(
    session: AsyncSession, playlist_ids: Collection[str]
) -> dict[str, tuple[int, int]]:
    """playlist id -> (song count, seconds).

    Both are joined against `songs`: an entry whose song has left the library is not one
    of the rows the detail hands out, so counting it would make a list of two songs claim
    three. The seconds add up only the songs with a known duration on top of that — one
    unknown song must not make the whole sum unknown.
    """
    if not playlist_ids:
        return {}
    counts = {
        playlist_id: count
        for playlist_id, count in await session.execute(
            select(PlaylistEntry.playlist_id, func.count())
            .join(Song, Song.id == PlaylistEntry.song_id)
            .where(PlaylistEntry.playlist_id.in_(playlist_ids))
            .group_by(PlaylistEntry.playlist_id)
        )
    }
    durations = {
        playlist_id: int(total or 0)
        for playlist_id, total in await session.execute(
            select(PlaylistEntry.playlist_id, func.sum(Song.duration_seconds))
            .join(Song, Song.id == PlaylistEntry.song_id)
            .where(PlaylistEntry.playlist_id.in_(playlist_ids))
            .group_by(PlaylistEntry.playlist_id)
        )
    }
    return {
        playlist_id: (count, durations.get(playlist_id, 0)) for playlist_id, count in counts.items()
    }


async def _cover_song_ids(
    session: AsyncSession, playlist_ids: Collection[str]
) -> dict[str, list[str]]:
    """playlist id -> the first `COVER_SONGS` song ids, in playlist order.

    Ranked in SQL rather than by reading every entry: a listing of long playlists must not
    pull thousands of rows to draw four covers each. Songs that left the library are left
    out, the way the detail's entries are — a cover URL for one would only 404.
    """
    if not playlist_ids:
        return {}
    ranked = (
        select(
            PlaylistEntry.playlist_id.label("playlist_id"),
            PlaylistEntry.song_id.label("song_id"),
            func.row_number()
            .over(
                partition_by=PlaylistEntry.playlist_id,
                order_by=PlaylistEntry.position,
            )
            .label("rank"),
        )
        .join(Song, Song.id == PlaylistEntry.song_id)
        .where(PlaylistEntry.playlist_id.in_(playlist_ids))
        .subquery()
    )
    covers: dict[str, list[str]] = {}
    for playlist_id, song_id in await session.execute(
        select(ranked.c.playlist_id, ranked.c.song_id)
        .where(ranked.c.rank <= COVER_SONGS)
        .order_by(ranked.c.playlist_id, ranked.c.rank)
    ):
        covers.setdefault(playlist_id, []).append(song_id)
    return covers


def _read_playlist(
    playlist: Playlist,
    rights: Rights,
    owners: dict[str, tuple[str, str | None]],
    totals: dict[str, tuple[int, int]],
    covers: dict[str, list[str]],
    contains: bool | None,
) -> PlaylistRead:
    owner_username, owner_player_id = owners.get(playlist.owner_user_id, (None, None))
    song_count, duration_seconds = totals.get(playlist.id, (0, 0))
    return PlaylistRead(
        id=playlist.id,
        name=playlist.name,
        description=playlist.description,
        is_global=playlist.is_global,
        owner_username=owner_username,
        owner_player_id=owner_player_id,
        song_count=song_count,
        duration_seconds=duration_seconds,
        cover_song_ids=covers.get(playlist.id, []),
        my_access=rights.my_access,
        followed=rights.followed,
        can_edit=rights.can_edit,
        can_manage=rights.can_manage,
        contains=contains,
    )


async def visible_playlists(
    session: AsyncSession,
    user_id: str | None,
    capabilities: Collection[str],
    song_id: str | None = None,
) -> list[PlaylistRead]:
    """Everything the caller may see: their own lists, every list they were named on —
    followed or not, the client groups them — and every global one.

    `song_id` fills `contains` so a song's "add to playlist" picker needs one request
    instead of one per list.
    """
    members = (
        {}
        if user_id is None
        else {
            row.playlist_id: row
            for row in await session.scalars(
                select(PlaylistMember).where(PlaylistMember.user_id == user_id)
            )
        }
    )
    playlists = list(
        await session.scalars(
            select(Playlist)
            .where(
                or_(
                    Playlist.owner_user_id == user_id,
                    Playlist.is_global.is_(True),
                    Playlist.id.in_(list(members)),
                )
            )
            .order_by(func.lower(Playlist.name), Playlist.id)
        )
    )
    owners = await _owners(session, {playlist.owner_user_id for playlist in playlists})
    totals = await _entry_totals(session, [playlist.id for playlist in playlists])
    covers = await _cover_song_ids(session, [playlist.id for playlist in playlists])
    holders = (
        None
        if song_id is None
        else set(
            await session.scalars(
                select(PlaylistEntry.playlist_id).where(PlaylistEntry.song_id == song_id)
            )
        )
    )
    return [
        _read_playlist(
            playlist,
            rights_for(playlist, user_id, capabilities, members.get(playlist.id)),
            owners,
            totals,
            covers,
            None if holders is None else playlist.id in holders,
        )
        for playlist in playlists
    ]


async def read_playlist(
    session: AsyncSession, playlist: Playlist, rights: Rights, contains: bool | None = None
) -> PlaylistRead:
    return _read_playlist(
        playlist,
        rights,
        await _owners(session, [playlist.owner_user_id]),
        await _entry_totals(session, [playlist.id]),
        await _cover_song_ids(session, [playlist.id]),
        contains,
    )


async def read_playlist_detail(
    session: AsyncSession, playlist: Playlist, rights: Rights, hidden: frozenset[str]
) -> PlaylistDetail:
    """`hidden` drops the entries a tag keeps back from this caller. `song_count` and
    `cover_song_ids` on the meta above stay the same for everybody: they are what the row
    in the listing shows, and recomputing them per caller would make two people disagree
    about how long the same playlist is."""
    meta = await read_playlist(session, playlist, rights)
    rows = await _entries(session, playlist.id)
    songs = {
        song.id: song
        for song in await session.scalars(
            select(Song).where(Song.id.in_([row.song_id for row in rows]))
        )
    }
    return PlaylistDetail(
        **meta.model_dump(),
        # An entry whose song left the library is skipped, so the positions the client sees
        # may have gaps even though the stored ones never do.
        entries=[
            PlaylistEntryRead(song=read_song(songs[row.song_id]), position=row.position)
            for row in rows
            if row.song_id in songs and row.song_id not in hidden
        ],
    )


async def _entries(session: AsyncSession, playlist_id: str) -> Sequence[PlaylistEntry]:
    result = await session.scalars(
        select(PlaylistEntry)
        .where(PlaylistEntry.playlist_id == playlist_id)
        .order_by(PlaylistEntry.position)
    )
    return result.all()


async def announce_playlists(playlist_id: str | None = None) -> None:
    """Tell every client one playlist changed — or, with no id, that several did.

    Ids only: the bus is anonymous, so what a listener may see is decided when it asks.
    """
    await event_bus.broadcast(PlaylistsChanged(playlist_id=playlist_id))


class _Unset:
    """Marker for a PATCH field the request did not mention. `None` cannot serve: for a
    nullable column it is a value the caller may well be sending on purpose."""


UNSET = _Unset()


async def create_playlist(
    session: AsyncSession,
    name: str,
    description: str | None,
    is_global: bool,
    owner_user_id: str,
) -> Playlist:
    playlist = Playlist(
        name=name, description=description, is_global=is_global, owner_user_id=owner_user_id
    )
    session.add(playlist)
    await session.commit()
    logger.debug("playlist '%s' created by %s (%s)", name, owner_user_id, playlist.id)
    await announce_playlists(playlist.id)
    return playlist


async def update_playlist(
    session: AsyncSession,
    playlist: Playlist,
    name: str | None = None,
    is_global: bool | None = None,
    description: str | None | _Unset = UNSET,
) -> Playlist:
    if name is not None:
        playlist.name = name
    if is_global is not None:
        playlist.is_global = is_global
    if not isinstance(description, _Unset):
        playlist.description = description
    await session.commit()
    await announce_playlists(playlist.id)
    return playlist


async def delete_playlist(session: AsyncSession, playlist: Playlist) -> None:
    playlist_id = playlist.id
    await session.execute(delete(PlaylistEntry).where(PlaylistEntry.playlist_id == playlist_id))
    await session.execute(delete(PlaylistMember).where(PlaylistMember.playlist_id == playlist_id))
    await session.delete(playlist)
    await session.commit()
    await announce_playlists(playlist_id)


def copy_name(name: str) -> str:
    """`<name> (copy)`, within the same bound as any other name. The original is what gets
    cut back, never the suffix: a copy of a maximum-length name has to stay tellable from
    the list it was copied from."""
    return f"{name[: MAX_NAME_LENGTH - len(_COPY_SUFFIX)].rstrip()}{_COPY_SUFFIX}"


async def copy_playlist(
    session: AsyncSession, playlist: Playlist, owner_user_id: str, name: str | None
) -> Playlist:
    """A private copy for the caller: the same songs in the same order and the same
    description, but none of the sharing — a copy is theirs, not a second front door to
    somebody else's list."""
    copy = Playlist(
        name=name or copy_name(playlist.name),
        description=playlist.description,
        is_global=False,
        owner_user_id=owner_user_id,
    )
    session.add(copy)
    session.add_all(
        PlaylistEntry(playlist_id=copy.id, song_id=row.song_id, position=row.position)
        for row in await _entries(session, playlist.id)
    )
    await session.commit()
    logger.debug("playlist %s copied to %s by %s", playlist.id, copy.id, owner_user_id)
    await announce_playlists(copy.id)
    return copy


async def list_members(session: AsyncSession, playlist: Playlist) -> list[PlaylistMemberRead]:
    """Who the playlist was shared with, in the order they were added."""
    rows = list(
        await session.scalars(
            select(PlaylistMember)
            .where(PlaylistMember.playlist_id == playlist.id)
            .order_by(PlaylistMember.created_at, PlaylistMember.user_id)
        )
    )
    people = await _owners(session, [row.user_id for row in rows])
    return [
        PlaylistMemberRead(
            user_id=row.user_id,
            # A member row whose account is gone should not exist; if one does, the id is
            # still the truth and the listing has to keep working.
            username=people.get(row.user_id, (row.user_id, None))[0],
            player_id=people.get(row.user_id, (row.user_id, None))[1],
            access=cast(MemberAccess, row.access),
            created_at=as_utc(row.created_at),
            # `followed` is deliberately absent: whether somebody keeps the list in their
            # own listing is theirs, not something the sharer is shown.
        )
        for row in rows
    ]


async def set_member(
    session: AsyncSession, playlist: Playlist, user: User, access: MemberAccess
) -> bool:
    """Share the playlist, or change what an existing member may do. Returns True when the
    row was created. Raises `AlreadyOwnerError`."""
    if user.id == playlist.owner_user_id:
        raise AlreadyOwnerError(user.id)
    row = await session.get(PlaylistMember, (playlist.id, user.id))
    created = row is None
    if row is None:
        session.add(PlaylistMember(playlist_id=playlist.id, user_id=user.id, access=access))
    else:
        row.access = access
    await session.commit()
    logger.debug("playlist %s shared with %s (%s)", playlist.id, user.username, access)
    await announce_playlists(playlist.id)
    return created


async def remove_member(session: AsyncSession, playlist: Playlist, user_id: str) -> None:
    """Take the access away. Raises `NotAMemberError`."""
    row = await session.get(PlaylistMember, (playlist.id, user_id))
    if row is None:
        raise NotAMemberError(user_id)
    await session.delete(row)
    await session.commit()
    await announce_playlists(playlist.id)


async def set_followed(
    session: AsyncSession, playlist: Playlist, user_id: str, followed: bool
) -> None:
    """Keep the shared list in the caller's own listing, or hide it. Idempotent. Raises
    `NotAMemberError` — the owner and a plain global viewer have no row to flip."""
    row = await session.get(PlaylistMember, (playlist.id, user_id))
    if row is None:
        raise NotAMemberError(user_id)
    row.followed = followed
    await session.commit()
    await announce_playlists(playlist.id)


async def add_entry(session: AsyncSession, playlist: Playlist, song_id: str) -> None:
    """Append a song. Raises `DuplicateEntryError` — a playlist is a set in an order."""
    rows = await _entries(session, playlist.id)
    if any(row.song_id == song_id for row in rows):
        raise DuplicateEntryError(song_id)
    session.add(PlaylistEntry(playlist_id=playlist.id, song_id=song_id, position=len(rows)))
    await session.commit()
    await announce_playlists(playlist.id)


async def remove_entry(session: AsyncSession, playlist: Playlist, song_id: str) -> None:
    """Raises `UnknownEntryError`. The survivors are renumbered, so positions stay dense."""
    rows = list(await _entries(session, playlist.id))
    entry = next((row for row in rows if row.song_id == song_id), None)
    if entry is None:
        raise UnknownEntryError(song_id)
    await session.delete(entry)
    for position, row in enumerate(row for row in rows if row is not entry):
        row.position = position
    await session.commit()
    await announce_playlists(playlist.id)


async def reorder_entries(
    session: AsyncSession, playlist: Playlist, song_ids: list[str], hidden: frozenset[str]
) -> None:
    """Rewrite the order. Raises `OrderMismatchError` unless `song_ids` is a permutation of
    the entries this caller can see — a partial order would silently drop songs.

    A song a tag keeps back (`auth.deps.HiddenSongsDep`) was never in the list the caller
    was shown, so it cannot come back in the order they send. Such an entry keeps the slot
    it sits in and the sent songs fill the rest: demanding the whole list would leave a
    playlist holding one broken song impossible to reorder ever again. The same goes for an
    entry whose song is not in the library, which `read_playlist_detail` leaves out: its drive
    is unplugged, and it is back in its slot when the song is.
    """
    rows = list(await _entries(session, playlist.id))
    entries = [row.song_id for row in rows]
    hidden |= set(entries) - set(await session.scalars(select(Song.id).where(Song.id.in_(entries))))
    visible = {row.song_id: row for row in rows if row.song_id not in hidden}
    if sorted(song_ids) != sorted(visible):
        raise OrderMismatchError
    sent = iter(song_ids)
    for position, row in enumerate(rows):
        if row.song_id in hidden:
            row.position = position
        else:
            visible[next(sent)].position = position
    await session.commit()
    await announce_playlists(playlist.id)


async def delete_user_data(session: AsyncSession, user_id: str) -> None:
    """Drop everything an account owns: its wishes, favorites and playlists.

    A shared playlist is handed to its earliest admin member instead of being deleted —
    the point of admin access is that the list survives its creator. Only a playlist with
    nobody to hand it to goes, entries and members included; the account's own membership
    of other people's lists goes either way.

    Does not commit — `auth.service.delete_user` removes the account in the same
    transaction, so a half-deleted user cannot exist.
    """
    orphaned: list[str] = []
    for playlist in await session.scalars(
        select(Playlist).where(Playlist.owner_user_id == user_id)
    ):
        heir = await session.scalar(
            select(PlaylistMember)
            .where(PlaylistMember.playlist_id == playlist.id, PlaylistMember.access == "admin")
            # The user id only breaks a tie, so the handover cannot differ between runs.
            .order_by(PlaylistMember.created_at, PlaylistMember.user_id)
            .limit(1)
        )
        if heir is None:
            orphaned.append(playlist.id)
            continue
        playlist.owner_user_id = heir.user_id
        # The new owner is the implicit admin, so the row it was granted through goes.
        await session.delete(heir)
        logger.debug("playlist %s handed over to %s", playlist.id, heir.user_id)
    if orphaned:
        await session.execute(delete(PlaylistEntry).where(PlaylistEntry.playlist_id.in_(orphaned)))
        await session.execute(
            delete(PlaylistMember).where(PlaylistMember.playlist_id.in_(orphaned))
        )
        await session.execute(delete(Playlist).where(Playlist.id.in_(orphaned)))
    await session.execute(delete(PlaylistMember).where(PlaylistMember.user_id == user_id))
    await session.execute(delete(Wish).where(Wish.user_id == user_id))
    await session.execute(delete(Favorite).where(Favorite.user_id == user_id))
