import { useEffect, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  RefreshCw,
  ShieldCheck,
  X,
} from "lucide-react";
import type {
  Quiz,
  QuizQualityIssue,
  QuizQualityLoadResult,
  QuizQualityReport,
  QuizQuestion,
} from "../../../types";
import {
  questionTypeLabel,
  resolveOptionIndex,
  resolveTrueFalseIndex,
} from "./assessmentUtils";

export interface ReviewResult {
  ok: boolean;
  code?: string;
  error?: string;
  errors?: string[];
  warnings?: string[];
  issues?: QuizQualityIssue[];
}

interface ReviewQuizModalProps {
  quiz: Quiz;
  notice?: string | null;
  isSubmitting: boolean;
  onClose: () => void;
  onLoadQuality: (quiz: Quiz) => Promise<QuizQualityLoadResult>;
  onSubmit: (
    decision: "approve" | "reject",
    notes: string,
    acknowledgeWarnings: boolean
  ) => Promise<ReviewResult>;
}

function parseIssueMessage(
  severity: "error" | "warning",
  message: string,
  questions: QuizQuestion[]
): QuizQualityIssue {
  const match = /^Item\s+(\d+)\s*:/i.exec(message);
  const index = match ? Number(match[1]) - 1 : -1;
  const validIndex = Number.isInteger(index) && index >= 0 && index < questions.length;
  return {
    severity,
    itemIndex: validIndex ? index : null,
    questionId: validIndex ? questions[index]?.id ?? null : null,
    message,
  };
}

function buildIssuesFromMessages(
  errors: string[],
  warnings: string[],
  questions: QuizQuestion[]
): QuizQualityIssue[] {
  return [
    ...errors.map((message) => parseIssueMessage("error", message, questions)),
    ...warnings.map((message) => parseIssueMessage("warning", message, questions)),
  ];
}

function normalizeReport(report: QuizQualityReport, questions: QuizQuestion[]): QuizQualityReport {
  const errors = Array.isArray(report.errors) ? report.errors : [];
  const warnings = Array.isArray(report.warnings) ? report.warnings : [];
  const issues =
    Array.isArray(report.issues) && report.issues.length > 0
      ? report.issues
      : buildIssuesFromMessages(errors, warnings, questions);
  return { errors, warnings, issues };
}

function optionsForQuestion(q: QuizQuestion): string[] {
  if (Array.isArray(q.options) && q.options.length > 0) return q.options.map(String);
  if (q.type === "true_false") return ["True", "False"];
  return [];
}

function correctOptionIndexes(q: QuizQuestion): Set<number> {
  const options = optionsForQuestion(q);
  const raw = q.correctAnswer;
  const values = Array.isArray(raw) ? raw : [raw];
  const indexes = new Set<number>();
  if (q.type === "true_false" && (!Array.isArray(q.options) || q.options.length === 0)) {
    const idx = resolveTrueFalseIndex(raw);
    if (idx >= 0) indexes.add(idx);
    return indexes;
  }
  for (const value of values) {
    const idx = resolveOptionIndex(value as string | number, options);
    if (idx >= 0) indexes.add(idx);
  }
  return indexes;
}

function correctAnswerText(q: QuizQuestion): string {
  const options = optionsForQuestion(q);
  const raw = q.correctAnswer;
  if (q.type === "identification") {
    return String(raw ?? "").trim() || "Not set";
  }
  if (q.type === "true_false" && (!Array.isArray(q.options) || q.options.length === 0)) {
    const idx = resolveTrueFalseIndex(raw);
    if (idx === 0) return "True";
    if (idx === 1) return "False";
    return "Not set";
  }
  const values = Array.isArray(raw) ? raw : [raw];
  const parts = values
    .map((value) => {
      const idx = resolveOptionIndex(value as string | number, options);
      if (idx >= 0) return `${String.fromCharCode(65 + idx)}. ${options[idx]}`;
      if (value === null || value === undefined) return "";
      return String(value).trim();
    })
    .filter(Boolean);
  return parts.length > 0 ? parts.join(", ") : "Not set";
}

