import { useState } from "react";
import { AlertTriangle, CheckCircle2, ShieldCheck, X } from "lucide-react";
import type { Quiz } from "../../../types";

export interface ReviewResult {
  ok: boolean;
  code?: string;
  error?: string;
  errors?: string[];
  warnings?: string[];
}

interface ReviewQuizModalProps {
  quiz: Quiz;
  notice?: string | null;
  isSubmitting: boolean;
  onClose: () => void;
  onSubmit: (
    decision: "approve" | "reject",
    notes: string,
    acknowledgeWarnings: boolean
  ) => Promise<ReviewResult>;
}

export function ReviewQuizModal({
  quiz,
  notice,
  isSubmitting,
  onClose,
  onSubmit,
}: ReviewQuizModalProps) {
  const [notes, setNotes] = useState("");
  const [warnings, setWarnings] = useState<string[]>([]);
  const [acknowledged, setAcknowledged] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async (decision: "approve" | "reject") => {
    setFormError(null);
    setErrors([]);
    const result = await onSubmit(decision, notes.trim(), acknowledged);
    if (result.ok) return;
    if (result.code === "REVIEW_WARNINGS") {
      setWarnings(result.warnings || []);
      setFormError("Acknowledge these warnings to approve the quiz.");
      return;
    }
    setErrors(result.errors || []);
    setFormError(result.error || "Could not review this quiz.");
  };

  const questionCount = quiz.questions?.length || 0;

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto"
      onClick={(e) => {
        if (e.target === e.currentTarget && !isSubmitting) onClose();
      }}
    >
      <div className="bg-card border border-border p-6 rounded-2xl max-w-2xl w-full shadow-xl space-y-5 my-8 animate-in fade-in zoom-in-95">
        <div className="flex items-start justify-between pb-3 border-b border-border">
          <div className="flex items-center space-x-2">
            <div className="p-2 bg-structure text-primary dark:text-indigo-300 rounded-xl">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-base font-bold text-foreground">Review quiz before publishing</h3>
              <p className="text-xs text-muted-foreground">
                {quiz.title} · {questionCount} question{questionCount === 1 ? "" : "s"}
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

        {notice && (
          <p className="text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl px-3 py-2">
            {notice}
          </p>
        )}

        <div className="text-xs text-muted-foreground bg-muted/30 border border-border rounded-xl p-3 space-y-1">
          <p>
            <span className="font-bold text-foreground">Quality checks:</span> answer keys, duplicate
            options, repeated stems, and answer-key balance are validated automatically.
          </p>
          <p>
            Approving confirms a subject-matter expert has checked the content for accuracy and
            alignment with the lesson.
          </p>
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

        {warnings.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-start gap-2 text-xs text-amber-700 dark:text-amber-300 bg-amber-500/10 border border-amber-500/30 rounded-xl p-3">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Advisory warnings</p>
                <ul className="list-disc pl-4 space-y-1">
                  {warnings.map((warning) => (
                    <li key={warning}>{warning}</li>
                  ))}
                </ul>
              </div>
            </div>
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

        {errors.length > 0 && (
          <div className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-xl p-3 space-y-1">
            <p className="font-semibold flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" /> Blocking issues — fix these first
            </p>
            <ul className="list-disc pl-4 space-y-1">
              {errors.map((error) => (
                <li key={error}>{error}</li>
              ))}
            </ul>
          </div>
        )}

        {formError && !errors.length && !warnings.length && (
          <p className="text-xs text-rose-600 dark:text-rose-400">{formError}</p>
        )}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-border">
          <button
            onClick={onClose}
            disabled={isSubmitting}
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-border text-foreground hover:bg-muted/40 cursor-pointer disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            onClick={() => submit("reject")}
            disabled={isSubmitting}
            className="px-3 py-2 text-xs font-semibold rounded-xl border border-rose-500/40 text-rose-600 dark:text-rose-400 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
          >
            Reject &amp; unpublish
          </button>
          <button
            onClick={() => submit("approve")}
            disabled={isSubmitting}
            className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-xl bg-primary text-white hover:opacity-90 cursor-pointer disabled:opacity-50"
          >
            <CheckCircle2 className="w-4 h-4" />
            {isSubmitting ? "Saving…" : "Approve quiz"}
          </button>
        </div>
      </div>
    </div>
  );
}
