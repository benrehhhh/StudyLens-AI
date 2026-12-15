"""GIFT export: pure formatter plus the authenticated download route."""

import json

from app import UserModel, db
from lib.gift import quiz_to_gift
from models import QuizModel
from tests.conftest import auth_headers_for

MCQ = {
    "id": "q1",
    "type": "multiple_choice",
    "question": "Which data structure uses FIFO order?",
    "options": ["Stack", "Queue", "Heap", "Tree"],
    "correctAnswer": 1,
    "topicTag": "Data Structures",
}

TRUE_FALSE = {
    "id": "q2",
    "type": "true_false",
    "question": "A stack follows LIFO order.",
    "correctAnswer": 0,
    "topicTag": "Data Structures",
}

IDENTIFICATION = {
    "id": "q3",
    "type": "identification",
    "question": "Name the algorithm that visits nodes level by level.",
    "correctAnswer": "BFS",
    "topicTag": "Algorithms",
}


def test_gift_formatter_emits_all_question_types():
    """GIFT includes MCQ, True/False, and Identification in one file."""
    gift, warnings = quiz_to_gift([MCQ, TRUE_FALSE, IDENTIFICATION])

    assert "Which data structure uses FIFO order?" in gift
    assert "A stack follows LIFO order." in gift
    assert "Name the algorithm that visits nodes level by level." in gift
    assert "BFS" in gift
    assert len(warnings) == 0

    # Multi-line structure: title line, opening brace, answers on separate lines, closing brace
    assert "::question-1::" in gift
    assert "::question-2::" in gift
    assert "::question-3::" in gift
    assert "{\n~Stack\n=Queue" in gift
    assert "~Heap" in gift
    assert "~Tree" in gift
    assert "{\n=TRUE" in gift
    assert "{\n=BFS" in gift
    assert "}\n\n::question-2::" in gift  # blank line between items


def test_gift_formatter_identification_included():
    """Identification questions are NOT skipped in GIFT (unlike Aiken)."""
    gift, warnings = quiz_to_gift([IDENTIFICATION])

    assert "Name the algorithm" in gift
    assert "BFS" in gift
    assert len(warnings) == 0

    assert "::question-1::" in gift
    assert "{\n=BFS" in gift


def test_gift_formatter_returns_empty_when_nothing_exportable():
    gift, warnings = quiz_to_gift([])
    assert gift == ""


def test_gift_export_route_includes_identification(client, init_database, app_instance):
    with app_instance.app_context():
        db.session.add(QuizModel(
            quiz_id="qz-gift",
            title="GIFT Export Quiz",
            subject_id="sub-1",
            subject_name="Intro to CS",
            teacher_id="tea-1",
            created_by_name="Bob Teacher",
            quiz_type="teacher",
            questions_json=json.dumps([MCQ, TRUE_FALSE, IDENTIFICATION]),
            is_published=True,
            created_at="2026-01-01T00:00:00Z",
        ))
        db.session.commit()
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    resp = client.get("/api/quizzes/qz-gift/export-gift", headers=headers)

    assert resp.status_code == 200, resp.get_data(as_text=True)
    assert "text/plain" in resp.headers["Content-Type"]
    assert "attachment" in resp.headers["Content-Disposition"]
    body = resp.data.decode("utf-8")
    assert "Which data structure uses FIFO order?" in body
    assert "A stack follows LIFO order." in body
    assert "Name the algorithm that visits nodes level by level." in body
    assert "BFS" in body
    assert resp.headers["X-Gift-Warnings"] == "0"


def test_gift_export_route_rejects_no_questions(client, init_database, app_instance):
    with app_instance.app_context():
        db.session.add(QuizModel(
            quiz_id="qz-empty-gift",
            title="Empty GIFT Quiz",
            subject_id="sub-1",
            subject_name="Intro to CS",
            teacher_id="tea-1",
            created_by_name="Bob Teacher",
            quiz_type="teacher",
            questions_json="[]",
            is_published=True,
            created_at="2026-01-01T00:00:00Z",
        ))
        db.session.commit()
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    resp = client.get("/api/quizzes/qz-empty-gift/export-gift", headers=headers)

    assert resp.status_code == 400
    data = resp.get_json()
    assert data["code"] == "NO_GIFT_QUESTIONS"
