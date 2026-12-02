import { apiClient } from './client';
import { API_BASE_URLS } from '../config';
import { UserRole } from '../../types';
import { createApiClientError, getBackendUnavailableMessage, getDefaultRequestFailureMessage } from './client';
import { fetchWithApiBaseUrlFallback } from './baseUrl';
import { normalizeAvatarRecord } from '../media';
import { waitForBackendReady } from './backendReady';

export interface BackendUserProfile {
  id: string;
  email: string | null;
  name: string;
  phone: string;
  role: UserRole;
  status?: 'active' | 'disabled';
  avatar?: string | null;
  location?: string | null;
  createdAt?: string;
  updatedAt?: string;
}

export interface AuthSessionResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: BackendUserProfile | null;
}

export interface UpsertProfileInput {
  name: string;
  email?: string;
  phone: string;
  role: UserRole;
  location?: string;
  avatar?: string;
}

const requestAuth = async <T>(path: string, body?: unknown, timeoutMs = 12000) => {
  if (path === 'auth/login') await waitForBackendReady();
  const { response, resolvedBaseUrl, attemptedBaseUrls, errors: networkErrors } =
    await fetchWithApiBaseUrlFallback(path, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    }, timeoutMs);

  if (!response) {
    console.warn('[authApi] backend unreachable', {
      path,
      attemptedBaseUrls,
      networkErrors,
    });
    throw createApiClientError(
      getBackendUnavailableMessage(networkErrors.some((entry) => entry.includes('timed out'))),
      0,
      'BACKEND_UNREACHABLE',
      {
        attemptedBaseUrls,
        errors: networkErrors,
      }
    );
  }

  type Envelope = { success: boolean; data: T; error?: { code?: string; message?: string } };
  let payload: Envelope | null = null;
  try {
    payload = (await response.json()) as Envelope;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload?.success) {
    throw createApiClientError(
      payload?.error?.message ?? getDefaultRequestFailureMessage(response.status),
      response.status,
      payload?.error?.code,
      undefined
    );
  }

  return payload.data;
};

const requestAuthWithBearer = async <T>(path: string, accessToken: string, body?: unknown) => {
  const { response, resolvedBaseUrl, attemptedBaseUrls, errors: networkErrors } =
    await fetchWithApiBaseUrlFallback(
      path,
      {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${accessToken}`,
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      },
      4000
    );

  if (!response) {
    console.warn('[authApi] backend unreachable', {
      path,
      attemptedBaseUrls,
      networkErrors,
    });
    throw createApiClientError(
      getBackendUnavailableMessage(networkErrors.some((entry) => entry.includes('timed out'))),
      0,
      'BACKEND_UNREACHABLE',
      {
        attemptedBaseUrls,
        errors: networkErrors,
      }
    );
  }

  type Envelope = { success: boolean; data: T; error?: { code?: string; message?: string } };
  let payload: Envelope | null = null;
  try {
    payload = (await response.json()) as Envelope;
  } catch {
    payload = null;
  }

  if (!response.ok || !payload?.success) {
    throw createApiClientError(
      payload?.error?.message ?? getDefaultRequestFailureMessage(response.status),
      response.status,
      payload?.error?.code,
      undefined
    );
  }

  return payload.data;
};

export const authApi = {
  register: (payload: {
    email: string;
    password: string;
    fullName: string;
    phone?: string;
    role?: Exclude<UserRole, 'admin'>;
    location?: string;
  }) => requestAuth<AuthSessionResponse>('auth/register', payload),
  login: (payload: { email: string; password: string }) =>
    requestAuth<AuthSessionResponse>('auth/login', payload),
  refresh: (payload: { refreshToken: string }) =>
    requestAuth<Omit<AuthSessionResponse, 'user'>>('auth/refresh', payload),
  logout: () => apiClient.post<{ revoked: boolean }>('auth/logout'),
  /** Revokes the session; pass this device's push token so it stops receiving the user's pushes. */
  logoutWithAccessToken: (accessToken: string, pushToken?: string | null) =>
    requestAuthWithBearer<{ revoked: boolean }>(
      'auth/logout',
      accessToken,
      pushToken ? { pushToken } : undefined
    ),
  changePassword: (payload: { currentPassword: string; newPassword: string }) =>
    apiClient.post<{ updated: boolean }>('auth/change-password', payload),
  uploadAvatar: (payload: { dataUri: string }) =>
    apiClient.post<BackendUserProfile>('auth/avatar', payload).then(normalizeAvatarRecord),
  getMe: () =>
    apiClient
      .get<BackendUserProfile | null>('auth/me')
      .then((profile) => (profile ? normalizeAvatarRecord(profile) : null)),
  upsertProfile: (payload: UpsertProfileInput) =>
    apiClient.post<BackendUserProfile>('auth/profile', payload).then(normalizeAvatarRecord),
  registerPushToken: (payload: { platform: 'ios' | 'android'; token: string }) =>
    apiClient.post<{ registered: boolean }>('auth/push-token', payload),
  /** Request a password-reset email. Safe to call even if email is not registered. */
  forgotPassword: (payload: { email: string }) =>
    requestAuth<{ sent: boolean }>('auth/forgot-password', payload, 30000),
  /** Complete the reset: exchange OTP token + new password (used from deep link flow). */
  resetPassword: (payload: { token: string; newPassword: string }) =>
    requestAuth<{ reset: boolean }>('auth/reset-password', payload),
  deleteAccount: (payload: { password: string }) =>
    apiClient.post<{ deleted: boolean }>('auth/delete-account', payload),
};
