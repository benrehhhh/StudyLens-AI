"""add_topic_taxonomy_and_satisfaction

Adds syllabus topic taxonomies to materials/quizzes and a satisfaction survey
table, and removes duplicate student_progress rows created by the old upsert bug.

Revision ID: f8b9c0d1e2f3
Revises: e7a8b9c0d1e2
Create Date: 2026-12-14 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f8b9c0d1e2f3'
down_revision: Union[str, None] = 'e7a8b9c0d1e2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _existing_columns(table):
    inspector = sa.inspect(op.get_bind())
    try:
        return {column["name"] for column in inspector.get_columns(table)}
    except Exception:
        return set()


def _has_table(table):
    try:
        return sa.inspect(op.get_bind()).has_table(table)
    except Exception:
        return False


def upgrade() -> None:
    material_cols = _existing_columns("learning_materials")
    with op.batch_alter_table("learning_materials") as batch_op:
        if "topic_taxonomy_json" not in material_cols:
            batch_op.add_column(sa.Column("topic_taxonomy_json", sa.Text(), nullable=True))

    quiz_cols = _existing_columns("quizzes")
    with op.batch_alter_table("quizzes") as batch_op:
        if "topic_taxonomy_json" not in quiz_cols:
            batch_op.add_column(sa.Column("topic_taxonomy_json", sa.Text(), nullable=True))

    if not _has_table("satisfaction_responses"):
        op.create_table(
            "satisfaction_responses",
            sa.Column("response_id", sa.String(length=64), primary_key=True),
            sa.Column("student_id", sa.String(length=64),
                      sa.ForeignKey("users.user_id", ondelete="CASCADE"), nullable=False),
            sa.Column("subject_id", sa.String(length=64),
                      sa.ForeignKey("subjects.subject_id", ondelete="CASCADE"), nullable=False),
            sa.Column("quiz_id", sa.String(length=64),
                      sa.ForeignKey("quizzes.quiz_id", ondelete="SET NULL"), nullable=True),
            sa.Column("phase", sa.String(length=20), nullable=True),
            sa.Column("rating", sa.Integer(), nullable=False),
            sa.Column("comment", sa.Text(), nullable=True),
            sa.Column("submitted_at", sa.String(length=64), nullable=False),
        )

    # Data repair: collapse duplicate student_progress rows (keep the newest per
    # student + subject). Safe to run repeatedly.
    if _has_table("student_progress"):
        bind = op.get_bind()
        rows = bind.execute(
            sa.text(
                "SELECT progress_id, student_id, subject_id, updated_at "
                "FROM student_progress"
            )
        ).fetchall()
        newest = {}
        for progress_id, student_id, subject_id, updated_at in rows:
            key = (student_id, subject_id)
            current = newest.get(key)
            if current is None or str(updated_at or "") > str(current[1] or ""):
                newest[key] = (progress_id, updated_at)
        keep = {entry[0] for entry in newest.values()}
        duplicates = [row[0] for row in rows if row[0] not in keep]
        for progress_id in duplicates:
            bind.execute(
                sa.text("DELETE FROM student_progress WHERE progress_id = :pid"),
                {"pid": progress_id},
            )


def downgrade() -> None:
    if _has_table("satisfaction_responses"):
        op.drop_table("satisfaction_responses")

    quiz_cols = _existing_columns("quizzes")
    with op.batch_alter_table("quizzes") as batch_op:
        if "topic_taxonomy_json" in quiz_cols:
            batch_op.drop_column("topic_taxonomy_json")

    material_cols = _existing_columns("learning_materials")
    with op.batch_alter_table("learning_materials") as batch_op:
        if "topic_taxonomy_json" in material_cols:
            batch_op.drop_column("topic_taxonomy_json")
