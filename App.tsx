import 'react-native-gesture-handler';
import React, { useEffect, useMemo, useState } from 'react';
import { NavigationContainer } from '@react-navigation/native';
import { navigationRef } from './src/lib/navigationRef';
import { StatusBar } from 'expo-status-bar';
import * as SplashScreen from 'expo-splash-screen';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { ActivityIndicator, AppState, Appearance, Linking, StyleSheet, View } from 'react-native';
import * as Font from 'expo-font';
import { applyThemeMode, getThemeColors, ThemeMode } from './src/constants/theme';
import { contentColumn } from './src/constants/layout';
import { loadThemePreference } from './src/lib/themePreference';
import { useAppStore } from './src/store/appStore';
import { useAuthStore } from './src/store/authStore';
import { useBookingDataStore } from './src/store/bookingDataStore';
import { touchStoredSessionActivity } from './src/lib/authSession';
import RootNavigator from './src/navigation/RootNavigator';
import { navigateFromNotificationPayload } from './src/lib/notificationNavigation';
import {
  PushNotificationPayload,
  clearLastPushNotificationResponse,
  clearRegisteredPushToken,
  hasRegisteredPushToken,
  registerForPushNotificationsAsync,
  subscribeToPushNotifications,
  subscribeToPushTokenChanges,
} from './src/lib/push';

const THEME_BOOTSTRAP_TIMEOUT_MS = 1500;

void SplashScreen.preventAutoHideAsync().catch(() => undefined);

const loadThemeWithTimeout = async (): Promise<ThemeMode> => {
  try {
    const savedTheme = await Promise.race<ThemeMode | null>([
      loadThemePreference(),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), THEME_BOOTSTRAP_TIMEOUT_MS)),
    ]);

    return savedTheme ?? 'light';
  } catch {
    return 'light';
  }
};

const parseRecoveryTokenFromUrl = (url: string | null): string | null => {
  if (!url) {
    return null;
  }

  const [baseUrl, hashFragment] = url.split('#');
  const queryFragment = baseUrl.includes('?') ? baseUrl.split('?')[1] ?? '' : '';
  const rawParams = hashFragment?.trim() ? hashFragment : queryFragment;
  const params = new URLSearchParams(rawParams);
  const token = params.get('access_token') ?? params.get('token');
  const type = params.get('type');
  const includesResetPath = (baseUrl ?? '').toLowerCase().includes('reset-password');

  if (!token) {
    return null;
  }

  if (type && type !== 'recovery') {
    return null;
  }

  return includesResetPath || type === 'recovery' ? token : null;
};

const hydrateNotificationsForSignedInUser = async () => {
  const role = useAuthStore.getState().user?.role;
  const appState = useAppStore.getState();

  if (role === 'provider') {
    await Promise.allSettled([
      appState.hydrateProviderNotifications({ force: true }),
      useBookingDataStore.getState().loadMyBookings({ force: true }),
    ]);
    return;
  }

  if (role === 'customer') {
    await Promise.allSettled([
      appState.hydrateCustomerNotifications({ force: true }),
      useBookingDataStore.getState().loadMyBookings({ force: true }),
    ]);
  }
};

const pollNotificationsForSignedInUser = async () => {
  const role = useAuthStore.getState().user?.role;
  const appState = useAppStore.getState();

  if (role === 'provider') {
    await appState.hydrateProviderNotifications({ force: true });
    return;
  }

  if (role === 'customer') {
    await appState.hydrateCustomerNotifications({ force: true });
  }
};

const navigateFromPushPayload = (payload: PushNotificationPayload | null) => {
  const role = useAuthStore.getState().user?.role;
  if (!role || !navigationRef.isReady()) {
    return false;
  }

  if (navigateFromNotificationPayload(payload, { role })) {
    return true;
  }

  if (role === 'provider') {
    navigationRef.navigate('ProviderNotifications');
    return true;
  }
  if (role === 'customer') {
    navigationRef.navigate('Notifications');
    return true;
  }
  return false;
};

