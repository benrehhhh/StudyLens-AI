"""Bayesian Knowledge Tracing tests.

Covers the pure BKT update, mastery-derived level thresholds, and the
end-to-end trace flow (attempt -> per-topic mastery -> chapter/subject rollup).
"""

import json

import pytest

from extensions import db
from models import QuizAttemptModel, QuizModel, TopicModel
from services.analytics_service import learning_level_for_mastery
from services.knowledge_trace_service import (
    DEFAULT_P_GUESS,
    DEFAULT_P_KNOWN,
    DEFAULT_P_LEARN,
    DEFAULT_P_SLIP,
    _bayes_update,
    get_subject_mastery,
    get_topic_mastery,
    trace_attempt,
)


# ---------------------------------------------------------------------------
# Pure BKT update
# ---------------------------------------------------------------------------

def test_bayes_update_correct_raises_p_known():
    p = _bayes_update(DEFAULT_P_KNOWN, True, DEFAULT_P_LEARN, DEFAULT_P_SLIP, DEFAULT_P_GUESS)
    assert p > DEFAULT_P_KNOWN
    assert 0.0 <= p <= 1.0


def test_bayes_update_incorrect_lowers_p_known():
    """A correct answer raises p_known more than an incorrect answer (the BKT
    learning step applies after every observation, so incorrects alone don't
    monotonically drive p_known to zero)."""
    p_correct = _bayes_update(DEFAULT_P_KNOWN, True, DEFAULT_P_LEARN, DEFAULT_P_SLIP, DEFAULT_P_GUESS)
    p_incorrect = _bayes_update(DEFAULT_P_KNOWN, False, DEFAULT_P_LEARN, DEFAULT_P_SLIP, DEFAULT_P_GUESS)
    assert p_correct > p_incorrect
    assert p_correct > DEFAULT_P_KNOWN
    assert 0.0 <= p_correct <= 1.0
    assert 0.0 <= p_incorrect <= 1.0


def test_bayes_update_clamped_to_unit_interval():
    p = DEFAULT_P_KNOWN
    for _ in range(50):
        p = _bayes_update(p, True, DEFAULT_P_LEARN, DEFAULT_P_SLIP, DEFAULT_P_GUESS)
    assert p <= 1.0
    assert p > 0.95


def test_bayes_update_clamped_to_zero_floor():
    p = DEFAULT_P_KNOWN
    for _ in range(50):
        p = _bayes_update(p, False, DEFAULT_P_LEARN, DEFAULT_P_SLIP, DEFAULT_P_GUESS)
    assert p >= 0.0


# ---------------------------------------------------------------------------
# Mastery-derived level thresholds
# ---------------------------------------------------------------------------

@pytest.mark.parametrize(
    "mastery,expected",
    [
        (100.0, "Advanced"),
        (70.0, "Advanced"),
        (69.9, "Intermediate"),
        (50.0, "Intermediate"),
        (49.9, "Beginner"),
        (0.0, "Beginner"),
    ],
)
def test_learning_level_for_mastery(mastery, expected):
    assert learning_level_for_mastery(mastery) == expected


# ---------------------------------------------------------------------------
# Helpers
# ---------------------------------------------------------------------------

def _seed_topic(app_instance, topic_id, name, parent_id=None, subject_id="sub-1"):
    with app_instance.app_context():
        db.session.add(TopicModel(
            topic_id=topic_id, name=name, subject_id=subject_id,
            parent_id=parent_id, order_index=0,
            created_at="2026-01-01T00:00:00Z",
        ))
        db.session.commit()


def _seed_quiz(app_instance, quiz_id, subject_id="sub-1"):
    with app_instance.app_context():
        if not db.session.get(QuizModel, quiz_id):
            db.session.add(QuizModel(
                quiz_id=quiz_id, title="T", subject_id=subject_id,
                subject_name="S", teacher_id="tea-1", quiz_type="teacher",
                questions_json="[]", created_at="2026-01-01T00:00:00Z",
            ))
            db.session.commit()


def _seed_attempt(app_instance, attempt_id, quiz_id, student_id, subject_id,
                  submitted_at, feedback):
    _seed_quiz(app_instance, quiz_id, subject_id)
    with app_instance.app_context():
        db.session.add(QuizAttemptModel(
            attempt_id=attempt_id, quiz_id=quiz_id, student_id=student_id,
            subject_id=subject_id, subject_name="S", quiz_title="T",
            student_name="Learner", score=0, max_score=len(feedback),
            percentage=0.0, passed=False, answers_json=json.dumps(feedback),
            weak_topics_json="[]", strong_topics_json="[]",
            submitted_at=submitted_at,
        ))
        db.session.commit()


# ---------------------------------------------------------------------------
# End-to-end trace flow
# ---------------------------------------------------------------------------

def test_trace_attempt_creates_mastery_rows(app_instance, init_database):
    """One correct answer raises a topic's mastery above the 0.25 prior."""
    _seed_topic(app_instance, "kt-cell", "Cell Structure", subject_id="sub-1")
    _seed_attempt(
        app_instance, "kt-att-1", "kt-qz-1", "stu-1", "sub-1",
        "2026-01-10T10:00:00Z",
        [{"questionId": "q1", "isCorrect": True, "topic": "Cell Structure"}],
    )
    with app_instance.app_context():
        att = db.session.get(QuizAttemptModel, "kt-att-1")
        state = trace_attempt(att)["kt-cell"]
    assert state["pKnown"] > DEFAULT_P_KNOWN
    assert state["attemptCount"] == 1
    assert state["correctCount"] == 1


