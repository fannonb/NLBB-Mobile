import { create } from 'zustand';
import { User, UserRole } from '../types';
import { applyThemeMode } from '../constants/theme';
import { isApiClientError } from '../lib/api/client';
import { authApi, AuthSessionResponse, BackendUserProfile } from '../lib/api/auth';
import {
  clearStoredAuth,
  getStoredSessionState,
  getStoredSession,
  getStoredUser,
  refreshStoredSessionIfNeeded,
  setStoredSession,
  setStoredUser,
} from '../lib/authSession';
import { preferencesApi } from '../lib/api/preferences';
import { clearRegisteredPushToken, getRegisteredPushToken } from '../lib/push';
import { saveThemePreference } from '../lib/themePreference';
import { clearProviderOnboarding, clearProviderRegistration } from '../lib/providerRegistration';
import {
  DEMO_PASSWORD,
  DEMO_USERS,
  demoTokenFor,
  getDemoUserFromToken,
  isDemoEmail,
} from '../lib/demo/demoSession';
import { ALLOW_SEEDED_IDENTITIES, ENABLE_DEMO_MODE } from '../lib/demo/config';
import { resetDemoState } from '../lib/demo/demoState';
import { useAppStore } from './appStore';
import { useBookingDataStore } from './bookingDataStore';
import { resolveImageUrl } from '../lib/config';

interface AuthState {
  user: User | null;
  isLoggedIn: boolean;
  isInitializing: boolean;
  isReady: boolean;
  authNotice: string | null;
  initialize: () => Promise<void>;
  refreshCurrentUser: (options?: { force?: boolean }) => Promise<void>;
  handleAppActivated: () => Promise<boolean>;
  consumeAuthNotice: () => string | null;
  login: (
    email: string,
    password: string,
    expectedRole?: UserRole,
    confirmProvider?: () => Promise<boolean>
  ) => Promise<{ success: boolean; role: UserRole | null; error?: string }>;
  signupCustomer: (payload: SignupPayload) => Promise<{ success: boolean; error?: string }>;
  signupProvider: (payload: SignupPayload) => Promise<{ success: true; userId: string } | { success: false; error: string }>;
  deleteAccount: (password: string) => Promise<{ success: boolean; error?: string }>;
  logout: () => Promise<void>;
}

interface SignupPayload {
  name: string;
  email: string;
  phone: string;
  password: string;
  location?: string;
}

// ─── Demo credentials (offline — full UI with dummy content) ─────────────────
// See src/lib/demo/demoData.ts · Login with demo@customer.com or demo@provider.com / demo1234

const SEEDED_PROFILE_NAMES = new Set(['amani wanjiku']);
const SEEDED_PROFILE_EMAILS = new Set(['customer@test.com']);

const normalizeIdentityValue = (value: string | null | undefined) =>
  (value ?? '').trim().toLowerCase();

const isSeededProfile = (profile: BackendUserProfile) => {
  const normalizedName = normalizeIdentityValue(profile.name);
  const normalizedEmail = normalizeIdentityValue(profile.email);
  return SEEDED_PROFILE_NAMES.has(normalizedName) || SEEDED_PROFILE_EMAILS.has(normalizedEmail);
};

const isBlockedSeededProfile = (profile: BackendUserProfile) =>
  !ALLOW_SEEDED_IDENTITIES && isSeededProfile(profile);

const mapBackendUserToAppUser = (profile: BackendUserProfile): User => ({
  id: profile.id,
  name: profile.name,
  email: profile.email ?? '',
  phone: profile.phone,
  avatar: resolveImageUrl(profile.avatar) || undefined,
  role: profile.role,
  location: profile.location ?? undefined,
});

const normalizeStoredUser = (user: User): User => ({
  ...user,
  avatar: resolveImageUrl(user.avatar) || undefined,
});

