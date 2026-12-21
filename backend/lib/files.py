"""Uploaded-file handling: text extraction and local-file cleanup."""

import base64
import io
import json
import os
from concurrent.futures import ThreadPoolExecutor, as_completed

from config import MAX_EXTRACT_PAGES, _UPLOADS_DIR
from groq_service import IMAGE_EXTENSIONS, describe_image_with_groq

# Optional OCR/vision stack (OpenCV + Tesseract engine + pytesseract + Pillow).
# Imported lazily at module load so the backend starts fine even when these are
# not installed; callers degrade gracefully to vision-only extraction.
try:
    import cv2  # type: ignore
except Exception:  # pragma: no cover - environment-dependent
    cv2 = None

try:
    import numpy as np  # type: ignore
except Exception:  # pragma: no cover - environment-dependent
    np = None

try:
    import pytesseract  # type: ignore
except Exception:  # pragma: no cover - environment-dependent
    pytesseract = None

try:
    from PIL import Image, ImageEnhance, ImageFilter  # type: ignore
except Exception:  # pragma: no cover - environment-dependent
    Image = None
    ImageEnhance = None
    ImageFilter = None

# Confidence threshold below which extracted text is flagged for manual review.
LOW_CONFIDENCE_THRESHOLD = 0.55
# Tesseract word-confidence below which a region is treated as likely handwriting.
HANDWRITING_CONFIDENCE_THRESHOLD = 0.45


def _clean_extracted_text(text, max_chars=12000):
    """Normalizes and trims extracted document text for AI consumption.

    ``max_chars=None`` keeps the full normalized text (used transiently to slice
    a large book into per-chapter topic excerpts); the stored column stays
    capped so it fits a MySQL ``TEXT`` column.
    """
    if not text:
        return ""
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [ln.strip() for ln in text.split("\n")]
    lines = [ln for ln in lines if ln]
    text = "\n".join(lines)
    while "\n\n\n" in text:
        text = text.replace("\n\n\n", "\n\n")
    text = text.strip()
    return text[:max_chars].strip() if max_chars else text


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


# ---------------------------------------------------------------------------
# Image preprocessing (OpenCV)
# ---------------------------------------------------------------------------

