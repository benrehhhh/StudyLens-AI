import React from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import {
  LayoutDashboard,
  FolderKanban,
  Sparkles,
  CheckSquare,
  ShieldCheck,
  Users,
  Settings as SettingsIcon,
  BookOpen,
  Layers,
  TrendingUp,
  FileText,
  Bell,
} from 'lucide-react-native';
import { useAuth, UserRole } from '../context/AuthContext';
import { useAnnouncements } from '../context/AnnouncementsContext';
import DashboardLayout, { MenuItem } from '../components/DashboardLayout';
import LoginScreen from '../screens/LoginScreen';
import DashboardScreen from '../screens/DashboardScreen';
import TeacherDashboardScreen from '../screens/TeacherDashboardScreen';
import SubjectsScreen from '../screens/SubjectsScreen';
import SubjectDetailScreen from '../screens/SubjectDetailScreen';
import MaterialsScreen from '../screens/MaterialsScreen';
import AIStudyAssistantScreen from '../screens/AIStudyAssistantScreen';
import AssessmentsScreen from '../screens/AssessmentsScreen';
import FlashcardsScreen from '../screens/FlashcardsScreen';
import AnalyticsScreen from '../screens/AnalyticsScreen';
import TeacherAnalyticsScreen from '../screens/TeacherAnalyticsScreen';
import AnnouncementsScreen from '../screens/AnnouncementsScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import ProfileScreen from '../screens/ProfileScreen';
import ReportsScreen from '../screens/ReportsScreen';
import AdminDashboardScreen from '../screens/AdminDashboardScreen';
import type { RootStackParamList } from './types';
import { navigationRef, navTo, openSubject, openQuiz, openQuizById, openWeakTopic, openCreateNotes, goBack, currentRoleRef, useRefreshKey } from './navigationRef';
import { selectionAsync } from 'expo-haptics';
import { Platform } from 'react-native';

const Stack = createNativeStackNavigator<RootStackParamList>();

const PAGE_TITLES: Record<string, string> = {
  dashboard: 'Dashboard',
  subjects: 'Subjects',
  subjectDetail: 'Subject',
  materials: 'Learning Materials',
  'ai-assistant': 'AI Study Assistant',
  quiz: 'Assessments & Quizzes',
  flashcards: 'Flashcard Decks',
  analytics: 'Progress Analytics',
  reports: 'Reports & Analytics',
  announcements: 'Announcements',
  notifications: 'Notifications',
  profile: 'Profile',
  admin: 'Admin Dashboard',
  'admin-users': 'User Management',
  'admin-logs': 'Audit Activity Logs',
  'admin-settings': 'System Settings',
};

function useMenuItems(role: UserRole): MenuItem[] {
  const { unreadAnnouncements } = useAnnouncements();
  const announceBadge = unreadAnnouncements;

  const studentMenuItems: MenuItem[] = [
    { key: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard },
    { key: 'subjects', label: 'My Subjects', Icon: FolderKanban },
    { key: 'materials', label: 'Learning Materials', Icon: BookOpen },
    { key: 'ai-assistant', label: 'AI Study Assistant', Icon: Sparkles },
    { key: 'quiz', label: 'Quizzes & Tests', Icon: CheckSquare },
    { key: 'flashcards', label: 'Flashcards', Icon: Layers },
    { key: 'analytics', label: 'Adaptive Progress', Icon: TrendingUp },
    { key: 'announcements', label: 'Announcements', Icon: Bell, badge: announceBadge > 0 ? String(announceBadge) : undefined },
  ];

  const teacherMenuItems: MenuItem[] = [
    { key: 'dashboard', label: 'Teacher Dashboard', Icon: LayoutDashboard },
    { key: 'subjects', label: 'Manage Subjects', Icon: FolderKanban },
    { key: 'materials', label: 'Upload & Manage Materials', Icon: BookOpen },
    { key: 'ai-assistant', label: 'Resource Creator', Icon: Sparkles },
    { key: 'quiz', label: 'Assessment Management', Icon: CheckSquare },
    { key: 'flashcards', label: 'Flashcards', Icon: Layers },
    { key: 'analytics', label: 'Student Progress Monitoring', Icon: TrendingUp },
    { key: 'reports', label: 'Reports & Analytics', Icon: FileText },
    { key: 'announcements', label: 'Announcements', Icon: Bell, badge: announceBadge > 0 ? String(announceBadge) : undefined },
  ];

  const adminMenuItems: MenuItem[] = [
    { key: 'admin', label: 'Admin Dashboard', Icon: ShieldCheck },
    { key: 'admin-users', label: 'User Management', Icon: Users },
    { key: 'subjects', label: 'Subject Catalog', Icon: FolderKanban },
    { key: 'reports', label: 'Reports & Analytics', Icon: FileText },
    { key: 'announcements', label: 'System Announcements', Icon: Bell, badge: announceBadge > 0 ? String(announceBadge) : undefined },
    { key: 'admin-logs', label: 'Audit Activity Logs', Icon: TrendingUp },
    { key: 'admin-settings', label: 'System Settings', Icon: SettingsIcon },
  ];

  if (role === 'teacher') return teacherMenuItems;
  if (role === 'admin') return adminMenuItems;
  return studentMenuItems;
}

