export type UserRole = "student" | "teacher" | "admin";

export interface User {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  avatar?: string;
  department?: string;
  studentId?: string;
  status?: "active" | "suspended";
  createdAt: string;
}

export interface Subject {
  id: string;
  code: string;
  name: string;
  description: string;
  teacherId: string;
  teacherName: string;
  teacherAvatar?: string | null;
  teacherDepartment?: string | null;
  studentCount: number;
  materialCount: number;
  semester?: string;
  course?: string;
  schoolYear?: string;
  createdAt: string;
}

export interface LearningMaterial {
  id: string;
  title: string;
  description: string;
  /** Null until a teacher files the material under a subject (AI resources and
   *  personal notes are subjectless by design). */
  subjectId: string | null;
  subjectName: string;
  /** `ai-summary` / `ai-reviewer` / `ai-flashcards` are generated resources with
   *  no uploaded file - the generated content itself is the document. Other
   *  values mirror the uploaded file's extension (pdf, pptx, docx, txt, ...). */
  fileType: string;
  fileUrl?: string;
  fileSize?: string;
  extractedText: string;
  /** OCR / image-text-extraction provenance (image uploads only). */
  ocrConfidence?: number | null;
  recognitionMethod?: string | null;
  handwritingDetected?: boolean;
  preprocessingApplied?: string[];
  rawExtractedText?: string | null;
  uploadedBy: string;
  uploaderRole: UserRole;
  uploaderId?: string;
  materialType?: "course" | "personal";
  createdAt: string;
}

export interface MaterialFlag {
  id: string;
  materialId: string;
  materialTitle: string;
  subjectId?: string | null;
  subjectName?: string | null;
  flaggedById: string;
  flaggedByName?: string | null;
  category: string;
  note?: string | null;
  status: "pending" | "resolved";
  createdAt: string;
  resolvedAt?: string | null;
  resolvedById?: string | null;
  resolvedByName?: string | null;
  resolutionNote?: string | null;
}

export type BloomsTaxonomy =
  | "Remembering"
  | "Understanding"
  | "Applying"
  | "Analyzing"
  | "Evaluating"
  | "Creating";

export type QuestionType =
  | "multiple_choice"
  | "true_false"
  | "identification"
  | "short_answer";

export type DifficultyLevel = "easy" | "medium" | "hard";

export interface QuizQuestion {
  id: string;
  question: string;
  type: QuestionType;
  options?: string[];
  correctAnswer: string | number | number[]; // index (or text for identification); array = multiple correct options
  multipleCorrect?: boolean; // server-provided hint; correctAnswer is stripped for students
  explanation: string;
  bloomsLevel: BloomsTaxonomy;
  difficulty: DifficultyLevel;
  topicTag: string;
  isNew?: boolean; // flagged on questions added in a follow-up "add more" turn
}

export interface Quiz {
  id: string;
  title: string;
  description: string;
  subjectId: string;
  subjectName: string;
  materialId?: string;
  createdById: string;
  createdByName: string;
  quizType?: "teacher" | "student";
  questions: QuizQuestion[];
  instructions?: string | null;
  isPublished: boolean;
  timeLimitMinutes?: number;
  passPercentage: number;
  difficulty: DifficultyLevel;
  attemptsAllowed?: number; // 0 = unlimited (default)
  attemptsUsed?: number; // student requester only, from quiz list
  lastScore?: number; // latest attempt percentage (student requester only)
  bestScore?: number; // highest attempt percentage (student requester only)
  lastScoreRaw?: number; // latest attempt raw score (student requester only)
  lastMaxScore?: number; // latest attempt max score (student requester only)
  revealAnswers?: boolean; // teacher toggle: students can see correct answers
  layoutMode?: "one" | "scroll" | "paged"; // authored quiz layout (default paged)
  questionsPerPage?: number; // questions per page when paged (default 3)
  deadline?: string | null; // ISO timestamp: submissions blocked after this
  reviewStatus?: ReviewStatus; // instructor review gate (AI quizzes start pending)
  reviewedById?: string | null;
  reviewedByName?: string | null;
  reviewedAt?: string;
  reviewNotes?: string;
  assessmentPhase?: AssessmentPhase; // learning-impact instrumentation
  groupTag?: GroupTag | "";
  createdAt: string;
}

export type ReviewStatus = "pending" | "approved" | "rejected" | "not_required";
export type AssessmentPhase = "practice" | "pre_test" | "post_test" | "retention";
export type GroupTag = "experimental" | "control";

export interface QuizQualityIssue {
  severity: "error" | "warning";
  itemIndex: number | null;
  questionId: string | null;
  message: string;
}

export interface QuizQualityReport {
  errors: string[];
  warnings: string[];
  issues: QuizQualityIssue[];
}

export interface QuizQualityLoadResult {
  ok: boolean;
  report?: QuizQualityReport;
  error?: string;
}

