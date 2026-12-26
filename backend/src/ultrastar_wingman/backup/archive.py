"""The backup file: one `.zip` with everything Wingman remembers.

```
manifest.json                 which Wingman made it, when, and at which database version
wingman.db                    the database, without the login sessions
avatars/<player id>.<ext>
achievement_icons/<achievement id>.<ext>
```

The format layer and nothing else: no FastAPI and no knowledge of the data folder's staging
(`folders.py`) or of what is in the database (`database.py`). `write_archive` packs a snapshot,
`read_archive` unpacks a stranger's file into an empty folder.

The file comes off somebody's disk and is treated as if a stranger had written it:

* nothing is extracted by the name the zip gives. A name has to be one of the four shapes above,
  character by character, before any path is made from it, so no name can lead out of the folder;
* a link, an encrypted member and a name that is there twice are refused;
* the caps are checked against the sizes the zip declares before a byte is written, and every
  member is unpacked in pieces and refused once it is longer than it declares (`_chunks`);
* the list of members is capped before it is read (`_GuardedFile`);
* a picture has to be one Wingman would have accepted as an upload.

Every refusal is a `BackupError` whose message is a whole sentence for the host: the API hands
it on as it is. What `write_archive` makes is always something `read_archive` takes.
"""

import copy
import json
import logging
import re
import shutil
import stat
import struct
import zipfile
import zlib
from collections.abc import Iterator, Mapping
from datetime import UTC, datetime
from pathlib import Path
from typing import IO, BinaryIO, cast

from pydantic import AwareDatetime, BaseModel, Field, ValidationError

from ..achievements.archive import RESERVED_NAMES
from ..config import ACHIEVEMENT_ICONS_FOLDER, AVATARS_FOLDER, DATABASE_FILE
from ..images import IMAGE_MEDIA_TYPES, MAX_IMAGE_BYTES, validate_image

logger = logging.getLogger(__name__)

# The one format there is. A change an older Wingman could not read gets the next number.
FORMAT = 1

MANIFEST_FILE = "manifest.json"
PICTURE_FOLDERS = (AVATARS_FOLDER, ACHIEVEMENT_ICONS_FOLDER)

# The file itself. The database is a few megabytes and the pictures are the rest: at the 5 MB
# one may have, this is four hundred of them, and thousands at the size phones really send. It
# also keeps the file below what needs the zip64 extension.
MAX_BACKUP_BYTES = 2 * 1024 * 1024 * 1024

# What it may unpack to, the cap a zip bomb meets. Twice the file: pictures do not compress, and
# a database compresses well but is small beside this.
MAX_UNCOMPRESSED_BYTES = 4 * 1024 * 1024 * 1024

# One picture per player and per achievement: far past any party, and few enough to list.
MAX_MEMBERS = 20_000

# The zip's list of its members. One entry is 46 bytes, a name of at most 87 here, and whatever
# another zip program adds (its own times, a comment); 64 KB more for the end of the file, which
# `zipfile` searches for the list.
MAX_DIRECTORY_BYTES = MAX_MEMBERS * 256 + 128 * 1024

# Four short fields.
MAX_MANIFEST_BYTES = 64 * 1024

CHUNK_BYTES = 1024 * 1024

# A player's or an achievement's id and the extension: what Wingman names a picture. No dots,
# separators, colons or control characters, so it is a plain file name on every system.
_PICTURE_NAME = re.compile(r"([A-Za-z0-9][A-Za-z0-9_-]{0,63})(\.[a-z]+)", re.ASCII)


class BackupError(ValueError):
    """Something is wrong with a backup. The message is a whole sentence for the host."""


class BackupTooLargeError(BackupError):
    """Past one of the caps."""


class FileInUseError(BackupError):
    """Another program keeps a file open that has to be moved."""

    def __init__(self) -> None:
        super().__init__(
            "Another program has a file in Wingman's data folder open. Close it, then try again."
        )


class NotEnoughSpaceError(BackupError):
    """The drive has no room for it."""

    def __init__(self) -> None:
        super().__init__(
            "The drive that holds Wingman's data folder is too full for this. "
            "Free some space and try again."
        )


