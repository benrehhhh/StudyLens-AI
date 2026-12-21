"""Student analytics and learning-profile aggregation."""

import datetime
import json

from extensions import db
from lib.ebook_outline import normalize_topic_key
from lib.validation import _json_loads
from models import (
    AIGeneratedContentModel,
    MaterialModel,
    QuizAttemptModel,
    QuizModel,
    StudentProgressModel,
    StudentSubjectModel,
    TopicModel,
    UserModel,
)

MASTERY_THRESHOLD = 70
# A topic needs at least this many graded items before "strong/weak" is claimed,
# so a single lucky (or unlucky) answer never mislabels a learner.
MIN_TOPIC_SAMPLE = 3


def learning_level_for_average(average_score):
    """Map a latest-attempt average onto the shared adaptive level scale."""
    try:
        score = float(average_score or 0)
    except (TypeError, ValueError):
        score = 0.0
    if score >= 80:
        return "Advanced"
    if score >= 60:
        return "Intermediate"
    return "Beginner"


def learning_level_for_mastery(mastery_pct):
    """Map BKT subject-mastery percentage to an adaptive level scale.

    Mastery (0-100) is more meaningful than a raw quiz average: a student who
    consistently scores 60% on hard, application-level questions may be more
    advanced than one who scores 90% on easy recall items.
    """
    try:
        score = float(mastery_pct or 0)
    except (TypeError, ValueError):
        score = 0.0
    if score >= 70:
        return "Advanced"
    if score >= 50:
        return "Intermediate"
    return "Beginner"


def classify_topic(entry, mastery=None, min_sample=None):
    """Return ``insufficient`` | ``strong`` | ``weak`` for a topic stat entry."""
    mastery = MASTERY_THRESHOLD if mastery is None else mastery
    min_sample = MIN_TOPIC_SAMPLE if min_sample is None else min_sample
    total = int(entry.get("total") or 0)
    accuracy = entry.get("accuracyPercentage") or 0
    if total < min_sample:
        return "insufficient"
    return "strong" if accuracy >= mastery else "weak"

def _build_student_learning_profile(student_id, subject_id=None):
    """Aggregates quiz attempt analytics + progress into a profile for the AI advisor."""
    profile = {
        "studentId": student_id,
        "subjectId": subject_id,
        "subjectName": "General",
        "averageScore": 0.0,
        "completionPercentage": 0.0,
        "learningLevel": "Beginner",
        "attemptCount": 0,
        "weakTopics": [],
        "strongTopics": [],
        "lastActivity": ""
    }
    try:
        attempts_q = QuizAttemptModel.query.filter_by(student_id=student_id)
        if subject_id:
            attempts_q = attempts_q.filter_by(subject_id=subject_id)
        attempts = attempts_q.all()
        if attempts:
            latest_summary = summarize_latest_attempts(attempts)
            profile["averageScore"] = latest_summary["averageScore"]
            profile["learningLevel"] = latest_summary["learningLevel"] or "Beginner"
            profile["attemptCount"] = len(attempts)
            profile["lastActivity"] = attempts[0].submitted_at
            weak_counts = {}
            strong_counts = {}
            for a in attempts:
                for t in _json_loads(a.weak_topics_json):
                    weak_counts[t] = weak_counts.get(t, 0) + 1
                for t in _json_loads(a.strong_topics_json):
                    strong_counts[t] = strong_counts.get(t, 0) + 1
            profile["weakTopics"] = sorted(weak_counts, key=weak_counts.get, reverse=True)[:5]
            profile["strongTopics"] = sorted(strong_counts, key=strong_counts.get, reverse=True)[:5]
            prog_res = StudentProgressModel.query.filter_by(student_id=student_id)
            if subject_id:
                prog_res = prog_res.filter_by(subject_id=subject_id)
            prog = prog_res.first()
            if prog:
                profile["completionPercentage"] = prog.completion_percentage or 0.0
    except Exception as e:
        print("[Database] Could not build learning profile:", e)
    return profile


