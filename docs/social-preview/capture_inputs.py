"""Take the two screenshots the social preview card is drawn with.

    venv\\Scripts\\python.exe docs\\social-preview\\capture_inputs.py

The card shows the documentation's own ``host-results`` and ``songs-list`` pictures, taken
by ``docs/screenshots/capture.py`` against the same seeded party, with two differences
that only matter for a picture posted wherever a link to the repository goes:

- the players keep the app's own initials avatars (an empty avatar folder), so no
  character picture is on it;
- the QR code on the TV encodes ``JOIN_URL`` below, an address of the documentation range
  (RFC 5737) that leads nowhere on anybody's network, instead of the seeded LAN address.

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
# standing, and one seeded here would hand it the wrong avatars and the wrong join URL.
DEFAULT_DATA_DIR = Path(tempfile.gettempdir()) / "wingman-social-preview"
DEFAULT_PORT = 8093
DEFAULT_USDB_PORT = 8094
DEFAULT_CDP_PORT = 9348


def main() -> int:
    parser = argparse.ArgumentParser(description="Capture the social preview's two screens.")
    parser.add_argument("--data-dir", type=Path, default=DEFAULT_DATA_DIR)
    parser.add_argument("--port", type=int, default=DEFAULT_PORT)
    parser.add_argument("--usdb-port", type=int, default=DEFAULT_USDB_PORT)
    parser.add_argument("--cdp-port", type=int, default=DEFAULT_CDP_PORT)
    parser.add_argument("--chrome", type=Path, default=capture.DEFAULT_CHROME)
    arguments = parser.parse_args()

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
        no_avatars = Path(scratch) / "no-avatars"
        no_avatars.mkdir()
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
                        avatars=no_avatars,
                        all=False,
                        id=identifier,
                        keep=True,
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
