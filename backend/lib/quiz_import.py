"""Quiz file import parsers for Aiken, GIFT, and CSV formats.

Each parser returns ``(questions, warnings)`` where ``questions`` is a list of
canonical question dicts (ready for ``normalize_question_shape``) and
``warnings`` describes lines that could not be parsed.

All parsers are pure: no database, Flask, or filesystem imports.
"""

import csv
import io
import re

from lib.quiz import _canonical_question_type, _true_false_index, _answer_index

_MAX_QUESTIONS = 50


def _blank_stem_warning(position: int) -> str:
    return f"Item {position} skipped: empty question text."


def _make_question(
    position: int,
    question_text: str,
    qtype: str,
    options: list,
    correct_answer,
    topic_tag: str = "Core Concepts",
) -> dict:
    """Build a canonical question dict for the given type."""
    if qtype == "true_false":
        return {
            "id": f"q-import-{position}",
            "type": "true_false",
            "question": question_text.strip(),
            "options": ["True", "False"],
            "correctAnswer": 0 if str(correct_answer).strip().upper() in ("TRUE", "0", "A") else 1,
            "topicTag": topic_tag,
        }
    if qtype == "identification":
        return {
            "id": f"q-import-{position}",
            "type": "identification",
            "question": question_text.strip(),
            "options": [],
            "correctAnswer": str(correct_answer).strip(),
            "topicTag": topic_tag,
        }
    # multiple_choice
    correct_idx = 0
    if isinstance(correct_answer, int):
        correct_idx = correct_answer if 0 <= correct_answer < len(options) else 0
    elif isinstance(correct_answer, str):
        idx = _answer_index(correct_answer, options)
        correct_idx = idx if idx is not None else 0
    return {
        "id": f"q-import-{position}",
        "type": "multiple_choice",
        "question": question_text.strip(),
        "options": [str(o).strip() for o in options if str(o).strip()],
        "correctAnswer": correct_idx,
        "topicTag": topic_tag,
    }


# ---------------------------------------------------------------------------
# Aiken format
# ---------------------------------------------------------------------------

_AIKEN_ANSWER_RE = re.compile(r"^ANSWER:\s*([A-Z])$", re.IGNORECASE)
_AIKEN_OPTION_RE = re.compile(r"^([A-Z])\)\s*(.*)$", re.IGNORECASE)


def parse_aiken(text: str):
    """Parse Aiken plain-text into (questions, warnings).

    Expected layout per item::

        Question stem text?
        A) First option
        B) Second option
        C) Third option
        D) Fourth option
        ANSWER: B

    True/False is emitted as a two-option item (A) True / B) False).
    Identification is NOT supported by Aiken and is skipped.
    """
    questions = []
    warnings = []

    # Split into non-empty lines, preserve order.
    raw_lines = [ln.rstrip() for ln in text.splitlines()]
    lines = [ln for ln in raw_lines if ln.strip()]

    position = 0
    i = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line:
            i += 1
            continue

        # The first non-option, non-ANSWER line is the question stem.
        stem = line
        i += 1

        # Collect options until we hit ANSWER: or another stem-like line.
        options = []
        answer_letter = None
        while i < len(lines):
            m_opt = _AIKEN_OPTION_RE.match(lines[i])
            if m_opt:
                options.append(m_opt.group(2).strip())
                i += 1
                continue
            m_ans = _AIKEN_ANSWER_RE.match(lines[i])
            if m_ans:
                answer_letter = m_ans.group(1).upper()
                i += 1
                break
            # No option/answer marker: treat as next question's stem (no answer).
            break

        position += 1
        if not stem.strip():
            warnings.append(_blank_stem_warning(position))
            continue

        if not options:
            warnings.append(f"Item {position} skipped: no answer options found.")
            continue
        if answer_letter is None:
            warnings.append(f"Item {position} skipped: missing ANSWER: line.")
            continue

        # Map letter to 0-based index.
        letter_index = ord(answer_letter) - ord("A")
        if not (0 <= letter_index < len(options)):
            warnings.append(f"Item {position} skipped: answer letter out of range.")
            continue

        # True/False detection: two options that are exactly True/False.
        norm = {str(o).strip().lower() for o in options}
        if len(options) == 2 and norm == {"true", "false"}:
            qtype = "true_false"
            correct_idx = 0 if answer_letter == "A" else 1
        else:
            qtype = "multiple_choice"
            correct_idx = letter_index

        questions.append(
            _make_question(position, stem, qtype, options, correct_idx)
        )

        if len(questions) >= _MAX_QUESTIONS:
            break

    return questions, warnings


