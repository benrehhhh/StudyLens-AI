"""Student analytics and learning-profile aggregation."""

import datetime
import json

from extensions import db
from lib.validation import _json_loads
from models import (
    AIGeneratedContentModel,
    MaterialModel,
    QuizAttemptModel,
    QuizModel,
    SatisfactionResponseModel,
    StudentProgressModel,
)

MASTERY_THRESHOLD = 70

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
            scores = [a.percentage for a in attempts]
            profile["averageScore"] = round(sum(scores) / len(scores), 1)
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
                profile["learningLevel"] = prog.learning_level or "Intermediate"
    except Exception as e:
        print("[Database] Could not build learning profile:", e)
    return profile


def _clean_topic(topic):
    """Canonical single-spaced topic label (empty/generic falls back)."""
    return " ".join(str(topic or "").split()).strip() or "General Concepts"


def _quiz_topic_index():
    """topicTag lookup from questionId using all persisted quizzes."""
    index = {}
    for qz in QuizModel.query.all():
        try:
            for q in json.loads(qz.questions_json):
                index[str(q.get("id"))] = _clean_topic(q.get("topicTag"))
        except Exception:
            continue
    return index


def _aggregate_topic_performance(attempts):
    """topic -> {total, correct, accuracyPercentage} from persisted quiz attempts.

    Topics are merged case-insensitively ("Cell Biology" and "cell biology" are the
    same topic) and displayed using the first spelling encountered, so strong/weak
    analysis is not fragmented by casing or whitespace differences.
    """
    topic_index = _quiz_topic_index()
    topic_map = {}
    display = {}
    for att in attempts:
        try:
            answers = json.loads(att.answers_json)
        except Exception:
            answers = []
        for ans in answers:
            topic = _clean_topic(topic_index.get(str(ans.get("questionId")), "General Concepts"))
            key = topic.casefold()
            display.setdefault(key, topic)
            entry = topic_map.setdefault(key, {"total": 0, "correct": 0})
            entry["total"] += 1
            if ans.get("isCorrect"):
                entry["correct"] += 1
    result = {}
    for key, entry in topic_map.items():
        entry["accuracyPercentage"] = round((entry["correct"] / entry["total"]) * 100) if entry["total"] else 0
        result[display[key]] = entry
    return result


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

    satisfaction_ratings = [
        row.rating for row in SatisfactionResponseModel.query.filter_by(subject_id=subject_id).all()
        if isinstance(row.rating, int)
    ]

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
        "satisfaction": {
            "count": len(satisfaction_ratings),
            "average": round(sum(satisfaction_ratings) / len(satisfaction_ratings), 2)
            if satisfaction_ratings else 0.0,
        },
    }


def _first_match_for_topic(topic):
    """Best-effort lookups of study content tied to a topic (first match wins).

    Searches the persisted library directly: a quiz whose questions carry the
    topic tag, a material whose title/description mentions the topic, and any
    flashcard/reviewer decks whose titles match. Plain dict output (safe for
    jsonify).
    """
    needle = (topic or "").strip().lower()

    def topic_tags(questions):
        tags = set()
        for q in questions or []:
            tags.add((q.get("topicTag") or "General Concepts").strip().lower())
        return tags

    material = None
    for mat in MaterialModel.query.all():
        if needle and (needle in (mat.title or "").lower() or needle in (mat.description or "").lower()):
            material = mat
            break

    quiz = None
    for qz in QuizModel.query.all():
        try:
            tags = topic_tags(json.loads(qz.questions_json))
        except Exception:
            continue
        if needle in tags:
            quiz = qz
            break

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


def _pearson(xs, ys):
    """Pearson correlation of two equal-length numeric lists (0 when undefined)."""
    n = len(xs)
    if n < 2 or n != len(ys):
        return None
    mean_x = sum(xs) / n
    mean_y = sum(ys) / n
    cov = sum((x - mean_x) * (y - mean_y) for x, y in zip(xs, ys))
    var_x = sum((x - mean_x) ** 2 for x in xs)
    var_y = sum((y - mean_y) ** 2 for y in ys)
    if var_x <= 0 or var_y <= 0:
        return 0.0
    return cov / ((var_x * var_y) ** 0.5)


def build_item_analysis(quiz_id):
    """Per-question difficulty/quality stats for one quiz.

    For each item: the p-value (share of attempts answered correctly) and the
    point-biserial discrimination (correlation of item correctness with overall
    quiz score). Items are flagged when they are too hard (p < 0.2), too easy
    (p > 0.95, possibly trivial), or show low discrimination (r < 0.1 with at
    least 5 attempts), which often signals an ambiguous or mis-keyed question.
    """
    quiz = db.session.get(QuizModel, quiz_id)
    if quiz is None:
        return None
    try:
        questions = json.loads(quiz.questions_json or "[]")
    except Exception:
        questions = []

    attempts = QuizAttemptModel.query.filter_by(quiz_id=quiz_id).all()
    per_attempt = []
    for attempt in attempts:
        try:
            answers = json.loads(attempt.answers_json or "[]")
        except Exception:
            answers = []
        correctness = {}
        for answer in answers:
            if not isinstance(answer, dict):
                continue
            qid = str(answer.get("questionId"))
            if qid not in correctness:
                correctness[qid] = bool(answer.get("isCorrect"))
        per_attempt.append((float(attempt.percentage or 0), correctness, answers))

    items = []
    for index, question in enumerate(questions):
        if not isinstance(question, dict):
            continue
        qid = str(question.get("id"))
        xs, ys = [], []
        for percentage, correctness, answers in per_attempt:
            got = correctness.get(qid)
            if got is None and index < len(answers) and isinstance(answers[index], dict):
                got = bool(answers[index].get("isCorrect"))
            if got is None:
                continue
            xs.append(1.0 if got else 0.0)
            ys.append(percentage)

        n = len(xs)
        p_value = round((sum(xs) / n) * 100, 1) if n else None
        discrimination = _pearson(xs, ys) if n >= 2 else None
        if discrimination is not None:
            discrimination = round(discrimination, 3)

        flags = []
        if p_value is not None:
            if p_value < 20:
                flags.append("too_hard")
            elif p_value > 95:
                flags.append("too_easy")
        if discrimination is not None and n >= 5 and discrimination < 0.1:
            flags.append("low_discrimination")

        items.append({
            "questionId": qid,
            "question": " ".join(str(question.get("question") or "").split())[:160],
            "topicTag": question.get("topicTag") or "General Concepts",
            "attemptCount": n,
            "pValue": p_value,
            "discrimination": discrimination,
            "flags": flags,
        })

    return {
        "quizId": quiz.quiz_id,
        "quizTitle": quiz.title,
        "attemptCount": len(attempts),
        "items": items,
    }
