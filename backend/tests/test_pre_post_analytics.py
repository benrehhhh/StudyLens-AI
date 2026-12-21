"""Learning-impact analytics: pre/post gain, retention, experimental/control."""

import json

from app import StudentSubjectModel, UserModel, db
from models import QuizAttemptModel, QuizModel
from tests.conftest import auth_headers_for


def _quiz(quiz_id, phase, group_tag, question_id):
    return QuizModel(
        quiz_id=quiz_id,
        title=f"Quiz {quiz_id}",
        subject_id="sub-1",
        subject_name="Intro to CS",
        teacher_id="tea-1",
        created_by_name="Bob Teacher",
        quiz_type="teacher",
        questions_json=json.dumps([{
            "id": question_id,
            "type": "multiple_choice",
            "question": f"Question {question_id}?",
            "options": ["A", "B", "C", "D"],
            "correctAnswer": 0,
            "topicTag": "Topic A",
        }]),
        is_published=True,
        review_status="approved",
        assessment_phase=phase,
        group_tag=group_tag,
        created_at="2026-01-01T00:00:00Z",
    )


def _attempt(attempt_id, quiz_id, student_id, name, percentage, submitted_at, question_id):
    return QuizAttemptModel(
        attempt_id=attempt_id,
        quiz_id=quiz_id,
        student_id=student_id,
        subject_id="sub-1",
        subject_name="Intro to CS",
        quiz_title=f"Quiz {quiz_id}",
        student_name=name,
        score=int(percentage),
        max_score=100,
        percentage=percentage,
        passed=percentage >= 70,
        answers_json=json.dumps([{"questionId": question_id, "isCorrect": percentage >= 70}]),
        weak_topics_json="[]",
        strong_topics_json="[]",
        submitted_at=submitted_at,
    )


def _seed_impact_data(app_instance):
    with app_instance.app_context():
        db.session.add(UserModel(
            user_id="stu-2", role_id=1, role="student",
            first_name="Dave", last_name="Control",
            email="dave@test.com", password_hash="hash",
            status="active", token_version=0, created_at="2026-01-01T00:00:00Z",
        ))
        db.session.add_all([
            _quiz("qz-pre", "pre_test", "experimental", "qp1"),
            _quiz("qz-post", "post_test", "experimental", "qo1"),
            _quiz("qz-ret", "retention", "experimental", "qr1"),
            _quiz("qz-pre-c", "pre_test", "control", "qc1"),
            _quiz("qz-post-c", "post_test", "control", "qc2"),
        ])
        db.session.add_all([
            _attempt("a-pre", "qz-pre", "stu-1", "Alice Smith", 40.0, "2026-01-01T10:00:00Z", "qp1"),
            _attempt("a-post", "qz-post", "stu-1", "Alice Smith", 80.0, "2026-02-01T10:00:00Z", "qo1"),
            _attempt("a-ret", "qz-ret", "stu-1", "Alice Smith", 70.0, "2026-03-01T10:00:00Z", "qr1"),
            _attempt("c-pre", "qz-pre-c", "stu-2", "Dave Control", 50.0, "2026-01-01T10:00:00Z", "qc1"),
            _attempt("c-post", "qz-post-c", "stu-2", "Dave Control", 60.0, "2026-02-01T10:00:00Z", "qc2"),
        ])
        db.session.commit()


