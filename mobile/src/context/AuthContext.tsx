import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { apiLogin, apiRegister, apiChangePassword, apiVerifyTwoFactor, apiResendTwoFactor, apiVerifyEmail, apiResendEmailCode, apiRefreshSession, setAuthToken, setOnUnauthorized, invalidateApiCache, updateUser, User, EmailVerificationPending } from '../services/api';
import { STORAGE_KEYS, getJSON, setJSON, removeItem } from '../utils/storage';
import { jwtExpirySeconds } from '../utils/jwt';

export type UserRole = 'student' | 'teacher' | 'admin';

export interface AuthUser extends User {}

export interface TwoFactorPending {
  userId: string;
  email: string;
  expiresInMinutes?: number;
  devCode?: string;
}

export class TwoFactorRequiredError extends Error {
  constructor(public readonly pending: TwoFactorPending) {
    super('Two-factor authentication is required.');
    this.name = 'TwoFactorRequiredError';
  }
}

export class EmailVerificationRequiredError extends Error {
  constructor(public readonly pending: EmailVerificationPending) {
    super('Email verification is required.');
    this.name = 'EmailVerificationRequiredError';
  }
}

interface StoredSession {
  token: string;
  refreshToken?: string;
  user: AuthUser;
}

type RefreshOutcome = 'refreshed' | 'invalid' | 'unavailable';

const REFRESH_THRESHOLD_MS = 2 * 60 * 1000;
const SESSION_POLL_MS = 30 * 1000;

interface AuthContextType {
  currentUser: AuthUser | null;
  token: string | null;
  hydrated: boolean;
  isOnline: boolean;
  pendingTwoFactor: TwoFactorPending | null;
  pendingEmailVerification: EmailVerificationPending | null;
  login: (email: string, role?: UserRole, password?: string) => Promise<AuthUser>;
  register: (name: string, email: string, role: UserRole, department?: string, password?: string) => Promise<AuthUser>;
  verifyTwoFactor: (code: string) => Promise<AuthUser>;
  resendTwoFactorCode: () => Promise<void>;
  cancelTwoFactor: () => void;
  verifyEmail: (code: string) => Promise<AuthUser>;
  resendEmailCode: () => Promise<void>;
  cancelEmailVerification: () => void;
  logout: () => void;
  updateProfile: (patch: Partial<AuthUser>) => Promise<AuthUser>;
  changePassword: (currentPassword: string, newPassword: string) => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

const normalizeRole = (role?: string): UserRole => {
  if (role === 'admin') return 'admin';
  if (role === 'teacher') return 'teacher';
  return 'student';
};

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [hydrated, setHydrated] = useState(false);
  const [pendingTwoFactor, setPendingTwoFactor] = useState<TwoFactorPending | null>(null);
  const [pendingEmailVerification, setPendingEmailVerification] = useState<EmailVerificationPending | null>(null);
  const refreshTokenRef = useRef<string | null>(null);
  const refreshInFlightRef = useRef<Promise<RefreshOutcome> | null>(null);
  const sessionVersionRef = useRef(0);

  const persistSession = useCallback((user: AuthUser, userToken: string, refreshToken?: string) => {
    if (refreshToken) refreshTokenRef.current = refreshToken;
    setCurrentUser(user);
    setToken(userToken);
    setAuthToken(userToken);
    const session: StoredSession = {
      token: userToken,
      user,
      ...(refreshTokenRef.current ? { refreshToken: refreshTokenRef.current } : {}),
    };
    return setJSON(STORAGE_KEYS.session, session);
  }, []);

  // Persists the pending email-verification step (userId + email only, never
  // the devCode) so the Verify Email screen survives an OS app restart. Cleared
  // once the step completes, the user bails out, or they sign in.
  const persistPendingVerification = useCallback(
    (pending: EmailVerificationPending | null) => {
      setPendingEmailVerification(pending);
      if (pending) {
        setJSON(STORAGE_KEYS.pendingEmailVerification, {
          userId: pending.userId,
          email: pending.email,
          expiresInMinutes: pending.expiresInMinutes,
        });
      } else {
        removeItem(STORAGE_KEYS.pendingEmailVerification);
      }
    },
    []
  );

  const logout = useCallback(() => {
    sessionVersionRef.current += 1;
    refreshTokenRef.current = null;
    setCurrentUser(null);
    setToken(null);
    setAuthToken(null);
    persistPendingVerification(null);
    setPendingTwoFactor(null);
    invalidateApiCache();
    removeItem(STORAGE_KEYS.session);
  }, [persistPendingVerification]);