# ---------------------------------------------------------------------------
# GIFT format (multi-line)
# ---------------------------------------------------------------------------

_GIFT_TITLE_RE = re.compile(r"^::(.+?)::\s*(.*)$")
_GIFT_OPEN_BRACE_RE = re.compile(r"^\{\s*$")
_GIFT_CLOSE_BRACE_RE = re.compile(r"^\}\s*$")
_GIFT_ANSWER_RE = re.compile(r"^([=~%])\s*(.*)$")


def parse_gift(text: str):
    """Parse GIFT plain-text into (questions, warnings).

    Expected layout per item::

        ::question-1:: Which data structure uses FIFO order?
        {
        =Queue
        ~Stack
        ~Heap
        ~Tree
        }

    Supports multiple_choice, true_false, and identification (shortanswer).
    """
    questions = []
    warnings = []

    raw_lines = [ln.rstrip() for ln in text.splitlines()]
    lines = [ln for ln in raw_lines if ln.strip()]

    position = 0
    i = 0
    while i < len(lines):
        line = lines[i]
        m_title = _GIFT_TITLE_RE.match(line)
        if not m_title:
            # Not a GIFT item header; skip.
            i += 1
            continue

        title = m_title.group(1).strip()
        stem = m_title.group(2).strip()
        i += 1

        # Skip blank lines until opening brace.
        while i < len(lines) and not _GIFT_OPEN_BRACE_RE.match(lines[i]):
            i += 1
        if i >= len(lines):
            warnings.append(f"Item '{title}' skipped: missing opening brace.")
            break
        i += 1  # skip opening brace

        # Collect answers until closing brace.
        answers = []
        while i < len(lines) and not _GIFT_CLOSE_BRACE_RE.match(lines[i]):
            m_ans = _GIFT_ANSWER_RE.match(lines[i])
            if m_ans:
                marker = m_ans.group(1)
                answer_text = m_ans.group(2).strip()
                answers.append((marker, answer_text))
            i += 1
        # Skip closing brace.
        if i < len(lines):
            i += 1

        position += 1
        if not stem:
            warnings.append(_blank_stem_warning(position))
            continue
        if not answers:
            warnings.append(f"Item {position} ('{title}') skipped: no answers.")
            continue

        # Classify by markers.
        correct_answers = [a for marker, a in answers if marker == "="]
        wrong_answers = [a for marker, a in answers if marker == "~"]

        # True/False: exactly two answers, one TRUE one FALSE.
        if len(answers) == 2:
            upper_set = {a.upper() for _, a in answers}
            if upper_set == {"TRUE", "FALSE"}:
                qtype = "true_false"
                correct_idx = 0 if correct_answers and correct_answers[0].upper() == "TRUE" else 1
                options = ["True", "False"]
                questions.append(
                    _make_question(position, stem, qtype, options, correct_idx)
                )
                if len(questions) >= _MAX_QUESTIONS:
                    break
                continue

        # Identification: single answer, no wrong options.
        # But a single =TRUE or =FALSE is True/False, not identification.
        if len(answers) == 1 and answers[0][0] == "=" and not wrong_answers:
            single = answers[0][1].strip().upper()
            if single in ("TRUE", "FALSE"):
                qtype = "true_false"
                correct_idx = 0 if single == "TRUE" else 1
                options = ["True", "False"]
                questions.append(
                    _make_question(position, stem, qtype, options, correct_idx)
                )
                if len(questions) >= _MAX_QUESTIONS:
                    break
                continue
            qtype = "identification"
            questions.append(
                _make_question(position, stem, qtype, [], correct_answers[0])
            )
            if len(questions) >= _MAX_QUESTIONS:
                break
            continue

        # Multiple choice.
        options = [a for _, a in answers]
        correct_idx = 0
        if correct_answers:
            first_correct = correct_answers[0]
            if first_correct in options:
                correct_idx = options.index(first_correct)
        qtype = "multiple_choice"
        questions.append(
            _make_question(position, stem, qtype, options, correct_idx)
        )

        if len(questions) >= _MAX_QUESTIONS:
            break

    return questions, warnings


