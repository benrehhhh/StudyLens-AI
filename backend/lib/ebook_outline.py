"""Pure helpers for building a topic taxonomy from a learning material.

No database or Flask imports so these are unit-testable in isolation, mirroring
``lib/quiz.py``. The hierarchy is derived from the document's own structure
(embedded PDF outline, Word heading styles, slide titles) and falls back to
heading-like lines in the extracted text.
"""

import re

_HEADING_LABEL_RE = re.compile(
    r"^(chapter|lesson|unit|module|part|section|activity|topic)\s*\d+[\s:.\-\u2013\u2014]*",
    re.IGNORECASE,
)
_LEADING_NUMBER_RE = re.compile(r"^\d+(?:\.\d+)*[\s:.\-\u2013\u2014]+")

# Lines that are navigation/boilerplate, not topics.
_JUNK_HEADINGS = {
    "table of contents", "contents", "index", "preface", "foreword",
    "acknowledgements", "acknowledgments", "references", "bibliography",
    "appendix", "glossary", "about the author", "copyright", "dedication",
}


def clean_topic_name(name):
    """Return a human-readable topic name with chapter/lesson numbering removed."""
    text = re.sub(r"\s+", " ", str(name or "")).strip()
    text = _HEADING_LABEL_RE.sub("", text)
    text = _LEADING_NUMBER_RE.sub("", text)
    text = text.strip(" -:\u2013\u2014.\t")
    return text[:255]


def normalize_topic_key(name):
    """Canonical comparison key: lowercase alphanumeric words, single-spaced."""
    text = clean_topic_name(name).lower()
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def is_heading_like(line):
    """True when a plain-text line looks like a heading rather than body prose."""
    text = str(line or "").strip()
    if not text or len(text) > 120:
        return False
    if normalize_topic_key(text) in _JUNK_HEADINGS:
        return False
    words = text.split()
    if not (1 <= len(words) <= 9):
        return False
    # Prose sentences end with terminal punctuation; headings usually do not.
    if text.endswith((".", "?", "!", ";", ",")):
        return False
    return True


def heading_candidates_from_text(text, max_topics=32):
    """Heading-like lines from flat extracted text, used when no real TOC exists."""
    topics = []
    seen = set()
    for raw in (text or "").splitlines():
        line = raw.strip()
        if not is_heading_like(line):
            continue
        key = normalize_topic_key(line)
        if not key or key in seen:
            continue
        topics.append({"title": clean_topic_name(line), "level": 0, "sourceRef": ""})
        seen.add(key)
        if len(topics) >= max_topics:
            break
    return topics


def structure_from_headings(headings, max_topics=64):
    """Turn a flat heading list into hierarchy metadata.

    ``headings`` items are ``{"title", "level", "sourceRef"}``. Headings at the
    smallest level become top-level chapters; deeper headings become children of
    the nearest preceding shallower heading. Returns a flat list of nodes with
    ``parentIndex`` pointing into the same list (None for chapters).
    """
    cleaned = []
    for item in headings or []:
        title = clean_topic_name(item.get("title") or "")
        key = normalize_topic_key(title)
        if not key or key in _JUNK_HEADINGS:
            continue
        cleaned.append({
            "name": title,
            "normalizedKey": key,
            "level": int(item.get("level") or 0),
            "sourceRef": str(item.get("sourceRef") or ""),
        })
        if len(cleaned) >= max_topics:
            break

    if not cleaned:
        return []

    min_level = min(node["level"] for node in cleaned)
    nodes = []
    stack = []  # list of (level, index_in_nodes)
    seen_keys = set()
    for node in cleaned:
        if node["normalizedKey"] in seen_keys:
            continue
        seen_keys.add(node["normalizedKey"])

        while stack and stack[-1][0] >= node["level"]:
            stack.pop()
        parent_index = None
        if stack and node["level"] > min_level:
            parent_index = stack[-1][1]
        elif node["level"] == min_level:
            parent_index = None
        else:
            parent_index = stack[-1][1] if stack else None

        index = len(nodes)
        nodes.append({
            "name": node["name"],
            "normalizedKey": node["normalizedKey"],
            "level": node["level"],
            "sourceRef": node["sourceRef"],
            "parentIndex": parent_index,
            "orderIndex": index,
        })
        stack.append((node["level"], index))
    return nodes


def flatten_pdf_outline(outline):
    """Flatten pypdf's nested outline into ``[{title, level, sourceRef}]``."""
    flat = []

    def walk(items, level):
        for item in items:
            if isinstance(item, list):
                walk(item, level + 1)
                continue
            title = getattr(item, "title", None)
            if not title:
                continue
            page = None
            try:
                page = getattr(item, "page", None)
            except Exception:
                page = None
            page_no = ""
            try:
                if page is not None and getattr(page, "id", None):
                    page_no = f"page:{page.id}"
            except Exception:
                page_no = ""
            flat.append({"title": str(title), "level": level, "sourceRef": page_no})

    walk(outline or [], 0)
    return flat


def resolve_topic_name(raw_tag, allowed_names):
    """Map an AI-produced tag onto one of ``allowed_names`` (or return None).

    Resolution order: exact match, normalized-key match, then a conservative
    substring match. Returns the canonical allowed name so downstream analytics
    never split the same concept across spellings.
    """
    candidate = clean_topic_name(raw_tag)
    if not candidate:
        return None
    names = [n for n in (allowed_names or []) if n]
    if not names:
        return None
    if candidate in names:
        return candidate

    key = normalize_topic_key(candidate)
    if not key:
        return None
    for name in names:
        if normalize_topic_key(name) == key:
            return name

    # Substring only when unambiguous (avoids "Data" swallowing "Database").
    matches = [
        name for name in names
        if key and (key in normalize_topic_key(name) or normalize_topic_key(name) in key)
    ]
    if len(matches) == 1:
        return matches[0]
    return None


def split_text_by_headings(text, topic_names, max_chars_per_chunk=12000):
    """Split extracted text into ``[(topic_name, chunk_text)]`` at heading lines.

    Topics that never appear as a line fall back to evenly sized slices so every
    topic still gets grounded source text for quiz generation.
    """
    lines = (text or "").splitlines()
    names = [n for n in (topic_names or []) if n]
    if not names:
        trimmed = (text or "")[:max_chars_per_chunk]
        return [("General Concepts", trimmed)] if trimmed else []

    buckets = {name: [] for name in names}
    key_to_name = {normalize_topic_key(name): name for name in names}
    current = None
    preamble = []
    for line in lines:
        key = normalize_topic_key(line)
        if key in key_to_name:
            current = key_to_name[key]
            continue
        if current is None:
            preamble.append(line)
        else:
            buckets[current].append(line)

    chunks = []
    for name in names:
        chunk = "\n".join(buckets[name]).strip()
        if not chunk:
            continue
        chunks.append((name, chunk[:max_chars_per_chunk]))

    if not chunks:
        # No heading lines matched: distribute the text evenly across topics.
        body = "\n".join(lines).strip()
        if not body:
            return []
        size = max(1, len(body) // len(names))
        for i, name in enumerate(names):
            start = i * size
            end = len(body) if i == len(names) - 1 else (i + 1) * size
            piece = body[start:end].strip()
            if piece:
                chunks.append((name, piece[:max_chars_per_chunk]))
    return chunks