export default function App() {
  const [isBootstrapped, setIsBootstrapped] = useState(false);
  const themeMode = useAppStore((state) => state.theme);
  const userRole = useAuthStore((state) => state.user?.role);
  const userId = useAuthStore((state) => state.user?.id);
  const [navigationReady, setNavigationReady] = useState(false);
  const [pendingRecoveryToken, setPendingRecoveryToken] = useState<string | null>(null);
  const [pendingPushPayload, setPendingPushPayload] = useState<PushNotificationPayload | null | undefined>(undefined);

  useEffect(() => {
    let isMounted = true;

    const bootstrapTheme = async () => {
      try {
        // Theme + fonts in parallel so splash doesn't wait twice.
        const [savedTheme] = await Promise.all([
          loadThemeWithTimeout(),
          Font.loadAsync({
            'PlayfairDisplay-Regular': require('./assets/fonts/PlayfairDisplay-Regular.ttf'),
            'PlayfairDisplay-Medium': require('./assets/fonts/PlayfairDisplay-Medium.ttf'),
            'PlayfairDisplay-SemiBold': require('./assets/fonts/PlayfairDisplay-SemiBold.ttf'),
            'PlayfairDisplay-Bold': require('./assets/fonts/PlayfairDisplay-Bold.ttf'),
          }).catch((fontError) => {
            console.warn('[App] Failed to load local fonts:', fontError);
          }),
        ]);
        applyThemeMode(savedTheme);
        useAppStore.setState({ theme: savedTheme });

        if (!isMounted) {
          return;
        }

        setIsBootstrapped(true);
        void SplashScreen.hideAsync().catch(() => undefined);
      } catch (error) {
        console.error('[App] Error during theme bootstrapping:', error);
        if (isMounted) {
          setIsBootstrapped(true); // Fail-safe: mount the navigator anyway
          void SplashScreen.hideAsync().catch(() => undefined);
        }
      }
    };

    void bootstrapTheme();

    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    const handleUrl = (url: string | null) => {
      const token = parseRecoveryTokenFromUrl(url);
      if (token) {
        setPendingRecoveryToken(token);
      }
    };

    const subscription = Linking.addEventListener('url', ({ url }) => {
      handleUrl(url);
    });

    void Linking.getInitialURL().then((url) => handleUrl(url ?? null)).catch(() => undefined);

    return () => {
      subscription.remove();
    };
  }, []);

  useEffect(() => {
    if (!pendingRecoveryToken || !navigationReady || !navigationRef.isReady()) {
      return;
    }

    navigationRef.navigate('ResetPassword', { token: pendingRecoveryToken });
    setPendingRecoveryToken(null);
  }, [navigationReady, pendingRecoveryToken]);

  useEffect(() => {
    const unsubscribe = subscribeToPushNotifications({
      onReceive: () => {
        void hydrateNotificationsForSignedInUser();
      },
      onResponse: (payload) => {
        void hydrateNotificationsForSignedInUser();
        setPendingPushPayload(payload ?? null);
      },
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    let lastState: string = AppState.currentState ?? 'unknown';
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (lastState === 'active' && nextState.match(/inactive|background/)) {
        void touchStoredSessionActivity();
      }
      if (lastState.match(/inactive|background/) && nextState === 'active') {
        void (async () => {
          const sessionStillValid = await useAuthStore.getState().handleAppActivated();
          if (sessionStillValid) {
            await hydrateNotificationsForSignedInUser();
          }
        })();
      }
      lastState = nextState;
    });
    return () => subscription.remove();
  }, []);

  useEffect(() => {
    if (userRole !== 'provider' && userRole !== 'customer') {
      return;
    }

    let active = true;
    const register = () => registerForPushNotificationsAsync(
      () => active && useAuthStore.getState().user?.id === userId
    );
    clearRegisteredPushToken();
    void register();
    const unsubscribeToken = subscribeToPushTokenChanges(() => { void register(); });
    const appStateListener = AppState.addEventListener('change', (state) => {
      // Re-check permissions after returning from Android settings and refresh the token.
      if (state === 'active') void register();
    });

    const poll = setInterval(() => {
      if (!hasRegisteredPushToken()) {
        void register();
      }
      void pollNotificationsForSignedInUser();
    }, 20_000);

    return () => {
      active = false;
      clearInterval(poll);
      unsubscribeToken();
      appStateListener.remove();
    };
  }, [userRole, userId]);

  useEffect(() => {
    if (!navigationReady || !navigationRef.isReady() || pendingPushPayload === undefined) {
      return;
    }

    const handled = navigateFromPushPayload(pendingPushPayload);
    if (handled) {
      setPendingPushPayload(undefined);
      clearLastPushNotificationResponse();
    }
  }, [navigationReady, pendingPushPayload, userId, userRole]);

  useEffect(() => {
    // Keep system UI (keyboard, alerts, date pickers) in step with the in-app theme
    // rather than the device setting; app.config uses userInterfaceStyle 'automatic'.
    if (typeof Appearance.setColorScheme === 'function') {
      Appearance.setColorScheme(themeMode);
    }
  }, [themeMode]);

  const themeColors = useMemo(() => getThemeColors(themeMode), [themeMode]);

  if (!isBootstrapped) {
    return (
      <GestureHandlerRootView style={[styles.root, { backgroundColor: themeColors.bg }]}>
        <SafeAreaProvider>
          <View style={[styles.root, contentColumn]}>
            <View style={styles.loadingState}>
              <ActivityIndicator size="small" color={themeColors.gold} />
            </View>
          </View>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    );
  }

  return (
    <GestureHandlerRootView style={[styles.root, { backgroundColor: themeColors.bg }]}>
      <SafeAreaProvider>
        {/* Wide screens (tablets, foldables, landscape) get a centred column instead of a
            stretched phone layout. Safe-area insets still come from the real device. */}
        <View style={[styles.root, contentColumn]}>
          <NavigationContainer
            ref={navigationRef}
            onReady={() => setNavigationReady(true)}
          >
            <StatusBar style={themeMode === 'dark' ? 'light' : 'dark'} />
            <RootNavigator />
          </NavigationContainer>
        </View>
      </SafeAreaProvider>
    </GestureHandlerRootView>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
  },
  loadingState: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
});
