"""Draw the repository's social preview card.

    venv\\Scripts\\python.exe docs\\social-preview\\render.py

Renders ``card.html`` in a headless Chrome at exactly 1280x640 and writes
``social-preview.png`` beside it. Before it writes anything it measures every element of
the card that carries ``data-measure`` — the logo's drawing, the name, the tagline and both
device faces, after the 3D transforms — and refuses a card where one of them leaves
GitHub's safe area (the inner rectangle of its template's 40pt border lines), or a PNG over
GitHub's upload limit. It also measures the glyphs of every line of text that carries
``data-ink`` (see ``INK``) and refuses a card where they leave the safe area, or reach
outside a box that clips what the line paints: a gradient clipped to the text paints
only inside its own box, which is how the name's g once lost its descender.
``--overlay <path>`` also writes the same card with those lines drawn on it, for a look;
keep that one out of the repository.

The two screens are ``tv.png`` and ``phone.png``, taken by ``capture_inputs.py``. Uploading
the PNG is a manual step in the repository's settings; see docs/dev/screenshots.md.
"""

from __future__ import annotations

import argparse
import base64
import shutil
import sys
import tempfile
import time
from pathlib import Path
from typing import Any

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "screenshots"))

import capture  # noqa: E402

CARD = HERE / "card.html"
OUTPUT = HERE / "social-preview.png"
WIDTH, HEIGHT = 1280, 640
# The inside of the template's guide lines, which are 4px wide at x 76 and 1200 and at
# y 76 and 560 (GitHub's social preview template, measured from its pixels).
SAFE = (80, 80, 1200, 560)
# docs.github.com, "Customizing your repository's social media preview": "a PNG, JPG, or
# GIF file under 1 MB in size".
LIMIT_BYTES = 1_000_000
DEFAULT_CDP_PORT = 9349
# What card.html marks with data-measure. One that is not measured is never checked, so a
# missing one fails the render like one outside the safe area.
MEASURED = {"logo", "name", "tagline", "tv", "phone"}

# Where the glyphs of one line of text (an element marked data-ink) are, which no layout box
# says: a box is the line's height, not its ink. A zero-size inline-block put in front of
# the text sits on the baseline at the line's start, and a canvas measures the same text in
# the same font for how far its glyphs reach from there. Answers the line's text, how many
# lines it laid out on (one, or the measure means nothing), its box, its ink, and whether
# the box clips the paint (a background clipped to the text, or an overflow).
INK = """
(() => {
  const context = document.createElement("canvas").getContext("2d");
  return [...document.querySelectorAll("[data-ink]")].map((element) => {
    const style = getComputedStyle(element);
    const range = document.createRange();
    range.selectNodeContents(element);
    const lines = range.getClientRects().length;
    const probe = document.createElement("span");
    probe.style.cssText = "display: inline-block; width: 0; height: 0; vertical-align: baseline";
    element.prepend(probe);
    const start = probe.getBoundingClientRect();
    probe.remove();
    context.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
    context.letterSpacing = style.letterSpacing === "normal" ? "0px" : style.letterSpacing;
    const metrics = context.measureText(element.textContent);
    const box = element.getBoundingClientRect();
    const clip = style.backgroundClip || style.webkitBackgroundClip;
    return {
      text: element.textContent,
      lines,
      box: [box.left, box.top, box.right, box.bottom],
      ink: [
        start.left - metrics.actualBoundingBoxLeft,
        start.bottom - metrics.actualBoundingBoxAscent,
        start.left + metrics.actualBoundingBoxRight,
        start.bottom + metrics.actualBoundingBoxDescent,
      ],
      clips: clip === "text" || style.overflow !== "visible",
    };
  });
})()
"""

# Everything loaded and laid out: fonts, every image decoded, two frames painted. Answers
# the measured boxes, the lines' ink and the images that did not load.
SETTLE = f"""
(async () => {{
  await document.fonts.ready;
  await Promise.all([...document.images].map((image) => image.decode().catch(() => null)));
  await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)));
  return {{
    missing: [...document.images].filter((image) => !image.naturalWidth).map((image) => image.src),
    boxes: [...document.querySelectorAll("[data-measure]")].map((element) => {{
      const box = element.getBoundingClientRect();
      return [element.dataset.measure, box.left, box.top, box.right, box.bottom];
    }}),
    ink: {INK.strip()},
  }};
}})()
"""
# Canvas and layout round differently; a glyph closer than this to a clipping edge counts
# as inside.
INK_TOLERANCE = 0.5