  const refreshSession = useCallback(async (): Promise<RefreshOutcome> => {
    if (refreshInFlightRef.current) return refreshInFlightRef.current;
    const refreshToken = refreshTokenRef.current;
    if (!refreshToken) return 'unavailable';
    const version = sessionVersionRef.current;
    const run = (async (): Promise<RefreshOutcome> => {
      try {
        const data = await apiRefreshSession(refreshToken);
        if (version !== sessionVersionRef.current) return 'unavailable';
        const user = { ...data.user, role: normalizeRole(data.user.role) };
        await persistSession(user, data.token, data.refreshToken);
        return 'refreshed';
      } catch (err) {
        const error = err as Error & { code?: string; status?: number };
        if (
          error?.status === 401 ||
          error?.code === 'REFRESH_REQUIRED' ||
          error?.code === 'REFRESH_INVALID'
        ) {
          logout();
          return 'invalid';
        }
        return 'unavailable';
      } finally {
        refreshInFlightRef.current = null;
      }
    })();
    refreshInFlightRef.current = run;
    return run;
  }, [logout, persistSession]);

  useEffect(() => {
    getJSON<StoredSession>(STORAGE_KEYS.session).then(async (session) => {
      if (session?.token && session?.user) {
        // Guard against corrupted avatar placeholders ("None"/"null"/"undefined").
        const rawAvatar = session.user.avatar as unknown;
        const badAvatar =
          !rawAvatar ||
          ['none', 'null', 'undefined'].includes(String(rawAvatar).trim().toLowerCase());
        const user = {
          ...session.user,
          role: normalizeRole(session.user.role),
          ...(badAvatar ? { avatar: undefined } : {}),
        };
        refreshTokenRef.current = session.refreshToken ?? null;
        setToken(session.token);
        setAuthToken(session.token);
        setCurrentUser(user);
        if (Platform.OS !== 'web' && session.refreshToken) {
          const exp = jwtExpirySeconds(session.token);
          if (exp != null && exp * 1000 - Date.now() <= REFRESH_THRESHOLD_MS) {
            await refreshSession();
          }
        }
      }
      const pending = await getJSON<{ userId: string; email: string; expiresInMinutes?: number }>(STORAGE_KEYS.pendingEmailVerification).catch(() => null);
      if (pending?.userId) {
        setPendingEmailVerification({
          requiresEmailVerification: true,
          userId: pending.userId,
          email: pending.email,
          expiresInMinutes: pending.expiresInMinutes ?? 0,
        });
      }
      setHydrated(true);
    });
  }, [persistSession, refreshSession]);

  const login = useCallback(
    async (email: string, role?: UserRole, password?: string): Promise<AuthUser> => {
      const data = await apiLogin(email, role, undefined, password);
      if ('requiresEmailVerification' in data) {
        persistPendingVerification(data);
        throw new EmailVerificationRequiredError(data);
      }
      if ('twoFactorRequired' in data) {
        const pending: TwoFactorPending = {
          userId: data.userId,
          email: data.email,
          expiresInMinutes: (data as { expiresInMinutes?: number }).expiresInMinutes,
          devCode: (data as { devCode?: string }).devCode,
        };
        setPendingTwoFactor(pending);
        throw new TwoFactorRequiredError(pending);
      }
      const user = { ...data.user, role: normalizeRole(data.user.role) };
      setPendingTwoFactor(null);
      persistPendingVerification(null);
      persistSession(user, data.token, data.refreshToken);
      return user;
    },
    [persistSession, persistPendingVerification]
  );

  const verifyTwoFactor = useCallback(
    async (code: string): Promise<AuthUser> => {
      if (!pendingTwoFactor) throw new Error('No pending two-factor verification.');
      const data = await apiVerifyTwoFactor(pendingTwoFactor.userId, code);
      const user = { ...data.user, role: normalizeRole(data.user.role) };
      setPendingTwoFactor(null);
      persistSession(user, data.token, data.refreshToken);
      return user;
    },
    [pendingTwoFactor, persistSession]
  );

  const resendTwoFactorCode = useCallback(async (): Promise<void> => {
    if (!pendingTwoFactor) throw new Error('No pending two-factor verification.');
    const refreshed = await apiResendTwoFactor(pendingTwoFactor.userId);
    setPendingTwoFactor({
      ...pendingTwoFactor,
      expiresInMinutes: refreshed.expiresInMinutes ?? pendingTwoFactor.expiresInMinutes,
      devCode: refreshed.devCode,
    });
  }, [pendingTwoFactor]);