def _quiz_topic_index(quiz_ids=None):
    """topicTag lookup from questionId, optionally limited to scoped quizzes."""
    index = {}
    if not quiz_ids:
        return index
    query = QuizModel.query.filter(QuizModel.quiz_id.in_(list(quiz_ids)))
    for qz in query.all():
        try:
            for q in json.loads(qz.questions_json):
                index[str(q.get("id"))] = q.get("topicTag") or "General Concepts"
        except Exception:
            continue
    return index


def _attempt_quiz_ids(attempts):
    return {
        getattr(att, "quiz_id", None)
        for att in attempts
        if getattr(att, "quiz_id", None)
    }


def _aggregate_topic_performance(attempts, quiz_ids=None):
    """topic -> {total, correct, accuracyPercentage} from persisted quiz attempts."""
    if quiz_ids is None:
        quiz_ids = _attempt_quiz_ids(attempts)
    topic_index = _quiz_topic_index(quiz_ids)
    topic_map = {}
    for att in attempts:
        try:
            answers = json.loads(att.answers_json)
        except Exception:
            answers = []
        for ans in answers:
            topic = topic_index.get(str(ans.get("questionId")), "General Concepts")
            entry = topic_map.setdefault(topic, {"total": 0, "correct": 0})
            entry["total"] += 1
            if ans.get("isCorrect"):
                entry["correct"] += 1
    for t, d in topic_map.items():
        d["accuracyPercentage"] = round((d["correct"] / d["total"]) * 100) if d["total"] else 0
        d["sampleSize"] = d["total"]
        d["status"] = classify_topic(d)
    return topic_map


def _topic_parent_index(topic_keys=None):
    """Map a child topic's normalized key to its parent (chapter) display name.

    When ``topic_keys`` is given, only topics matching those keys (and their
    parent rows) are loaded instead of scanning every persisted topic.
    """
    keys = {normalize_topic_key(k) for k in topic_keys if k} if topic_keys else set()
    if keys:
        rows = TopicModel.query.filter(TopicModel.normalized_key.in_(list(keys))).all()
    else:
        rows = TopicModel.query.all()
    by_id = {row.topic_id: row for row in rows}
    parent_ids = {
        row.parent_id
        for row in rows
        if row.parent_id and row.parent_id not in by_id
    }
    if parent_ids:
        for row in TopicModel.query.filter(TopicModel.topic_id.in_(list(parent_ids))).all():
            by_id[row.topic_id] = row
    parent_by_key = {}
    for row in rows:
        if row.normalized_key and row.parent_id and row.parent_id in by_id:
            parent_by_key[row.normalized_key] = by_id[row.parent_id].name
    return parent_by_key


def _rollup_topic_performance(topic_map, topic_keys=None):
    """Aggregate per-topic stats up to their chapter/parent topic."""
    parent_by_key = _topic_parent_index(topic_keys)
    rollup = {}
    for topic, d in (topic_map or {}).items():
        parent = parent_by_key.get(normalize_topic_key(topic)) or topic
        entry = rollup.setdefault(parent, {"total": 0, "correct": 0})
        entry["total"] += int(d.get("total") or 0)
        entry["correct"] += int(d.get("correct") or 0)
    for d in rollup.values():
        d["accuracyPercentage"] = round((d["correct"] / d["total"]) * 100) if d["total"] else 0
        d["sampleSize"] = d["total"]
        d["status"] = classify_topic(d)
    return rollup


_IMPACT_PHASES = ("pre_test", "post_test", "retention")


def _mean(values):
    return round(sum(values) / len(values), 1) if values else 0.0


def _round_pct(value):
    return round(value, 1)


def _mean_gain(values):
    # Hake gains live on a 0..1 scale; keep three decimals instead of the
    # one-decimal rounding used for percentage means.
    return round(sum(values) / len(values), 3) if values else 0.0


def _normalized_gain(pre, post):
    """Hake normalized gain: (post - pre) / (100 - pre). Returns 0 if untestable."""
    if pre is None or post is None or pre >= 100:
        return 0.0
    return round((post - pre) / (100 - pre), 3)


