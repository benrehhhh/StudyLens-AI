"""Student progress, recommendations and staff analytics handlers."""

import datetime
import json

from flask import jsonify, request
from sqlalchemy import func

from extensions import db
from lib.ebook_outline import normalize_topic_key
from models import (
    AIGeneratedContentModel,
    MaterialModel,
    QuizAttemptModel,
    QuizModel,
    StudentSubjectModel,
    SubjectModel,
    UserModel,
)
from services.access_service import _can_view_student_data
from services.analytics_service import (
    MASTERY_THRESHOLD,
    _accuracy_before_latest_tagged_attempt,
    _aggregate_topic_performance,
    _build_pre_post_report,
    _first_match_for_topic,
    _latest_attempt_percentages,
    _latest_attempts_by_student_quiz,
    _rollup_topic_performance,
    _attempt_quiz_ids,
    build_student_learning_impact,
    learning_level_for_average,
    learning_level_for_mastery,
    summarize_latest_attempts,
)
from services.knowledge_trace_service import get_subject_mastery, get_topic_mastery

_learning_level_for_average = learning_level_for_average

ALL_SCOPE_ID = "all"
PERSONAL_SCOPE_ID = "personal"
ALL_SCOPE = {
    "scopeId": ALL_SCOPE_ID,
    "scopeType": "all",
    "subjectId": None,
    "subjectName": "All subjects",
    "subjectCode": None,
}
PERSONAL_SCOPE = {
    "scopeId": PERSONAL_SCOPE_ID,
    "scopeType": "personal",
    "subjectId": None,
    "subjectName": "Personal Practice",
    "subjectCode": None,
}


def _is_personal_subject(subject_id):
    return not subject_id or subject_id == "personal"


def _attempts_for_scope(scope, attempts):
    scope_type = scope["scopeType"]
    if scope_type == "all":
        return attempts
    if scope_type == "personal":
        return [a for a in attempts if _is_personal_subject(a.subject_id)]
    return [a for a in attempts if a.subject_id == scope["subjectId"]]


def _build_available_scopes(student_id, attempts):
    """Return every scope the student can select: enrolled subjects, subjects
    represented by their attempts, and Personal Practice when applicable."""
    scopes = []
    seen = set()

    enrollments = StudentSubjectModel.query.filter_by(student_id=student_id).all()
    enrolled_ids = [e.subject_id for e in enrollments]
    subjects_by_id = {}
    if enrolled_ids:
        subjects_by_id = {
            s.subject_id: s
            for s in SubjectModel.query.filter(SubjectModel.subject_id.in_(enrolled_ids)).all()
        }

    for e in enrollments:
        sub = subjects_by_id.get(e.subject_id)
        if not sub or sub.subject_id in seen:
            continue
        scopes.append({
            "scopeId": sub.subject_id,
            "scopeType": "subject",
            "subjectId": sub.subject_id,
            "subjectName": sub.subject_name,
            "subjectCode": sub.subject_code,
        })
        seen.add(sub.subject_id)

    attempted_subject_ids = {
        a.subject_id
        for a in attempts
        if not _is_personal_subject(a.subject_id) and a.subject_id not in seen
    }
    if attempted_subject_ids:
        for sub in sorted(
            SubjectModel.query.filter(SubjectModel.subject_id.in_(attempted_subject_ids)).all(),
            key=lambda s: (s.subject_name or "").lower(),
        ):
            if sub.subject_id in seen:
                continue
            scopes.append({
                "scopeId": sub.subject_id,
                "scopeType": "subject",
                "subjectId": sub.subject_id,
                "subjectName": sub.subject_name,
                "subjectCode": sub.subject_code,
            })
            seen.add(sub.subject_id)

    if any(_is_personal_subject(a.subject_id) for a in attempts):
        scopes.append(dict(PERSONAL_SCOPE))

    return scopes


def _scope_summary(scope, all_attempts):
    scope_attempts = _attempts_for_scope(scope, all_attempts)
    summary = summarize_latest_attempts(scope_attempts)
    last = scope_attempts[0].submitted_at if scope_attempts else None
    return {
        "scopeId": scope["scopeId"],
        "scopeType": scope["scopeType"],
        "subjectId": scope["subjectId"],
        "subjectName": scope["subjectName"],
        "subjectCode": scope.get("subjectCode"),
        "averageScore": summary["averageScore"],
        "learningLevel": summary["learningLevel"],
        "quizzesTaken": summary["quizCount"],
        "attemptCount": len(scope_attempts),
        "lastAttemptAt": str(last) if last else None,
        "hasAttempts": bool(scope_attempts),
    }


