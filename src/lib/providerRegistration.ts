import { authApi, type UpsertProfileInput } from './api/auth';
import { providerManagementApi, type ProviderRegistrationDetailsPayload } from './api/providerManagement';
import { safeStorage } from './safeStorage';

export type ProviderRegistration = {
  owner: UpsertProfileInput;
  business: ProviderRegistrationDetailsPayload;
};

const registrationKey = (userId: string) => `nlbb.provider-registration.${userId}`;
const onboardingKey = (userId: string) => `nlbb.provider-onboarding.${userId}`;
const pendingRegistrations = new Map<string, ProviderRegistration>();

export async function storeProviderRegistration(userId: string, registration: ProviderRegistration) {
  pendingRegistrations.set(userId, registration);
  await Promise.all([
    safeStorage.setItem(registrationKey(userId), JSON.stringify(registration)),
    safeStorage.setItem(onboardingKey(userId), 'true'),
  ]);
}

export const isProviderOnboardingPending = async (userId: string) =>
  (await safeStorage.getItem(onboardingKey(userId))) === 'true';

export const clearProviderOnboarding = (userId: string) => safeStorage.removeItem(onboardingKey(userId));

export async function getProviderRegistration(userId: string): Promise<ProviderRegistration | null> {
  const pending = pendingRegistrations.get(userId);
  if (pending) return pending;

  const stored = await safeStorage.getItem(registrationKey(userId));
  if (!stored) return null;

  try {
    return JSON.parse(stored) as ProviderRegistration;
  } catch {
    return null;
  }
}

export async function clearProviderRegistration(userId: string) {
  pendingRegistrations.delete(userId);
  await safeStorage.removeItem(registrationKey(userId));
}

export async function finishProviderRegistration(userId: string, registration: ProviderRegistration) {
  await authApi.upsertProfile(registration.owner);
  await providerManagementApi.saveMyRegistrationDetails(registration.business);
  await clearProviderRegistration(userId);
}
