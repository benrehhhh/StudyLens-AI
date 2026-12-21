import React, { useState, useEffect, useCallback, useRef } from "react";
import { useNavigate } from "react-router-dom";
import { TrendingUp, Download, BarChart2, ChevronRight, Gauge, Target, Layers } from "lucide-react";
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  LineChart,
  Line,
} from "recharts";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { authFetch } from "../../utils/authFetch";
import { CardDetailModal, WeakTopicsDetail, AttemptsDetail, AveragePerformanceDetail } from "../../components/CardDetailModal";
import { StudentLearningImpactCard } from "../../components/StudentLearningImpactCard";
import type { StudentProgress, Recommendation, RecommendationStep, LearningLevel } from "../../types";
import { ChartGradientDefs } from "../../utils/chartTheme";
import { chartTooltipProps, BRAND_BAR_FILL } from "../../utils/chartThemeConstants";
import { PASSING_MARK, getAdaptiveLevelState } from "./adaptiveLevel";

type DetailCardKey = "weak" | "average" | "assessments";

const NEUTRAL_TONE = {
  chip: "border-border bg-card text-muted-foreground",
  dot: "bg-muted",
  bar: "bg-muted",
};

const LEVEL_TONE: Record<LearningLevel, { chip: string; dot: string; bar: string }> = {
  Beginner: {
    chip: "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300",
    dot: "bg-amber-500",
    bar: "bg-amber-500",
  },
  Intermediate: {
    chip: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:text-sky-300",
    dot: "bg-sky-500",
    bar: "bg-sky-500",
  },
  Advanced: {
    chip: "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    dot: "bg-emerald-500",
    bar: "bg-emerald-500",
  },
};

function stepTypeLabel(type: string): string {
  switch (type) {
    case "review":
      return "Read";
    case "reviewer":
      return "AI Reviewer";
    case "flashcard":
      return "Flashcard";
    case "summary":
      return "Summary";
    case "material":
      return "Material";
    case "quiz":
    default:
      return type.charAt(0).toUpperCase() + type.slice(1);
  }
}

