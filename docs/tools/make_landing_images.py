"""Make the pictures of the landing page out of the documentation screenshots.

    pip install --target <tmp> pillow
    PYTHONPATH=<tmp> python docs/tools/make_landing_images.py

The landing page (``docs/overrides/home.html``) shows whole devices in its first screen
alone. A feature card shows pieces of a screen: the part that proves the card's claim,
at close to its real size. The screenshots under ``docs/user/assets/screenshots/`` are
whole screens, 780 and 1280 pixels wide PNGs, which the documentation pages need that
way. So the landing page gets its own pictures: each one cut out of a screenshot,
resized to the widths its ``srcset`` names, and stored as WebP in
``docs/user/assets/landing/img/``.

A crop box is left, top, right, bottom in the screenshot's own pixels. A phone
screenshot is taken at twice the phone's size, so 780 of its pixels are 390 on the
phone. Cut a piece along the app's own lines (a panel's edge, the hairline between two
rows), never through a row.

Rerun it whenever a screenshot the page uses is taken anew, a badge picture or the logo
changes, or ``PICTURES`` below does. Every output is written anew and a file this script
no longer makes is deleted, so a rename leaves nothing behind. The outputs are
committed: the site's build never runs this script.

Pillow is deliberately not a project dependency, the way ``installer/make_icon.py``
keeps it: install it into a throwaway ``--target`` folder outside the repository.

From the repository root (PowerShell)::

    venv\\Scripts\\python.exe -m pip install --target $env:TEMP\\pillow pillow
    $env:PYTHONPATH = "$env:TEMP\\pillow"
    venv\\Scripts\\python.exe docs\\tools\\make_landing_images.py
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from PIL import Image

REPO = Path(__file__).resolve().parents[2]
SHOTS = REPO / "docs" / "user" / "assets" / "screenshots"
BADGES = REPO / "backend" / "src" / "ultrastar_wingman" / "achievements" / "images" / "small"
LOGO = REPO / "frontend" / "public" / "logo.png"
OUT = REPO / "docs" / "user" / "assets" / "landing" / "img"

# `--bg` in frontend/src/index.css. iOS paints a transparent touch icon black, so the
# logo is flattened onto the page's own color.
PAGE_BG = (0x02, 0x17, 0x20)
# A screenshot is flat color and small text. At this quality WebP keeps the text's edges
# clean, and a picture weighs a tenth of its PNG.
QUALITY = 82


@dataclass(frozen=True)
class Picture:
    """One picture of the page: where it comes from and the widths it is stored at."""

    name: str
    source: Path
    widths: tuple[int, ...]
    # Left, top, right, bottom in the source's own pixels. None keeps all of it.
    crop: tuple[int, int, int, int] | None = None


def box(left: int, top: int, width: int, height: int) -> tuple[int, int, int, int]:
    """A crop box from where a piece starts and how large it is."""
    return (left, top, left + width, top + height)


def piece(
    name: str, shot: str, crop: tuple[int, int, int, int], widths: tuple[int, ...]
) -> Picture:
    """A piece of a screenshot for a feature card."""
    return Picture(name, SHOTS / shot, widths, crop)


# The widths of a piece: what a card shows it at, and twice that or all the source has.
MAIN = (400, 748)  # as wide as the card
PANEL = (360, 728)  # a panel of the phone in front of a main piece
TV_PART = (200, 332)  # a part of the TV in front of a main piece

PICTURES = (
    # The first screen: the TV whole and the phone whole, each in its frame.
    Picture("hero-tv", SHOTS / "scores" / "host-results.png", (640, 960, 1280)),
    Picture("hero-phone", SHOTS / "songs" / "songs-list.png", (240, 480)),
    # Songs: the filter buttons, the sort order and the first two songs, and the filter
    # panel under them. The search field is in the first screen's phone.
    piece("songs", "songs/songs-list.png", box(16, 116, 748, 426), MAIN),
    piece("songs-filter", "songs/songs-filter.png", box(26, 374, 728, 568), PANEL),
    # Start a song: the four microphone colors, and the players to tap.
    piece("sing", "party/player-selection.png", box(26, 10, 728, 574), (400, 728)),
    piece("sing-players", "party/player-selection.png", box(26, 586, 728, 246), PANEL),
    # The wishlist on a phone, and the most wished song on the TV.
    piece("wishlist", "party/wishlist.png", box(16, 596, 748, 640), MAIN),
    piece("wishlist-tv", "scores/host-results.png", box(936, 548, 332, 100), TV_PART),
    # The reel on a phone, and the reel on the TV.
    piece("reel", "party/reel.png", box(16, 380, 748, 930), MAIN),
    piece("reel-tv", "host-screen/host-reel.png", box(440, 10, 400, 410), (200, 400)),
    # A party's scores on a phone, and tonight's standing on the TV.
    piece("scores", "scores/scores-party.png", box(16, 336, 748, 596), MAIN),
    piece("scores-tv", "scores/host-results.png", box(936, 330, 332, 200), TV_PART),
    # USDB: the search results, and the downloads panel.
    piece("usdb", "songs/usdb-search.png", box(16, 580, 748, 388), MAIN),
    piece("usdb-downloads", "songs/usdb-downloads.png", box(26, 586, 728, 516), PANEL),
    # The two wide cards: the stage of the TV after a song, and the middle of the badge
    # moment. The first screen shows the same results screen whole, so this card shows
    # the stage alone, with the page's margin (24) left and right of it and 40 above and
    # below.
    piece("host-results", "scores/host-results.png", box(0, 140, 934, 384), (640, 934)),
    piece("achievements", "achievements/host-achievements.png", box(180, 50, 920, 620), (640, 920)),
    # The share picture itself, cut out of the share panel that previews it.
    piece("share", "scores/scores-share.png", box(82, 352, 616, 614), (360, 616)),
    Picture("logo", LOGO, (64, 128)),
    *(
        Picture(f"badge-{badge}", BADGES / f"builtin-{badge}.png", (96, 192))
        for badge in (
            "decade-1980s",
            "score-9500",
            "abba-5",
            "beatles-4",
            "evening-hat-trick",
            "soundtrack",
            "evening-songs-5",
            "wins-50",
        )
    ),
)


def resized(image: Image.Image, width: int) -> Image.Image:
    if width > image.width:
        raise SystemExit(f"{width}px asked of a picture that is {image.width}px wide")
    if width == image.width:
        return image
    height = round(image.height * width / image.width)
    return image.resize((width, height), Image.Resampling.LANCZOS)


def write(picture: Picture) -> list[Path]:
    image = Image.open(picture.source)
    image = image.convert("RGBA" if "A" in image.getbands() else "RGB")
    if picture.crop is not None:
        image = image.crop(picture.crop)
    written = []
    for width in picture.widths:
        target = OUT / f"{picture.name}-{width}.webp"
        resized(image, width).save(target, format="WEBP", quality=QUALITY, method=6)
        written.append(target)
    return written


def touch_icon() -> Path:
    """The home-screen icon of a phone: the logo on the page's color, with no alpha."""
    logo = Image.open(LOGO).convert("RGBA")
    side = 180
    art = logo.resize((148, 148), Image.Resampling.LANCZOS)
    icon = Image.new("RGB", (side, side), PAGE_BG)
    icon.paste(art, ((side - art.width) // 2, (side - art.height) // 2), art)
    target = OUT / "touch-icon.png"
    icon.save(target, format="PNG", optimize=True)
    return target


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    written = [target for picture in PICTURES for target in write(picture)]
    written.append(touch_icon())
    for stale in sorted(set(OUT.iterdir()) - set(written)):
        stale.unlink()
        print(f"removed {stale.name}")
    for target in written:
        print(f"{target.stat().st_size:>7} {target.name}")
    print(f"{sum(target.stat().st_size for target in written):>7} bytes in {len(written)} files")


if __name__ == "__main__":
    main()