function useRole(): UserRole {
  const { currentUser } = useAuth();
  return (currentUser?.role === 'teacher' ? 'teacher' : currentUser?.role === 'admin' ? 'admin' : 'student') as UserRole;
}

const lightTap = () => {
  if (Platform.OS === 'web') return;
  try {
    selectionAsync().catch(() => {});
  } catch {
    /* no-op */
  }
};

interface ShellProps {
  title: string;
  activeKey: string;
  onBack?: () => void;
  children: React.ReactNode;
}

function Shell({ title, activeKey, onBack, children }: ShellProps) {
  const role = useRole();
  const menuItems = useMenuItems(role);
  // Every screen is rendered inside this Shell, so keying the content on the
  // screen's own refresh counter is the single place that gives drawer
  // re-tap-to-refresh behaviour. Scoped per activeKey, so refreshing one screen
  // never resets another.
  const refreshKey = useRefreshKey(activeKey);
  return (
    <DashboardLayout
      menuItems={menuItems}
      activeKey={activeKey}
      onNavigate={navTo}
      onQuickNavigate={navTo}
      title={title}
      onBack={onBack}
    >
      <React.Fragment key={refreshKey}>{children}</React.Fragment>
    </DashboardLayout>
  );
}

/* ----------------------------- MAIN SCREENS ------------------------------ */

function MainRoute() {
  const role = useRole();
  if (role === 'admin') {
    return (
      <Shell title={PAGE_TITLES.admin} activeKey="admin">
        <AdminDashboardScreen onNavigate={navTo} initialTab="overview" />
      </Shell>
    );
  }
  if (role === 'teacher') {
    return (
      <Shell title={PAGE_TITLES.dashboard} activeKey="dashboard">
        <TeacherDashboardScreen onNavigate={navTo} />
      </Shell>
    );
  }
  return (
    <Shell title={PAGE_TITLES.dashboard} activeKey="dashboard">
      <DashboardScreen onNavigate={navTo} onOpenWeakTopic={openWeakTopic} onOpenSubject={openSubject} />
    </Shell>
  );
}

function SubjectsRoute() {
  return (
    <Shell title={PAGE_TITLES.subjects} activeKey="subjects" onBack={() => { goBack(); }}>
      <SubjectsScreen onNavigate={navTo} onOpenSubject={openSubject} />
    </Shell>
  );
}

function AIRoute({ route, navigation }: any) {
  const { initialTopic, initialMaterial, initialMode } = route.params ?? {};
  const consume = React.useCallback(() => {
    navigation.setParams({ initialTopic: null, initialMaterial: null, initialMode: null });
  }, [navigation]);
  return (
    <Shell title={PAGE_TITLES['ai-assistant']} activeKey="ai-assistant" onBack={() => { goBack(); }}>
      <AIStudyAssistantScreen
        onNavigate={navTo}
        initialTopic={initialTopic ?? null}
        initialMaterial={initialMaterial ?? null}
        initialMode={initialMode ?? null}
        onSeedConsumed={consume}
      />
    </Shell>
  );
}

function QuizzesRoute() {
  return (
    <Shell title={PAGE_TITLES.quiz} activeKey="quiz" onBack={() => { goBack(); }}>
      <AssessmentsScreen onNavigate={navTo} />
    </Shell>
  );
}

function AdminUsersRoute() {
  return (
    <Shell title={PAGE_TITLES['admin-users']} activeKey="admin-users" onBack={() => { goBack(); }}>
      <AdminDashboardScreen onNavigate={navTo} initialTab="users" />
    </Shell>
  );
}

function AdminLogsRoute() {
  return (
    <Shell title={PAGE_TITLES['admin-logs']} activeKey="admin-logs" onBack={() => { goBack(); }}>
      <AdminDashboardScreen onNavigate={navTo} initialTab="logs" />
    </Shell>
  );
}

function AdminSettingsRoute() {
  return (
    <Shell title={PAGE_TITLES['admin-settings']} activeKey="admin-settings" onBack={() => { goBack(); }}>
      <AdminDashboardScreen onNavigate={navTo} initialTab="settings" />
    </Shell>
  );
}

/* ---------------------------- DETAIL ROUTES ------------------------------ */

