"""who sings the two parts of a duet

Revision ID: 0042
Revises: 0041

Two nullable columns on `songs`: `duet_singer_1` and `duet_singer_2`, the names a duet's file
gives its two parts (`#P1` / `#P2`, or the older `#DUETSINGERP1` / `#DUETSINGERP2`). The player
selection, the host screen and the running song say them beside the part each slot sings.

No backfill: every scan re-parses every txt and writes the columns, so the next start fills
them. Until then both are NULL, which reads as a duet that names nobody.

`removed_songs` gets no twin: the achievements do not read the names, and a song that comes
back is parsed again.

Idempotent the way 0035 is: a column already there is left alone.
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0042"
down_revision: str | None = "0041"
branch_labels: str | None = None
depends_on: str | None = None

COLUMNS = ("duet_singer_1", "duet_singer_2")


def _present() -> set[str]:
    return {column["name"] for column in sa.inspect(op.get_bind()).get_columns("songs")}


def upgrade() -> None:
    present = _present()
    for name in COLUMNS:
        if name not in present:
            op.add_column("songs", sa.Column(name, sa.Text(), nullable=True))


def downgrade() -> None:
    present = _present()
    for name in COLUMNS:
        if name in present:
            op.drop_column("songs", name)
