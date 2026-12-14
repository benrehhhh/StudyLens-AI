"""Instructor review gate: pending AI quizzes, quality checks, publish guard."""

import json

from app import UserModel, db
from models import QuizModel
from tests.conftest import auth_headers_for


def _clean_questions():
    return [
        {"id": "q1", "type": "multiple_choice", "question": "Question one?",
         "options": ["A1", "B1", "C1", "D1"], "correctAnswer": 0, "topicTag": "Topic A"},
        {"id": "q2", "type": "multiple_choice", "question": "Question two?",
         "options": ["A2", "B2", "C2", "D2"], "correctAnswer": 1, "topicTag": "Topic A"},
        {"id": "q3", "type": "multiple_choice", "question": "Question three?",
         "options": ["A3", "B3", "C3", "D3"], "correctAnswer": 2, "topicTag": "Topic B"},
        {"id": "q4", "type": "multiple_choice", "question": "Question four?",
         "options": ["A4", "B4", "C4", "D4"], "correctAnswer": 3, "topicTag": "Topic B"},
    ]


def _seed_quiz(app_instance, questions, quiz_id="qz-review", published=False):
    with app_instance.app_context():
        db.session.add(QuizModel(
            quiz_id=quiz_id,
            title="Review Quiz",
            subject_id="sub-1",
            subject_name="Intro to CS",
            teacher_id="tea-1",
            created_by_name="Bob Teacher",
            quiz_type="teacher",
            questions_json=json.dumps(questions),
            is_published=published,
            review_status="pending",
            created_at="2026-01-01T00:00:00Z",
        ))
        db.session.commit()


def _headers(app_instance):
    with app_instance.app_context():
        return auth_headers_for(db.session.get(UserModel, "tea-1"))


def test_ai_saved_teacher_quiz_starts_pending_and_unpublished(
    client, init_database, app_instance
):
    resp = client.post(
        "/api/ai/save",
        json={
            "id": "qz-ai-review",
            "mode": "quiz",
            "title": "AI Generated Quiz",
            "quizType": "teacher",
            "subjectId": "sub-1",
            "subjectName": "Intro to CS",
            "numQuestions": 4,
            "questions": _clean_questions(),
        },
        headers=_headers(app_instance),
    )

    assert resp.status_code == 201, resp.get_data(as_text=True)
    data = resp.get_json()
    assert data["reviewStatus"] == "pending"
    assert data["isPublished"] is False


def test_unapproved_quiz_cannot_be_published(client, init_database, app_instance):
    _seed_quiz(app_instance, _clean_questions())
    resp = client.put(
        "/api/quizzes/qz-review",
        json={"isPublished": True},
        headers=_headers(app_instance),
    )
    assert resp.status_code == 409
    data = resp.get_json()
    assert data["code"] == "REVIEW_REQUIRED"


def test_approve_then_publish(client, init_database, app_instance):
    _seed_quiz(app_instance, _clean_questions())
    headers = _headers(app_instance)

    resp = client.post(
        "/api/quizzes/qz-review/review",
        json={"decision": "approve", "notes": "Looks accurate."},
        headers=headers,
    )
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()
    assert data["reviewStatus"] == "approved"
    assert data["reviewedByName"] == "Bob Teacher"
    assert data["reviewedAt"]
    assert data["reviewNotes"] == "Looks accurate."

    publish = client.put(
        "/api/quizzes/qz-review",
        json={"isPublished": True},
        headers=headers,
    )
    assert publish.status_code == 200, publish.get_data(as_text=True)
    assert publish.get_json()["isPublished"] is True


def test_approval_blocks_on_quality_errors(client, init_database, app_instance):
    _seed_quiz(app_instance, [{
        "id": "q1", "type": "multiple_choice", "question": "Broken?",
        "options": ["Only one"], "correctAnswer": 0, "topicTag": "Topic A",
    }])

    resp = client.post(
        "/api/quizzes/qz-review/review",
        json={"decision": "approve"},
        headers=_headers(app_instance),
    )

    assert resp.status_code == 422
    data = resp.get_json()
    assert data["code"] == "REVIEW_FAILED"
    assert data["errors"]


