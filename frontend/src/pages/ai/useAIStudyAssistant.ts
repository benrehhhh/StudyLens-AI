import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { useToast } from "../../context/ToastContext";
import { authFetch } from "../../utils/authFetch";
import { uploadSizeError } from "../../utils/materialFile";
import type { LearningMaterial, MaterialOutline } from "../../types";
import {
  getWorkspace,
  saveWorkspace,
  clearWorkspace,
  registerJob,
  clearJob,
  isJobRunning,
  getActiveJob,
  subscribe,
  emptyWorkspace,
  EMPTY_QUIZ_COUNTS,
  type AIMode,
  type AIGeneratedResult,
  type QuizCounts,
} from "../../utils/aiWorkspaceCache";
import { exportAiPdf, friendlyAiError, sanitizeFileName, triggerPdfDownload } from "./aiUtils";
import { MAX_AI_FLASHCARDS, MAX_AI_QUESTIONS } from "./aiLimits";

export interface AIStudyAssistantInitialProps {
  initialMaterial?: LearningMaterial | null;
  initialTopic?: string | null;
  onSeedConsumed?: () => void;
}

export function useAIStudyAssistant({
  initialMaterial,
  initialTopic,
  onSeedConsumed,
}: AIStudyAssistantInitialProps) {
  const { currentUser } = useAuth();
  const promptInputRef = useRef<HTMLInputElement | null>(null);
  const [materials, setMaterials] = useState<LearningMaterial[]>([]);

  const cachedWs = (() => (currentUser?.id ? getWorkspace(currentUser.id) : null))();
  const initialWs = cachedWs ? { ...cachedWs } : emptyWorkspace();
  const hasCachedSource = Boolean(initialWs.sourceText && !initialMaterial);
  const [selectedMaterialId, setSelectedMaterialId] = useState<string>(initialMaterial?.id || initialWs.selectedMaterialId || "");
  const [sourceText, setSourceText] = useState<string>(initialMaterial?.extractedText || initialWs.sourceText || "");
  const [prompt, setPrompt] = useState<string>(initialWs.prompt || "");
  const [searchParams] = useSearchParams();
  const requestedMode = searchParams.get("mode");
  const requestedAIMode: AIMode | null =
    requestedMode === "quiz" ||
    requestedMode === "flashcards" ||
    requestedMode === "summary" ||
    requestedMode === "reviewer"
      ? requestedMode
      : null;
  const [mode, setMode] = useState<AIMode>(requestedAIMode ?? initialWs.mode ?? "quiz");

  const [uploadedFile, setUploadedFile] = useState<File | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(initialWs.uploadedFileName || null);
  const [isUploadingFile, setIsUploadingFile] = useState<boolean>(false);
  const [uploadSuccessMsg, setUploadSuccessMsg] = useState<string | null>(hasCachedSource && initialWs.uploadedFileName ? `Restored extracted text from "${initialWs.uploadedFileName}".` : null);
  const [ocrConfidence, setOcrConfidence] = useState<number | null>(null);
  const [recognitionMethod, setRecognitionMethod] = useState<string | null>(null);
  const [handwritingDetected, setHandwritingDetected] = useState<boolean>(false);
  const [needsReview, setNeedsReview] = useState<boolean>(false);

  const [flashcardCount, setFlashcardCount] = useState<string>(initialWs.flashcardCount || "5");
  const [quizCounts, setQuizCounts] = useState<QuizCounts>({
    ...EMPTY_QUIZ_COUNTS,
    ...(initialWs.quizCounts || {}),
  });
  const [quizRevealAnswers] = useState<boolean>(initialWs.quizRevealAnswers ?? true);

  const [isGenerating, setIsGenerating] = useState<boolean>(Boolean(currentUser?.id && isJobRunning(currentUser.id)) || initialWs.pending === true);
  const [isSavingResource, setIsSavingResource] = useState(false);
  const { showToast } = useToast();
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [generatedOutput, setGeneratedOutput] = useState<AIGeneratedResult | null>(initialWs.generatedOutput || null);
  const [drafts, setDrafts] = useState<Partial<Record<AIMode, AIGeneratedResult | null>>>(initialWs.drafts || {});
  const [draftTitles, setDraftTitles] = useState<Partial<Record<AIMode, string>>>(initialWs.draftTitles || {});
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [savedDrafts, setSavedDrafts] = useState<Partial<Record<AIMode, boolean>>>(initialWs.savedDrafts || {});
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);
  const [offlineNotice, setOfflineNotice] = useState(initialWs.offlineNotice === true);
  const [offlineReason, setOfflineReason] = useState<string>(initialWs.offlineReason || "");
  const [titleExists, setTitleExists] = useState(initialWs.titleExists === true);
  const [editTitle, setEditTitle] = useState(initialWs.editTitle || (initialWs.generatedOutput ? (draftTitles[initialWs.mode] ?? "") : ""));
  const [showAttachMenu, setShowAttachMenu] = useState(false);
  const [materialOutline, setMaterialOutline] = useState<MaterialOutline | null>(null);
  const [outlineLoading, setOutlineLoading] = useState(false);

  const mountedRef = useRef(true);
  const lastCompletedRef = useRef<number>(initialWs.completedAt || 0);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const persistWorkspace = () => {
    const uid = currentUser?.id;
    if (!uid) return;
    saveWorkspace(uid, {
      mode,
      prompt,
      sourceText,
      selectedMaterialId,
      uploadedFileName: uploadedFileName || undefined,
      ocrConfidence,
      recognitionMethod,
      handwritingDetected,
      needsReview,
      quizCounts,
      flashcardCount,
      quizRevealAnswers,
      drafts,
      draftTitles,
      savedDrafts,
      generatedOutput,
      editTitle,
      offlineNotice,
      offlineReason,
      titleExists,
      pending: isJobRunning(uid),
    });
  };

  useEffect(() => {
    persistWorkspace();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    mode, prompt, sourceText, selectedMaterialId, uploadedFileName,
    ocrConfidence, recognitionMethod, handwritingDetected, needsReview,
    quizCounts, flashcardCount, quizRevealAnswers,
    drafts, draftTitles, savedDrafts, generatedOutput, editTitle,
    offlineNotice, offlineReason, titleExists, currentUser?.id,
  ]);

  useEffect(() => {
    if (!currentUser?.id) return;
    if (isJobRunning(currentUser.id)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setIsGenerating(true);
    }
  }, [currentUser?.id]);

  useEffect(() => {
    const uid = currentUser?.id;
    if (!uid) return;
    const unsubscribe = subscribe(uid, (ws) => {
      const completed = ws.completedAt || 0;
      if (completed > lastCompletedRef.current) {
        lastCompletedRef.current = completed;
        if (mountedRef.current && ws.generatedOutput) {
          const wsMode: AIMode = ws.mode || mode;
          setGeneratedOutput(ws.generatedOutput);
          setDrafts((prev) => ({ ...prev, [wsMode]: ws.generatedOutput }));
          const title = ws.editTitle || ws.draftTitles?.[wsMode] || "";
          setEditTitle(title);
          setDraftTitles((prev) => ({ ...prev, [wsMode]: title }));
          setOfflineNotice(ws.offlineNotice === true);
          setOfflineReason(ws.offlineReason || "");
          setTitleExists(ws.titleExists === true);
          setIsGenerating(false);
          setSavedSuccess(false);
        }
      }
    });
    return unsubscribe;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentUser?.id]);

  useEffect(() => {
    if (currentUser?.id) {
      const cached = getWorkspace(currentUser.id);
      if (cached && !cached.generatedOutput && !cached.prompt && !cached.sourceText && !Object.keys(cached.drafts || {}).length && !isJobRunning(currentUser.id)) {
        clearWorkspace(currentUser.id);
      }
    }
  }, [currentUser?.id]);

  const seededTopicRef = useRef<string | null>(null);
  useEffect(() => {
    if (!initialTopic || seededTopicRef.current === initialTopic) return;
    seededTopicRef.current = initialTopic;
    setMode("reviewer");
    setPrompt(
      `I'm struggling with "${initialTopic}". Explain it simply, give me a step-by-step study plan, and include practice questions to test my understanding.`
    );
    const timer = setTimeout(() => {
      promptInputRef.current?.focus();
      onSeedConsumed?.();
    }, 0);
    return () => clearTimeout(timer);
  }, [initialTopic, onSeedConsumed]);

  const handleModeSelect = (newMode: AIMode) => {
    setMode(newMode);
    setGeneratedOutput(drafts[newMode] ?? null);
    setEditTitle(draftTitles[newMode] ?? "");
    setErrorMsg(null);
    setSavedSuccess(false);
    setSaveSuccessMsg(null);
    setOfflineNotice(false);
    setOfflineReason("");
  };

  const generateAbortRef = useRef<AbortController | null>(null);

  const handleCancelGenerate = useCallback(() => {
    const uid = currentUser?.id;
    if (uid) {
      const job = getActiveJob(uid);
      if (job?.controller) job.controller.abort();
      clearJob(uid);
    }
    if (generateAbortRef.current) {
      generateAbortRef.current.abort();
      generateAbortRef.current = null;
    }
    setIsGenerating(false);
    setErrorMsg("AI generation cancelled.");
  }, [currentUser?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && isGenerating) handleCancelGenerate();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [isGenerating, handleCancelGenerate]);

  useEffect(() => {
    let isSubscribed = true;
    const fetchData = async () => {
      try {
        const matRes = await authFetch(`/api/materials?userId=${currentUser?.id || ""}&userRole=${currentUser?.role || ""}`);
        if (matRes.ok) {
          const matData = await matRes.json();
          if (isSubscribed) setMaterials(matData);
        }
      } catch (err) {
        console.error("Fetch AI Assistant data error:", err);
      }
    };

    fetchData();
    return () => {
      isSubscribed = false;
    };
  }, [currentUser?.id, currentUser?.role]);

  useEffect(() => {
    let active = true;
    (async () => {
      const id = selectedMaterialId && selectedMaterialId !== "custom" ? selectedMaterialId : "";
      if (!id) {
        if (active) setMaterialOutline(null);
        return;
      }
      if (active) setOutlineLoading(true);
      try {
        const res = await authFetch(`/api/materials/${id}/outline`);
        if (!res.ok) {
          if (active) setMaterialOutline(null);
          return;
        }
        const data = (await res.json()) as MaterialOutline;
        if (active) setMaterialOutline(data);
      } catch {
        if (active) setMaterialOutline(null);
      } finally {
        if (active) setOutlineLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [selectedMaterialId]);

  const handleDirectFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (isGenerating) {
      setErrorMsg("Finish or cancel generation before uploading a new file.");
      return;
    }
    const sizeError = uploadSizeError(file);
    if (sizeError) {
      e.target.value = "";
      setErrorMsg(sizeError);
      return;
    }

    setUploadedFile(file);
    setUploadedFileName(file.name);
    setIsUploadingFile(true);
    setUploadSuccessMsg(null);
    setErrorMsg(null);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const res = await authFetch("/api/materials/extract", {
        method: "POST",
        body: formData,
      });

      const contentType = res.headers.get("content-type");
      let data: Record<string, unknown> | null = null;
      if (contentType && contentType.includes("application/json")) {
        data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      }

      if (res.ok && data) {
        const extractedText = String((data as { text?: string }).text || "");
        if (!extractedText.trim()) {
          setErrorMsg(`Could not extract any readable text from "${file.name}". Try pasting the content instead.`);
          return;
        }
        setSourceText(extractedText);
        setOcrConfidence((data as { ocrConfidence?: number }).ocrConfidence ?? null);
        setRecognitionMethod((data as { recognitionMethod?: string }).recognitionMethod ?? null);
        setHandwritingDetected(Boolean((data as { handwritingDetected?: boolean }).handwritingDetected));
        setNeedsReview(Boolean((data as { needsReview?: boolean }).needsReview));
        setUploadSuccessMsg(`Extracted text from "${file.name}" — ready to generate. Nothing was saved to your materials.`);
      } else {
        const errDetail = String(data?.error || "Upload failed. Please check the server connection and try again.");
        setErrorMsg(errDetail);
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error("Direct file upload error:", err);
      setErrorMsg("Upload failed: " + errorMsg);
    } finally {
      setIsUploadingFile(false);
    }
  };

  const handleGenerate = async () => {
    const content = (sourceText || "").trim() || prompt.trim();
    if (!content) {
      setErrorMsg("Type a prompt, attach a file, or load a saved material to generate from.");
      return;
    }
    const uid = currentUser?.id;
    if (!uid) {
      setErrorMsg("You must be signed in to generate resources.");
      return;
    }

    const parsedQuizCounts = {
      multiple_choice: parseInt(quizCounts.multiple_choice || "0", 10) || 0,
      identification: parseInt(quizCounts.identification || "0", 10) || 0,
      true_false: parseInt(quizCounts.true_false || "0", 10) || 0,
    };
    const quizTotal = Object.values(parsedQuizCounts).reduce((sum, count) => sum + Math.max(0, count), 0);
    if (mode === "quiz" && quizTotal > MAX_AI_QUESTIONS) {
      setErrorMsg(`You can generate a maximum of ${MAX_AI_QUESTIONS} questions only. Please reduce the number and try again.`);
      return;
    }
    const explicitQuizCounts = Object.fromEntries(
      Object.entries(parsedQuizCounts).filter(([, count]) => count > 0)
    );
    const parsedFlashcardCount = parseInt(flashcardCount, 10);
    const requestedFlashcardCount = Number.isNaN(parsedFlashcardCount) ? 5 : parsedFlashcardCount;
    if (mode === "flashcards" && requestedFlashcardCount > MAX_AI_FLASHCARDS) {
      setErrorMsg(`You can generate a maximum of ${MAX_AI_FLASHCARDS} flashcards only. Please reduce the number and try again.`);
      return;
    }

    const genMode = mode;
    setIsGenerating(true);
    setErrorMsg(null);
    setGeneratedOutput(null);
    setSavedSuccess(false);
    setSavedDrafts((prev) => ({ ...prev, [genMode]: false }));
    setOfflineNotice(false);
    setOfflineReason("");
    setTitleExists(false);

    const controller = new AbortController();
    generateAbortRef.current = controller;
    registerJob(uid, genMode, controller);

    // Route quiz generation to the dedicated quiz endpoint so the saved quiz
    // gets a real QuizModel ID that the download endpoints (Aiken/GIFT/PDF) can
    // resolve. Other modes keep using the general AI resource endpoint.
    const isQuizMode = genMode === "quiz";
    const apiUrl = isQuizMode ? "/api/quizzes/generate" : "/api/ai/generate";

    const selectedMaterial =
      selectedMaterialId && selectedMaterialId !== "custom"
        ? materials.find((m) => m.id === selectedMaterialId) ||
          (initialMaterial && initialMaterial.id === selectedMaterialId ? initialMaterial : null)
        : null;

    try {
      let body: Record<string, unknown>;
      if (isQuizMode) {
        body = {
          textContent: content,
          numQuestions: quizTotal,
          difficulty: "medium",
          quizType: currentUser?.role === "teacher" ? "teacher" : "student",
          subjectId: selectedMaterial?.subjectId || "",
          subjectName: selectedMaterial?.subjectName || "",
          materialId: selectedMaterial?.id,
          createdById: currentUser?.id || "usr-1",
          createdByName: currentUser?.name || "User",
          attemptsAllowed: 0,
          revealAnswers: quizRevealAnswers,
          quizCounts: Object.keys(explicitQuizCounts).length > 0 ? explicitQuizCounts : undefined,
        };
      } else {
        body = {
          mode: genMode,
          text: content,
          instructions: prompt.trim(),
          save: false,
          flashcardCount: requestedFlashcardCount,
          quizCounts: genMode === "quiz" && Object.keys(explicitQuizCounts).length > 0 ? explicitQuizCounts : undefined,
          materialId: selectedMaterial?.id,
          createdById: currentUser?.id || "usr-1",
          createdByName: currentUser?.name || "User",
          userRole: currentUser?.role || "student",
          quizType: currentUser?.role === "teacher" ? "teacher" : "student",
          revealAnswers: genMode === "quiz" ? quizRevealAnswers : undefined,
          difficulty: "medium",
        };
      }

      const res = await authFetch(apiUrl, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        signal: controller.signal,
      });

      const contentType = res.headers.get("content-type");
      let data: Record<string, unknown> | null = null;
      if (contentType && contentType.includes("application/json")) {
        data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      }

      if (res.ok && data) {
        let result: AIGeneratedResult;
        if (isQuizMode) {
          const qd = data as Record<string, unknown>;
          result = {
            id: qd.id as string,
            title: qd.title as string,
            subjectId: qd.subjectId as string | undefined,
            subjectName: qd.subjectName as string | undefined,
            materialId: (qd.materialId as string | null | undefined) ?? null,
            createdById: qd.createdById as string | undefined,
            createdByName: qd.createdByName as string | undefined,
            quizType: qd.quizType as string | undefined,
            isPublished: qd.isPublished as boolean | undefined,
            difficulty: qd.difficulty as string | undefined,
            questions: (qd.questions as unknown[]) as AIGeneratedResult["questions"],
            createdAt: qd.createdAt as string | undefined,
            titleExists: false,
          };
        } else {
          result = data as AIGeneratedResult;
        }
        const computedTitle = result.title || "AI Quiz";

        const existing = getWorkspace(uid) ?? emptyWorkspace();
        existing.mode = genMode;
        existing.generatedOutput = result;
        existing.drafts = { ...existing.drafts, [genMode]: result };
        existing.draftTitles = { ...existing.draftTitles, [genMode]: computedTitle };
        existing.editTitle = computedTitle;
        existing.sourceText = sourceText || existing.sourceText;
        const offlineFallback = data.source === "offline-fallback";
        const offlineReasonValue = typeof data.offlineReason === "string" ? data.offlineReason : "";
        existing.offlineNotice = offlineFallback;
        existing.offlineReason = offlineReasonValue;
        existing.titleExists = data.titleExists === true;
        existing.completedAt = Date.now();
        saveWorkspace(uid, existing);

        if (mountedRef.current) {
          setGeneratedOutput(result);
          setDrafts((prev) => ({ ...prev, [genMode]: result }));
          setOfflineNotice(offlineFallback);
          setOfflineReason(offlineReasonValue);
          setTitleExists(data.titleExists === true);
          setEditTitle(computedTitle);
          setDraftTitles((prev) => ({ ...prev, [genMode]: computedTitle }));
          setSavedSuccess(false);
        }
      } else if (data) {
        const rawError = typeof data.error === "string" ? data.error : `Server returned status ${res.status}`;
        const errorCode = typeof data.code === "string" ? data.code : "";
        const resetAtSeconds = typeof data.resetAtSeconds === "number" ? data.resetAtSeconds : undefined;
        if (mountedRef.current) setErrorMsg(friendlyAiError(rawError, errorCode, resetAtSeconds));
      } else if (mountedRef.current) {
        setErrorMsg("The server returned an invalid response. Please ensure the Flask backend is running.");
      }
    } catch (err: unknown) {
      const abortName = (err as { name?: string } | null)?.name;
      if (generateAbortRef.current === controller) generateAbortRef.current = null;
      if (abortName === "AbortError") {
        if (mountedRef.current) setErrorMsg("AI generation cancelled.");
        return;
      }
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error("AI Generation error:", err);
      if (mountedRef.current) setErrorMsg("AI Generation error: " + errorMsg);
    } finally {
      if (generateAbortRef.current === controller) generateAbortRef.current = null;
      clearJob(uid);
      if (mountedRef.current) setIsGenerating(false);
    }
  };

  const handleDownloadResource = async (downloadTarget?: { title: string; type: string; itemData: Record<string, unknown> }) => {
    setErrorMsg(null);
    let targetMode: AIMode | "flashcard" = mode;
    let targetData: AIGeneratedResult | Record<string, unknown> | null = generatedOutput;
    let docTitle = editTitle || (mode === "reviewer" ? "AI Study Reviewer" : mode === "quiz" ? "AI Quiz" : "AI Lecture Summary");

    if (downloadTarget) {
      targetMode = downloadTarget.type as AIMode | "flashcard";
      targetData = downloadTarget.itemData;
      docTitle = downloadTarget.title;
    }

    if (!targetData) return;

    let pdfMode: "summary" | "reviewer" | "quiz" | "flashcards";
    if (targetMode === "flashcard") pdfMode = "flashcards";
    else if (targetMode === "summary") pdfMode = "summary";
    else if (targetMode === "reviewer") pdfMode = "reviewer";
    else if (targetMode === "quiz") pdfMode = "quiz";
    else pdfMode = "summary";

    try {
      const blob = await exportAiPdf({
        mode: pdfMode,
        title: docTitle,
        data: targetData as Record<string, unknown>,
      });
      triggerPdfDownload(blob, sanitizeFileName(docTitle));
    } catch (err) {
      setErrorMsg((err as Error).message || "Could not export the PDF.");
    }
  };

  const handleDownloadQuizFormat = async (quizId: string, quizTitle: string, format: "aiken" | "gift" | "pdf") => {
    setErrorMsg(null);

    if (!quizId) {
      setErrorMsg("Quiz has not been saved yet. Please save it before exporting.");
      return;
    }

    let downloaded = false;
    try {
      const endpoint = format === "pdf" ? "download-pdf" : format === "gift" ? "export-gift" : "export-aiken";
      const res = await authFetch(`/api/quizzes/${encodeURIComponent(quizId)}/${endpoint}`);
      if (!res.ok) {
        const body = await res.json().catch(() => null);
        setErrorMsg(
          typeof body?.error === "string"
            ? body.error
            : `Could not export this quiz to ${format}.`
        );
        return;
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      const slug = (quizTitle || "quiz").replace(/[^A-Za-z0-9]+/g, "-").replace(/^-|-$/g, "") || "quiz";
      link.href = url;
      link.download = `${slug}-${format}.${format === "pdf" ? "pdf" : "txt"}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      downloaded = true;
      setErrorMsg(null);

      const skipped = Number(res.headers.get(format === "pdf" ? "X-Pdf-Warnings" : format === "gift" ? "X-Gift-Warnings" : "X-Aiken-Warnings") || 0);
      if (format === "aiken") {
        if (skipped > 0) {
          showToast(
            `Aiken file downloaded. ${skipped} item(s) were skipped (identification or multiple-answer questions cannot be represented in Aiken).`,
            "info"
          );
        } else {
          showToast("Aiken file downloaded. It can be imported into Moodle or Canvas.");
        }
      } else if (format === "gift") {
        if (skipped > 0) {
          showToast(`GIFT file downloaded. ${skipped} item(s) could not be exported.`, "info");
        } else {
          showToast("GIFT file downloaded. It includes all question types and can be imported into Moodle.");
        }
      } else {
        showToast("Quiz PDF downloaded.");
      }
    } catch (err) {
      if (!downloaded) {
        console.error(`${format} export error:`, err);
        setErrorMsg(`Could not export this quiz to ${format}.`);
      }
    }
  };

  const isStaffAccount = currentUser?.role === "teacher" || currentUser?.role === "admin";
  const saveDestinationLabel = (() => {
    if (mode === "quiz") return isStaffAccount ? "Save to Assessment Management" : "Save to Take Quizzes & Tests";
    if (mode === "flashcards") return isStaffAccount ? "Save to Flashcards" : "Save to Flashcards";
    return isStaffAccount ? "Save to Upload & Manage Materials" : "Save to Learning Materials";
  })();

  const resetWorkspace = () => {
    if (currentUser?.id) clearWorkspace(currentUser.id);
    setSelectedMaterialId("");
    setSourceText("");
    setPrompt("");
    setMode("quiz");
    setUploadedFile(null);
    setUploadedFileName(null);
    setOcrConfidence(null);
    setRecognitionMethod(null);
    setHandwritingDetected(false);
    setNeedsReview(false);
    setFlashcardCount("5");
    setQuizCounts({ ...EMPTY_QUIZ_COUNTS });
    setGeneratedOutput(null);
    setDrafts({});
    setDraftTitles({});
    setSavedDrafts({});
    setEditTitle("");
    setOfflineNotice(false);
    setOfflineReason("");
    setTitleExists(false);
    setErrorMsg(null);
  };

  const handleSaveResource = async () => {
    if (!generatedOutput) return;
    setIsSavingResource(true);
    setErrorMsg(null);

    try {
      const res = await authFetch("/api/ai/save", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...generatedOutput,
          mode,
          title: editTitle || generatedOutput.title,
          userRole: currentUser?.role || "student",
          quizType: currentUser?.role === "teacher" ? "teacher" : "student",
          revealAnswers: mode === "quiz" ? quizRevealAnswers : undefined,
        }),
      });

      let data: Record<string, unknown> | null = null;
      const contentType = res.headers.get("content-type");
      if (contentType && contentType.includes("application/json")) {
        data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      }

      if (res.ok && data) {
        setSavedSuccess(true);
        setSavedDrafts((prev) => ({ ...prev, [mode]: true }));
        if (mode === "quiz") {
          setSaveSuccessMsg(
            isStaffAccount
              ? "Quiz saved to Assessment Management, where you can edit or publish it."
              : "Quiz saved to Take Quizzes & Tests, where you can practice anytime."
          );
        } else if (mode === "flashcards") {
          setSaveSuccessMsg(
            isStaffAccount
              ? "Flashcards saved to Flashcards — view and study them anytime."
              : "Flashcards saved to Flashcards."
          );
        } else {
          setSaveSuccessMsg(
            isStaffAccount
              ? `${mode === "reviewer" ? "Reviewer" : "Summary"} saved to Upload & Manage Materials — assign a subject there.`
              : `${mode === "reviewer" ? "Reviewer" : "Summary"} saved to Learning Materials.`
          );
        }
        resetWorkspace();
      } else {
        const rawError = typeof data?.error === "string" ? data.error : `Server returned status ${res.status}`;
        const code = typeof data?.code === "string" ? data.code : "";
        const resetAtSeconds = typeof data?.resetAtSeconds === "number" ? data.resetAtSeconds : undefined;
        setErrorMsg(friendlyAiError(rawError, code, resetAtSeconds));
      }
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.error("Save AI resource error:", err);
      setErrorMsg("Save failed: " + errorMsg);
    } finally {
      setIsSavingResource(false);
    }
  };

  const handleDiscardResource = () => {
    resetWorkspace();
    setSavedSuccess(false);
    setSaveSuccessMsg(null);
  };

  return {
    currentUser,
    promptInputRef,
    selectedMaterialId,
    setSelectedMaterialId,
    materialOutline,
    outlineLoading,
    sourceText,
    setSourceText,
    prompt,
    setPrompt,
    mode,
    uploadedFile,
    setUploadedFile,
    uploadedFileName,
    setUploadedFileName,
    isUploadingFile,
    uploadSuccessMsg,
    setUploadSuccessMsg,
    ocrConfidence,
    recognitionMethod,
    handwritingDetected,
    needsReview,
    flashcardCount,
    setFlashcardCount,
    quizCounts,
    setQuizCounts,
    isGenerating,
    isSavingResource,
    errorMsg,
    generatedOutput,
    savedSuccess,
    savedDrafts,
    saveSuccessMsg,
    offlineNotice,
    offlineReason,
    titleExists,
    editTitle,
    setEditTitle,
    showAttachMenu,
    setShowAttachMenu,
    handleModeSelect,
    handleCancelGenerate,
    handleDirectFileUpload,
    handleGenerate,
    handleDownloadResource,
    handleDownloadQuizFormat,
    saveDestinationLabel,
    handleSaveResource,
    handleDiscardResource,
  };
}

export type AIStudyAssistantController = ReturnType<typeof useAIStudyAssistant>;
