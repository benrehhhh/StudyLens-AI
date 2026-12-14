"""Aiken export: pure formatter plus the authenticated download route."""

import json

from app import UserModel, db
from lib.aiken import quiz_to_aiken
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


def _seed_quiz(app_instance, questions, quiz_id="qz-aiken"):
    with app_instance.app_context():
        db.session.add(QuizModel(
            quiz_id=quiz_id,
            title="Aiken Export Quiz",
            subject_id="sub-1",
            subject_name="Intro to CS",
            teacher_id="tea-1",
            created_by_name="Bob Teacher",
            quiz_type="teacher",
            questions_json=json.dumps(questions),
            is_published=True,
            created_at="2026-01-01T00:00:00Z",
        ))
        db.session.commit()


def test_aiken_formatter_emits_mcq_and_true_false_and_skips_identification():
    text, warnings = quiz_to_aiken([MCQ, TRUE_FALSE, IDENTIFICATION])

    assert "Which data structure uses FIFO order?" in text
    assert "A) Stack" in text
    assert "ANSWER: B" in text
    assert "A stack follows LIFO order." in text
    assert "A) True" in text
    assert "B) False" in text
    assert "Name the algorithm" not in text
    assert len(warnings) == 1
    assert "Item 3 skipped" in warnings[0]


def test_aiken_formatter_returns_empty_text_when_nothing_exportable():
    text, warnings = quiz_to_aiken([IDENTIFICATION])
    assert text == ""
    assert len(warnings) == 1


def test_aiken_export_route_returns_text_attachment(client, init_database, app_instance):
    _seed_quiz(app_instance, [MCQ, TRUE_FALSE, IDENTIFICATION])
    with app_instance.app_context():
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    resp = client.get("/api/quizzes/qz-aiken/export-aiken", headers=headers)

    assert resp.status_code == 200, resp.get_data(as_text=True)
    assert "text/plain" in resp.headers["Content-Type"]
    assert "attachment" in resp.headers["Content-Disposition"]
    assert "aiken" in resp.headers["Content-Disposition"].lower()
    body = resp.data.decode("utf-8")
    assert "ANSWER: B" in body
    assert body.count("ANSWER:") == 2
    assert resp.headers["X-Aiken-Items"] == "2"
    assert resp.headers["X-Aiken-Warnings"] == "1"


def test_aiken_export_route_rejects_no_exportable_items(client, init_database, app_instance):
    _seed_quiz(app_instance, [IDENTIFICATION], quiz_id="qz-only-ident")
    with app_instance.app_context():
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    resp = client.get("/api/quizzes/qz-only-ident/export-aiken", headers=headers)

    assert resp.status_code == 400
    data = resp.get_json()
    assert data["code"] == "NO_AIKEN_QUESTIONS"
    assert data["warnings"]
