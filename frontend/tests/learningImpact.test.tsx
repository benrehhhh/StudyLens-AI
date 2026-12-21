import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { StudentLearningImpactCard } from "../src/components/StudentLearningImpactCard";
import { AttemptsDetail } from "../src/components/CardDetailModal";
import { CompletedAttemptView } from "../src/pages/learning/assessment/CompletedAttemptView";
import type { Quiz, QuizAttempt, StudentLearningImpact } from "../src/types";

afterEach(cleanup);

if (!window.matchMedia) {
  Object.defineProperty(window, "matchMedia", {
    writable: true,
    value: (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: vi.fn(),
      removeListener: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    }),
  });
}

const activeQuiz = (phase: Quiz["assessmentPhase"]) =>
  ({
    id: "qz-post",
    title: "Post-test",
    assessmentPhase: phase,
    questions: [],
  }) as unknown as Quiz;

const attempt = (overrides: Partial<QuizAttempt> = {}): QuizAttempt => ({
  id: "att-1",
  quizId: "qz-post",
  quizTitle: "Post-test",
  studentId: "stu-1",
  studentName: "Alice Smith",
  subjectId: "sub-1",
  subjectName: "Intro to CS",
  score: 2,
  maxScore: 2,
  totalPoints: 2,
  percentage: 100,
  passed: true,
  answers: [],
  feedback: [],
  weakTopics: [],
  strongTopics: [],
  submittedAt: "2026-02-01T10:00:00Z",
  completedAt: "2026-02-01T10:00:00Z",
  ...overrides,
});

const impact = (overrides: Partial<StudentLearningImpact> = {}): StudentLearningImpact => ({
  hasPre: true,
  hasPost: true,
  preScore: 40,
  postScore: 80,
  gain: 40,
  normalizedGain: 0.667,
  preQuizTitle: "Pre-test",
  postQuizTitle: "Post-test",
  preSubmittedAt: "2026-01-01T10:00:00Z",
  postSubmittedAt: "2026-02-01T10:00:00Z",
  perTopic: [
    { topic: "Topic A", preAccuracy: 50, postAccuracy: 100, gain: 50 },
    { topic: "Topic B", preAccuracy: 50, postAccuracy: 50, gain: 0 },
  ],
  ...overrides,
});

describe("StudentLearningImpactCard", () => {
  it("shows pre/post scores, gain, normalized gain, and topic growth", () => {
    render(<StudentLearningImpactCard impact={impact()} scopeLabel="Intro to CS" />);

    expect(screen.getByText("Your Learning Impact")).toBeInTheDocument();
    expect(screen.getByText("Pre-test vs post-test in Intro to CS")).toBeInTheDocument();
    expect(screen.getByText("40%")).toBeInTheDocument();
    expect(screen.getByText("80%")).toBeInTheDocument();
    expect(screen.getByText("+40 pts")).toBeInTheDocument();
    expect(screen.getByText("67%")).toBeInTheDocument();
    expect(screen.getByText("Topic A")).toBeInTheDocument();
    expect(screen.getByText("+50 pts")).toBeInTheDocument();
  });

  it("explains when only a post-test exists", () => {
    render(
      <StudentLearningImpactCard
        impact={impact({ hasPre: false, preScore: null, gain: null, normalizedGain: null, perTopic: [] })}
        scopeLabel="Intro to CS"
      />
    );

    expect(screen.getByText(/No pre-test baseline was recorded/)).toBeInTheDocument();
  });

  it("prompts for the post-test when only a pre-test exists", () => {
    render(
      <StudentLearningImpactCard
        impact={impact({ hasPost: false, postScore: null, gain: null, normalizedGain: null, perTopic: [] })}
        scopeLabel="Intro to CS"
      />
    );

    expect(screen.getByText(/Your pre-test baseline is 40%/)).toBeInTheDocument();
  });
});

describe("CompletedAttemptView learning-impact feedback", () => {
  it("shows the post-test banner and previous-attempt delta", () => {
    render(
      <CompletedAttemptView
        activeQuiz={activeQuiz("post_test")}
        completedAttempt={attempt({
          percentage: 80,
          previousAttempt: { percentage: 60, submittedAt: "2026-01-15T10:00:00Z" },
          delta: 20,
          learningImpact: {
            hasPre: true,
            preScore: 40,
            postScore: 80,
            gain: 40,
            normalizedGain: 0.667,
            preQuizTitle: "Pre-test",
            postQuizTitle: "Post-test",
          },
        })}
        returnTo={null}
        onBack={vi.fn()}
      />
    );

    expect(screen.getByText("Learning Impact — Post-test")).toBeInTheDocument();
    expect(screen.getByText(/Pre-test 40% → Post-test 80%/)).toBeInTheDocument();
    expect(screen.getByText(/Normalized gain 67%/)).toBeInTheDocument();
    expect(screen.getByText("Compared with your previous attempt")).toBeInTheDocument();
    expect(screen.getByText(/60% → 80% \(\+20 pts\)/)).toBeInTheDocument();
  });

  it("shows a first-attempt note when there is no earlier attempt", () => {
    render(
      <CompletedAttemptView
        activeQuiz={activeQuiz("practice")}
        completedAttempt={attempt({ percentage: 100 })}
        returnTo={null}
        onBack={vi.fn()}
      />
    );

    expect(screen.queryByText("Learning Impact — Post-test")).not.toBeInTheDocument();
    expect(screen.getByText(/First attempt on this quiz/)).toBeInTheDocument();
  });
});

describe("AttemptsDetail attempt deltas", () => {
  it("shows a delta chip next to the score", () => {
    render(
      <AttemptsDetail
        attempts={[
          {
            quizTitle: "Post-test",
            subjectName: "Intro to CS",
            percentage: 80,
            previousPercentage: 60,
            delta: 20,
          },
        ]}
      />
    );

    expect(screen.getByText("+20 pts vs prev")).toBeInTheDocument();
  });
});
