"""Bayesian Knowledge Tracing for per-topic student mastery.

Replays a student's quiz attempts in chronological order and maintains a
posterior ``p_known`` (probability the student knows the topic) for each
(student, subject, topic) triple. Mastery rolls up from topic -> chapter ->
subject, replacing the old raw-average level heuristic.

BKT update (per observation):

* correct:
    P(known | correct) = (1 - p_slip) * p_known /
                         ((1 - p_slip) * p_known + p_guess * (1 - p_known))
* incorrect:
    P(known | incorrect) = p_slip * p_known /
                           (p_slip * p_known + (1 - p_guess) * (1 - p_known))

After each observation the student may learn:
    p_known <- p_known_post + (1 - p_known_post) * p_learn
"""

import datetime
import json

from db.session import _commit_or_warn
from extensions import db
from lib.ebook_outline import normalize_topic_key
from lib.id import generate_id
from models import (
    QuizAttemptModel,
    StudentTopicMasteryModel,
    SubjectModel,
    TopicModel,
)

# Default BKT hyperparameters.
DEFAULT_P_KNOWN = 0.25
DEFAULT_P_LEARN = 0.30
DEFAULT_P_SLIP = 0.10
DEFAULT_P_GUESS = 0.25

# Mastery-derived level thresholds (aggregate subject mastery 0-100).
LEVEL_ADVANCED = 70.0
LEVEL_INTERMEDIATE = 50.0


def _now_str():
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _bayes_update(p_known, correct, p_learn, p_slip, p_guess):
    """Return updated p_known after one correct/incorrect observation."""
    if correct:
        # P(known | correct)
        numer = (1.0 - p_slip) * p_known
        denom = numer + p_guess * (1.0 - p_known)
    else:
        # P(known | incorrect)
        numer = p_slip * p_known
        denom = numer + (1.0 - p_guess) * (1.0 - p_known)
    if denom <= 0:
        posterior = p_known
    else:
        posterior = numer / denom
    # Learning transition.
    posterior = posterior + (1.0 - posterior) * p_learn
    # Clamp to [0, 1].
    return max(0.0, min(1.0, posterior))


def _topic_id_map(session, subject_id):
    """Return {normalized_key: topic_id} for all topics in a subject."""
    topics = session.query(TopicModel).filter_by(subject_id=subject_id).all()
    return {
        normalize_topic_key(t.name): t.topic_id
        for t in topics
        if t.name and normalize_topic_key(t.name)
    }


def _topic_for_name(session, subject_id, topic_name, tid_map):
    """Resolve a feedback topic name to a topic_id, creating a fallback topic if needed."""
    if not topic_name:
        return None
    key = normalize_topic_key(topic_name)
    if key in tid_map:
        return tid_map[key]
    # Fallback: try exact name match on any topic in the subject.
    topic = (
        session.query(TopicModel)
        .filter_by(subject_id=subject_id)
        .filter(db.func.lower(TopicModel.name) == topic_name.lower().strip())
        .first()
    )
    if topic:
        tid_map[key] = topic.topic_id
        return topic.topic_id
    return None