def newer_wingman(app_version: str | None) -> BackupError:
    """The refusal of a backup this Wingman is too old for."""
    version = "" if app_version is None else f" ({app_version})"
    return BackupError(
        f"This backup was made by a newer Wingman{version}. "
        "Update Wingman first, then restore the backup."
    )


def damaged(what: str) -> BackupError:
    return BackupError(f"This backup is damaged: {what}. Try another copy of the file.")


class Manifest(BaseModel):
    """`manifest.json`. Unknown keys are ignored: a later Wingman may say more about a backup
    without making it unreadable to this one."""

    format: int = FORMAT
    # It ends up in the console and on the page, so it is held to what a version looks like.
    app_version: str = Field(pattern=r"^[0-9A-Za-z.+-]{1,64}$")
    schema_revision: str = Field(pattern=r"^[0-9A-Za-z_]{1,64}$")
    # Bounded to dates a clock can show: near the ends of the calendar, turning one into the
    # local day fails.
    created_at: AwareDatetime = Field(
        ge=datetime(2020, 1, 1, tzinfo=UTC), lt=datetime(2200, 1, 1, tzinfo=UTC)
    )


def write_archive(
    target: Path, manifest: Manifest, database: Path, pictures: Mapping[str, Path]
) -> None:
    """Pack the snapshot and the pictures of each folder (`PICTURE_FOLDERS`) into `target`.

    A file in a picture folder that is not a picture Wingman could have put there is left out,
    with a line in the log: the restore would refuse the whole backup over it."""
    size = database.stat().st_size
    members = 2
    with zipfile.ZipFile(
        target, "w", compression=zipfile.ZIP_DEFLATED, strict_timestamps=False
    ) as archive:
        archive.writestr(MANIFEST_FILE, manifest.model_dump_json(indent=2) + "\n")
        _refuse_too_large(size, members)
        archive.write(database, DATABASE_FILE)
        for folder in PICTURE_FOLDERS:
            for path in _files_in(pictures[folder]):
                data = _stored_picture(path)
                if data is None:
                    continue
                size += len(data)
                members += 1
                _refuse_too_large(size, members)
                # Stored: a jpeg, a png and a webp are compressed already.
                archive.writestr(f"{folder}/{path.name}", data, compress_type=zipfile.ZIP_STORED)
    if target.stat().st_size > MAX_BACKUP_BYTES:
        raise _too_large_to_make()


def _too_large_to_make() -> BackupTooLargeError:
    return BackupTooLargeError(
        "There is too much data for one backup file. "
        "Close Wingman and copy its data folder by hand instead."
    )


def _refuse_too_large(size: int, members: int) -> None:
    if size > MAX_UNCOMPRESSED_BYTES or members > MAX_MEMBERS:
        raise _too_large_to_make()


def _files_in(directory: Path) -> list[Path]:
    if not directory.is_dir():
        return []
    return sorted(path for path in directory.iterdir() if path.is_file())


def _stored_picture(path: Path) -> bytes | None:
    if not is_picture_name(path.name):
        logger.warning("Left '%s' out of the backup: it is not one of Wingman's pictures", path)
        return None
    try:
        # One byte over is enough to refuse it, however large the file is.
        with path.open("rb") as file:
            data = file.read(MAX_IMAGE_BYTES + 1)
        validate_image(IMAGE_MEDIA_TYPES[path.suffix], data)
    except FileNotFoundError:
        # Replaced or removed since the folder was listed: somebody changed their picture.
        return None
    except ValueError:
        logger.warning("Left '%s' out of the backup: it is not a picture", path)
        return None
    return data


def is_picture_name(name: str) -> bool:
    """Whether `name` is a plain file name Wingman gives a picture."""
    match = _PICTURE_NAME.fullmatch(name)
    return (
        match is not None
        and match[2] in IMAGE_MEDIA_TYPES
        and match[1].lower() not in RESERVED_NAMES
    )