let initialized = false;
let initializePromise: Promise<void> | null = null;
let refreshUserPromise: Promise<void> | null = null;
let lastUserRefreshAt = 0;
const USER_REFRESH_COOLDOWN_MS = 30_000;
const SESSION_TIMEOUT_NOTICE = 'Your session expired after inactivity. Please sign in again.';
const SESSION_EXPIRED_NOTICE = 'Your session expired. Please sign in again.';

const persistSession = async (session: AuthSessionResponse) => {
  await setStoredSession({
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresIn: session.expiresIn,
  });
};

const hydrateUserPreferences = async () => {
  try {
    const preferences = await preferencesApi.getMyPreferences();
    useAppStore.setState((state) => ({
      theme: preferences.themeMode,
      notificationSettings: {
        ...state.notificationSettings,
        ...preferences.notificationSettings,
      },
    }));
    applyThemeMode(preferences.themeMode);
    await saveThemePreference(preferences.themeMode);
  } catch {
    // Keep local preferences if backend preferences are unavailable.
  }
};

const warmSignedInAppState = (user: User) => {
  const appState = useAppStore.getState();
  const bookingState = useBookingDataStore.getState();
  appState.resetSessionState();
  bookingState.resetBookings();
  void Promise.allSettled([
    hydrateUserPreferences(),
    appState.hydrateSessionState(user.role),
    bookingState.loadMyBookings(),
  ]);
};

const resetSignedOutState = () => {
  useAppStore.getState().resetSessionState();
  useBookingDataStore.getState().resetBookings();
};

const persistUser = async (user: User) => {
  await setStoredUser(user);
};

const noticeForSessionState = (state: 'idle_timeout' | 'token_expired') =>
  state === 'idle_timeout' ? SESSION_TIMEOUT_NOTICE : SESSION_EXPIRED_NOTICE;

const invalidateLocalSession = (set: (state: Partial<AuthState>) => void, authNotice: string | null = null) => {
  lastUserRefreshAt = 0;
  set({ user: null, isLoggedIn: false, isInitializing: false, isReady: true, authNotice });
  resetSignedOutState();
  void clearStoredAuth();
};

