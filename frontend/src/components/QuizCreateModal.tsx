import { Plus, X, Sparkles, CheckCircle2, User, GraduationCap, Pencil, Upload, AlertTriangle, Info, Loader2 } from "lucide-react";
import { useState, useCallback, useRef, useEffect } from "react";
import { authFetch } from "../utils/authFetch";
import { useToast } from "../context/ToastContext";
import type {
  Quiz,
  QuizQuestion,
  Subject,
  DifficultyLevel,
  BloomsTaxonomy,
  AssessmentPhase,
  GroupTag,
} from "../types";
import { ConfirmDialog } from "./ConfirmDialog";
import { DEFAULT_QUESTIONS_PER_PAGE, resolveOptionIndex, resolveTrueFalseIndex } from "../pages/learning/assessment/assessmentUtils";

const FIXED_PASS_PERCENTAGE = 75;
const FIXED_DIFFICULTY: DifficultyLevel = "medium";
const MAX_IMPORT_QUESTIONS = 50;

const CORRECT_ANSWER_CARD_CLASS =
  "bg-green-500/10 border-green-500 text-green-700 dark:text-green-400 shadow-xs ring-1 ring-green-500";

const QUESTION_TYPES: { value: "multiple_choice" | "true_false" | "identification"; label: string }[] = [
  { value: "multiple_choice", label: "Multiple Choice" },
  { value: "true_false", label: "True / False" },
  { value: "identification", label: "Identification" },
];

interface CreateDraft {
  localId: string;
  question: string;
  type: "multiple_choice" | "true_false" | "identification";
  options: string[];
  correctAnswer: string | number;
  explanation: string;
  bloomsLevel: BloomsTaxonomy;
  difficulty: DifficultyLevel;
  topicTag: string;
}

function validateCreateDraft(q: CreateDraft): string | null {
  if (!q.question.trim()) return "Input a question.";

  if (q.type === "multiple_choice") {
    const options = q.options.map((o) => o.trim());
    if (options.length < 4 || options.some((o) => !o)) {
      return "Fill in all four answer options (A-D).";
    }
    const correctIdx = typeof q.correctAnswer === "number" ? q.correctAnswer : options.indexOf(String(q.correctAnswer));
    if (correctIdx < 0 || correctIdx >= options.length) {
      return "Select which option is the correct answer.";
    }
    return null;
  }

  if (q.type === "true_false") {
    return q.correctAnswer === "True" || q.correctAnswer === "False"
      ? null
      : "Select whether the correct answer is True or False.";
  }

  return q.correctAnswer.toString().trim() ? null : "Enter the exact answer for this identification question.";
}

