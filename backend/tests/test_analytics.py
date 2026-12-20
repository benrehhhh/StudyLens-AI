"""Analytics regression tests: unique students and latest-attempt grading."""

from datetime import datetime, timezone
import json

from app import db
from controllers.analytics_controller import _learning_level_for_average
from models import QuizAttemptModel, QuizModel, UserModel
from services.analytics_service import _latest_attempts_by_student_quiz
from tests.conftest import auth_headers_for


def _add_attempt(attempt_id, quiz_id, student_id, subject_id, percentage, passed, submitted_at):
    db.session.add(QuizAttemptModel(
        attempt_id=attempt_id,
        quiz_id=quiz_id,
        student_id=student_id,
        subject_id=subject_id,
        subject_name="Intro to CS",
        quiz_title="Quiz 1",
        student_name="Alice Smith",
        score=int(percentage),
        max_score=10,
        percentage=percentage,
        passed=passed,
        answers_json="[]",
        weak_topics_json="[]",
        strong_topics_json="[]",
        submitted_at=submitted_at,
    ))
    db.session.commit()


def test_learning_level_thresholds():
    assert _learning_level_for_average(0) == "Beginner"
    assert _learning_level_for_average(59) == "Beginner"
    assert _learning_level_for_average(60) == "Intermediate"
    assert _learning_level_for_average(79) == "Intermediate"
    assert _learning_level_for_average(80) == "Advanced"
    assert _learning_level_for_average(100) == "Advanced"


