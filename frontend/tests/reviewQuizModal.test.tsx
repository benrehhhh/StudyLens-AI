import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewQuizModal } from "../src/pages/learning/assessment/ReviewQuizModal";
import type { Quiz, QuizQualityLoadResult } from "../src/types";

afterEach(cleanup);

const quiz = {
  id: "quiz-review-1",
  title: "AI Generated Quiz",
  quizType: "teacher",
  reviewStatus: "pending",
  questions: [
    {
      id: "q1",
      question: "Broken question?",
      type: "multiple_choice",
      options: ["Only one"],
      correctAnswer: 0,
      explanation: "Because.",
      bloomsLevel: "Understanding",
      difficulty: "easy",
      topicTag: "Topic A",
    },
    {
      id: "q2",
      question: "Warning question?",
      type: "multiple_choice",
      options: ["A", "B", "C", "D", "E"],
      correctAnswer: 0,
      explanation: "Because.",
      bloomsLevel: "Understanding",
      difficulty: "easy",
      topicTag: "Topic B",
    },
  ],
} as unknown as Quiz;

const emptyReport: QuizQualityLoadResult = {
  ok: true,
  report: { errors: [], warnings: [], issues: [] },
};

describe("ReviewQuizModal", () => {
  it("shows the quiz questions with inline error and warning highlights on open", async () => {
    const onLoadQuality = vi.fn().mockResolvedValue({
      ok: true,
      report: {
        errors: ["Item 1: multiple-choice item needs at least two options."],
        warnings: ["Item 2: more than four options (LMS/Aiken may only take A-D)."],
        issues: [
          {
            severity: "error",
            itemIndex: 0,
            questionId: "q1",
            message: "Item 1: multiple-choice item needs at least two options.",
          },
          {
            severity: "warning",
            itemIndex: 1,
            questionId: "q2",
            message: "Item 2: more than four options (LMS/Aiken may only take A-D).",
          },
        ],
      },
    } satisfies QuizQualityLoadResult);

    render(
      <ReviewQuizModal
        quiz={quiz}
        notice={null}
        isSubmitting={false}
        onLoadQuality={onLoadQuality}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    expect(screen.getByText("Broken question?")).toBeTruthy();
    expect(screen.getByText("Warning question?")).toBeTruthy();
    await waitFor(() =>
      expect(
        screen.getByText("Item 1: multiple-choice item needs at least two options.")
      ).toBeTruthy()
    );

    const firstCard = screen.getByTestId("review-question-0");
    const secondCard = screen.getByTestId("review-question-1");
    expect(firstCard.className).toContain("border-rose-500");
    expect(secondCard.className).toContain("border-amber-500");
    expect(screen.getByText("Blocking issue")).toBeTruthy();
    expect(screen.getByText("Warning")).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /approve quiz/i }) as HTMLButtonElement).disabled
    ).toBe(true);
    expect(screen.getByText("Fix the blocking issues before approving this quiz.")).toBeTruthy();
  });

  it("requires acknowledging warnings before approving", async () => {
    const onLoadQuality = vi.fn().mockResolvedValue({
      ok: true,
      report: {
        errors: [],
        warnings: ["Answer key is heavily skewed toward one option (4 of 4 items are option A)."],
        issues: [
          {
            severity: "warning",
            itemIndex: null,
            questionId: null,
            message: "Answer key is heavily skewed toward one option (4 of 4 items are option A).",
          },
        ],
      },
    } satisfies QuizQualityLoadResult);
    const onSubmit = vi.fn().mockResolvedValue({ ok: true });

    render(
      <ReviewQuizModal
        quiz={quiz}
        notice={null}
        isSubmitting={false}
        onLoadQuality={onLoadQuality}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />
    );

    await waitFor(() =>
      expect(
        screen.getByText("Answer key is heavily skewed toward one option (4 of 4 items are option A).")
      ).toBeTruthy()
    );
    const approve = screen.getByRole("button", { name: /approve quiz/i }) as HTMLButtonElement;
    expect(approve.disabled).toBe(true);

    fireEvent.click(screen.getByRole("checkbox"));
    expect(approve.disabled).toBe(false);

    fireEvent.click(approve);
    await waitFor(() =>
      expect(onSubmit).toHaveBeenLastCalledWith("approve", "", true)
    );
  });

  it("shows blocking quality errors returned on submit and disables approval", async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      ok: false,
      error: "This quiz has blocking quality issues.",
      errors: ["Item 1: multiple-choice item needs at least two options."],
      warnings: [],
      issues: [
        {
          severity: "error",
          itemIndex: 0,
          questionId: "q1",
          message: "Item 1: multiple-choice item needs at least two options.",
        },
      ],
    });

    render(
      <ReviewQuizModal
        quiz={quiz}
        notice={null}
        isSubmitting={false}
        onLoadQuality={vi.fn().mockResolvedValue(emptyReport)}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />
    );

    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: /approve quiz/i }) as HTMLButtonElement).disabled
      ).toBe(false)
    );
    fireEvent.click(screen.getByRole("button", { name: /approve quiz/i }));

    await waitFor(() =>
      expect(
        screen.getByText("Item 1: multiple-choice item needs at least two options.")
      ).toBeTruthy()
    );
    expect(
      (screen.getByRole("button", { name: /approve quiz/i }) as HTMLButtonElement).disabled
    ).toBe(true);
    expect(screen.getByTestId("review-question-0").className).toContain("border-rose-500");
  });

  it("shows a retry action when the quality report fails to load", async () => {
    const onLoadQuality = vi
      .fn()
      .mockResolvedValueOnce({ ok: false, error: "Could not check this quiz's quality." })
      .mockResolvedValueOnce(emptyReport);

    render(
      <ReviewQuizModal
        quiz={quiz}
        notice={null}
        isSubmitting={false}
        onLoadQuality={onLoadQuality}
        onClose={vi.fn()}
        onSubmit={vi.fn()}
      />
    );

    await waitFor(() =>
      expect(screen.getByText("Could not check this quiz's quality.")).toBeTruthy()
    );
    expect(
      (screen.getByRole("button", { name: /approve quiz/i }) as HTMLButtonElement).disabled
    ).toBe(true);

    fireEvent.click(screen.getByRole("button", { name: "Retry" }));

    await waitFor(() =>
      expect(screen.getByText(/All quality checks passed/i)).toBeTruthy()
    );
    expect(
      (screen.getByRole("button", { name: /approve quiz/i }) as HTMLButtonElement).disabled
    ).toBe(false);
  });
});