def _build_pre_post_report(subject_id):
    """Learning-impact report for one subject: pre/post gain, retention, groups.

    A student's score for a phase is their most recent attempt in that phase, so
    a retake supersedes the earlier one. Only students with both a pre and a post
    attempt count toward gain. Each student is grouped by the ``group_tag`` of
    their post quiz; a class with no experimental/control split falls back to an
    untagged comparison, which is reported honestly rather than fabricated.

    ``students`` lists every enrolled student (plus any student with a pre/post
    attempt) with their latest pre/post scores and a completion status so the
    instructor can see who still owes a pre-test or post-test.
    """
    quizzes = QuizModel.query.filter_by(subject_id=subject_id).all()
    phase_by_quiz = {q.quiz_id: (q.assessment_phase or "practice") for q in quizzes}
    group_by_quiz = {q.quiz_id: (q.group_tag or "") for q in quizzes}
    impact_quiz_ids = [
        q.quiz_id for q in quizzes if phase_by_quiz.get(q.quiz_id) in _IMPACT_PHASES
    ]
    attempts = []
    if impact_quiz_ids:
        attempts = (
            QuizAttemptModel.query
            .filter(QuizAttemptModel.quiz_id.in_(impact_quiz_ids))
            .order_by(QuizAttemptModel.submitted_at.desc())
            .all()
        )

    latest = {}
    for attempt in attempts:
        phase = phase_by_quiz.get(attempt.quiz_id)
        if phase not in _IMPACT_PHASES:
            continue
        latest.setdefault((attempt.student_id, phase), attempt)

    by_student = {}
    for (student_id, phase), attempt in latest.items():
        entry = by_student.setdefault(student_id, {
            "studentId": student_id,
            "studentName": attempt.student_name,
            "groupTag": "",
            "phases": {},
        })
        entry["phases"][phase] = attempt

    student_gains = []
    matched_pre = []
    matched_post = []
    retention_scores = []
    retention_deltas = []
    pre_attempts = []
    post_attempts = []
    group_rows = {}  # tag -> {"pre": [], "post": [], "normalized": []}

    for student_id, entry in by_student.items():
        phases = entry["phases"]
        pre = phases.get("pre_test")
        post = phases.get("post_test")
        retention = phases.get("retention")
        if not post and not pre:
            continue
        group_tag = group_by_quiz.get((post or pre).quiz_id) or ""
        entry["groupTag"] = group_tag

        if pre and post:
            pre_pct = _round_pct(pre.percentage)
            post_pct = _round_pct(post.percentage)
            gain = _round_pct(post_pct - pre_pct)
            matched_pre.append(pre_pct)
            matched_post.append(post_pct)
            pre_attempts.append(pre)
            post_attempts.append(post)
            student_gains.append({
                "studentId": student_id,
                "studentName": entry["studentName"],
                "groupTag": group_tag,
                "preScore": pre_pct,
                "postScore": post_pct,
                "gain": gain,
                "normalizedGain": _normalized_gain(pre_pct, post_pct),
            })
            group = group_rows.setdefault(group_tag, {"pre": [], "post": [], "normalized": []})
            group["pre"].append(pre_pct)
            group["post"].append(post_pct)
            group["normalized"].append(_normalized_gain(pre_pct, post_pct))

        if retention:
            retention_pct = _round_pct(retention.percentage)
            retention_scores.append(retention_pct)
            if post:
                retention_deltas.append(_round_pct(retention_pct - _round_pct(post.percentage)))

    pre_topic_accuracy = _aggregate_topic_performance(pre_attempts)
    post_topic_accuracy = _aggregate_topic_performance(post_attempts)
    topics = sorted(set(pre_topic_accuracy) | set(post_topic_accuracy))
    per_topic = []
    for topic in topics:
        pre_acc = pre_topic_accuracy.get(topic, {}).get("accuracyPercentage")
        post_acc = post_topic_accuracy.get(topic, {}).get("accuracyPercentage")
        per_topic.append({
            "topic": topic,
            "preAccuracy": pre_acc,
            "postAccuracy": post_acc,
            "gain": _round_pct((post_acc or 0) - (pre_acc or 0)) if pre_acc is not None and post_acc is not None else None,
        })
    per_topic.sort(key=lambda row: (row["gain"] is None, -(row["gain"] or 0)))

    mean_pre = _mean(matched_pre)
    mean_post = _mean(matched_post)
    groups = {}
    for tag in ("experimental", "control", ""):
        key = tag or "untagged"
        data = group_rows.get(tag)
        if not data:
            groups[key] = {"students": 0, "preMean": 0.0, "postMean": 0.0, "meanGain": 0.0, "normalizedGain": 0.0}
            continue
        groups[key] = {
            "students": len(data["pre"]),
            "preMean": _mean(data["pre"]),
            "postMean": _mean(data["post"]),
            "meanGain": _round_pct(_mean(data["post"]) - _mean(data["pre"])),
            "normalizedGain": _mean_gain(data["normalized"]),
        }

    effect = groups["experimental"]["meanGain"] - groups["control"]["meanGain"]

    status_order = {"both": 0, "pre_only": 1, "post_only": 2, "not_started": 3}
    enrolled_ids = [
        row.student_id
        for row in StudentSubjectModel.query.filter_by(subject_id=subject_id).all()
    ]
    enrolled_users = {}
    if enrolled_ids:
        for user in UserModel.query.filter(UserModel.user_id.in_(enrolled_ids)).all():
            enrolled_users[user.user_id] = f"{user.first_name or ''} {user.last_name or ''}".strip()

    participant_ids = {
        sid for sid, entry in by_student.items()
        if entry["phases"].get("pre_test") or entry["phases"].get("post_test")
    }
    all_student_ids = list(dict.fromkeys(list(enrolled_ids) + sorted(participant_ids)))
    student_rows = []
    for sid in all_student_ids:
        entry = by_student.get(sid) or {}
        phases = entry.get("phases", {})
        pre = phases.get("pre_test")
        post = phases.get("post_test")
        pre_pct = _round_pct(pre.percentage) if pre else None
        post_pct = _round_pct(post.percentage) if post else None
        has_both = pre_pct is not None and post_pct is not None
        if has_both:
            status = "both"
        elif pre_pct is not None:
            status = "pre_only"
        elif post_pct is not None:
            status = "post_only"
        else:
            status = "not_started"
        student_rows.append({
            "studentId": sid,
            "studentName": entry.get("studentName") or enrolled_users.get(sid) or sid,
            "groupTag": entry.get("groupTag", ""),
            "preScore": pre_pct,
            "postScore": post_pct,
            "gain": _round_pct(post_pct - pre_pct) if has_both else None,
            "normalizedGain": _normalized_gain(pre_pct, post_pct) if has_both else None,
            "preSubmittedAt": pre.submitted_at if pre else None,
            "postSubmittedAt": post.submitted_at if post else None,
            "status": status,
        })
    student_rows.sort(key=lambda row: (
        status_order[row["status"]],
        -(row["gain"] if row["gain"] is not None else -1e9),
        (row["studentName"] or "").lower(),
    ))

    return {
        "subjectId": subject_id,
        "totals": {
            "preAttempts": sum(1 for (_, phase) in latest if phase == "pre_test"),
            "postAttempts": sum(1 for (_, phase) in latest if phase == "post_test"),
            "retentionAttempts": sum(1 for (_, phase) in latest if phase == "retention"),
            "students": len(by_student),
        },
        "matchedStudents": len(student_gains),
        "preMean": mean_pre,
        "postMean": mean_post,
        "meanGain": _round_pct(mean_post - mean_pre),
        "normalizedGain": _mean_gain([row["normalizedGain"] for row in student_gains]),
        "retention": {
            "students": len(retention_scores),
            "mean": _mean(retention_scores),
            "deltaVsPost": _mean(retention_deltas),
        },
        "groups": groups,
        "effect": {
            "gainDifference": _round_pct(effect),
            "available": bool(group_rows.get("experimental") and group_rows.get("control")),
        },
        "perTopic": per_topic,
        "studentGains": sorted(student_gains, key=lambda row: row["gain"], reverse=True),
        "students": student_rows,
    }