export interface PrePostTopicGain {
  topic: string;
  preAccuracy: number | null;
  postAccuracy: number | null;
  gain: number | null;
}

export interface PrePostGroupStats {
  students: number;
  preMean: number;
  postMean: number;
  meanGain: number;
  normalizedGain: number;
}

export interface PrePostStudentGain {
  studentId: string;
  studentName: string;
  groupTag: string;
  preScore: number;
  postScore: number;
  gain: number;
  normalizedGain: number;
}

export type PrePostStudentStatus = "both" | "pre_only" | "post_only" | "not_started";

export interface PrePostStudentRow {
  studentId: string;
  studentName: string;
  groupTag: string;
  preScore: number | null;
  postScore: number | null;
  gain: number | null;
  normalizedGain: number | null;
  preSubmittedAt: string | null;
  postSubmittedAt: string | null;
  status: PrePostStudentStatus;
}

export interface StudentLearningImpact {
  hasPre: boolean;
  hasPost: boolean;
  preScore: number | null;
  postScore: number | null;
  gain: number | null;
  normalizedGain: number | null;
  preQuizTitle: string | null;
  postQuizTitle: string | null;
  preSubmittedAt: string | null;
  postSubmittedAt: string | null;
  perTopic: PrePostTopicGain[];
}

export interface AttemptLearningImpact {
  hasPre: boolean;
  preScore: number | null;
  postScore: number | null;
  gain: number | null;
  normalizedGain: number | null;
  preQuizTitle: string | null;
  postQuizTitle: string | null;
}

export interface PreviousAttemptSummary {
  percentage: number;
  submittedAt: string;
}

export interface PrePostReport {
  subjectId: string;
  subjectName: string;
  subjectCode?: string;
  totals: {
    preAttempts: number;
    postAttempts: number;
    retentionAttempts: number;
    students: number;
  };
  matchedStudents: number;
  preMean: number;
  postMean: number;
  meanGain: number;
  normalizedGain: number;
  retention: {
    students: number;
    mean: number;
    deltaVsPost: number;
  };
  groups: {
    experimental: PrePostGroupStats;
    control: PrePostGroupStats;
    untagged: PrePostGroupStats;
  };
  effect: {
    gainDifference: number;
    available: boolean;
  };
  perTopic: PrePostTopicGain[];
  studentGains: PrePostStudentGain[];
  students: PrePostStudentRow[];
}

export interface QuizAnswerSubmission {
  questionId: string;
  userAnswer: string | number;
  isCorrect: boolean;
}

export interface QuizFeedbackItem {
  questionId: string;
  question: string;
  options?: (string | number)[];
  userAnswer?: string | number | null;
  correctAnswer?: string | number | (string | number)[] | null;
  isCorrect: boolean;
  explanation?: string;
  topic?: string;
  bloomsLevel?: string;
  difficulty?: string;
}

export interface QuizAttempt {
  id: string;
  quizId: string;
  quizTitle: string;
  studentId: string;
  studentName: string;
  subjectId: string;
  subjectName: string;
  score: number;
  maxScore: number;
  totalPoints: number;
  percentage: number;
  passed: boolean;
  answers: QuizAnswerSubmission[];
  feedback?: QuizFeedbackItem[];
  weakTopics: string[];
  strongTopics: string[];
  submittedAt: string;
  completedAt: string;
  previousAttempt?: PreviousAttemptSummary | null;
  previousPercentage?: number | null;
  delta?: number | null;
  learningImpact?: AttemptLearningImpact | null;
}

export interface Flashcard {
  id: string;
  question: string;
  answer: string;
  topicTag: string;
  difficulty: DifficultyLevel;
}

export interface FlashcardDeck {
  id: string;
  title: string;
  subjectId: string;
  subjectName: string;
  materialId?: string;
  cards: Flashcard[];
  isPublished: boolean;
  createdById: string;
  createdAt: string;
}

export interface Summary {
  id: string;
  title: string;
  subjectId: string;
  subjectName: string;
  materialId?: string;
  executiveSummary: string;
  keyTakeaways: string[];
  bulletPoints: string[];
  createdById: string;
  createdAt: string;
}

export interface ReviewerTopic {
  topic: string;
  overview: string;
  keyConcepts: string[];
  formulasOrRules?: string[];
  sampleQuestions: { question: string; answer: string }[];
}

export interface Reviewer {
  id: string;
  title: string;
  subjectId: string;
  subjectName: string;
  materialId?: string;
  overview: string;
  topics: ReviewerTopic[];
  createdById: string;
  createdAt: string;
}

export type TopicMasteryStatus = "strong" | "developing" | "weak" | "insufficient";

export interface TopicPerformance {
  topic: string;
  totalQuestions: number;
  correctAnswers: number;
  accuracyPercentage: number;
  sampleSize?: number;
  status?: TopicMasteryStatus;
}

