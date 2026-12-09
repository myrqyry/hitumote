import { createLogger } from './logger';

const log = createLogger('fetch');

export const DEFAULT_FETCH_TIMEOUT_MS = 10000;

const RETRY_BASE_DELAY_MS = 300;
const RETRY_MAX_DELAY_MS = 5000;

function retryDelayMs(attempt: number): number {
  const capped = Math.min(RETRY_BASE_DELAY_MS * 2 ** attempt, RETRY_MAX_DELAY_MS);
  return capped * (0.75 + Math.random() * 0.5);
}

async function sleep(ms: number): Promise<void> {
  await new Promise((r) => setTimeout(r, ms));
}

export async function fetchWithTimeout(
  url: string,
  timeoutMs: number = DEFAULT_FETCH_TIMEOUT_MS,
  signal?: AbortSignal,
  retries: number = 0
): Promise<Response> {
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const controller = new AbortController();
      const onAbort = () => controller.abort(signal?.reason);

      if (signal) {
        if (signal.aborted) {
          onAbort();
        } else {
          signal.addEventListener('abort', onAbort, { once: true });
        }
      }

      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        return await fetch(url, { signal: controller.signal });
      } finally {
        clearTimeout(timer);
        if (signal) {
          signal.removeEventListener('abort', onAbort);
        }
      }
    } catch (err) {
      if (attempt < retries) {
        log.warn(`fetchWithTimeout attempt ${attempt + 1}/${retries + 1} failed for ${url}, retrying...`, err);
        await sleep(retryDelayMs(attempt));
      } else {
        throw err;
      }
    }
  }
  throw new Error('Unreachable');
}

export async function fetchJson<T>(
  url: string,
  timeoutMs?: number,
  retries: number = 0
): Promise<T> {
  const response = timeoutMs !== undefined || retries > 0
    ? await fetchWithTimeout(url, timeoutMs, undefined, retries)
    : await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed (${response.status}): ${url}`);
  }
  return response.json() as Promise<T>;
}

export async function fetchBlob(
  url: string,
  timeoutMs?: number,
  retries: number = 2
): Promise<Blob> {
  const response = timeoutMs !== undefined || retries > 0
    ? await fetchWithTimeout(url, timeoutMs, undefined, retries)
    : await fetch(url);
  if (!response.ok) {
    throw new Error(`Request failed (${response.status}): ${url}`);
  }
  return response.blob();
}
