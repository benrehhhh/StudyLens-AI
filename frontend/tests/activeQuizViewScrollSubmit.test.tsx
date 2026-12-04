import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ActiveQuizView } from "../src/pages/learning/assessment/ActiveQuizView";
import type { Quiz, QuizQuestion } from "../src/types";

afterEach(cleanup);

const questions: QuizQuestion[] = [
  {
    id: "q1",
    question: "Question one?",
    type: "multiple_choice",
    options: ["A", "B"],
    correctAnswer: 0,
    explanation: "",
    bloomsLevel: "Remembering",
    difficulty: "easy",
    topicTag: "Topic",
  },
  {
    id: "q2",
    question: "Question two?",
    type: "multiple_choice",
    options: ["A", "B"],
    correctAnswer: 1,
    explanation: "",
    bloomsLevel: "Remembering",
    difficulty: "easy",
    topicTag: "Topic",
  },
];

const quiz: Quiz = {
  id: "quiz-1",
  title: "Sample Quiz",
  description: "",
  subjectId: "subject-1",
  subjectName: "Subject",
  createdById: "usr-student-1",
  createdByName: "Student",
  questions,
  isPublished: true,
  passPercentage: 75,
  difficulty: "easy",
  createdAt: new Date().toISOString(),
};

function renderScrollQuiz(userAnswers: Record<string, unknown>, onSubmit = vi.fn()) {
  const props = {
    activeQuiz: quiz,
    currentQIndex: 0,
    userAnswers,
    timeLeft: 600,
    hintsByQuestion: {},
    hintErrorsByQuestion: {},
    hintLoadingFor: null,
    submitError: null,
    isSubmitting: false,
    quizLayout: "scroll" as const,
    questionsPerPage: 1,
    pageCount: 1,
    currentPage: 1,
    isLastPage: true,
    onPrevious: vi.fn(),
    onNext: vi.fn(),
    onPreviousPage: vi.fn(),
    onNextPage: vi.fn(),
    onSubmit,
    onSelectAnswer: vi.fn(),
    onToggleMultiAnswer: vi.fn(),
    onClearHint: vi.fn(),
    onFetchHint: vi.fn(),
  };

  return { ...render(<ActiveQuizView {...props} />), props };
}

describe("ActiveQuizView scroll-layout submit gating", () => {
  it("keeps the submit button disabled until all questions are answered", () => {
    const { rerender, props } = renderScrollQuiz({});
    const button = screen.getByRole("button", { name: "Submit Assessment" });

    expect(button).toBeDisabled();

    rerender(<ActiveQuizView {...props} userAnswers={{ q1: 0 }} />);
    expect(button).toBeDisabled();

    rerender(<ActiveQuizView {...props} userAnswers={{ q1: 0, q2: 1 }} />);
    expect(button).toBeEnabled();
  });

  it("submits once every scroll-layout question is answered", () => {
    const onSubmit = vi.fn();
    renderScrollQuiz({ q1: 0, q2: 1 }, onSubmit);

    fireEvent.click(screen.getByRole("button", { name: "Submit Assessment" }));

    expect(onSubmit).toHaveBeenCalledTimes(1);
  });
});
