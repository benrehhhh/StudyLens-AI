import type { Subject, Material } from '../services/api';

export type SubjectDetailTabKey =
  | 'people'
  | 'materials'
  | 'quizzes'
  | 'announcements'
  | 'grades';

export type AdminTabKey = 'overview' | 'users' | 'logs' | 'settings';

export interface AISeedParams {
  initialTopic?: string | null;
  initialMaterial?: { title: string; content: string } | null;
  initialMode?: 'quiz' | 'flashcards' | 'summary' | 'reviewer' | null;
}

export interface QuizOpenParams {
  autoOpenQuizId?: string;
  hasReturnOrigin?: boolean;
}

export type RootStackParamList = {
  Login: undefined;
  Main: undefined;
  Subjects: undefined;
  AI: AISeedParams | undefined;
  Quizzes: undefined;
  SubjectDetail: { subject: Subject; initialTab?: SubjectDetailTabKey | null };
  Quiz: QuizOpenParams | undefined;
  Materials: undefined;
  Flashcards: undefined;
  Analytics: undefined;
  Reports: undefined;
  Notifications: undefined;
  Announcements: undefined;
  Profile: undefined;
  AdminUsers: undefined;
  AdminLogs: undefined;
  AdminSettings: undefined;
};