def trace_attempt(attempt):
    """Replay BKT for all of a student's attempts in one subject.

    Idempotent: recomputes mastery from the full attempt history each call, so
    calling it repeatedly (or after a new attempt) yields the same result.

    ``attempt`` is a QuizAttemptModel (or row-like) with student_id, subject_id,
    submitted_at and answers_json.

    Returns a dict of topic_id -> StudentTopicMasteryModel (upserted).
    """
    student_id = getattr(attempt, "student_id", None)
    subject_id = getattr(attempt, "subject_id", None)
    if not student_id or not subject_id or subject_id in ("", "personal"):
        return {}

    now = _now_str()
    tid_map = _topic_id_map(db.session, subject_id)

    # Gather all attempts for this (student, subject), oldest first, so BKT
    # updates are applied in chronological order.
    attempts = (
        db.session.query(QuizAttemptModel)
        .filter_by(student_id=student_id, subject_id=subject_id)
        .order_by(QuizAttemptModel.submitted_at.asc())
        .all()
    )
    if not attempts:
        return {}

    # Idempotent replay: wipe existing mastery rows for this (student, subject)
    # and recompute from scratch against the full attempt history. Re-running
    # trace_attempt (e.g. after a new submit) therefore yields identical results
    # instead of double-counting history.
    db.session.query(StudentTopicMasteryModel).filter_by(
        student_id=student_id, subject_id=subject_id
    ).delete(synchronize_session=False)

    # Per-topic running state keyed by topic_id, seeded to defaults.
    states = {}
    topic_order = []  # preserve insertion order for deterministic output
    for att in attempts:
        try:
            feedback = json.loads(att.answers_json or "[]")
        except Exception:
            continue
        if not isinstance(feedback, list):
            continue
        # Group observations by topic for this attempt.
        topic_correct = {}
        for fb in feedback:
            if not isinstance(fb, dict):
                continue
            topic_name = fb.get("topic")
            is_correct = fb.get("isCorrect")
            if topic_name is None or is_correct is None:
                continue
            topic_id = _topic_for_name(db.session, subject_id, topic_name, tid_map)
            if topic_id is None:
                continue
            topic_correct.setdefault(topic_id, []).append(bool(is_correct))
        # Apply BKT updates per topic touched by this attempt.
        for topic_id, results in topic_correct.items():
            if topic_id not in states:
                states[topic_id] = {
                    "topicId": topic_id,
                    "pKnown": DEFAULT_P_KNOWN,
                    "attemptCount": 0,
                    "correctCount": 0,
                }
                topic_order.append(topic_id)
            st = states[topic_id]
            p_known = float(st["pKnown"])
            for correct in results:
                p_known = _bayes_update(
                    p_known, correct, DEFAULT_P_LEARN, DEFAULT_P_SLIP, DEFAULT_P_GUESS
                )
            st["pKnown"] = round(p_known, 6)
            st["attemptCount"] += len(results)
            st["correctCount"] += sum(1 for r in results if r)

    # Persist the recomputed states.
    for topic_id in topic_order:
        st = states[topic_id]
        row = StudentTopicMasteryModel(
            state_id=generate_id("stm"),
            student_id=student_id,
            subject_id=subject_id,
            topic_id=topic_id,
            p_known=st["pKnown"],
            p_learn=DEFAULT_P_LEARN,
            p_slip=DEFAULT_P_SLIP,
            p_guess=DEFAULT_P_GUESS,
            attempt_count=st["attemptCount"],
            correct_count=st["correctCount"],
            last_updated_at=now,
        )
        db.session.add(row)

    if states:
        _commit_or_warn("knowledge trace")
    return states


def get_topic_mastery(student_id, subject_id):
    """Return per-topic mastery for a student in a subject, enriched with topic info."""
    rows = (
        db.session.query(StudentTopicMasteryModel, TopicModel)
        .join(TopicModel, StudentTopicMasteryModel.topic_id == TopicModel.topic_id)
        .filter(
            StudentTopicMasteryModel.student_id == student_id,
            StudentTopicMasteryModel.subject_id == subject_id,
        )
        .all()
    )
    topics = []
    for state, topic in rows:
        topics.append(
            {
                "topicId": topic.topic_id,
                "topicName": topic.name,
                "parentId": topic.parent_id,
                "pKnown": round(float(state.p_known or 0.0), 4),
                "masteryPct": round((float(state.p_known or 0.0) * 100), 1),
                "attemptCount": state.attempt_count,
                "correctCount": state.correct_count,
                "lastUpdatedAt": state.last_updated_at or "",
            }
        )
    topics.sort(key=lambda t: t["topicName"].lower())
    return topics


def _level_for_mastery(mastery_pct):
    if mastery_pct >= LEVEL_ADVANCED:
        return "Advanced"
    if mastery_pct >= LEVEL_INTERMEDIATE:
        return "Intermediate"
    return "Beginner"


