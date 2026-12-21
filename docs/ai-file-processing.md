# AI File Processing — How Image/Document Recognition Works Alongside Text Inputs

This document explains how StudyLensAI turns an uploaded file into the text that feeds AI generation (quiz, flashcards, summary, reviewer), and how it handles edge cases such as blurry photos or handwritten notes.

## Pipeline overview

When a user attaches a file to an AI feature:

1. **Upload** — The frontend posts the file to `POST /api/materials/extract`. The backend reads the uploaded bytes without persisting anything to the Learning Materials library (generation-only input).
2. **Image preprocessing** (images only) — `backend/lib/files.py:_preprocess_image()` cleans the image with OpenCV before recognition: grayscale → denoise → adaptive/Otsu binarization → deskew → upscale small images. Each step is optional and degrades gracefully if OpenCV/NumPy/Pillow are unavailable.
3. **Parallel recognition** (images only) — `_extract_image_with_provenance()` runs **Groq vision and Tesseract OCR in parallel** (not sequential fallback), then merges the longer coherent text and takes the higher confidence. Non-image types use their native extractors:
   - **PDF** → `pypdf` (page-by-page, up to 800 pages)
   - **DOCX/DOC** → `python-docx`
   - **PPTX** → `python-pptx` (slide text)
   - **TXT/MD/CSV/JSON/RTF/LOG/HTML** → charset decoding (utf-8-sig, utf-8, latin-1)
4. **Confidence + handwriting scoring** — A combined confidence (0.0–1.0) is computed. Tesseract per-word confidence feeds a handwriting heuristic: low mean word confidence flags `handwritingDetected`.
5. **Fallback chain** — If extraction yields nothing, the backend falls back to the `textInput` field, then to `title + description`, so generation never crashes on an unreadable file.
6. **AI generation** — The extracted `text_content` string is passed to `generate_quiz_with_groq`, `generate_flashcards_with_groq`, `generate_summary_with_groq`, or `generate_reviewer_with_groq` (`backend/services/ai_content_service.py`). The same text path is used whether the input originated as pasted text, a document, or an image.

## Image / document recognition

Images are handled by `backend/lib/files.py:_vision_extract()` (Groq vision) and `_ocr_extract()` (Tesseract), merged by `_merge_recognition()`:

- **Groq vision** sends the base64-encoded image to the current Groq vision model (`qwen/qwen3.8-27b`, overridable with `GROQ_VISION_MODEL`) using the Responses API with a prompt to transcribe visible text verbatim and describe diagrams/formulas/figures as plain text. Groq returns no native confidence, so a length-based heuristic is used.
- **Tesseract OCR** runs with document-block (`--psm 6`) and sparse-text (`--psm 11`) modes; `--psm 11` is more tolerant of handwriting. Mean per-word confidence becomes the OCR confidence.
- **Merge** prefers the longer coherent text; combined confidence is `max(vision, ocr)`. When both are present the method is reported as `merged`.

## Persisted provenance (`backend/models/material.py`)

Saved materials record OCR provenance so the UI can warn about blurry/handwritten uploads:

- `ocrConfidence` — combined recognition confidence (0.0–1.0)
- `recognitionMethod` — `vision` | `tesseract` | `merged` | `none`
- `handwritingDetected` — likely handwriting present
- `preprocessingApplied` — JSON list of cleanup steps run
- `rawExtractedText` — raw recognizer output before cleaning

## Edge cases — blurry photos and handwritten notes

| Scenario | Behavior |
|----------|----------|
| Clear scanned document | PDF/text path extracts clean text; generation proceeds normally. |
| Photo of printed page | Preprocessed image → vision + OCR in parallel; merged text used; high confidence → no warning. |
| Blurry photo / low contrast | Preprocessing lifts contrast/binarizes; vision+OCR run in parallel; if merged confidence < 0.55, frontend flags `needsReview` and shows an editable review box. |
| Handwritten notes | Tesseract `--psm 11` sparse-text mode attempts handwriting; low word confidence sets `handwritingDetected=true` and `needsReview=true`. |
| No readable text at all | Frontend shows: "Could not extract any readable text from <file>. Try pasting the content instead." (empty) or a low-confidence warning banner (short/garbled). |

## Frontend UX guardrails (`frontend/src/pages/ai/AiInputsPanel.tsx`)

- Attached image file types: `.png, .jpg, .jpeg` (PDF/DOCX/PPTX/TXT also supported).
- Camera "Take Photo of Notes" option has been removed **by design**; users attach files only.
- Extracted text is shown in a review/edit box so the user can correct OCR/vision errors before generating.
- A warning banner appears when `needsReview` is true (confidence < 0.55 or handwriting detected), showing the confidence percentage, handwriting flag, and recognition method. The review box auto-expands (`open`) so the user corrects misread text before generating.

## Dependencies (`backend/requirements.txt`)

Added for OCR/preprocessing:
- `opencv-python-headless>=4.8.0`
- `pytesseract>=0.3.10`
- `Pillow>=10.0.0`

**Deployment note:** `pytesseract` requires the system Tesseract binary (`tesseract-ocr`) plus language packs (e.g. `tesseract-ocr-eng`). The hosted API degrades gracefully (vision-only) when Tesseract/OpenCV are absent. Local/self-hosted demo machines should install them for the full blurry/handwriting flow.

## Testing

`backend/tests/test_file_extraction.py` covers:

- text normalization and character capping;
- image preprocessing degrading gracefully without OpenCV;
- the OCR helper returning `""` when `pytesseract`/PIL are missing or OCR output is blank;
- image extraction using vision text, OCR when vision is empty, merged when both present, and `""` when both fail;
- vision model fallback continuing to the next candidate after an unavailable-model `400`/`404` response;
- a committed PNG fixture (`backend/tests/fixtures/blurry_notes.png`) exercising the image branch.

The vision and OCR calls are monkeypatched in these tests, so CI needs neither network access nor the Tesseract binary. To verify real OCR locally, install the Tesseract engine plus `pip install pytesseract Pillow opencv-python-headless`, then run `python -m pytest backend/tests/test_file_extraction.py -q`.
