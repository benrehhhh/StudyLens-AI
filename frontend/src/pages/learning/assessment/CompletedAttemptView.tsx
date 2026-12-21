import { CheckCircle2, TrendingUp, XCircle } from "lucide-react";
import { motion } from "motion/react";
import { CountUp } from "../../../components/ui/count-up";
import type { Quiz, QuizAttempt, QuizFeedbackItem } from "../../../types";
import { feedbackCorrectText, feedbackUserAnswerText } from "./assessmentUtils";

interface CompletedAttemptViewProps {
  completedAttempt: QuizAttempt;
  activeQuiz: Quiz;
  returnTo: string | null;
  onBack: () => void;
}

function ScoreRing({ percentage }: { percentage: number }) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const pct = Math.max(0, Math.min(100, percentage));
  return (
    <div className="relative mx-auto h-36 w-36">
      <svg viewBox="0 0 120 120" className="h-full w-full -rotate-90" aria-hidden>
        <defs>
          <linearGradient id="score-ring" x1="0" x2="1">
            <stop offset="0%" stopColor="#4f46e5" />
            <stop offset="100%" stopColor="#10b981" />
          </linearGradient>
        </defs>
        <circle cx="60" cy="60" r={r} fill="none" strokeWidth="10" className="stroke-muted" />
        <motion.circle
          cx="60"
          cy="60"
          r={r}
          fill="none"
          strokeWidth="10"
          strokeLinecap="round"
          stroke="url(#score-ring)"
          strokeDasharray={c}
          initial={{ strokeDashoffset: c }}
          animate={{ strokeDashoffset: c * (1 - pct / 100) }}
          transition={{ duration: 1, ease: [0.2, 0.8, 0.2, 1] }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center text-3xl font-black text-foreground">
        <CountUp value={Math.round(pct)} suffix="%" duration={1000} />
      </div>
    </div>
  );
}

const CONFETTI_COLORS = ["#4f46e5", "#6366f1", "#10b981", "#34d399", "#c7d2fe"];

function Confetti() {
  return (
    <div className="pointer-events-none absolute inset-x-0 -top-2 h-0 overflow-visible" aria-hidden>
      {Array.from({ length: 28 }, (_, i) => (
        <span
          key={i}
          className="confetti-piece"
          style={{
            left: `${(i * 37) % 100}%`,
            background: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
            animationDelay: `${(i % 7) * 60}ms`,
            ["--drift" as string]: `${((i * 53) % 80) - 40}px`,
          }}
        />
      ))}
    </div>
  );
}