def _resolve_progress_scope(requested_scope, available_scopes):
    requested = (requested_scope or "").strip()
    if not requested or requested == ALL_SCOPE_ID:
        return ALL_SCOPE
    if requested == PERSONAL_SCOPE_ID:
        return next((s for s in available_scopes if s["scopeId"] == PERSONAL_SCOPE_ID), dict(PERSONAL_SCOPE))
    return next((s for s in available_scopes if s["scopeId"] == requested), None)


def _bkt_progress_for_subject(student_id, subject_id):
    """Return BKT mastery details for a subject, or None when no BKT rows exist.

    Legacy attempts without per-question topic feedback produce no
    ``student_topic_mastery`` rows; callers fall back to average/accuracy data.
    """
    if not subject_id or subject_id in ("", "personal", ALL_SCOPE_ID):
        return None
    mastery = get_subject_mastery(student_id, subject_id)
    if not mastery or not mastery.get("topicCount"):
        return None
    return {
        "masteryPct": mastery["masteryPct"],
        "level": mastery["level"],
        "topicCount": mastery["topicCount"],
        "chapterCount": mastery["chapterCount"],
        "attemptCount": mastery["attemptCount"],
        "lastUpdatedAt": mastery["lastUpdatedAt"],
        "topics": mastery["topics"],
        "chapters": mastery["chapters"],
    }