const applySession = async (set: (state: Partial<AuthState>) => void, session: AuthSessionResponse) => {
  if (!session.user) {
    void clearStoredAuth();
    set({ user: null, isLoggedIn: false });
    return null;
  }

  if (isBlockedSeededProfile(session.user)) {
    void clearStoredAuth();
    set({ user: null, isLoggedIn: false });
    return null;
  }

  const user = mapBackendUserToAppUser(session.user);
  lastUserRefreshAt = Date.now();
  await persistSession(session);
  await persistUser(user);
  set({ user, isLoggedIn: true });
  warmSignedInAppState(user);
  return user;
};

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  isLoggedIn: false,
  isInitializing: false,
  isReady: false,
  authNotice: null,

  initialize: async () => {
    if (initialized && get().isReady) {
      return;
    }

    if (initializePromise) {
      await initializePromise;
      return;
    }

    initialized = true;
    set({ isInitializing: true });

    initializePromise = (async () => {
      try {
        const [session, cachedUser] = await Promise.all([
          getStoredSession(),
          getStoredUser(),
        ]);
        if (!session) {
          set({ user: null, isLoggedIn: false, isReady: true, isInitializing: false, authNotice: null });
          void setStoredUser(null);
          return;
        }

        const sessionState = await getStoredSessionState();
        if (sessionState === 'idle_timeout' || sessionState === 'token_expired') {
          invalidateLocalSession(set, noticeForSessionState(sessionState));
          return;
        }

        const refreshedSession = await refreshStoredSessionIfNeeded();
        if (!refreshedSession) {
          invalidateLocalSession(set, SESSION_EXPIRED_NOTICE);
          return;
        }
        const activeSession = refreshedSession;

        const demoUser = ENABLE_DEMO_MODE ? getDemoUserFromToken(activeSession.accessToken) : null;
        if (demoUser) {
          resetDemoState();
          set({ user: demoUser, isLoggedIn: true, isReady: true, isInitializing: false, authNotice: null });
          return;
        }

        set({
          user: cachedUser ? normalizeStoredUser(cachedUser) : null,
          isLoggedIn: cachedUser !== null,
          isReady: true,
          isInitializing: false,
          authNotice: null,
        });
        if (cachedUser) {
          lastUserRefreshAt = Date.now();
          warmSignedInAppState(normalizeStoredUser(cachedUser));
        }

        void (async () => {
          try {
            const profile = await authApi.getMe();
            const currentSession = await getStoredSession();
            if (currentSession?.accessToken !== activeSession.accessToken) {
              return;
            }
            if (!profile || isBlockedSeededProfile(profile)) {
              invalidateLocalSession(set);
              return;
            }

            const user = mapBackendUserToAppUser(profile);
            set({ user, isLoggedIn: true });
            lastUserRefreshAt = Date.now();
            void persistUser(user);
            if (!cachedUser) {
              warmSignedInAppState(user);
            }
          } catch (error) {
            const currentSession = await getStoredSession();
            if (
              currentSession?.accessToken === activeSession.accessToken &&
              isApiClientError(error) &&
              (error.status === 401 || error.status === 403)
            ) {
              invalidateLocalSession(set);
            }
          }
        })();
      } catch {
        set({ user: null, isLoggedIn: false, isReady: true, isInitializing: false });
      } finally {
        set({ isInitializing: false, isReady: true });
      }
    })();

    await initializePromise;
  },

  refreshCurrentUser: async (options) => {
    if (!options?.force && Date.now() - lastUserRefreshAt < USER_REFRESH_COOLDOWN_MS) {
      return;
    }
    if (refreshUserPromise) {
      return refreshUserPromise;
    }

    refreshUserPromise = (async () => {
    const session = await refreshStoredSessionIfNeeded();
    if (!session) {
      set({ user: null, isLoggedIn: false });
      return;
    }

    try {
      const profile = await authApi.getMe();
      const currentSession = await getStoredSession();
      if (currentSession?.accessToken !== session.accessToken) {
        return;
      }
      if (!profile) {
        invalidateLocalSession(set);
        return;
      }

      if (isBlockedSeededProfile(profile)) {
        invalidateLocalSession(set);
        return;
      }

      const user = mapBackendUserToAppUser(profile);
      set({ user, isLoggedIn: true });
      void persistUser(user);
      lastUserRefreshAt = Date.now();
    } catch (error) {
      const currentSession = await getStoredSession();
      if (
        currentSession?.accessToken === session.accessToken &&
        isApiClientError(error) &&
        (error.status === 401 || error.status === 403)
      ) {
        invalidateLocalSession(set);
      }
      } finally {
        refreshUserPromise = null;
      }
    })();

    return refreshUserPromise;
  },

  handleAppActivated: async () => {
    const sessionState = await getStoredSessionState();
    if (sessionState === 'missing') {
      return false;
    }

    if (sessionState === 'idle_timeout' || sessionState === 'token_expired') {
      invalidateLocalSession(set, noticeForSessionState(sessionState));
      return false;
    }

    const session = await refreshStoredSessionIfNeeded();
    if (!session) {
      invalidateLocalSession(set, SESSION_EXPIRED_NOTICE);
      return false;
    }

    await get().refreshCurrentUser({ force: true });
    return Boolean(get().user);
  },

  consumeAuthNotice: () => {
    const notice = get().authNotice;
    if (notice) {
      set({ authNotice: null });
    }
    return notice;
  },

  login: async (email: string, password: string, expectedRole?: UserRole, confirmProvider?: () => Promise<boolean>) => {
    const matchesEntry = async (role: UserRole) => {
      if (!expectedRole || role === expectedRole) return true;
      return expectedRole === 'customer' && role === 'provider' && !!confirmProvider && await confirmProvider();
    };
    // Demo shortcut — works entirely offline, no backend required.
    const normalizedEmail = email.trim().toLowerCase();
    if (ENABLE_DEMO_MODE && isDemoEmail(normalizedEmail)) {
      if (password !== DEMO_PASSWORD) {
        return { success: false, role: null, error: 'Invalid email or password' };
      }
      const demoUser = DEMO_USERS[normalizedEmail]!;
      if (!(await matchesEntry(demoUser.role))) {
        return { success: false, role: null, error: `This account is registered as ${demoUser.role}.` };
      }
      resetDemoState();
      await setStoredSession({ accessToken: demoTokenFor(normalizedEmail), refreshToken: '', expiresIn: 86400 });
      set({ user: demoUser, isLoggedIn: true, authNotice: null });
      resetSignedOutState();
      return { success: true, role: demoUser.role };
    }

    try {
      const session = await authApi.login({
        email: email.trim(),
        password,
      });
      const role = session.user?.role ?? null;

      if (session.user && isBlockedSeededProfile(session.user)) {
        return {
          success: false,
          role: null,
          error: 'This app build blocks seeded test identities. Use a live backend account.',
        };
      }

      if (role && !(await matchesEntry(role))) {
        void authApi.logoutWithAccessToken(session.accessToken).catch(() => undefined);
        return {
          success: false,
          role: null,
          error: `This account is registered as ${role}.`,
        };
      }

      const user = await applySession(set, session);

      return { success: true, role: user?.role ?? role };
    } catch (error) {
      const message =
        isApiClientError(error)
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Unable to sign in. Please try again.';
      return { success: false, role: null, error: message };
    }
  },

  signupCustomer: async (payload: SignupPayload) => {
    try {
      const session = await authApi.register({
        fullName: payload.name,
        email: payload.email.trim(),
        password: payload.password,
        phone: payload.phone,
        role: 'customer',
        location: payload.location,
      });
      await applySession(set, session);
      return { success: true };
    } catch (error) {
      const message =
        isApiClientError(error)
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Unable to create your account. Please try again.';
      return { success: false, error: message };
    }
  },

  signupProvider: async (payload: SignupPayload) => {
    try {
      const session = await authApi.register({
        fullName: payload.name,
        email: payload.email.trim(),
        password: payload.password,
        phone: payload.phone,
        role: 'provider',
        location: payload.location,
      });
      const user = await applySession(set, session);
      if (!user) {
        return { success: false, error: 'We could not sign you in after registration. Try signing in to continue.' };
      }
      return { success: true, userId: user.id };
    } catch (error) {
      const message =
        isApiClientError(error)
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Unable to create provider account. Please try again.';
      return { success: false, error: message };
    }
  },

  deleteAccount: async (password: string) => {
    try {
      const user = get().user;
      await authApi.deleteAccount({ password });
      lastUserRefreshAt = 0;
      clearRegisteredPushToken();
      set({ user: null, isLoggedIn: false, isInitializing: false, isReady: true, authNotice: null });
      resetSignedOutState();
      await Promise.all([
        clearStoredAuth(),
        user?.role === 'provider' ? clearProviderRegistration(user.id) : undefined,
        user?.role === 'provider' ? clearProviderOnboarding(user.id) : undefined,
      ]);
      return { success: true };
    } catch (error) {
      const message =
        isApiClientError(error)
          ? error.message
          : error instanceof Error
            ? error.message
            : 'Could not delete your account. Please try again.';
      return { success: false, error: message };
    }
  },

  logout: async () => {
    lastUserRefreshAt = 0;
    const sessionPromise = getStoredSession();
    const pushToken = getRegisteredPushToken();
    clearRegisteredPushToken();
    set({ user: null, isLoggedIn: false, isInitializing: false, isReady: true, authNotice: null });
    resetSignedOutState();
    void clearStoredAuth();

    void sessionPromise.then((session) => {
      const isDemo = ENABLE_DEMO_MODE && session
        ? getDemoUserFromToken(session.accessToken) !== null
        : false;
      if (!isDemo && session?.accessToken) {
        void authApi.logoutWithAccessToken(session.accessToken, pushToken).catch(() => undefined);
      }
    });
  },
}));
