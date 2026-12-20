import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchRadioMetadata, parseRadioMetadata } from '../../src/features/radio/services/radio-metadata';

const reading = () => ({
  station: 'Rayan FM', online: true, currentSong: 'Current programme', currentListeners: null,
  bitrateKbps: 128, format: 'audio/aacp', sampleRateHz: 44100, coverArt: null, trackHistory: ['Earlier programme'],
  updatedAt: new Date().toISOString(), stale: false, historyUpdatedAt: new Date().toISOString(), historyStale: false,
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
});
