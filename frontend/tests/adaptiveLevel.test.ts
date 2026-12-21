import { describe, expect, it } from "vitest";
import type { StudentProgress, TopicPerformance } from "../src/types";
import {
  LEARNING_LEVELS,
  clampScore,
  getAdaptiveLevelState,
  levelForAverage,
  levelForMastery,
} from "../src/pages/analytics/adaptiveLevel";

function progress(overrides: Partial<StudentProgress>): StudentProgress {
  return {
    studentId: "stu-1",
    totalQuizzesTaken: 0,
    averageScore: 0,
    weakTopics: [],
    masteredTopics: [],
    topicPerformances: [],
    recentQuizAttempts: [],
    scope: null,
    ...overrides,
  } as StudentProgress;
}

function topic(topicName: string, accuracyPercentage: number): TopicPerformance {
  return {
    topic: topicName,
    totalQuestions: 10,
    correctAnswers: Math.round((accuracyPercentage / 100) * 10),
    accuracyPercentage,
  };
}

describe("adaptive level helpers", () => {
  it("maps latest-attempt averages to level thresholds", () => {
    expect(levelForAverage(0)).toBe("Beginner");
    expect(levelForAverage(59)).toBe("Beginner");
    expect(levelForAverage(60)).toBe("Intermediate");
    expect(levelForAverage(79)).toBe("Intermediate");
    expect(levelForAverage(80)).toBe("Advanced");
    expect(levelForAverage(100)).toBe("Advanced");
  });

  it("clamps scores and handles non-finite values", () => {
    expect(clampScore(-10)).toBe(0);
    expect(clampScore(140)).toBe(100);
    expect(clampScore(Number.NaN)).toBe(0);
  });

  it("accepts the backend learningLevel and computes next milestone and difficulty", () => {
    const state = getAdaptiveLevelState(
      progress({
        totalQuizzesTaken: 2,
        averageScore: 70,
        learningLevel: "Intermediate",
        topicPerformances: [
          topic("Cells", 40),
          topic("Genetics", 70),
          topic("Evolution", 80),
        ],
      })
    );

    expect(state.level).toBe("Intermediate");
    expect(state.levelIndex).toBe(1);
    expect(state.nextLevel).toBe("Advanced");
    expect(state.nextThreshold).toBe(80);
    expect(state.pointsToNext).toBe(10);
    expect(state.nextMilestoneText).toContain("Reach 80%");
    expect(state.nextMilestoneText).toContain("10 points");
    expect(state.difficulty).toEqual({
      easy: 1,
      medium: 1,
      hard: 1,
      trackedTopics: 3,
      strongTopics: 2,
      needsReview: 1,
    });
  });

  it("falls back to the average score when learningLevel is missing", () => {
    const state = getAdaptiveLevelState(
      progress({ totalQuizzesTaken: 1, averageScore: 85 })
    );

    expect(state.level).toBe("Advanced");
    expect(state.nextLevel).toBeNull();
    expect(state.nextMilestoneText).toContain("Stay at 80%+");
  });

  it("shows calibration milestone when there are no attempts yet", () => {
    const state = getAdaptiveLevelState(undefined);

    expect(state.level).toBeNull();
    expect(state.hasAttempts).toBe(false);
    expect(state.nextMilestoneText).toBe("Take your first quiz to calibrate your level.");
    expect(state.difficulty.trackedTopics).toBe(0);
  });

  it("does not synthesize a blended level for all-subjects scope", () => {
    const state = getAdaptiveLevelState(
      progress({
        totalQuizzesTaken: 2,
        averageScore: 70,
        scope: {
          scopeId: "all",
          scopeType: "all",
          subjectId: null,
          subjectName: "All subjects",
          subjectCode: null,
        },
      })
    );

    expect(state.level).toBeNull();
    expect(state.hasAttempts).toBe(true);
    expect(state.nextMilestoneText).toBe("Select a subject above to see its adaptive level.");
  });

  it("counts points remaining for a beginner moving to intermediate", () => {
    const state = getAdaptiveLevelState(
      progress({ totalQuizzesTaken: 1, averageScore: 55, learningLevel: "Beginner" })
    );

    expect(state.nextLevel).toBe("Intermediate");
    expect(state.pointsToNext).toBe(5);
    expect(state.nextMilestoneText).toContain("Reach 60%");
    expect(state.nextMilestoneText).toContain("5 points");
  });

  it("maps BKT mastery thresholds separately from legacy average thresholds", () => {
    expect(levelForMastery(0)).toBe("Beginner");
    expect(levelForMastery(49.9)).toBe("Beginner");
    expect(levelForMastery(50)).toBe("Intermediate");
    expect(levelForMastery(69.9)).toBe("Intermediate");
    expect(levelForMastery(70)).toBe("Advanced");
    expect(levelForMastery(100)).toBe("Advanced");
    expect(LEARNING_LEVELS.map((entry) => entry.threshold)).toEqual([0, 50, 70]);
  });

  it("prefers BKT mastery over the legacy average for level and difficulty", () => {
    const state = getAdaptiveLevelState(
      progress({
        totalQuizzesTaken: 1,
        averageScore: 60,
        learningLevel: "Intermediate",
        subjectMasteryScore: 45.6,
        subjectLevel: "Beginner",
        bktMastery: {
          masteryPct: 45.6,
          level: "Beginner",
          topicCount: 3,
          chapterCount: 2,
          attemptCount: 6,
          lastUpdatedAt: "2026-05-01T10:00:00Z",
          topics: [
            { topicId: "t1", topicName: "Cells", pKnown: 0.456, masteryPct: 45.6, attemptCount: 3, correctCount: 2 },
            { topicId: "t2", topicName: "Genetics", pKnown: 0.8, masteryPct: 80, attemptCount: 2, correctCount: 2 },
            { topicId: "t3", topicName: "Ecology", pKnown: 0.25, masteryPct: 25, attemptCount: 1, correctCount: 0 },
          ],
          chapters: [],
        },
        // Accuracy is deliberately high everywhere: BKT must win over both the
        // legacy average and the accuracy-based topic counts.
        topicPerformances: [
          topic("Cells", 100),
          topic("Genetics", 100),
          topic("Ecology", 100),
        ],
      })
    );

    expect(state.levelSource).toBe("bkt");
    expect(state.level).toBe("Beginner");
    expect(state.masteryScore).toBe(45.6);
    expect(state.meterScore).toBe(45.6);
    expect(state.averageScore).toBe(60);
    expect(state.nextLevel).toBe("Intermediate");
    expect(state.nextThreshold).toBe(50);
    expect(state.pointsToNext).toBe(5);
    expect(state.nextMilestoneText).toContain("Reach 50% mastery");
    expect(state.nextMilestoneText).toContain("5 points");
    expect(state.difficulty).toEqual({
      easy: 1,
      medium: 1,
      hard: 1,
      trackedTopics: 3,
      strongTopics: 1,
      needsReview: 2,
    });
  });

  it("reports the BKT milestone text at the Advanced ceiling", () => {
    const state = getAdaptiveLevelState(
      progress({
        totalQuizzesTaken: 2,
        averageScore: 95,
        subjectLevel: "Advanced",
        bktMastery: {
          masteryPct: 75,
          level: "Advanced",
          topicCount: 1,
          chapterCount: 1,
          attemptCount: 4,
          lastUpdatedAt: "2026-05-01T10:00:00Z",
          topics: [
            { topicId: "t1", topicName: "Cells", pKnown: 0.75, masteryPct: 75, attemptCount: 4, correctCount: 4 },
          ],
          chapters: [],
        },
      })
    );

    expect(state.levelSource).toBe("bkt");
    expect(state.level).toBe("Advanced");
    expect(state.masteryScore).toBe(75);
    expect(state.nextLevel).toBeNull();
    expect(state.nextMilestoneText).toContain("Stay at 70%+ mastery");
  });

  it("falls back to legacy average data when BKT has no traced topics", () => {
    const state = getAdaptiveLevelState(
      progress({
        totalQuizzesTaken: 1,
        averageScore: 70,
        learningLevel: "Intermediate",
        bktMastery: {
          masteryPct: 0,
          level: "Beginner",
          topicCount: 0,
          chapterCount: 0,
          attemptCount: 0,
          lastUpdatedAt: "",
          topics: [],
          chapters: [],
        },
      })
    );

    expect(state.levelSource).toBe("average");
    expect(state.level).toBe("Intermediate");
    expect(state.masteryScore).toBeNull();
    expect(state.meterScore).toBe(70);
    expect(state.nextThreshold).toBe(80);
  });
});
