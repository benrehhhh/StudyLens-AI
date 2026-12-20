import { describe, expect, it } from "vitest";
import type { StudentProgress, TopicPerformance } from "../src/types";
import {
  clampScore,
  getAdaptiveLevelState,
  levelForAverage,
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
});
