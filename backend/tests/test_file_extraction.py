"""Image/document text-extraction edge cases for Remark 1 (blurry photos, handwritten notes)."""

from pathlib import Path
from types import SimpleNamespace

import groq_service
import lib.files as files_mod

FIXTURES = Path(__file__).parent / "fixtures"


def test_vision_models_default_to_current_groq_model(monkeypatch):
    monkeypatch.delenv("GROQ_VISION_MODEL", raising=False)
    monkeypatch.setattr(groq_service, "GROQ_VISION_MODELS", ("qwen/qwen3.8-27b",))
    assert groq_service._groq_vision_models() == ("qwen/qwen3.8-27b",)


def test_vision_models_put_env_override_first_without_duplicates(monkeypatch):
    monkeypatch.setenv("GROQ_VISION_MODEL", "override-model")
    monkeypatch.setattr(
        groq_service, "GROQ_VISION_MODELS", ("qwen/qwen3.8-27b", "override-model")
    )
    assert groq_service._groq_vision_models() == ("override-model", "qwen/qwen3.8-27b")


def test_describe_image_continues_after_unavailable_model(monkeypatch):
    class FakeAPIStatusError(Exception):
        def __init__(self, status_code):
            super().__init__(f"HTTP {status_code}")
            self.status_code = status_code

    calls = []

    class FakeResponses:
        def create(self, model, **kwargs):
            calls.append(model)
            if model == "retired-model":
                raise FakeAPIStatusError(400)
            return SimpleNamespace(output_text="  Recovered chapter text  ")

    class FakeClient:
        responses = FakeResponses()

    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    monkeypatch.setenv("GROQ_VISION_MODEL", "retired-model")
    monkeypatch.setattr(groq_service, "_GROQ_SDK_AVAILABLE", True)
    monkeypatch.setattr(groq_service, "APIStatusError", FakeAPIStatusError)
    monkeypatch.setattr(groq_service, "OpenAI", lambda **kwargs: FakeClient())
    monkeypatch.setattr(groq_service, "GROQ_VISION_MODELS", ("qwen/qwen3.8-27b",))

    result = groq_service.describe_image_with_groq("ZmFrZQ==", "image/png")

    assert result == "Recovered chapter text"
    assert calls == ["retired-model", "qwen/qwen3.8-27b"]


def test_clean_extracted_text_normalizes_whitespace_and_caps():
    assert files_mod._clean_extracted_text("  a\n\n\nb  c  ") == "a\nb  c"
    assert files_mod._clean_extracted_text("x" * 200, max_chars=10) == "x" * 10
    assert files_mod._clean_extracted_text("") == ""
    assert files_mod._clean_extracted_text(None) == ""


def test_ocr_fallback_returns_empty_when_pytesseract_missing(monkeypatch):
    """Graceful degradation: pytesseract unavailable -> empty string, no crash."""
    monkeypatch.setattr(files_mod, "pytesseract", None)
    assert files_mod._ocr_image_with_fallback(b"fake-image-bytes") == ""


def test_ocr_fallback_returns_empty_when_pil_missing(monkeypatch):
    monkeypatch.setattr(files_mod, "Image", None)
    assert files_mod._ocr_image_with_fallback(b"fake-image-bytes") == ""


def test_ocr_fallback_returns_text_when_available(monkeypatch):
    """When pytesseract + PIL are available, OCR text is returned and stripped."""

    fake_pytesseract = type("mod", (), {})()

    class FakeImage:
        def __init__(self, data):
            self.data = data

    def fake_open(fp):
        return FakeImage(fp.read())

    monkeypatch.setattr(files_mod, "pytesseract", fake_pytesseract)
    fake_image_mod = type("mod", (), {})()
    fake_image_mod.open = fake_open
    monkeypatch.setattr(files_mod, "Image", fake_image_mod)
    fake_pytesseract.image_to_string = lambda image: "  Extracted chapter one  \n\n"
    assert files_mod._ocr_image_with_fallback(b"fake-image-bytes") == "Extracted chapter one"


def test_ocr_fallback_returns_empty_when_ocr_output_blank(monkeypatch):
    fake_pytesseract = type("mod", (), {})()

    class FakeImage:
        def __init__(self, data):
            self.data = data

    def fake_open(fp):
        return FakeImage(fp.read())

    monkeypatch.setattr(files_mod, "pytesseract", fake_pytesseract)
    fake_image_mod = type("mod", (), {})()
    fake_image_mod.open = fake_open
    monkeypatch.setattr(files_mod, "Image", fake_image_mod)
    fake_pytesseract.image_to_string = lambda image: "   \n  "
    assert files_mod._ocr_image_with_fallback(b"fake-image-bytes") == ""


def test_extract_image_uses_vision_text(monkeypatch):
    monkeypatch.setattr(
        files_mod, "describe_image_with_groq", lambda image_b64, mime: "  Vision text  "
    )
    assert files_mod._extract_text_from_file(b"fake-image-bytes", "png") == "Vision text"


def test_extract_image_falls_back_to_ocr_when_vision_is_empty(monkeypatch):
    monkeypatch.setattr(files_mod, "describe_image_with_groq", lambda image_b64, mime: "")
    monkeypatch.setattr(
        files_mod, "_ocr_image_with_fallback", lambda file_bytes: "OCR recovered text"
    )
    assert (
        files_mod._extract_text_from_file(b"fake-image-bytes", "png")
        == "OCR recovered text"
    )


def test_extract_image_returns_empty_when_vision_and_ocr_both_fail(monkeypatch):
    monkeypatch.setattr(files_mod, "describe_image_with_groq", lambda image_b64, mime: "")
    monkeypatch.setattr(files_mod, "_ocr_image_with_fallback", lambda file_bytes: "")
    assert files_mod._extract_text_from_file(b"fake-image-bytes", "png") == ""


def test_extract_image_fixture_uses_vision_path(monkeypatch):
    image_bytes = (FIXTURES / "blurry_notes.png").read_bytes()
    assert image_bytes.startswith(b"\x89PNG")
    monkeypatch.setattr(
        files_mod,
        "describe_image_with_groq",
        lambda image_b64, mime: "Recovered fixture text",
    )
    assert (
        files_mod._extract_text_from_file(image_bytes, "png")
        == "Recovered fixture text"
    )
