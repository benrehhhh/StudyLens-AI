"""Aiken-format export for quizzes.

Aiken is a plain-text multiple-choice format understood natively by Moodle and
many other LMS importers. One item is::

    Question stem
    A) First option
    B) Second option
    C) Third option
    D) Fourth option
    ANSWER: B

    (blank line between items)

Only single-answer multiple-choice items can be represented. True/False items
are emitted as a two-option item (A) True / B) False). Identification and
multi-answer items cannot be represented and are skipped with a warning so the
caller can tell the user what was left out.

This module is pure (no database or Flask imports) so it can be unit-tested
directly.
"""

from lib.quiz import normalize_quiz_questions

_MAX_OPTIONS = 26  # Aiken letters run A-Z


def _letter(index):
    """Returns the Aiken option letter for a zero-based index, or None."""
    if not isinstance(index, int) or isinstance(index, bool):
        return None
    if 0 <= index < _MAX_OPTIONS:
        return chr(ord("A") + index)
    return None


def _one_line(text):
    """Collapses whitespace/newlines so the stem stays on a single Aiken line."""
    return " ".join(str(text or "").split())


def quiz_to_aiken(questions):
    """Converts quiz questions to Aiken text.

    Returns ``(text, warnings)`` where ``warnings`` is a list of human-readable
    strings describing items that could not be represented. ``text`` is an empty
    string when nothing is exportable.
    """
    blocks = []
    warnings = []

    for position, question in enumerate(normalize_quiz_questions(questions), start=1):
        stem = _one_line(question.get("question"))
        qtype = question.get("type") or "multiple_choice"

        if not stem:
            warnings.append(f"Item {position} skipped: empty question text.")
            continue

        if qtype == "identification":
            warnings.append(
                f"Item {position} skipped: Aiken supports single-answer multiple choice only."
            )
            continue

        if qtype == "true_false":
            options = ["True", "False"]
            correct = question.get("correctAnswer")
            if correct not in (0, 1) or isinstance(correct, bool):
                warnings.append(f"Item {position} skipped: invalid True/False answer key.")
                continue
        else:
            options = question.get("options") or []
            correct = question.get("correctAnswer")

            if isinstance(correct, list):
                warnings.append(
                    f"Item {position} skipped: Aiken cannot represent multiple correct answers."
                )
                continue
            if not isinstance(options, list) or len(options) < 2:
                warnings.append(f"Item {position} skipped: fewer than two answer options.")
                continue
            if len(options) > _MAX_OPTIONS:
                warnings.append(
                    f"Item {position} skipped: more than {_MAX_OPTIONS} answer options."
                )
                continue
            if not isinstance(correct, int) or isinstance(correct, bool) or not (0 <= correct < len(options)):
                warnings.append(f"Item {position} skipped: invalid answer key.")
                continue

        answer_letter = _letter(correct)
        if answer_letter is None:
            warnings.append(f"Item {position} skipped: answer index out of range.")
            continue

        lines = [stem]
        for idx, option in enumerate(options):
            lines.append(f"{_letter(idx)}) {_one_line(option)}")
        lines.append(f"ANSWER: {answer_letter}")
        blocks.append("\n".join(lines))

    text = "\n\n".join(blocks)
    if text:
        text += "\n"
    return text, warnings