function SubjectDetailRoute({ route, navigation }: any) {
  const { subject, initialTab } = route.params ?? {};
  if (!subject) return <SubjectsRoute />;
  return (
    <Shell title={subject.name} activeKey="subjectDetail">
      <SubjectDetailScreen
        subject={subject}
        onBack={() => { goBack(); }}
        onNavigate={navTo}
        onOpenQuiz={(quiz) => { lightTap(); openQuiz(quiz, true); }}
        initialTab={initialTab ?? null}
      />
    </Shell>
  );
}

function QuizRoute({ route, navigation }: any) {
  const { autoOpenQuizId, hasReturnOrigin } = route.params ?? {};
  return (
    <Shell title={PAGE_TITLES.quiz} activeKey="quiz" onBack={() => { goBack(); }}>
      <AssessmentsScreen
        onNavigate={navTo}
        autoOpenQuizId={autoOpenQuizId ?? null}
        onAutoOpenHandled={() => navigation.setParams({ autoOpenQuizId: undefined })}
        hasReturnOrigin={!!hasReturnOrigin}
        onReturnToOrigin={() => { goBack(); }}
      />
    </Shell>
  );
}

function MaterialsRoute() {
  return (
    <Shell title={PAGE_TITLES.materials} activeKey="materials" onBack={() => { goBack(); }}>
      <MaterialsScreen onNavigate={navTo} onCreateNotes={openCreateNotes} />
    </Shell>
  );
}

function FlashcardsRoute() {
  return (
    <Shell title={PAGE_TITLES.flashcards} activeKey="flashcards" onBack={() => { goBack(); }}>
      <FlashcardsScreen onNavigate={navTo} />
    </Shell>
  );
}

function AnalyticsRoute() {
  const role = useRole();
  return (
    <Shell title={PAGE_TITLES.analytics} activeKey="analytics" onBack={() => { goBack(); }}>
      {role === 'student' ? (
        <AnalyticsScreen onNavigate={navTo} onOpenWeakTopic={openWeakTopic} />
      ) : (
        <TeacherAnalyticsScreen onNavigate={navTo} />
      )}
    </Shell>
  );
}

function ReportsRoute() {
  return (
    <Shell title={PAGE_TITLES.reports} activeKey="reports" onBack={() => { goBack(); }}>
      <ReportsScreen onNavigate={navTo} />
    </Shell>
  );
}

function AnnouncementsRoute() {
  return (
    <Shell title={PAGE_TITLES.announcements} activeKey="announcements" onBack={() => { goBack(); }}>
      <AnnouncementsScreen onNavigate={navTo} />
    </Shell>
  );
}

function NotificationsRoute() {
  return (
    <Shell title={PAGE_TITLES.notifications} activeKey="notifications" onBack={() => { goBack(); }}>
      <NotificationsScreen onNavigate={navTo} onOpenQuiz={openQuizById} />
    </Shell>
  );
}

function ProfileRoute() {
  return (
    <Shell title={PAGE_TITLES.profile} activeKey="profile" onBack={() => { goBack(); }}>
      <ProfileScreen onNavigate={navTo} />
    </Shell>
  );
}

/* ------------------------------- ROOT STACK ------------------------------ */

function RootNavigator() {
  const { currentUser } = useAuth();
  const role = useRole();
  return (
    <Stack.Navigator screenOptions={{ headerShown: false }}>
      {!currentUser ? (
        <Stack.Screen name="Login" component={LoginScreen} />
      ) : (
        <Stack.Group key={`${currentUser.id}:${role}`}>
          <Stack.Screen name="Main" component={MainRoute} />
          <Stack.Screen name="Subjects" component={SubjectsRoute} />
          <Stack.Screen name="AI" component={AIRoute} />
          <Stack.Screen name="Quizzes" component={QuizzesRoute} />
          <Stack.Screen name="SubjectDetail" component={SubjectDetailRoute} />
          <Stack.Screen name="Quiz" component={QuizRoute} />
          <Stack.Screen name="Materials" component={MaterialsRoute} />
          <Stack.Screen name="Flashcards" component={FlashcardsRoute} />
          <Stack.Screen name="Analytics" component={AnalyticsRoute} />
          <Stack.Screen name="Reports" component={ReportsRoute} />
          <Stack.Screen name="Announcements" component={AnnouncementsRoute} />
          <Stack.Screen name="Notifications" component={NotificationsRoute} />
          <Stack.Screen name="Profile" component={ProfileRoute} />
          <Stack.Screen name="AdminUsers" component={AdminUsersRoute} />
          <Stack.Screen name="AdminLogs" component={AdminLogsRoute} />
          <Stack.Screen name="AdminSettings" component={AdminSettingsRoute} />
        </Stack.Group>
      )}
    </Stack.Navigator>
  );
}

export default function AppNavigator() {
  const role = useRole();
  currentRoleRef.current = role;
  return (
    <NavigationContainer ref={navigationRef}>
      <RootNavigator />
    </NavigationContainer>
  );
}