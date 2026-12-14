"""Uploaded-file handling: text extraction and local-file cleanup."""

import io
import os
import re

from config import MAX_EXTRACT_PAGES, _UPLOADS_DIR
from groq_service import IMAGE_EXTENSIONS, describe_image_with_groq

def _clean_extracted_text(text):
    """Normalizes and trims extracted document text for AI consumption."""
    if not text:
        return ""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [ln.strip() for ln in text.split("\n")]
    lines = [ln for ln in lines if ln]
    text = "\n".join(lines)
    while "\n\n\n" in text:
        text = text.replace("\n\n\n", "\n\n")
    return text[:12000].strip()


_MAX_TOPIC_ITEMS = 40


def _clean_topic_list(items):
    """Trims, de-duplicates (case-insensitive) and caps a list of topic names."""
    cleaned = []
    seen = set()
    for item in items or []:
        name = " ".join(str(item or "").split()).strip(" .:-")
        if not name:
            continue
        key = name.casefold()
        if key in seen:
            continue
        seen.add(key)
        cleaned.append(name[:120])
        if len(cleaned) >= _MAX_TOPIC_ITEMS:
            break
    return cleaned


def normalize_topic_taxonomy(value):
    """Coerces a comma/newline string or list into a clean topic-name list."""
    if isinstance(value, str):
        parts = re.split(r"[,\n;]+", value)
    elif isinstance(value, (list, tuple, set)):
        parts = list(value)
    else:
        parts = []
    return _clean_topic_list(parts)


def merge_topic_taxonomy(*sources):
    """Merges multiple taxonomy sources in priority order (earlier wins)."""
    merged = []
    for source in sources:
        merged.extend(normalize_topic_taxonomy(source))
    return _clean_topic_list(merged)


def extract_topic_outline(file_bytes, ext):
    """Derives a lesson/topic list from a document's own structure.

    PDF bookmark outlines, DOCX headings, PPTX slide titles, and Markdown
    headings are used. Returns an empty list when the file has no outline; this
    is best-effort and never raises.
    """
    ext = (ext or "").lower()
    topics = []
    try:
        if ext == "pdf":
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(file_bytes))

            def walk(items):
                for item in items or []:
                    if isinstance(item, list):
                        walk(item)
                    else:
                        title = getattr(item, "title", None)
                        if title:
                            topics.append(title)

            try:
                walk(reader.outline)
            except Exception:
                pass
        elif ext in ("docx", "doc"):
            from docx import Document
            doc = Document(io.BytesIO(file_bytes))
            for para in doc.paragraphs:
                style = getattr(getattr(para, "style", None), "name", "") or ""
                if style.lower().startswith(("heading", "title")):
                    topics.append(para.text)
        elif ext == "pptx":
            from pptx import Presentation
            prs = Presentation(io.BytesIO(file_bytes))
            for slide in prs.slides:
                title_shape = getattr(slide.shapes, "title", None)
                if title_shape is not None and getattr(title_shape, "text", "").strip():
                    topics.append(title_shape.text)
        elif ext in ("md", "markdown", "txt"):
            for enc in ("utf-8-sig", "utf-8", "latin-1"):
                try:
                    text = file_bytes.decode(enc)
                    break
                except (UnicodeDecodeError, ValueError):
                    continue
            else:
                text = file_bytes.decode("utf-8", errors="ignore")
            for line in text.splitlines():
                stripped = line.strip()
                if stripped.startswith("#"):
                    topics.append(stripped.lstrip("#").strip())
    except Exception as e:
        print(f"[Upload] Topic outline extraction failed for .{ext}: {e}")
    return _clean_topic_list(topics)


def extract_text_with_quality(file_bytes, ext):
    """Extracts text and classifies whether the result was usable.

    ``quality`` is one of ``ok``, ``empty`` (nothing readable) or ``low_text``
    (an image produced only a scrap of text, usually blurry/low-resolution).
    This lets the UI tell the user to retake the photo instead of silently
    receiving empty content.
    """
    text = _extract_text_from_file(file_bytes, ext)
    ext = (ext or "").lower()
    if not text:
        return {
            "text": "",
            "quality": "empty",
            "message": "We couldn't read any text from this file. Try a sharper image or paste the text directly.",
        }
    if f".{ext}" in IMAGE_EXTENSIONS and len(text) < 40:
        return {
            "text": text,
            "quality": "low_text",
            "message": "Only a little text was readable. For clearer results, upload a sharper image or paste the text.",
        }
    return {"text": text, "quality": "ok", "message": ""}


def _delete_local_upload(file_url):
    """Best-effort removal of a locally stored upload when its record is deleted.

    Only ever touches files under the uploads root; the URL's basename is reused
    exactly as the file was stored (randomized server-side). Failures are logged
    but never allowed to break the delete request.
    """
    if not file_url or not str(file_url).startswith("/uploads/"):
        return
    name = os.path.basename(str(file_url).replace("\\", "/"))
    if name in ("", ".", ".."):
        return
    full = os.path.join(_UPLOADS_DIR, name)
    try:
        if os.path.realpath(full).startswith(os.path.realpath(_UPLOADS_DIR).rstrip("\\/") + os.sep) and os.path.isfile(full):
            os.remove(full)
    except Exception as e:
        print(f"[Storage] Could not remove local file {full}: {e}")


def _extract_text_from_file(file_bytes, ext):
    """Extracts readable text from an uploaded document (best-effort)."""
    ext = (ext or "").lower()
    try:
        if ext == "pdf":
            from pypdf import PdfReader
            reader = PdfReader(io.BytesIO(file_bytes))
            pages = []
            for page in reader.pages[:MAX_EXTRACT_PAGES]:
                try:
                    pages.append(page.extract_text() or "")
                except Exception:
                    continue
            return _clean_extracted_text("\n".join(pages))
        if ext in ("docx", "doc"):
            from docx import Document
            doc = Document(io.BytesIO(file_bytes))
            return _clean_extracted_text("\n".join(p.text for p in doc.paragraphs))
        if ext == "pptx":
            from pptx import Presentation
            prs = Presentation(io.BytesIO(file_bytes))
            lines = []
            for slide in prs.slides:
                for shape in slide.shapes:
                    if hasattr(shape, "text") and getattr(shape, "text", "").strip():
                        lines.append(shape.text)
            return _clean_extracted_text("\n".join(lines))
        if ext in ("txt", "md", "csv", "json", "rtf", "log", "html", "htm"):
            for enc in ("utf-8-sig", "utf-8", "latin-1"):
                try:
                    return _clean_extracted_text(file_bytes.decode(enc))
                except (UnicodeDecodeError, ValueError):
                    continue
            return _clean_extracted_text(file_bytes.decode("utf-8", errors="ignore"))
        if f".{ext}" in IMAGE_EXTENSIONS:
            import base64
            mime_map = {"jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png", "gif": "image/gif", "webp": "image/webp", "bmp": "image/bmp"}
            mime = mime_map.get(ext, f"image/{ext}")
            image_b64 = base64.b64encode(file_bytes).decode("ascii")
            vision_text = describe_image_with_groq(image_b64, mime)
            if vision_text:
                return _clean_extracted_text(vision_text)
            print(f"[Upload] Vision extraction returned no text for .{ext}; using fallback.")
    except Exception as e:
        print(f"[Upload] Text extraction failed for extension .{ext}: {e}")
    return ""
