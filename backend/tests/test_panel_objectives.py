"""Regression tests for the panel-response objectives.

Covers the adaptive-level upsert, topic taxonomy, OCR quality flags, review
grounding warnings, item analysis, and the satisfaction survey.
"""

import json

from app import db
from lib.files import (
    extract_text_with_quality,
    extract_topic_outline,
    merge_topic_taxonomy,
    normalize_topic_taxonomy,
)
from lib.quiz_review import evaluate_quiz_quality
from models import QuizModel, QuizAttemptModel, UserModel
from models.progress import StudentProgressModel
from tests.conftest import auth_headers_for


def _quiz_payload():
    return [
        {
            "id": "q1",
            "question": "What is 2 + 2?",
            "type": "multiple_choice",
            "options": ["3", "4", "5", "6"],
            "correctAnswer": "B",
            "topicTag": "Arithmetic",
        }
    ]


def _submit(client, quiz_id, selected, headers):
    return client.post(
        f"/api/quizzes/{quiz_id}/submit",
        json={"answers": [{"questionId": "q1", "selectedAnswer": selected}], "timeTaken": 5},
        headers=headers,
    )


def test_repeated_submissions_update_one_progress_row_and_expose_level(client, init_database, app_instance):
    with app_instance.app_context():
        quiz = db.session.get(QuizModel, "qz-1")
        quiz.questions_json = json.dumps(_quiz_payload())
        quiz.attempts_allowed = 0
        db.session.commit()
        student = db.session.get(UserModel, "stu-1")
        teacher = db.session.get(UserModel, "tea-1")
        student_headers = auth_headers_for(student)
        teacher_headers = auth_headers_for(teacher)

    assert _submit(client, "qz-1", "B", student_headers).status_code == 200
    assert _submit(client, "qz-1", "A", student_headers).status_code == 200

    with app_instance.app_context():
        rows = StudentProgressModel.query.filter_by(student_id="stu-1", subject_id="sub-1").all()
        assert len(rows) == 1
        # Latest qz-1 attempt is 0%, existing qz-2 latest is 60% -> 30% average.
        assert rows[0].average_score == 30.0
        assert rows[0].learning_level == "Beginner"

    resp = client.get("/api/progress/stu-1", headers=teacher_headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    body = resp.get_json()
    assert body["learningLevel"] == "Beginner"
    assert "80% or higher is Advanced" in body["levelRule"]


def test_topic_taxonomy_normalizes_and_extracts_markdown_headings():
    assert normalize_topic_taxonomy(
        "Cell Structure, Photosynthesis\nMitosis; cell structure"
    ) == ["Cell Structure", "Photosynthesis", "Mitosis"]
    assert merge_topic_taxonomy(["A", "B"], "b, C") == ["A", "B", "C"]
    assert extract_topic_outline(
        b"# Course\n## Cells\n### Mitosis\n", "md"
    ) == ["Course", "Cells", "Mitosis"]


def test_ocr_quality_flags_empty_text():
    empty = extract_text_with_quality(b"", "txt")
    assert empty["quality"] == "empty"
    assert empty["message"]

    ok = extract_text_with_quality(b"Readable notes about cells.", "txt")
    assert ok == {"text": "Readable notes about cells.", "quality": "ok", "message": ""}


def test_review_warns_about_out_of_taxonomy_and_low_grounding():
    questions = _quiz_payload() + [
        {
            "id": "q2",
            "question": "What is the capital of France?",
            "type": "multiple_choice",
            "options": ["Paris, France", "Lyon", "Nice", "Metz"],
            "correctAnswer": "A",
            "topicTag": "Geography",
        }
    ]
    report = evaluate_quiz_quality(
        questions,
        topic_taxonomy=["Arithmetic"],
        source_text="Arithmetic covers addition and subtraction of numbers.",
    )

    assert report["errors"] == []
    warnings = " ".join(report["warnings"])
    assert "outside the lesson/topic list" in warnings
    assert "shares little wording with the source material" in warnings


def test_item_analysis_reports_p_values_and_flags(client, init_database, app_instance):
    with app_instance.app_context():
        quiz = db.session.get(QuizModel, "qz-1")
        quiz.questions_json = json.dumps(
            _quiz_payload()
            + [
                {
                    "id": "q2",
                    "question": "What is 3 + 3?",
                    "type": "multiple_choice",
                    "options": ["5", "6", "7", "8"],
                    "correctAnswer": "6",
                    "topicTag": "Arithmetic",
                }
            ]
        )
        for i, q1_correct in enumerate([True, True, True, False], start=1):
            db.session.add(QuizAttemptModel(
                attempt_id=f"ia-{i}",
                quiz_id="qz-1",
                student_id="stu-1",
                subject_id="sub-1",
                subject_name="Intro to CS",
                quiz_title="Quiz 1",
                student_name="Alice Smith",
                score=1,
                max_score=2,
                percentage=50.0,
                passed=False,
                answers_json=json.dumps([
                    {"questionId": "q1", "isCorrect": q1_correct},
                    {"questionId": "q2", "isCorrect": i % 2 == 0},
                ]),
                weak_topics_json="[]",
                strong_topics_json="[]",
                submitted_at=f"2026-02-0{i}T10:00:00Z",
            ))
        db.session.commit()
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    resp = client.get("/api/analytics/quizzes/qz-1/item-analysis", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    body = resp.get_json()
    assert [item["questionId"] for item in body["items"]] == ["q1", "q2"]

    q1, q2 = body["items"]
    assert q1["pValue"] == 75.0
    assert q2["pValue"] == 50.0
    assert q1["attemptCount"] == 4
    assert q1["discrimination"] is not None


def test_satisfaction_submission_and_summary(client, init_database, app_instance):
    with app_instance.app_context():
        student = db.session.get(UserModel, "stu-1")
        teacher = db.session.get(UserModel, "tea-1")
        student_headers = auth_headers_for(student)
        teacher_headers = auth_headers_for(teacher)

    resp = client.post(
        "/api/satisfaction",
        json={
            "subjectId": "sub-1",
            "quizId": "qz-1",
            "phase": "post_test",
            "rating": 4,
            "comment": "Clear and useful.",
        },
        headers=student_headers,
    )
    assert resp.status_code == 201, resp.get_data(as_text=True)
    assert resp.get_json()["rating"] == 4

    invalid = client.post(
        "/api/satisfaction",
        json={"subjectId": "sub-1", "rating": 0},
        headers=student_headers,
    )
    assert invalid.status_code == 400

    summary = client.get("/api/analytics/satisfaction/sub-1", headers=teacher_headers)
    assert summary.status_code == 200, summary.get_data(as_text=True)
    assert summary.get_json() == {
        "count": 1,
        "average": 4.0,
        "distribution": {"1": 0, "2": 0, "3": 0, "4": 1, "5": 0},
    }

    report = client.get("/api/analytics/pre-post/sub-1", headers=teacher_headers)
    assert report.status_code == 200, report.get_data(as_text=True)
    assert report.get_json()["satisfaction"] == {"count": 1, "average": 4.0}