def test_approval_requires_acknowledging_warnings(client, init_database, app_instance):
    skewed = [
        {"id": f"q{i}", "type": "multiple_choice", "question": f"Question {i}?",
         "options": ["A", "B", "C", "D"], "correctAnswer": 0, "topicTag": "Topic A"}
        for i in range(4)
    ]
    _seed_quiz(app_instance, skewed)
    headers = _headers(app_instance)

    warn = client.post(
        "/api/quizzes/qz-review/review",
        json={"decision": "approve"},
        headers=headers,
    )
    assert warn.status_code == 409
    assert warn.get_json()["code"] == "REVIEW_WARNINGS"

    ack = client.post(
        "/api/quizzes/qz-review/review",
        json={"decision": "approve", "acknowledgeWarnings": True},
        headers=headers,
    )
    assert ack.status_code == 200, ack.get_data(as_text=True)
    assert ack.get_json()["reviewStatus"] == "approved"


def test_editing_questions_resets_review_and_unpublishes(
    client, init_database, app_instance
):
    with app_instance.app_context():
        db.session.add(QuizModel(
            quiz_id="qz-approved",
            title="Approved Quiz",
            subject_id="sub-1",
            subject_name="Intro to CS",
            teacher_id="tea-1",
            created_by_name="Bob Teacher",
            quiz_type="teacher",
            questions_json=json.dumps(_clean_questions()),
            is_published=True,
            review_status="approved",
            reviewed_by_id="tea-1",
            reviewed_by_name="Bob Teacher",
            reviewed_at="2026-01-02T00:00:00Z",
            created_at="2026-01-01T00:00:00Z",
        ))
        db.session.commit()

    edited = _clean_questions()
    edited[0]["question"] = "A materially different question?"

    resp = client.put(
        "/api/quizzes/qz-approved",
        # A stale client payload may still say published; the edit must still save
        # and re-enter review instead of failing with REVIEW_REQUIRED.
        json={"questions": edited, "isPublished": True},
        headers=_headers(app_instance),
    )

    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()
    assert data["reviewStatus"] == "pending"
    assert data["isPublished"] is False
    assert data["reviewedByName"] is None


def test_unchanged_questions_keep_approval(client, init_database, app_instance):
    questions = _clean_questions()
    with app_instance.app_context():
        db.session.add(QuizModel(
            quiz_id="qz-stable",
            title="Stable Quiz",
            subject_id="sub-1",
            subject_name="Intro to CS",
            teacher_id="tea-1",
            created_by_name="Bob Teacher",
            quiz_type="teacher",
            questions_json=json.dumps(questions),
            is_published=True,
            review_status="approved",
            reviewed_by_id="tea-1",
            reviewed_by_name="Bob Teacher",
            reviewed_at="2026-01-02T00:00:00Z",
            created_at="2026-01-01T00:00:00Z",
        ))
        db.session.commit()

    resp = client.put(
        "/api/quizzes/qz-stable",
        json={"title": "Renamed Quiz", "questions": questions},
        headers=_headers(app_instance),
    )

    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()
    assert data["reviewStatus"] == "approved"
    assert data["isPublished"] is True
    assert data["title"] == "Renamed Quiz"


def test_reject_unpublishes_quiz(client, init_database, app_instance):
    _seed_quiz(app_instance, _clean_questions(), quiz_id="qz-reject", published=True)
    # Force an approved published quiz before rejection.
    with app_instance.app_context():
        quiz = db.session.get(QuizModel, "qz-reject")
        quiz.review_status = "approved"
        db.session.commit()

    resp = client.post(
        "/api/quizzes/qz-reject/review",
        json={"decision": "reject", "notes": "Wrong answer key on item 3."},
        headers=_headers(app_instance),
    )

    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()
    assert data["reviewStatus"] == "rejected"
    assert data["isPublished"] is False
    assert data["reviewNotes"] == "Wrong answer key on item 3."
