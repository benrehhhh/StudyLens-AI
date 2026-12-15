"""add_topic_taxonomy

Creates the ``topics`` table (hierarchical topic nodes derived from a material's
own table of contents / chapter headings) and adds outline state to
``learning_materials``.

The upgrade inspects the live schema first, so it is safe on fresh databases
(created by ``db.create_all()``) and on databases already healed by the startup
column repair.

Revision ID: f1a2b3c4d5e6
Revises: e7a8b9c0d1e2
Create Date: 2026-12-15 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f1a2b3c4d5e6'
down_revision: Union[str, None] = 'e7a8b9c0d1e2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _has_table(table):
    try:
        return sa.inspect(op.get_bind()).has_table(table)
    except Exception:
        return False


def _existing_columns(table):
    inspector = sa.inspect(op.get_bind())
    try:
        return {column["name"] for column in inspector.get_columns(table)}
    except Exception:
        return set()


def upgrade() -> None:
    if not _has_table("topics"):
        op.create_table(
            "topics",
            sa.Column("topic_id", sa.String(length=64), primary_key=True),
            sa.Column(
                "material_id",
                sa.String(length=64),
                sa.ForeignKey("learning_materials.material_id", ondelete="CASCADE"),
                nullable=True,
            ),
            sa.Column(
                "subject_id",
                sa.String(length=64),
                sa.ForeignKey("subjects.subject_id", ondelete="SET NULL"),
                nullable=True,
            ),
            sa.Column("parent_id", sa.String(length=64), nullable=True),
            sa.Column("name", sa.String(length=255), nullable=False),
            sa.Column("normalized_key", sa.String(length=255), nullable=False, server_default=""),
            sa.Column("source_ref", sa.Text(), nullable=True),
            sa.Column("content_text", sa.Text(), nullable=True),
            sa.Column("order_index", sa.Integer(), nullable=True),
            sa.Column("created_at", sa.String(length=64), nullable=False),
        )
        op.create_index("ix_topics_material_id", "topics", ["material_id"])
        op.create_index("ix_topics_normalized_key", "topics", ["normalized_key"])

    existing = _existing_columns("learning_materials")
    if existing:
        with op.batch_alter_table("learning_materials") as batch_op:
            if "outline_status" not in existing:
                batch_op.add_column(
                    sa.Column("outline_status", sa.String(length=20), nullable=False, server_default="none")
                )
            if "outline_summary" not in existing:
                batch_op.add_column(sa.Column("outline_summary", sa.Text(), nullable=True))


def downgrade() -> None:
    existing = _existing_columns("learning_materials")
    if existing:
        with op.batch_alter_table("learning_materials") as batch_op:
            if "outline_summary" in existing:
                batch_op.drop_column("outline_summary")
            if "outline_status" in existing:
                batch_op.drop_column("outline_status")
    if _has_table("topics"):
        op.drop_table("topics")
