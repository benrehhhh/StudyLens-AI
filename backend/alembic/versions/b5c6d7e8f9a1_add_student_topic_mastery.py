"""add_student_topic_mastery_table

Adds the student_topic_mastery table used by Bayesian Knowledge Tracing to track
per-topic knowledge probability (p_known) for each (student, subject, topic).
Supersedes the raw-average learning_level heuristic with topic/chapter/subject
mastery rollups.

Idempotent: inspects the live schema and only creates the table / index when they
are missing, so it is safe on fresh databases and on databases where a previous
run created the table but failed to record the Alembic version.

Revision ID: b5c6d7e8f9a1
Revises: f2a3b4c5d6e7
Create Date: 2026-12-21 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'b5c6d7e8f9a1'
down_revision: Union[str, None] = 'f2a3b4c5d6e7'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _existing_tables():
    inspector = sa.inspect(op.get_bind())
    try:
        return set(inspector.get_table_names())
    except Exception:
        return set()


def upgrade() -> None:
    existing = _existing_tables()
    if "student_topic_mastery" not in existing:
        op.create_table(
            "student_topic_mastery",
            sa.Column("state_id", sa.String(length=64), nullable=False),
            sa.Column("student_id", sa.String(length=64), nullable=False),
            sa.Column("subject_id", sa.String(length=64), nullable=False),
            sa.Column("topic_id", sa.String(length=64), nullable=False),
            sa.Column("p_known", sa.Float(), nullable=False, server_default="0.25"),
            sa.Column("p_learn", sa.Float(), nullable=False, server_default="0.30"),
            sa.Column("p_slip", sa.Float(), nullable=False, server_default="0.10"),
            sa.Column("p_guess", sa.Float(), nullable=False, server_default="0.25"),
            sa.Column("attempt_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("correct_count", sa.Integer(), nullable=False, server_default="0"),
            sa.Column("last_updated_at", sa.String(length=64), nullable=False),
            sa.ForeignKeyConstraint(
                ["student_id"], ["users.user_id"], ondelete="CASCADE"
            ),
            sa.ForeignKeyConstraint(
                ["subject_id"], ["subjects.subject_id"], ondelete="CASCADE"
            ),
            sa.ForeignKeyConstraint(
                ["topic_id"], ["topics.topic_id"], ondelete="CASCADE"
            ),
            sa.PrimaryKeyConstraint("state_id"),
            sa.UniqueConstraint(
                "student_id", "subject_id", "topic_id",
                name="uq_student_subject_topic",
            ),
        )
    existing_indexes = set()
    if "student_topic_mastery" in existing:
        inspector = sa.inspect(op.get_bind())
        try:
            existing_indexes = {
                idx["name"] for idx in inspector.get_indexes("student_topic_mastery")
            }
        except Exception:
            pass
    if "ix_student_topic_mastery_student_subject" not in existing_indexes:
        op.create_index(
            "ix_student_topic_mastery_student_subject",
            "student_topic_mastery",
            ["student_id", "subject_id"],
        )


def downgrade() -> None:
    existing = _existing_tables()
    if "student_topic_mastery" in existing:
        op.drop_index(
            "ix_student_topic_mastery_student_subject",
            table_name="student_topic_mastery",
        )
        op.drop_table("student_topic_mastery")
