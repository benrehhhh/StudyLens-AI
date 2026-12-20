"""Tests for topic mastery aggregation helpers."""

import services.analytics_service as analytics
from services.analytics_service import classify_topic


def test_classify_topic_insufficient_below_min_sample():
    assert classify_topic({"total": 2, "accuracyPercentage": 100}) == "insufficient"
    assert classify_topic({"total": 0, "accuracyPercentage": 0}) == "insufficient"


def test_classify_topic_strong_and_weak_at_threshold():
    assert classify_topic({"total": 5, "accuracyPercentage": 70}) == "strong"
    assert classify_topic({"total": 5, "accuracyPercentage": 69}) == "weak"
    assert classify_topic({"total": 10, "accuracyPercentage": 100}) == "strong"


def test_rollup_topic_performance_marks_status(monkeypatch):
    monkeypatch.setattr(analytics, "_topic_parent_index", lambda topic_keys=None: {})
    topic_map = {
        "Mitosis": {"total": 5, "correct": 5},
        "Meiosis": {"total": 5, "correct": 2},
        "Genetics": {"total": 1, "correct": 1},
    }
    rollup = analytics._rollup_topic_performance(topic_map)
    assert rollup["Mitosis"]["status"] == "strong"
    assert rollup["Meiosis"]["status"] == "weak"
    assert rollup["Genetics"]["status"] == "insufficient"
    assert rollup["Mitosis"]["sampleSize"] == 5
