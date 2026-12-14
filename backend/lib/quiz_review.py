"""Deterministic quality checks for AI-generated quizzes.

These checks back the instructor review gate. They are cheap, explainable, and
catch the failure modes a subject-matter expert should not have to hunt for:
missing/duplicate answer options, broken answer keys, duplicate items, and
answer-key distribution skew. They are intentionally heuristic: ``errors`` block
approval/publishing, ``warnings`` are advisory and can be acknowledged.

Pure module (no database/Flask imports) so it is unit-testable.
"""

import re

from lib.quiz import _answer_index, _canonical_question_type, _true_false_index

_MAX_OPTION_LENGTH = 300
_MAX_GROUNDING_WARNINGS = 5

_STOPWORDS = set(
    "about above after again against because before being below between both "
    "could does doing down during each from further have having into itself "
    "more most other over same should some such than that their them then "
    "there these they this those through under until very were what when where "
    "which while with would your which".split()
)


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


def _significant_tokens(text):
    """Lower-cased content words (length >= 5) used for grounding checks."""
    return {
        word for word in re.findall(r"[a-z][a-z0-9]{4,}", str(text or "").lower())
        if word not in _STOPWORDS
    }


def _answer_texts(question, qtype, options, correct):
    """Best-effort extraction of the correct answer's plain text for grounding."""
    if qtype == "true_false":
        return ""
    if isinstance(correct, list):
        texts = []
        for value in correct:
            idx = _answer_index(value, options)
            if idx is not None and 0 <= idx < len(options):
                texts.append(str(options[idx]))
        return " ".join(texts)
    if options:
        idx = _answer_index(correct, options)
        if idx is not None and 0 <= idx < len(options):
            return str(options[idx])
        return ""
    return str(correct or "")


def evaluate_quiz_quality(questions, topic_taxonomy=None, source_text=None):
    """Returns ``{"errors": [...], "warnings": [...]}`` for a question list.

    ``topic_taxonomy`` (optional) flags tags outside the agreed lesson/topic list.
    ``source_text`` (optional) enables an advisory groundedness check that warns
    when an item's answer shares little vocabulary with the source material, which
    is a cheap signal that the AI may have hallucinated it. Both checks are
    advisory-only and never block approval.
    """
    errors = []
    warnings = []
    letter_counts = {}
    answerable = 0
    stem_counts = {}
    missing_topic = []
    out_of_taxonomy = []
    ungrounded = []

    taxonomy = {}
    for entry in topic_taxonomy or []:
        name = _clean(entry)
        if name:
            taxonomy[name.casefold()] = name
    source_tokens = _significant_tokens(source_text) if source_text else set()

    for position, question in enumerate(questions or [], start=1):
        if not isinstance(question, dict):
            errors.append(f"Item {position}: not a valid question object.")
            continue

        qtype = _canonical_question_type(question)
        stem = _clean(question.get("question"))
        options = question.get("options")
        options = [str(o) for o in options] if isinstance(options, list) else []
        correct = question.get("correctAnswer")

        if not stem:
            errors.append(f"Item {position}: question text is empty.")

        topic = _clean(question.get("topicTag"))
        if not topic or topic.lower() == "general concepts":
            missing_topic.append(position)
        elif taxonomy and topic.casefold() not in taxonomy:
            out_of_taxonomy.append((position, topic))

        if qtype == "identification":
            if not _clean(correct):
                errors.append(f"Item {position}: identification answer is missing.")
            if not stem:
                continue
            key = stem.lower()
            stem_counts[key] = stem_counts.get(key, 0) + 1
            continue

        if qtype == "true_false":
            if not options:
                options = ["True", "False"]
            idx = _true_false_index(correct)
            if idx is None:
                errors.append(f"Item {position}: True/False answer key is invalid.")
            else:
                answerable += 1
                letter_counts[idx] = letter_counts.get(idx, 0) + 1
        else:
            if len(options) < 2:
                errors.append(f"Item {position}: multiple-choice item needs at least two options.")
            if any(not _clean(o) for o in options):
                errors.append(f"Item {position}: one or more answer options are empty.")
            duplicates = _duplicate_options(options)
            if duplicates:
                errors.append(
                    f"Item {position}: duplicate answer option(s): {', '.join(duplicates)}."
                )
            if len(options) > 4:
                warnings.append(f"Item {position}: more than four options (LMS/Aiken may only take A-D).")

            if isinstance(correct, list):
                if not correct:
                    errors.append(f"Item {position}: no correct answer selected.")
                else:
                    indexes = [_answer_index(value, options) for value in correct]
                    if any(index is None for index in indexes):
                        errors.append(f"Item {position}: one or more correct answers are invalid.")
                # Multi-answer items are excluded from letter-distribution stats.
            else:
                idx = _answer_index(correct, options)
                if idx is None:
                    errors.append(f"Item {position}: correct answer is missing or invalid.")
                else:
                    answerable += 1
                    letter_counts[idx] = letter_counts.get(idx, 0) + 1

        if len(options) > 0:
            for option in options:
                if len(_clean(option)) > _MAX_OPTION_LENGTH:
                    warnings.append(f"Item {position}: an option is unusually long.")
                    break

        if source_tokens:
            answer_text = _answer_texts(question, qtype, options, correct)
            answer_tokens = _significant_tokens(answer_text)
            if len(answer_tokens) >= 2:
                overlap = len(answer_tokens & source_tokens) / len(answer_tokens)
                if overlap < 0.34:
                    ungrounded.append((position, round(overlap * 100)))

        if stem:
            key = stem.lower()
            stem_counts[key] = stem_counts.get(key, 0) + 1

    repeated = [count for count in stem_counts.values() if count > 1]
    if repeated:
        warnings.append(
            f"{sum(repeated)} item(s) share a repeated question stem."
        )

    if missing_topic:
        preview = ", ".join(str(p) for p in missing_topic[:5])
        suffix = "…" if len(missing_topic) > 5 else ""
        warnings.append(
            f"Item(s) {preview}{suffix} have no specific topic tag; strong/weak analysis will be coarse."
        )

    if out_of_taxonomy:
        preview = ", ".join(f"item {pos} ('{tag}')" for pos, tag in out_of_taxonomy[:5])
        suffix = "…" if len(out_of_taxonomy) > 5 else ""
        warnings.append(
            f"{preview}{suffix} use a topic outside the lesson/topic list; "
            "re-tag them so strong/weak analysis stays syllabus-aligned."
        )

    for position, overlap in ungrounded[:_MAX_GROUNDING_WARNINGS]:
        warnings.append(
            f"Item {position}: answer shares little wording with the source material "
            f"({overlap}% overlap) — verify it is supported by the notes."
        )

    if answerable >= 4 and letter_counts:
        top_letter, top_count = max(
            ((letter, count) for letter, count in letter_counts.items()),
            key=lambda pair: pair[1],
        )
        if top_count / answerable >= 0.7:
            warnings.append(
                "Answer key is heavily skewed toward one option "
                f"({top_count} of {answerable} items are option {chr(ord('A') + top_letter)})."
            )

    return {"errors": errors, "warnings": warnings}
