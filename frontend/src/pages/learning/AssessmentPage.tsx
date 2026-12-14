import React, { useState } from "react";
/* eslint-disable react-refresh/only-export-components */
import { Download, Loader2, X } from "lucide-react";
import { QuizCreateModal } from "../../components/QuizCreateModal";
import { ConfirmDialog } from "../../components/ConfirmDialog";
import { ActiveQuizView } from "./assessment/ActiveQuizView";
import { AssessmentCatalog } from "./assessment/AssessmentCatalog";
import { AssignQuizSubjectModal } from "./assessment/AssignQuizSubjectModal";
import { CompletedAttemptView } from "./assessment/CompletedAttemptView";
import { DeleteQuizModal } from "./assessment/DeleteQuizModal";
import { EditQuizModal } from "./assessment/EditQuizModal";
import { QuizPreviewModal } from "./assessment/QuizPreviewModal";
import { ReviewQuizModal } from "./assessment/ReviewQuizModal";
import { SatisfactionPrompt } from "./assessment/SatisfactionPrompt";
import { useAssessmentPage } from "./assessment/useAssessmentPage";
import { authFetch } from "../../utils/authFetch";

export { isQuizOverdue } from "./assessment/assessmentUtils";
export type { SavedQuizProgress } from "./assessment/assessmentUtils";

interface AssessmentPageProps {
  onNavigate: (tab: string) => void;
}