  const verifyEmail = useCallback(
    async (code: string): Promise<AuthUser> => {
      if (!pendingEmailVerification) throw new Error('No pending email verification.');
      const data = await apiVerifyEmail(pendingEmailVerification.userId, code);
      if ('requiresEmailVerification' in data) {
        persistPendingVerification(data);
        throw new EmailVerificationRequiredError(data);
      }
      const user = { ...data.user, role: normalizeRole(data.user.role) };
      persistPendingVerification(null);
      persistSession(user, data.token, data.refreshToken);
      return user;
    },
    [pendingEmailVerification, persistPendingVerification, persistSession]
  );

  const resendEmailCode = useCallback(async (): Promise<void> => {
    if (!pendingEmailVerification) throw new Error('No pending email verification.');
    const pending = await apiResendEmailCode(pendingEmailVerification.userId);
    persistPendingVerification({ ...(pendingEmailVerification || {}), ...pending, userId: pending.userId });
  }, [pendingEmailVerification, persistPendingVerification]);

  const cancelEmailVerification = useCallback(() => {
    persistPendingVerification(null);
  }, [persistPendingVerification]);

  const cancelTwoFactor = useCallback(() => {
    setPendingTwoFactor(null);
  }, []);

  const register = useCallback(
    async (name: string, email: string, role: UserRole, department?: string, password?: string): Promise<AuthUser> => {
      const data = await apiRegister(name, email, role, department, password);
      if ('requiresEmailVerification' in data) {
        persistPendingVerification(data);
        throw new EmailVerificationRequiredError(data);
      }
      persistPendingVerification(null);
      const user = { ...data.user, role: normalizeRole(data.user.role) };
      persistSession(user, data.token, data.refreshToken);
      return user;
    },
    [persistSession, persistPendingVerification]
  );

  const handleSessionUnauthorized = useCallback(() => {
    if (!refreshTokenRef.current) {
      logout();
      return;
    }
    void refreshSession().then((outcome) => {
      if (outcome === 'invalid') logout();
    });
  }, [logout, refreshSession]);

  React.useEffect(() => {
    setOnUnauthorized(handleSessionUnauthorized);
    return () => setOnUnauthorized(null);
  }, [handleSessionUnauthorized]);

  React.useEffect(() => {
    if (Platform.OS === 'web' || !currentUser || !token) return;
    const maybeRefresh = () => {
      const exp = jwtExpirySeconds(token);
      if (exp == null) return;
      if (exp * 1000 - Date.now() <= REFRESH_THRESHOLD_MS) {
        void refreshSession();
      }
    };
    maybeRefresh();
    const timer = setInterval(maybeRefresh, SESSION_POLL_MS);
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') maybeRefresh();
    });
    return () => {
      clearInterval(timer);
      subscription.remove();
    };
  }, [currentUser, token, refreshSession]);

  const changePassword = useCallback(
    async (currentPassword: string, newPassword: string): Promise<void> => {
      if (!currentUser) throw new Error('No active session');
      const data = await apiChangePassword(currentPassword, newPassword);
      // The backend bumped token_version when the password changed, so the old
      // JWT is invalid; swap in the freshly issued token to stay signed in.
      if (data.token && data.user) {
        persistSession({ ...data.user, role: normalizeRole(data.user.role) }, data.token, data.refreshToken);
      }
    },
    [currentUser, persistSession]
  );

  const updateProfile = useCallback(
    async (patch: Partial<AuthUser>): Promise<AuthUser> => {
      if (!currentUser) throw new Error('No active session');
      const updated = { ...currentUser, ...patch, name: patch.name || currentUser.name };
      await setJSON(STORAGE_KEYS.profileEdits(currentUser.id), updated);
      setCurrentUser(updated);
      // Persist into the session payload too: hydration reads the session key,
      // so profile-only edits (e.g. avatar removal) survive an app restart.
      try {
        const session = await getJSON<StoredSession>(STORAGE_KEYS.session);
        if (session?.token) {
          await setJSON(STORAGE_KEYS.session, { ...session, user: updated });
        }
      } catch {
        // Non-fatal: the profileEdits copy still holds the change.
      }
      updateUser(currentUser.id, {
        name: updated.name,
        role: updated.role as 'student' | 'teacher' | 'admin',
        avatar: updated.avatar ?? null,
        department: updated.department,
        status: updated.status,
      }).catch(() => {});
      return updated;
    },
    [currentUser]
  );

  return (
    <AuthContext.Provider
      value={{ currentUser, token, hydrated, isOnline: !!token, pendingTwoFactor, pendingEmailVerification, login, register, verifyTwoFactor, resendTwoFactorCode, cancelTwoFactor, verifyEmail, resendEmailCode, cancelEmailVerification, logout, updateProfile, changePassword }}
    >
      {children}
    </AuthContext.Provider>
  );
};

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};