export interface MaterialTopicNode {
  id: string;
  name: string;
  normalizedKey: string;
  parentId: string | null;
  orderIndex: number;
  children: MaterialTopicNode[];
}

export interface MaterialOutline {
  materialId: string;
  status: string;
  tree: MaterialTopicNode[];
  topics: string[];
}

export interface MasteredTopic {
  topic: string;
  currentAccuracy: number;
  improvedFrom?: number | null;
}

export type LearningLevel = "Beginner" | "Intermediate" | "Advanced";

export interface ProgressScope {
  scopeId: string;
  scopeType: "all" | "subject" | "personal";
  subjectId: string | null;
  subjectName: string;
  subjectCode?: string | null;
}

export interface SubjectLevelSummary {
  scopeId: string;
  scopeType: "subject" | "personal";
  subjectId: string | null;
  subjectName: string;
  subjectCode?: string | null;
  totalQuizzes: number;
  averageScore: number;
  learningLevel: LearningLevel | null;
  subjectMasteryScore?: number | null;
  subjectLevel?: LearningLevel | null;
  quizzesTaken: number;
  attemptCount: number;
  lastAttemptAt: string | null;
  hasAttempts: boolean;
}

export interface LevelBasisQuiz {
  quizId: string;
  quizTitle: string;
  percentage: number;
  submittedAt: string;
  subjectName: string;
}

export interface LevelBasis {
  scopeId: string;
  scopeType: "subject" | "personal";
  subjectId: string | null;
  subjectName: string;
  quizCount: number;
  quizzes: LevelBasisQuiz[];
}

export interface BktTopicMastery {
  topicId: string;
  topicName: string;
  parentId?: string | null;
  pKnown: number;
  masteryPct: number;
  attemptCount: number;
  correctCount: number;
  lastUpdatedAt?: string;
}

export interface BktChapterMastery {
  chapterId: string;
  chapterName: string;
  pKnown: number;
  masteryPct: number;
  attemptCount: number;
  topics: BktTopicMastery[];
}

export interface BktMastery {
  masteryPct: number;
  level: LearningLevel;
  topicCount: number;
  chapterCount: number;
  attemptCount: number;
  lastUpdatedAt: string;
  topics: BktTopicMastery[];
  chapters: BktChapterMastery[];
}

export interface StudentProgress {
  studentId: string;
  totalQuizzesTaken: number;
  averageScore: number;
  learningLevel?: LearningLevel | null;
  subjectMasteryScore?: number | null;
  subjectLevel?: LearningLevel | null;
  bktMastery?: BktMastery | null;
  totalPersonalMaterialsUploaded: number;
  totalFlashcardDecksGenerated: number;
  topicPerformances: TopicPerformance[];
  chapterRollup?: TopicPerformance[];
  weakTopics: string[];
  strongTopics: string[];
  masteredTopics?: MasteredTopic[];
  recentQuizAttempts: QuizAttempt[];
  scope?: ProgressScope | null;
  subjectLevels?: SubjectLevelSummary[];
  levelBasis?: LevelBasis | null;
  learningImpact?: StudentLearningImpact | null;
}

export interface SubjectStudentGrade {
  studentId: string;
  studentName: string;
  attemptCount: number;
  averagePercentage: number;
  attempts: QuizAttempt[];
}

export interface SubjectGrades {
  subjectId: string;
  subjectName: string;
  studentId?: string;
  studentName?: string;
  attemptCount?: number;
  averagePercentage?: number;
  attempts?: QuizAttempt[];
  students?: SubjectStudentGrade[];
}

export interface RecommendationStep {
  step: number;
  type: "review" | "flashcard" | "reviewer" | "quiz" | "summary";
  title: string;
  targetId: string | null;
  difficultyTarget: DifficultyLevel;
}

export interface Recommendation {
  id: string;
  studentId: string;
  weakTopic: string;
  recommendationType: "reviewer" | "flashcard" | "quiz" | "summary";
  title: string;
  description: string;
  targetId: string; // quizId or reviewerId or deckId
  difficultyTarget: DifficultyLevel;
  accuracyPercentage?: number | null;
  steps?: RecommendationStep[];
  createdAt: string;
}

export interface Announcement {
  id: string;
  title: string;
  content: string;
  authorName: string;
  targetAudience: "all" | "students" | "teachers";
  priority: "low" | "medium" | "high";
  createdAt: string;
}

export interface ActivityLog {
  id: string;
  userId: string;
  userName: string;
  userRole: UserRole;
  action: string;
  details: string;
  ipAddress?: string;
  device?: string;
  browser?: string;
  timestamp: string;
}

export interface GeneratedReport {
  id: string;
  generatedBy: string;
  reportType: "Student Performance" | "Quiz Analytics" | "Subject Summary" | "AI Usage";
  generatedAt: string;
  title: string;
  targetId?: string | null;
  summary?: Record<string, unknown> | null;
}
