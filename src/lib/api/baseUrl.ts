import { API_BASE_URLS } from '../config';

/** Per-candidate timeout once a healthy base is known */
const DEFAULT_TIMEOUT_MS = 20000;
/** Short probe timeout while discovering which base URL works */
const PROBE_TIMEOUT_MS = 7000;
/** Fast fail when health probe recently failed (backend offline) */
const OFFLINE_TIMEOUT_MS = 10000;
const OFFLINE_RETRY_MS = 5_000;

let lastKnownGoodBaseUrl: string | null = API_BASE_URLS[0] ?? null;
let probingPromise: Promise<string | null> | null = null;
let discoveryDone = false;
let backendUnavailableUntil = 0;

const normalizePath = (path: string) => (path.startsWith('/') ? path.slice(1) : path);

const buildUrl = (baseUrl: string, path: string) => `${baseUrl}/${normalizePath(path)}`;

const withTimeout = async (url: string, init: RequestInit, timeoutMs: number): Promise<Response> => {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  const abortFromCaller = () => controller.abort();

  try {
    if (init.signal?.aborted) {
      controller.abort();
    } else {
      init.signal?.addEventListener('abort', abortFromCaller, { once: true });
    }

    timer = setTimeout(() => controller.abort(), timeoutMs);
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted && !init.signal?.aborted) {
      throw new Error(`Request timed out after ${timeoutMs}ms`);
    }
    throw error;
  } finally {
    if (timer) {
      clearTimeout(timer);
    }
    init.signal?.removeEventListener('abort', abortFromCaller);
  }
};

export const getApiBaseUrlCandidates = (): string[] => {
  if (!lastKnownGoodBaseUrl || !API_BASE_URLS.includes(lastKnownGoodBaseUrl)) {
    return [...API_BASE_URLS];
  }

  return [lastKnownGoodBaseUrl, ...API_BASE_URLS.filter((baseUrl) => baseUrl !== lastKnownGoodBaseUrl)];
};

export const markApiBaseUrlHealthy = (baseUrl: string): void => {
  if (API_BASE_URLS.includes(baseUrl)) {
    lastKnownGoodBaseUrl = baseUrl;
    backendUnavailableUntil = 0;
  }
};

const probeHealthyBaseUrl = async (): Promise<string | null> => {
  if (probingPromise) {
    return probingPromise;
  }

  probingPromise = (async () => {
    const candidates = [...API_BASE_URLS];
    if (candidates.length === 0) {
      return null;
    }

    if (lastKnownGoodBaseUrl && candidates.includes(lastKnownGoodBaseUrl)) {
      try {
        const response = await withTimeout(
          buildUrl(lastKnownGoodBaseUrl, 'health'),
          { method: 'GET', headers: { Accept: 'application/json' } },
          PROBE_TIMEOUT_MS
        );
        if (response.ok) return lastKnownGoodBaseUrl;
      } catch {
        // Fall through to parallel probe.
      }
    }

    return await new Promise<string | null>((resolve) => {
      let settled = false;
      let remaining = candidates.length;

      candidates.forEach((candidate) => {
        void withTimeout(
          buildUrl(candidate, 'health'),
          { method: 'GET', headers: { Accept: 'application/json' } },
          PROBE_TIMEOUT_MS
        )
          .then((response) => {
            if (!response.ok) throw new Error(`Health check returned HTTP ${response.status}`);
            if (!settled) {
              settled = true;
              markApiBaseUrlHealthy(candidate);
              resolve(candidate);
            }
          })
          .catch(() => {
            remaining -= 1;
            if (!settled && remaining === 0) {
              resolve(null);
            }
          });
      });
    });
  })().finally(() => {
    probingPromise = null;
  });

  return probingPromise;
};

export interface FetchWithFallbackResult {
  response: Response | null;
  resolvedBaseUrl: string | null;
  attemptedBaseUrls: string[];
  errors: string[];
}

export const fetchWithApiBaseUrlFallback = async (
  path: string,
  init: RequestInit,
  timeoutMs = DEFAULT_TIMEOUT_MS
): Promise<FetchWithFallbackResult> => {
  const errors: string[] = [];
  const canReplayRequest = ['GET', 'HEAD', 'OPTIONS'].includes((init.method ?? 'GET').toUpperCase());
  let backendRecentlyUnavailable = Date.now() < backendUnavailableUntil;

  // Probing only helps choose between several dev URLs. With a single URL (production, or
  // EXPO_PUBLIC_API_BASE_URL set) it is a wasted round trip before the first real request,
  // and on a cold server it stalls for the full probe timeout.
  if (API_BASE_URLS.length > 1 && (!discoveryDone || backendRecentlyUnavailable)) {
    discoveryDone = true;
    const probed = await probeHealthyBaseUrl();
    if (probed) {
      markApiBaseUrlHealthy(probed);
    }
    backendRecentlyUnavailable = false;
  }

  const attemptedBaseUrls = getApiBaseUrlCandidates();

  const effectiveTimeout = backendRecentlyUnavailable ? Math.max(timeoutMs, OFFLINE_TIMEOUT_MS) : timeoutMs;

  for (let index = 0; index < attemptedBaseUrls.length; index += 1) {
    // A lost response does not prove a write failed. Never automatically replay
    // bookings, payments, token refreshes, or other mutations on another host.
    if ((index > 0 && !canReplayRequest) || init.signal?.aborted) break;
    const candidateBaseUrl = attemptedBaseUrls[index];
    const candidateTimeout = index === 0 ? effectiveTimeout : PROBE_TIMEOUT_MS;
    try {
      const response = await withTimeout(buildUrl(candidateBaseUrl, path), init, candidateTimeout);
      if (response.status >= 500 && canReplayRequest && index < attemptedBaseUrls.length - 1) {
        errors.push(`${candidateBaseUrl}: HTTP ${response.status}`);
        continue;
      }
      markApiBaseUrlHealthy(candidateBaseUrl);

      return {
        response,
        resolvedBaseUrl: candidateBaseUrl,
        attemptedBaseUrls,
        errors,
      };
    } catch (error) {
      errors.push(`${candidateBaseUrl}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  discoveryDone = false;
  lastKnownGoodBaseUrl = null;
  backendUnavailableUntil = Date.now() + OFFLINE_RETRY_MS;

  return {
    response: null,
    resolvedBaseUrl: null,
    attemptedBaseUrls,
    errors,
  };
};
