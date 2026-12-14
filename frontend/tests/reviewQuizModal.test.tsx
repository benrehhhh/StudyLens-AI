import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReviewQuizModal } from "../src/pages/learning/assessment/ReviewQuizModal";
import type { Quiz } from "../src/types";

afterEach(cleanup);

const quiz = {
  id: "quiz-review-1",
  title: "AI Generated Quiz",
  quizType: "teacher",
  reviewStatus: "pending",
  questions: [{ id: "q1" }, { id: "q2" }],
} as unknown as Quiz;

describe("ReviewQuizModal", () => {
  it("requires acknowledging warnings before approving", async () => {
    const onSubmit = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        code: "REVIEW_WARNINGS",
        warnings: ["Answer key is heavily skewed toward one option."],
      })
      .mockResolvedValueOnce({ ok: true });

    render(
      <ReviewQuizModal
        quiz={quiz}
        notice={null}
        isSubmitting={false}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />
    );

    fireEvent.click(screen.getByText("Approve quiz"));
    await waitFor(() =>
      expect(screen.getByText("Answer key is heavily skewed toward one option.")).toBeTruthy()
    );
    expect(onSubmit).toHaveBeenLastCalledWith("approve", "", false);

    fireEvent.click(screen.getByRole("checkbox"));
    fireEvent.click(screen.getByText("Approve quiz"));
    await waitFor(() =>
      expect(onSubmit).toHaveBeenLastCalledWith("approve", "", true)
    );
  });

  it("shows blocking quality errors", async () => {
    const onSubmit = vi.fn().mockResolvedValue({
      ok: false,
      error: "This quiz has blocking quality issues.",
      errors: ["Item 1: multiple-choice item needs at least two options."],
    });

    render(
      <ReviewQuizModal
        quiz={quiz}
        notice={null}
        isSubmitting={false}
        onClose={vi.fn()}
        onSubmit={onSubmit}
      />
    );

    fireEvent.click(screen.getByText("Approve quiz"));
    await waitFor(() =>
      expect(
        screen.getByText("Item 1: multiple-choice item needs at least two options.")
      ).toBeTruthy()
    );
  });
});
