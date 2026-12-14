"""add_quiz_review_and_assessment_impact_columns

Adds the instructor review gate and learning-impact instrumentation to quizzes.

* quizzes.review_status / reviewed_by_id / reviewed_by_name / reviewed_at /
  review_notes -- AI-generated quizzes start ``pending`` and must be approved
  before they can be published.
* quizzes.assessment_phase -- ``practice`` | ``pre_test`` | ``post_test``
* quizzes.group_tag -- ``experimental`` | ``control`` | null

Legacy rows are backfilled to ``approved`` so existing published quizzes keep
working. The upgrade inspects the live schema and only adds columns that are
missing, so it is safe on fresh databases created directly from the current
models and on databases already patched by startup repair.

Revision ID: e7a8b9c0d1e2
Revises: d6f7a8b9e0f2
Create Date: 2026-12-10 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'e7a8b9c0d1e2'
down_revision: Union[str, None] = 'd6f7a8b9e0f2'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _existing_columns(table):
    inspector = sa.inspect(op.get_bind())
    try:
        return {column["name"] for column in inspector.get_columns(table)}
    except Exception:
        return set()


def upgrade() -> None:
    existing = _existing_columns("quizzes")
    with op.batch_alter_table("quizzes") as batch_op:
        if "review_status" not in existing:
            batch_op.add_column(sa.Column("review_status", sa.String(length=20), nullable=False, server_default="pending"))
        if "reviewed_by_id" not in existing:
            batch_op.add_column(sa.Column("reviewed_by_id", sa.String(length=64), nullable=True))
        if "reviewed_by_name" not in existing:
            batch_op.add_column(sa.Column("reviewed_by_name", sa.String(length=128), nullable=True))
        if "reviewed_at" not in existing:
            batch_op.add_column(sa.Column("reviewed_at", sa.String(length=64), nullable=True))
        if "review_notes" not in existing:
            batch_op.add_column(sa.Column("review_notes", sa.Text(), nullable=True))
        if "assessment_phase" not in existing:
            batch_op.add_column(sa.Column("assessment_phase", sa.String(length=20), nullable=False, server_default="practice"))
        if "group_tag" not in existing:
            batch_op.add_column(sa.Column("group_tag", sa.String(length=20), nullable=True))

    # Legacy quizzes predate the review gate: treat them as already approved so
    # publishing/reading them keeps working. Only rows still on the default are
    # touched, so this is idempotent.
    op.get_bind().execute(
        sa.text(
            "UPDATE quizzes SET review_status = 'approved' "
            "WHERE review_status IS NULL OR review_status = 'pending'"
        )
    )
    op.get_bind().execute(
        sa.text(
            "UPDATE quizzes SET review_notes = 'Legacy quiz (pre-review)' "
            "WHERE review_notes IS NULL"
        )
    )


def downgrade() -> None:
    existing = _existing_columns("quizzes")
    with op.batch_alter_table("quizzes") as batch_op:
        if "group_tag" in existing:
            batch_op.drop_column("group_tag")
        if "assessment_phase" in existing:
            batch_op.drop_column("assessment_phase")
        if "review_notes" in existing:
            batch_op.drop_column("review_notes")
        if "reviewed_at" in existing:
            batch_op.drop_column("reviewed_at")
        if "reviewed_by_name" in existing:
            batch_op.drop_column("reviewed_by_name")
        if "reviewed_by_id" in existing:
            batch_op.drop_column("reviewed_by_id")
        if "review_status" in existing:
            batch_op.drop_column("review_status")
