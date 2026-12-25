import json
import time
from pathlib import Path
from typing import Any, cast

import pytest
from fastapi import WebSocket
from fastapi.testclient import TestClient
from starlette.testclient import WebSocketTestSession

from ultrastar_wingman.app import create_app
from ultrastar_wingman.config import BootstrapSettings
from ultrastar_wingman.events import EventBus, SettingChanged
from ultrastar_wingman.karaoke import selection


class FakeSocket:
    """Minimal stand-in for a WebSocket; `dead` makes every send fail."""

    def __init__(self, dead: bool = False) -> None:
        self.dead = dead
        self.sent: list[dict[str, object]] = []

    async def accept(self) -> None:
        return None

    async def send_json(self, message: dict[str, object]) -> None:
        if self.dead:
            raise RuntimeError("socket is gone")
        self.sent.append(message)


async def test_broadcast_reaches_every_connection() -> None:
    bus = EventBus()
    sockets = [FakeSocket(), FakeSocket()]
    for socket in sockets:
        await bus.connect(cast(WebSocket, socket))

    await bus.broadcast(SettingChanged(key="usdb.username"))

    expected = {"event": "setting.changed", "key": "usdb.username", "value": None}
    assert [socket.sent for socket in sockets] == [[expected], [expected]]


async def test_a_dead_socket_is_dropped_without_breaking_the_broadcast() -> None:
    bus = EventBus()
    dead, alive = FakeSocket(dead=True), FakeSocket()
    await bus.connect(cast(WebSocket, dead))
    await bus.connect(cast(WebSocket, alive))

    await bus.broadcast(SettingChanged(key="usdb.username"))

    assert len(alive.sent) == 1
    assert bus.connection_count == 1

    # The dead socket is gone for good, the live one keeps receiving.
    await bus.broadcast(SettingChanged(key="usdb.username"))
    assert len(alive.sent) == 2


async def test_disconnect_removes_the_connection() -> None:
    bus = EventBus()
    socket = FakeSocket()
    await bus.connect(cast(WebSocket, socket))
    bus.disconnect(cast(WebSocket, socket))
    assert bus.connection_count == 0


def become_admin(client: TestClient) -> None:
    """The first registered account is the administrator, and the cookie jar keeps it."""
    response = client.post(
        "/api/v1/auth/register", json={"username": "host", "password": "password123"}
    )
    assert response.status_code == 201, response.text
    assert response.json()["groups"] == ["admin"]


def next_setting_event(websocket: WebSocketTestSession) -> dict[str, object]:
    """The next `setting.changed`; the startup library scan may report in between, and so
    does `become_admin`'s registration, which adds a player."""
    message: dict[str, object] = websocket.receive_json()
    while str(message["event"]).startswith("songs.") or message["event"] == "players.changed":
        message = websocket.receive_json()
    return message


def test_websocket_endpoint_delivers_events(bootstrap_settings: BootstrapSettings) -> None:
    # TestClient (sync) instead of httpx: it is the only websocket client in the dependency set.
    app = create_app(bootstrap_settings)
    with TestClient(app) as client, client.websocket_connect("/api/v1/ws") as websocket:
        assert websocket.receive_json()["event"] == "server.ready"
        become_admin(client)

        # A client message must be ignored, not crash the endpoint.
        websocket.send_text("hello?")

        response = client.patch("/api/v1/settings/usdb.username", json={"value": "singer"})
        assert response.status_code == 200
        assert next_setting_event(websocket) == {
            "event": "setting.changed",
            "key": "usdb.username",
            "value": None,
        }


