"""add_quiz_layout_columns

Adds quiz pagination/layout preferences to the quizzes table so the player and
create/edit flows can honor a per-quiz layout mode and page size.

* quizzes.layout_mode (String(16), default "paged") — one of "one", "scroll", "paged"
* quizzes.questions_per_page (Integer, default 3) — questions shown per page when paged

The upgrade inspects the live schema and only adds columns that are missing, so it
is safe on fresh databases created directly from the current models and on existing
databases that have already been patched by startup repair.

Revision ID: d6f7a8b9e0f2
Revises: c4d5e6f7a8b9
Create Date: 2026-12-03 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'd6f7a8b9e0f2'
down_revision: Union[str, None] = 'c4d5e6f7a8b9'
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
        if "layout_mode" not in existing:
            batch_op.add_column(sa.Column("layout_mode", sa.String(length=16), nullable=True, server_default="paged"))
        if "questions_per_page" not in existing:
            batch_op.add_column(sa.Column("questions_per_page", sa.Integer(), nullable=True, server_default="3"))


def downgrade() -> None:
    existing = _existing_columns("quizzes")
    with op.batch_alter_table("quizzes") as batch_op:
        if "questions_per_page" in existing:
            batch_op.drop_column("questions_per_page")
        if "layout_mode" in existing:
            batch_op.drop_column("layout_mode")
