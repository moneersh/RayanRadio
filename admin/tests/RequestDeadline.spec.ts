import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../src/api';
import { mutationIsUnconfirmed, requestWithDeadline } from '../src/requestDeadline';

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

describe('bounded CMS requests', () => {
  it('stops a stalled mutation once, aborts its browser request and never replays it', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_input: string, _options: RequestInit = {}) => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetchMock);
    const result = requestWithDeadline('/api/admin/chairman-message', { method: 'PUT', body: '{}' }, 100);
    const outcome = expect(result).rejects.toMatchObject({ status: 0, code: 'request_timed_out' });
    await vi.advanceTimersByTimeAsync(100); await outcome;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('also bounds stalled JSON parsing after the server has sent successful headers', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      status: 200, ok: true, headers: new Headers({ 'Content-Type': 'application/json' }),
      json: () => new Promise(() => {}),
    });
    vi.stubGlobal('fetch', fetchMock);
    const result = requestWithDeadline('/api/admin/staff', {}, 100);
    const outcome = expect(result).rejects.toMatchObject({ status: 0, code: 'request_timed_out' });
    await vi.advanceTimersByTimeAsync(100); await outcome;
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('cancels with the owning editor and releases deadline timers', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn((_input: string, _options: RequestInit = {}) => new Promise<Response>(() => {}));
    vi.stubGlobal('fetch', fetchMock);
    const controller = new AbortController();
    const result = requestWithDeadline('/api/admin/staff', { method: 'POST', signal: controller.signal }, 1000);
    const outcome = expect(result).rejects.toMatchObject({ status: 0, code: 'request_cancelled' });
    controller.abort(); await outcome;
    expect(fetchMock.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
    await expect(requestWithDeadline('/api/admin/staff', { signal: controller.signal })).rejects.toMatchObject({ code: 'request_cancelled' });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('retains ordinary JSON responses and identifies only potentially applied mutation failures', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response('{"revision":3}', { headers: { 'Content-Type': 'application/json' } })));
    expect(await requestWithDeadline('/api/admin/chairman-message')).toEqual({ revision: 3 });
    expect(vi.getTimerCount()).toBe(0);
    for (const error of [new ApiError(0, 'request_timed_out'), new ApiError(503, 'unavailable'), new ApiError(200, 'unexpected_response')]) expect(mutationIsUnconfirmed(error)).toBe(true);
    for (const error of [new ApiError(400, 'invalid_fields'), new ApiError(409, 'revision_conflict'), new ApiError(429, 'rate_limited'), new ApiError(503, 'translation_unavailable'), Error('photo preparation failed')]) expect(mutationIsUnconfirmed(error)).toBe(false);
  });
});
