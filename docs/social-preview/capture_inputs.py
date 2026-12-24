"""Take the two screenshots the social preview card is drawn with.

    venv\\Scripts\\python.exe docs\\social-preview\\capture_inputs.py

The card shows the documentation's own ``host-results`` and ``songs-list`` pictures, taken
by ``docs/screenshots/capture.py`` against the same seeded party, with the same character
pictures out of ``docs/screenshots/avatars/`` — all ten of them, or nothing is taken. Two
things differ: the address printed under the TV's QR code is ``JOIN_URL`` below, an
address of the documentation range (RFC 5737) that leads nowhere on anybody's network,
instead of the seeded LAN address; and the scores after the song, which are the card's
own (``RESULTS_SCORES``). The code itself encodes
``capture.SCANNED_QR_LINK``, as on every documentation picture of the TV, because
``capture.py`` swaps it on every capture.

It writes ``tv.png`` and ``phone.png`` beside this file and touches nothing under
``docs/user``. Then ``render.py`` draws the card. The frontend has to be built first
(``npm run build`` in ``frontend/``), as for every capture.
"""

from __future__ import annotations

import argparse
import shutil
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "screenshots"))

import capture  # noqa: E402
import scenario  # noqa: E402
import seed  # noqa: E402

# TEST-NET-1: reserved for documentation, never routed. Port 8080 is Wingman's default.
JOIN_URL = "http://192.0.2.10:8080"

# manifest id -> the file the card reads
SHOTS = {"host-results": "tv.png", "songs-list": "phone.png"}

# Not the documentation run's directory or ports: that run reuses an instance it finds
# standing, and one seeded here would hand it the wrong join URL.
DEFAULT_DATA_DIR = Path(tempfile.gettempdir()) / "wingman-social-preview"
# What the two singers score on the card. Named here because the stand-in launcher would
# otherwise derive them from the song folder's full path, which holds the temporary
# directory and so differs from one machine to the next: the card's numbers moved with
# whoever rendered it.
RESULTS_SCORES = {"Leela": 8011, "Fry": 5437}
DEFAULT_PORT = 8093
DEFAULT_USDB_PORT = 8094
DEFAULT_CDP_PORT = 9348


def missing_avatars(folder: Path) -> list[str]:
    """The characters ``seed.upload_avatars`` would find no picture for in ``folder``."""
    return [
        name
        for name, stem in scenario.AVATAR_STEMS.items()
        if not any(path.suffix.lower() in seed.AVATAR_TYPES for path in folder.glob(f"{stem}.*"))
    ]


def main() -> int:
    parser = argparse.ArgumentParser(description="Capture the social preview's two screens.")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--usdb-port", type=int, default=DEFAULT_USDB_PORT)
    parser.add_argument("--cdp-port", type=int, default=DEFAULT_CDP_PORT)
    parser.add_argument("--chrome", type=Path, default=capture.DEFAULT_CHROME)
    parser.add_argument("--avatars", type=Path, default=seed.DEFAULT_AVATARS)
    arguments = parser.parse_args()

    # The documentation run takes a missing picture as initials, which on a card would be
    # a mix of pictures and letters nobody chose.
    missing = missing_avatars(arguments.avatars)
    if missing:
        print(
            f"error: no picture for {', '.join(missing)} in {arguments.avatars} — the card "
            "is taken with every character's picture or not at all",
            file=sys.stderr,
        )
        return 1

    if (arguments.data_dir / seed.STATE_FILE).is_file():
        print(
            f"error: an instance is already standing in {arguments.data_dir} — tear it down "
            f"with 'seed.py --data-dir {arguments.data_dir} teardown'",
            file=sys.stderr,
        )
        return 1

    scenario.JOIN_URL = JOIN_URL
    status = 0
    with tempfile.TemporaryDirectory() as scratch:
        output = Path(scratch) / "shots"
        capture.OUTPUT_ROOT = output
        manifest = capture.read_manifest()
        try:
            for identifier in SHOTS:
                status |= capture.run(
                    argparse.Namespace(
                        data_dir=arguments.data_dir,
                        port=arguments.port,
                        usdb_port=arguments.usdb_port,
                        cdp_port=arguments.cdp_port,
                        chrome=arguments.chrome,
                        avatars=arguments.avatars,
                        all=False,
                        id=identifier,
                        keep=True,
                        results_scores=RESULTS_SCORES,
                    )
                )
        except (capture.CaptureError, seed.SeedError) as error:
            print(f"error: {error}", file=sys.stderr)
            status = 1
        finally:
            if (arguments.data_dir / seed.STATE_FILE).is_file():
                seed.command_teardown(argparse.Namespace(data_dir=arguments.data_dir))
        if status == 0:
            for identifier, name in SHOTS.items():
                shot = output / manifest[identifier] / f"{identifier}.png"
                shutil.copyfile(shot, HERE / name)
                print(f"wrote {HERE / name}")
    return status


if __name__ == "__main__":
    sys.exit(main())
