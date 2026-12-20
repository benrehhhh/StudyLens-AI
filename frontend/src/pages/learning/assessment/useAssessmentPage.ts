import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams, useNavigate } from "react-router-dom";
import { useAuth } from "../../../context/AuthContext";
import { useToast } from "../../../context/ToastContext";
import { authFetch } from "../../../utils/authFetch";
import type {
  Quiz,
  QuizQuestion,
  QuizAttempt,
  QuizQualityIssue,
  QuizQualityLoadResult,
  Subject,
  AssessmentPhase,
  GroupTag,
} from "../../../types";
import type { ReviewResult } from "./ReviewQuizModal";
import {
  FIXED_PASS_PERCENTAGE,
  FIXED_DIFFICULTY,
  toLocalInputValue,
  isQuizOverdue,
  normalizeQuestionForEdit,
  validateQuizQuestion,
  shuffleQuestions,
  isQuestionAnswered,
  DEFAULT_QUESTIONS_PER_PAGE,
  MIN_QUESTIONS_PER_PAGE,
  type SavedQuizProgress,
  type QuizLayoutMode,
} from "./assessmentUtils";

// Reads the latest autosaved attempt straight from storage. The in-memory
// savedProgresses map can lag behind while a quiz is being taken (autosave
// writes to storage without touching state), so this is the authoritative
// source when deciding whether a deep-linked quiz should resume.
function readSavedProgress(userId: string, quizId: string): SavedQuizProgress | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(`studylens_quiz_progress_${userId}_${quizId}`);
    return raw ? (JSON.parse(raw) as SavedQuizProgress) : null;
  } catch {
    return null;
  }
}