def test_pre_post_report_computes_gain_retention_and_groups(
    client, init_database, app_instance
):
    _seed_impact_data(app_instance)
    with app_instance.app_context():
        headers = auth_headers_for(db.session.get(UserModel, "tea-1"))

    resp = client.get("/api/analytics/pre-post/sub-1", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    assert data["subjectName"] == "Intro to CS"
    assert data["matchedStudents"] == 2
    assert data["preMean"] == 45.0
    assert data["postMean"] == 70.0
    assert data["meanGain"] == 25.0
    # Mean of each student's Hake normalized gain: (0.667 + 0.2) / 2.
    assert data["normalizedGain"] == 0.433

    retention = data["retention"]
    assert retention["students"] == 1
    assert retention["mean"] == 70.0
    assert retention["deltaVsPost"] == -10.0

    groups = data["groups"]
    assert groups["experimental"]["students"] == 1
    assert groups["experimental"]["meanGain"] == 40.0
    assert groups["control"]["students"] == 1
    assert groups["control"]["meanGain"] == 10.0
    assert data["effect"]["available"] is True
    assert data["effect"]["gainDifference"] == 30.0

    assert len(data["studentGains"]) == 2
    assert data["studentGains"][0]["studentId"] == "stu-1"


def test_pre_post_report_lists_all_students_with_completion_status(
    client, init_database, app_instance
):
    _seed_impact_data(app_instance)
    with app_instance.app_context():
        for user_id, first, last in (
            ("stu-3", "Erin", "PreOnly"),
            ("stu-4", "Frank", "PostOnly"),
            ("stu-5", "Grace", "NotStarted"),
        ):
            db.session.add(UserModel(
                user_id=user_id, role_id=1, role="student",
                first_name=first, last_name=last,
                email=f"{user_id}@test.com", password_hash="hash",
                status="active", token_version=0, created_at="2026-01-01T00:00:00Z",
            ))
            db.session.add(StudentSubjectModel(
                student_id=user_id, subject_id="sub-1",
                date_enrolled="2026-01-01T00:00:00Z",
            ))
        db.session.add_all([
            _attempt("e-pre", "qz-pre", "stu-3", "Erin PreOnly", 55.0, "2026-01-02T10:00:00Z", "qp1"),
            _attempt("f-post", "qz-post", "stu-4", "Frank PostOnly", 75.0, "2026-02-02T10:00:00Z", "qo1"),
        ])
        db.session.commit()
        headers = auth_headers_for(db.session.get(UserModel, "tea-1"))

    resp = client.get("/api/analytics/pre-post/sub-1", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    assert data["matchedStudents"] == 2
    assert len(data["studentGains"]) == 2
    rows = {row["studentId"]: row for row in data["students"]}
    assert set(rows) == {"stu-1", "stu-2", "stu-3", "stu-4", "stu-5"}

    assert rows["stu-1"]["status"] == "both"
    assert rows["stu-1"]["preScore"] == 40.0
    assert rows["stu-1"]["postScore"] == 80.0
    assert rows["stu-1"]["gain"] == 40.0
    assert rows["stu-1"]["preSubmittedAt"] == "2026-01-01T10:00:00Z"
    assert rows["stu-1"]["postSubmittedAt"] == "2026-02-01T10:00:00Z"

    assert rows["stu-3"]["status"] == "pre_only"
    assert rows["stu-3"]["studentName"] == "Erin PreOnly"
    assert rows["stu-3"]["preScore"] == 55.0
    assert rows["stu-3"]["postScore"] is None
    assert rows["stu-3"]["gain"] is None
    assert rows["stu-3"]["normalizedGain"] is None

    assert rows["stu-4"]["status"] == "post_only"
    assert rows["stu-4"]["preScore"] is None
    assert rows["stu-4"]["postScore"] == 75.0
    assert rows["stu-4"]["gain"] is None

    assert rows["stu-5"]["status"] == "not_started"
    assert rows["stu-5"]["studentName"] == "Grace NotStarted"
    assert rows["stu-5"]["preScore"] is None
    assert rows["stu-5"]["postScore"] is None

    order = [row["studentId"] for row in data["students"]]
    assert order == ["stu-1", "stu-2", "stu-3", "stu-4", "stu-5"]


def test_pre_post_report_is_teacher_scoped(client, init_database, app_instance):
    with app_instance.app_context():
        headers = auth_headers_for(db.session.get(UserModel, "stu-1"))

    resp = client.get("/api/analytics/pre-post/sub-1", headers=headers)
    assert resp.status_code == 403