export function ReviewQuizModal({
  quiz,
  notice,
  isSubmitting,
  onClose,
  onLoadQuality,
  onSubmit,
}: ReviewQuizModalProps) {
  const [notes, setNotes] = useState("");
  const [report, setReport] = useState<QuizQualityReport | null>(null);
  const [loadingReport, setLoadingReport] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [acknowledged, setAcknowledged] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [reloadTick, setReloadTick] = useState(0);

  const questions = quiz.questions ?? [];

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      try {
        const result = await onLoadQuality(quiz);
        if (cancelled) return;
        if (result.ok && result.report) {
          setReport(normalizeReport(result.report, quiz.questions ?? []));
          setAcknowledged(false);
        } else {
          setReport(null);
          setLoadError(result.error || "Could not check this quiz's quality. Please try again.");
        }
      } catch {
        if (!cancelled) {
          setReport(null);
          setLoadError("Could not reach the server. Please try again.");
        }
      } finally {
        if (!cancelled) setLoadingReport(false);
      }
    };
    void run();
    return () => {
      cancelled = true;
    };
  }, [quiz, onLoadQuality, reloadTick]);

  const retryQuality = () => {
    setLoadingReport(true);
    setLoadError(null);
    setReport(null);
    setAcknowledged(false);
    setFormError(null);
    setReloadTick((tick) => tick + 1);
  };

  const issues = report?.issues ?? [];
  const errorIssues = issues.filter((issue) => issue.severity === "error");
  const warningIssues = issues.filter((issue) => issue.severity === "warning");
  const quizWideWarnings = warningIssues.filter((issue) => issue.itemIndex === null);
  const errorCount = errorIssues.length || report?.errors?.length || 0;
  const warningCount = warningIssues.length || report?.warnings?.length || 0;
  const hasErrors = errorCount > 0;
  const hasWarnings = warningCount > 0;

  const approveBlockReason = loadingReport
    ? "Running quality checks…"
    : loadError
      ? "Quality check unavailable. Retry before approving."
      : hasErrors
        ? "Fix the blocking issues before approving this quiz."
        : hasWarnings && !acknowledged
          ? "Acknowledge the warnings to approve this quiz."
          : null;
  const approveDisabled = isSubmitting || approveBlockReason !== null;

  const submit = async (decision: "approve" | "reject") => {
    setFormError(null);
    const result = await onSubmit(decision, notes.trim(), acknowledged);
    if (result.ok) return;
    if (result.issues || result.errors || result.warnings) {
      setReport((prev) => {
        const errors = result.errors ?? prev?.errors ?? [];
        const warnings = result.warnings ?? prev?.warnings ?? [];
        const nextIssues =
          Array.isArray(result.issues) && result.issues.length > 0
            ? result.issues
            : buildIssuesFromMessages(errors, warnings, questions);
        return { errors, warnings, issues: nextIssues };
      });
    }
    if (result.code === "REVIEW_WARNINGS") {
      setAcknowledged(false);
      setFormError("Acknowledge these warnings to approve the quiz.");
      return;
    }
    setFormError(result.error || "Could not review this quiz.");
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="bg-card border border-border rounded-2xl max-w-2xl w-full shadow-xl flex flex-col max-h-[90vh] my-8 animate-in fade-in zoom-in-95">
        <div className="flex items-start justify-between gap-3 p-5 pb-3 border-b border-border">
          <div className="flex items-center space-x-2 min-w-0">
            <div className="p-2 bg-structure text-primary dark:text-indigo-300 rounded-xl shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3 className="text-base font-bold text-foreground">Review quiz before publishing</h3>
              <p className="text-xs text-muted-foreground truncate">
                {quiz.title} · {questions.length} question{questions.length === 1 ? "" : "s"}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            disabled={isSubmitting}
            className="p-1 text-muted-foreground hover:text-foreground rounded-lg cursor-pointer disabled:opacity-50"
            aria-label="Close review dialog"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 py-4 overflow-y-auto space-y-4 flex-1">
          {notice && (
            <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
              {notice}
            </p>
          )}

          {loadingReport ? (
            <div className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5 text-xs text-muted-foreground">
              <RefreshCw className="w-4 h-4 animate-spin shrink-0" />
              <span>Checking quiz quality — errors and warnings will be highlighted on the questions below.</span>
            </div>
          ) : loadError ? (
            <div className="flex items-start justify-between gap-3 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5">
              <div className="flex items-start gap-2 text-xs text-rose-700 dark:text-rose-300">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{loadError}</span>
              </div>
              <button
                onClick={retryQuality}
                className="shrink-0 px-2.5 py-1 rounded-lg text-[11px] font-bold bg-card border border-border text-foreground hover:bg-muted/50 cursor-pointer"
              >
                Retry
              </button>
            </div>
          ) : report ? (
            <>
              {hasErrors ? (
                <div className="flex items-start gap-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2.5 text-xs text-rose-700 dark:text-rose-300">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    <p className="font-semibold">
                      {errorCount} blocking issue{errorCount === 1 ? "" : "s"} must be fixed before approval
                    </p>
                    <p className="text-rose-700/80 dark:text-rose-300/80">
                      Blocking issues are highlighted on the questions below.
                    </p>
                  </div>
                </div>
              ) : !hasWarnings ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-2.5 text-xs text-emerald-700 dark:text-emerald-300">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>All quality checks passed. Review the questions below and approve the quiz.</span>
                </div>
              ) : null}

              {hasWarnings && (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
                  <div className="flex items-center gap-2 text-xs font-semibold text-amber-700 dark:text-amber-300">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {warningCount} advisory warning{warningCount === 1 ? "" : "s"}
                    </span>
                  </div>
                  {quizWideWarnings.length > 0 && (
                    <ul className="list-disc pl-4 space-y-1 text-xs text-amber-700 dark:text-amber-300">
                      {quizWideWarnings.map((issue, idx) => (
                        <li key={`${issue.message}-${idx}`}>{issue.message}</li>
                      ))}
                    </ul>
                  )}
                  <p className="text-[11px] text-amber-700/80 dark:text-amber-300/80">
                    Review the highlighted questions below, then acknowledge the warnings to approve.
                  </p>
                  <label className="flex items-center gap-2 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={acknowledged}
                      onChange={(e) => setAcknowledged(e.target.checked)}
                      className="rounded border-border"
                    />
                    I have reviewed these warnings and accept the quiz.
                  </label>
                </div>
              )}
            </>
          ) : null}

          <div className="space-y-2.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
              Questions ({questions.length})
            </p>
            {questions.length === 0 ? (
              <div className="py-8 text-center text-xs text-muted-foreground border border-border rounded-xl bg-muted/30">
                No questions in this quiz yet.
              </div>
            ) : (
              questions.map((q, idx) => {
                const questionIssues = issues.filter((issue) => issue.itemIndex === idx);
                const qHasError = questionIssues.some((issue) => issue.severity === "error");
                const qHasWarning = questionIssues.some((issue) => issue.severity === "warning");
                const options = optionsForQuestion(q);
                const correctIndexes = correctOptionIndexes(q);
                const cardClass = qHasError
                  ? "border-rose-500/60 bg-rose-500/5 ring-1 ring-rose-500/20"
                  : qHasWarning
                    ? "border-amber-500/50 bg-amber-500/5"
                    : "border-border bg-muted/30";
                return (
                  <div
                    key={q.id || idx}
                    data-testid={`review-question-${idx}`}
                    className={`p-3.5 border rounded-xl space-y-2 ${cardClass}`}
                  >
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-bold text-foreground text-xs">Question {idx + 1}</span>
                        {qHasError && (
                          <span className="px-2 py-0.5 rounded-md bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[10px] font-bold uppercase tracking-wide">
                            Blocking issue
                          </span>
                        )}
                        {!qHasError && qHasWarning && (
                          <span className="px-2 py-0.5 rounded-md bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold uppercase tracking-wide">
                            Warning
                          </span>
                        )}
                      </div>
                      <span className="px-2 py-0.5 bg-structure text-primary dark:text-indigo-300 font-mono text-[10px] font-bold rounded uppercase tracking-wider">
                        {questionTypeLabel(q)}
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-foreground leading-snug">
                      {q.question || <span className="italic text-muted-foreground">(empty question text)</span>}
                    </p>

                    {options.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {options.map((opt, oIdx) => {
                          const isCorrect = correctIndexes.has(oIdx);
                          return (
                            <div
                              key={oIdx}
                              className={`flex items-start gap-1.5 text-xs rounded-lg px-2 py-1.5 border ${
                                isCorrect
                                  ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                  : "border-border/60 bg-card/60 text-muted-foreground"
                              }`}
                            >
                              <span className="font-bold">{String.fromCharCode(65 + oIdx)}.</span>
                              <span className="flex-1 min-w-0 break-words">
                                {opt || <span className="italic">(empty option)</span>}
                              </span>
                              {isCorrect && (
                                <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-label="Correct answer" />
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    <div className="flex items-start gap-1.5 text-[11px] text-emerald-700 dark:text-emerald-300">
                      <CheckCircle2 className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span className="break-words">
                        <span className="font-bold">Answer key:</span> {correctAnswerText(q)}
                      </span>
                    </div>

                    {q.explanation && (
                      <p className="text-[11px] text-muted-foreground leading-relaxed">
                        <span className="font-semibold text-foreground">Explanation:</span> {q.explanation}
                      </p>
                    )}

                    <div className="flex items-center gap-1.5 flex-wrap">
                      {q.topicTag && (
                        <span className="px-1.5 py-0.5 bg-primary/10 text-primary rounded text-[10px] font-bold uppercase tracking-wider">
                          {q.topicTag}
                        </span>
                      )}
                      {q.difficulty && (
                        <span className="px-1.5 py-0.5 bg-muted text-muted-foreground rounded text-[10px] font-bold uppercase tracking-wider">
                          {q.difficulty}
                        </span>
                      )}
                    </div>

                    {questionIssues.length > 0 && (
                      <div className="space-y-1 pt-2 border-t border-border/60">
                        {questionIssues.map((issue, issueIdx) => (
                          <div
                            key={`${issue.message}-${issueIdx}`}
                            className={`flex items-start gap-1.5 text-[11px] rounded-lg px-2 py-1.5 ${
                              issue.severity === "error"
                                ? "bg-rose-500/10 text-rose-700 dark:text-rose-300"
                                : "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                            }`}
                          >
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{issue.message}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>

          <div>
            <label className="block font-bold text-xs text-foreground mb-1">
              Review notes {quiz.reviewStatus === "rejected" ? "(explain what to fix)" : "(optional)"}
            </label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Item 4 answer key corrected; examples match the Week 3 lecture."
              className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary resize-none"
            />
          </div>

          {formError && (
            <p className="text-xs text-rose-600 dark:text-rose-400">{formError}</p>
          )}
        </div>

        <div className="pt-3 pb-5 px-5 border-t border-border space-y-2">
          {approveBlockReason && !isSubmitting && (
            <p className="text-[11px] text-muted-foreground">{approveBlockReason}</p>
          )}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <button
              onClick={onClose}
              disabled={isSubmitting}
              className="px-3 py-2 text-xs font-semibold rounded-xl border border-border text-foreground hover:bg-muted/40 cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              onClick={() => void submit("reject")}
              disabled={isSubmitting}
              className="px-3 py-2 text-xs font-semibold rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
            >
              Reject &amp; unpublish
            </button>
            <button
              onClick={() => void submit("approve")}
              disabled={approveDisabled}
              title={approveBlockReason ?? "Approve this quiz for publishing"}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-primary text-white hover:opacity-90 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <CheckCircle2 className="w-4 h-4" />
              {isSubmitting ? "Saving…" : "Approve quiz"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
