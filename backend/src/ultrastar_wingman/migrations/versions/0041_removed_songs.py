"""the songs that left the library, so they keep their id

Revision ID: 0041
Revises: 0040

One table, `removed_songs`: a row per song that a scan no longer found, or whose row was deleted
without its folder. Scores, wishes, favorites, tags, comments and playlist entries are keyed by
the song's id and stay behind when it goes; a song found again got a new id and came back bare,
and one a tag hid from guests came back visible. With the old id kept here (and where the song
was, what it was, when the library first found it and its audio file's ReplayGain) a scan gives
it back (`songs.scanner._reconcile`). The other song fields are the ones the achievements read,
so that a score on a song that is only away goes on counting for a badge.

No backfill: a song removed before this revision left nothing behind that says where it was.

Autogenerate also proposed index changes on `players.user_id` and `sessions.user_id`: a
difference between the models and earlier revisions that has nothing to do with this one, so
they are left out.
"""

import sqlalchemy as sa
from alembic import op

revision: str = "0041"
down_revision: str | None = "0040"
branch_labels: str | None = None
depends_on: str | None = None


def upgrade() -> None:
    op.create_table(
        "removed_songs",
        sa.Column("id", sa.String(length=64), nullable=False),
        sa.Column("directory", sa.Text(), nullable=False),
        sa.Column("txt_file", sa.Text(), nullable=False),
        sa.Column("fingerprint", sa.String(length=512), nullable=False),
        sa.Column("title", sa.Text(), nullable=False),
        sa.Column("artist", sa.Text(), nullable=False),
        sa.Column("genre", sa.Text(), nullable=True),
        sa.Column("language", sa.Text(), nullable=True),
        sa.Column("edition", sa.Text(), nullable=True),
        sa.Column("year", sa.Integer(), nullable=True),
        sa.Column("is_duet", sa.Boolean(), nullable=False),
        sa.Column("video_file", sa.Text(), nullable=True),
        sa.Column("audio_file", sa.Text(), nullable=True),
        sa.Column("replay_gain_db", sa.Float(), nullable=True),
        sa.Column("replay_gain_peak", sa.Float(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("removed_at", sa.DateTime(timezone=True), nullable=False),
        sa.PrimaryKeyConstraint("id"),
    )


def downgrade() -> None:
    op.drop_table("removed_songs")