const toLocalInputValue = (iso?: string | null): string => {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

export interface QuizCreateModalProps {
  open: boolean;
  onClose: () => void;
  onSaved: (saved: Quiz) => void;
  subjects: Subject[];
  currentUserId?: string;
  currentUserName?: string;
  canManageCourseQuizzes: boolean;
  defaultScope?: "teacher" | "student";
  lockSubject?: boolean;
  initialSubjectId?: string;
  initialSubjectName?: string;
  quizToEdit?: Quiz | null;
  onOpenAI?: () => void;
}

export function QuizCreateModal(props: QuizCreateModalProps) {
  const {
    open,
    onClose,
    onSaved,
    subjects,
    currentUserId,
    currentUserName,
    canManageCourseQuizzes,
    defaultScope,
    lockSubject = false,
    initialSubjectId,
    initialSubjectName,
    quizToEdit,
    onOpenAI,
  } = props;
  const { showToast } = useToast();

  const [scope, setScope] = useState<"teacher" | "student">(
    quizToEdit
      ? quizToEdit.quizType === "student"
        ? "student"
        : "teacher"
      : defaultScope ?? (canManageCourseQuizzes ? "teacher" : "student")
  );
  const [title, setTitle] = useState(quizToEdit?.title || "");
  const [subjectId, setSubjectId] = useState(
    quizToEdit
      ? quizToEdit.subjectId && quizToEdit.subjectId !== "personal"
        ? quizToEdit.subjectId
        : initialSubjectId || ""
      : initialSubjectId || ""
  );
  const [timeLimit, setTimeLimit] = useState(quizToEdit?.timeLimitMinutes || 15);
  const [topicTag, setTopicTag] = useState("");
  const [limitAttempts, setLimitAttempts] = useState((quizToEdit?.attemptsAllowed || 0) > 0);
  const [attempts, setAttempts] = useState(quizToEdit?.attemptsAllowed || 3);
  const [revealAnswers, setRevealAnswers] = useState(quizToEdit ? quizToEdit.revealAnswers !== false : true);
  const [layoutMode, setLayoutMode] = useState(quizToEdit?.layoutMode || "paged");
  const [questionsPerPage, setQuestionsPerPage] = useState(quizToEdit?.questionsPerPage || DEFAULT_QUESTIONS_PER_PAGE);
  const [deadline, setDeadline] = useState(toLocalInputValue(quizToEdit?.deadline));
  const [assessmentPhase, setAssessmentPhase] = useState<AssessmentPhase>(
    quizToEdit?.assessmentPhase || "practice"
  );
  const [groupTag, setGroupTag] = useState<GroupTag | "">(quizToEdit?.groupTag || "");
  const [draftQuestions, setDraftQuestions] = useState<CreateDraft[]>(
    (quizToEdit?.questions || []).map((q, i) => {
      let correctAnswer = "";
      if (q.type === "true_false") {
        const tf = resolveTrueFalseIndex(q.correctAnswer);
        correctAnswer = tf === 1 ? "False" : tf === 0 ? "True" : "";
      } else if (q.type === "multiple_choice") {
        const options = q.options || [];
        const idx = Array.isArray(q.correctAnswer)
          ? resolveOptionIndex(q.correctAnswer[0], options)
          : resolveOptionIndex(q.correctAnswer, options);
        correctAnswer = idx >= 0 && options[idx] !== undefined ? options[idx] : String(q.correctAnswer ?? "");
      } else {
        correctAnswer = String(q.correctAnswer ?? "");
      }
      return {
        localId: `q-${i}`,
        question: q.question,
        type: q.type as "multiple_choice" | "true_false" | "identification",
        options: q.type === "multiple_choice" ? [...(q.options || [])] : [],
        correctAnswer,
        explanation: q.explanation || "",
        bloomsLevel: q.bloomsLevel || "Understanding",
        difficulty: q.difficulty || "medium",
        topicTag: q.topicTag || "Core Concepts",
      };
    })
  );

  // Current single draft question being edited above the added-questions list.
  const [draftQuestion, setDraftQuestion] = useState("");
  const [draftType, setDraftType] = useState<CreateDraft["type"]>("multiple_choice");
  const [draftCorrect, setDraftCorrect] = useState<string | number>(""); // option text for MC/TF, exact text for ID
  const [draftExplanation, setDraftExplanation] = useState("");
  const [draftOpts, setDraftOpts] = useState<string[]>(["", "", "", ""]);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Import tab state
  const [importActive, setImportActive] = useState(false);
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importParsing, setImportParsing] = useState(false);
  const [importPreview, setImportPreview] = useState<CreateDraft[] | null>(null);
  const [importWarnings, setImportWarnings] = useState<string[]>([]);
  const [importFormat, setImportFormat] = useState<string | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

  const selectedSubject = subjects.find((s) => s.id === subjectId);
  const subjectLabel = selectedSubject
    ? `${selectedSubject.code} - ${selectedSubject.name}`
    : initialSubjectName || "";

  const isPractice = scope === "student";

  // Discard confirmation when leaving with unsaved work.
  const [discardOpen, setDiscardOpen] = useState(false);
  const [dirty, setDirty] = useState(false);
  const pendingActionRef = useRef<(() => void) | null>(null);
  const markDirty = useCallback(() => setDirty(true), []);

  const confirmDiscard = useCallback(() => {
    const after = pendingActionRef.current;
    pendingActionRef.current = null;
    setDiscardOpen(false);
    onClose();
    after?.();
  }, [onClose]);

  const cancelDiscard = useCallback(() => {
    pendingActionRef.current = null;
    setDiscardOpen(false);
  }, []);

  const requestClose = useCallback((afterClose?: () => void) => {
    if (dirty) {
      pendingActionRef.current = afterClose ?? null;
      setDiscardOpen(true);
      return;
    }
    onClose();
    afterClose?.();
  }, [dirty, onClose]);

  // Escape key closes the discard dialog, or the whole modal when clean.
  useEffect(() => {
    if (!open) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (discardOpen) { setDiscardOpen(false); return; }
      requestClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, discardOpen, requestClose]);

  // Native unsaved-changes prompt on browser refresh / close tab.
  useEffect(() => {
    if (!open || !dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
      e.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [open, dirty]);

  const clearDraftForm = useCallback(() => {
    setEditingDraftId(null);
    setDraftQuestion("");
    setDraftCorrect("");
    setDraftExplanation("");
    setDraftOpts(["", "", "", ""]);
    setDraftError(null);
  }, []);

  const startEditDraft = useCallback((q: CreateDraft) => {
    setEditingDraftId(q.localId);
    setDraftQuestion(q.question);
    setDraftType(q.type);
    setDraftExplanation(q.explanation);
    setDraftError(null);

    if (q.type === "multiple_choice") {
      const options = [...q.options];
      while (options.length < 4) options.push("");
      setDraftOpts(options.slice(0, 4));
      const rawCorrect = Array.isArray(q.correctAnswer) ? q.correctAnswer[0] : q.correctAnswer;
      const correctIdx = resolveOptionIndex(rawCorrect, q.options);
      setDraftCorrect(correctIdx >= 0 ? correctIdx : "");
    } else if (q.type === "true_false") {
      const tfIdx = resolveTrueFalseIndex(q.correctAnswer);
      setDraftOpts(["", "", "", ""]);
      setDraftCorrect(tfIdx === 1 ? "False" : tfIdx === 0 ? "True" : "");
    } else {
      setDraftOpts(["", "", "", ""]);
      setDraftCorrect(String(q.correctAnswer ?? ""));
    }
  }, []);

  const addDraftQuestion = useCallback(() => {
    const draft: CreateDraft = {
      localId: editingDraftId || `q-${Date.now()}`,
      question: draftQuestion.trim(),
      type: draftType,
      options: draftType === "multiple_choice" ? draftOpts.map((o) => o.trim()) : [],
      correctAnswer: draftCorrect,
      explanation: draftExplanation.trim(),
      bloomsLevel: "Understanding",
      difficulty: FIXED_DIFFICULTY,
      topicTag: topicTag || "Core Concepts",
    };

    const error = validateCreateDraft(draft);
    if (error) {
      setDraftError(error);
      showToast(error, "error");
      return;
    }

    setDraftQuestions((prev) =>
      editingDraftId
        ? prev.map((q) => (q.localId === editingDraftId ? draft : q))
        : [...prev, draft]
    );
    clearDraftForm();
    markDirty();
  }, [editingDraftId, draftQuestion, draftType, draftCorrect, draftExplanation, draftOpts, topicTag, clearDraftForm, markDirty, showToast]);

  const removeDraftQuestion = useCallback((localId: string) => {
    setDraftQuestions((prev) => prev.filter((q) => q.localId !== localId));
    if (editingDraftId === localId) clearDraftForm();
    markDirty();
  }, [editingDraftId, clearDraftForm, markDirty]);

  const buildQuizQuestions = useCallback((): QuizQuestion[] =>
    draftQuestions.map((q) => ({
      id: q.localId,
      question: q.question,
      type: q.type,
      options:
        q.type === "multiple_choice"
          ? q.options.filter((o) => o.trim() !== "")
          : q.type === "true_false"
            ? ["True", "False"]
            : [],
      correctAnswer:
        q.type === "multiple_choice"
          ? typeof q.correctAnswer === "number" && q.correctAnswer >= 0 && q.correctAnswer < q.options.length
            ? q.correctAnswer
            : q.options.indexOf(String(q.correctAnswer))
          : q.type === "true_false"
            ? resolveTrueFalseIndex(q.correctAnswer) === 1
              ? 1
              : 0
            : q.correctAnswer,
      explanation: q.explanation,
      bloomsLevel: q.bloomsLevel,
      difficulty: q.difficulty,
      topicTag: q.topicTag || "Core Concepts",
    })), [draftQuestions]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      showToast("Quiz title is required.", "error");
      return;
    }
    if (draftQuestions.length === 0) {
      showToast("Add at least one question, or use the AI Quiz Generator instead.", "error");
      return;
    }
    for (let i = 0; i < draftQuestions.length; i++) {
      const error = validateCreateDraft(draftQuestions[i]);
      if (error) {
        showToast(`Question ${i + 1}: ${error}`, "error");
        return;
      }
    }

    setSubmitting(true);
    try {
      const questions = buildQuizQuestions();
      const payload: Record<string, unknown> = {
        title: title.trim(),
        description: isPractice ? `Personal practice drill on ${title.trim()}` : `Course assessment on ${title.trim()}`,
        questions,
        timeLimitMinutes: timeLimit,
        passPercentage: FIXED_PASS_PERCENTAGE,
        difficulty: FIXED_DIFFICULTY,
        attemptsAllowed: limitAttempts ? attempts : 0,
        revealAnswers,
        layoutMode,
        questionsPerPage: layoutMode === "paged" ? questionsPerPage : DEFAULT_QUESTIONS_PER_PAGE,
        deadline: deadline ? new Date(deadline).toISOString() : null,
        assessmentPhase: isPractice ? "practice" : assessmentPhase,
        groupTag: isPractice ? "" : groupTag,
      };

      if (!isPractice) {
        payload.subjectId = subjectId;
        payload.subjectName = subjectLabel;
        payload.quizType = "teacher";
        // Preserve publication state when editing; only a fresh quiz auto-publishes.
        payload.isPublished = quizToEdit ? quizToEdit.isPublished : true;
        payload.createdById = currentUserId || "usr-teacher-1";
        payload.createdByName = currentUserName || "Faculty Instructor";
      } else {
        payload.subjectId = "personal";
        payload.subjectName = "Personal Practice";
        payload.quizType = "student";
        payload.isPublished = true;
        payload.createdById = currentUserId || "";
        payload.createdByName = currentUserName || "Student User";
      }

      // Practice drills cannot move subjects or change scope on update.
      if (quizToEdit && quizToEdit.quizType === "student") {
        delete payload.subjectId;
        delete payload.subjectName;
        delete payload.quizType;
        delete payload.isPublished;
      }

      const res = quizToEdit
        ? await authFetch(`/api/quizzes/${quizToEdit.id}`, {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          })
        : await authFetch("/api/quizzes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          });

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        showToast(typeof body?.error === "string" ? body.error : "Could not save the quiz.", "error");
        return;
      }

      const saved = (await res.json()) as Quiz;
      onSaved(saved);
      showToast(quizToEdit ? "Quiz updated" : "Quiz created");
      onClose();
    } catch (err) {
      console.error("Save quiz error:", err);
      showToast("Could not save the quiz. Please try again.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  // ------------------------------------------------------------------
  // Quiz Import handlers
  // ------------------------------------------------------------------

  const handleImportFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0] || null;
    if (!file) return;
    const ext = file.name.split(".").pop()?.toLowerCase() || "";
    if (!["txt", "gift", "csv"].includes(ext)) {
      setImportError("Unsupported file type. Use .txt (Aiken/GIFT), .gift, or .csv.");
      setImportFile(null);
      return;
    }
    setImportFile(file);
    setImportError(null);
    setImportPreview(null);
    setImportWarnings([]);
    setImportFormat(null);
    // Auto-parse immediately after file selection
    void handleImportUpload();
  };

  const handleImportUpload = async () => {
    if (!importFile) return;
    setImportParsing(true);
    setImportError(null);
    setImportPreview(null);
    setImportWarnings([]);
    setImportFormat(null);

    const formData = new FormData();
    formData.append("file", importFile);
    formData.append("title", title.trim() || `Imported Quiz (${importFile.name})`);
    if (!isPractice && subjectId) {
      formData.append("subjectId", subjectId);
      formData.append("subjectName", subjectLabel);
    }

    try {
      const res = await authFetch("/api/quizzes/import", {
        method: "POST",
        body: formData,
        // Don't set Content-Type; browser sets it with boundary for FormData
      } as RequestInit);

      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setImportError(
          typeof body?.error === "string"
            ? body.error
            : `Import failed (${res.status}).`
        );
        return;
      }

      const saved = (await res.json()) as Quiz & {
        importWarnings?: string[];
        importFormat?: string;
      };

      // Convert backend questions into CreateDraft format for live preview.
      const drafts: CreateDraft[] = (saved.questions || []).map((q: QuizQuestion, idx: number) => {
        let correctAnswer = "";
        if (q.type === "true_false") {
          correctAnswer = typeof q.correctAnswer === "number" ? (q.correctAnswer === 0 ? "True" : "False") : String(q.correctAnswer);
        } else if (q.type === "multiple_choice") {
          const options = q.options || [];
          const idxNum = Array.isArray(q.correctAnswer) ? q.correctAnswer[0] : q.correctAnswer;
          correctAnswer = typeof idxNum === "number" && options[idxNum] !== undefined ? options[idxNum] : String(q.correctAnswer ?? "");
        } else {
          correctAnswer = String(q.correctAnswer ?? "");
        }
        return {
          localId: `import-${idx}`,
          question: q.question,
          type: q.type,
          options: q.type === "multiple_choice" ? [...(q.options || [])] : [],
          correctAnswer,
          explanation: q.explanation || "",
          bloomsLevel: q.bloomsLevel || "Understanding",
          difficulty: q.difficulty || "medium",
          topicTag: q.topicTag || "Core Concepts",
        };
      });

      setImportPreview(drafts);
      setImportWarnings(saved.importWarnings || []);
      setImportFormat(saved.importFormat || "");
      showToast(
        `Imported ${drafts.length} question(s) from ${importFile.name} (${saved.importFormat}). Review below, then add to quiz.`,
        "info"
      );
    } catch (err) {
      console.error("Import error:", err);
      setImportError("Import failed. Please try again.");
    } finally {
      setImportParsing(false);
    }
  };

  const handleImportAddQuestions = () => {
    if (!importPreview) return;
    setDraftQuestions((prev) => [...prev, ...importPreview]);
    markDirty();
    setImportActive(false);
    setImportFile(null);
    setImportPreview(null);
    setImportWarnings([]);
    setImportFormat(null);
    setImportError(null);
    showToast(`${importPreview.length} question(s) added to quiz.`);
  };

  const handleImportCancel = () => {
    setImportActive(false);
    setImportFile(null);
    setImportPreview(null);
    setImportWarnings([]);
    setImportFormat(null);
    setImportError(null);
  };

  if (!open) return null;

  return (
    <>
      <div
        role="dialog" aria-modal="true" className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-start justify-center p-4 overflow-y-auto"
        onClick={(e) => {
          if (e.target === e.currentTarget) requestClose();
        }}
      >
      <div className="bg-card border border-border rounded-2xl max-w-5xl w-full shadow-xl my-6 px-4 max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between border-b border-border pt-4 pb-6">
          <div className="flex items-center space-x-2 flex-1 min-w-0">
            <div className={`p-2 rounded-xl ${
              canManageCourseQuizzes
                ? "bg-structure text-primary dark:text-indigo-300"
                : "bg-structure text-primary dark:text-indigo-300"
            }`}>
              {canManageCourseQuizzes ? (
                <GraduationCap className="w-5 h-5" />
              ) : (
                <User className="w-5 h-5" />
              )}
            </div>
            <div className="flex-1 min-w-0">
              <h3 className="text-base font-bold text-foreground truncate">
                {canManageCourseQuizzes
                  ? "Create Course Quiz / Examination"
                  : "Create Student Practice Quiz"}
              </h3>
              <p className="text-xs text-muted-foreground truncate">
                {canManageCourseQuizzes
                  ? "Faculty Assessment Portal - Manual or Generated Questions"
                  : "Private self-study practice assessment"}
              </p>
            </div>
          </div>
          <button
            onClick={() => requestClose()}
            className="p-2 text-muted-foreground hover:text-foreground rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {onOpenAI && (
          <button
            type="button"
            onClick={() => requestClose(onOpenAI)}
            className="w-full inline-flex items-center justify-center space-x-1.5 px-3 py-2 bg-structure hover:bg-structure-strong text-structure-foreground rounded-xl text-xs font-bold shadow-sm transition-all cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>Generate with AI (opens AI Study Assistant)</span>
          </button>
        )}

        {/* Question Source Tabs */}
        <div className="flex gap-1">
          <button
            type="button"
            onClick={() => setImportActive(false)}
            className={`px-3 py-2 text-xs font-bold rounded-lg transition-all ${
              importActive
                ? "bg-muted text-muted-foreground"
                : "bg-structure text-structure-foreground"
            }`}
          >
            Manual Entry
          </button>
          {canManageCourseQuizzes && (
            <button
              type="button"
              onClick={() => {
                setImportActive(true);
                setImportError(null);
                setImportPreview(null);
              }}
              className={`px-3 py-2 text-xs font-bold rounded-lg transition-all ${
                importActive
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              <Upload className="w-3 h-3 inline mr-1" />
              Import Quiz File
            </button>
          )}
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 text-xs">
          {/* Settings card */}
          <div className="space-y-4 lg:bg-muted/20 lg:border lg:border-border lg:rounded-2xl lg:p-4">
            {/* Row 1: Quiz Scope (staff only - students always create personal drills) */}
            {canManageCourseQuizzes ? (
              <div className="transition-opacity duration-200">
                <div className="flex items-center gap-2 mb-1">
                  <label className="block font-bold text-foreground mb-0 text-xs">Quiz Scope</label>
                </div>
                <select
                  value={scope}
                  onChange={(e) => {
                    setScope(e.target.value as "teacher" | "student");
                    markDirty();
                  }}
                  className="w-full p-2 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary font-semibold"
                >
                  <option value="teacher">Course Subject Quiz (For Enrolled Class Students)</option>
                  <option value="student">Personal Practice Drill (Private to Yourself)</option>
                </select>
              </div>
            ) : (
              <div className="bg-muted/30 border border-border rounded-xl p-3 text-xs text-muted-foreground">
                This quiz will be saved as a{" "}
                <strong className="text-foreground font-semibold">Personal Practice Drill</strong> that only you can see
                and take.
              </div>
            )}

            {/* Row 2: Title and (Conditional) Associated Subject */}
            <div className={`grid gap-3 ${scope === "teacher" ? "grid-cols-1 md:grid-cols-2" : "grid-cols-1"}`}>
              <div>
                <label className="block font-bold text-foreground mb-1 text-xs">Quiz Title</label>
                <input
                  type="text"
                  value={title}
                  onChange={(e) => {
                    setTitle(e.target.value);
                    markDirty();
                  }}
                  placeholder={
                    scope === "teacher"
                      ? "e.g. Data Structures Midterm Examination"
                      : "e.g. Graph Algorithms Self-Test"
                  }
                  className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              {scope === "teacher" && (
                <div className="transition-opacity duration-200">
                  <label className="block font-bold text-foreground mb-1 text-xs">Associated Course Subject</label>
                  {lockSubject ? (
                    <p className="px-3 py-2 border border-border bg-muted/20 text-foreground rounded-xl font-semibold text-xs">
                      {subjectLabel || "This subject"}
                    </p>
                  ) : (
                    <select
                      value={subjectId}
                      onChange={(e) => {
                    setSubjectId(e.target.value);
                    markDirty();
                  }}
                      className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    >
                      <option value="">Select a subject (optional)</option>
                      {subjects
                        .filter((sub) => !canManageCourseQuizzes || sub.teacherId === currentUserId || true)
                        .map((sub) => (
                          <option key={sub.id} value={sub.id}>
                            {sub.code} - {sub.name}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              )}
            </div>

            {/* Row 3: Parameters */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-bold text-foreground mb-1 text-xs">Time (Mins)</label>
                <input
                  type="number"
                  min={1}
                  value={timeLimit}
                  onChange={(e) => {
                    setTimeLimit(Number(e.target.value));
                    markDirty();
                  }}
                  className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>

              <div>
                <label className="block font-bold text-foreground mb-1 text-xs">Topic Tag</label>
                <input
                  type="text"
                  value={topicTag}
                  onChange={(e) => {
                    setTopicTag(e.target.value);
                    markDirty();
                  }}
                  placeholder="e.g. Core Concepts"
                  className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                />
              </div>
            </div>

            {/* Row 3c: Quiz Layout / Paging */}
            <div>
              <label className="block font-bold text-foreground mb-1 text-xs">Quiz Layout</label>
              <select
                value={layoutMode}
                onChange={(e) => {
                  setLayoutMode(e.target.value as "one" | "scroll" | "paged");
                  markDirty();
                }}
                className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
              >
                <option value="paged">Paged (questions split across pages)</option>
                <option value="scroll">Scroll (all questions on one page)</option>
                <option value="one">One Question at a Time</option>
              </select>
              <p className="text-[11px] text-muted-foreground mt-1">
                Students see questions according to this layout when taking the quiz.
              </p>
              {layoutMode === "paged" && (
                <div className="mt-2 grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block font-bold text-foreground mb-1 text-xs">Questions Per Page</label>
                    <input
                      type="number"
                      min={1}
                      max={50}
                      value={questionsPerPage}
                      onChange={(e) => {
                        setQuestionsPerPage(Math.max(1, Math.min(50, Number(e.target.value) || DEFAULT_QUESTIONS_PER_PAGE)));
                        markDirty();
                      }}
                      className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 self-start sm:self-baseline">
                    Only applies when layout is Paged. Defaults to {DEFAULT_QUESTIONS_PER_PAGE}.
                  </p>
                </div>
              )}
            </div>

            {/* Row 3d: Learning-impact instrumentation (teacher/course quizzes only) */}
            {scope === "teacher" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold text-foreground mb-1 text-xs">Learning-Impact Phase</label>
                  <select
                    value={assessmentPhase}
                    onChange={(e) => {
                      setAssessmentPhase(e.target.value as AssessmentPhase);
                      markDirty();
                    }}
                    className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="practice">Practice / Regular quiz</option>
                    <option value="pre_test">Pre-test (baseline)</option>
                    <option value="post_test">Post-test (after instruction)</option>
                    <option value="retention">Retention (delayed follow-up)</option>
                  </select>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Pre/post/retention quizzes feed the Learning Impact analytics.
                  </p>
                </div>
                <div>
                  <label className="block font-bold text-foreground mb-1 text-xs">Class Group</label>
                  <select
                    value={groupTag}
                    onChange={(e) => {
                      setGroupTag(e.target.value as GroupTag | "");
                      markDirty();
                    }}
                    className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  >
                    <option value="">— Untagged —</option>
                    <option value="experimental">Experimental (with AI tool)</option>
                    <option value="control">Control (baseline)</option>
                  </select>
                  <p className="text-[11px] text-muted-foreground mt-1">
                    Tag which class received the AI intervention for an honest comparison.
                  </p>
                </div>
              </div>
            )}

            {/* Row 3b: Attempt Limit (teacher/course quizzes only) */}
            {scope === "teacher" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 transition-opacity duration-200">
                <div className="flex items-center gap-2 mb-1">
                  <input
                    type="checkbox"
                    id="create-limit-attempts"
                    checked={limitAttempts}
                    onChange={(e) => {
                      setLimitAttempts(e.target.checked);
                      markDirty();
                    }}
                    className="w-4 h-4 accent-primary cursor-pointer"
                  />
                  <label htmlFor="create-limit-attempts" className="font-bold text-foreground text-xs cursor-pointer">
                    Limit attempts per student
                  </label>
                </div>
                {limitAttempts && (
                  <div className="transition-opacity duration-200">
                    <label className="block font-bold text-foreground mb-1 text-xs">Max Attempts</label>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      value={attempts}
                      onChange={(e) => {
                      setAttempts(Math.max(1, Math.min(99, Number(e.target.value) || 1)));
                      markDirty();
                    }}
                      className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                    />
                  </div>
                )}
                <div className="flex items-center gap-2 mb-1">
                  <input
                    type="checkbox"
                    id="create-reveal-answers"
                    checked={revealAnswers}
                    onChange={(e) => {
                      setRevealAnswers(e.target.checked);
                      markDirty();
                    }}
                    className="w-4 h-4 accent-primary cursor-pointer"
                  />
                  <label htmlFor="create-reveal-answers" className="font-bold text-foreground text-xs cursor-pointer">
                    Students can see correct answers after submitting
                  </label>
                </div>
                <div className="sm:col-span-2 transition-opacity duration-200">
                  <label className="block font-bold text-foreground mb-1 text-xs">Deadline (Optional)</label>
                  <input
                    type="datetime-local"
                    value={deadline}
                    onChange={(e) => {
                      setDeadline(e.target.value);
                      markDirty();
                    }}
                    className="w-full p-2.5 bg-muted/30 border border-border rounded-xl text-xs text-foreground focus:outline-none focus:ring-2 focus:ring-primary"
                  />
                  <p className="text-[11px] text-muted-foreground mt-1">
                    After this date students can no longer submit. Unattempted quizzes are marked Missing (0%) in grades.
                  </p>
                </div>
              </div>
            )}
          </div>

          {!importActive && (
          <>
          {/* Manual Question Builder */}
          <div className="space-y-4 lg:bg-muted/20 lg:border lg:border-border lg:rounded-2xl lg:p-4">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div>
                <h4 className="font-bold text-foreground text-xs">Manual Question Builder</h4>
                <p className="text-[11px] text-muted-foreground">{draftQuestions.length} Question(s) Added</p>
              </div>
              <div className="flex items-center gap-1.5">
                {editingDraftId && (
                  <button
                    type="button"
                    onClick={clearDraftForm}
                    className="px-3 py-1.5 bg-muted text-foreground rounded-xl text-xs font-bold cursor-pointer flex items-center space-x-1"
                  >
                    <X className="w-3.5 h-3.5" />
                    <span>Cancel Edit</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={addDraftQuestion}
                  className="px-3.5 py-1.5 bg-structure text-structure-foreground hover:bg-structure-strong rounded-xl text-xs font-bold cursor-pointer flex items-center space-x-1 shadow-xs"
                >
                  {editingDraftId ? <Pencil className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>{editingDraftId ? "Update Question" : "Add Question"}</span>
                </button>
              </div>
            </div>

            <div className="space-y-3 pt-1">
              {draftError && <p className="text-[11px] font-bold text-rose-600">{draftError}</p>}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-muted-foreground mb-1">Question</label>
                  <input
                    type="text"
                    value={draftQuestion}
                    onChange={(e) => {
                      setDraftQuestion(e.target.value);
                      markDirty();
                    }}
                    placeholder="Type the question..."
                    className="w-full p-2 bg-card border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground mb-1">Question Type</label>
                  <select
                    value={draftType}
                    onChange={(e) => {
                      setDraftType(e.target.value as CreateDraft["type"]);
                      markDirty();
                    }}
                    className="w-full p-2 bg-card border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30"
                  >
                    {QUESTION_TYPES.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {draftType === "identification" ? (
                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground mb-1">Exact Answer</label>
                  <input
                    type="text"
                    value={String(draftCorrect || "")}
                    onChange={(e) => setDraftCorrect(e.target.value)}
                    placeholder="Type the exact answer students must enter"
                    className="w-full p-2 bg-card border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30"
                  />
                </div>
              ) : draftType === "true_false" ? (
                <div>
                  <label className="block text-[11px] font-bold text-muted-foreground mb-1">Correct Answer</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 mt-1">
                    {[0, 1].map((tfIdx) => {
                      const label = tfIdx === 0 ? "True" : "False";
                      return (
                        <div key={tfIdx} className="flex items-center gap-2">
                          <button
                            type="button"
                            role="button"
                            tabIndex={0}
                            onClick={() => {
                              setDraftCorrect(label);
                              setDraftError(null);
                              markDirty();
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                e.currentTarget.click();
                              }
                            }}
                            className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-all ${draftCorrect === label ? CORRECT_ANSWER_CARD_CLASS : "bg-muted/40 border-border text-muted-foreground hover:bg-muted"}`}
                          >
                            {draftCorrect === label ? <CheckCircle2 className="w-4 h-4 text-green-500" /> : null}
                          </button>
                          <input
                            type="text"
                            value={label}
                            disabled
                            readOnly
                            className="w-full p-2 bg-card border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30"
                          />
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <>
                  <div>
                    <label className="block text-[11px] font-bold text-muted-foreground mb-1">Answer Options</label>
                    <p className="text-[10px] text-muted-foreground mt-1">Tap the correct answer letter.</p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {[0, 1, 2, 3].map((i) => (
                      <div key={i} className="flex items-center gap-2">
                        <button
                          type="button"
                          role="button"
                          tabIndex={0}
                          onClick={() => {
                            setDraftCorrect(i);
                            setDraftError(null);
                            markDirty();
                          }}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              e.currentTarget.click();
                            }
                          }}
                          className={`w-7 h-7 rounded-full border flex items-center justify-center shrink-0 cursor-pointer transition-all ${draftCorrect === i ? CORRECT_ANSWER_CARD_CLASS : "bg-muted/40 border-border text-muted-foreground hover:bg-muted"}`}
                        >
                          <span className="text-[10px] font-bold">
                            {draftCorrect === i ? <CheckCircle2 className="w-3.5 h-3.5 text-green-500" /> : String.fromCharCode(65 + i)}
                          </span>
                        </button>
                        <input
                          type="text"
                          value={draftOpts[i]}
                          onChange={(e) => {
                            const updated = [...draftOpts];
                            updated[i] = e.target.value;
                            setDraftOpts(updated);
                            setDraftError(null);
                            markDirty();
                          }}
                          placeholder={`Option ${String.fromCharCode(65 + i)}`}
                          className="flex-1 min-w-0 p-2 bg-card border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30"
                        />
                      </div>
                    ))}
                  </div>
                </>
              )}

              <div>
                <label className="block text-[11px] font-bold text-muted-foreground mb-1">Explanation / Solution Notes</label>
                <input
                  type="text"
                  value={draftExplanation}
                    onChange={(e) => {
                      setDraftExplanation(e.target.value);
                      markDirty();
                    }}
                  placeholder="Brief explanation for why this answer is correct..."
                  className="w-full p-2 bg-card border border-border rounded-xl text-xs text-foreground focus:outline-none focus:border-primary focus:ring-2 focus:ring-ring/30"
                />
              </div>
            </div>

            {/* Added Questions List */}
            {draftQuestions.length > 0 && (
              <div className="space-y-2 pt-3 border-t border-border">
                <p className="text-[11px] font-bold text-foreground">Questions Included in Quiz:</p>
                <div className="space-y-1.5 overflow-y-auto pr-1">
                  {draftQuestions.map((q, i) => (
                    <div key={q.localId} className="flex items-center justify-between p-2.5 bg-card border border-border rounded-xl text-xs">
                      <div className="flex items-center space-x-2 truncate pr-2">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-primary/10 text-primary uppercase">
                          {q.type.replace("_", " ").toUpperCase()}
                        </span>
                        <span className="truncate font-medium">{i + 1}. {q.question}</span>
                      </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => startEditDraft(q)}
                          className="text-primary hover:text-primary/80 p-1 rounded hover:bg-primary/10 cursor-pointer"
                          title="Edit question"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => removeDraftQuestion(q.localId)}
                          className="text-rose-600 hover:text-rose-700 p-1 rounded hover:bg-rose-500/10 cursor-pointer"
                          title="Remove question"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
          </>
          )}

          {importActive && (
          <div className="space-y-4 lg:bg-muted/20 lg:border lg:border-border lg:rounded-2xl lg:p-4">
            <div className="flex items-center justify-between pb-2 border-b border-border">
              <div>
                <h4 className="font-bold text-foreground text-xs">Import Quiz File</h4>
                <p className="text-[11px] text-muted-foreground">
                  Supported: .txt (Aiken/GIFT), .gift, .csv — up to {MAX_IMPORT_QUESTIONS} questions
                </p>
              </div>
              {importParsing && (
                <div className="flex items-center gap-2">
                  <Loader2 className="w-3 h-3 animate-spin" />
                  <span className="text-xs text-muted-foreground">Parsing…</span>
                </div>
              )}
              {!importParsing && importError && (
                <button
                  type="button"
                  onClick={handleImportCancel}
                  className="text-rose-600 hover:text-rose-700 p-1 rounded hover:bg-rose-500/10 cursor-pointer"
                  title="Dismiss error"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {importError && (
              <div className="p-3 bg-rose-50/20 border border-rose-200 rounded-xl text-xs">
                <div className="flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                  <p className="font-bold text-rose-800">{importError}</p>
                </div>
              </div>
            )}
            {importWarnings.length > 0 && (
              <div className="p-3 bg-amber-50/20 border border-amber-200 rounded-xl text-xs mb-3">
                <div className="flex items-start gap-2">
                  <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold text-amber-800 mb-1">Import notes:</p>
                    <ul className="list-disc list-inside text-amber-700 text-[10px]">
                      {importWarnings.map((w, i) => (
                        <li key={i}>{w}</li>
                      ))}
                    </ul>
                  </div>
                </div>
              </div>
            )}

            {!importPreview && (
              <div
                className="border-2 border-dashed border-border rounded-xl p-6 text-center hover:border-primary/50 transition-colors cursor-pointer"
                onClick={() => {
                  fileInputRef.current?.click();
                }}
              >
                <div className="flex flex-col items-center gap-3">
                  <Upload className="w-8 h-8 text-primary" />
                  <p className="font-medium text-foreground text-xs">Upload quiz file</p>
                  <p className="text-[10px] text-muted-foreground">
                    .txt (Aiken or GIFT), .gift, or .csv
                  </p>
                </div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".txt,.gift,.csv"
                  onChange={handleImportFileChange}
                  className="hidden"
                />
                {importFile && (
                  <p className="text-[10px] text-muted-foreground mt-2">
                    {importFile.name} ({(importFile.size / 1024).toFixed(1)} KB)
                  </p>
                )}
                {importParsing && (
                  <p className="text-[10px] text-primary mt-2">
                    <Loader2 className="w-3 h-3 animate-spin inline" />
                    <span className="align-middle">Parsing…</span>
                  </p>
                )}
              </div>
            )}

            {importPreview && importPreview.length > 0 && (
              <div className="space-y-3">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-bold text-foreground text-xs">
                    {importPreview.length} question(s) parsed ({importFormat})
                  </span>
                  <button
                    type="button"
                    onClick={handleImportCancel}
                    className="text-rose-600 hover:text-rose-700 text-xs"
                  >
                    Re-upload
                  </button>
                </div>
                <div className="space-y-1 overflow-y-auto max-h-48 pr-1 border border-border rounded-lg bg-card/50 p-2">
                  {importPreview.map((q, i) => (
                    <div key={q.localId} className="flex items-center justify-between p-2 bg-muted/30 rounded text-xs">
                      <div className="flex items-center space-x-2 truncate pr-2">
                        <span className="px-1.5 py-0.5 rounded text-[10px] font-bold bg-amber-100 text-amber-800 uppercase">
                          {q.type.replace("_", " ").toUpperCase()}
                        </span>
                        <span className="truncate font-medium">{i + 1}. {q.question}</span>
                      </div>
                      {q.type === "multiple_choice" && (
                        <span className="text-[10px] text-muted-foreground">
                          {q.options.map((o, j) => String.fromCharCode(65 + j) + ") " + o).join("  •  ")}
                        </span>
                      )}
                      {q.type === "identification" && (
                        <span className="text-[10px] text-muted-foreground">
                          Answer: {q.correctAnswer}
                        </span>
                      )}
                      {q.type === "true_false" && (
                        <span className="text-[10px] text-muted-foreground">
                          Answer: {q.correctAnswer === 0 ? "True" : "False"}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
                <button
                  type="button"
                  onClick={handleImportAddQuestions}
                  disabled={!importPreview || importPreview.length === 0}
                  className="w-full px-4 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground font-bold rounded-xl text-xs shadow-md cursor-pointer"
                >
                  Add Questions to Quiz
                </button>
              </div>
            )}
          </div>
          )}

          <div className="flex items-center justify-end space-x-2 pt-2 pb-8 border-t border-border">
            <button
              onClick={() => requestClose()}
              className="px-4 py-2 bg-muted text-foreground rounded-xl text-xs font-bold cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !title.trim()}
              className="px-5 py-2 bg-primary hover:bg-primary/90 disabled:opacity-50 text-primary-foreground font-bold rounded-xl text-xs shadow-md cursor-pointer flex items-center space-x-1.5"
            >
              {submitting ? (
                <span>Saving Quiz...</span>
              ) : (
                <>
                  <Plus className="w-4 h-4" />
                  <span>{quizToEdit ? "Save Changes" : "Create & Save Quiz"}</span>
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>

      <ConfirmDialog
        open={discardOpen}
        title={quizToEdit ? "Discard changes?" : "Discard this quiz?"}
        message={quizToEdit ? "Your unsaved changes to this quiz will be lost if you leave." : "You have entered quiz details or questions that have not been saved. If you leave now, all inputs will be lost."}
        confirmLabel="Discard & Leave"
        cancelLabel="Keep Editing"
        destructive
        onConfirm={confirmDiscard}
        onCancel={cancelDiscard}
      />
    </>
  );
}