def read_archive(source: BinaryIO, directory: Path) -> Manifest:
    """Unpack a backup into `directory`, an empty folder, and return its manifest.

    Afterwards the folder holds `wingman.db` and both picture folders, empty ones included.
    Raises `BackupError`, and then whatever was already written is the caller's to delete. What
    is *in* the database is not looked at here (`database.check`)."""
    with _open(source) as archive:
        infos = _unique(archive.infolist())
        # First, so a backup in a later format is told apart from a broken one.
        manifest = _read_manifest(archive, infos)
        database, pictures = _sort_members(infos)
        total = sum(info.file_size for info in infos.values())
        if total > MAX_UNCOMPRESSED_BYTES:
            raise BackupTooLargeError(
                "This backup unpacks to more than "
                f"{MAX_UNCOMPRESSED_BYTES // 1024**3} GB, which is more than Wingman takes."
            )
        if shutil.disk_usage(directory).free < total:
            raise NotEnoughSpaceError
        for folder in PICTURE_FOLDERS:
            (directory / folder).mkdir()
        _unpack(archive, database, directory / DATABASE_FILE)
        for folder, name, info in pictures:
            data = _read_member(archive, info)
            try:
                validate_image(IMAGE_MEDIA_TYPES[Path(name).suffix], data)
            except ValueError as error:
                raise damaged(f"'{folder}/{name}' is not a picture") from error
            (directory / folder / name).write_bytes(data)
    return manifest


def _unique(infos: list[zipfile.ZipInfo]) -> dict[str, zipfile.ZipInfo]:
    """The members by name. Compared without case, as Windows would when it writes them."""
    if len(infos) > MAX_MEMBERS:
        raise _too_many_members()
    found: dict[str, zipfile.ZipInfo] = {}
    seen: set[str] = set()
    for info in infos:
        if info.filename.casefold() in seen:
            raise damaged("it holds a file twice")
        seen.add(info.filename.casefold())
        found[info.filename] = info
    return found


def _read_manifest(archive: zipfile.ZipFile, infos: Mapping[str, zipfile.ZipInfo]) -> Manifest:
    info = infos.get(MANIFEST_FILE)
    if info is None:
        raise BackupError(
            f"This is not a Wingman backup: there is no {MANIFEST_FILE} in it. "
            "Choose the .zip file Wingman saved, as it was saved."
        )
    _check_member(info)
    if info.file_size > MAX_MANIFEST_BYTES:
        raise damaged(f"its {MANIFEST_FILE} is too large")
    try:
        document = json.loads(_read_member(archive, info))
    except (ValueError, RecursionError) as error:
        raise damaged(f"its {MANIFEST_FILE} cannot be read") from error
    if isinstance(document, dict):
        number = document.get("format")
        if isinstance(number, int) and number > FORMAT:
            # Nothing else in it is known to mean what it means here, its version included.
            raise newer_wingman(None)
    try:
        manifest = Manifest.model_validate(document)
    except ValidationError as error:
        raise damaged(f"its {MANIFEST_FILE} cannot be read") from error
    if "format" not in manifest.model_fields_set or manifest.format != FORMAT:
        raise damaged(f"its {MANIFEST_FILE} cannot be read")
    return manifest


def _sort_members(
    infos: Mapping[str, zipfile.ZipInfo],
) -> tuple[zipfile.ZipInfo, list[tuple[str, str, zipfile.ZipInfo]]]:
    """The database, and every picture with its folder and its file name. Anything else a zip
    can hold is refused by its name."""
    database: zipfile.ZipInfo | None = None
    pictures: list[tuple[str, str, zipfile.ZipInfo]] = []
    for name, info in infos.items():
        _check_member(info)
        if name == MANIFEST_FILE:
            continue
        if name == DATABASE_FILE:
            database = info
            continue
        folder, _, file_name = name.partition("/")
        if folder in PICTURE_FOLDERS:
            if file_name == "":
                # The folder itself, which a zip program adds when somebody packs one again.
                continue
            if is_picture_name(file_name):
                if info.file_size > MAX_IMAGE_BYTES:
                    raise damaged(f"'{name}' is too large for a picture")
                pictures.append((folder, file_name, info))
                continue
        # `!r`: the name is a stranger's and may hold anything, a line break included.
        raise damaged(f"{name[:100]!r} does not belong in it")
    if database is None:
        raise damaged(f"there is no {DATABASE_FILE} in it")
    return database, pictures