_STUDENT_IMPACT_PHASES = ("pre_test", "post_test")


def build_student_learning_impact(student_id, subject_id):
    """Learning-impact summary for one student in one subject.

    Uses the student's latest pre-test and latest post-test attempt in the
    subject, matching the teacher report's rule that a retake supersedes an
    earlier attempt. Returns None when the subject has no pre/post quizzes.
    """
    if not student_id or not subject_id or subject_id == "personal":
        return None
    quizzes = QuizModel.query.filter_by(subject_id=subject_id).all()
    phase_by_quiz = {
        q.quiz_id: (q.assessment_phase or "practice")
        for q in quizzes
        if (q.assessment_phase or "practice") in _STUDENT_IMPACT_PHASES
    }
    if not phase_by_quiz:
        return None
    attempts = (
        QuizAttemptModel.query
        .filter(
            QuizAttemptModel.student_id == student_id,
            QuizAttemptModel.quiz_id.in_(list(phase_by_quiz.keys())),
        )
        .order_by(QuizAttemptModel.submitted_at.desc())
        .all()
    )
    latest = {}
    for attempt in attempts:
        phase = phase_by_quiz.get(attempt.quiz_id)
        if phase and phase not in latest:
            latest[phase] = attempt

    pre = latest.get("pre_test")
    post = latest.get("post_test")
    pre_pct = _round_pct(pre.percentage) if pre else None
    post_pct = _round_pct(post.percentage) if post else None
    has_both = pre_pct is not None and post_pct is not None
    gain = _round_pct(post_pct - pre_pct) if has_both else None
    normalized_gain = _normalized_gain(pre_pct, post_pct) if has_both else None

    pre_topic_accuracy = _aggregate_topic_performance([pre]) if pre else {}
    post_topic_accuracy = _aggregate_topic_performance([post]) if post else {}
    topics = sorted(set(pre_topic_accuracy) | set(post_topic_accuracy))
    per_topic = []
    for topic in topics:
        pre_acc = pre_topic_accuracy.get(topic, {}).get("accuracyPercentage")
        post_acc = post_topic_accuracy.get(topic, {}).get("accuracyPercentage")
        per_topic.append({
            "topic": topic,
            "preAccuracy": pre_acc,
            "postAccuracy": post_acc,
            "gain": (
                _round_pct(post_acc - pre_acc)
                if pre_acc is not None and post_acc is not None
                else None
            ),
        })
    per_topic.sort(key=lambda row: (row["gain"] is None, -(row["gain"] or 0)))

    return {
        "hasPre": pre is not None,
        "hasPost": post is not None,
        "preScore": pre_pct,
        "postScore": post_pct,
        "gain": gain,
        "normalizedGain": normalized_gain,
        "preQuizTitle": pre.quiz_title if pre else None,
        "postQuizTitle": post.quiz_title if post else None,
        "preSubmittedAt": pre.submitted_at if pre else None,
        "postSubmittedAt": post.submitted_at if post else None,
        "perTopic": per_topic,
    }


