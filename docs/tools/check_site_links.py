"""Check the internal links of the pages that zensical does not check.

``zensical build --strict`` checks the links of Markdown pages. The landing page
(``docs/overrides/home.html``) and the 404 page (``docs/overrides/404.html``) are
templates, so a link in them can break without a word. This script reads both out
of the built site and fails with a list when an ``href`` or ``src`` names a file
that is not there, or a ``#fragment`` that no element of the target carries. Every
picture of a ``srcset`` is checked the same way, on an ``<img>``, on a ``<source>``,
and as the ``imagesrcset`` of a preload link: the browser picks one of them by the
screen, so a missing one shows on some devices only.

An address with a host is external and is not checked, except one below the site's
own address, which counts as internal. That address is the landing page's canonical
link, so nothing has to be kept in step here.

From the repository root, after a build::

    venv\\Scripts\\python.exe docs\\tools\\check_site_links.py docs\\site
"""

from __future__ import annotations

import sys
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import unquote, urljoin, urlsplit

PAGES = ("index.html", "404.html")
# One address each, and a list of them with a width or a density after each address.
SINGLE = ("href", "src")
LISTS = ("srcset", "imagesrcset")


def candidates(value: str) -> list[str]:
    """The addresses of a ``srcset``: one per comma, each before its descriptor."""
    return [parts[0] for candidate in value.split(",") if (parts := candidate.split())]


class Page(HTMLParser):
    """The addresses a page points to, the ids it carries and its canonical link."""

    def __init__(self, path: Path) -> None:
        super().__init__()
        self.links: list[str] = []
        self.ids: set[str] = set()
        self.canonical: str | None = None
        self.feed(path.read_text(encoding="utf-8"))

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        values = dict(attrs)
        if identifier := values.get("id"):
            self.ids.add(identifier)
        if tag == "link" and values.get("rel") == "canonical":
            self.canonical = values.get("href")
        self.links += [link for name in SINGLE if (link := values.get(name))]
        for name in LISTS:
            self.links += candidates(values.get(name) or "")


def problem(link: str, page: Path, site: Path, base: str) -> str | None:
    """Say what is wrong with one link of ``page``, or nothing."""
    url = urlsplit(urljoin(base + page.name, link))
    root = urlsplit(base)
    if (url.scheme, url.netloc) != (root.scheme, root.netloc):
        return None
    if not url.path.startswith(root.path):
        return f"leaves the site ({root.path})"

    target = site / unquote(url.path.removeprefix(root.path))
    if target.is_dir():
        target /= "index.html"
    if not target.is_file():
        return "no such file in the site"
    if not url.fragment or target.suffix != ".html":
        return None
    if unquote(url.fragment) not in Page(target).ids:
        return f"no element with this id in {target.relative_to(site).as_posix()}"
    return None


def main(arguments: list[str]) -> int:
    if len(arguments) != 1:
        print("usage: check_site_links.py <built site folder>", file=sys.stderr)
        return 2
    site = Path(arguments[0])
    missing = [name for name in PAGES if not (site / name).is_file()]
    if missing:
        print(f"{site} has no {' and no '.join(missing)}. Build the site first.", file=sys.stderr)
        return 2
    base = Page(site / "index.html").canonical
    if base is None:
        print("index.html carries no canonical link.", file=sys.stderr)
        return 2

    broken: list[str] = []
    checked = 0
    for name in PAGES:
        page = site / name
        for link in dict.fromkeys(Page(page).links):
            checked += 1
            if reason := problem(link, page, site, base):
                broken.append(f"{name}: {link}: {reason}")
    if broken:
        print("\n".join(broken), file=sys.stderr)
        print(f"{len(broken)} broken links", file=sys.stderr)
        return 1
    print(f"{checked} links checked, none broken")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