def shoot(
    chrome: capture.Chrome, url: str
) -> tuple[bytes, dict[str, list[float]], list[dict[str, Any]]]:
    target = chrome.call("Target.createTarget", {"url": "about:blank"})
    target_id = str(target["targetId"])
    attached = chrome.call("Target.attachToTarget", {"targetId": target_id, "flatten": True})
    session = str(attached["sessionId"])
    try:
        chrome.call("Page.enable", session_id=session)
        chrome.call(
            "Emulation.setDeviceMetricsOverride",
            {"width": WIDTH, "height": HEIGHT, "deviceScaleFactor": 1, "mobile": False},
            session_id=session,
        )
        chrome.call("Page.navigate", {"url": url}, session_id=session)
        time.sleep(0.5)
        answer = chrome.call(
            "Runtime.evaluate",
            {"expression": SETTLE, "awaitPromise": True, "returnByValue": True},
            session_id=session,
        )
        if "exceptionDetails" in answer:
            raise capture.CaptureError(f"the card's page failed: {answer['exceptionDetails']}")
        settled = answer["result"]["value"]
        if settled["missing"]:
            raise capture.CaptureError(f"images did not load: {', '.join(settled['missing'])}")
        shot = chrome.call(
            "Page.captureScreenshot",
            {
                "format": "png",
                "clip": {"x": 0, "y": 0, "width": WIDTH, "height": HEIGHT, "scale": 1},
            },
            session_id=session,
        )
    finally:
        chrome.call("Target.closeTarget", {"targetId": target_id})
    boxes = {name: box for name, *box in settled["boxes"]}
    return base64.b64decode(shot["data"]), boxes, settled["ink"]


def within(inner: list[float], outer: tuple[float, ...] | list[float], slack: float = 0) -> bool:
    left, top, right, bottom = inner
    return (
        left >= outer[0] - slack
        and top >= outer[1] - slack
        and right <= outer[2] + slack
        and bottom <= outer[3] + slack
    )


def check(boxes: dict[str, list[float]]) -> list[str]:
    """Print every measured box and answer the ones outside the safe area, or missing."""
    outside = sorted(MEASURED - set(boxes))
    for name, box in boxes.items():
        left, top, right, bottom = box
        inside = within(box, SAFE)
        print(
            f"  {name:<8} x {left:7.1f} .. {right:7.1f}   y {top:6.1f} .. {bottom:6.1f}"
            f"   {'inside' if inside else 'OUTSIDE'}"
        )
        if not inside:
            outside.append(name)
    return outside


def check_ink(lines: list[dict[str, Any]]) -> list[str]:
    """Print every line's glyphs and answer the ones cut, outside the safe area, or unmeasurable."""
    if not lines:
        return ["no line of text carries data-ink"]
    wrong = []
    for line in lines:
        ink = line["ink"]
        if line["lines"] != 1:
            verdict = f"laid out on {line['lines']} lines"
        elif not within(ink, SAFE):
            verdict = "OUTSIDE"
        elif line["clips"] and not within(ink, line["box"], INK_TOLERANCE):
            verdict = "CUT by its box"
        else:
            verdict = "whole"
        print(
            f"  ink {line['text']!r:<25} x {ink[0]:7.1f} .. {ink[2]:7.1f}   "
            f"y {ink[1]:6.1f} .. {ink[3]:6.1f}   {verdict}"
        )
        if verdict != "whole":
            wrong.append(f"{line['text']!r} ({verdict})")
    return wrong


def main() -> int:
    parser = argparse.ArgumentParser(description="Draw the social preview card.")
    parser.add_argument("--out", type=Path, default=OUTPUT)
    parser.add_argument("--overlay", type=Path, help="also write the card with the guide lines")
    parser.add_argument("--chrome", type=Path, default=capture.DEFAULT_CHROME)
    parser.add_argument("--cdp-port", type=int, default=DEFAULT_CDP_PORT)
    arguments = parser.parse_args()

    profile = Path(tempfile.mkdtemp(prefix="wingman-social-preview-"))
    chrome: capture.Chrome | None = None
    try:
        chrome = capture.Chrome(arguments.chrome, arguments.cdp_port, profile)
        data, boxes, ink = shoot(chrome, CARD.as_uri())
        outside = check(boxes)
        if outside:
            raise capture.CaptureError(f"outside the safe area or not found: {', '.join(outside)}")
        cut = check_ink(ink)
        if cut:
            raise capture.CaptureError(f"glyphs not whole: {', '.join(cut)}")
        if capture.png_size(data) != (WIDTH, HEIGHT):
            raise capture.CaptureError(f"captured {capture.png_size(data)}, not {WIDTH}x{HEIGHT}")
        if len(data) >= LIMIT_BYTES:
            raise capture.CaptureError(f"{len(data)} bytes, GitHub takes under {LIMIT_BYTES}")
        arguments.out.write_bytes(data)
        print(f"wrote {arguments.out}: {WIDTH}x{HEIGHT}, {len(data)} bytes")
        if arguments.overlay is not None:
            overlay, _, _ = shoot(chrome, CARD.as_uri() + "?guides")
            arguments.overlay.write_bytes(overlay)
            print(f"wrote {arguments.overlay}")
    except capture.CaptureError as error:
        print(f"error: {error}", file=sys.stderr)
        return 1
    finally:
        if chrome is not None:
            chrome.close()
        # Chrome lets go of its profile a moment after it is killed.
        for _ in range(20):
            shutil.rmtree(profile, ignore_errors=True)
            if not profile.exists():
                break
            time.sleep(0.25)
    return 0


if __name__ == "__main__":
    sys.exit(main())
