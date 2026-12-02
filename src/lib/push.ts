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
export const hasRegisteredPushToken = () => registeredPushToken !== null;
export const getRegisteredPushToken = () => registeredPushToken;
export const clearRegisteredPushToken = () => {
  registeredPushToken = null;
};


let registrationInFlight: Promise<string | null> | null = null;

const registerPushToken = async (isCurrentUser: () => boolean) => {
  try {
    if (Platform.OS === 'web' || isExpoGo || !isCurrentUser()) {
      console.warn('[Push] Skipping push registration: running inside Expo Go (remote push unsupported).');
      return null;
    }

    const Notifications = require('expo-notifications');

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
      console.warn('[Push] Notification permission was not granted:', finalStatus);
      return null;
    }

    const projectId = Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
    if (!projectId) {
      console.warn('[Push] Missing EAS project ID; cannot request Expo push token.');
      return null;
    }

    const { data: token } = await Notifications.getExpoPushTokenAsync({ projectId });

    if (!isCurrentUser()) return null;
    await authApi.registerPushToken({
      platform: Platform.OS === 'ios' ? 'ios' : 'android',
      token,
    });
    if (!isCurrentUser()) return null;
    registeredPushToken = token;
    console.log('[Push] Push token registered with backend.', { projectId });

    return token;
  } catch (error) {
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
