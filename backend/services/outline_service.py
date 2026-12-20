"""Build and query the per-material topic taxonomy.

A material's outline is derived from its own structure (embedded PDF outline,
Word heading styles, slide titles, or heading-like text lines) and persisted as
hierarchical ``TopicModel`` rows. Quiz generation is then constrained to these
topics so per-topic mastery stays consistent across attempts.
"""

import datetime
import io
import json

from config import MAX_TOPIC_TEXT_CHARS
from db.session import _commit_or_warn
from extensions import db
from lib.ebook_outline import (
    flatten_pdf_outline,
    heading_candidates_from_text,
    normalize_topic_key,
    resolve_topic_name,
    split_text_by_headings,
    structure_from_headings,
)
from lib.id import generate_id
from models import MaterialModel, TopicModel

MAX_OUTLINE_TOPICS = 64


def _now():
    return datetime.datetime.now(datetime.timezone.utc).isoformat().replace("+00:00", "Z")


def _extract_headings_from_file(file_bytes, ext):
    """Structure headings from a document file, best-effort. Returns [] on failure."""
    ext = (ext or "").lower()
    if not file_bytes:
        return []
    try:
        if ext == "pdf":
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(file_bytes))
            return flatten_pdf_outline(reader.outline)
        if ext in ("docx", "doc"):
            from docx import Document
            doc = Document(io.BytesIO(file_bytes))
            headings = []
            for paragraph in doc.paragraphs:
                style = (getattr(getattr(paragraph, "style", None), "name", "") or "")
                text = (paragraph.text or "").strip()
                if not text:
                    continue
                lowered = style.lower()
                if lowered.startswith("heading"):
                    digits = "".join(ch for ch in style if ch.isdigit())
                    level = max(0, int(digits) - 1) if digits else 0
                    headings.append({"title": text, "level": level, "sourceRef": ""})
            return headings
        if ext == "pptx":
            from pptx import Presentation
            prs = Presentation(io.BytesIO(file_bytes))
            headings = []
            for slide in prs.slides:
                title = ""
                try:
                    if getattr(slide, "shapes", None) and slide.shapes.title is not None:
                        title = (slide.shapes.title.text or "").strip()
                except Exception:
                    title = ""
                if title:
                    headings.append({"title": title, "level": 0, "sourceRef": ""})
            return headings
        if ext in ("md", "txt", "html", "htm", "rtf", "log"):
            raw = file_bytes
            text = ""
            for enc in ("utf-8-sig", "utf-8", "latin-1"):
                try:
                    text = raw.decode(enc)
                    break
                except (UnicodeDecodeError, ValueError):
                    continue
            if not text:
                return []
            headings = []
            for line in text.splitlines():
                stripped = line.strip()
                if stripped.startswith("#"):
                    hashes = len(stripped) - len(stripped.lstrip("#"))
                    title = stripped.lstrip("#").strip()
                    if title:
                        headings.append({"title": title, "level": max(0, hashes - 1), "sourceRef": ""})
            return headings
    except Exception as e:
        print(f"[Outline] Heading extraction failed for .{ext}: {e}")
    return []


def build_material_outline(material, file_bytes=None, ext=None, use_ai=True, text_override=None):
    """(Re)build and persist the hierarchy of topics for one material.

    Order of sources: document structure -> heading-like text lines -> one AI
    outline call. Falls back to a single "General Concepts" node. ``text_override``
    lets the caller pass the full transient extract (a whole book) while the
    stored ``material.extracted_text`` stays a small preview. Returns the list of
    saved ``TopicModel`` rows. Never raises: a failure marks the material
    ``outline_status='failed'`` so upload/save keeps working.
    """
    if material is None:
        return []
    material_id = material.material_id
    try:
        TopicModel.query.filter_by(material_id=material.material_id).delete(synchronize_session=False)

        source_text = text_override if text_override is not None else (material.extracted_text or "")

        headings = _extract_headings_from_file(file_bytes, ext) if file_bytes else []
        if len(headings) < 2:
            text_headings = heading_candidates_from_text(source_text)
            if len(text_headings) > len(headings):
                headings = text_headings
        if len(headings) < 2 and use_ai and source_text.strip():
            # Imported lazily so tests without an AI key never touch the network.
            from groq_service import generate_outline_with_groq
            ai_headings = generate_outline_with_groq(source_text)
            if len(ai_headings) > len(headings):
                headings = ai_headings

        nodes = structure_from_headings(headings, max_topics=MAX_OUTLINE_TOPICS)
        if not nodes:
            nodes = [{
                "name": "General Concepts",
                "normalizedKey": "general concepts",
                "level": 0,
                "sourceRef": "",
                "parentIndex": None,
                "orderIndex": 0,
            }]

        # Slice the (possibly whole-book) text into per-chapter excerpts so the
        # full book is processable without ever persisting one giant TEXT value.
        names = [node["name"] for node in nodes]
        chunk_map = dict(split_text_by_headings(
            source_text, names, max_chars_per_chunk=MAX_TOPIC_TEXT_CHARS
        ))

        topic_id_by_index = {node["orderIndex"]: generate_id("top") for node in nodes}
        now = _now()
        created = []
        for node in nodes:
            parent_index = node.get("parentIndex")
            parent_id = topic_id_by_index.get(parent_index) if parent_index is not None else None
            row = TopicModel(
                topic_id=topic_id_by_index[node["orderIndex"]],
                material_id=material.material_id,
                subject_id=material.subject_id,
                parent_id=parent_id,
                name=node["name"],
                normalized_key=node["normalizedKey"] or normalize_topic_key(node["name"]),
                source_ref=node.get("sourceRef") or "",
                content_text=chunk_map.get(node["name"]),
                order_index=node.get("orderIndex") or 0,
                created_at=now,
            )
            db.session.add(row)
            created.append(row)

        material.outline_status = "ready"
        material.outline_summary = json.dumps([row.name for row in created])
        if not _commit_or_warn("material outline"):
            raise RuntimeError("outline commit failed")
        return created
    except Exception as e:
        db.session.rollback()
        print(f"[Outline] Outline build failed for {material_id}: {e}")
        try:
            # _commit_or_warn may have removed the failed session. Re-fetch the
            # row in the current session so the failure status is persisted
            # without depending on the caller's now-detached instance.
            fresh = db.session.get(MaterialModel, material_id)
            if fresh is not None:
                fresh.outline_status = "failed"
                _commit_or_warn("outline failure status")
        except Exception:
            db.session.rollback()
        return []