export function useAssessmentPage() {
  const { currentUser } = useAuth();
  const canManageCourseQuizzes = currentUser?.role === "teacher";
  const { showToast } = useToast();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const initialQuizId = searchParams.get("quizId");
  const returnTo = searchParams.get("returnTo");
  const initialSubjectId = searchParams.get("subjectId");
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null);

  // Filter Tab & Subject State
  const [selectedSubjectFilter, setSelectedSubjectFilter] = useState<string>("all");
  const [quizPage, setQuizPage] = useState(1);
  const [downloadDropdownOpen, setDownloadDropdownOpen] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setQuizPage(1);
  }, [selectedSubjectFilter]);

  // Unified Quiz Creator (shared with the Subject page) — course quizzes for teachers.
  // Create Quiz Modal State
  const [showCreateModal, setShowCreateModal] = useState(false);


  // Quiz Deletion Modal
  const [quizToDelete, setQuizToDelete] = useState<Quiz | null>(null);

  // Quiz Preview Modal (read-only view of a quiz's contents)
  const [previewQuiz, setPreviewQuiz] = useState<Quiz | null>(null);

  // Assign Subject Modal State (teacher quizzes, mirroring Upload & Manage Materials)
  const [assignQuiz, setAssignQuiz] = useState<Quiz | null>(null);
  const [assignQuizSubjectId, setAssignQuizSubjectId] = useState("");
  const [isAssigningQuizSubject, setIsAssigningQuizSubject] = useState(false);
  const [assignQuizMsg, setAssignQuizMsg] = useState<string | null>(null);

  // Edit Quiz Modal
  const [editingQuiz, setEditingQuiz] = useState<Quiz | null>(null);
  const [editDiscardOpen, setEditDiscardOpen] = useState(false);
  const [editDirty, setEditDirty] = useState(false);
  const editPendingRef = useRef<(() => void) | null>(null);
  const markEditDirty = useCallback(() => setEditDirty(true), []);
  const [editTitle, setEditTitle] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editSubjectId, setEditSubjectId] = useState("");
  const [editQuizType, setEditQuizType] = useState<"teacher" | "student">("teacher");
  const [editTimeLimit, setEditTimeLimit] = useState<number>(15);
  const [editLimitAttempts, setEditLimitAttempts] = useState(false);
  const [editAttempts, setEditAttempts] = useState<number>(3);
  const [editRevealAnswers, setEditRevealAnswers] = useState(true);
  const [editDeadline, setEditDeadline] = useState<string>("");
  const [editLayoutMode, setEditLayoutMode] = useState<"one" | "scroll" | "paged">("paged");
  const [editQuestionsPerPage, setEditQuestionsPerPage] = useState<number>(DEFAULT_QUESTIONS_PER_PAGE);
  const [editAssessmentPhase, setEditAssessmentPhase] = useState<AssessmentPhase>("practice");
  const [editGroupTag, setEditGroupTag] = useState<GroupTag | "">("");
  const [editQuestions, setEditQuestions] = useState<QuizQuestion[]>([]);

  // Instructor review gate (AI-generated quizzes must be approved before publishing).
  const [reviewQuiz, setReviewQuiz] = useState<Quiz | null>(null);
  const [reviewNotice, setReviewNotice] = useState<string | null>(null);
  const [isReviewing, setIsReviewing] = useState(false);
  const editQuestionListRef = useRef<HTMLDivElement>(null);
  const editPromptRefs = useRef<(HTMLInputElement | null)[]>([]);
  const [editScrollTick, setEditScrollTick] = useState(0);

  // When a question is added via "Add Question", scroll the list to the new card and
  // focus its prompt so the next one can be typed immediately.
  useEffect(() => {
    if (editScrollTick === 0) return;
    const el = editQuestionListRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
    const prompts = editPromptRefs.current;
    prompts[prompts.length - 1]?.focus();
  }, [editScrollTick]);

  // Active Quiz Taking State
  const [currentQIndex, setCurrentQIndex] = useState(0);
  const [userAnswers, setUserAnswers] = useState<Record<string, unknown>>({});
  const [quizLayout, setQuizLayout] = useState<QuizLayoutMode>("single");
  const [questionsPerPage, setQuestionsPerPage] = useState<number>(DEFAULT_QUESTIONS_PER_PAGE);
  const [timeLeft, setTimeLeft] = useState<number>(15 * 60); // 15 mins in seconds
  const [targetEndTime, setTargetEndTime] = useState<number | null>(null);
  const autoSubmitFiredRef = useRef(false);
  const autoStartedQuizIdRef = useRef<string | null>(null);
  const [hintsByQuestion, setHintsByQuestion] = useState<Record<string, string>>({});
  const [hintErrorsByQuestion, setHintErrorsByQuestion] = useState<Record<string, string>>({});
  const [hintLoadingFor, setHintLoadingFor] = useState<string | null>(null);

  // Saved Progresses Map (quizId -> SavedQuizProgress) initialized lazily from localStorage
  const [savedProgresses, setSavedProgresses] = useState<Record<string, SavedQuizProgress>>(() => {
    if (typeof window === "undefined") return {};
    const userId = currentUser?.id || "guest";
    const map: Record<string, SavedQuizProgress> = {};
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(`studylens_quiz_progress_${userId}_`)) {
        try {
          const item = localStorage.getItem(key);
          if (item) {
            const parsed = JSON.parse(item) as SavedQuizProgress;
            map[parsed.quizId] = parsed;
          }
        } catch (e) {
          console.error("Error reading quiz progress from localStorage:", e);
        }
      }
    }
    return map;
  });

  // Completed Attempt State
  const [completedAttempt, setCompletedAttempt] = useState<QuizAttempt | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleStartQuiz = useCallback((quiz: Quiz, resume = false) => {
    if (!resume && currentUser?.role !== "teacher" && currentUser?.role !== "admin" && quiz.isPublished === false) {
      showToast("This quiz has not been published yet and is not available to students.", "info");
      return;
    }
    const quizAttemptsAllowed = quiz.attemptsAllowed || 0;
    if (quiz.quizType !== "student" && quizAttemptsAllowed > 0 && (quiz.attemptsUsed || 0) >= quizAttemptsAllowed) {
      showToast("You have reached the maximum number of attempts allowed for this quiz.", "error");
      return;
    }
    if (currentUser?.role === "student" && isQuizOverdue(quiz)) {
      showToast("The deadline for this quiz has passed. It has been recorded as Missing.", "error");
      return;
    }
    autoSubmitFiredRef.current = false;
    const userId = currentUser?.id || "guest";
    const storageKey = `studylens_quiz_progress_${userId}_${quiz.id}`;
    const saved = savedProgresses[quiz.id] ?? readSavedProgress(userId, quiz.id);

    if (resume && saved) {
      setActiveQuiz(saved.savedQuiz || quiz);
      setCurrentQIndex(saved.currentQIndex || 0);
      setUserAnswers(saved.userAnswers || {});
      // Authored quiz settings are authoritative; saved progress must not override them.
      setQuizLayout(quiz.layoutMode === "scroll" ? "scroll" : quiz.layoutMode === "paged" ? "paged" : "single");
      setQuestionsPerPage(quiz.questionsPerPage || DEFAULT_QUESTIONS_PER_PAGE);

      let endTime = saved.targetEndTime;
      if (!endTime) {
        endTime = Date.now() + (saved.timeLeft ?? (quiz.timeLimitMinutes || 15) * 60) * 1000;
      }

      const remaining = Math.max(0, Math.floor((endTime - Date.now()) / 1000));
      setTargetEndTime(endTime);
      setTimeLeft(remaining);

      if (remaining <= 0) {
        showToast("The time limit for this quiz has expired while away! Automatically calculating your score now...", "info");
      }
    } else {
      // Starting fresh - clear previous saved progress for this quiz
      localStorage.removeItem(storageKey);
      setSavedProgresses((prev) => {
        // Return the same reference when there is nothing to delete so the
        // state (and the handleStartQuiz identity) stays stable; otherwise the
        // catalog fetch effect re-runs on every fresh start.
        if (!(quiz.id in prev)) return prev;
        const copy = { ...prev };
        delete copy[quiz.id];
        return copy;
      });

      const durationSeconds = (quiz.timeLimitMinutes || 15) * 60;
      const endTime = Date.now() + durationSeconds * 1000;

      // Shuffle question order once per attempt. The shuffled quiz is what gets
      // persisted in saved progress, so a resume keeps the same order.
      setActiveQuiz({ ...quiz, questions: shuffleQuestions(quiz.questions) });
      setCurrentQIndex(0);
      setUserAnswers({});
      setQuizLayout(quiz.layoutMode === "scroll" ? "scroll" : quiz.layoutMode === "paged" ? "paged" : "single");
      setQuestionsPerPage(quiz.questionsPerPage || DEFAULT_QUESTIONS_PER_PAGE);
      setTargetEndTime(endTime);
      setTimeLeft(durationSeconds);
    }

    setCompletedAttempt(null);
    setHintsByQuestion({});
    setHintErrorsByQuestion({});
    setHintLoadingFor(null);
    setSubmitError(null);
  }, [currentUser, showToast, savedProgresses]);

  // Fetch Quizzes and Subjects
  useEffect(() => {
    let isSubscribed = true;
    const fetchCatalogData = async () => {
      try {
        const [qRes, sRes] = await Promise.all([
          authFetch(`/api/quizzes?studentId=${currentUser?.id || ""}&userRole=${currentUser?.role || ""}`),
          authFetch("/api/subjects"),
        ]);
        if (qRes.ok && isSubscribed) {
          const qData = await qRes.json();
          // Newest quizzes first (latest created or edited at the top).
          qData.sort((a: Quiz, b: Quiz) => {
            const aTime = new Date(a.createdAt || 0).getTime();
            const bTime = new Date(b.createdAt || 0).getTime();
            return bTime - aTime;
          });
          setQuizzes(qData);
        }
        if (sRes.ok && isSubscribed) {
          const sData = await sRes.json();
          setSubjects(sData);
        }
      } catch (err) {
        console.error("Fetch catalog data error:", err);
      }
    };

    fetchCatalogData();
    return () => {
      isSubscribed = false;
    };
  }, [currentUser?.id, currentUser?.role]);

  // Deep-link auto-start: opening /assessments?quizId=... (from My Subjects,
  // notifications, etc.) launches the quiz once. It resumes an unexpired saved
  // attempt instead of restarting it, so any page remount continues the same
  // countdown (targetEndTime) and keeps the student's answers. Fetching data
  // never starts a quiz; only this effect does.
  useEffect(() => {
    if (!initialQuizId || quizzes.length === 0) return;
    const target = quizzes.find((q) => q.id === initialQuizId);
    if (!target || autoStartedQuizIdRef.current === target.id) return;
    autoStartedQuizIdRef.current = target.id;

    const userId = currentUser?.id || "guest";
    const saved = savedProgresses[target.id] ?? readSavedProgress(userId, target.id);
    const canResume = Boolean(saved && saved.targetEndTime && saved.targetEndTime > Date.now());
    handleStartQuiz(target, canResume);
  }, [initialQuizId, quizzes, savedProgresses, currentUser?.id, handleStartQuiz]);

  // Auto-apply subject filter when navigating from "Take a quiz" on the
  // Adaptive Progress page (/assessments?subjectId=...). The AssessmentCatalog
  // dropdown and visible quiz list will then show only that subject's quizzes.
  useEffect(() => {
    if (!initialSubjectId || initialSubjectId === "all") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSelectedSubjectFilter(initialSubjectId);
    setSearchParams((prev) => {
      if (!prev.has("subjectId")) return prev;
      const next = new URLSearchParams(prev);
      next.delete("subjectId");
      return next;
    }, { replace: true });
  }, [initialSubjectId, setSelectedSubjectFilter, setSearchParams]);

  // Submit Quiz Handler
  const handleSubmitQuiz = useCallback(async () => {
    if (!activeQuiz) return;
    setIsSubmitting(true);
    setSubmitError(null);

    const answersPayload = Object.entries(userAnswers).map(([questionId, answer]) => ({
      questionId,
      answer,
    }));

    try {
      const res = await authFetch(`/api/quizzes/${activeQuiz.id}/submit`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          studentId: currentUser?.id,
          studentName: currentUser?.name,
          answers: answersPayload,
        }),
      });

      if (!res.ok) {
        const data = await res.json().catch(() => null);
        setSubmitError(
          `Could not submit your assessment. ${data?.error || `Server returned status ${res.status}`}`
        );
        if (res.status === 409) {
          setQuizzes((prev) =>
            prev.map((q) =>
              q.id === activeQuiz.id
                ? { ...q, attemptsUsed: data?.attemptsUsed ?? q.attemptsUsed, attemptsAllowed: data?.attemptsAllowed ?? q.attemptsAllowed }
                : q
            )
          );
        }
        return;
      }

      const data = await res.json();

      // RESET / CLEAR SAVED PROGRESS FOR THIS QUIZ UPON COMPLETION
      const userId = currentUser?.id || "guest";
      const storageKey = `studylens_quiz_progress_${userId}_${activeQuiz.id}`;
      localStorage.removeItem(storageKey);
      setSavedProgresses((prev) => {
        const copy = { ...prev };
        delete copy[activeQuiz.id];
        return copy;
      });

      setCompletedAttempt(data.attempt);
      setQuizzes((prev) =>
        prev.map((q) =>
          q.id === activeQuiz.id
            ? {
                ...q,
                attemptsUsed: (q.attemptsUsed || 0) + 1,
                lastScoreRaw: data.attempt?.score ?? q.lastScoreRaw,
                lastMaxScore: data.attempt?.maxScore ?? data.attempt?.totalPoints ?? q.lastMaxScore,
                lastScore: data.attempt?.percentage ?? q.lastScore,
              }
            : q
        )
      );

      // Drop the deep-link param so a later remount cannot auto-restart a quiz
      // that has already been submitted.
      setSearchParams((prev) => {
        if (!prev.has("quizId")) return prev;
        const next = new URLSearchParams(prev);
        next.delete("quizId");
        return next;
      }, { replace: true });
    } catch (err) {
      console.error("Submit quiz error:", err);
      setSubmitError(`Could not submit your assessment. ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSubmitting(false);
    }
  }, [activeQuiz, currentUser, userAnswers, setSearchParams]);

  // Timer effect: remaining seconds are computed against targetEndTime so the
  // countdown keeps running even if the component re-renders.
  useEffect(() => {
    if (!activeQuiz || completedAttempt || !targetEndTime) return;

    const updateTimer = () => {
      const now = Date.now();
      const remaining = Math.max(0, Math.floor((targetEndTime - now) / 1000));
      setTimeLeft(remaining);

      if (remaining <= 0 && !autoSubmitFiredRef.current) {
        autoSubmitFiredRef.current = true;
        showToast("Time ran out. Auto-submitting your quiz.", "info");
        handleSubmitQuiz();
      }
    };

    updateTimer(); // Run calculation immediately
    const timer = setInterval(updateTimer, 1000);
    return () => clearInterval(timer);
  }, [activeQuiz, completedAttempt, targetEndTime, handleSubmitQuiz, showToast]);

  // Auto-Save Quiz Progress to localStorage whenever state changes while taking active quiz
  useEffect(() => {
    if (activeQuiz && !completedAttempt && targetEndTime) {
      const userId = currentUser?.id || "guest";
      const storageKey = `studylens_quiz_progress_${userId}_${activeQuiz.id}`;
      const progressData: SavedQuizProgress = {
        quizId: activeQuiz.id,
        quizTitle: activeQuiz.title,
        subjectName: activeQuiz.subjectName,
        currentQIndex,
        userAnswers,
        timeLeft,
        targetEndTime,
        totalQuestions: activeQuiz.questions.length,
        lastUpdated: Date.now(),
        savedQuiz: activeQuiz,
        layoutMode: quizLayout,
        questionsPerPage,
      };
      localStorage.setItem(storageKey, JSON.stringify(progressData));
    }
  }, [activeQuiz, currentQIndex, userAnswers, timeLeft, targetEndTime, completedAttempt, currentUser?.id, quizLayout, questionsPerPage]);

  const handleDiscardProgress = (quizId: string) => {
    const userId = currentUser?.id || "guest";
    const storageKey = `studylens_quiz_progress_${userId}_${quizId}`;
    localStorage.removeItem(storageKey);
    setSavedProgresses((prev) => {
      const copy = { ...prev };
      delete copy[quizId];
      return copy;
    });
  };

  const hintKeyFor = (questionId: string | undefined) =>
    `${activeQuiz?.id ?? "quiz"}:${questionId || currentQIndex}`;

  const clearHintFor = (key: string) => {
    setHintsByQuestion((prev) => {
      if (!(key in prev)) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
    setHintErrorsByQuestion((prev) => {
      if (!(key in prev)) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });
  };

  const handleSelectAnswer = (qId: string, answer: unknown) => {
    clearHintFor(hintKeyFor(qId));
    setUserAnswers({ ...userAnswers, [qId]: answer });
  };

  const handleToggleMultiAnswer = (qId: string, optionIndex: number) => {
    const saved = userAnswers[qId];
    const current = Array.isArray(saved) ? (saved as number[]) : [];
    setUserAnswers({
      ...userAnswers,
      [qId]: current.includes(optionIndex)
        ? current.filter((i) => i !== optionIndex)
        : [...current, optionIndex],
    });
  };

  const handleFetchHint = async (question: QuizQuestion) => {
    const key = hintKeyFor(question.id);
    setHintLoadingFor(key);
    setHintErrorsByQuestion((prev) => {
      if (!(key in prev)) return prev;
      const copy = { ...prev };
      delete copy[key];
      return copy;
    });

    try {
      const res = await authFetch("/api/hint", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: question.question,
          options: question.options || [],
          questionType: question.type,
          topicTag: question.topicTag,
        }),
      });
      if (!res.ok) {
        throw new Error(`Hint request failed with status ${res.status}`);
      }
      const data = await res.json();
      const hint = typeof data?.hint === "string" ? data.hint.trim() : "";
      if (!hint) {
        throw new Error("Hint response was empty");
      }
      setHintsByQuestion((prev) => ({ ...prev, [key]: hint }));
    } catch (err) {
      console.error("Fetch hint error:", err);
      setHintErrorsByQuestion((prev) => ({
        ...prev,
        [key]: "Could not generate a hint for this question right now. Please try again.",
      }));
    } finally {
      setHintLoadingFor((prev) => (prev === key ? null : prev));
    }
  };


  // Gated navigation: the student cannot advance past an unanswered question.
  const handleNextQuestion = useCallback(() => {
    if (!activeQuiz) return;
    const question = activeQuiz.questions[currentQIndex];
    if (question && !isQuestionAnswered(question, userAnswers[question.id])) {
      showToast("Please answer this question before continuing.", "info");
      return;
    }
    setCurrentQIndex((prev) => Math.min(activeQuiz.questions.length - 1, prev + 1));
  }, [activeQuiz, currentQIndex, userAnswers, showToast]);

  const handlePreviousQuestion = useCallback(() => {
    setCurrentQIndex((prev) => Math.max(0, prev - 1));
  }, []);

  const handleNextPage = useCallback(() => {
    if (!activeQuiz) return;
    const perPage = Math.max(MIN_QUESTIONS_PER_PAGE, questionsPerPage);
    const pageStart = Math.floor(currentQIndex / perPage) * perPage;
    const pageQuestions = activeQuiz.questions.slice(pageStart, pageStart + perPage);
    const hasUnanswered = pageQuestions.some(
      (q) => !isQuestionAnswered(q, userAnswers[q.id])
    );
    if (hasUnanswered) {
      showToast("Answer all questions on this page before continuing.", "info");
      return;
    }
    setCurrentQIndex(Math.min(activeQuiz.questions.length - 1, pageStart + perPage));
  }, [activeQuiz, currentQIndex, questionsPerPage, userAnswers, showToast]);

  const handlePreviousPage = useCallback(() => {
    if (!activeQuiz) return;
    const perPage = Math.max(MIN_QUESTIONS_PER_PAGE, questionsPerPage);
    const pageStart = Math.floor(currentQIndex / perPage) * perPage;
    setCurrentQIndex(Math.max(0, pageStart - perPage));
  }, [activeQuiz, currentQIndex, questionsPerPage]);

  const handleOpenEditModal = (quiz: Quiz) => {
    setEditingQuiz(quiz);
    setEditTitle(quiz.title);
    setEditDescription(quiz.description || "");
    // Personal practice drills stay subjectless: never silently assign one.
    setEditSubjectId(quiz.subjectId || "");
    setEditQuizType(quiz.quizType || "teacher");
    setEditTimeLimit(quiz.timeLimitMinutes || 15);
    setEditLimitAttempts((quiz.attemptsAllowed || 0) > 0);
    setEditAttempts(quiz.attemptsAllowed || 3);
    setEditRevealAnswers(quiz.revealAnswers !== false);
    setEditDeadline(toLocalInputValue(quiz.deadline));
    setEditLayoutMode((quiz.layoutMode === "one" || quiz.layoutMode === "scroll" || quiz.layoutMode === "paged") ? quiz.layoutMode : "paged");
    setEditQuestionsPerPage(quiz.questionsPerPage || DEFAULT_QUESTIONS_PER_PAGE);
    setEditAssessmentPhase(quiz.assessmentPhase || "practice");
    setEditGroupTag(quiz.groupTag || "");
    setEditQuestions((quiz.questions || []).map(normalizeQuestionForEdit));
  };

  const handleSaveEditQuiz = async () => {
    if (!editingQuiz) return;
    for (let i = 0; i < editQuestions.length; i++) {
      const error = validateQuizQuestion(editQuestions[i], { requireAllOptions: true });
      if (error) {
        showToast(`Question ${i + 1}: ${error}`, "error");
        return;
      }
    }
    try {
      // Practice drills cannot move subjects or change scope: omit those keys
      // entirely so the backend ownership guard accepts the update.
      const isPractice = editingQuiz.quizType === "student";
      const selectedSubject = subjects.find((s) => s.id === editSubjectId);
      const res = await authFetch(`/api/quizzes/${editingQuiz.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: editTitle,
          description: editDescription,
          ...(isPractice
            ? {}
            : {
                subjectId: editSubjectId,
                subjectName: selectedSubject ? `${selectedSubject.code} - ${selectedSubject.name}` : editingQuiz.subjectName,
                quizType: editQuizType,
              }),
          timeLimitMinutes: editTimeLimit,
          passPercentage: FIXED_PASS_PERCENTAGE,
          difficulty: FIXED_DIFFICULTY,
          attemptsAllowed: editLimitAttempts ? editAttempts : 0,
          revealAnswers: editRevealAnswers,
          layoutMode: editLayoutMode,
          questionsPerPage: editLayoutMode === "paged" ? editQuestionsPerPage : DEFAULT_QUESTIONS_PER_PAGE,
          deadline: editDeadline ? new Date(editDeadline).toISOString() : null,
          assessmentPhase: editAssessmentPhase,
          groupTag: editGroupTag,
          questions: editQuestions,
        }),
      });

      if (res.ok) {
        const updated = await res.json();
        setQuizzes((prev) => {
          const others = prev.filter((q) => q.id !== editingQuiz.id);
          return [updated, ...others];
        });

        // --- Reset any in-progress attempt for this quiz so students cannot
        // resume the old attempt after the quiz has been edited. They must
        // start over from Question 1. ---
        const userId = currentUser?.id || "guest";
        localStorage.removeItem(`studylens_quiz_progress_${userId}_${editingQuiz.id}`);
        setSavedProgresses((prev) => {
          const copy = { ...prev };
          delete copy[editingQuiz.id];
          return copy;
        });
        if (activeQuiz?.id === editingQuiz.id) {
          setActiveQuiz(null);
          setCurrentQIndex(0);
          setUserAnswers({});
          setCompletedAttempt(null);
          setTargetEndTime(null);
          setSubmitError(null);
        }

        setEditingQuiz(null);
        if (updated?.reviewStatus === "pending" && editingQuiz.reviewStatus !== "pending") {
          showToast("Quiz saved. Because the questions changed, it is back in the review queue and unpublished until approved.", "info");
        }
      } else {
        const body = await res.json().catch(() => null);
        showToast(typeof body?.error === "string" ? body.error : "Could not save the quiz changes. Please try again.", "error");
      }
    } catch (err) {
      console.error("Save edit quiz error:", err);
    }
  };

  const confirmEditDiscard = useCallback(() => {
    const after = editPendingRef.current;
    editPendingRef.current = null;
    setEditDiscardOpen(false);
    setEditingQuiz(null);
    after?.();
  }, []);

  const cancelEditDiscard = useCallback(() => {
    editPendingRef.current = null;
    setEditDiscardOpen(false);
  }, []);

  const requestCloseEdit = useCallback((afterClose?: () => void) => {
    if (editDirty) {
      editPendingRef.current = afterClose ?? null;
      setEditDiscardOpen(true);
      return;
    }
    setEditingQuiz(null);
    afterClose?.();
  }, [editDirty]);

  // Escape key closes the discard dialog, or the whole modal when clean.
  useEffect(() => {
    if (!editingQuiz) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (editDiscardOpen) { setEditDiscardOpen(false); return; }
      requestCloseEdit();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editingQuiz, editDiscardOpen, requestCloseEdit]);

  // Native unsaved-changes prompt on browser refresh / close tab.
  useEffect(() => {
    if (!editingQuiz || !editDirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [editingQuiz, editDirty]);

  const openReviewQuiz = (quiz: Quiz, notice?: string | null) => {
    setReviewQuiz(quiz);
    setReviewNotice(notice ?? null);
  };

  const handleLoadQuizQuality = useCallback(async (quiz: Quiz): Promise<QuizQualityLoadResult> => {
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}/review`);
      const body = await res.json().catch(() => null);
      if (!res.ok) {
        return {
          ok: false,
          error:
            typeof body?.error === "string"
              ? body.error
              : "Could not check this quiz's quality. Please try again.",
        };
      }
      return {
        ok: true,
        report: {
          errors: Array.isArray(body?.errors) ? body.errors : [],
          warnings: Array.isArray(body?.warnings) ? body.warnings : [],
          issues: Array.isArray(body?.issues) ? (body.issues as QuizQualityIssue[]) : [],
        },
      };
    } catch (err) {
      console.error("Load quiz quality error:", err);
      return { ok: false, error: "Could not reach the server. Please try again." };
    }
  }, []);

  const handleReviewQuiz = async (
    quiz: Quiz,
    decision: "approve" | "reject",
    notes: string,
    acknowledgeWarnings: boolean
  ): Promise<ReviewResult> => {
    setIsReviewing(true);
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}/review`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ decision, notes, acknowledgeWarnings }),
      });
      const body = await res.json().catch(() => null);
      if (res.ok) {
        setQuizzes((prev) => prev.map((q) => (q.id === quiz.id ? body : q)));
        setReviewQuiz(null);
        setReviewNotice(null);
        showToast(
          decision === "approve"
            ? "Quiz approved. You can publish it now."
            : "Quiz sent back for rework and unpublished."
        );
        return { ok: true };
      }
      if (body?.code === "REVIEW_WARNINGS") {
        return {
          ok: false,
          code: "REVIEW_WARNINGS",
          warnings: body.warnings || [],
          issues: Array.isArray(body.issues) ? (body.issues as QuizQualityIssue[]) : [],
        };
      }
      return {
        ok: false,
        error: typeof body?.error === "string" ? body.error : "Could not review the quiz.",
        errors: body?.errors || [],
        issues: Array.isArray(body?.issues) ? (body.issues as QuizQualityIssue[]) : [],
      };
    } catch (err) {
      console.error("Review quiz error:", err);
      return { ok: false, error: "Could not reach the server. Please try again." };
    } finally {
      setIsReviewing(false);
    }
  };

  const handleDownloadAiken = async (quiz: Quiz) => {
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}/export-aiken`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        showToast(
          typeof body?.error === "string"
            ? body.error
            : "Could not export this quiz to Aiken format.",
          "error"
        );
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const slug = (quiz.title || "quiz").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "quiz";
      link.href = url;
      link.download = `${slug}-aiken.txt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      const skipped = Number(res.headers.get("X-Aiken-Warnings") || 0);
      if (skipped > 0) {
        showToast(
          `Aiken file downloaded. ${skipped} item(s) were skipped (identification or multiple-answer questions cannot be represented).`,
          "info"
        );
      } else {
        showToast("Aiken file downloaded. It can be imported into Moodle.");
      }
    } catch (err) {
      console.error("Aiken export error:", err);
      showToast("Could not export this quiz to Aiken format.", "error");
    }
  };

  const handleTogglePublish = async (quiz: Quiz) => {
    const publish = !quiz.isPublished;
    const reviewStatus = quiz.reviewStatus ?? "approved";
    if (publish && quiz.quizType === "teacher" && (reviewStatus === "pending" || reviewStatus === "rejected")) {
      openReviewQuiz(
        quiz,
        reviewStatus === "rejected"
          ? "This quiz was rejected. Fix the items and approve it before publishing."
          : "This quiz is waiting for instructor review. Approve it before publishing."
      );
      return;
    }
    if (publish && !quiz.subjectId) {
      openAssignQuizSubject(quiz, "Assign this quiz to a subject before publishing it.");
      return;
    }
    try {
      const res = await authFetch(`/api/quizzes/${quiz.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublished: publish }),
      });
      if (res.ok) {
        setQuizzes((prev) =>
          prev.map((q) => (q.id === quiz.id ? { ...q, isPublished: publish } : q))
        );
        showToast(publish ? "Quiz published." : "Quiz unpublished.");
      } else {
        const body = await res.json().catch(() => null);
        if (body?.code === "REVIEW_REQUIRED") {
          openReviewQuiz(quiz, body?.error || "This quiz must be approved before publishing.");
          return;
        }
        showToast(typeof body?.error === "string" ? body.error : "Could not update the quiz.", "error");
      }
    } catch (err) {
      console.error("Toggle publish error:", err);
    }
  };

  const openAssignQuizSubject = (quiz: Quiz, msg?: string | null) => {
    setAssignQuiz(quiz);
    setAssignQuizSubjectId(quiz.subjectId && quiz.subjectId !== "" && quiz.subjectId !== "personal" ? quiz.subjectId : "");
    setAssignQuizMsg(msg ?? null);
  };

  const handleAssignQuizSubject = async () => {
    if (!assignQuiz) {
      setAssignQuizMsg("Please select an assigned subject.");
      return;
    }
    setIsAssigningQuizSubject(true);
    setAssignQuizMsg(null);
    try {
      const selectedSubject = subjects.find((s) => s.id === assignQuizSubjectId);
      const res = await authFetch(`/api/quizzes/${assignQuiz.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subjectId: assignQuizSubjectId,
          subjectName: assignQuizSubjectId && selectedSubject
            ? `${selectedSubject.code} - ${selectedSubject.name}`
            : "",
        }),
      });
      if (res.ok) {
        const updated = await res.json();
        setQuizzes((prev) => prev.map((q) => (q.id === assignQuiz.id ? updated : q)));
        setAssignQuiz(null);
        showToast("Subject updated.");
      } else {
        const body = await res.json().catch(() => ({}));
        showToast(typeof body?.error === "string" ? body.error : "Could not assign the subject. Please try again.", "error");
      }
    } catch {
      showToast("Could not assign the subject. Please try again.", "error");
    } finally {
      setIsAssigningQuizSubject(false);
    }
  };

  const handleConfirmDeleteQuiz = async () => {
    if (!quizToDelete) return;
    try {
      const res = await authFetch(`/api/quizzes/${quizToDelete.id}`, { method: "DELETE" });
      if (res.ok) {
        setQuizzes((prev) => prev.filter((q) => q.id !== quizToDelete.id));
        const userId = currentUser?.id || "guest";
        localStorage.removeItem(`studylens_quiz_progress_${userId}_${quizToDelete.id}`);
        setSavedProgresses((prev) => {
          const copy = { ...prev };
          delete copy[quizToDelete.id];
          return copy;
        });
        showToast("Quiz deleted.");
      } else {
        const errData = await res.json().catch(() => ({}));
        showToast(errData?.error || "Could not delete the quiz. Please try again.", "error");
      }
    } catch (err) {
      console.error("Delete quiz error:", err);
      showToast("Could not delete the quiz. Please try again.", "error");
    } finally {
      setQuizToDelete(null);
    }
  };

  const handleDownloadQuiz = async (quiz: Quiz, format: "aiken" | "gift" | "pdf") => {
    setDownloadDropdownOpen(false);

    if (!quiz.id) {
      showToast("Quiz has not been saved yet. Please save it before exporting.", "error");
      return;
    }

    let downloaded = false;
    try {
      if (format === "pdf") {
        const res = await authFetch(`/api/quizzes/${encodeURIComponent(quiz.id)}/download-pdf`);
        if (!res.ok) throw new Error(`Server returned status ${res.status}`);
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        const slug = (quiz.title || "quiz").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "quiz";
        link.href = url;
        link.download = `${slug}.pdf`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
        downloaded = true;
        showToast("Quiz PDF downloaded.");
        return;
      }

      const endpoint = format === "gift" ? "export-gift" : "export-aiken";
      const res = await authFetch(`/api/quizzes/${quiz.id}/${endpoint}`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        showToast(
          typeof body?.error === "string"
            ? body.error
            : `Could not export this quiz to ${format}.`,
          "error"
        );
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const slug = (quiz.title || "quiz").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "quiz";
      link.href = url;
      link.download = `${slug}-${format}.txt`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      downloaded = true;

      const skipped = Number(res.headers.get(format === "gift" ? "X-Gift-Warnings" : "X-Aiken-Warnings") || 0);
      if (format === "gift") {
        if (skipped > 0) {
          showToast(`GIFT file downloaded. ${skipped} item(s) could not be exported.`, "info");
        } else {
          showToast("GIFT file downloaded. It includes all question types and can be imported into Moodle.");
        }
      } else {
        if (skipped > 0) {
          showToast(
            `Aiken file downloaded. ${skipped} item(s) were skipped (identification or multiple-answer questions cannot be represented in Aiken).`,
            "info"
          );
        } else {
          showToast("Aiken file downloaded. It can be imported into Moodle.");
        }
      }
    } catch (err) {
      if (!downloaded) {
        console.error(`${format} export error:`, err);
        showToast(`Could not export this quiz to ${format}.`, "error");
      }
    }
  };

  const handleQuizCreated = (saved: Quiz) => {
    setQuizzes((prev) => [saved, ...prev]);
  };

  // Filter Quizzes according to Privacy Rule and Subject selection
  const visibleQuizzes = quizzes.filter((q) => {
    // Unpublished quizzes are hidden from students entirely (staff still see them).
    if (q.isPublished === false && currentUser?.role !== "teacher" && currentUser?.role !== "admin") return false;
    if (selectedSubjectFilter !== "all" && q.subjectId !== selectedSubjectFilter) return false;
    return true;
  });

  // Derived paged-layout values (1-based page number).
  const questionsPerPageSafe = Math.max(MIN_QUESTIONS_PER_PAGE, questionsPerPage);
  const pageCount = activeQuiz
    ? Math.max(1, Math.ceil(activeQuiz.questions.length / questionsPerPageSafe))
    : 1;
  const currentPage = activeQuiz
    ? Math.min(pageCount, Math.floor(currentQIndex / questionsPerPageSafe) + 1)
    : 1;
  const isLastPage = currentPage >= pageCount;

  return {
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
    editDirty,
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
    reviewQuiz,
    reviewNotice,
    setReviewQuiz,
    setReviewNotice,
    isReviewing,
    openReviewQuiz,
    handleLoadQuizQuality,
    handleReviewQuiz,
    handleDownloadAiken,
    editQuestions,
    setEditQuestions,
    editQuestionListRef,
    editPromptRefs,
    editScrollTick,
    setEditScrollTick,
    markEditDirty,
    currentQIndex,
    setCurrentQIndex,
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
    downloadDropdownOpen,
    setDownloadDropdownOpen,
    handleDownloadQuiz,
    handleQuizCreated,
    visibleQuizzes,
  };
}

export type AssessmentPageState = ReturnType<typeof useAssessmentPage>;
