"""Deterministic quality checks for AI-generated quizzes.

These checks back the instructor review gate. They are cheap, explainable, and
catch the failure modes a subject-matter expert should not have to hunt for:
missing/duplicate answer options, broken answer keys, duplicate items, and
answer-key distribution skew. They are intentionally heuristic: ``errors`` block
approval/publishing, ``warnings`` are advisory and can be acknowledged.

Pure module (no database/Flask imports) so it is unit-testable.
"""

from lib.quiz import _answer_index, _canonical_question_type, _true_false_index

_MAX_OPTION_LENGTH = 300


def _clean(text):
    return " ".join(str(text or "").split()).strip()


def _duplicate_options(options):
    """Returns the cleaned duplicate option labels, in first-seen order."""
    seen = set()
    duplicates = []
    for option in options:
        key = _clean(option).lower()
        if not key:
            continue
        if key in seen and _clean(option) not in duplicates:
            duplicates.append(_clean(option))
        seen.add(key)
    return duplicates


def evaluate_quiz_quality(questions):
    """Returns ``{"errors", "warnings", "issues"}`` for a question list.

    ``errors``/``warnings`` keep the human-readable summary strings used by the
    review API. ``issues`` is the structured, per-question view that powers
    inline highlighting in the instructor review UI; ``itemIndex`` is a
    zero-based index into ``questions`` and ``None`` for quiz-wide warnings.
    """
    question_list = list(questions or [])
    errors = []
    warnings = []
    issues = []
    letter_counts = {}
    answerable = 0
    stem_positions = {}
    missing_topic = []

    def add_issue(severity, message, position=None, question=None):
        qid = question.get("id") if isinstance(question, dict) else None
        issues.append({
            "severity": severity,
            "itemIndex": position - 1 if position is not None else None,
            "questionId": str(qid) if qid is not None else None,
            "message": message,
        })

    def add_error(message, position=None, question=None):
        errors.append(message)
        add_issue("error", message, position, question)

    def add_warning(message, position=None, question=None):
        warnings.append(message)
        add_issue("warning", message, position, question)

    for position, question in enumerate(question_list, start=1):
        if not isinstance(question, dict):
            add_error(f"Item {position}: not a valid question object.", position)
            continue

        qtype = _canonical_question_type(question)
        stem = _clean(question.get("question"))
        options = question.get("options")
        options = [str(o) for o in options] if isinstance(options, list) else []
        correct = question.get("correctAnswer")

        if not stem:
            add_error(f"Item {position}: question text is empty.", position, question)

        topic = _clean(question.get("topicTag"))
        if not topic or topic.lower() == "general concepts":
            missing_topic.append(position)

        if qtype == "identification":
            if not _clean(correct):
                add_error(f"Item {position}: identification answer is missing.", position, question)
            if not stem:
                continue
            key = stem.lower()
            stem_positions.setdefault(key, []).append(position)
            continue

        if qtype == "true_false":
            if not options:
                options = ["True", "False"]
            idx = _true_false_index(correct)
            if idx is None:
                add_error(
                    f"Item {position}: True/False answer key is invalid.", position, question
                )
            else:
                answerable += 1
                letter_counts[idx] = letter_counts.get(idx, 0) + 1
        else:
            if len(options) < 2:
                add_error(
                    f"Item {position}: multiple-choice item needs at least two options.",
                    position,
                    question,
                )
            if any(not _clean(o) for o in options):
                add_error(
                    f"Item {position}: one or more answer options are empty.",
                    position,
                    question,
                )
            duplicates = _duplicate_options(options)
            if duplicates:
                add_error(
                    f"Item {position}: duplicate answer option(s): {', '.join(duplicates)}.",
                    position,
                    question,
                )
            if len(options) > 4:
                add_warning(
                    f"Item {position}: more than four options (LMS/Aiken may only take A-D).",
                    position,
                    question,
                )

            if isinstance(correct, list):
                if not correct:
                    add_error(
                        f"Item {position}: no correct answer selected.", position, question
                    )
                else:
                    indexes = [_answer_index(value, options) for value in correct]
                    if any(index is None for index in indexes):
                        add_error(
                            f"Item {position}: one or more correct answers are invalid.",
                            position,
                            question,
                        )
                # Multi-answer items are excluded from letter-distribution stats.
            else:
                idx = _answer_index(correct, options)
                if idx is None:
                    add_error(
                        f"Item {position}: correct answer is missing or invalid.",
                        position,
                        question,
                    )
                else:
                    answerable += 1
                    letter_counts[idx] = letter_counts.get(idx, 0) + 1

        if len(options) > 0:
            for option in options:
                if len(_clean(option)) > _MAX_OPTION_LENGTH:
                    add_warning(
                        f"Item {position}: an option is unusually long.",
                        position,
                        question,
                    )
                    break

        if stem:
            key = stem.lower()
            stem_positions.setdefault(key, []).append(position)

    repeated_groups = [positions for positions in stem_positions.values() if len(positions) > 1]
    if repeated_groups:
        warnings.append(
            f"{sum(len(positions) for positions in repeated_groups)} item(s) share a repeated question stem."
        )
        for positions in repeated_groups:
            for position in positions:
                add_issue(
                    "warning",
                    f"Item {position}: question stem is repeated in another item.",
                    position,
                    question_list[position - 1] if position - 1 < len(question_list) else None,
                )

    if missing_topic:
        preview = ", ".join(str(p) for p in missing_topic[:5])
        suffix = "…" if len(missing_topic) > 5 else ""
        warnings.append(
            f"Item(s) {preview}{suffix} have no specific topic tag; strong/weak analysis will be coarse."
        )
        for position in missing_topic:
            add_issue(
                "warning",
                f"Item {position}: no specific topic tag; strong/weak analysis will be coarse.",
                position,
                question_list[position - 1] if position - 1 < len(question_list) else None,
            )

    if answerable >= 4 and letter_counts:
        top_letter, top_count = max(
            ((letter, count) for letter, count in letter_counts.items()),
            key=lambda pair: pair[1],
        )
        if top_count / answerable >= 0.7:
            add_warning(
                "Answer key is heavily skewed toward one option "
                f"({top_count} of {answerable} items are option {chr(ord('A') + top_letter)})."
            )

    return {"errors": errors, "warnings": warnings, "issues": issues}