def _check_member(info: zipfile.ZipInfo) -> None:
    """Refuse what no backup holds, whatever its name says."""
    if info.orig_filename != info.filename:
        # `zipfile` turns a backslash into a slash on Windows and cuts a name at a NUL: the name
        # checked would not be the name in the file.
        raise damaged(f"{info.orig_filename[:100]!r} does not belong in it")
    kind = stat.S_IFMT(info.external_attr >> 16)
    if kind not in (0, stat.S_IFREG, stat.S_IFDIR):
        raise damaged(f"{info.filename[:100]!r} is a link, not a file")
    if info.flag_bits & 0x1:
        raise BackupError(
            "This backup is locked with a password. Use the file as Wingman saved it."
        )
    if info.compress_type not in (zipfile.ZIP_STORED, zipfile.ZIP_DEFLATED):
        raise damaged(f"{info.filename[:100]!r} cannot be unpacked")


# What `zipfile` raises for a file that is not what it says it is. An offset before the start or
# past what a file can have is an `OSError` or an `OverflowError` of the seek.
_BROKEN = (
    zipfile.BadZipFile,
    zlib.error,
    struct.error,
    EOFError,
    NotImplementedError,
    RuntimeError,
    OverflowError,
    ValueError,
    OSError,
)


def _read_member(archive: zipfile.ZipFile, info: zipfile.ZipInfo) -> bytes:
    """One small member, whole. Its declared size was checked."""
    return b"".join(_chunks(archive, info))


def _unpack(archive: zipfile.ZipFile, info: zipfile.ZipInfo, target: Path) -> None:
    with target.open("xb") as unpacked:
        for chunk in _chunks(archive, info):
            unpacked.write(chunk)


def _chunks(archive: zipfile.ZipFile, info: zipfile.ZipInfo) -> Iterator[bytes]:
    """The member's bytes, refused as soon as there are more of them than it declares.

    Piece by piece, because `ZipFile.read` unpacks up to a gigabyte before it looks at the size.
    And `zipfile` hands out no more than the declared size without a word about the rest, so it
    is told of one byte more, and that byte is the one no honest member has. Only reading is
    caught here: an error of whoever writes the bytes stays what it is."""
    one_more = copy.copy(info)
    one_more.file_size += 1
    left = info.file_size
    try:
        with archive.open(one_more) as packed:
            while chunk := packed.read(CHUNK_BYTES):
                left -= len(chunk)
                if left < 0:
                    break
                yield chunk
    except _BROKEN as error:
        raise damaged(f"'{info.filename}' cannot be unpacked") from error
    if left != 0:
        raise damaged(f"'{info.filename}' is not as large as it says")


class _GuardedFile:
    """The uploaded file as `zipfile` reads it, with a cap on what it may read to find out what
    is in there. It loads the whole list of members in one go, and one of a million tiny entries
    is half a gigabyte of memory. Capping the read itself holds for every shape of that list,
    whatever the file says about its length or its number of entries."""

    def __init__(self, source: BinaryIO) -> None:
        self._source = source
        self.allowed: int | None = MAX_DIRECTORY_BYTES

    def read(self, size: int = -1) -> bytes:
        if self.allowed is None:
            return self._source.read(size)
        if size > self.allowed:
            raise _too_many_members()
        data = self._source.read(self.allowed + 1 if size < 0 else size)
        self.allowed -= len(data)
        if self.allowed < 0:
            raise _too_many_members()
        return data

    def seek(self, offset: int, whence: int = 0) -> int:
        return self._source.seek(offset, whence)

    def tell(self) -> int:
        return self._source.tell()

    def seekable(self) -> bool:
        return True


def _open(source: BinaryIO) -> zipfile.ZipFile:
    guarded = _GuardedFile(source)
    try:
        # The cast: it is all of a file `zipfile` asks for when it only reads.
        archive = zipfile.ZipFile(cast(IO[bytes], guarded))
    except BackupError:
        raise
    except _BROKEN as error:
        raise BackupError(
            "This is not a Wingman backup. Choose the .zip file Wingman saved."
        ) from error
    guarded.allowed = None
    return archive


def _too_many_members() -> BackupTooLargeError:
    return BackupTooLargeError(
        f"This backup holds more than {MAX_MEMBERS} files, which is more than Wingman takes."
    )