export const ProgressAnalyticsPage: React.FC<{ onOpenWeakTopic?: (topic: string) => void }> = ({ onOpenWeakTopic }) => {
  const { currentUser } = useAuth();
  const { showToast } = useToast();
  const navigate = useNavigate();
  const handleStepClick = useCallback(
    (step: RecommendationStep) => {
      if (!step.targetId) return;
      switch (step.type) {
        case "quiz":
          navigate(`/assessments?quizId=${encodeURIComponent(step.targetId)}`);
          break;
        case "review":
          navigate(`/subjects?material=${encodeURIComponent(step.targetId)}`);
          break;
        case "flashcard":
          navigate("/flashcards");
          break;
        case "reviewer":
        case "summary":
          navigate("/ai-assistant");
          break;
        default:
          break;
      }
    },
    [navigate]
  );
  const [progress, setProgress] = useState<StudentProgress | null>(null);
  const [recommendations, setRecommendations] = useState<Recommendation[]>([]);
  const [exportingPDF, setExportingPDF] = useState(false);
  const [detailCard, setDetailCard] = useState<DetailCardKey | null>(null);
  const [scopeLoading, setScopeLoading] = useState(false);
  const fetchProgressRef = useRef<((subjectId?: string | null) => Promise<void>) | null>(null);

  useEffect(() => {
    let isSubscribed = true;
    const requestIdRef = { current: 0 };

    const fetchProgress = async (subjectId?: string | null) => {
      const requestId = ++requestIdRef.current;
      setScopeLoading(true);
      try {
        const studentId = currentUser?.id || "";
        const query = subjectId ? `?subjectId=${encodeURIComponent(subjectId)}` : "";
        const [progRes, recRes] = await Promise.all([
          authFetch(`/api/progress/${studentId}${query}`),
          authFetch(`/api/recommendations/${studentId}${query}`),
        ]);
        if (requestIdRef.current !== requestId || !isSubscribed) return;
        if (progRes.ok) {
          const progData = await progRes.json();
          if (isSubscribed) setProgress(progData);
        } else {
          console.error("Progress analytics error:", await progRes.text());
        }
        if (recRes.ok) {
          const recData = await recRes.json();
          if (isSubscribed) setRecommendations(recData);
        } else {
          console.error("Recommendations error:", await recRes.text());
        }
      } catch (err) {
        if (requestIdRef.current === requestId && isSubscribed) setScopeLoading(false);
        console.error("Progress analytics error:", err);
      }
      if (requestIdRef.current === requestId && isSubscribed) setScopeLoading(false);
    };

    fetchProgress(null);
    fetchProgressRef.current = fetchProgress;
    return () => {
      isSubscribed = false;
    };
  }, [currentUser?.id]);

  const selectedScope = progress?.scope ?? {
    scopeId: "all",
    scopeType: "all" as const,
    subjectId: null,
    subjectName: "All subjects",
    subjectCode: null,
  };
  const availableSubjects = progress?.subjectLevels ?? [];
  const scopeIsAll = selectedScope.scopeType === "all";
  const adaptiveLevel = getAdaptiveLevelState(progress);
  const levelTone = adaptiveLevel.level ? LEVEL_TONE[adaptiveLevel.level] : NEUTRAL_TONE;
  const isBktLevel = adaptiveLevel.levelSource === "bkt";

  const scopeLabel =
    selectedScope.subjectName ?? (scopeIsAll ? "All subjects" : "Personal Practice");

  const handleSelectScope = useCallback(
    (scope: SubjectLevelSummary | null) => {
      const subjectId =
        scope?.scopeType === "subject"
          ? scope.subjectId
          : scope?.scopeType === "personal"
            ? "personal"
            : null;
      fetchProgressRef.current?.(subjectId);
    },
    []
  );

  const chartData = progress?.topicPerformances ?? [];

  const trendData =
    progress?.recentQuizAttempts?.map((att, i) => ({
      quiz: `Quiz ${i + 1}`,
      score: att.percentage,
    })) ?? [];

  const difficultyTiles = [
    { label: "Easy", range: isBktLevel ? "< 40%" : "< 50%", count: adaptiveLevel.difficulty.easy, tone: "text-emerald-600 dark:text-emerald-400", bar: "bg-emerald-500" },
    { label: "Medium", range: isBktLevel ? "40–69%" : "50–74%", count: adaptiveLevel.difficulty.medium, tone: "text-sky-600 dark:text-sky-400", bar: "bg-sky-500" },
    { label: "Hard", range: isBktLevel ? "≥ 70%" : "≥ 75%", count: adaptiveLevel.difficulty.hard, tone: "text-amber-600 dark:text-amber-400", bar: "bg-amber-500" },
  ];

const handleExportPDF = async () => {
    if (exportingPDF) return;
    setExportingPDF(true);
    try {
      const topics =
        progress?.topicPerformances?.map(
          (d) => `- **${d.topic}** - ${d.accuracyPercentage}% accuracy (${d.correctAnswers}/${d.totalQuestions} correct) - ${d.accuracyPercentage >= 70 ? "Mastered" : "Needs Review"}`
        ) ?? [];
      const weak =
        progress?.weakTopics?.length
          ? progress.weakTopics.map((t) => `- ${t}`)
          : ["- None - you're all caught up!"];
      const mastered =
        (progress?.masteredTopics ?? []).length
          ? (progress.masteredTopics ?? []).map((m) =>
              `- **${m.topic}** - mastered at ${m.currentAccuracy}%${typeof m.improvedFrom === "number" ? ` (up from ${m.improvedFrom}%)` : ""}`
            )
          : ["- None yet - keep going!"];
      const attempts =
        progress?.recentQuizAttempts?.map(
          (att) => `- ${att.quizTitle} - ${att.percentage}% (${att.passed ? "PASS" : "FAIL"})`
        ) ?? [];

      const content = [
        `**Student:** ${currentUser?.name ?? "—"} | **Email:** ${currentUser?.email ?? "—"}`,
        `**Scope:** ${scopeLabel}`,
        `**Average score:** ${progress?.averageScore ?? 0}% | **Quizzes completed:** ${progress?.totalQuizzesTaken ?? 0}`,
        `**Flashcard decks generated:** ${progress?.totalFlashcardDecksGenerated ?? 0} (account total)`,
        "",
        "## Levels by subject",
        ...progress?.subjectLevels?.map(
          (s) =>
            `- ${s.subjectName}${s.subjectCode ? ` (${s.subjectCode})` : ""}: ${
              s.hasAttempts ? `${s.learningLevel ?? "—"} at ${s.averageScore}%` : "No attempts yet"
            }`
        ) ?? [],
        "",
        "## Topic Performance",
        ...(topics.length ? topics : ["- No topic data yet."]),
        "",
        "## Weak Topics (below 70%)",
        ...weak,
        "",
        "## Overcome Topics",
        ...mastered,
        "",
        "## Recent Attempts",
        ...(attempts.length ? attempts : ["- No attempts recorded yet."]),
      ].join("\n");

      const res = await authFetch("/api/convert-to-pdf", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: "StudyLens AI Progress & Knowledge Gap Analytics Report",
          content,
          items: [],
        }),
      });

      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        showToast(data.error || `Export failed (${res.status}). Please try again.`, "error");
        return;
      }

      const blob = await res.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `StudyLens_Progress_Report_${Date.now()}.pdf`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.URL.revokeObjectURL(url);
      showToast("Progress report exported as PDF.");
    } catch (err) {
      console.error("Export PDF error:", err);
      showToast("Could not export the report. Please try again.", "error");
    } finally {
setExportingPDF(false);
    }
  };

  return (
    <div className="p-6 space-y-6 max-w-7xl mx-auto">
      {/* Toolbar */}
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <button
          onClick={handleExportPDF}
          disabled={exportingPDF}
          className="px-4 py-2.5 bg-cta-gradient hover:brightness-110 text-white rounded-xl text-xs font-bold shadow-md transition-all flex items-center space-x-2 shrink-0 cursor-pointer disabled:opacity-60 disabled:cursor-not-allowed"
        >
          <Download className="w-4 h-4" />
          <span>{exportingPDF ? "Exporting…" : "Export Analytics PDF"}</span>
        </button>
      </div>

      {/* Overview Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => setDetailCard("average")}
          className="text-left bg-card p-5 rounded-2xl border border-border shadow-xs cursor-pointer hover:border-primary/50 hover:shadow-md hover:-translate-y-0.5 transition-all group"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-muted-foreground">Average Performance</p>
            <ChevronRight className="w-4 h-4 text-muted-foreground/50 group-hover:text-primary transition-colors" />
          </div>
          <p className="text-[10px] text-muted-foreground">{scopeIsAll ? "Across all subjects" : `In ${scopeLabel}`}</p>
          <p className="text-3xl font-black text-foreground mt-1">
            {typeof progress?.averageScore === "number" ? `${progress.averageScore}%` : "-"}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">Passing mark is 70%</p>
        </button>

        <button
          type="button"
          onClick={() => setDetailCard("assessments")}
          className="text-left bg-card p-5 rounded-2xl border border-border shadow-xs cursor-pointer hover:border-primary/50 hover:shadow-md hover:-translate-y-0.5 transition-all group"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-muted-foreground">Total Assessments Completed</p>
            <ChevronRight className="w-4 h-4 text-muted-foreground/50 group-hover:text-primary transition-colors" />
          </div>
          <p className="text-[10px] text-muted-foreground">{scopeIsAll ? "Across all subjects" : `In ${scopeLabel}`}</p>
          <p className="text-3xl font-black text-foreground mt-1">{progress?.totalQuizzesTaken ?? 0}</p>
          <p className="text-[11px] text-muted-foreground mt-1">Automatically graded</p>
        </button>

        <button
          type="button"
          onClick={() => setDetailCard("weak")}
          className="text-left bg-card p-5 rounded-2xl border border-border shadow-xs cursor-pointer hover:border-amber-500/60 hover:shadow-md hover:-translate-y-0.5 transition-all group"
        >
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-muted-foreground">Detected Weak Topics</p>
            <ChevronRight className="w-4 h-4 text-muted-foreground/50 group-hover:text-amber-500 transition-colors" />
          </div>
          <p className="text-3xl font-black text-amber-600 dark:text-amber-400 mt-1">
            {progress?.weakTopics?.length ?? 0}
          </p>
          <p className="text-[11px] text-muted-foreground mt-1">Click to see topics that need review</p>
        </button>
      </div>

      {/* Adaptive level explainer */}
      <div className="bg-card p-5 sm:p-6 rounded-2xl border border-border shadow-xs space-y-5">
        {progress && (
          <div className="pb-3 border-b border-border mb-3">
            <div className="flex items-center justify-between gap-2 mb-1">
              <p className="text-xs font-bold text-muted-foreground uppercase tracking-wider">Viewing scope</p>
            </div>
            <div className="overflow-x-auto pb-1">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => handleSelectScope(null)}
                  aria-pressed={scopeIsAll}
                  disabled={scopeLoading}
                  className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
                    scopeIsAll
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-card text-muted-foreground hover:border-primary/50"
                  } ${scopeLoading ? "opacity-60 cursor-not-allowed" : ""}`}
                >
                  All subjects
                </button>
                {availableSubjects.map((subject) => {
                  const isSelected =
                    selectedScope.scopeId === subject.scopeId &&
                    selectedScope.scopeType === subject.scopeType;
                  return (
                    <button
                      key={subject.scopeId}
                      type="button"
                      onClick={() => handleSelectScope(subject)}
                      aria-pressed={isSelected}
                      disabled={scopeLoading}
                      className={`rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors shrink-0 ${
                        isSelected
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-card text-muted-foreground hover:border-primary/50"
                      } ${scopeLoading ? "opacity-60 cursor-not-allowed" : ""}`}
                    >
                      {subject.subjectName}
                    </button>
                  );
                })}
              </div>
            </div>
            <p className="text-[11px] text-muted-foreground mt-1">
              {scopeIsAll
                ? null
                : `Level and difficulty use the latest result of each quiz in ${scopeLabel}.`}
            </p>
          </div>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="h-10 w-10 rounded-xl bg-primary/10 text-primary flex items-center justify-center shrink-0">
              <Gauge className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">
                {scopeIsAll ? "Levels by subject" : `How your level adapts in ${scopeLabel}`}
              </h3>
              <p className="text-[11px] text-muted-foreground mt-0.5">
                {scopeIsAll
                  ? "Each subject below uses its own latest-attempt average. Select a subject to see its full level breakdown and included quizzes."
                  : "Your level follows your latest score on each quiz in this subject. Each topic then sets its own practice difficulty."}
              </p>
            </div>
          </div>
        </div>

        {scopeIsAll ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {availableSubjects.map((subject) => {
              const subjectTone =
                subject.learningLevel === null
                  ? NEUTRAL_TONE
                  : LEVEL_TONE[subject.learningLevel];
              return (
                <div
                  key={subject.scopeId}
                  className="rounded-xl border border-border bg-card p-4 space-y-3 cursor-pointer hover:bg-primary/5 transition-colors"
                  onClick={() => handleSelectScope(subject)}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <p className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">
                        {subject.subjectName}
                      </p>
                    </div>
                    {subject.hasAttempts ? (
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${subjectTone.chip}`}>
                        {subject.learningLevel}
                      </span>
                    ) : (
                      <span className="text-[10px] font-bold text-muted-foreground">
                        No level
                      </span>
                    )}
                  </div>
                  {subject.hasAttempts ? (
                    <>
                      <p className="text-2xl font-black text-foreground">
                        {subject.averageScore}%
                      </p>
                      <p className="text-[10px] text-muted-foreground">
                        {subject.quizzesTaken} quiz{subject.quizzesTaken === 1 ? "" : "s"} ·
                        {subject.lastAttemptAt ?? "—"}
                      </p>
                    </>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      No attempts yet in this subject.
                    </p>
                  )}
                  <div className="grid gap-2 sm:grid-cols-2">
                    {subject.subjectId ? (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          navigate(`/subjects/${encodeURIComponent(subject.subjectId)}`);
                        }}
                        className="w-full text-center text-[11px] font-semibold py-1.5 rounded-xl border border-primary bg-primary/5 text-primary hover:bg-primary/10"
                      >
                        View subject details
                      </button>
                    ) : null}
                    <button
                      type="button"
                      disabled={subject.totalQuizzes === 0}
                      onClick={(e) => {
                        e.stopPropagation();
                        if (subject.totalQuizzes > 0) {
                          navigate(
                            subject.subjectId
                              ? `/assessments?subjectId=${encodeURIComponent(subject.subjectId)}`
                              : "/assessments"
                          );
                        }
                      }}
                      className={`w-full text-center text-[11px] font-semibold py-1.5 rounded-xl border transition-colors ${
                        subject.totalQuizzes > 0
                          ? "border-border bg-muted/20 text-muted-foreground hover:border-primary/50 hover:bg-primary/5"
                          : "border-border bg-muted/50 text-muted-foreground cursor-not-allowed"
                      }`}
                    >
                      {subject.totalQuizzes > 0 ? "Take a quiz" : "No active quizzes today."}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-5 rounded-2xl border border-border bg-muted/20 p-4 space-y-4">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Current level</p>
                  <p className="text-2xl font-black text-foreground leading-tight">{adaptiveLevel.level}</p>
                  <p className="text-[10px] text-muted-foreground mt-0.5">
                    {isBktLevel ? "Bayesian Knowledge Tracing" : "Average-score fallback"}
                  </p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                    {isBktLevel ? "Traced mastery" : "Latest-attempt avg"}
                  </p>
                  <p className="text-xl font-black text-foreground tabular-nums">
                    {adaptiveLevel.hasAttempts
                      ? `${isBktLevel ? (adaptiveLevel.masteryScore ?? 0) : adaptiveLevel.averageScore}%`
                      : "—"}
                  </p>
                  {isBktLevel && adaptiveLevel.hasAttempts && (
                    <p className="text-[10px] text-muted-foreground tabular-nums">
                      avg {adaptiveLevel.averageScore}%
                    </p>
                  )}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="relative h-2.5 rounded-full bg-muted overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all ${levelTone.bar}`}
                    style={{ width: `${adaptiveLevel.meterScore}%` }}
                  />
                </div>
                <div className="flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
                  <span>Beginner 0%</span>
                  <span>{isBktLevel ? "Intermediate 50%" : "Intermediate 60%"}</span>
                  <span>{isBktLevel ? "Advanced 70%+" : "Advanced 80%+"}</span>
                </div>
              </div>

              <div className="flex items-start gap-2 rounded-xl border border-border bg-card p-3">
                <Target className="w-4 h-4 text-primary shrink-0 mt-0.5" />
                <div className="space-y-0.5">
                  <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Next milestone</p>
                  <p className="text-[11px] text-foreground leading-relaxed">{adaptiveLevel.nextMilestoneText}</p>
                </div>
              </div>
            </div>

            <div className="lg:col-span-7 space-y-3">
              {adaptiveLevel.levelBasis && (
                <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-foreground">Included quizzes</p>
                    <p className="text-[10px] text-muted-foreground">
                      Latest result per quiz in {scopeLabel}
                    </p>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-2">
                    {adaptiveLevel.levelBasis.quizzes.map((quiz) => (
                      <div
                        key={quiz.quizId}
                        className="p-3 rounded-xl border border-border bg-card space-y-1"
                      >
                        <p className="text-xs font-bold text-foreground truncate">{quiz.quizTitle}</p>
                        <p className="text-[10px] text-muted-foreground">
                          {quiz.percentage}% · {quiz.subjectName}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-primary" />
                    <p className="text-xs font-bold text-foreground">Practice difficulty by topic</p>
                  </div>
                  <p className="text-[10px] text-muted-foreground">
                    {adaptiveLevel.difficulty.trackedTopics} topic{adaptiveLevel.difficulty.trackedTopics === 1 ? "" : "s"} tracked · mastery at {PASSING_MARK}%
                  </p>
                </div>
                <div className="grid grid-cols-3 gap-2">
                  {difficultyTiles.map((tile) => (
                    <div key={tile.label} className="rounded-xl border border-border bg-card p-3 space-y-1.5">
                      <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{tile.label}</p>
                      <p className={`text-lg font-black tabular-nums leading-none ${tile.tone}`}>{tile.count}</p>
                      <p className="text-[10px] text-muted-foreground">accuracy {tile.range}</p>
                      <div className="h-1 rounded-full bg-muted overflow-hidden">
                        <div
                          className={`h-full rounded-full ${tile.bar}`}
                          style={{
                            width: `${
                              adaptiveLevel.difficulty.trackedTopics > 0
                                ? (tile.count / adaptiveLevel.difficulty.trackedTopics) * 100
                                : 0
                            }%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
                <p className="text-[10px] text-muted-foreground leading-relaxed">
                  {isBktLevel
                    ? "Traced mastery < 40% → easy · 40–69% → medium · ≥ 70% → hard. Mastery is 70%; topics below it appear in your weak list."
                    : "Topic accuracy < 50% → easy · 50–74% → medium · ≥ 75% → hard. Mastery is 70%; topics below it appear in your weak list."}
                  {adaptiveLevel.difficulty.trackedTopics > 0 &&
                    ` You have ${adaptiveLevel.difficulty.strongTopics} mastered and ${adaptiveLevel.difficulty.needsReview} needing review.`}
                </p>
              </div>

              {isBktLevel && (progress?.bktMastery?.topics?.length ?? 0) > 0 && (
                <div className="rounded-2xl border border-border bg-muted/20 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Gauge className="w-4 h-4 text-primary" />
                      <p className="text-xs font-bold text-foreground">Traced topic mastery (BKT)</p>
                    </div>
                    <p className="text-[10px] text-muted-foreground">
                      Subject mastery {progress?.bktMastery?.masteryPct ?? 0}% · {progress?.bktMastery?.attemptCount ?? 0} traced answers
                    </p>
                  </div>
                  <div className="space-y-2">
                    {(progress?.bktMastery?.topics ?? []).map((topic) => {
                      const mastery = Math.max(0, Math.min(100, Number(topic.masteryPct ?? 0)));
                      const chip =
                        mastery >= PASSING_MARK
                          ? {
                              label: "Strong",
                              className: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30",
                              bar: "bg-emerald-500",
                            }
                          : mastery >= 40
                            ? {
                                label: "Developing",
                                className: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30",
                                bar: "bg-amber-500",
                              }
                            : {
                                label: "Needs review",
                                className: "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30",
                                bar: "bg-red-500",
                              };
                      return (
                        <div key={topic.topicId} className="rounded-xl border border-border bg-card p-3 space-y-1.5">
                          <div className="flex items-center justify-between gap-2">
                            <p className="truncate text-[12px] font-bold text-foreground">{topic.topicName}</p>
                            <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${chip.className}`}>
                              {chip.label}
                            </span>
                          </div>
                          <div className="h-1.5 rounded-full bg-muted overflow-hidden">
                            <div className={`h-full rounded-full ${chip.bar}`} style={{ width: `${mastery}%` }} />
                          </div>
                          <p className="text-[10px] text-muted-foreground">
                            {mastery}% mastery · pKnown {Number(topic.pKnown ?? 0).toFixed(2)} · {topic.correctCount}/{topic.attemptCount} correct
                          </p>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {progress?.learningImpact && (
                <div className="lg:col-span-12">
                  <StudentLearningImpactCard impact={progress.learningImpact} scopeLabel={scopeLabel} />
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {/* Charts Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Topic Accuracy Bar Chart */}
        <div className="bg-card p-6 rounded-2xl border border-border shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-foreground">Topic Accuracy Breakdown (%)</h3>
            <BarChart2 className="w-4 h-4 text-muted-foreground" />
          </div>

          <div className="h-64 w-full">
            {chartData.length === 0 ? (
              <div className="h-full flex items-center justify-center">
                <p className="text-xs text-muted-foreground">No topic data yet.</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={chartData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                    <ChartGradientDefs />
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="topic" tick={{ fontSize: 10, fill: "currentColor" }} interval={0} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "currentColor" }} />
                  <Tooltip
                    {...chartTooltipProps}
                  />
                  <Bar dataKey="accuracyPercentage" fill={BRAND_BAR_FILL} radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>

        {/* Score Trend Line Chart */}
        <div className="bg-card p-6 rounded-2xl border border-border shadow-xs space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-foreground">Quiz Score Progression Trend</h3>
            <TrendingUp className="w-4 h-4 text-emerald-500" />
          </div>

          <div className="h-64 w-full">
            {trendData.length === 0 ? (
              <div className="h-full flex items-center justify-center">
                <p className="text-xs text-muted-foreground">No quiz attempts yet.</p>
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={trendData} margin={{ top: 10, right: 10, left: -20, bottom: 20 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="var(--border)" />
                  <XAxis dataKey="quiz" tick={{ fontSize: 10, fill: "currentColor" }} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 10, fill: "currentColor" }} />
                  <Tooltip
                    {...chartTooltipProps}
                    cursor={{ stroke: "var(--border)", strokeWidth: 2 }}
                  />
                  <Line type="monotone" dataKey="score" stroke="#10b981" strokeWidth={3} dot={{ r: 5, fill: "var(--card)", strokeWidth: 2 }} activeDot={{ r: 7 }} />
                </LineChart>
              </ResponsiveContainer>
            )}
          </div>
        </div>
      </div>

      {(progress?.chapterRollup?.length ?? 0) > 0 && (
        <div className="bg-card p-6 rounded-2xl border border-border shadow-xs space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-bold text-foreground">Chapter Mastery</h3>
              <p className="text-[11px] text-muted-foreground">
                Questions are tagged to book chapters. Chapters need {3}+ graded questions before
                they are classified.
              </p>
            </div>
            <Gauge className="w-4 h-4 text-muted-foreground" />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {(progress?.chapterRollup ?? []).map((chapter) => {
              const status = chapter.status ?? "insufficient";
              const style =
                status === "strong"
                  ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/30"
                  : status === "weak"
                    ? "bg-red-500/10 text-red-600 dark:text-red-400 border-red-500/30"
                    : status === "developing"
                      ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/30"
                      : "bg-muted/40 text-muted-foreground border-border";
              const label =
                status === "strong"
                  ? "Strong"
                  : status === "weak"
                    ? "Needs review"
                    : status === "developing"
                      ? "Developing"
                      : "Not enough data";
              return (
                <div
                  key={chapter.topic}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/20 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-[12px] font-bold text-foreground">{chapter.topic}</p>
                    <p className="text-[10px] text-muted-foreground">
                      {chapter.accuracyPercentage}% · {chapter.correctAnswers}/{chapter.totalQuestions} correct
                      {typeof chapter.sampleSize === "number" ? ` · n=${chapter.sampleSize}` : ""}
                    </p>
                  </div>
                  <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${style}`}>
                    {label}
                  </span>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Study Recommendations */}
      <div className="bg-card p-6 rounded-2xl border border-border shadow-xs space-y-4">
        <h3 className="text-base font-bold text-foreground">Recommendations</h3>

        <div className="space-y-3">
          {recommendations.length === 0 ? (
            <div className="py-8 text-center space-y-2">
              <p className="text-xs text-muted-foreground">No recommendations yet.</p>
              <p className="text-xs text-muted-foreground">
                Take a quiz in your subjects to generate personalized study recommendations based on your performance.
              </p>
              <button
                onClick={() => navigate("/assessments")}
                className="px-4 py-2 text-xs bg-cta-gradient text-white rounded-xl hover:brightness-110 transition-colors"
              >
                Browse Quizzes
              </button>
            </div>
          ) : (
            recommendations.map((rec) => (
              <div
                key={rec.id}
                className="p-4 rounded-xl border border-border bg-muted/20 flex flex-col justify-between gap-3"
              >
                <div className="space-y-1">
                  <p className="text-[11px] text-muted-foreground">
                    {rec.weakTopic} · {rec.recommendationType}
                    {typeof rec.accuracyPercentage === "number" ? ` · ${rec.accuracyPercentage}% accuracy` : ""}
                  </p>
                  <h4 className="text-sm font-bold text-foreground">{rec.title}</h4>
                  <p className="text-xs text-muted-foreground">{rec.description}</p>
                </div>

                {rec.steps && rec.steps.length > 0 && (
                  <div className="pt-3 border-t border-border/60">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground mb-2">
                      Suggested steps
                    </p>
                    <ol className="space-y-1.5">
                      {rec.steps.map((s) => (
                        <li
                          key={`${rec.id}-${s.step}`}
                          className="flex items-center space-x-2 text-xs cursor-pointer hover:bg-primary/5 rounded-lg p-1.5 transition-colors"
                          onClick={() => handleStepClick(s)}
                        >
                          <span className="flex-shrink-0 h-5 w-5 rounded-full bg-primary/10 text-primary flex items-center justify-center text-[10px] font-bold">
                            {s.step}
                          </span>
                          <span className="text-foreground truncate">
                            <span className="font-bold">{stepTypeLabel(s.type)}:</span> {s.title}
                          </span>
                        </li>
                      ))}
                    </ol>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      <CardDetailModal
        open={detailCard === "weak"}
        title="Detected Weak Topics"
        subtitle={`You have ${progress?.weakTopics?.length ?? 0} topic${(progress?.weakTopics?.length ?? 0) === 1 ? "" : "s"} that need review${scopeIsAll ? " across all subjects" : ` in ${scopeLabel}`}.`}
        onClose={() => setDetailCard(null)}
      >
        <WeakTopicsDetail
          topics={progress?.weakTopics ?? []}
          performances={progress?.topicPerformances ?? []}
          mastered={progress?.masteredTopics ?? []}
          onTopicClick={
            onOpenWeakTopic
              ? (topic) => {
                  setDetailCard(null);
                  onOpenWeakTopic(topic);
                }
              : undefined
          }
        />
      </CardDetailModal>

      <CardDetailModal
        open={detailCard === "average"}
        title="Average Performance"
        subtitle={`Latest-attempt average${scopeIsAll ? " across all subjects" : ` in ${scopeLabel}`}: ${adaptiveLevel.hasAttempts ? `${adaptiveLevel.averageScore}%` : "—"} (passing mark is ${PASSING_MARK}%)`}
        onClose={() => setDetailCard(null)}
      >
        <AveragePerformanceDetail
          averageScore={progress?.averageScore ?? 0}
          quizzesCompleted={progress?.totalQuizzesTaken ?? 0}
          performances={progress?.topicPerformances ?? []}
          passingMark={PASSING_MARK}
        />
      </CardDetailModal>

      <CardDetailModal
        open={detailCard === "assessments"}
        title="Completed Assessments"
        subtitle={`${progress?.totalQuizzesTaken ?? 0} distinct assessment${(progress?.totalQuizzesTaken ?? 0) === 1 ? "" : "s"} completed${scopeIsAll ? " across all subjects" : ` in ${scopeLabel}`} · showing ${progress?.recentQuizAttempts?.length ?? 0} recent attempt${(progress?.recentQuizAttempts?.length ?? 0) === 1 ? "" : "s"}`}
        onClose={() => setDetailCard(null)}
      >
        <AttemptsDetail attempts={progress?.recentQuizAttempts ?? []} />
      </CardDetailModal>
    </div>
  );
};
