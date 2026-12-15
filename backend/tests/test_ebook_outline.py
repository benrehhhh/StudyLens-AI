"""Unit tests for pure e-book outline helpers (no database required)."""

from lib.ebook_outline import (
    clean_topic_name,
    flatten_pdf_outline,
    heading_candidates_from_text,
    is_heading_like,
    normalize_topic_key,
    resolve_topic_name,
    split_text_by_headings,
    structure_from_headings,
)


def test_clean_topic_name_strips_numbering():
    assert clean_topic_name("Chapter 1: The Cell Cycle") == "The Cell Cycle"
    assert clean_topic_name("1.2.3 Mitosis") == "Mitosis"
    assert clean_topic_name("  Lesson 5 - Photosynthesis  ") == "Photosynthesis"
    assert clean_topic_name(None) == ""


def test_normalize_topic_key_canonicalizes():
    assert normalize_topic_key("The Cell Cycle") == "the cell cycle"
    assert normalize_topic_key("  The   Cell---Cycle! ") == "the cell cycle"
    assert normalize_topic_key(None) == ""


def test_is_heading_like_detects_headings():
    assert is_heading_like("Chapter 1 Introduction") is True
    assert is_heading_like("Lesson 3: Mitosis") is True
    assert is_heading_like("This is a full sentence of prose.") is False
    assert is_heading_like("") is False
    assert is_heading_like("Table of Contents") is False
    assert is_heading_like("x" * 130) is False


def test_heading_candidates_from_text_caps_and_dedups():
    text = "\n".join([
        "Chapter 1 The Cell",
        "This is normal prose.",
        "Chapter 1 The Cell",
        "Lesson 2 Mitosis",
    ])
    topics = heading_candidates_from_text(text, max_topics=2)
    assert len(topics) == 2
    assert topics[0]["title"] == "The Cell"
    assert topics[1]["title"] == "Mitosis"


def test_structure_from_headings_builds_hierarchy():
    headings = [
        {"title": "Chapter 1 The Cell", "level": 0, "sourceRef": ""},
        {"title": "Lesson 2 Mitosis", "level": 1, "sourceRef": ""},
        {"title": "Lesson 3 Meiosis", "level": 1, "sourceRef": ""},
        {"title": "Chapter 2 Genetics", "level": 0, "sourceRef": ""},
    ]
    nodes = structure_from_headings(headings)
    assert len(nodes) == 4
    chapters = [n for n in nodes if n["parentIndex"] is None]
    assert len(chapters) == 2
    lessons = [n for n in nodes if n["parentIndex"] is not None]
    assert len(lessons) == 2


def test_flatten_pdf_outline_flattens_nested():
    # pypdf nested outlines are plain lists whose leaf items expose .title.
    class Dest:
        def __init__(self, title):
            self.title = title

    outline = [Dest("Chapter 1"), [Dest("Lesson A"), Dest("Lesson B")], Dest("Chapter 2")]
    flat = flatten_pdf_outline(outline)
    titles = [item["title"] for item in flat]
    assert titles == ["Chapter 1", "Lesson A", "Lesson B", "Chapter 2"]
    assert flat[0]["level"] == 0
    assert flat[1]["level"] == 1


def test_resolve_topic_name_exact_and_normalized():
    names = ["The Cell Cycle", "Mitosis and Meiosis", "Genetics"]
    assert resolve_topic_name("The Cell Cycle", names) == "The Cell Cycle"
    assert resolve_topic_name("the  cell   cycle", names) == "The Cell Cycle"
    assert resolve_topic_name("cell cycle", names) == "The Cell Cycle"


def test_resolve_topic_name_returns_none_when_ambiguous_or_missing():
    names = ["Data Structures", "Database Systems"]
    assert resolve_topic_name("Data", names) is None  # ambiguous substring
    assert resolve_topic_name("Quantum Physics", names) is None
    assert resolve_topic_name("", names) is None


def test_split_text_by_headings_matches_heading_lines():
    text = "\n".join([
        "Chapter 1 The Cell",
        "some body text about cells",
        "Chapter 2 Genetics",
        "more body text about genes",
    ])
    chunks = split_text_by_headings(text, ["Chapter 1 The Cell", "Chapter 2 Genetics"])
    assert dict(chunks)["Chapter 1 The Cell"] == "some body text about cells"
    assert dict(chunks)["Chapter 2 Genetics"] == "more body text about genes"


def test_split_text_by_headings_even_fallback_when_no_heading_matches():
    text = "alpha beta gamma delta epsilon zeta eta theta iota kappa"
    chunks = split_text_by_headings(text, ["Topic A", "Topic B"])
    names = [name for name, _ in chunks]
    assert names == ["Topic A", "Topic B"]


def test_split_text_by_headings_empty_text():
    assert split_text_by_headings("", ["Topic A"]) == []