def _preprocess_image(file_bytes, ext):
    """Cleans an uploaded image for better text recognition.

    Steps (each optional and degraded gracefully when OpenCV is unavailable):
      * decode to OpenCV BGR array
      * grayscale
      * denoise (fastNlMeansDenoising)
      * adaptive threshold / Otsu binarization (lifts low-contrast blur)
      * deskew via minimum-area rectangle of text pixels
      * upscale small images (>= 1200 px on longest side) for OCR/vision

    Returns ``(cleaned_bytes, steps_applied)`` where ``cleaned_bytes`` is PNG
    bytes of the cleaned image and ``steps_applied`` is a list of step names.
    Falls back to the original bytes if OpenCV/NumPy/Pillow are unavailable or
    any step fails.
    """
    steps = []
    if cv2 is None or np is None or Image is None:
        return file_bytes, steps

    try:
        image = Image.open(io.BytesIO(file_bytes))
        if image.mode != "RGB":
            image = image.convert("RGB")
        arr = np.array(image)
        bgr = cv2.cvtColor(arr, cv2.COLOR_RGB2BGR)

        # Grayscale
        gray = cv2.cvtColor(bgr, cv2.COLOR_BGR2GRAY)
        steps.append("grayscale")

        # Denoise
        gray = cv2.fastNlMeansDenoising(gray, None, h=10, templateWindowSize=7, searchWindowSize=21)
        steps.append("denoise")

        # Adaptive threshold -> Otsu binarization (handles blurry / low-contrast)
        binary = cv2.adaptiveThreshold(
            gray, 255, cv2.ADAPTIVE_THRESH_GAUSSIAN_C, cv2.THRESH_BINARY, 35, 11
        )
        otsu = cv2.threshold(gray, 0, 255, cv2.THRESH_BINARY + cv2.THRESH_OTSU)[1]
        # Combine: use Otsu where it is cleaner, adaptive elsewhere
        combined = cv2.bitwise_or(binary, otsu)
        steps.append("binarize")

        # Deskew: estimate skew angle from text-line pixels
        coords = np.column_stack(np.where(combined > 0))
        if coords.size > 0:
            angle = cv2.minAreaRect(coords)[-1]
            if angle < -45:
                angle = -(90 + angle)
            else:
                angle = -angle
            if abs(angle) > 0.5:
                (h, w) = combined.shape[:2]
                center = (w // 2, h // 2)
                M = cv2.getRotationMatrix2D(center, angle, 1.0)
                combined = cv2.warpAffine(
                    combined, M, (w, h),
                    flags=cv2.INTER_CUBIC,
                    borderMode=cv2.BORDER_REPLICATE,
                )
                steps.append(f"deskew:{angle:.1f}")

        # Upscale small images so vision/OCR have enough detail
        h, w = combined.shape[:2]
        longest = max(h, w)
        if longest < 1200:
            scale = 1200.0 / longest
            combined = cv2.resize(
                combined, None, fx=scale, fy=scale, interpolation=cv2.INTER_CUBIC
            )
            steps.append(f"upscale:{scale:.2f}")

        # Encode back to PNG bytes
        ok, buf = cv2.imencode(".png", combined)
        if ok:
            return buf.tobytes(), steps
    except Exception as e:
        print(f"[Image] Preprocessing failed, using raw image: {e}")

    return file_bytes, steps


# ---------------------------------------------------------------------------
# Recognition: Groq vision + Tesseract OCR (run in parallel)
# ---------------------------------------------------------------------------

def _vision_extract(image_bytes, mime):
    """Extract text via Groq vision model.

    Returns ``(text, confidence, raw_text)``. Groq does not return a native
    confidence, so a heuristic is used: length-based, floored at 0.0.
    """
    try:
        b64 = base64.b64encode(image_bytes).decode("ascii")
        text = describe_image_with_groq(b64, mime)
        if not text:
            return "", 0.0, ""
        cleaned = _clean_extracted_text(text)
        # Heuristic confidence: substantial coherent text => higher confidence.
        length = len(cleaned)
        if length >= 200:
            confidence = 0.8
        elif length >= 80:
            confidence = 0.6
        elif length >= 20:
            confidence = 0.4
        else:
            confidence = 0.1
        return cleaned, confidence, text
    except Exception as e:
        print(f"[Vision] Extraction failed: {e}")
        return "", 0.0, ""


def _ocr_extract(image_bytes):
    """Extract text via Tesseract OCR with document and sparse-text PSM modes.

    Returns ``(text, confidence, handwriting_detected, raw_text)``.
    Confidence is the mean of per-word confidences from Tesseract.
    Handwriting is flagged when mean word confidence is low.
    """
    if pytesseract is None or Image is None:
        return "", 0.0, False, ""

    try:
        image = Image.open(io.BytesIO(image_bytes))
        if image.mode != "RGB":
            image = image.convert("RGB")

        # Try document block mode first (best for typed pages).
        configs = ["--psm 6", "--psm 11"]  # 11 = sparse text (handwriting-friendly)
        best_text = ""
        best_conf = 0.0
        all_word_confs = []

        for config in configs:
            try:
                data = pytesseract.image_to_data(image, config=config, output_type=pytesseract.Output.DICT)
                word_confs = [float(c) for c in data["conf"] if float(c) > 0]
                text = pytesseract.image_to_string(image, config=config)
                mean_conf = (sum(word_confs) / len(word_confs) / 100.0) if word_confs else 0.0
                all_word_confs.extend(word_confs)

                if len(text.strip()) > len(best_text.strip()):
                    best_text = text
                    best_conf = mean_conf
            except Exception:
                continue

        cleaned = _clean_extracted_text(best_text)
        overall_conf = (sum(all_word_confs) / len(all_word_confs) / 100.0) if all_word_confs else best_conf
        handwriting = overall_conf < HANDWRITING_CONFIDENCE_THRESHOLD and len(cleaned) > 0
        return cleaned, overall_conf, handwriting, best_text
    except Exception as e:
        print(f"[OCR] Extraction failed: {e}")
        return "", 0.0, False, ""


def _merge_recognition(vision_result, ocr_result):
    """Merge vision and OCR results into a single best text + confidence.

    Prefers the longer coherent text (usually vision for typed content, OCR
    for scans/handwriting). Combined confidence is the max of the two so a
    strong signal from either recognizer lifts the score.
    """
    v_text, v_conf, v_raw = vision_result
    o_text, o_conf, o_handwriting, o_raw = ocr_result

    candidates = []
    if v_text:
        candidates.append((v_text, v_conf, "vision", v_raw, False))
    if o_text:
        candidates.append((o_text, o_conf, "tesseract", o_raw, o_handwriting))

    if not candidates:
        return "", 0.0, "none", False, [], ""

    # Pick longest coherent text; tie-break on higher confidence.
    best = max(candidates, key=lambda c: (len(c[0]), c[1]))
    text, conf, method, raw, handwriting = best

    # If both present and OCR confidence notably higher, note merged method.
    if v_text and o_text:
        method = "merged"
        conf = max(v_conf, o_conf)
        if o_handwriting:
            handwriting = True

    steps = []
    return text, conf, method, handwriting, steps, raw


def _extract_image_with_provenance(file_bytes, ext, max_chars=12000):
    """Extract text from an image using preprocessing + parallel vision + OCR.

    Returns a dict with:
      text            : cleaned merged text (str)
      confidence      : combined confidence 0.0-1.0 (float)
      method          : vision | tesseract | merged | none (str)
      handwriting     : likely handwriting detected (bool)
      preprocessing   : list of preprocessing steps applied (list[str])
      raw_text        : raw recognizer output before cleaning (str)
      needs_review    : confidence < threshold or handwriting (bool)
    """
    ext = (ext or "").lower()
    mime_map = {
        "jpg": "image/jpeg", "jpeg": "image/jpeg", "png": "image/png",
        "gif": "image/gif", "webp": "image/webp", "bmp": "image/bmp",
    }
    mime = mime_map.get(ext, f"image/{ext}")

    # Preprocess (cleaned image + steps) then run recognizers in parallel.
    cleaned_bytes, prep_steps = _preprocess_image(file_bytes, ext)

    results = {}
    with ThreadPoolExecutor(max_workers=2) as pool:
        futures = {
            pool.submit(_vision_extract, cleaned_bytes, mime): "vision",
            pool.submit(_ocr_extract, cleaned_bytes): "ocr",
        }
        for future in as_completed(futures):
            label = futures[future]
            try:
                results[label] = future.result()
            except Exception as e:
                print(f"[Image] {label} recognition failed: {e}")
                results[label] = ("", 0.0, False, "") if label == "ocr" else ("", 0.0, "")

    vision_result = results.get("vision", ("", 0.0, ""))
    ocr_result = results.get("ocr", ("", 0.0, False, ""))

    # Normalize shapes: vision -> (text, conf, raw); ocr -> (text, conf, handwriting, raw)
    v_text, v_conf, v_raw = vision_result
    o_text, o_conf, o_handwriting, o_raw = ocr_result

    # Merge
    text, conf, method, handwriting, _, raw = _merge_recognition(
        (v_text, v_conf, v_raw), (o_text, o_conf, o_handwriting, o_raw)
    )

    text = _clean_extracted_text(text, max_chars)
    needs_review = (conf < LOW_CONFIDENCE_THRESHOLD) or handwriting or not text

    return {
        "text": text,
        "confidence": round(conf, 3),
        "method": method,
        "handwriting": bool(handwriting),
        "preprocessing": prep_steps,
        "raw_text": raw,
        "needs_review": bool(needs_review),
    }


def _extract_text_from_file(file_bytes, ext, max_chars=12000):
    """Extracts readable text from an uploaded document (best-effort).

    For images this now runs the full preprocessing + parallel vision/OCR
    pipeline but returns only the cleaned text string so existing callers keep
    working unchanged. Callers that need provenance should use
    ``_extract_image_with_provenance`` instead.
    """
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
            return _clean_extracted_text("\n".join(pages), max_chars)
        if ext in ("docx", "doc"):
            from docx import Document
            doc = Document(io.BytesIO(file_bytes))
            return _clean_extracted_text("\n".join(p.text for p in doc.paragraphs), max_chars)
        if ext == "pptx":
            from pptx import Presentation
            prs = Presentation(io.BytesIO(file_bytes))
            lines = []
            for slide in prs.slides:
                for shape in slide.shapes:
                    if hasattr(shape, "text") and getattr(shape, "text", "").strip():
                        lines.append(shape.text)
            return _clean_extracted_text("\n".join(lines), max_chars)
        if ext in ("txt", "md", "csv", "json", "rtf", "log", "html", "htm"):
            for enc in ("utf-8-sig", "utf-8", "latin-1"):
                try:
                    return _clean_extracted_text(file_bytes.decode(enc), max_chars)
                except (UnicodeDecodeError, ValueError):
                    continue
            return _clean_extracted_text(file_bytes.decode("utf-8", errors="ignore"), max_chars)
        if f".{ext}" in IMAGE_EXTENSIONS:
            prov = _extract_image_with_provenance(file_bytes, ext, max_chars)
            return prov["text"]
    except Exception as e:
        print(f"[Upload] Text extraction failed for extension .{ext}: {e}")
    return ""
