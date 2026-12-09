import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchBlob, fetchJson, fetchWithTimeout, DEFAULT_FETCH_TIMEOUT_MS } from '../utils/fetchUtils';

const ok = (body: unknown): Response =>
  ({ ok: true, status: 200, json: async () => body, blob: async () => new Blob(['x']) }) as Response;
const fail = (status: number): Response =>
  ({ ok: false, status }) as Response;

const fetchMock = vi.fn();

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function runWithTimers(run: () => Promise<void>): Promise<void> {
  const promise = run();
  promise.catch(() => undefined);
  await vi.advanceTimersByTimeAsync(30000);
  await promise;
}

describe('fetchWithTimeout', () => {
  it('retries on failure and succeeds on a later attempt', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(ok({}));

    await runWithTimers(async () => {
      const response = await fetchWithTimeout('https://x.test', DEFAULT_FETCH_TIMEOUT_MS, undefined, 2);
      expect(response).toBeDefined();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws when all retries are exhausted', async () => {
    fetchMock.mockRejectedValue(new Error('network'));

    await expect(
      runWithTimers(async () => {
        await fetchWithTimeout('https://x.test', DEFAULT_FETCH_TIMEOUT_MS, undefined, 1);
      })
    ).rejects.toThrow('network');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('fetchJson', () => {
  it('resolves parsed json on success', async () => {
    fetchMock.mockResolvedValueOnce(ok({ hello: 'world' }));

    await expect(fetchJson<{ hello: string }>('https://x.test')).resolves.toEqual({ hello: 'world' });
  });

  it('retries transient failures when retries are passed', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(ok([1]));

    await runWithTimers(async () => {
      await expect(fetchJson<number[]>('https://x.test', undefined, 2)).resolves.toEqual([1]);
    });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws on non-ok response', async () => {
    fetchMock.mockResolvedValue(fail(404));

    await expect(fetchJson('https://x.test')).rejects.toThrow('Request failed (404)');
  });
});

describe('fetchBlob', () => {
  it('retries transient failures and returns the blob', async () => {
    fetchMock.mockRejectedValueOnce(new Error('network')).mockResolvedValueOnce(ok(null));

    let blob: Blob | undefined;
    await runWithTimers(async () => {
      blob = await fetchBlob('https://x.test');
    });
    expect(blob).toBeInstanceOf(Blob);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws on non-ok response', async () => {
    fetchMock.mockResolvedValue(fail(500));

    await expect(fetchBlob('https://x.test')).rejects.toThrow('Request failed (500)');
  });
});