def _first_match_for_topic(topic, subject_id=None):
    """Best-effort lookups of study content tied to a topic (first match wins).

    Searches the persisted library directly: a quiz whose questions carry the
    topic tag, a material whose title/description mentions the topic, and any
    flashcard/reviewer decks whose titles match. When ``subject_id`` is given,
    matching materials/quizzes from that subject are preferred with the global
    library as fallback. Plain dict output (safe for jsonify).
    """
    needle = (topic or "").strip().lower()

    def topic_tags(questions):
        tags = set()
        for q in questions or []:
            tags.add((q.get("topicTag") or "General Concepts").strip().lower())
        return tags

    def find_material(materials):
        if not needle:
            return None
        for mat in materials:
            if needle in (mat.title or "").lower() or needle in (mat.description or "").lower():
                return mat
        return None

    all_materials = MaterialModel.query.all()
    material = None
    if subject_id:
        material = find_material([m for m in all_materials if m.subject_id == subject_id])
    if material is None:
        material = find_material(all_materials)

    all_quizzes = QuizModel.query.all()

    def find_quiz(quizzes):
        if not needle:
            return None
        for qz in quizzes:
            try:
                tags = topic_tags(json.loads(qz.questions_json))
            except Exception:
                continue
            if needle in tags:
                return qz
        return None

    quiz = None
    if subject_id:
        quiz = find_quiz([q for q in all_quizzes if q.subject_id == subject_id])
    if quiz is None:
        quiz = find_quiz(all_quizzes)

    def ai_match(content_type):
        for entry in AIGeneratedContentModel.query.filter_by(content_type=content_type).all():
            if needle in (entry.title or "").lower():
                return entry
        return None

    flashcard = ai_match("Flashcard")
    reviewer = ai_match("Reviewer")

    return {
        "material": {"id": material.material_id, "title": material.title} if material else None,
        "flashcardId": flashcard.content_id if flashcard else None,
        "reviewerId": reviewer.content_id if reviewer else None,
        "quiz": (
            {"id": quiz.quiz_id, "title": quiz.title, "difficulty": quiz.difficulty, "subjectId": quiz.subject_id}
            if quiz else None
        ),
        "subjectId": quiz.subject_id if quiz else (material.subject_id if material else None),
    }