def test_student_progress_includes_learning_level(client, init_database, app_instance):
    with app_instance.app_context():
        student = db.session.get(UserModel, "stu-1")
        headers = auth_headers_for(student)

    resp = client.get("/api/progress/stu-1?subjectId=sub-1", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    assert data["averageScore"] == 70
    assert data["learningLevel"] == "Intermediate"
    assert data["scope"]["scopeType"] == "subject"
    assert data["scope"]["subjectName"] == "Intro to CS"
    assert data["levelBasis"]["quizCount"] == 2


def test_student_progress_all_subjects_returns_per_subject_levels(client, init_database, app_instance):
    with app_instance.app_context():
        student = db.session.get(UserModel, "stu-1")
        headers = auth_headers_for(student)

    resp = client.get("/api/progress/stu-1", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    # All-subjects scope must not synthesize one blended adaptive level.
    assert data["learningLevel"] is None
    assert data["scope"]["scopeType"] == "all"

    levels = {s["subjectId"]: s for s in data["subjectLevels"]}
    assert levels["sub-1"]["learningLevel"] == "Intermediate"
    assert levels["sub-1"]["averageScore"] == 70
    assert levels["sub-1"]["quizzesTaken"] == 2
    assert levels["sub-1"]["hasAttempts"] is True

    assert levels["sub-2"]["learningLevel"] is None
    assert levels["sub-2"]["averageScore"] == 0
    assert levels["sub-2"]["quizzesTaken"] == 0
    assert levels["sub-2"]["hasAttempts"] is False


def test_student_progress_subject_scope_isolates_attempts(client, init_database, app_instance):
    with app_instance.app_context():
        student = db.session.get(UserModel, "stu-1")
        headers = auth_headers_for(student)

    # All-subjects view combines the existing quizzes: 80 and 60 -> average 70.
    all_resp = client.get("/api/progress/stu-1", headers=headers)
    all_data = all_resp.get_json()
    assert all_data["averageScore"] == 70

    # Subject-specific view still reports the same Intro to CS level/basis.
    sub_resp = client.get("/api/progress/stu-1?subjectId=sub-1", headers=headers)
    sub_data = sub_resp.get_json()
    assert sub_data["averageScore"] == 70
    assert sub_data["learningLevel"] == "Intermediate"
    assert sub_data["levelBasis"]["quizCount"] == 2
    assert sub_data["levelBasis"]["quizzes"][0]["quizId"] == "qz-2"
    assert sub_data["levelBasis"]["quizzes"][1]["quizId"] == "qz-1"

    # Data Structures has no attempts yet.
    empty_resp = client.get("/api/progress/stu-1?subjectId=sub-2", headers=headers)
    empty_data = empty_resp.get_json()
    assert empty_data["learningLevel"] is None
    assert empty_data["averageScore"] == 0
    assert empty_data["topicPerformances"] == []


def test_student_progress_retake_uses_latest_attempt_per_quiz(client, init_database, app_instance):
    with app_instance.app_context():
        student = db.session.get(UserModel, "stu-1")
        headers = auth_headers_for(student)

        # Retake qz-2 with a worse score; latest-attempt policy replaces 60 with 50.
        db.session.add(QuizAttemptModel(
            attempt_id="att-qz2-retake",
            quiz_id="qz-2",
            student_id="stu-1",
            subject_id="sub-1",
            subject_name="Intro to CS",
            quiz_title="Quiz 2",
            student_name="Alice Smith",
            score=5,
            max_score=10,
            percentage=50.0,
            passed=False,
            answers_json="[]",
            weak_topics_json="[]",
            strong_topics_json="[]",
            submitted_at="2026-01-27T10:00:00Z",
        ))
        db.session.commit()

    resp = client.get("/api/progress/stu-1?subjectId=sub-1", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    assert data["averageScore"] == 65
    assert data["learningLevel"] == "Intermediate"
    assert data["levelBasis"]["quizzes"][0]["quizId"] == "qz-2"
    assert data["levelBasis"]["quizzes"][0]["percentage"] == 50


def test_student_progress_unknown_subject_is_404(client, init_database, app_instance):
    with app_instance.app_context():
        student = db.session.get(UserModel, "stu-1")
        headers = auth_headers_for(student)

    resp = client.get("/api/progress/stu-1?subjectId=unknown-subject", headers=headers)
    assert resp.status_code == 404, resp.get_data(as_text=True)


def test_student_recommendations_are_subject_scoped(client, init_database, app_instance):
    with app_instance.app_context():
        student = db.session.get(UserModel, "stu-1")
        headers = auth_headers_for(student)
        now = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

        db.session.add(QuizModel(
            quiz_id="qz-sub-2",
            title="Sub2 Quiz",
            subject_id="sub-2",
            subject_name="Data Structures",
            teacher_id="tea-1",
            quiz_type="teacher",
            questions_json=json.dumps([
                {"id": "qs-1", "question": "Q1", "topicTag": "Sub2 Topic",
                 "options": ["A", "B", "C", "D"], "correctAnswer": 0},
            ]),
            created_at=now,
        ))
        db.session.add(QuizAttemptModel(
            attempt_id="att-sub2-weak",
            quiz_id="qz-sub-2",
            student_id="stu-1",
            subject_id="sub-2",
            subject_name="Data Structures",
            quiz_title="Sub2 Quiz",
            student_name="Alice Smith",
            score=0,
            max_score=10,
            percentage=0.0,
            passed=False,
            answers_json=json.dumps([{"questionId": "qs-1", "isCorrect": False}]),
            weak_topics_json=json.dumps(["Sub2 Topic"]),
            strong_topics_json="[]",
            submitted_at="2026-01-28T10:00:00Z",
        ))
        db.session.commit()

    all_resp = client.get("/api/recommendations/stu-1", headers=headers)
    assert all_resp.status_code == 200, all_resp.get_data(as_text=True)
    all_topics = {r["weakTopic"] for r in all_resp.get_json()}
    assert "Sub2 Topic" in all_topics

    sub1_resp = client.get("/api/recommendations/stu-1?subjectId=sub-1", headers=headers)
    sub1_topics = {r["weakTopic"] for r in sub1_resp.get_json()}
    assert "Sub2 Topic" not in sub1_topics

    sub2_resp = client.get("/api/recommendations/stu-1?subjectId=sub-2", headers=headers)
    sub2_topics = {r["weakTopic"] for r in sub2_resp.get_json()}
    assert "Sub2 Topic" in sub2_topics
    assert "General Concepts" not in sub2_topics


def test_latest_attempts_by_student_quiz_ignores_earlier_retakes(init_database):
    attempts = [
        QuizAttemptModel(attempt_id="a1", quiz_id="q1", student_id="s1", percentage=60.0, passed=True, submitted_at="2026-01-01T10:00:00Z"),
        QuizAttemptModel(attempt_id="a2", quiz_id="q1", student_id="s1", percentage=90.0, passed=True, submitted_at="2026-01-02T10:00:00Z"),
        QuizAttemptModel(attempt_id="a3", quiz_id="q2", student_id="s1", percentage=50.0, passed=False, submitted_at="2026-01-03T10:00:00Z"),
    ]
    latest = _latest_attempts_by_student_quiz(attempts)

    assert set(latest.keys()) == {("s1", "q1"), ("s1", "q2")}
    assert latest[("s1", "q1")].percentage == 90.0
    assert latest[("s1", "q2")].percentage == 50.0


def test_teacher_analytics_uses_unique_students_and_latest_attempts(client, init_database, app_instance):
    with app_instance.app_context():
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    _add_attempt("att-1-retake", "qz-1", "stu-1", "sub-1", 90.0, True, "2026-01-20T10:00:00Z")

    resp = client.get("/api/analytics/teacher?teacherId=tea-1", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    assert data["totals"]["studentCount"] == 1
    assert data["totals"]["attempts"] == 2
    assert data["totals"]["averageScore"] == 75
    assert data["totals"]["passRate"] == 50
    assert data["totals"]["atRiskCount"] == 0

    sub1 = next(s for s in data["subjects"] if s["subjectId"] == "sub-1")
    assert sub1["studentCount"] == 1
    assert sub1["attempts"] == 2
    assert sub1["averageScore"] == 75
    assert sub1["passRate"] == 50
    assert sub1["atRiskStudents"] == []


def test_teacher_analytics_counts_at_risk_student_once_across_subjects(client, init_database, app_instance):
    with app_instance.app_context():
        teacher = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(teacher)

    db.session.add(QuizAttemptModel(
        attempt_id="att-sub2-latest",
        quiz_id="qz-1",
        student_id="stu-1",
        subject_id="sub-2",
        subject_name="Data Structures",
        quiz_title="Quiz 1",
        student_name="Alice Smith",
        score=6,
        max_score=10,
        percentage=60.0,
        passed=False,
        answers_json="[]",
        weak_topics_json="[]",
        strong_topics_json="[]",
        submitted_at="2026-01-21T10:00:00Z",
    ))
    db.session.commit()

    resp = client.get("/api/analytics/teacher?teacherId=tea-1", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    # stu-1 remains one unique student despite enrollment in two subjects.
    assert data["totals"]["studentCount"] == 1
    # stu-1 is at risk in sub-2 but deduplicated in the institution-wide count.
    assert data["totals"]["atRiskCount"] == 1
    at_risk_subjects = [s for s in data["subjects"] if s["atRiskStudents"]]
    assert len(at_risk_subjects) == 1
    assert at_risk_subjects[0]["subjectId"] == "sub-2"
    assert at_risk_subjects[0]["atRiskStudents"][0]["id"] == "stu-1"


def test_teacher_cannot_view_another_teacher_analytics(client, init_database, app_instance):
    with app_instance.app_context():
        other = db.session.get(UserModel, "tea-1")
        headers = auth_headers_for(other)

    resp = client.get("/api/analytics/teacher?teacherId=tea-2", headers=headers)
    assert resp.status_code == 403


def test_admin_analytics_uses_unique_students_and_latest_attempts(client, init_database, app_instance):
    with app_instance.app_context():
        admin = db.session.get(UserModel, "adm-1")
        headers = auth_headers_for(admin)

    _add_attempt("att-admin-retake", "qz-1", "stu-1", "sub-1", 90.0, True, "2026-01-22T10:00:00Z")

    resp = client.get("/api/analytics/admin", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    assert data["totals"]["studentCount"] == 1
    assert data["totals"]["attempts"] == 2
    assert data["totals"]["averageScore"] == 75
    assert data["totals"]["passRate"] == 50
    assert data["totals"]["atRiskCount"] == 0


def test_student_recommendations_emit_one_card_per_normalized_topic(client, init_database, app_instance):
    with app_instance.app_context():
        quiz = db.session.get(QuizModel, "qz-1")
        quiz.questions_json = json.dumps([
            {"id": "q-1", "question": "Q1", "topicTag": "General Concepts"},
            {"id": "q-2", "question": "Q2", "topicTag": "  general   concepts  "},
        ])
        db.session.add(QuizAttemptModel(
            attempt_id="att-rec-1",
            quiz_id="qz-1",
            student_id="stu-1",
            subject_id="sub-1",
            subject_name="Intro to CS",
            quiz_title="Quiz 1",
            student_name="Alice Smith",
            score=0,
            max_score=10,
            percentage=0.0,
            passed=False,
            answers_json=json.dumps([
                {"questionId": "q-1", "isCorrect": False},
                {"questionId": "q-2", "isCorrect": False},
            ]),
            weak_topics_json=json.dumps(["General Concepts", "general concepts "]),
            strong_topics_json="[]",
            submitted_at="2026-01-25T10:00:00Z",
        ))
        db.session.commit()
        student = db.session.get(UserModel, "stu-1")
        headers = auth_headers_for(student)

    resp = client.get("/api/recommendations/stu-1", headers=headers)
    assert resp.status_code == 200, resp.get_data(as_text=True)
    data = resp.get_json()

    assert len(data) == 1
    rec = data[0]
    assert rec["id"] == "rec-1"
    assert rec["weakTopic"] == "General Concepts"
    assert rec["accuracyPercentage"] == 0
    assert [s["type"] for s in rec["steps"]] == ["review", "flashcard", "reviewer", "quiz"]
    reviewer_titles = [s["title"] for s in rec["steps"] if s["type"] == "reviewer"]
    assert len(reviewer_titles) == 1