export const AssessmentPage: React.FC<AssessmentPageProps> = ({ onNavigate }) => {
  const assessment = useAssessmentPage();
  const [satisfactionDismissed, setSatisfactionDismissed] = useState<string | null>(null);
  const {
    currentUser,
    canManageCourseQuizzes,
    navigate,
    returnTo,
    quizzes,
    subjects,
    activeQuiz,
    setActiveQuiz,
    selectedSubjectFilter,
    setSelectedSubjectFilter,
    quizPage,
    setQuizPage,
    showCreateModal,
    setShowCreateModal,
    quizToDelete,
    setQuizToDelete,
    previewQuiz,
    setPreviewQuiz,
    assignQuiz,
    setAssignQuiz,
    assignQuizSubjectId,
    setAssignQuizSubjectId,
    isAssigningQuizSubject,
    assignQuizMsg,
    editingQuiz,
    editDiscardOpen,
    editTitle,
    setEditTitle,
    editDescription,
    setEditDescription,
    editSubjectId,
    setEditSubjectId,
    editQuizType,
    setEditQuizType,
    editTimeLimit,
    setEditTimeLimit,
    editLimitAttempts,
    setEditLimitAttempts,
    editAttempts,
    setEditAttempts,
    editRevealAnswers,
    setEditRevealAnswers,
    editDeadline,
    setEditDeadline,
    editLayoutMode,
    setEditLayoutMode,
    editQuestionsPerPage,
    setEditQuestionsPerPage,
    editAssessmentPhase,
    setEditAssessmentPhase,
    editGroupTag,
    setEditGroupTag,
    editTopics,
    setEditTopics,
    reviewQuiz,
    reviewNotice,
    isReviewing,
    openReviewQuiz,
    handleReviewQuiz,
    handleDownloadAiken,
    editQuestions,
    setEditQuestions,
    editQuestionListRef,
    editPromptRefs,
    setEditScrollTick,
    markEditDirty,
    currentQIndex,
    userAnswers,
    quizLayout,
    questionsPerPage,
    pageCount,
    currentPage,
    isLastPage,
    handleNextQuestion,
    handlePreviousQuestion,
    handleNextPage,
    handlePreviousPage,
    timeLeft,
    hintsByQuestion,
    hintErrorsByQuestion,
    hintLoadingFor,
    savedProgresses,
    completedAttempt,
    setCompletedAttempt,
    isSubmitting,
    submitError,
    setSubmitError,
    handleSubmitQuiz,
    handleStartQuiz,
    handleDiscardProgress,
    clearHintFor,
    handleSelectAnswer,
    handleToggleMultiAnswer,
    handleFetchHint,
    handleOpenEditModal,
    handleSaveEditQuiz,
    confirmEditDiscard,
    cancelEditDiscard,
    requestCloseEdit,
    handleTogglePublish,
    openAssignQuizSubject,
    handleAssignQuizSubject,
    handleConfirmDeleteQuiz,
    handleQuizCreated,
    visibleQuizzes,
  } = assessment;

  const [downloadQuizModal, setDownloadQuizModal] = useState(false);
  const [downloadQuizTitle, setDownloadQuizTitle] = useState("");
  const [downloadQuizId, setDownloadQuizId] = useState("");
  const [downloadingQuiz, setDownloadingQuiz] = useState(false);

  const handleDownloadQuizPdf = async (quizId: string, quizTitle: string) => {
    setDownloadQuizId(quizId);
    setDownloadQuizTitle(quizTitle);
    setDownloadQuizModal(true);
  };

  const handleConfirmDownloadQuizPdf = async () => {
    if (!downloadQuizId) return;
    setDownloadingQuiz(true);
    try {
      const res = await authFetch(`/api/quizzes/${encodeURIComponent(downloadQuizId)}/download-pdf`);
      if (!res.ok) throw new Error(`Server returned status ${res.status}`);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `${(downloadQuizTitle || "quiz").replace(/[^a-z0-9]/gi, "_").toLowerCase()}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      setDownloadQuizModal(false);
    } catch {
      // handled by toast in SubjectDetailPage-style; keep silent here to match pattern
    } finally {
      setDownloadingQuiz(false);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">

      {/* 1. ACTIVE QUIZ TAKING INTERFACE */}
      {activeQuiz && !completedAttempt && (
        <ActiveQuizView
          activeQuiz={activeQuiz}
          currentQIndex={currentQIndex}
          userAnswers={userAnswers}
          timeLeft={timeLeft}
          hintsByQuestion={hintsByQuestion}
          hintErrorsByQuestion={hintErrorsByQuestion}
          hintLoadingFor={hintLoadingFor}
          submitError={submitError}
          isSubmitting={isSubmitting}
          quizLayout={quizLayout}
          questionsPerPage={questionsPerPage}
          pageCount={pageCount}
          currentPage={currentPage}
          isLastPage={isLastPage}
          onPrevious={handlePreviousQuestion}
          onNext={handleNextQuestion}
          onPreviousPage={handlePreviousPage}
          onNextPage={handleNextPage}
          onSubmit={handleSubmitQuiz}
          onSelectAnswer={handleSelectAnswer}
          onToggleMultiAnswer={handleToggleMultiAnswer}
          onClearHint={clearHintFor}
          onFetchHint={handleFetchHint}
        />
      )}

      {/* DOWNLOAD QUIZ PDF */}
      <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-4" style={{ display: downloadQuizModal ? "flex" : "none" }}>
        <div className="bg-card border border-border p-6 rounded-2xl max-w-md w-full shadow-2xl space-y-4 animate-in fade-in zoom-in-95">
          <div className="flex items-center justify-between">
            <h3 className="text-base font-bold text-foreground">Download Quiz PDF</h3>
            <button onClick={() => setDownloadQuizModal(false)} className="p-1 text-muted-foreground hover:text-foreground rounded-lg">
              <X className="w-5 h-5" />
            </button>
          </div>
          <p className="text-xs text-muted-foreground">Downloading "{downloadQuizTitle}" as a formatted question sheet.</p>
          <div className="flex items-center justify-end space-x-2 pt-3 border-t border-border">
            <button onClick={() => setDownloadQuizModal(false)} className="px-4 py-2 bg-muted hover:bg-muted/80 text-foreground rounded-xl text-xs font-bold cursor-pointer">Cancel</button>
            <button onClick={handleConfirmDownloadQuizPdf} disabled={downloadingQuiz} className="px-4 py-2 bg-cta-gradient hover:brightness-110 text-white rounded-xl text-xs font-bold shadow-xs transition-all flex items-center space-x-1 disabled:opacity-60">
              {downloadingQuiz ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
              <span>{downloadingQuiz ? "Downloading..." : "Download PDF"}</span>
            </button>
          </div>
        </div>
      </div>

      {/* 2. COMPLETED ATTEMPT RESULTS VIEW */}
      {completedAttempt && (
        <div className="space-y-4">
          {activeQuiz &&
            currentUser?.role === "student" &&
            activeQuiz.assessmentPhase === "post_test" &&
            satisfactionDismissed !== activeQuiz.id && (
              <SatisfactionPrompt
                quiz={activeQuiz}
                onClose={() => setSatisfactionDismissed(activeQuiz.id)}
              />
            )}
          <CompletedAttemptView
            completedAttempt={completedAttempt}
            activeQuiz={activeQuiz!}
            returnTo={returnTo}
            onBack={() => {
              if (returnTo) {
                navigate(decodeURIComponent(returnTo));
                return;
              }
              setActiveQuiz(null);
              setCompletedAttempt(null);
              setSubmitError(null);
            }}
          />
        </div>
      )}

      {/* 3. CATALOG OF QUIZZES & ASSESSMENT TYPES */}
      {!activeQuiz && (
        <AssessmentCatalog
          quizzes={quizzes}
          subjects={subjects}
          selectedSubjectFilter={selectedSubjectFilter}
          onSubjectFilterChange={setSelectedSubjectFilter}
          quizPage={quizPage}
          onPageChange={setQuizPage}
          visibleQuizzes={visibleQuizzes}
          savedProgresses={savedProgresses}
          currentUser={currentUser}
          onShowCreate={() => setShowCreateModal(true)}
          onNavigateAi={() => onNavigate("ai-assistant")}
          onPreview={setPreviewQuiz}
          onStartQuiz={handleStartQuiz}
          onDiscardProgress={handleDiscardProgress}
          onTogglePublish={handleTogglePublish}
          onOpenAssignSubject={openAssignQuizSubject}
          onOpenEdit={handleOpenEditModal}
          onRequestDelete={setQuizToDelete}
          onDownloadQuizPdf={handleDownloadQuizPdf}
          onDownloadAiken={handleDownloadAiken}
          onOpenReview={openReviewQuiz}
        />
      )}

      {/* QUIZ PREVIEW MODAL (read-only view of a quiz's contents) */}
      {previewQuiz && (
        <QuizPreviewModal
          previewQuiz={previewQuiz}
          canManageCourseQuizzes={canManageCourseQuizzes}
          currentUser={currentUser}
          savedProgresses={savedProgresses}
          onClose={() => setPreviewQuiz(null)}
          onStartQuiz={handleStartQuiz}
          onTogglePublish={handleTogglePublish}
          onOpenAssignSubject={openAssignQuizSubject}
          onOpenEdit={handleOpenEditModal}
          onRequestDelete={setQuizToDelete}
        />
      )}

      {/* ASSIGN SUBJECT MODAL */}
      {assignQuiz && (
        <AssignQuizSubjectModal
          assignQuiz={assignQuiz}
          assignQuizSubjectId={assignQuizSubjectId}
          isAssigningQuizSubject={isAssigningQuizSubject}
          assignQuizMsg={assignQuizMsg}
          subjects={subjects}
          currentUser={currentUser}
          onSubjectChange={setAssignQuizSubjectId}
          onConfirm={handleAssignQuizSubject}
          onClose={() => setAssignQuiz(null)}
        />
      )}

      {/* DELETE CONFIRMATION MODAL */}
      {quizToDelete && (
        <DeleteQuizModal
          quizToDelete={quizToDelete}
          onClose={() => setQuizToDelete(null)}
          onConfirm={handleConfirmDeleteQuiz}
        />
      )}

      {/* EDIT QUIZ MODAL */}
      {editingQuiz && (
        <EditQuizModal
          editingQuiz={editingQuiz}
          subjects={subjects}
          currentUser={currentUser}
          editTitle={editTitle}
          setEditTitle={setEditTitle}
          editDescription={editDescription}
          setEditDescription={setEditDescription}
          editSubjectId={editSubjectId}
          setEditSubjectId={setEditSubjectId}
          editQuizType={editQuizType}
          setEditQuizType={setEditQuizType}
          editTimeLimit={editTimeLimit}
          setEditTimeLimit={setEditTimeLimit}
          editLimitAttempts={editLimitAttempts}
          setEditLimitAttempts={setEditLimitAttempts}
          editAttempts={editAttempts}
          setEditAttempts={setEditAttempts}
          editRevealAnswers={editRevealAnswers}
          setEditRevealAnswers={setEditRevealAnswers}
          editDeadline={editDeadline}
          setEditDeadline={setEditDeadline}
          editLayoutMode={editLayoutMode}
          setEditLayoutMode={setEditLayoutMode}
          editQuestionsPerPage={editQuestionsPerPage}
          setEditQuestionsPerPage={setEditQuestionsPerPage}
          editAssessmentPhase={editAssessmentPhase}
          setEditAssessmentPhase={setEditAssessmentPhase}
          editGroupTag={editGroupTag}
          setEditGroupTag={setEditGroupTag}
          editTopics={editTopics}
          setEditTopics={setEditTopics}
          editQuestions={editQuestions}
          setEditQuestions={setEditQuestions}
          editQuestionListRef={editQuestionListRef}
          editPromptRefs={editPromptRefs}
          setEditScrollTick={setEditScrollTick}
          markEditDirty={markEditDirty}
          requestCloseEdit={requestCloseEdit}
          handleSaveEditQuiz={handleSaveEditQuiz}
        />
      )}
      {reviewQuiz && (
        <ReviewQuizModal
          key={reviewQuiz.id}
          quiz={reviewQuiz}
          notice={reviewNotice}
          isSubmitting={isReviewing}
          onClose={() => {
            setReviewQuiz(null);
            setReviewNotice(null);
          }}
          onSubmit={(decision, notes, acknowledgeWarnings) =>
            handleReviewQuiz(reviewQuiz, decision, notes, acknowledgeWarnings)
          }
        />
      )}
      {showCreateModal && (
        <QuizCreateModal
          open={showCreateModal}
          onClose={() => setShowCreateModal(false)}
          onSaved={handleQuizCreated}
          subjects={subjects.filter(
            (sub) => currentUser?.role !== 'teacher' || sub.teacherId === currentUser.id
          )}
          currentUserId={currentUser?.id}
          currentUserName={currentUser?.name}
          canManageCourseQuizzes={canManageCourseQuizzes}
          defaultScope={canManageCourseQuizzes ? 'teacher' : 'student'}
        />
      )}

      <ConfirmDialog
        open={editDiscardOpen}
        title="Discard quiz changes?"
        message="You have modified this quiz and the changes have not been saved. If you leave now, your edits will be lost."
        confirmLabel="Discard & Leave"
        cancelLabel="Keep Editing"
        destructive
        onConfirm={confirmEditDiscard}
        onCancel={cancelEditDiscard}
      />
    </div>
  );
};
