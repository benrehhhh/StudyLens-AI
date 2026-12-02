import React from 'react';
import { createNavigationContainerRef, StackActions } from '@react-navigation/native';
import type { RootStackParamList, AISeedParams } from './types';
import type { Subject, Quiz, Material } from '../services/api';

export const navigationRef = createNavigationContainerRef<RootStackParamList>();

/**
 * Kept in sync by the AppNavigator so the standalone nav helpers can make
 * role-aware decisions (e.g. admin has no AI screen, but all roles share the
 * pushed Profile screen).
 */
export const currentRoleRef: { current: 'student' | 'teacher' | 'admin' } = { current: 'student' };

function isReady(): boolean {
  return navigationRef.isReady();
}

/**
 * Resolve the old "page key" vocabulary used throughout the app's screens
 * (dashboard, ai-assistant, quiz, analytics, admin-*, ...) into a stack route.
 */
/**
 * Re-clicking the drawer item for the screen you are already on re-dispatches
 * the same navigation, which react-navigation ignores -- so the screen keeps
 * its stale data and in-progress state. Each screen is keyed on its own counter
 * (see useRefreshKey) and bumping it remounts that screen. Scoped per key so
 * refreshing Materials leaves Flashcards untouched.
 */
const refreshKeys: Record<string, number> = {};
const refreshListeners = new Set<() => void>();

export function bumpRefresh(key: string): void {
  refreshKeys[key] = (refreshKeys[key] ?? 0) + 1;
  refreshListeners.forEach((fn) => fn());
}

export function getRefreshKey(key: string): number {
  return refreshKeys[key] ?? 0;
}

/** Subscribe to remount counter for a screen key. */
export function useRefreshKey(key: string): number {
  return React.useSyncExternalStore(
    React.useCallback((onChange: () => void) => {
      refreshListeners.add(onChange);
      return () => {
        refreshListeners.delete(onChange);
      };
    }, []),
    React.useCallback(() => getRefreshKey(key), [key])
  );
}

export function navTo(key: string, params?: AISeedParams): void {
  if (!isReady()) return;
  const nk = key.toLowerCase().trim();
  const safe = (action: () => void) => {
    try {
      action();
    } catch {
      /* ignore navigation errors */
    }
  };

  switch (nk) {
    case 'dashboard':
    case 'home':
    case 'admin':
      // Admin's landing screen keeps internal section state; remount it so
      // choosing "Admin Dashboard" always returns to the overview.
      if (currentRoleRef.current === 'admin') bumpRefresh('admin');
      safe(() => navigationRef.navigate('Main'));
      return;
    case 'subjects':
      safe(() => navigationRef.navigate('Subjects'));
      return;
    case 'ai-assistant':
    case 'ai':
      // Admin has no AI screen; fall back to the subject catalog.
      if (currentRoleRef.current === 'admin') {
        safe(() => navigationRef.navigate('Subjects'));
      } else {
        safe(() => navigationRef.navigate('AI', params));
      }
      return;
    case 'quiz':
    case 'assessments':
    case 'assessments & quizzes':
      safe(() => navigationRef.navigate('Quizzes'));
      return;
    case 'profile':
      safe(() => navigationRef.navigate('Profile'));
      return;
    case 'admin-users':
      safe(() => navigationRef.navigate('AdminUsers'));
      return;
    case 'admin-settings':
      safe(() => navigationRef.navigate('AdminSettings'));
      return;
    case 'admin-logs':
      safe(() => navigationRef.navigate('AdminLogs'));
      return;
    case 'materials':
      safe(() => navigationRef.navigate('Materials' as never));
      return;
    case 'flashcards':
      safe(() => navigationRef.navigate('Flashcards' as never));
      return;
    case 'analytics':
    case 'progress':
      safe(() => navigationRef.navigate('Analytics' as never));
      return;
    case 'reports':
      safe(() => navigationRef.navigate('Reports' as never));
      return;
    case 'announcements':
      safe(() => navigationRef.navigate('Announcements' as never));
      return;
    case 'notifications':
      safe(() => navigationRef.navigate('Notifications' as never));
      return;
    default:
      navigateFuzzy(nk);
  }
}

function navigateFuzzy(nk: string): void {
  if (!isReady()) return;
  const isAdmin = currentRoleRef.current === 'admin';
  const toHome = () => navigationRef.navigate('Main');
  try {
    if (nk.includes('admin')) {
      navigationRef.navigate('Main');
    } else if (nk.includes('assess') || nk.includes('quiz')) {
      navigationRef.navigate('Quizzes');
    } else if (nk.includes('flash')) {
      navigationRef.navigate('Flashcards');
    } else if (nk.includes('material')) {
      navigationRef.navigate('Materials');
    } else if (nk.includes('ai')) {
      if (!isAdmin) navigationRef.navigate('AI');
      else toHome();
    } else if (nk.includes('analytics') || nk.includes('progress')) {
      navigationRef.navigate('Analytics');
    } else if (nk.includes('report')) {
      navigationRef.navigate('Reports');
    } else if (nk.includes('notif')) {
      navigationRef.navigate('Notifications');
    } else if (nk.includes('announce')) {
      navigationRef.navigate('Announcements');
    } else if (nk.includes('subject')) {
      navigationRef.navigate('Subjects');
    } else if (nk.includes('profile')) {
      navigationRef.navigate('Profile');
    } else {
      toHome();
    }
  } catch {
    /* ignore */
  }
}

export function openSubject(subject: Subject, initialTab?: string | null): void {
  if (!isReady()) return;
  try {
    navigationRef.dispatch(
      StackActions.push('SubjectDetail', { subject, initialTab: initialTab ?? null } as never)
    );
  } catch {
    /* ignore */
  }
}

/** Open a quiz and (optionally) return to where it was launched from. */
export function openQuiz(quiz: Quiz, hasReturnOrigin = false): void {
  if (!isReady()) return;
  try {
    navigationRef.dispatch(
      StackActions.push('Quiz', {
        autoOpenQuizId: quiz.id,
        hasReturnOrigin,
      } as never)
    );
  } catch {
    /* ignore */
  }
}

export function openQuizById(quizId: string): void {
  if (!isReady()) return;
  try {
    navigationRef.dispatch(
      StackActions.push('Quiz', { autoOpenQuizId: quizId, hasReturnOrigin: false } as never)
    );
  } catch {
    /* ignore */
  }
}

export function openWeakTopic(topic: string): void {
  if (!isReady()) return;
  try {
    navigationRef.navigate('AI', { initialTopic: topic });
  } catch {
    /* ignore */
  }
}

export function openCreateNotes(material: Material): void {
  if (!isReady()) return;
  try {
    navigationRef.navigate('AI', {
      initialMaterial: {
        title: material.title,
        content: material.extractedText || material.description || material.title,
      },
    });
  } catch {
    /* ignore */
  }
}

export function goBack(): void {
  if (isReady() && navigationRef.canGoBack()) {
    try {
      navigationRef.goBack();
    } catch {
      /* ignore */
    }
  }
}