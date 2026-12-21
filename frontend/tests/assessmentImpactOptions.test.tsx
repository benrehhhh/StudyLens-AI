import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { QuizCreateModal } from "../src/components/QuizCreateModal";
import { EditQuizModal } from "../src/pages/learning/assessment/EditQuizModal";
import type { Quiz } from "../src/types";

vi.mock("../src/context/ToastContext", () => ({
  useToast: () => ({ showToast: vi.fn() }),
}));

afterEach(cleanup);

const quiz = {
  id: "quiz-1",
  title: "Sample Quiz",
  quizType: "teacher",
  questions: [],
} as unknown as Quiz;

describe("assessment impact options", () => {
  it("hides Class Group and Retention in the create modal", () => {
    render(
      <QuizCreateModal
        open
        onClose={vi.fn()}
        onSaved={vi.fn()}
        subjects={[]}
        currentUserId="tea-1"
        currentUserName="Bob Teacher"
        canManageCourseQuizzes
        defaultScope="teacher"
      />
    );

    expect(screen.getByText("Learning-Impact Phase")).toBeInTheDocument();
    expect(screen.queryByText("Class Group")).toBeNull();
    expect(screen.queryByText(/Retention/)).toBeNull();
    expect(screen.getByRole("option", { name: "Pre-test (baseline)" })).toBeInTheDocument();
    expect(screen.getByRole("option", { name: "Post-test (after instruction)" })).toBeInTheDocument();
  });

  it("hides Class Group and Retention in the edit modal", () => {
    render(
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
        editLayoutMode="paged"
        setEditLayoutMode={vi.fn()}
        editQuestionsPerPage={3}
        setEditQuestionsPerPage={vi.fn()}
        editAssessmentPhase="practice"
        setEditAssessmentPhase={vi.fn()}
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

    expect(screen.getByDisplayValue("Practice / Regular quiz")).toBeInTheDocument();
    expect(screen.queryByText("Class Group")).toBeNull();
    expect(screen.queryByText(/Retention/)).toBeNull();
  });
});
