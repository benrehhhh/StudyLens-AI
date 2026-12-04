import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { EditQuizModal } from "../src/pages/learning/assessment/EditQuizModal";
import type { Quiz } from "../src/types";

afterEach(cleanup);

const quiz = {
  id: "quiz-1",
  title: "Sample Quiz",
  quizType: "teacher",
  questions: [],
} as unknown as Quiz;

function renderModal(layoutMode: "one" | "scroll" | "paged") {
  return render(
    <EditQuizModal
      editingQuiz={quiz}
      subjects={[]}
      currentUser={null}
      editTitle="Sample Quiz"
      setEditTitle={vi.fn()}
      editDescription=""
      setEditDescription={vi.fn()}
      editSubjectId=""
      setEditSubjectId={vi.fn()}
      editQuizType="teacher"
      setEditQuizType={vi.fn()}
      editTimeLimit={15}
      setEditTimeLimit={vi.fn()}
      editLimitAttempts={false}
      setEditLimitAttempts={vi.fn()}
      editAttempts={3}
      setEditAttempts={vi.fn()}
      editRevealAnswers
      setEditRevealAnswers={vi.fn()}
      editDeadline=""
      setEditDeadline={vi.fn()}
      editLayoutMode={layoutMode}
      setEditLayoutMode={vi.fn()}
      editQuestionsPerPage={3}
      setEditQuestionsPerPage={vi.fn()}
      editQuestions={[]}
      setEditQuestions={vi.fn()}
      editQuestionListRef={{ current: null }}
      editPromptRefs={{ current: [] }}
      setEditScrollTick={vi.fn()}
      markEditDirty={vi.fn()}
      requestCloseEdit={vi.fn()}
      handleSaveEditQuiz={vi.fn()}
    />
  );
}

describe("EditQuizModal layout controls", () => {
  it("shows Questions Per Page only when the Paged layout is selected", () => {
    renderModal("paged");
    expect(screen.getByText("Questions Per Page")).toBeTruthy();
    cleanup();

    renderModal("scroll");
    expect(screen.queryByText("Questions Per Page")).toBeNull();
    cleanup();

    renderModal("one");
    expect(screen.queryByText("Questions Per Page")).toBeNull();
  });
});
