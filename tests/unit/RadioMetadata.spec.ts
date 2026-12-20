import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchRadioMetadata, parseRadioMetadata } from '../../src/features/radio/services/radio-metadata';

const reading = () => ({
  station: 'Rayan FM', online: true, currentSong: 'Current programme', currentListeners: null,
  bitrateKbps: 128, format: 'audio/aacp', sampleRateHz: 44100, coverArt: null, trackHistory: ['Earlier programme'],
  updatedAt: new Date().toISOString(), stale: false, historyUpdatedAt: new Date().toISOString(), historyStale: false,
});
const metadataUrl = 'https://admin.rayanfm.net/api/radio/metadata';
const statusUrl = 'https://admin.rayanfm.net/api/radio/status';
const statusReading = (currentListeners: number | null = null) => ({
  station: 'Rayan FM', online: true, currentSong: 'Current programme', currentListeners,
  activeSource: 'autodj', updatedAt: new Date().toISOString(), stale: false,
});
const jsonResponse = (value: unknown) => new Response(JSON.stringify(value), {
  headers: { 'Content-Type': 'application/json' },
});
afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

describe('normalized public radio metadata', () => {
  it('preserves hidden counts and real zero, independently expires history, and filters unsafe artwork', () => {
    expect(parseRadioMetadata(reading())).toMatchObject({ currentListeners: null, coverArt: '', bitrateKbps: 128 });
    const data = { ...reading(), currentListeners: 0, coverArt: 'https://user:secret@broadcast.shoutstream.co.uk/cover.png',
      historyUpdatedAt: new Date(Date.now() - 60001).toISOString() };
    expect(parseRadioMetadata(data)).toMatchObject({ currentListeners: 0, coverArt: '', historyStale: true, stale: false });
    expect(parseRadioMetadata({ ...reading(), updatedAt: new Date(Date.now() - 120001).toISOString() }).stale).toBe(true);
  });

  it('rejects private fields, invalid technical values, oversized history and invalid observation times', () => {
    for (const change of [
      { providerPassword: 'private' }, { station: 'Another station' }, { currentListeners: -1 },
      { sampleRateHz: '44100' }, { bitrateKbps: 1.5 }, { trackHistory: Array(11).fill('Track') },
      { trackHistory: ['x'.repeat(1001)] }, { historyUpdatedAt: null },
      { historyUpdatedAt: '2026-02-31T00:00:00.000Z' }, { updatedAt: new Date(Date.now() + 31000).toISOString() },
    ]) expect(() => parseRadioMetadata({ ...reading(), ...change })).toThrow('invalid_radio_metadata');
  });

  it('cancels an oversized stream body instead of buffering it', async () => {
    const cancel = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new Uint8Array(65537)); }, cancel,
    }))));
    await expect(fetchRadioMetadata(undefined, 'https://admin.rayanfm.net/api/radio/metadata')).rejects.toThrow('radio_metadata_too_large');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('aborts a body that stops arriving and rejects its obsolete partial result', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(new ReadableStream({
      start(controller) { controller.enqueue(new TextEncoder().encode('{')); }, cancel,
    }))));
    const request = fetchRadioMetadata(undefined, 'https://admin.rayanfm.net/api/radio/metadata');
    const rejected = expect(request).rejects.toThrow('radio_metadata_aborted');
    await vi.advanceTimersByTimeAsync(10000);
    await rejected;
    expect(cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([404, 501, 'cors'] as const)('uses public status when the metadata route is unavailable (%s)', async failure => {
    const approvedStatus = statusReading(72);
    const fetcher = vi.fn().mockImplementationOnce(async () => {
      if (failure === 'cors') throw new TypeError('Failed to fetch');
      return new Response('not_found', { status: failure });
    }).mockResolvedValueOnce(jsonResponse(approvedStatus));
    vi.stubGlobal('fetch', fetcher);

    const result = await fetchRadioMetadata(undefined, metadataUrl);

    expect(result).toEqual({
      station: 'Rayan FM', online: true, currentSong: approvedStatus.currentSong,
      currentListeners: 72, updatedAt: approvedStatus.updatedAt, stale: false,
      coverArt: '', bitrateKbps: null, format: null, sampleRateHz: null,
      trackHistory: [], historyUpdatedAt: null, historyStale: true,
    });
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([metadataUrl, statusUrl]);
    const firstOptions = fetcher.mock.calls[0][1];
    expect(firstOptions).toMatchObject({ method: 'GET', credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' } });
    expect(fetcher.mock.calls[1][1].signal).toBe(firstOptions.signal);
  });

  it.each([null, 0])('retains the public visibility and zero-count policy in compatibility reads (%s)', async count => {
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(jsonResponse(statusReading(count))));
    expect((await fetchRadioMetadata(undefined, metadataUrl)).currentListeners).toBe(count);
  });

  it('resolves a canonical relative metadata URL against the browser origin', async () => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(jsonResponse(statusReading()));
    vi.stubGlobal('fetch', fetcher);
    await fetchRadioMetadata(undefined, '/api/radio/metadata');
    expect(fetcher.mock.calls[1][0]).toBe(`${window.location.origin}/api/radio/status`);
  });

  it.each([
    'https://custom.example/metadata',
    'https://admin.rayanfm.net/api/radio/metadata/',
    'https://admin.rayanfm.net/api/radio/metadata?source=public',
    'https://admin.rayanfm.net/api/radio/metadata?',
    'https://admin.rayanfm.net/api/radio/metadata#status',
    'https://admin.rayanfm.net/api/radio/metadata#',
    'https://user:secret@admin.rayanfm.net/api/radio/metadata',
    'https://@admin.rayanfm.net/api/radio/metadata',
    'https://admin.rayanfm.net\\api\\radio\\metadata',
    'https://admin.\nrayanfm.net/api/radio/metadata',
    'ftp://admin.rayanfm.net/api/radio/metadata',
  ])('does not change endpoints for custom or noncanonical metadata URLs: %s', async endpoint => {
    const fetcher = vi.fn().mockRejectedValue(new TypeError('Failed to fetch'));
    vi.stubGlobal('fetch', fetcher);
    await expect(fetchRadioMetadata(undefined, endpoint)).rejects.toThrow('Failed to fetch');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it.each([401, 403, 500, 503])('does not bypass an explicit metadata error (%s)', async status => {
    const fetcher = vi.fn().mockResolvedValue(new Response(null, { status }));
    vi.stubGlobal('fetch', fetcher);
    await expect(fetchRadioMetadata(undefined, metadataUrl)).rejects.toThrow('radio_metadata_unavailable');
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it.each([
    () => jsonResponse({ ...reading(), privateField: 'not-public' }),
    () => new Response('{'),
    () => new Response(new ReadableStream({ start(controller) { controller.error(new TypeError('body failed')); } })),
  ])('does not substitute public status for an invalid metadata response', async response => {
    const fetcher = vi.fn().mockResolvedValue(response());
    vi.stubGlobal('fetch', fetcher);
    await expect(fetchRadioMetadata(undefined, metadataUrl)).rejects.toThrow();
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it.each([
    { ...statusReading(), providerPassword: 'private' },
    { ...statusReading(), currentListeners: -1 },
    { ...statusReading(), station: 'Another station' },
    { currentlisteners: 800, streamstatus: 1 },
  ])('rejects invalid and private data from the public status route', async invalidStatus => {
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(jsonResponse(invalidStatus));
    vi.stubGlobal('fetch', fetcher);
    await expect(fetchRadioMetadata(undefined, metadataUrl)).rejects.toThrow('invalid_radio_status');
    expect(fetcher).toHaveBeenCalledTimes(2);
  });

  it('keeps the response-size limit on public status compatibility reads', async () => {
    const cancel = vi.fn();
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockResolvedValueOnce(new Response(new ReadableStream({
        start(controller) { controller.enqueue(new Uint8Array(65537)); }, cancel,
      }))));
    await expect(fetchRadioMetadata(undefined, metadataUrl)).rejects.toThrow('radio_metadata_too_large');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('uses one overall deadline when public status starts after a slow metadata failure', async () => {
    vi.useFakeTimers();
    const cancel = vi.fn();
    const fetcher = vi.fn()
      .mockImplementationOnce(() => new Promise<Response>(resolve => {
        setTimeout(() => resolve(new Response(null, { status: 404 })), 9000);
      }))
      .mockResolvedValueOnce(new Response(new ReadableStream({
        start(controller) { controller.enqueue(new TextEncoder().encode('{')); }, cancel,
      })));
    vi.stubGlobal('fetch', fetcher);
    const request = fetchRadioMetadata(undefined, metadataUrl);
    const rejected = expect(request).rejects.toThrow('radio_metadata_aborted');
    await vi.advanceTimersByTimeAsync(9000);
    expect(fetcher.mock.calls.map(call => call[0])).toEqual([metadataUrl, statusUrl]);
    await vi.advanceTimersByTimeAsync(1000);
    await rejected;
    expect(cancel).toHaveBeenCalledOnce();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('aborts a public-status body when the caller cancels the metadata request', async () => {
    const caller = new AbortController();
    let started!: () => void;
    const fallbackStarted = new Promise<void>(resolve => { started = resolve; });
    const cancel = vi.fn();
    const fetcher = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 404 }))
      .mockImplementationOnce(async () => new Response(new ReadableStream({
        start(controller) { controller.enqueue(new TextEncoder().encode('{')); }, pull() { started(); }, cancel,
      })));
    vi.stubGlobal('fetch', fetcher);
    const request = fetchRadioMetadata(caller.signal, metadataUrl);
    const rejected = expect(request).rejects.toThrow('radio_metadata_aborted');
    await fallbackStarted;
    caller.abort();
    await rejected;
    expect(fetcher.mock.calls[1][1].signal.aborted).toBe(true);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('does not retry an aborted fetch even if the browser reports it as TypeError', async () => {
    const caller = new AbortController();
    const fetcher = vi.fn(async () => {
      caller.abort();
      throw new TypeError('Failed to fetch');
    });
    vi.stubGlobal('fetch', fetcher);
    await expect(fetchRadioMetadata(caller.signal, metadataUrl)).rejects.toThrow('Failed to fetch');
    expect(fetcher).toHaveBeenCalledOnce();
  });
});
