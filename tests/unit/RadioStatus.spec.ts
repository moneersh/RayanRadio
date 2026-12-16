import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { fetchRadioStatus, installRadioStatusPolling, parseRadioStatus, RADIO_STATUS_ORIGIN, resolveRadioStatusOrigin, type PublicRadioStatus } from '../../src/features/radio/services/radio-status';

const data = (change: Partial<PublicRadioStatus> = {}): PublicRadioStatus => ({
  station: 'Rayan FM', online: true, currentListeners: 12, currentSong: 'A radio program', activeSource: null, updatedAt: new Date().toISOString(), stale: false, ...change,
});

beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('public radio status', () => {
  it('preserves unknown counts and zero distinctly, and distrusts expired snapshots', () => {
    expect(parseRadioStatus(data({ currentListeners: null })).currentListeners).toBeNull();
    expect(parseRadioStatus(data({ currentListeners: 0 })).currentListeners).toBe(0);
    expect(parseRadioStatus(data({ activeSource: 'autodj' })).activeSource).toBe('autodj');
    expect(parseRadioStatus(data({ activeSource: 'live-dj' })).activeSource).toBe('live-dj');
    expect(parseRadioStatus(data({ activeSource: null })).activeSource).toBeNull();
    expect(parseRadioStatus({ ...data(), activeSource: 'unverified-source' }).activeSource).toBeNull();
    expect(parseRadioStatus(data({ updatedAt: new Date(Date.now() - 120001).toISOString() })).stale).toBe(true);
    expect(parseRadioStatus(data({ stale: true })).stale).toBe(true);
    expect(parseRadioStatus(data({ currentSong: 'a'.repeat(1000) })).currentSong).toHaveLength(1000);
  });

  it('rejects a different station, private provider fields, invalid counts and impossible timestamps', () => {
    for (const value of [
      { ...data(), station: 'Another station' },
      { ...data(), providerStation: 'Untrusted name' },
      { ...data(), currentListeners: '12' },
      { ...data(), currentListeners: -1 },
      { ...data(), currentListeners: 1.2 },
      { ...data(), currentSong: 'a'.repeat(1001) },
      { ...data(), updatedAt: 'not-a-date' },
      { ...data(), updatedAt: '2026-02-31T00:00:00.000Z' },
      { ...data(), updatedAt: new Date(Date.now() + 30001).toISOString() },
    ]) expect(() => parseRadioStatus(value)).toThrow('invalid_radio_status');
  });

  it('accepts only public HTTPS origins or an explicit loopback development origin', () => {
    expect(resolveRadioStatusOrigin(undefined)).toBe(RADIO_STATUS_ORIGIN);
    expect(resolveRadioStatusOrigin('', true)).toBe('');
    expect(resolveRadioStatusOrigin('https://admin.example.com/')).toBe('https://admin.example.com');
    expect(resolveRadioStatusOrigin('http://127.0.0.1:8789', true)).toBe('http://127.0.0.1:8789');
    for (const value of ['javascript:alert(1)', 'http://admin.example.com', 'https://user:secret@admin.example.com', 'https://admin.example.com/api/radio/status', 'https://admin.example.com?secret=value']) {
      expect(resolveRadioStatusOrigin(value)).toBeNull();
    }
  });

  it('requests only the public endpoint without credentials and aborts a stalled request after five seconds', async () => {
    vi.stubEnv('VITE_RADIO_API_BASE_URL', 'https://admin.rayanfm.net');
    let signal: AbortSignal | null | undefined;
    const fetch = vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
      signal = init?.signal;
      signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    }));
    vi.stubGlobal('fetch', fetch);
    const result = fetchRadioStatus();
    const rejected = expect(result).rejects.toThrow('aborted');
    expect(fetch).toHaveBeenCalledWith('https://admin.rayanfm.net/api/radio/status', expect.objectContaining({ method: 'GET', credentials: 'omit', cache: 'no-store' }));
    await vi.advanceTimersByTimeAsync(5000);
    await rejected;
    expect(signal?.aborted).toBe(true);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('uses the local public API proxy for a News development page without changing the production origin', async () => {
    const fetcher = vi.fn().mockResolvedValue(new Response(JSON.stringify(data()), { status: 200 }));
    vi.stubGlobal('fetch', fetcher);
    await fetchRadioStatus(undefined, { baseUrl: 'http://localhost:3000', development: true });
    expect(fetcher).toHaveBeenCalledWith('http://localhost:3000/api/radio/status', expect.objectContaining({ credentials: 'omit', cache: 'no-store' }));
    await expect(fetchRadioStatus(undefined, { baseUrl: 'http://untrusted.example', development: true })).rejects.toThrow('invalid_radio_configuration');
    expect(fetcher).toHaveBeenCalledOnce();
    expect(resolveRadioStatusOrigin(undefined)).toBe(RADIO_STATUS_ORIGIN);
  });

  it('rejects a late noncooperative response and clears its deadline when the caller aborts', async () => {
    let finish!: (response: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { finish = resolve; })));
    const controller = new AbortController();
    const result = fetchRadioStatus(controller.signal);
    const rejected = expect(result).rejects.toThrow('radio_status_aborted');
    controller.abort();
    expect(vi.getTimerCount()).toBe(0);
    finish(new Response(JSON.stringify(data()), { status: 200 }));
    await rejected;
  });

  it('polls every thirty seconds while visible, aborts when hidden, and ignores late results after resuming or cleanup', async () => {
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const pending: { signal: AbortSignal; finish: (status: PublicRadioStatus) => void }[] = [];
    const request = vi.fn((signal: AbortSignal) => new Promise<PublicRadioStatus>(finish => { pending.push({ signal, finish }); }));
    const update = vi.fn();
    const stop = installRadioStatusPolling(update, request);
    expect(request).not.toHaveBeenCalled();
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledOnce();
    pending[0].finish(data());
    await vi.advanceTimersByTimeAsync(0);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ currentListeners: 12 }));
    await vi.advanceTimersByTimeAsync(29999);
    expect(request).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    expect(request).toHaveBeenCalledTimes(2);
    visibility.mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(pending[1].signal.aborted).toBe(true);
    expect(update).toHaveBeenLastCalledWith(null);
    pending[1].finish(data({ currentListeners: 99 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(update).toHaveBeenLastCalledWith(null);
    await vi.advanceTimersByTimeAsync(90000);
    expect(request).toHaveBeenCalledTimes(2);
    visibility.mockReturnValue('visible');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(3);
    stop();
    expect(pending[2].signal.aborted).toBe(true);
    pending[2].finish(data({ currentListeners: 42 }));
    await vi.advanceTimersByTimeAsync(0);
    document.dispatchEvent(new Event('visibilitychange'));
    expect(request).toHaveBeenCalledTimes(3);
    expect(update).toHaveBeenLastCalledWith(null);
    expect(vi.getTimerCount()).toBe(0);
  });

  it('marks a failed request unavailable and retries on the normal interval', async () => {
    const update = vi.fn();
    const request = vi.fn().mockRejectedValueOnce(new Error('unavailable')).mockResolvedValueOnce(data({ currentListeners: 0 }));
    const stop = installRadioStatusPolling(update, request);
    await vi.advanceTimersByTimeAsync(0);
    expect(update).toHaveBeenLastCalledWith(null);
    await vi.advanceTimersByTimeAsync(30000);
    expect(update).toHaveBeenLastCalledWith(expect.objectContaining({ currentListeners: 0 }));
    stop();
    expect(vi.getTimerCount()).toBe(0);
  });
});
