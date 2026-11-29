import { CheckSquare, Clock, X } from "lucide-react";
import type { Quiz, QuizQuestion } from "../../../types";
import {
  CORRECT_ANSWER_CARD_CLASS,
  formatTime,
  isQuestionAnswered,
  type QuizLayoutMode,
} from "./assessmentUtils";

interface ActiveQuizViewProps {
  activeQuiz: Quiz;
  currentQIndex: number;
  userAnswers: Record<string, unknown>;
  timeLeft: number;
  hintsByQuestion: Record<string, string>;
  hintErrorsByQuestion: Record<string, string>;
  hintLoadingFor: string | null;
  submitError: string | null;
  isSubmitting: boolean;
  quizLayout: QuizLayoutMode;
  questionsPerPage: number;
  pageCount: number;
  currentPage: number;
  isLastPage: boolean;
  onLayoutChange: (mode: QuizLayoutMode) => void;
  onQuestionsPerPageChange: (perPage: number) => void;
  onPrevious: () => void;
  onNext: () => void;
  onPreviousPage: () => void;
  onNextPage: () => void;
  onSubmit: () => void;
  onSelectAnswer: (qId: string, answer: unknown) => void;
  onToggleMultiAnswer: (qId: string, optionIndex: number) => void;
  onClearHint: (key: string) => void;
  onFetchHint: (question: QuizQuestion) => void;
}

interface QuestionCardProps {
  question: QuizQuestion;
  index: number;
  total: number;
  userAnswers: Record<string, unknown>;
  hint?: string;
  hintError?: string;
  isHintLoading: boolean;
  isTeacherQuiz: boolean;
  hintKey: string;
  onSelectAnswer: (qId: string, answer: unknown) => void;
  onToggleMultiAnswer: (qId: string, optionIndex: number) => void;
  onClearHint: (key: string) => void;
  onFetchHint: (question: QuizQuestion) => void;
}

function QuestionCard({
  question,
  index,
  total,
  userAnswers,
  hint,
  hintError,
  isHintLoading,
  isTeacherQuiz,
  hintKey,
  onSelectAnswer,
  onToggleMultiAnswer,
  onClearHint,
  onFetchHint,
}: QuestionCardProps) {
  const isMulti = question.multipleCorrect ?? Array.isArray(question.correctAnswer);
  const saved = userAnswers[question.id];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="font-bold text-foreground">
          Question {index + 1} of {total}
        </span>
      </div>

      <h3 className="text-base font-bold text-foreground">{question.question}</h3>

      {isMulti && (
        <p className="text-[11px] font-bold text-primary dark:text-indigo-300 flex items-center space-x-1.5">
          <CheckSquare className="w-3.5 h-3.5" />
          <span>Select all correct answers that apply.</span>
        </p>
      )}

      {question.options && question.options.length > 0 ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2">
          {question.options.map((opt, oIdx) => {
            const isSelected = isMulti
              ? Array.isArray(saved) && (saved as number[]).includes(oIdx)
              : saved === oIdx;
            return (
              <button
                key={oIdx}
                onClick={() => {
                  if (isMulti) {
                    onToggleMultiAnswer(question.id, oIdx);
                  } else {
                    onSelectAnswer(question.id, oIdx);
                  }
                }}
                className={`p-3.5 rounded-xl border text-left text-xs font-semibold transition-all flex items-center justify-between cursor-pointer ${
                  isSelected
                    ? CORRECT_ANSWER_CARD_CLASS
                    : "bg-muted/40 border-border text-foreground hover:bg-muted"
                }`}
              >
                <span>
                  <span className="font-bold mr-2">{String.fromCharCode(65 + oIdx)}.</span>
                  {opt}
                </span>
              </button>
            );
          })}
        </div>
      ) : (
        <div className="pt-2">
          <textarea
            rows={3}
            value={(saved as string) || ""}
            onChange={(e) => onSelectAnswer(question.id, e.target.value)}
            placeholder="Type your open answer here..."
            className="w-full p-3 border border-border bg-muted/30 rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
          />
        </div>
      )}

      {/* Study Hint Section - DISABLED FOR TEACHER QUIZZES */}
      <div className="pt-2">
        {!isTeacherQuiz && hint ? (
          <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-xl text-xs text-amber-800 dark:text-amber-200 space-y-1">
            <span className="font-bold flex items-center justify-between gap-2 text-amber-600 dark:text-amber-400">
              <span>Study Hint</span>
              <button
                type="button"
                onClick={() => onClearHint(hintKey)}
                aria-label="Dismiss hint"
                className="p-0.5 rounded hover:bg-amber-500/20 cursor-pointer"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </span>
            <p className="leading-relaxed">{hint}</p>
          </div>
        ) : !isTeacherQuiz ? (
          <div className="space-y-1">
            <button
              onClick={() => onFetchHint(question)}
              disabled={isHintLoading}
              className="px-3 py-1.5 bg-muted hover:bg-amber-500/10 text-muted-foreground hover:text-amber-600 dark:hover:text-amber-400 rounded-lg text-xs font-semibold transition-all flex items-center space-x-1.5 cursor-pointer disabled:opacity-60"
            >
              <span>{isHintLoading ? "Fetching hint..." : "Get a hint"}</span>
            </button>
            {hintError && (
              <p className="text-[11px] text-rose-600 dark:text-rose-400 leading-relaxed">
                {hintError}
              </p>
            )}
          </div>
        ) : null}
      </div>
    </div>
  );
}