def get_material_topics(material_id):
    """Return the material's topic rows (ordered for display)."""
    if not material_id:
        return []
    return (
        TopicModel.query
        .filter_by(material_id=material_id)
        .order_by(TopicModel.order_index)
        .all()
    )


def material_topic_tree(material_id):
    """Nested topic tree for API responses: ``[{name, id, children: [...]}]``."""
    rows = get_material_topics(material_id)
    by_id = {}
    for row in rows:
        by_id[row.topic_id] = {
            "id": row.topic_id,
            "name": row.name,
            "normalizedKey": row.normalized_key,
            "parentId": row.parent_id,
            "orderIndex": row.order_index or 0,
            "children": [],
        }
    roots = []
    for row in rows:
        node = by_id[row.topic_id]
        parent = by_id.get(row.parent_id) if row.parent_id else None
        if parent is not None:
            parent["children"].append(node)
        else:
            roots.append(node)
    return roots


def material_topic_names(material_id):
    return [row.name for row in get_material_topics(material_id)]


def generation_topics(material_id):
    """Topic names used to constrain quiz generation.

    Prefers leaf (lesson/activity) topics; falls back to all nodes when every
    topic is a chapter or the tree is flat.
    """
    rows = get_material_topics(material_id)
    if not rows:
        return []
    parent_ids = {row.parent_id for row in rows if row.parent_id}
    leaves = [row.name for row in rows if row.topic_id not in parent_ids]
    return leaves or [row.name for row in rows]


def resolve_material_tag(material_id, raw_tag):
    """Map an AI tag onto the material's taxonomy, or return None when unresolved."""
    names = material_topic_names(material_id)
    return resolve_topic_name(raw_tag, names)


def chunks_for_material(material):
    """``[(topic_name, text)]`` chunks aligned to the material's topics.

    Prefers the per-topic excerpts saved during outline building (which cover a
    whole book); falls back to slicing the stored preview text.
    """
    if material is None:
        return []
    rows = get_material_topics(material.material_id)
    if rows and any(row.content_text for row in rows):
        return [(row.name, row.content_text) for row in rows if row.content_text]
    names = [row.name for row in rows]
    return split_text_by_headings(material.extracted_text or "", names)


def material_quiz_context(material_id, fallback_text=""):
    """Return ``(text_content, allowed_topics)`` for grounded quiz generation.

    Joins the material's per-chapter excerpts with explicit ``Topic:`` markers so
    the AI sees the taxonomy and grounds each item in the right chapter. When no
    outline exists, returns the caller's text and an empty topic list.
    """
    if not material_id:
        return fallback_text, []
    mat = db.session.get(MaterialModel, material_id)
    if mat is None:
        return fallback_text, []
    ensure_material_outline(mat, use_ai=False)
    names = generation_topics(material_id)
    chunks = chunks_for_material(mat)
    parts = []
    for name, text in chunks:
        if text and text.strip():
            parts.append(f"Topic: {name}\n{text.strip()}")
    if parts:
        return "\n\n".join(parts), names
    return (mat.extracted_text or fallback_text), names


def ensure_material_outline(material, file_bytes=None, ext=None, use_ai=True):
    """Build the outline once if the material has none yet."""
    if material is None:
        return get_material_topics(None)
    existing = get_material_topics(material.material_id)
    if existing:
        return existing
    return build_material_outline(material, file_bytes=file_bytes, ext=ext, use_ai=use_ai)