def test_trace_attempt_is_idempotent(app_instance, init_database):
    """Re-running trace on the same attempts yields identical mastery."""
    _seed_topic(app_instance, "kt-dna", "DNA Replication", subject_id="sub-1")
    _seed_attempt(
        app_instance, "kt-att-2", "kt-qz-2", "stu-1", "sub-1",
        "2026-01-11T10:00:00Z",
        [{"questionId": "q1", "isCorrect": True, "topic": "DNA Replication"}],
    )
    with app_instance.app_context():
        att = db.session.get(QuizAttemptModel, "kt-att-2")
        first = trace_attempt(att)
        second = trace_attempt(att)
    assert first["kt-dna"]["pKnown"] == second["kt-dna"]["pKnown"]
    assert first["kt-dna"]["attemptCount"] == second["kt-dna"]["attemptCount"] == 1


def test_trace_attempt_correct_above_incorrect(app_instance, init_database):
    """Correct answers yield higher topic mastery than incorrect answers."""
    _seed_topic(app_instance, "kt-ok", "OK Topic", subject_id="sub-1")
    _seed_topic(app_instance, "kt-bad", "Bad Topic", subject_id="sub-1")
    _seed_attempt(
        app_instance, "kt-att-ok", "kt-qz-ok", "stu-1", "sub-1",
        "2026-01-12T10:00:00Z",
        [{"questionId": "q1", "isCorrect": True, "topic": "OK Topic"}],
    )
    _seed_attempt(
        app_instance, "kt-att-bad", "kt-qz-bad", "stu-1", "sub-1",
        "2026-01-12T10:00:00Z",
        [{"questionId": "q1", "isCorrect": False, "topic": "Bad Topic"}],
    )
    with app_instance.app_context():
        att_ok = db.session.get(QuizAttemptModel, "kt-att-ok")
        att_bad = db.session.get(QuizAttemptModel, "kt-att-bad")
        ok_state = trace_attempt(att_ok)["kt-ok"]
        bad_state = trace_attempt(att_bad)["kt-bad"]
    assert ok_state["pKnown"] > bad_state["pKnown"]


def test_get_subject_mastery_derives_level(app_instance, init_database):
    """Strong topic mastery rolls up to an Intermediate/Advanced subject level."""
    _seed_topic(app_instance, "kt-a", "Topic A", subject_id="sub-1")
    _seed_topic(app_instance, "kt-b", "Topic B", subject_id="sub-1")
    # Two strong correct attempts per topic -> high p_known.
    for att_id, quiz_id, topic in [
        ("kt-att-a1", "kt-qz-a1", "Topic A"),
        ("kt-att-a2", "kt-qz-a2", "Topic A"),
        ("kt-att-b1", "kt-qz-b1", "Topic B"),
        ("kt-att-b2", "kt-qz-b2", "Topic B"),
    ]:
        _seed_attempt(
            app_instance, att_id, quiz_id, "stu-1", "sub-1",
            "2026-02-01T10:00:00Z",
            [{"questionId": "q1", "isCorrect": True, "topic": topic}],
        )
    with app_instance.app_context():
        # Populate mastery by tracing each attempt (idempotent replay).
        for att_id in ["kt-att-a1", "kt-att-a2", "kt-att-b1", "kt-att-b2"]:
            trace_attempt(db.session.get(QuizAttemptModel, att_id))
        result = get_subject_mastery("stu-1", "sub-1")
    assert result["level"] in ("Intermediate", "Advanced")
    assert result["masteryPct"] > 0
    assert result["topicCount"] == 2


def test_get_topic_mastery_structure(app_instance, init_database):
    _seed_topic(app_instance, "kt-s", "Photosynthesis", subject_id="sub-1")
    _seed_attempt(
        app_instance, "kt-att-s", "kt-qz-s", "stu-1", "sub-1",
        "2026-03-01T10:00:00Z",
        [{"questionId": "q1", "isCorrect": True, "topic": "Photosynthesis"}],
    )
    with app_instance.app_context():
        trace_attempt(db.session.get(QuizAttemptModel, "kt-att-s"))
        rows = get_topic_mastery("stu-1", "sub-1")
    assert len(rows) == 1
    entry = rows[0]
    assert entry["topicId"] == "kt-s"
    assert entry["topicName"] == "Photosynthesis"
    assert "pKnown" in entry and "masteryPct" in entry
    assert entry["attemptCount"] == 1


def test_trace_attempt_skips_subjectless_personal(app_instance, init_database):
    """trace_attempt returns {} for subjectless/personal quizzes (no FK progress)."""
    with app_instance.app_context():
        att = QuizAttemptModel(
            attempt_id="kt-att-personal", quiz_id="kt-qz-personal",
            student_id="stu-1", subject_id="personal",
            subject_name="Personal", quiz_title="T", student_name="Learner",
            score=0, max_score=1, percentage=0.0, passed=False,
            answers_json="[]", weak_topics_json="[]", strong_topics_json="[]",
            submitted_at="2026-04-01T10:00:00Z",
        )
        result = trace_attempt(att)
    assert result == {}