def get_chapter_mastery(student_id, subject_id):
    """Roll topic mastery up to chapters (parent topics).

    Returns a list of chapter dicts with aggregate mastery and their child
    topics. Topics with no parent are treated as their own chapter.
    """
    topic_mastery = get_topic_mastery(student_id, subject_id)
    if not topic_mastery:
        return []

    # Map topic_id -> mastery entry.
    by_id = {t["topicId"]: t for t in topic_mastery}

    # Fetch all topics in subject to build parent->children structure.
    topics = (
        db.session.query(TopicModel)
        .filter_by(subject_id=subject_id)
        .all()
    )
    children = {}  # parent_id -> [topic_id]
    all_topic_ids = set()
    for topic in topics:
        all_topic_ids.add(topic.topic_id)
        pid = topic.parent_id
        if pid:
            children.setdefault(pid, []).append(topic.topic_id)

    chapters = []
    visited = set()

    def aggregate(topic_id):
        """Return mastery for a topic or chapter subtree."""
        entry = by_id.get(topic_id)
        if entry:
            return entry["pKnown"], entry["attemptCount"]
        # Internal chapter node: aggregate children.
        p_vals = []
        attempts = 0
        for child_id in children.get(topic_id, []):
            cp, ca = aggregate(child_id)
            if cp is not None:
                p_vals.append(cp)
                attempts += ca
        if not p_vals:
            return None, 0
        return sum(p_vals) / len(p_vals), attempts

    # Top-level chapters: topics with no parent, plus synthetic chapter nodes.
    for topic in topics:
        if topic.parent_id:
            continue
        pid = topic.topic_id
        if pid in visited:
            continue
        visited.add(pid)
        mastery, attempts = aggregate(pid)
        # Collect all descendant leaf topics for display.
        leaf_topics = []

        def collect_leaves(node_id):
            entry = by_id.get(node_id)
            if entry:
                leaf_topics.append(entry)
                return
            for child_id in children.get(node_id, []):
                collect_leaves(child_id)

        collect_leaves(pid)
        chapters.append(
            {
                "chapterId": pid,
                "chapterName": next((t.name for t in topics if t.topic_id == pid), pid),
                "pKnown": round(mastery, 4) if mastery is not None else 0.0,
                "masteryPct": round((mastery or 0.0) * 100, 1) if mastery is not None else 0.0,
                "attemptCount": attempts,
                "topics": leaf_topics,
            }
        )
    chapters.sort(key=lambda c: c["chapterName"].lower())
    return chapters


def get_subject_mastery(student_id, subject_id):
    """Aggregate chapter mastery into a subject-level score and level.

    Returns a dict: {subjectId, subjectName, masteryPct, level, topicCount,
    chapterCount, attemptCount, lastUpdatedAt}.
    """
    subject = db.session.get(SubjectModel, subject_id)
    chapters = get_chapter_mastery(student_id, subject_id)
    topic_mastery = get_topic_mastery(student_id, subject_id)

    p_vals = [c["pKnown"] for c in chapters if c.get("pKnown") is not None]
    if not p_vals:
        mastery_pct = 0.0
    else:
        mastery_pct = round((sum(p_vals) / len(p_vals)) * 100, 1)

    total_attempts = sum(t["attemptCount"] for t in topic_mastery)
    last_updated = max(
        [t["lastUpdatedAt"] for t in topic_mastery if t["lastUpdatedAt"]] or [""]
    )

    return {
        "subjectId": subject_id,
        "subjectName": (subject.subject_name if subject else ""),
        "masteryPct": mastery_pct,
        "level": _level_for_mastery(mastery_pct),
        "topicCount": len(topic_mastery),
        "chapterCount": len(chapters),
        "attemptCount": total_attempts,
        "lastUpdatedAt": last_updated,
        "chapters": chapters,
        "topics": topic_mastery,
    }