def get_student_progress(student_id):
    """Aggregated student progress, shaped like src/types.ts StudentProgress."""
    current_user = getattr(request, "current_user", None) or {}
    if not _can_view_student_data(current_user, student_id):
        return jsonify({
            "error": "You do not have permission to view this student's progress.",
            "code": "FORBIDDEN",
        }), 403
    student = db.session.get(UserModel, student_id)
    if not student or student.role != "student":
        return jsonify({"error": "Student not found.", "code": "NOT_FOUND"}), 404
    try:
        limit = int(request.args.get("limit", 10))
        offset = int(request.args.get("offset", 0))
    except (TypeError, ValueError):
        limit, offset = 10, 0
    limit = max(1, min(limit, 100))
    offset = max(0, offset)
    try:
        requested_scope = (request.args.get("subjectId") or "").strip()
        all_attempts = QuizAttemptModel.query.filter_by(student_id=student_id).order_by(QuizAttemptModel.submitted_at.desc()).all()
        available_scopes = _build_available_scopes(student_id, all_attempts)
        quiz_counts = dict(
            db.session.query(
                QuizModel.subject_id, func.count(QuizModel.quiz_id)
            ).group_by(QuizModel.subject_id).all()
        )
        scope = _resolve_progress_scope(requested_scope, available_scopes)
        if scope is None:
            return jsonify({
                "error": "Subject not found or not available for this student.",
                "code": "SUBJECT_NOT_FOUND",
            }), 404
        attempts = _attempts_for_scope(scope, all_attempts)
        quiz_ids = _attempt_quiz_ids(attempts)

        topic_map = _aggregate_topic_performance(attempts, quiz_ids)
        topic_performances = [
            {
                "topic": t,
                "totalQuestions": d["total"],
                "correctAnswers": d["correct"],
                "accuracyPercentage": d["accuracyPercentage"],
                "sampleSize": d.get("sampleSize", d["total"]),
                "status": d.get("status", "insufficient"),
            }
            for t, d in topic_map.items()
        ]
        chapter_rollup = [
            {
                "topic": t,
                "totalQuestions": d["total"],
                "correctAnswers": d["correct"],
                "accuracyPercentage": d["accuracyPercentage"],
                "sampleSize": d.get("sampleSize", d["total"]),
                "status": d.get("status", "insufficient"),
            }
            for t, d in sorted(
                _rollup_topic_performance(topic_map, list(topic_map.keys())).items(),
                key=lambda item: item[1].get("accuracyPercentage", 0),
            )
        ]
        strong_current = [
            t for t, d in topic_map.items() if d.get("status") == "strong"
        ]

        weak, strong = [], []
        for att in attempts:
            try:
                weak += json.loads(att.weak_topics_json) or []
                strong += json.loads(att.strong_topics_json) or []
            except Exception:
                continue

        # Accuracy-driven weak list: a topic only stays "weak" while its lifetime
        # accuracy sits below the mastery bar. Topics that were missed before but
        # are now at/above the bar move to masteredTopics so students can see
        # tangible proof they overcame them.
        historical_weak = list(dict.fromkeys(weak))
        if topic_map:
            current_weak = [
                t for t, d in topic_map.items()
                if d["total"] > 0 and d["accuracyPercentage"] < MASTERY_THRESHOLD
            ]
            current_weak.sort(key=lambda t: topic_map.get(t, {}).get("accuracyPercentage", 0))
            mastered = []
            for t in historical_weak:
                if t in current_weak:
                    continue
                acc = topic_map.get(t, {}).get("accuracyPercentage", 0)
                if acc < MASTERY_THRESHOLD:
                    continue
                mastered.append({
                    "topic": t,
                    "currentAccuracy": acc,
                    "improvedFrom": _accuracy_before_latest_tagged_attempt(attempts, t),
                })
        else:
            # Legacy attempts without per-question data: fall back to stored tags.
            current_weak = historical_weak
            mastered = []

        latest_summary = summarize_latest_attempts(attempts)
        average_score = latest_summary["averageScore"]
        bkt_mastery = (
            _bkt_progress_for_subject(student_id, scope.get("subjectId"))
            if scope["scopeType"] == "subject"
            else None
        )
        # BKT mastery drives the adaptive level when traced rows exist; fall
        # back to the legacy latest-attempt average otherwise. "All subjects"
        # never synthesizes one blended level across unrelated subjects.
        if scope["scopeType"] == "all":
            learning_level = None
        elif bkt_mastery:
            learning_level = bkt_mastery["level"]
        else:
            learning_level = latest_summary["learningLevel"]

        level_basis = None
        if scope["scopeType"] != "all":
            level_basis = {
                "scopeId": scope["scopeId"],
                "scopeType": scope["scopeType"],
                "subjectId": scope["subjectId"],
                "subjectName": scope["subjectName"],
                "quizCount": latest_summary["quizCount"],
                "quizzes": [
                    {
                        "quizId": a.quiz_id,
                        "quizTitle": a.quiz_title,
                        "percentage": float(a.percentage or 0),
                        "submittedAt": a.submitted_at,
                        "subjectName": a.subject_name,
                    }
                    for a in latest_summary["quizzes"]
                ],
            }

        scope_attempts_by_id = {
            s["scopeId"]: _attempts_for_scope(s, all_attempts) for s in available_scopes
        }
        scope_summaries = {
            scope_id: summarize_latest_attempts(scope_attempts)
            for scope_id, scope_attempts in scope_attempts_by_id.items()
        }

        scope_bkt = {
            s["scopeId"]: _bkt_progress_for_subject(student_id, s.get("subjectId"))
            for s in available_scopes
            if s["scopeType"] == "subject"
        }

        def _scope_summary_from_cached(scope, summary):
            scope_attempts = scope_attempts_by_id[scope["scopeId"]]
            last = scope_attempts[0].submitted_at if scope_attempts else None
            bkt = scope_bkt.get(scope["scopeId"])
            return {
                "scopeId": scope["scopeId"],
                "scopeType": scope["scopeType"],
                "subjectId": scope["subjectId"],
                "subjectName": scope["subjectName"],
                "subjectCode": scope.get("subjectCode"),
                "totalQuizzes": quiz_counts.get(scope["subjectId"] or "", 0),
                "averageScore": summary["averageScore"],
                "learningLevel": bkt["level"] if bkt else summary["learningLevel"],
                "subjectMasteryScore": bkt["masteryPct"] if bkt else None,
                "subjectLevel": bkt["level"] if bkt else None,
                "quizzesTaken": summary["quizCount"],
                "attemptCount": len(scope_attempts),
                "lastAttemptAt": str(last) if last else None,
                "hasAttempts": bool(scope_attempts),
            }

        subject_levels = [
            _scope_summary_from_cached(s, scope_summaries[s["scopeId"]])
            for s in available_scopes
        ]

        attempts_by_quiz = {}
        for att in all_attempts:
            attempts_by_quiz.setdefault(att.quiz_id, []).append(att)
        previous_by_attempt_id = {}
        for quiz_attempts in attempts_by_quiz.values():
            chronological = sorted(quiz_attempts, key=lambda a: a.submitted_at or "")
            prev_pct = None
            for att in chronological:
                pct = round(float(att.percentage or 0), 1)
                if prev_pct is not None:
                    previous_by_attempt_id[att.attempt_id] = (
                        prev_pct,
                        round(pct - prev_pct, 1),
                    )
                prev_pct = pct

        recent_attempts = []
        for att in attempts[offset:offset + limit]:
            item = att.to_dict()
            previous = previous_by_attempt_id.get(att.attempt_id)
            if previous is not None:
                item["previousPercentage"] = previous[0]
                item["delta"] = previous[1]
            recent_attempts.append(item)

        learning_impact = (
            build_student_learning_impact(student_id, scope.get("subjectId"))
            if scope["scopeType"] == "subject"
            else None
        )

        payload = {
            "studentId": student_id,
            "scope": {
                "scopeId": scope["scopeId"],
                "scopeType": scope["scopeType"],
                "subjectId": scope["subjectId"],
                "subjectName": scope["subjectName"],
                "subjectCode": scope.get("subjectCode"),
            },
            "subjectLevels": subject_levels,
            "levelBasis": level_basis,
            "totalQuizzesTaken": latest_summary["quizCount"],
            "averageScore": average_score,
            "learningLevel": learning_level,
            "subjectMasteryScore": bkt_mastery["masteryPct"] if bkt_mastery else None,
            "subjectLevel": bkt_mastery["level"] if bkt_mastery else None,
            "bktMastery": bkt_mastery,
            "totalPersonalMaterialsUploaded": MaterialModel.query.filter(
                MaterialModel.uploader_role == "student",
                MaterialModel.subject_id.is_(None),
                MaterialModel.teacher_id == student_id,
            ).count(),
            "totalFlashcardDecksGenerated": AIGeneratedContentModel.query.filter(
                AIGeneratedContentModel.content_type == "Flashcard",
                AIGeneratedContentModel.generated_by == student_id,
            ).count(),
            "topicPerformances": topic_performances,
            "chapterRollup": chapter_rollup,
            "weakTopics": current_weak,
            "strongTopics": strong_current or list(dict.fromkeys(strong)),
            "masteredTopics": mastered,
            "learningImpact": learning_impact,
            "recentQuizAttempts": recent_attempts,
            "recentQuizAttemptsHasMore": offset + limit < len(attempts),
        }
        return jsonify(payload)
    except Exception as e:
        print(f"[Analytics] get_student_progress failed for {student_id}: {e}")
        return jsonify({
            "error": "Could not load student progress. Please try again.",
            "code": "PROGRESS_LOAD_FAILED",
        }), 500


