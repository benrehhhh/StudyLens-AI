# AI File Processing — How Image/Document Recognition Works Alongside Text Inputs

This document explains how StudyLensAI turns an uploaded file into the text that feeds AI generation (quiz, flashcards, summary, reviewer), and how it degrades gracefully for edge cases such as blurry photos or handwritten notes.

## Pipeline overview

When a user attaches a file to an AI feature:

1. **Upload** — The frontend posts the file to `POST /api/materials/extract`. The backend reads the uploaded bytes without persisting anything to the Learning Materials library (generation-only input).
2. **Text extraction** — `backend/lib/files.py:_extract_text_from_file()` converts bytes to a plain-text string based on file type:
   - **PDF** → `pypdf` (page-by-page, up to 800 pages)
   - **DOCX/DOC** → `python-docx`
   - **PPTX** → `python-pptx` (slide text)
   - **TXT/MD/CSV/JSON/RTF/LOG/HTML** → charset decoding (utf-8-sig, utf-8, latin-1)
   - **Images (PNG/JPG/JPEG/GIF/WEBP/BMP)** → Groq vision model, then optional local OCR fallback
3. **Fallback chain** — If extraction yields nothing, the backend falls back to the `textInput` field, then to `title + description`, so generation never crashes on an unreadable file.
4. **AI generation** — The extracted `text_content` string is passed to `generate_quiz_with_groq`, `generate_flashcards_with_groq`, `generate_summary_with_groq`, or `generate_reviewer_with_groq` (`backend/services/ai_content_service.py`). The same text path is used whether the input originated as pasted text, a document, or an image.

## Image / document recognition

Images are handled by `backend/groq_service.py:describe_image_with_groq()`, which sends the base64-encoded image to the current Groq vision model (`qwen/qwen3.8-27b`, overridable with `GROQ_VISION_MODEL`) using the Responses API with a prompt to transcribe visible text verbatim and describe diagrams/formulas/figures as plain text.

If the vision model returns nothing (missing API key, SDK absent, model unavailable, timeout, or genuinely illegible image), `_ocr_image_with_fallback()` (`backend/lib/files.py:114`) attempts a local OCR pass via `pytesseract` + Pillow. This is **optional and deployment-dependent**: the hosted Vercel API does not bundle the Tesseract engine, so production relies on Groq vision and the graceful empty-text fallback. Local or self-hosted deployments can enable OCR by installing `pytesseract`, `Pillow`, and the Tesseract binary. When either is unavailable, the helper returns `""` and the system falls back to title/description without crashing.

## Limits

- Stored extracted text is capped at 12,000 chars (`MAX_MATERIAL_TEXT_CHARS`).
- Transient outline/full-text slicing caps at 400,000 chars (`MAX_OUTLINE_TEXT_CHARS`).
- Image vision output is trimmed to 12,000 chars.

## Edge cases — blurry photos and handwritten notes

| Scenario | Behavior |
|----------|----------|
| Clear scanned document | PDF/text path extracts clean text; generation proceeds normally. |
| Photo of printed page | Groq vision transcribes text; where Tesseract is installed, OCR fallback runs if vision returns empty. |
| Blurry photo / low contrast | Vision may return garbled or empty text; OCR fallback attempts recovery where available; if both fail, system falls back to title/description and the user sees a warning to paste text or upload a clearer file. |
| Handwritten notes | Vision/OCR may partially read handwriting or return nothing; same fallback/warning path applies. |
| No readable text at all | Frontend shows: "Could not extract any readable text from <file>. Try pasting the content instead." (empty) or "Very little text extracted from file..." (short/garbled). |

## Frontend UX guardrails (`frontend/src/pages/ai/AiInputsPanel.tsx`)

- Attached image file types: `.png, .jpg, .jpeg` (PDF/DOCX/PPTX/TXT also supported).
- Camera "Take Photo of Notes" option has been removed **by design**; users attach files only.
- Extracted text is shown in a review/edit box (`Review extracted text`) so the user can correct OCR/vision errors before generating.
- A warning banner appears when very little text is extracted (1–49 chars), directing the user to paste text or upload a clearer document.

## Testing

`backend/tests/test_file_extraction.py` covers:

- text normalization and character capping;
- the OCR helper returning `""` when `pytesseract`/PIL are missing or the OCR output is blank;
- image extraction using vision text, falling back to OCR when vision is empty, and returning `""` when both fail;
- vision model fallback continuing to the next candidate after an unavailable-model `400`/`404` response;
- a committed PNG fixture (`backend/tests/fixtures/blurry_notes.png`) exercising the image branch.

The vision and OCR calls are monkeypatched in these tests, so CI needs neither network access nor the Tesseract binary. To verify real OCR locally, install the Tesseract engine plus `pip install pytesseract Pillow`, then run `python -m pytest backend/tests/test_file_extraction.py -q`.