# ---------------------------------------------------------------------------
# CSV format
# ---------------------------------------------------------------------------

_CSV_REQUIRED_COLUMNS = {"question"}


def parse_csv(text: str):
    """Parse CSV into (questions, warnings).

    Expected columns::

        question,type,option_a,option_b,option_c,option_d,correct_answer

    ``type`` is one of: multiple_choice, true_false, identification.
    ``correct_answer`` is the option text (for MC/TF) or the exact answer text
    (for identification), or a 0-based option index.
    """
    questions = []
    warnings = []

    reader = csv.DictReader(io.StringIO(text))
    if not reader.fieldnames:
        warnings.append("CSV skipped: no header row found.")
        return questions, warnings

    fieldset = set(reader.fieldnames)
    if "question" not in fieldset:
        warnings.append("CSV skipped: missing required 'question' column.")
        return questions, []

    position = 0
    for row in reader:
        position += 1
        question_text = (row.get("question") or "").strip()
        if not question_text:
            warnings.append(_blank_stem_warning(position))
            continue

        qtype_raw = (row.get("type") or "multiple_choice").strip().lower()
        qtype = _canonical_question_type({"type": qtype_raw})

        correct_raw = (row.get("correct_answer") or "").strip()
        options = []
        if qtype == "multiple_choice":
            for col in ("option_a", "option_b", "option_c", "option_d"):
                val = (row.get(col) or "").strip()
                if val:
                    options.append(val)
        elif qtype == "true_false":
            options = ["True", "False"]

        try:
            questions.append(
                _make_question(position, question_text, qtype, options, correct_raw)
            )
        except Exception as exc:  # noqa: BLE001
            warnings.append(f"Item {position} skipped: {exc}")
            continue

        if len(questions) >= _MAX_QUESTIONS:
            break

    return questions, warnings


# ---------------------------------------------------------------------------
# Dispatcher
# ---------------------------------------------------------------------------


def parse_quiz_file(filename: str, content: str):
    """Dispatch to the right parser based on file extension.

    Returns ``(questions, warnings, format_used)`` where ``format_used`` is one
    of ``"aiken"``, ``"gift"``, ``"csv"``, or ``None`` when unrecognized.
    """
    ext = filename.rsplit(".", 1)[-1].lower() if "." in filename else ""

    if ext == "gift":
        questions, warnings = parse_gift(content)
        return questions, warnings, "gift"

    if ext == "csv":
        questions, warnings = parse_csv(content)
        return questions, warnings, "csv"

    if ext == "txt":
        # Try Aiken first, then GIFT.
        aiken_q, aiken_w = parse_aiken(content)
        if aiken_q:
            return aiken_q, aiken_w, "aiken"
        gift_q, gift_w = parse_gift(content)
        if gift_q:
            return gift_q, gift_w, "gift"
        # Neither produced questions; return Aiken warnings (most likely format).
        return [], aiken_w or gift_w, None

    return [], [f"Unsupported file extension: .{ext or 'none'}"], None