@pytest.mark.parametrize(
    ("key", "value"),
    [
        ("usdb.password", "hunter2"),
        ("usdb.username", "singer"),
        ("songs.directory", "C:/Users/somebody/songs"),
        ("usdx.base_path", "C:/Users/somebody/usdx"),
        ("downloads.ffmpeg", "C:/Users/somebody/ffmpeg.exe"),
        ("auth.oidc_client_id", "wingman"),
        ("downloads.parallel", 3),
    ],
)
def test_no_setting_s_value_reaches_the_socket(
    bootstrap_settings: BootstrapSettings, key: str, value: str | int
) -> None:
    """The bus is open to anonymous clients, and reading a setting takes `settings.view` — the
    websocket here is deliberately not the admin's."""
    app = create_app(bootstrap_settings)
    with TestClient(app) as client, client.websocket_connect("/api/v1/ws") as websocket:
        assert websocket.receive_json()["event"] == "server.ready"
        become_admin(client)

        response = client.patch(f"/api/v1/settings/{key}", json={"value": value})

        assert response.status_code == 200
        assert next_setting_event(websocket) == {
            "event": "setting.changed",
            "key": key,
            "value": None,
        }


# --- what a guest's page does not show ------------------------------------------------------

HIDDEN_TITLE = "Zebra Secret"


def messages_until(websocket: WebSocketTestSession, event: str) -> list[dict[str, object]]:
    """Everything the socket gets, up to and with the first `event`."""
    messages = [websocket.receive_json()]
    while messages[-1]["event"] != event:
        messages.append(websocket.receive_json())
    return messages


def add_library(client: TestClient, root: Path) -> str:
    """One song on the disk, scanned in. Its id."""
    directory = root / "Somebody - Zebra Secret"
    directory.mkdir(parents=True)
    (directory / "song.txt").write_text(
        f"#TITLE:{HIDDEN_TITLE}\n#ARTIST:Somebody\n: 0 4 0 la\nE\n", encoding="utf-8"
    )
    response = client.patch("/api/v1/settings/songs.directory", json={"value": str(root)})
    assert response.status_code == 200, response.text
    # Asked for rather than read off the socket, where the startup scan reports too, or did
    # before the socket was there.
    deadline = time.monotonic() + 30
    while not (songs := client.get("/api/v1/songs").json()["songs"]):
        assert time.monotonic() < deadline, "the folder was not scanned"
        time.sleep(0.05)
    return str(songs[0]["id"])


def as_guest(client: TestClient, path: str) -> dict[str, Any]:
    """What a phone without a cookie reads there."""
    kept = dict(client.cookies)
    client.cookies.clear()
    answer: dict[str, Any] = client.get(path).json()
    client.cookies.update(kept)
    return answer


def test_a_song_hidden_from_guests_does_not_reach_the_socket(
    bootstrap_settings: BootstrapSettings, tmp_path: Path
) -> None:
    """Correcting its details says that something changed, and neither what nor which song:
    a `usdb:` id names the song as well as its title does."""
    app = create_app(bootstrap_settings)
    with TestClient(app) as client, client.websocket_connect("/api/v1/ws") as websocket:
        become_admin(client)
        song_id = add_library(client, tmp_path / "library")
        tag = client.post("/api/v1/tags", json={"name": "scratch", "color": "blue"})
        assert tag.status_code == 201, tag.text
        tagged = client.put(f"/api/v1/songs/{song_id}/tags/{tag.json()['id']}")
        assert tagged.is_success, tagged.text
        assert as_guest(client, "/api/v1/songs") == {"songs": []}
        messages_until(websocket, "song_tags.changed")

        opened_on = {
            "title": HIDDEN_TITLE,
            "artist": "Somebody",
            "language": None,
            "genre": None,
            "year": None,
            "edition": None,
        }
        edited = client.patch(
            f"/api/v1/songs/{song_id}",
            json={"values": {**opened_on, "genre": "Pop"}, "expected": opened_on},
        )
        assert edited.status_code == 200, edited.text

        messages = messages_until(websocket, "songs.updated")
        assert messages[-1] == {"event": "songs.updated"}
        assert song_id not in json.dumps(messages)