export function CompletedAttemptView({ completedAttempt, activeQuiz, returnTo, onBack }: CompletedAttemptViewProps) {
  // Questions are shuffled per attempt, but the grader returns feedback in the
  // quiz's stored order. Reorder feedback to match the order the student saw.
  const orderedFeedback: QuizFeedbackItem[] = (() => {
    const feedback = completedAttempt.feedback || [];
    if (feedback.length === 0) return feedback;
    const byId = new Map(feedback.map((fb) => [fb.questionId, fb]));
    const ordered = activeQuiz.questions
      .map((q) => byId.get(q.id))
      .filter((fb): fb is QuizFeedbackItem => Boolean(fb));
    const used = new Set(ordered.map((fb) => fb.questionId));
    const extras = feedback.filter((fb) => !used.has(fb.questionId));
    return [...ordered, ...extras];
  })();

  const postTestImpact =
    activeQuiz.assessmentPhase === "post_test" ? completedAttempt.learningImpact : undefined;
  const previousAttempt = completedAttempt.previousAttempt;
  const attemptDelta =
    completedAttempt.delta ??
    (previousAttempt
      ? Math.round((completedAttempt.percentage - previousAttempt.percentage) * 10) / 10
      : null);

  return (
    <div className="bg-card p-6 rounded-2xl border border-border shadow-xs space-y-6">
      <div className="relative text-center space-y-3 border-b border-border pb-5">
        {completedAttempt.percentage >= 80 && <Confetti />}
        <ScoreRing percentage={completedAttempt.percentage} />
        <h2 className="text-2xl font-black text-foreground">
          {completedAttempt.percentage >= 80 ? "Great work!" : completedAttempt.percentage >= 50 ? "Assessment completed" : "Keep practicing"}
        </h2>
        <p className="text-base font-bold text-primary">
          {completedAttempt.score} / {completedAttempt.totalPoints} points
        </p>
        <p className="text-xs text-muted-foreground">
          Submitted on {new Date(completedAttempt.submittedAt).toLocaleString()}
</p>
      </div>

      {postTestImpact && (
        <div
          className={`rounded-2xl border p-4 flex flex-col sm:flex-row sm:items-center gap-3 ${
            postTestImpact.hasPre &&
            postTestImpact.preScore !== null &&
            postTestImpact.postScore !== null
              ? "bg-primary/5 border-primary/30"
              : "bg-muted/30 border-border"
          }`}
        >
          <div className="p-2 rounded-xl bg-primary/10 text-primary shrink-0">
            <TrendingUp className="w-5 h-5" />
          </div>
          <div className="space-y-1">
            <p className="text-xs font-bold text-foreground">Learning Impact — Post-test</p>
            {postTestImpact.hasPre &&
            postTestImpact.preScore !== null &&
            postTestImpact.postScore !== null ? (
              <>
                <p className="text-sm font-black text-foreground tabular-nums">
                  Pre-test {postTestImpact.preScore}% → Post-test {postTestImpact.postScore}%
                  <span
                    className={`ml-2 ${
                      (postTestImpact.gain ?? 0) >= 0
                        ? "text-emerald-600 dark:text-emerald-400"
                        : "text-rose-600"
                    }`}
                  >
                    {(postTestImpact.gain ?? 0) >= 0 ? "+" : ""}
                    {postTestImpact.gain} pts
                  </span>
                </p>
                <p className="text-[11px] text-muted-foreground">
                  Normalized gain {Math.round((postTestImpact.normalizedGain ?? 0) * 100)}% of the possible
                  improvement
                  {postTestImpact.preQuizTitle ? ` · baseline: ${postTestImpact.preQuizTitle}` : ""}
                </p>
              </>
            ) : (
              <p className="text-[11px] text-muted-foreground">
                No pre-test baseline was recorded for this subject yet, so growth can't be calculated.
              </p>
            )}
          </div>
        </div>
      )}

      {previousAttempt ? (
        <div className="rounded-2xl border border-border bg-muted/20 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <p className="text-xs font-bold text-foreground">Compared with your previous attempt</p>
            <p className="text-[11px] text-muted-foreground">
              {previousAttempt.submittedAt
                ? new Date(previousAttempt.submittedAt).toLocaleString()
                : "Earlier attempt"}{" "}
              · {previousAttempt.percentage}%
            </p>
          </div>
          <p
            className={`text-sm font-black tabular-nums ${
              (attemptDelta ?? 0) >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600"
            }`}
          >
            {previousAttempt.percentage}% → {completedAttempt.percentage}% (
            {(attemptDelta ?? 0) >= 0 ? "+" : ""}
            {attemptDelta} pts)
          </p>
        </div>
      ) : (
        <p className="text-[11px] text-muted-foreground text-center">
          First attempt on this quiz — retake it to track your progress.
        </p>
      )}

      <div className="space-y-4">
        <h3 className="text-sm font-bold text-foreground">Question Feedback & Explanations</h3>
        {orderedFeedback.map((fb, idx) => (
          <div
            key={idx}
            style={{ animationDelay: `${Math.min(idx, 10) * 40}ms`, animationFillMode: "both" }}
            className={`p-4 rounded-xl border space-y-2 text-xs animate-in fade-in slide-up ${
              fb.isCorrect
                ? "bg-emerald-500/10 border-emerald-500/20"
                : "bg-rose-500/10 border-rose-500/20"
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="font-bold text-foreground">Question {idx + 1}</span>
              {fb.isCorrect ? (
                <span className="flex items-center space-x-1 text-emerald-600 dark:text-emerald-400 font-bold">
                  <CheckCircle2 className="w-4 h-4" /> <span>Correct (+1)</span>
                </span>
              ) : (
                <span className="flex items-center space-x-1 text-rose-600 dark:text-rose-400 font-bold">
                  <XCircle className="w-4 h-4" /> <span>Incorrect</span>
                </span>
              )}
            </div>
            <p className="font-semibold text-foreground">{fb.question}</p>
            {fb.userAnswer !== undefined && fb.userAnswer !== null && (
              <p className="text-muted-foreground">
                <strong className="text-foreground">Your answer:</strong>{" "}
                {feedbackUserAnswerText(
                  fb,
                  activeQuiz.questions.find((q) => q.id === fb.questionId)
                )}
              </p>
            )}
            {feedbackCorrectText(fb) && (
              <p className="text-muted-foreground">
                <strong className="text-foreground">Correct answer:</strong>{" "}
                <span className="font-bold text-emerald-600 dark:text-emerald-400">{feedbackCorrectText(fb)}</span>
              </p>
            )}
            {fb.explanation && (
              <p className="text-muted-foreground">
                <strong className="text-foreground">Explanation:</strong> {fb.explanation}
              </p>
            )}
          </div>
        ))}
      </div>

      <div className="flex justify-end pt-2">
        <button
          onClick={onBack}
          className="px-5 py-2.5 bg-cta-gradient hover:brightness-110 text-white font-bold rounded-xl text-xs shadow-md cursor-pointer"
        >
          {returnTo ? "Back to Subject Quizzes" : "Back to Assessments Catalog"}
        </button>
      </div>
    </div>
  );
}
