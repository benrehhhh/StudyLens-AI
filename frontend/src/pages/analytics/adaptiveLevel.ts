import type { LearningLevel, StudentProgress } from "../../types";

export const PASSING_MARK = 70;

export const LEARNING_LEVELS = [
  { name: "Beginner", threshold: 0 },
  { name: "Intermediate", threshold: 60 },
  { name: "Advanced", threshold: 80 },
] as const satisfies ReadonlyArray<{ name: LearningLevel; threshold: number }>;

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
  hasAttempts: boolean;
  nextLevel: LearningLevel | null;
  nextThreshold: number | null;
  pointsToNext: number | null;
  nextMilestoneText: string;
  difficulty: AdaptiveDifficultyCounts;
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
  const level =
    normalizeLevel(progress?.learningLevel) ?? levelForAverage(averageScore);
  const isMultiSubjectScope = progress?.scope?.scopeType === "all";
  const resolvedLevel =
    hasAttempts && !isMultiSubjectScope ? level : null;
  const levelIndex =
    resolvedLevel === null
      ? null
      : LEARNING_LEVELS.findIndex((entry) => entry.name === resolvedLevel);
  const nextEntry = levelIndex === null ? null : LEARNING_LEVELS[levelIndex + 1];
  const nextLevel = nextEntry?.name ?? null;
  const nextThreshold = nextEntry?.threshold ?? null;
  const pointsToNext =
    nextThreshold === null || levelIndex === null
      ? null
      : Math.max(0, Math.ceil(nextThreshold - averageScore));

  let nextMilestoneText: string;
  if (!hasAttempts) {
    nextMilestoneText = "Take your first quiz to calibrate your level.";
  } else if (resolvedLevel === null) {
    nextMilestoneText = "Select a subject above to see its adaptive level.";
  } else if (nextEntry && nextThreshold !== null) {
    const pointLabel = `${pointsToNext} point${pointsToNext === 1 ? "" : "s"}`;
    nextMilestoneText =
      pointsToNext > 0
        ? `Reach ${nextThreshold}% to move up to ${nextEntry.name} — ${pointLabel} to go.`
        : `Keep your average at ${nextThreshold}% or higher to move up to ${nextEntry.name}.`;
  } else {
    nextMilestoneText =
      "Stay at 80%+ to keep Advanced, and review any topic below 70%.";
  }

  const performances = progress?.topicPerformances ?? [];
  const difficulty: AdaptiveDifficultyCounts = {
    easy: 0,
    medium: 0,
    hard: 0,
    trackedTopics: performances.length,
    strongTopics: 0,
    needsReview: 0,
  };

  for (const perf of performances) {
    const accuracy = clampScore(Number(perf.accuracyPercentage ?? 0));
    if (accuracy < 50) difficulty.easy += 1;
    else if (accuracy < 75) difficulty.medium += 1;
    else difficulty.hard += 1;
    if (accuracy >= PASSING_MARK) difficulty.strongTopics += 1;
    else difficulty.needsReview += 1;
  }

  return {
    level: resolvedLevel,
    levelIndex,
    averageScore,
    hasAttempts,
    nextLevel,
    nextThreshold,
    pointsToNext,
    nextMilestoneText,
    difficulty,
  };
}