def _latest_attempt_percentages(attempts):
    """Return the percentage of the MOST RECENT attempt per quiz.

    Grading policy: when a quiz is retaken, the recorded score is the latest
    attempt only — earlier attempts never dilute the student's average.
    Accepts model instances or to_dict() mappings (camelCase keys).
    """
    def _get(item, *names):
        for name in names:
            if isinstance(item, dict):
                if name in item:
                    return item[name]
            else:
                val = getattr(item, name, None)
                if val is not None:
                    return val
        return None

    latest = {}
    for a in sorted(attempts, key=lambda x: (_get(x, "submitted_at", "submittedAt") or ""), reverse=True):
        qid = _get(a, "quiz_id", "quizId")
        if qid not in latest:
            latest[qid] = float(_get(a, "percentage") or 0)
    return list(latest.values())


def _latest_attempts_by_student_quiz(attempts):
    """Return the most recent attempt for every (student_id, quiz_id) pair.

    Grading policy: when a quiz is retaken, only the latest attempt counts
    toward averages, pass rates, and at-risk status. Earlier attempts are
    activity history and must not dilute the current score.
    Accepts model instances or to_dict() mappings (camelCase keys).
    """
    def _get(item, *names):
        for name in names:
            if isinstance(item, dict):
                if name in item:
                    return item[name]
            else:
                val = getattr(item, name, None)
                if val is not None:
                    return val
        return None

    def _submitted_at(item):
        val = _get(item, "submitted_at", "submittedAt")
        if isinstance(val, datetime.datetime):
            return val.isoformat()
        return val or ""

    latest = {}
    for a in sorted(attempts, key=_submitted_at, reverse=True):
        key = (_get(a, "student_id", "studentId"), _get(a, "quiz_id", "quizId"))
        if key not in latest:
            latest[key] = a
    return latest


def summarize_latest_attempts(attempts):
    """Summarize the latest attempt per quiz using the shared grading policy.

    Returns the one-decimal average, its adaptive level (``None`` when there are
    no attempts), the distinct quiz count, and the latest attempt rows ordered
    newest-first.
    """
    def field(item, *names):
        for name in names:
            if isinstance(item, dict):
                if name in item:
                    return item[name]
            else:
                value = getattr(item, name, None)
                if value is not None:
                    return value
        return None

    latest = list(_latest_attempts_by_student_quiz(attempts).values())
    latest.sort(
        key=lambda item: field(item, "submitted_at", "submittedAt") or "",
        reverse=True,
    )
    scores = [float(field(item, "percentage") or 0) for item in latest]
    average = round(sum(scores) / len(scores), 1) if scores else 0.0
    return {
        "averageScore": average,
        "learningLevel": learning_level_for_average(average) if scores else None,
        "quizCount": len(latest),
        "quizzes": latest,
    }


def _accuracy_before_latest_tagged_attempt(attempts, topic):
    """Accuracy across all attempts BEFORE the latest one that tagged ``topic``
    weak/strong. ``attempts`` must be sorted newest-first. Returns None when the
    topic was never tagged or has no comparable earlier data."""
    for idx, att in enumerate(attempts):
        try:
            tags = json.loads(att.weak_topics_json or "[]") + json.loads(att.strong_topics_json or "[]")
        except Exception:
            continue
        if topic in tags:
            earlier = attempts[idx + 1:]
            if not earlier:
                return None
            stats = _aggregate_topic_performance(earlier).get(topic)
            return stats.get("accuracyPercentage") if stats else None
    return None