const LAYOUT_OPTIONS: { mode: QuizLayoutMode; label: string }[] = [
  { mode: "single", label: "One" },
  { mode: "scroll", label: "Scroll" },
  { mode: "paged", label: "Pages" },
];

export function ActiveQuizView({
  activeQuiz,
  currentQIndex,
  userAnswers,
  timeLeft,
  hintsByQuestion,
  hintErrorsByQuestion,
  hintLoadingFor,
  submitError,
  isSubmitting,
  quizLayout,
  questionsPerPage,
  pageCount,
  currentPage,
  isLastPage,
  onLayoutChange,
  onQuestionsPerPageChange,
  onPrevious,
  onNext,
  onPreviousPage,
  onNextPage,
  onSubmit,
  onSelectAnswer,
  onToggleMultiAnswer,
  onClearHint,
  onFetchHint,
}: ActiveQuizViewProps) {
  const isTeacherQuiz =
    (activeQuiz.quizType ||
      (activeQuiz.createdById?.startsWith("usr-teacher") ? "teacher" : "student")) === "teacher";
  const total = activeQuiz.questions.length;

  const hintKeyFor = (q: QuizQuestion, index: number) => `${activeQuiz.id}:${q.id || index}`;
  const renderCard = (q: QuizQuestion, index: number) => {
    const key = hintKeyFor(q, index);
    return (
      <QuestionCard
        key={q.id || index}
        question={q}
        index={index}
        total={total}
        userAnswers={userAnswers}
        hint={hintsByQuestion[key]}
        hintError={hintErrorsByQuestion[key]}
        isHintLoading={hintLoadingFor === key}
        isTeacherQuiz={isTeacherQuiz}
        hintKey={key}
        onSelectAnswer={onSelectAnswer}
        onToggleMultiAnswer={onToggleMultiAnswer}
        onClearHint={onClearHint}
        onFetchHint={onFetchHint}
      />
    );
  };

  const answeredCount = activeQuiz.questions.filter((q) =>
    isQuestionAnswered(q, userAnswers[q.id])
  ).length;
  const currentQuestion = activeQuiz.questions[currentQIndex];
  const currentAnswered = currentQuestion
    ? isQuestionAnswered(currentQuestion, userAnswers[currentQuestion.id])
    : false;

  const perPage = Math.max(1, questionsPerPage);
  const pageStart = (currentPage - 1) * perPage;
  const pageQuestions = activeQuiz.questions.slice(pageStart, pageStart + perPage);
  const pageUnanswered = pageQuestions.some(
    (q) => !isQuestionAnswered(q, userAnswers[q.id])
  );

  const progressPercent =
    quizLayout === "paged"
      ? (currentPage / pageCount) * 100
      : quizLayout === "scroll"
        ? (total > 0 ? (answeredCount / total) * 100 : 0)
        : ((currentQIndex + 1) / Math.max(total, 1)) * 100;

  return (
    <div className="bg-card rounded-2xl border border-border shadow-xs overflow-hidden space-y-0">
      {/* Top Header Bar */}
      <div className="bg-card border-b border-border p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="flex items-center space-x-2">
            <span className="px-2.5 py-0.5 bg-structure text-structure-foreground rounded-md text-[10px] font-bold uppercase tracking-wider">
              {activeQuiz.subjectName}
            </span>
          </div>
          <h2 className="text-lg font-bold mt-1 text-foreground">{activeQuiz.title}</h2>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="flex items-center gap-1 p-1 bg-muted rounded-xl">
            {LAYOUT_OPTIONS.map(({ mode, label }) => (
              <button
                key={mode}
                type="button"
                onClick={() => onLayoutChange(mode)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition-colors cursor-pointer ${
                  quizLayout === mode
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {quizLayout === "paged" && (
            <label className="flex items-center gap-1.5 text-[11px] text-muted-foreground font-semibold">
              Per page
              <select
                value={questionsPerPage}
                onChange={(e) => onQuestionsPerPageChange(Number(e.target.value))}
                className="px-2 py-1 rounded-lg border border-border bg-card text-foreground text-[11px] font-bold cursor-pointer"
              >
                {[1, 2, 3, 5, 10].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}

          <div className="flex items-center space-x-2 px-3.5 py-1.5 bg-amber-500/10 text-amber-600 dark:text-amber-400 rounded-xl font-mono text-base font-bold border border-amber-500/30">
            <Clock className="w-4 h-4 text-amber-500" />
            <span>{formatTime(timeLeft)}</span>
          </div>
        </div>
      </div>

      {/* Progress Bar */}
      <div className="w-full bg-muted h-1.5">
        <div
          className="bg-primary h-full transition-all duration-300"
          style={{ width: `${Math.min(100, progressPercent)}%` }}
        ></div>
      </div>

      {/* Active Question Body */}
      <div className="p-6 space-y-6">
        {quizLayout === "scroll" && (
          <>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-semibold">
                {answeredCount} of {total} answered
              </span>
            </div>
            <div className="space-y-8">
              {activeQuiz.questions.map((q, idx) => (
                <div key={q.id || idx} className="pb-6 border-b border-border last:border-b-0 last:pb-0">
                  {renderCard(q, idx)}
                </div>
              ))}
            </div>
          </>
        )}

        {quizLayout === "paged" && (
          <>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span className="font-bold text-foreground">
                Page {currentPage} of {pageCount}
              </span>
              <span>
                Questions {pageStart + 1}–{pageStart + pageQuestions.length} of {total}
              </span>
            </div>
            <div className="space-y-8">
              {pageQuestions.map((q, idx) => (
                <div key={q.id || pageStart + idx} className="pb-6 border-b border-border last:border-b-0 last:pb-0">
                  {renderCard(q, pageStart + idx)}
                </div>
              ))}
            </div>
          </>
        )}

        {quizLayout === "single" && currentQuestion && renderCard(currentQuestion, currentQIndex)}

        {submitError && (
          <div className="mt-3 p-3 bg-rose-500/10 border border-rose-500/20 rounded-xl text-xs text-rose-700 dark:text-rose-300 font-medium">
            {submitError}
          </div>
        )}

        {/* Navigation */}
        {quizLayout === "scroll" ? (
          <div className="flex items-center justify-between pt-4 border-t border-border">
            <span className="text-[11px] text-muted-foreground font-semibold">
              {total - answeredCount > 0
                ? `${total - answeredCount} question${total - answeredCount === 1 ? "" : "s"} left unanswered`
                : "All questions answered"}
            </span>
            <button
              onClick={onSubmit}
              disabled={isSubmitting}
              className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
            >
              {isSubmitting ? "Submitting..." : "Submit Assessment"}
            </button>
          </div>
        ) : quizLayout === "paged" ? (
          <div className="pt-4 border-t border-border space-y-2">
            {pageUnanswered && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                Answer all questions on this page to continue.
              </p>
            )}
            <div className="flex items-center justify-between">
              <button
                onClick={onPreviousPage}
                disabled={currentPage <= 1}
                className="px-4 py-2 border border-border text-foreground rounded-xl text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                Previous Page
              </button>

              {isLastPage ? (
                <button
                  onClick={onSubmit}
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
                >
                  {isSubmitting ? "Submitting..." : "Submit Assessment"}
                </button>
              ) : (
                <button
                  onClick={onNextPage}
                  className={`px-5 py-2 rounded-xl text-xs font-bold shadow-xs cursor-pointer ${
                    pageUnanswered
                      ? "bg-muted text-muted-foreground"
                      : "bg-cta-gradient hover:brightness-110 text-white"
                  }`}
                >
                  Next Page →
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="pt-4 border-t border-border space-y-2">
            {!currentAnswered && (
              <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold">
                Answer this question to continue.
              </p>
            )}
            <div className="flex items-center justify-between">
              <button
                onClick={onPrevious}
                disabled={currentQIndex === 0}
                className="px-4 py-2 border border-border text-foreground rounded-xl text-xs font-bold disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>

              {currentQIndex < total - 1 ? (
                <button
                  onClick={onNext}
                  className={`px-5 py-2 rounded-xl text-xs font-bold shadow-xs cursor-pointer ${
                    currentAnswered
                      ? "bg-cta-gradient hover:brightness-110 text-white"
                      : "bg-muted text-muted-foreground"
                  }`}
                >
                  Next Question →
                </button>
              ) : (
                <button
                  onClick={onSubmit}
                  disabled={isSubmitting}
                  className="px-5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl text-xs font-bold shadow-md cursor-pointer"
                >
                  {isSubmitting ? "Submitting..." : "Submit Assessment"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