def get_student_recommendations(student_id):
    """Personalized learning recommendations, shaped like src/types.ts Recommendation.

    Simple content-driven: each weak topic is paired with the first matching
    material, flashcard deck, reviewer, and quiz found in the library, with the
    difficulty derived from the student's actual per-topic accuracy.
    """
    current_user = getattr(request, "current_user", None) or {}
    if not _can_view_student_data(current_user, student_id):
        return jsonify({
            "error": "You do not have permission to view this student's recommendations.",
            "code": "FORBIDDEN",
        }), 403
    student = db.session.get(UserModel, student_id)
    if not student or student.role != "student":
        return jsonify({"error": "Student not found.", "code": "NOT_FOUND"}), 404
    try:
        requested_scope = (request.args.get("subjectId") or "").strip()
        all_attempts = QuizAttemptModel.query.filter_by(student_id=student_id).order_by(QuizAttemptModel.submitted_at.desc()).all()
        available_scopes = _build_available_scopes(student_id, all_attempts)
        quiz_counts = dict(
            db.session.query(
                QuizModel.subject_id, func.count(QuizModel.quiz_id)
            ).group_by(QuizModel.subject_id).all()
        )
        scope = _resolve_progress_scope(requested_scope, available_scopes)
        if scope is None:
            return jsonify({
                "error": "Subject not found or not available for this student.",
                "code": "SUBJECT_NOT_FOUND",
            }), 404
        attempts = _attempts_for_scope(scope, all_attempts)
    except Exception as e:
        print(f"[Analytics] recommendations scope failed for {student_id}: {e}")
        return jsonify({
            "error": "Could not compute recommendations. Please try again.",
            "code": "RECOMMENDATIONS_FAILED",
        }), 500
    topic_map = _aggregate_topic_performance(attempts, _attempt_quiz_ids(attempts))

    stored_weak = []
    for att in attempts:
        try:
            stored_weak += json.loads(att.weak_topics_json) or []
        except Exception:
            continue
    deduped_stored = {}
    for t in stored_weak:
        display = str(t or "").strip()
        key = normalize_topic_key(display)
        if key and key not in deduped_stored:
            deduped_stored[key] = display
    stored_weak = list(deduped_stored.values())

    grouped = {}
    for t, d in topic_map.items():
        display = str(t or "").strip()
        key = normalize_topic_key(display)
        if not key:
            continue
        entry = grouped.setdefault(key, {"topic": display, "total": 0, "correct": 0})
        entry["total"] += int(d.get("total") or 0)
        entry["correct"] += int(d.get("correct") or 0)
    for entry in grouped.values():
        total = entry["total"]
        entry["accuracyPercentage"] = round((entry["correct"] / total) * 100) if total else 0

    weak_keys = [
        key for key, entry in grouped.items()
        if entry["total"] > 0 and entry["accuracyPercentage"] < MASTERY_THRESHOLD
    ]
    if not weak_keys:
        weak_keys = list(deduped_stored.keys())

    if not weak_keys:
        return jsonify([])

    now = datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")

    def accuracy_for(topic_key):
        return grouped.get(topic_key, {}).get("accuracyPercentage")

    # BKT topic mastery (0-1) per normalized topic name, used to drive
    # difficulty and recommendations instead of raw one-shot accuracy.
    _scope_subject_id = scope.get("subjectId") if isinstance(scope, dict) else None
    if _scope_subject_id and _scope_subject_id not in ("", "personal", "all"):
        _topic_mastery_rows = get_topic_mastery(student_id, _scope_subject_id)
    else:
        _topic_mastery_rows = []
    _topic_mastery_by_key = {
        normalize_topic_key(t["topicName"]): t["pKnown"] for t in _topic_mastery_rows
    }

    def mastery_for(topic_key):
        return _topic_mastery_by_key.get(topic_key)

    def difficulty_for(acc=None, p_known=None):
        # Prefer BKT mastery when available; fall back to accuracy percentage.
        if p_known is not None:
            if p_known < 0.40:
                return "easy"
            if p_known < 0.70:
                return "medium"
            return "hard"
        if acc is None or acc < 50:
            return "easy"
        if acc < 75:
            return "medium"
        return "hard"

    def steps_for(topic, diff, content):
        mat_target = content["material"]["id"] if content["material"] else content["subjectId"]
        quiz_target = content["quiz"]["id"] if content["quiz"] else content["subjectId"]
        return [
            {"step": 1, "type": "review", "title": f"Quick review: {topic}", "targetId": mat_target, "difficultyTarget": diff},
            {"step": 2, "type": "flashcard", "title": f"Concept flashcards: {topic}", "targetId": content["flashcardId"], "difficultyTarget": "easy"},
            {"step": 3, "type": "reviewer", "title": f"Targeted reviewer: {topic}", "targetId": content["reviewerId"], "difficultyTarget": diff},
            {"step": 4, "type": "quiz", "title": f"Adaptive {diff} quiz on {topic}", "targetId": quiz_target, "difficultyTarget": diff},
        ]

    recommendations = []
    for idx, topic_key in enumerate(weak_keys, start=1):
        topic = grouped[topic_key]["topic"] if topic_key in grouped else deduped_stored[topic_key]
        acc = accuracy_for(topic_key)
        p_known = mastery_for(topic_key)
        diff = difficulty_for(acc=acc, p_known=p_known)
        mastery_pct = round((p_known or 0.0) * 100, 1) if p_known is not None else None
        content = _first_match_for_topic(
            topic,
            scope["subjectId"] if scope["scopeType"] == "subject" else None,
        )
        steps = steps_for(topic, diff, content)
        quiz_target = content["quiz"]["id"] if content["quiz"] else content["subjectId"]
        recommendations.append({
            "id": f"rec-{idx}",
            "studentId": student_id,
            "weakTopic": topic,
            "recommendationType": "quiz",
            "title": f"Adaptive Study Plan: {topic}",
            "description": f"Traced mastery {mastery_pct if mastery_pct is not None else 'low'}% on {topic}. Review the material, reinforce with flashcards and the AI reviewer, then retake a targeted {diff} quiz.",
            "targetId": quiz_target,
            "difficultyTarget": diff,
            "accuracyPercentage": acc,
            "masteryPct": mastery_pct,
            "createdAt": now,
            "steps": steps,
        })
    return jsonify(recommendations)


