"""guests and accounts may search USDB and download, in a new database

Revision ID: 0040
Revises: 0039

The owner's decision of 2026-12-24: everybody at a party may add songs, so Guest and User
start with `usdb.search`, `downloads.view` and `downloads.manage`. Trusted has had all three
since 0006.

**A new database only.** A group's rights are rows and only a revision writes the first ones,
so the new default has to be seeded here; but an install somebody has used keeps what its host
set, and a host who left the old default alone cannot be told from one who wanted it. New
means that nobody has ever used it: no account, no login (the host screen's is one), no
setting and no song. Opening the host screen, which the program does by itself at its first
start, already leaves a row.

Written out literally, never imported from `auth.permissions` (0006's rule).
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0040"
down_revision: str | None = "0039"
branch_labels: str | None = None
depends_on: str | None = None

CAPABILITIES = ("usdb.search", "downloads.view", "downloads.manage")
GROUPS = ("guest", "user")

# Empty in a database no Wingman has served yet. The lifespan writes to them only after the
# migrations have run.
_USED_TABLES = ("users", "sessions", "settings", "songs")

_GRANT = sa.text(
    "INSERT INTO group_capabilities (group_id, capability) SELECT :group_id, :capability "
    "WHERE NOT EXISTS (SELECT 1 FROM group_capabilities "
    "WHERE group_id = :group_id AND capability = :capability)"
)


def _is_new() -> bool:
    connection = op.get_bind()
    return not any(
        connection.scalar(sa.text(f"SELECT EXISTS (SELECT 1 FROM {table})"))
        for table in _USED_TABLES
    )


def upgrade() -> None:
    if not _is_new():
        return
    for group_id in GROUPS:
        for capability in CAPABILITIES:
            op.execute(_GRANT.bindparams(group_id=group_id, capability=capability))


def downgrade() -> None:
    """Nothing to take back: the rows may be the host's own by now."""
