"""Outline persistence and failure-recovery tests."""

from app import db
from models import MaterialModel, TopicModel
from services import outline_service
from services.outline_service import build_material_outline

TEXT = "Chapter 1 Cell Structure\nCells are the basic unit.\nChapter 2 Genetics\nGenes carry traits."


def _add_material():
    material = MaterialModel(
        material_id="mat-outline-1",
        subject_id="sub-1",
        teacher_id="tea-1",
        title="Biology Notes",
        description="",
        file_url="https://example.com/biology.pdf",
        file_type="pdf",
        file_size="100",
        uploaded_at="2026-01-01T00:00:00Z",
        material_type="course",
        uploaded_by="Bob Teacher",
        uploader_role="teacher",
        extracted_text=TEXT,
        outline_status="none",
    )
    db.session.add(material)
    db.session.commit()
    return material


def test_build_material_outline_returns_empty_for_missing_material():
    assert build_material_outline(None) == []


def test_build_material_outline_saves_topics_and_ready_status(init_database, app_instance):
    with app_instance.app_context():
        material = _add_material()

        rows = build_material_outline(material, text_override=TEXT, use_ai=False)

        assert rows
        fresh = db.session.get(MaterialModel, "mat-outline-1")
        assert fresh.outline_status == "ready"
        assert TopicModel.query.filter_by(material_id="mat-outline-1").count() == len(rows)


def test_build_material_outline_commit_failure_marks_failed_without_raising(
    init_database, app_instance, monkeypatch
):
    with app_instance.app_context():
        material = _add_material()
        real_commit = outline_service._commit_or_warn

        def flaky_commit(description, restage=None):
            if description == "material outline":
                db.session.rollback()
                db.session.remove()
                return False
            return real_commit(description, restage=restage)

        monkeypatch.setattr(outline_service, "_commit_or_warn", flaky_commit)

        rows = build_material_outline(material, text_override=TEXT, use_ai=False)

        assert rows == []
        fresh = db.session.get(MaterialModel, "mat-outline-1")
        assert fresh is not None
        assert fresh.outline_status == "failed"
        assert TopicModel.query.filter_by(material_id="mat-outline-1").count() == 0
