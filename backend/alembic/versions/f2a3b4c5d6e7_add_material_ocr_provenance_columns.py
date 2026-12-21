"""add_material_ocr_provenance_columns

Adds OCR / image-text-extraction provenance columns to learning_materials so the
UI can warn about blurry or handwritten uploads and offer a text-review step:

* learning_materials.ocr_confidence       -- combined recognition confidence 0.0-1.0
* learning_materials.recognition_method   -- vision | tesseract | merged | none
* learning_materials.handwriting_detected -- likely handwriting present
* learning_materials.preprocessing_applied -- JSON list of cleanup steps
* learning_materials.raw_extracted_text   -- raw recognizer output before cleaning

The upgrade inspects the live schema and only adds columns that are missing, so
it is safe on fresh databases and on databases already patched by startup repair.

Revision ID: f2a3b4c5d6e7_add_material_ocr_provenance_columns
Revises: f1a2b3c4d5e6
Create Date: 2026-12-11 00:00:00.000000

"""
from typing import Sequence, Union

from alembic import op
import sqlalchemy as sa


# revision identifiers, used by Alembic.
revision: str = 'f2a3b4c5d6e7'
down_revision: Union[str, None] = 'f1a2b3c4d5e6'
branch_labels: Union[str, Sequence[str], None] = None
depends_on: Union[str, Sequence[str], None] = None


def _existing_columns(table):
    inspector = sa.inspect(op.get_bind())
    try:
        return {column["name"] for column in inspector.get_columns(table)}
    except Exception:
        return set()


def upgrade() -> None:
    existing = _existing_columns("learning_materials")
    with op.batch_alter_table("learning_materials") as batch_op:
        if "ocr_confidence" not in existing:
            batch_op.add_column(sa.Column("ocr_confidence", sa.Float(), nullable=True))
        if "recognition_method" not in existing:
            batch_op.add_column(sa.Column("recognition_method", sa.String(length=32), nullable=True))
        if "handwriting_detected" not in existing:
            batch_op.add_column(sa.Column("handwriting_detected", sa.Boolean(), nullable=False, server_default=sa.false()))
        if "preprocessing_applied" not in existing:
            batch_op.add_column(sa.Column("preprocessing_applied", sa.Text(), nullable=True))
        if "raw_extracted_text" not in existing:
            batch_op.add_column(sa.Column("raw_extracted_text", sa.Text(), nullable=True))


def downgrade() -> None:
    existing = _existing_columns("learning_materials")
    with op.batch_alter_table("learning_materials") as batch_op:
        if "raw_extracted_text" in existing:
            batch_op.drop_column("raw_extracted_text")
        if "preprocessing_applied" in existing:
            batch_op.drop_column("preprocessing_applied")
        if "handwriting_detected" in existing:
            batch_op.drop_column("handwriting_detected")
        if "recognition_method" in existing:
            batch_op.drop_column("recognition_method")
        if "ocr_confidence" in existing:
            batch_op.drop_column("ocr_confidence")
