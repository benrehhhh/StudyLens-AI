import type { LearningLevel, LevelBasis, StudentProgress } from "../../types";

export const PASSING_MARK = 70;

/** BKT subject-mastery thresholds (match backend knowledge_trace_service). */
export const LEARNING_LEVELS = [
  { name: "Beginner", threshold: 0 },
  { name: "Intermediate", threshold: 50 },
  { name: "Advanced", threshold: 70 },
] as const satisfies ReadonlyArray<{ name: LearningLevel; threshold: number }>;

/** Legacy average-score thresholds used when no BKT mastery rows exist. */
export const AVERAGE_LEVELS = [
  { name: "Beginner", threshold: 0 },
  { name: "Intermediate", threshold: 60 },
  { name: "Advanced", threshold: 80 },
] as const satisfies ReadonlyArray<{ name: LearningLevel; threshold: number }>;

export type LevelSource = "bkt" | "average";

export interface AdaptiveDifficultyCounts {
  easy: number;
  medium: number;
  hard: number;
  trackedTopics: number;
  strongTopics: number;
  needsReview: number;
}

export interface AdaptiveLevelState {
  level: LearningLevel | null;
  levelIndex: number | null;
  averageScore: number;
  masteryScore: number | null;
  meterScore: number;
  levelSource: LevelSource;
  hasAttempts: boolean;
  nextLevel: LearningLevel | null;
  nextThreshold: number | null;
  pointsToNext: number | null;
  nextMilestoneText: string;
  difficulty: AdaptiveDifficultyCounts;
  levelBasis: LevelBasis | null;
}

export function clampScore(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}

export function levelForAverage(averageScore: number): LearningLevel {
  const score = clampScore(averageScore);
  if (score >= 80) return "Advanced";
  if (score >= 60) return "Intermediate";
  return "Beginner";
}

export function levelForMastery(masteryPct: number): LearningLevel {
  const score = clampScore(masteryPct);
  if (score >= 70) return "Advanced";
  if (score >= 50) return "Intermediate";
  return "Beginner";
}

function normalizeLevel(value: unknown): LearningLevel | null {
  if (value === "Beginner" || value === "Intermediate" || value === "Advanced") {
    return value;
  }
  return null;
}

export function getAdaptiveLevelState(
  progress: StudentProgress | null | undefined
): AdaptiveLevelState {
  const rawAverage = Number(progress?.averageScore ?? 0);
  const averageScore = Math.round(clampScore(rawAverage));
  const totalQuizzes = Number(progress?.totalQuizzesTaken ?? 0);
  const hasAttempts =
    totalQuizzes > 0 || (progress?.recentQuizAttempts?.length ?? 0) > 0;

  const bkt = progress?.bktMastery ?? null;
  const hasBkt = Boolean(bkt && Number(bkt.topicCount ?? 0) > 0);
  const bktLevel =
    normalizeLevel(progress?.subjectLevel) ?? normalizeLevel(bkt?.level);
  const masteryScore = hasBkt
    ? Math.round(clampScore(Number(bkt?.masteryPct ?? 0)) * 10) / 10
    : null;
  const levelSource: LevelSource = hasBkt && bktLevel ? "bkt" : "average";
  const level =
    levelSource === "bkt"
      ? (bktLevel as LearningLevel)
      : (normalizeLevel(progress?.learningLevel) ?? levelForAverage(averageScore));

  const isMultiSubjectScope = progress?.scope?.scopeType === "all";
  const resolvedLevel = hasAttempts && !isMultiSubjectScope ? level : null;
  const levelTable = levelSource === "bkt" ? LEARNING_LEVELS : AVERAGE_LEVELS;
  const levelIndex =
    resolvedLevel === null
      ? null
      : levelTable.findIndex((entry) => entry.name === resolvedLevel);
  const nextEntry = levelIndex === null ? null : levelTable[levelIndex + 1];
  const nextLevel = nextEntry?.name ?? null;
  const nextThreshold = nextEntry?.threshold ?? null;
  const meterScore =
    levelSource === "bkt" ? clampScore(masteryScore ?? 0) : averageScore;
  const pointsToNext =
    nextThreshold === null || levelIndex === null
      ? null
      : Math.max(0, Math.ceil(nextThreshold - meterScore));

  let nextMilestoneText: string;
  if (!hasAttempts) {
    nextMilestoneText = "Take your first quiz to calibrate your level.";
  } else if (resolvedLevel === null) {
    nextMilestoneText = "Select a subject above to see its adaptive level.";
  } else if (nextEntry && nextThreshold !== null) {
    const pointLabel = `${pointsToNext} point${pointsToNext === 1 ? "" : "s"}`;
    if (levelSource === "bkt") {
      nextMilestoneText =
        pointsToNext > 0
          ? `Reach ${nextThreshold}% mastery to move up to ${nextEntry.name} — ${pointLabel} to go.`
          : `Keep your mastery at ${nextThreshold}% or higher to move up to ${nextEntry.name}.`;
    } else {
      nextMilestoneText =
        pointsToNext > 0
          ? `Reach ${nextThreshold}% to move up to ${nextEntry.name} — ${pointLabel} to go.`
          : `Keep your average at ${nextThreshold}% or higher to move up to ${nextEntry.name}.`;
    }
  } else {
    nextMilestoneText =
      levelSource === "bkt"
        ? "Stay at 70%+ mastery to keep Advanced, and review any topic below 70%."
        : "Stay at 80%+ to keep Advanced, and review any topic below 70%.";
  }

  const difficulty: AdaptiveDifficultyCounts = {
    easy: 0,
    medium: 0,
    hard: 0,
    trackedTopics: 0,
    strongTopics: 0,
    needsReview: 0,
  };

  const bktTopics = bkt?.topics ?? [];
  if (levelSource === "bkt" && bktTopics.length > 0) {
    difficulty.trackedTopics = bktTopics.length;
    for (const topic of bktTopics) {
      const mastery = clampScore(
        Number(topic.masteryPct ?? Number(topic.pKnown ?? 0) * 100)
      );
      if (mastery < 40) difficulty.easy += 1;
      else if (mastery < 70) difficulty.medium += 1;
      else difficulty.hard += 1;
      if (mastery >= PASSING_MARK) difficulty.strongTopics += 1;
      else difficulty.needsReview += 1;
    }
  } else {
    const performances = progress?.topicPerformances ?? [];
    difficulty.trackedTopics = performances.length;
    for (const perf of performances) {
      const accuracy = clampScore(Number(perf.accuracyPercentage ?? 0));
      if (accuracy < 50) difficulty.easy += 1;
      else if (accuracy < 75) difficulty.medium += 1;
      else difficulty.hard += 1;
      if (accuracy >= PASSING_MARK) difficulty.strongTopics += 1;
      else difficulty.needsReview += 1;
    }
  }

  return {
    level: resolvedLevel,
    levelIndex,
    averageScore,
    masteryScore,
    meterScore,
    levelSource,
    hasAttempts,
    nextLevel,
    nextThreshold,
    pointsToNext,
    nextMilestoneText,
    difficulty,
    levelBasis: progress?.levelBasis ?? null,
  };
}