def get_teacher_analytics():
    """Class-level analytics for a teacher: per-subject rollups of student
    performance, weak topics, and at-risk students."""
    current_user = getattr(request, "current_user", None) or {}
    if current_user.get("role") not in ("teacher", "admin"):
        return jsonify({"error": "You do not have permission to view teacher analytics.", "code": "FORBIDDEN"}), 403

    teacher_id = request.args.get("teacherId", "") or ""
    if not teacher_id:
        return jsonify({"error": "teacherId is required.", "code": "BAD_REQUEST"}), 400
    if current_user.get("role") == "teacher" and current_user.get("id") != teacher_id:
        return jsonify({"error": "You can only view your own analytics.", "code": "FORBIDDEN"}), 403

    subjects = SubjectModel.query.filter_by(teacher_id=teacher_id).all()
    rows = []
    all_student_ids = set()
    total_latest_attempts = 0
    total_latest_passed = 0
    total_at_risk = 0
    all_latest_scores = []

    for sub in subjects:
        enrollments = StudentSubjectModel.query.filter_by(subject_id=sub.subject_id).all()
        student_ids = [e.student_id for e in enrollments]
        attempts = QuizAttemptModel.query.filter_by(subject_id=sub.subject_id).all()
        quiz_count = QuizModel.query.filter_by(subject_id=sub.subject_id).count()

        latest_attempts = list(_latest_attempts_by_student_quiz(attempts).values())
        latest_by_student = {}
        latest_scores_by_student = {}
        for att in latest_attempts:
            latest_by_student[att.student_id] = att
            latest_scores_by_student.setdefault(att.student_id, []).append(float(att.percentage or 0))

        at_risk = []
        for sid in student_ids:
            scores = latest_scores_by_student.get(sid, [])
            if not scores:
                continue
            avg = sum(scores) / len(scores)
            if avg < MASTERY_THRESHOLD:
                stu = db.session.get(UserModel, sid)
                at_risk.append({
                    "id": sid,
                    "name": stu.first_name + " " + stu.last_name if stu else sid,
                    "averageScore": round(avg),
                })

        weak = []
        for att in latest_attempts:
            try: weak += json.loads(att.weak_topics_json) or []
            except Exception: pass
        weak_counts = {}
        for w in weak:
            weak_counts[w] = weak_counts.get(w, 0) + 1
        top_weak = [t for t, _ in sorted(weak_counts.items(), key=lambda kv: -kv[1])[:5]]

        latest_flat = [score for scores in latest_scores_by_student.values() for score in scores]
        avg = round(sum(latest_flat) / len(latest_flat)) if latest_flat else 0
        passed = sum(1 for score in latest_flat if score >= 70)

        all_student_ids.update(student_ids)
        total_latest_attempts += len(latest_flat)
        total_latest_passed += passed
        total_at_risk += len({entry["id"] for entry in at_risk})
        all_latest_scores += latest_flat

        rows.append({
            "subjectId": sub.subject_id,
            "subjectCode": sub.subject_code,
            "subjectName": sub.subject_name,
            "teacherName": sub.teacher_name,
            "studentCount": len(student_ids),
            "quizCount": quiz_count,
            "attempts": len(latest_flat),
            "averageScore": avg,
            "passRate": round(passed / len(latest_flat) * 100) if latest_flat else 0,
            "weakTopics": top_weak,
            "atRiskStudents": at_risk,
        })

    return jsonify({
        "teacherId": teacher_id,
        "subjects": rows,
        "totals": {
            "subjectCount": len(subjects),
            "studentCount": len(all_student_ids),
            "attempts": total_latest_attempts,
            "averageScore": round(sum(all_latest_scores) / len(all_latest_scores)) if all_latest_scores else 0,
            "passRate": round(total_latest_passed / total_latest_attempts * 100) if total_latest_attempts else 0,
            "atRiskCount": total_at_risk,
        },
    }), 200


