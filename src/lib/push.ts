import { Platform } from 'react-native';
import Constants from 'expo-constants';
import { authApi } from './api/auth';
import type { Notification } from '../types';

// expoGoConfig can contain the embedded app.config in standalone builds too.
// Use runtime identity, rather than manifest availability, to detect Expo Go.
const isExpoGo =
  Constants.appOwnership === 'expo' ||
  Constants.executionEnvironment === 'storeClient';

if (!isExpoGo) {
  try {
    const Notifications = require('expo-notifications');
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
        shouldShowBanner: true,
        shouldShowList: true,
      }),
    });
  } catch (err) {
    console.warn('[Push] Failed to set notification handler:', err);
  }
}

export interface PushNotificationPayload {
  notificationId?: string;
  type?: Notification['type'];
  actionType?: Notification['actionType'];
  actionId?: string;
}

const readOptionalString = (value: unknown) =>
  typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined;

const parsePushNotificationPayload = (data: unknown): PushNotificationPayload | null => {
  if (!data || typeof data !== 'object') {
    return null;
  }

  const payload = data as Record<string, unknown>;
  const normalized: PushNotificationPayload = {
    notificationId: readOptionalString(payload.notificationId),
    type: readOptionalString(payload.type) as Notification['type'] | undefined,
    actionType: readOptionalString(payload.actionType) as Notification['actionType'] | undefined,
    actionId: readOptionalString(payload.actionId),
  };

  return normalized.notificationId || normalized.type || normalized.actionType || normalized.actionId
    ? normalized
    : null;
};

let registeredPushToken: string | null = null;
export type PushRegistrationStatus = {
  phase: 'idle' | 'permission' | 'token' | 'backend' | 'ready' | 'blocked' | 'error' | 'unsupported';
  message: string;
};
let registrationStatus: PushRegistrationStatus = { phase: 'idle', message: 'Device alerts have not connected yet.' };
const statusListeners = new Set<(status: PushRegistrationStatus) => void>();
const setRegistrationStatus = (phase: PushRegistrationStatus['phase'], message: string) => {
  registrationStatus = { phase, message };
  statusListeners.forEach((listener) => listener(registrationStatus));
};
export const getPushRegistrationStatus = () => registrationStatus;
export const subscribeToPushRegistrationStatus = (listener: (status: PushRegistrationStatus) => void) => {
  statusListeners.add(listener);
  return () => { statusListeners.delete(listener); };
};

const getTokenWithTimeout = async (request: Promise<{ data: string }>) => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      request,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Notification service did not respond. Check your connection and Google Play services, then retry.')), 20_000);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};
export const hasRegisteredPushToken = () => registeredPushToken !== null;
export const getRegisteredPushToken = () => registeredPushToken;
export const clearRegisteredPushToken = () => {
  registeredPushToken = null;
  setRegistrationStatus('idle', 'Device alerts have not connected yet.');
};


let registrationInFlight: Promise<string | null> | null = null;

const registerPushToken = async (isCurrentUser: () => boolean) => {
  try {
    if (!isCurrentUser()) return null;
    if (Platform.OS === 'web' || isExpoGo) {
      setRegistrationStatus('unsupported', 'Open the installed NLBB app to enable device alerts.');
      console.warn('[Push] Skipping push registration: running inside Expo Go (remote push unsupported).');
      return null;
    }

    const Notifications = require('expo-notifications');
    setRegistrationStatus('permission', 'Checking device notification permission…');

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('default', {
        name: 'NLBB alerts',
        importance: Notifications.AndroidImportance.MAX,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: '#B68C18',
      });
    }

    const permission = await Notifications.getPermissionsAsync();
    let finalStatus = permission.status;
    // Ask once on first use. A denied permission must not prompt every polling tick.
    if (permission.status === 'undetermined' && permission.canAskAgain !== false) {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      setRegistrationStatus('blocked', 'Notifications are blocked in device settings. Allow them for NLBB, then retry.');
      console.warn('[Push] Notification permission was not granted:', finalStatus);
      return null;
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) {
      setRegistrationStatus('error', 'Notification setup is missing from this app build. Please update NLBB.');
      console.warn('[Push] Missing EAS project ID; cannot request Expo push token.');
      return null;
    }

    setRegistrationStatus('token', 'Connecting to the notification service…');
    const { data: token } = await getTokenWithTimeout(Notifications.getExpoPushTokenAsync({ projectId }));

    if (!isCurrentUser()) return null;
    setRegistrationStatus('backend', 'Connecting device alerts to your account…');
    await authApi.registerPushToken({
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      token,
    });
    if (!isCurrentUser()) return null;
    registeredPushToken = token;
    setRegistrationStatus('ready', 'Device alerts are connected to your account.');
    console.log('[Push] Push token registered with backend.', { projectId });

    return token;
  } catch (error) {
    if (isCurrentUser()) {
      const stage = registrationStatus.phase === 'backend' ? 'Account connection' : 'Notification service';
      const detail = error instanceof Error ? error.message : 'Please retry.';
      // Never display a device token or credential in the status message.
      const safeDetail = detail.replace(/(?:ExponentPushToken|ExpoPushToken)\[[^\]]+\]|Bearer\s+\S+|AIza[\w-]+/g, '[redacted]').slice(0, 240);
      setRegistrationStatus('error', `${stage}: ${safeDetail}`);
    }
    // Push registration is best-effort; never block the app on it.
    console.warn('[Push] Push notification registration failed:', error);
    return null;
  }
};

export const registerForPushNotificationsAsync = (isCurrentUser: () => boolean = () => true) => {
  if (registrationInFlight) return registrationInFlight;
  registrationInFlight = registerPushToken(isCurrentUser).finally(() => {
    registrationInFlight = null;
  });
  return registrationInFlight;
};

export const clearLastPushNotificationResponse = () => {
  if (Platform.OS === 'web' || isExpoGo) return;
  try {
    require('expo-notifications').clearLastNotificationResponse();
  } catch (error) {
    console.warn('[Push] Could not clear the notification response:', error);
  }
};

export const subscribeToPushTokenChanges = (onChange: () => void) => {
  if (Platform.OS === 'web' || isExpoGo) return () => undefined;
  const subscription = require('expo-notifications').addPushTokenListener(() => {
    clearRegisteredPushToken();
    onChange();
  });
  return () => subscription.remove();
};

export const subscribeToPushNotifications = (handlers: {
  onReceive?: (payload: PushNotificationPayload | null) => void;
  onResponse?: (payload: PushNotificationPayload | null) => void;
}) => {
  if (Platform.OS === 'web' || isExpoGo) {
    return () => undefined;
  }

  try {
    const Notifications = require('expo-notifications');

    const notificationListener = Notifications.addNotificationReceivedListener((notification: any) => {
      handlers.onReceive?.(parsePushNotificationPayload(notification.request.content.data));
    });

    let lastResponseId: string | undefined;
    const handleResponse = (response: any) => {
      if (!response) return;
      const responseId = `${response.notification.request.identifier}:${response.actionIdentifier}`;
      if (lastResponseId === responseId) return;
      lastResponseId = responseId;
      handlers.onResponse?.(parsePushNotificationPayload(response.notification.request.content.data));
    };
    const responseListener = Notifications.addNotificationResponseReceivedListener(handleResponse);
    // A tap that launches a closed app can arrive before the listener is attached.
    handleResponse(Notifications.getLastNotificationResponse());

    return () => {
      notificationListener.remove();
      responseListener.remove();
    };
  } catch (error) {
    console.warn('[Push] Failed to attach notification listeners:', error);
    return () => undefined;
  }
};
