import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuizCatalogCard } from "../src/pages/learning/assessment/QuizCatalogCard";
import type { Quiz, User } from "../src/types";

afterEach(cleanup);

const quiz = {
  id: "quiz-1",
  title: "Cell Biology",
  description: "",
  subjectId: "sub-1",
  subjectName: "Biology",
  createdById: "tea-1",
  createdByName: "Bob Teacher",
  quizType: "teacher",
  questions: [{ id: "q1" }],
  isPublished: false,
  passPercentage: 70,
  difficulty: "medium",
  reviewStatus: "pending",
  assessmentPhase: "post_test",
  createdAt: "2026-01-01T00:00:00Z",
} as unknown as Quiz;

const teacher = { id: "tea-1", name: "Bob Teacher", role: "teacher" } as unknown as User;

function renderCard(overrides: Partial<Parameters<typeof QuizCatalogCard>[0]> = {}) {
  const props = {
    quiz,
    saved: undefined,
    currentUser: teacher,
    onPreview: vi.fn(),
    onStartQuiz: vi.fn(),
    onTogglePublish: vi.fn(),
    onOpenAssignSubject: vi.fn(),
    onOpenEdit: vi.fn(),
    onRequestDelete: vi.fn(),
    onDownloadQuizPdf: vi.fn(),
    onDownloadQuiz: vi.fn(),
    onOpenReview: vi.fn(),
    ...overrides,
  };
  render(<QuizCatalogCard {...props} />);
  return props;
}

describe("QuizCatalogCard review and export actions", () => {
  it("shows the pending review badge and opens the review dialog", () => {
    const props = renderCard();
    expect(screen.getByText("Pending review")).toBeTruthy();
    expect(screen.getByText("Post-test")).toBeTruthy();

    fireEvent.click(screen.getByText("Review needed"));
    expect(props.onOpenReview).toHaveBeenCalledWith(quiz);
  });

});

describe("QuizCatalogCard Aiken export", () => {
  it("triggers the Aiken export action", () => {
    const props = renderCard();
    fireEvent.click(screen.getByTitle("Download quiz"));
    fireEvent.click(screen.getByTitle("Export to Aiken format (Moodle import)"));
    expect(props.onDownloadQuiz).toHaveBeenCalledWith(quiz, "aiken");
  });
});