def get_admin_analytics():
    """Institution-wide analytics for admins: per-subject rollups across all
    teachers, with institution-wide totals and at-risk students."""
    current_user = getattr(request, "current_user", None) or {}
    if current_user.get("role") != "admin":
        return jsonify({"error": "Admin access required.", "code": "FORBIDDEN"}), 403

    subjects = SubjectModel.query.all()
    rows = []
    all_student_ids = set()
    total_latest_attempts = 0
    total_latest_passed = 0
    total_at_risk = 0
    all_latest_scores = []

    for sub in subjects:
        enrollments = StudentSubjectModel.query.filter_by(subject_id=sub.subject_id).all()
        student_ids = [e.student_id for e in enrollments]
        all_student_ids.update(student_ids)
        attempts = QuizAttemptModel.query.filter_by(subject_id=sub.subject_id).all()
        quiz_count = QuizModel.query.filter_by(subject_id=sub.subject_id).count()

        latest_attempts = list(_latest_attempts_by_student_quiz(attempts).values())
        latest_scores_by_student = {}
        for att in latest_attempts:
            latest_scores_by_student.setdefault(att.student_id, []).append(float(att.percentage or 0))

        at_risk = []
        for sid in student_ids:
            scores = latest_scores_by_student.get(sid, [])
            if not scores:
                continue
            avg = sum(scores) / len(scores)
            if avg < MASTERY_THRESHOLD:
                stu = db.session.get(UserModel, sid)
                at_risk.append({
                    "id": sid,
                    "name": stu.first_name + " " + stu.last_name if stu else sid,
                    "averageScore": round(avg),
                })

        weak = []
        for att in latest_attempts:
            try: weak += json.loads(att.weak_topics_json) or []
            except Exception: pass
        weak_counts = {}
        for w in weak:
            weak_counts[w] = weak_counts.get(w, 0) + 1
        top_weak = [t for t, _ in sorted(weak_counts.items(), key=lambda kv: -kv[1])[:5]]

        latest_flat = [score for scores in latest_scores_by_student.values() for score in scores]
        avg = round(sum(latest_flat) / len(latest_flat)) if latest_flat else 0
        passed = sum(1 for score in latest_flat if score >= 70)

        total_latest_attempts += len(latest_flat)
        total_latest_passed += passed
        total_at_risk += len({entry["id"] for entry in at_risk})
        all_latest_scores += latest_flat

        rows.append({
            "subjectId": sub.subject_id,
            "subjectCode": sub.subject_code,
            "subjectName": sub.subject_name,
            "teacherName": sub.teacher_name,
            "studentCount": len(student_ids),
            "quizCount": quiz_count,
            "attempts": len(latest_flat),
            "averageScore": avg,
            "passRate": round(passed / len(latest_flat) * 100) if latest_flat else 0,
            "weakTopics": top_weak,
            "atRiskStudents": at_risk,
        })

    return jsonify({
        "subjects": rows,
        "totals": {
            "subjectCount": len(subjects),
            "studentCount": len(all_student_ids),
            "attempts": total_latest_attempts,
            "averageScore": round(sum(all_latest_scores) / len(all_latest_scores)) if all_latest_scores else 0,
            "passRate": round(total_latest_passed / total_latest_attempts * 100) if total_latest_attempts else 0,
            "atRiskCount": total_at_risk,
        },
    }), 200


def get_pre_post_analytics(subject_id):
    """Pre/post gain, retention and (optional) experimental/control comparison."""
    current_user = getattr(request, "current_user", None) or {}
    role = current_user.get("role") or ""
    user_id = current_user.get("id") or ""
    if role not in ("teacher", "admin"):
        return jsonify({"error": "Only instructors can view learning-impact analytics.", "code": "FORBIDDEN"}), 403

    subject = db.session.get(SubjectModel, subject_id)
    if not subject:
        return jsonify({"error": "Subject not found.", "code": "NOT_FOUND"}), 404
    if role == "teacher" and subject.teacher_id != user_id:
        return jsonify({"error": "You can only view analytics for subjects assigned to you.", "code": "FORBIDDEN"}), 403

    try:
        report = _build_pre_post_report(subject_id)
    except Exception as e:
        print("[Database] Could not build pre/post report:", e)
        return jsonify({"error": "Could not build the learning-impact report.", "code": "ANALYTICS_FAILED"}), 500

    report["subjectName"] = subject.subject_name
    report["subjectCode"] = subject.subject_code
    return jsonify(report), 200
