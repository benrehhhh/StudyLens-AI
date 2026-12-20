"""Instructor review gate: pending AI quizzes, quality checks, publish guard."""

import json

from app import UserModel, db
from lib.quiz_review import evaluate_quiz_quality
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
    assert any(issue["severity"] == "error" and issue["itemIndex"] == 0 for issue in data["issues"])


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
    warn_data = warn.get_json()
    assert warn_data["code"] == "REVIEW_WARNINGS"
    assert any(issue["severity"] == "warning" and issue["itemIndex"] is None for issue in warn_data["issues"])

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


def test_quality_report_endpoint_returns_structured_issue_locations(client, init_database, app_instance):
    questions = [
        {"id": "q-bad", "type": "multiple_choice", "question": "Broken?",
         "options": ["Only one"], "correctAnswer": 0, "topicTag": "Topic A"},
        {"id": "q-warn", "type": "multiple_choice", "question": "Warn?",
         "options": ["A", "B", "C", "D", "E"], "correctAnswer": 0, "topicTag": ""},
    ]
    _seed_quiz(app_instance, questions)

    resp = client.get("/api/quizzes/qz-review/review", headers=_headers(app_instance))
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    assert data["errors"]
    assert data["warnings"]
    assert any(
        issue["severity"] == "error"
        and issue["itemIndex"] == 0
        and issue["questionId"] == "q-bad"
        for issue in data["issues"]
    )
    assert any(
        issue["severity"] == "warning"
        and issue["itemIndex"] == 1
        and issue["questionId"] == "q-warn"
        for issue in data["issues"]
    )


def test_quality_report_endpoint_requires_review_permission(client, init_database, app_instance):
    _seed_quiz(app_instance, _clean_questions())
    with app_instance.app_context():
        db.session.add(UserModel(
            user_id="tea-2", role_id=2, role="teacher",
            first_name="Dana", last_name="Other",
            email="dana@test.com", password_hash="hash",
            status="active", token_version=0,
            created_at="2026-01-01T00:00:00Z",
        ))
        db.session.commit()
        other_headers = auth_headers_for(db.session.get(UserModel, "tea-2"))
        student_headers = auth_headers_for(db.session.get(UserModel, "stu-1"))
        owner_headers = auth_headers_for(db.session.get(UserModel, "tea-1"))

    unrelated = client.get("/api/quizzes/qz-review/review", headers=other_headers)
    assert unrelated.status_code == 403

    student = client.get("/api/quizzes/qz-review/review", headers=student_headers)
    assert student.status_code == 403

    missing = client.get("/api/quizzes/missing/review", headers=owner_headers)
    assert missing.status_code == 404


def test_quality_issues_mark_repeated_stems_and_quiz_level_warnings():
    questions = [
        {"id": f"q{i}", "type": "multiple_choice", "question": "Same stem?",
         "options": ["A", "B", "C", "D"], "correctAnswer": 0, "topicTag": "Topic A"}
        for i in range(4)
    ]

    report = evaluate_quiz_quality(questions)

    quiz_wide = [issue for issue in report["issues"] if issue["itemIndex"] is None]
    assert any("heavily skewed" in issue["message"] for issue in quiz_wide)

    repeated = [
        issue for issue in report["issues"]
        if issue["itemIndex"] is not None and "repeated" in issue["message"]
    ]
    assert [issue["itemIndex"] for issue in repeated] == [0, 1, 2, 3]
    assert all(issue["severity"] == "warning" for issue in repeated)
