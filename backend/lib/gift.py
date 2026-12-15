"""GIFT-format export for quizzes.

GIFT (General Import Format Technology) is a plain-text format understood
natively by Moodle and many other LMSs. Unlike Aiken (multiple-choice only),
GIFT supports multiple question types in a single file:

  - Multiple choice:
      ::question-1:: Which data structure uses FIFO order?
      {
      =Queue
      ~Stack
      ~Heap
      ~Tree
      }
  - True/False:
      ::question-2:: A stack follows LIFO order?
      {
      =TRUE
      }
  - Short Answer / Identification:
      ::question-3:: Name the algorithm that visits nodes level by level?
      {
      =BFS
      }

This module is pure (no database or Flask imports) so it can be unit-tested
directly.
"""

import re

from lib.quiz import _canonical_question_type, normalize_quiz_questions

_DEFAULT_GRADE = 1.0


def _escape_gift(text: str) -> str:
    """Escape GIFT special characters so they are treated as literal text."""
    t = str(text or "")
    # Escape backslash first so we don't double-escape other escapes.
    t = t.replace("\\", "\\\\")
    t = t.replace("{", "\\{")
    t = t.replace("}", "\\}")
    t = t.replace("~", "\\~")
    t = t.replace("=", "\\=")
    t = t.replace("#", "\\#")
    t = t.replace(":", "\\:")
    return t


def _one_line(text: str) -> str:
    """Collapse whitespace so the stem stays on a single logical line."""
    return " ".join(str(text or "").split())


def _multichoice_gift(position: int, question: dict) -> str:
    """Build a multi-line GIFT multiple-choice item."""
    stem = _one_line(question.get("question") or "")
    options = question.get("options") or []
    correct = question.get("correctAnswer")
    if isinstance(correct, list):
        correct = correct[0] if correct else None
    correct_idx = None
    if isinstance(correct, int) and not isinstance(correct, bool):
        correct_idx = correct if 0 <= correct < len(options) else None

    choice_lines = []
    for idx, opt in enumerate(options):
        marker = "=" if correct_idx is not None and idx == correct_idx else "~"
        choice_lines.append(f"{marker}{_escape_gift(opt)}")

    choices_block = "\n".join(choice_lines)
    return f"::question-{position}:: {stem}\n{{\n{choices_block}\n}}"


def _truefalse_gift(position: int, question: dict) -> str:
    """Build a multi-line GIFT true/false item."""
    stem = _one_line(question.get("question") or "")
    correct = question.get("correctAnswer")
    is_true = False
    if isinstance(correct, bool):
        is_true = correct
    elif isinstance(correct, int):
        is_true = correct == 0
    elif isinstance(correct, str):
        t = correct.strip().upper()
        is_true = t in ("0", "A", "TRUE")

    answer = "TRUE" if is_true else "FALSE"
    return f"::question-{position}:: {stem}\n{{\n={answer}\n}}"


def _shortanswer_gift(position: int, question: dict) -> str:
    """Build a multi-line GIFT short-answer item (identification / fill-in-the-blank)."""
    stem = _one_line(question.get("question") or "")
    correct = question.get("correctAnswer")
    answer_text = str(correct).strip() if correct is not None else ""
    return f"::question-{position}:: {stem}\n{{\n={_escape_gift(answer_text)}\n}}"


def quiz_to_gift(questions):
    """Converts quiz questions to multi-line GIFT text.

    Returns ``(gift_text, warnings)`` where ``warnings`` describes any items
    that could not be represented. ``gift_text`` is an empty string when
    nothing is exportable.

    Supports: multiple_choice, true_false, identification.
    """
    items = []
    warnings = []

    for position, question in enumerate(normalize_quiz_questions(questions), start=1):
        stem = _one_line(question.get("question"))
        qtype = _canonical_question_type(question)

        if not stem:
            warnings.append(f"Item {position} skipped: empty question text.")
            continue

        if qtype == "multiple_choice":
            items.append(_multichoice_gift(position, question))
        elif qtype == "true_false":
            items.append(_truefalse_gift(position, question))
        elif qtype == "identification":
            items.append(_shortanswer_gift(position, question))
        else:
            warnings.append(f"Item {position} skipped: unsupported question type '{qtype}'.")
            continue

    if not items:
        return "", warnings

    return "\n\n".join(items) + "\n", warnings