def test_no_event_names_a_song_hidden_from_guests(
    bootstrap_settings: BootstrapSettings, tmp_path: Path
) -> None:
    """Wished for, talked about, tagged, untagged or deleted: while a tag hides the song from
    guests, and in the change that starts or ends that, an event says that something moved
    and not on which song. For a song every guest sees, the id is there as ever."""
    app = create_app(bootstrap_settings)
    with TestClient(app) as client, client.websocket_connect("/api/v1/ws") as websocket:
        become_admin(client)
        song_id = add_library(client, tmp_path / "library")
        path = f"/api/v1/songs/{song_id}"

        def new_tag(name: str, **options: object) -> str:
            answer = client.post("/api/v1/tags", json={"name": name, "color": "blue", **options})
            assert answer.status_code == 201, answer.text
            return str(answer.json()["id"])

        def told(event: str) -> object:
            message = messages_until(websocket, event)[-1]
            if message["song_id"] is None:
                assert song_id not in json.dumps(message)
            return message["song_id"]

        open_to_all = new_tag("loud", permissions=[{"action": "view_songs", "group_id": "guest"}])
        hiding = new_tag("scratch")

        assert client.put(f"{path}/tags/{open_to_all}").is_success
        assert told("song_tags.changed") == song_id
        assert client.post("/api/v1/wishlist", json={"song_id": song_id}).is_success
        assert told("wishlist.updated") == song_id
        assert client.post(f"{path}/comments", json={"body": "hm"}).is_success
        assert told("comments.changed") == song_id

        assert client.put(f"{path}/tags/{hiding}").is_success
        assert told("song_tags.changed") is None
        # Hidden before and after: another tag on it says no more than the first.
        assert client.delete(f"{path}/tags/{open_to_all}").is_success
        assert told("song_tags.changed") is None
        assert client.delete(f"/api/v1/wishlist/{song_id}").is_success
        assert told("wishlist.updated") is None
        assert client.post("/api/v1/wishlist", json={"song_id": song_id}).is_success
        assert told("wishlist.updated") is None
        assert client.post(f"{path}/comments", json={"body": "hm"}).is_success
        assert told("comments.changed") is None

        # The change that shows it again names it no more than the one that hid it.
        assert client.delete(f"{path}/tags/{hiding}").is_success
        assert told("song_tags.changed") is None
        assert len(as_guest(client, "/api/v1/songs")["songs"]) == 1

        assert client.put(f"{path}/tags/{hiding}").is_success
        assert told("song_tags.changed") is None
        deleted = client.delete(path)
        assert deleted.is_success, deleted.text
        assert told("wishlist.updated") is None
        assert told("songs.deleted") is None


def test_no_playlist_and_no_card_reaches_the_socket(
    bootstrap_settings: BootstrapSettings, tmp_path: Path
) -> None:
    """A selection says that a playlist was spun and that a card lies on a slot. Which
    playlist, and which card, is on neither the socket nor the route a guest may read."""
    app = create_app(bootstrap_settings)
    with TestClient(app) as client, client.websocket_connect("/api/v1/ws") as websocket:
        become_admin(client)
        song_id = add_library(client, tmp_path / "library")
        playlist_id = client.post("/api/v1/playlists", json={"name": "mine"}).json()["id"]
        entry = client.post(f"/api/v1/playlists/{playlist_id}/entries", json={"song_id": song_id})
        assert entry.status_code == 201, entry.text
        messages_until(websocket, "playlists.changed")

        opened = client.post(
            "/api/v1/karaoke/selection",
            json={"spin": {"scope": "playlist", "playlist_id": playlist_id}, "slots": []},
        )
        assert opened.status_code == 201, opened.text
        color = opened.json()["selection"]["slots"][0]["color"]
        assert client.portal is not None
        client.portal.call(
            selection.card_placed_on_slot, app.state.session_factory, color, "C0FFEE42"
        )

        sent: list[dict[str, Any]] = []
        while not (sent and sent[-1]["selection"]["slots"][0]["has_card"]):
            sent.append(messages_until(websocket, "selection.changed")[-1])
        assert sent[-1]["selection"]["slots"][0] == {
            "color": color,
            "player": None,
            "has_card": True,
            "part": None,
        }
        assert sent[-1]["selection"]["spin"]["scope"] == "playlist"
        read = as_guest(client, "/api/v1/karaoke/selection")
        assert read["selection"] == sent[-1]["selection"]
        for told in (json.dumps(sent), json.dumps(read)):
            assert "C0FFEE42" not in told
            assert playlist_id not in told
