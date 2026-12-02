import { fetchWithApiBaseUrlFallback } from './baseUrl';

type ReadinessOptions = {
  request?: () => Promise<{ response: Response | null }>;
  sleep?: (milliseconds: number) => Promise<void>;
  now?: () => number;
  timeoutMs?: number;
};

// Wake a sleeping host with safe GETs before sending credentials. A failed or
// timed-out login itself is never replayed, since it may have created a session.
export const waitForBackendReady = async ({
  request = () => fetchWithApiBaseUrlFallback('health/ready', {
    method: 'GET', headers: { Accept: 'application/json' },
  }, 8_000),
  sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds)),
  now = Date.now,
  timeoutMs = 70_000,
}: ReadinessOptions = {}) => {
  const deadline = now() + timeoutMs;
  while (now() < deadline) {
    try {
      const { response } = await request();
      if (response?.ok) {
        const body = await response.json();
        if (body?.success === true && body?.data?.status === 'ready') return;
      }
    } catch {
      // Readiness can fail briefly during host startup or DNS recovery.
    }
    const remaining = deadline - now();
    if (remaining > 0) await sleep(Math.min(2_000, remaining));
  }
  throw new Error('The server is taking longer to connect. Please try again in a moment, or switch between Wi-Fi and mobile data.');
};
