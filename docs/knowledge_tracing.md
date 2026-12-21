# Knowledge Tracing — Adaptive Learning Levels

This document explains how StudyLensAI tracks what a student actually knows,
topic by topic, using Bayesian Knowledge Tracing (BKT), and how that replaces
the previous raw-average "adaptive" level heuristic.

## The problem

Previously, a student's `learning_level` (Beginner / Intermediate / Advanced)
was derived from a single running average of quiz scores:

```
average_score >= 80  → Advanced
average_score >= 60  → Intermediate
otherwise            → Beginner
```

This treated "adaptive" as a general label: it couldn't distinguish a student
who scored 60% on hard, application-level questions from one who scored 90% on
easy recall items, and it had no per-topic or per-chapter visibility.

## The solution — Bayesian Knowledge Tracing

BKT maintains, for each (student, subject, topic) triple, a posterior
probability `p_known` (0–1) that the student knows the topic. Every quiz
attempt updates this probability based on which questions were answered
correctly or incorrectly.

### BKT update rules

For each question observation (correct / incorrect):

```
correct:
    P(known | correct) = (1 - p_slip) * p_known /
                         ((1 - p_slip) * p_known + p_guess * (1 - p_known))

incorrect:
    P(known | incorrect) = p_slip * p_known /
                           (p_slip * p_known + (1 - p_guess) * (1 - p_known))

Then a learning transition is applied:
    p_known <- p_known + (1 - p_known) * p_learn
```

Default hyperparameters:
- `p_known` initial: 0.25
- `p_learn`: 0.30 (probability of learning after an exposure)
- `p_slip`: 0.10 (knows it but answers wrong)
- `p_guess`: 0.25 (doesn't know it but answers right)

The result is robust: a single bad quiz doesn't wipe out prior progress
(`p_slip` absorbs careless errors), and lucky guesses don't inflate mastery
(`p_guess` discounts them).

## Mastery rollup: topic → chapter → subject

Topics are already organized in a hierarchy (`TopicModel.parent_id` links
lessons → chapters). BKT mastery rolls up:

1. **Topic mastery** — `p_known` per topic (from `student_topic_mastery`)
2. **Chapter mastery** — average of topic `p_known` within the chapter
3. **Subject mastery** — average of chapter `p_known` within the subject

The subject-level `learning_level` is then derived from subject mastery:

```
mastery_pct >= 70  → Advanced
mastery_pct >= 50  → Intermediate
otherwise          → Beginner
```

## What changed

### New model
`backend/models/student_topic_mastery.py` — `StudentTopicMasteryModel`
- One row per (student, subject, topic)
- Stores `p_known`, BKT hyperparameters, attempt/correct counts, last updated

### New service
`backend/services/knowledge_trace_service.py`
- `trace_attempt(attempt)` — replays a student's attempt history oldest-first,
  applying BKT updates per topic. Idempotent: wipes and recomputes from scratch
  so re-running yields identical results (no double-counting).
- `get_topic_mastery(student_id, subject_id)` — per-topic `p_known` + mastery %
- `get_chapter_mastery(student_id, subject_id)` — chapter rollup
- `get_subject_mastery(student_id, subject_id)` — subject mastery + level

### Migration
`backend/alembic/versions/b5c6d7e8f9a1_add_student_topic_mastery.py`
- Creates `student_topic_mastery` table (idempotent: only creates if missing)

### Model additions
`backend/models/progress.py` — `StudentProgressModel` gains:
- `subject_mastery_score` (Float) — BKT-derived subject mastery 0–100
- `subject_level` (String) — BKT-derived level
- `chapter_mastery_json` (Text) — chapter-level breakdown
- `mastery_updated_at` (String) — when mastery was last computed

### Wiring
`backend/controllers/quizzes_controller.py` — after a quiz attempt is saved,
`trace_attempt(attempt)` is called and `StudentProgressModel` is upserted with
the BKT-derived mastery score and level (alongside the existing `average_score`
and `learning_level` for backward compatibility).

### Analytics / recommendations
`backend/services/analytics_service.py` — new `learning_level_for_mastery()`
`backend/controllers/analytics_controller.py` — quiz difficulty targets and
recommendations are now driven by BKT `p_known` (low mastery → easy review,
high mastery → hard challenge) instead of raw one-shot accuracy.

## Demo flow for panelists

1. Open a student's subject mastery page: subject level + per-chapter progress
   bars + per-topic mastery bars, all starting near the 0.25 prior.
2. Have the student take a quiz on one topic: that topic's mastery jumps
   visibly; unrelated topics stay flat — proving topic-level granularity.
3. Take a second strong quiz on the same topic: mastery climbs further, but
   the subject level doesn't jump to Advanced until enough topics are strong.
4. Intentionally answer poorly on one quiz: mastery dips slightly (robust to
   slips) rather than collapsing — contrasting with a raw average.
5. Open recommendations: weak topics (low `p_known`) are listed first with
   easy difficulty targets; strong topics get harder challenges.

## Testing

`backend/tests/test_knowledge_trace.py` covers:
- pure BKT update (correct raises, incorrect lowers comparatively)
- mastery-derived level thresholds (0/50/70)
- end-to-end trace: attempt → per-topic mastery → chapter/subject rollup
- idempotent replay (no double-counting)
- correct-vs-incorrect mastery separation
- subjectless/personal quizzes are skipped

Run with: `python -m pytest backend/tests/test_knowledge_trace.py -q`

## Backward compatibility

`StudentProgressModel.average_score` and `learning_level` are retained. Existing
reports and analytics that read them continue to work; the new BKT-derived
`subject_mastery_score` / `subject_level` are additional, more granular signals.
