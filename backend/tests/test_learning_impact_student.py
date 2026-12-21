"""Student-facing learning-impact: pre/post card, post-test banner, attempt deltas."""

import json
import time

from app import UserModel, db
from models import QuizModel
from tests.conftest import auth_headers_for


def _quiz(quiz_id, subject_id, phase, questions):
    return QuizModel(
        quiz_id=quiz_id,
        title=f"Quiz {quiz_id}",
        subject_id=subject_id,
        subject_name="Intro to CS" if subject_id == "sub-1" else "Data Structures",
        teacher_id="tea-1",
        created_by_name="Bob Teacher",
        quiz_type="teacher",
        questions_json=json.dumps(questions),
        is_published=True,
        review_status="approved",
        assessment_phase=phase,
        created_at="2026-01-01T00:00:00Z",
    )


def _question(qid, topic):
    return {
        "id": qid,
        "type": "multiple_choice",
        "question": f"Question {qid}?",
        "options": ["A", "B", "C", "D"],
        "correctAnswer": 0,
        "topicTag": topic,
    }


def _seed_impact_quizzes(app_instance):
    with app_instance.app_context():
        db.session.add_all([
            _quiz("qz-pre", "sub-1", "pre_test", [
                _question("pre-q1", "Topic A"),
                _question("pre-q2", "Topic B"),
            ]),
            _quiz("qz-post", "sub-1", "post_test", [
                _question("post-q1", "Topic A"),
                _question("post-q2", "Topic B"),
            ]),
            _quiz("qz-ret", "sub-1", "retention", [
                _question("ret-q1", "Topic A"),
                _question("ret-q2", "Topic B"),
            ]),
            _quiz("qz-post-only", "sub-2", "post_test", [
                _question("po-q1", "Topic C"),
                _question("po-q2", "Topic C"),
            ]),
        ])
        db.session.commit()
        headers = auth_headers_for(db.session.get(UserModel, "stu-1"))
    return headers


def _submit(client, headers, quiz_id, answers):
    resp = client.post(
        f"/api/quizzes/{quiz_id}/submit",
        headers=headers,
        json={
            "studentId": "stu-1",
            "studentName": "Alice Smith",
            "answers": [
                {"questionId": qid, "selectedAnswer": answer}
                for qid, answer in answers
            ],
        },
    )
    assert resp.status_code == 200, resp.get_data(as_text=True)
    return resp.get_json()


def test_post_test_submit_returns_learning_impact_and_attempt_deltas(
    client, init_database, app_instance
):
    headers = _seed_impact_quizzes(app_instance)

    first_pre = _submit(client, headers, "qz-pre", [("pre-q1", "B"), ("pre-q2", "B")])
    assert first_pre["attempt"]["percentage"] == 0.0
    assert "previousAttempt" not in first_pre["attempt"]
    assert "learningImpact" not in first_pre["attempt"]

    time.sleep(0.01)
    second_pre = _submit(client, headers, "qz-pre", [("pre-q1", "A"), ("pre-q2", "B")])
    assert second_pre["attempt"]["percentage"] == 50.0
    assert second_pre["attempt"]["previousAttempt"]["percentage"] == 0.0
    assert second_pre["attempt"]["delta"] == 50.0

    time.sleep(0.01)
    first_post = _submit(client, headers, "qz-post", [("post-q1", "A"), ("post-q2", "A")])
    assert first_post["attempt"]["percentage"] == 100.0
    impact = first_post["attempt"]["learningImpact"]
    assert impact["hasPre"] is True
    assert impact["preScore"] == 50.0
    assert impact["postScore"] == 100.0
    assert impact["gain"] == 50.0
    assert impact["normalizedGain"] == 1.0
    assert impact["preQuizTitle"] == "Quiz qz-pre"

    time.sleep(0.01)
    second_post = _submit(client, headers, "qz-post", [("post-q1", "A"), ("post-q2", "B")])
    assert second_post["attempt"]["percentage"] == 50.0
    assert second_post["attempt"]["previousAttempt"]["percentage"] == 100.0
    assert second_post["attempt"]["delta"] == -50.0
    second_impact = second_post["attempt"]["learningImpact"]
    assert second_impact["preScore"] == 50.0
    assert second_impact["postScore"] == 50.0
    assert second_impact["gain"] == 0.0
    assert second_impact["normalizedGain"] == 0.0


def test_progress_payload_includes_student_learning_impact_and_deltas(
    client, init_database, app_instance
):
    headers = _seed_impact_quizzes(app_instance)

    _submit(client, headers, "qz-pre", [("pre-q1", "A"), ("pre-q2", "B")])
    time.sleep(0.01)
    _submit(client, headers, "qz-post", [("post-q1", "A"), ("post-q2", "A")])
    time.sleep(0.01)
    _submit(client, headers, "qz-post", [("post-q1", "A"), ("post-q2", "B")])

    resp = client.get("/api/progress/stu-1?subjectId=sub-1", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    impact = data["learningImpact"]
    assert impact is not None
    assert impact["hasPre"] is True
    assert impact["hasPost"] is True
    assert impact["preScore"] == 50.0
    assert impact["postScore"] == 50.0
    assert impact["gain"] == 0.0
    topics = {row["topic"]: row for row in impact["perTopic"]}
    assert topics["Topic A"]["preAccuracy"] == 100.0
    assert topics["Topic A"]["postAccuracy"] == 100.0
    assert topics["Topic B"]["preAccuracy"] == 0.0
    assert topics["Topic B"]["postAccuracy"] == 0.0

    recent = data["recentQuizAttempts"]
    post_attempts = [a for a in recent if a["quizId"] == "qz-post"]
    assert len(post_attempts) == 2
    newest, older = post_attempts
    assert newest["previousPercentage"] == 100.0
    assert newest["delta"] == -50.0
    assert "previousPercentage" not in older

    all_resp = client.get("/api/progress/stu-1", headers=headers)
    assert all_resp.status_code == 200
    assert all_resp.get_json()["learningImpact"] is None


def test_post_test_without_pre_baseline_reports_no_growth(
    client, init_database, app_instance
):
    headers = _seed_impact_quizzes(app_instance)

    result = _submit(client, headers, "qz-post-only", [("po-q1", "A"), ("po-q2", "A")])
    impact = result["attempt"]["learningImpact"]
    assert impact["hasPre"] is False
    assert impact["preScore"] is None
    assert impact["postScore"] == 100.0
    assert impact["gain"] is None
    assert impact["normalizedGain"] is None

    resp = client.get("/api/progress/stu-1?subjectId=sub-2", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    progress_impact = resp.get_json()["learningImpact"]
    assert progress_impact["hasPre"] is False
    assert progress_impact["hasPost"] is True
    assert progress_impact["preScore"] is None
