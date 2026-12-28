import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPlayerDebug, type PlaybackSnapshot } from '../../src/features/radio/analytics/player-debug';
import type { PlayerDiagnosticEvent } from '../../src/features/radio/analytics/player-diagnostics';

let state: PlaybackSnapshot;
let events: PlayerDiagnosticEvent[];
let cleanups: (() => void)[];
let visible: DocumentVisibilityState;
let previewMarkers: HTMLMetaElement[];
const consoleInfo = vi.fn();
const consoleWarn = vi.fn();

function install(read = () => state, diagnostics = () => events, actions: { restart?: () => void | Promise<void> } = {}) {
  const cleanup = installPlayerDebug(read, diagnostics, actions);
  cleanups.push(cleanup);
  return cleanup;
}

function useAddress(href: string) {
  const host = { location: new URL(href), document: window.document } as unknown as Window;
  vi.stubGlobal('window', host);
  return host;
}

function markPreview(content = 'same-origin') {
  const marker = document.createElement('meta');
  marker.name = 'rayan-preview-api';
  marker.content = content;
  document.head.append(marker);
  previewMarkers.push(marker);
}

function tick(mediaAdvanceSeconds = 0, timestampAdvanceMs = 100) {
  state = {
    ...state,
    timestamp: state.timestamp + timestampAdvanceMs,
    currentTime: state.currentTime === null ? null : state.currentTime + mediaAdvanceSeconds,
  };
  // The supplied monotonic timestamp can jump independently to model a delayed
  // callback without synthesizing all the missed interval callbacks.
  vi.advanceTimersByTime(100);
}

function consoleEntries(event: string) {
  return [...consoleInfo.mock.calls, ...consoleWarn.mock.calls]
    .filter(([prefix, name]) => prefix === '[Rayan FM player]' && name === event)
    .map(([, , details]) => JSON.parse(details as string) as Record<string, unknown>);
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-27T00:00:00Z'));
  consoleInfo.mockReset();
  consoleWarn.mockReset();
  vi.spyOn(console, 'info').mockImplementation(consoleInfo);
  vi.spyOn(console, 'warn').mockImplementation(consoleWarn);
  window.history.replaceState({}, '', '/live/?radioDebug=1');
  visible = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
  state = {
    timestamp: 10, currentTime: 2, paused: false, ended: false, readyState: 4,
    networkState: 2, errorCode: null, bufferedRanges: [{ start: 0, end: 8 }],
    bufferedAhead: 6, muted: false, volume: 0.8, audioSessionState: null,
    audioSessionType: 'playback', audioSessionStateSupported: false,
    audioDecodedBytes: null, captureStreamSupported: false, visualizerAttached: false, nativeResumeCount: 0,
    visibility: 'visible', wantedPlaying: true, buffering: false, recovering: false,
    sourceIndex: 0, sourceCount: 2,
  };
  events = [{ timestamp: '2026-12-27T00:00:00.000Z', event: 'playback-started', level: 'info', details: { confirmedPlayback: true } }];
  cleanups = [];
  previewMarkers = [];
});

afterEach(() => {
  cleanups.forEach(cleanup => cleanup());
  previewMarkers.forEach(marker => marker.remove());
  vi.unstubAllGlobals();
  delete window.rayanRadioDebug;
  window.history.replaceState({}, '', '/');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('native player diagnostics activation and capture', () => {
  it('restarts only on an explicit command and preserves the captured evidence', async () => {
    const restart = vi.fn();
    install(() => state, () => events, { restart });
    for (let index = 0; index < 12; index++) tick(0.1);
    expect(restart).not.toHaveBeenCalled();
    const api = window.rayanRadioDebug!;
    const before = api.exportReport();
    const pending = api.restart();
    expect(restart).toHaveBeenCalledOnce();
    await pending;
    expect(api.getSamples()).toEqual(before.samples);
    expect(api.getEvents()).toEqual(before.events);
    expect(consoleEntries('restart-requested')).toMatchObject([{ snapshot: { currentTime: state.currentTime } }]);
  });

  it('does not let a disposed debug action restart an obsolete controller', async () => {
    const restart = vi.fn();
    const cleanup = install(() => state, () => events, { restart });
    const api = window.rayanRadioDebug!;
    cleanup();
    await api.restart();
    expect(restart).not.toHaveBeenCalled();
  });

  it('contains rejected or unavailable explicit restart actions', async () => {
    install();
    await expect(window.rayanRadioDebug!.restart()).resolves.toBeUndefined();
    expect(consoleEntries('restart-unavailable')).toHaveLength(1);
    install(() => state, () => events, { restart: () => Promise.reject(new Error('No user activation')) });
    await expect(window.rayanRadioDebug!.restart()).resolves.toBeUndefined();
    expect(consoleEntries('restart-request-failed')).toHaveLength(1);
    tick(0.1);
    expect(window.rayanRadioDebug!.getSamples()).toHaveLength(1);
  });

  it.each(['', '?radioDebug=0', '?radioDebug=true'])('does not install or sample without the exact opt-in (%s)', search => {
    window.history.replaceState({}, '', `/live/${search}`);
    const read = vi.fn(() => state);
    install(read);
    expect(window.rayanRadioDebug).toBeUndefined();
    vi.advanceTimersByTime(5000);
    expect(read).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
    expect(consoleInfo).not.toHaveBeenCalled();
    expect(consoleWarn).not.toHaveBeenCalled();
  });

  it.each([
    'http://localhost:4173/live/',
    'http://192.168.12.138:4174/en/live/',
    'http://10.0.0.5:1234/live/',
    'https://172.16.1.2/live/',
  ])('automatically captures a marked local preview at %s without a query flag', href => {
    useAddress(href);
    markPreview();
    install();
    tick(0.1);
    expect(window.rayanRadioDebug?.getSamples()).toHaveLength(1);
    expect(consoleEntries('debug-enabled')).toMatchObject([{ enabledBy: 'local-preview', consoleEnabled: false }]);
    expect(consoleEntries('metrics')).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('keeps automatic preview evidence in memory without logging metrics or clock warnings', () => {
    useAddress('http://192.168.12.138:4174/live/');
    markPreview();
    const restart = vi.fn();
    install(() => state, () => events, { restart });
    for (let index = 0; index < 40; index++) tick();
    const api = window.rayanRadioDebug!;
    const report = api.exportReport();
    expect(report.samples).toHaveLength(40);
    expect(report.samples.at(-1)).toMatchObject({ sampleIntervalMs: 100, clockRate: 0, clockStalledMs: 3900 });
    expect(report.events).toEqual(events);
    expect(consoleInfo).toHaveBeenCalledOnce();
    expect(consoleEntries('debug-enabled')).toMatchObject([{ enabledBy: 'local-preview', consoleEnabled: false }]);
    expect(consoleWarn).not.toHaveBeenCalled();
    expect(restart).not.toHaveBeenCalled();
  });

  it('enables console metrics on demand during automatic preview capture without adding a timer', () => {
    useAddress('http://192.168.12.138:4174/live/');
    markPreview();
    install();
    const api = window.rayanRadioDebug!;
    for (let index = 0; index < 5; index++) tick(0.1);
    expect(api.getSamples()).toHaveLength(5);
    expect(consoleEntries('metrics')).toHaveLength(0);
    api.startConsole();
    api.startConsole();
    for (let index = 0; index < 6; index++) tick(0.1);
    expect(api.getSamples()).toHaveLength(11);
    expect(consoleEntries('metrics')).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(1);
    api.stopConsole();
    for (let index = 0; index < 6; index++) tick(0.1);
    expect(api.getSamples()).toHaveLength(17);
    expect(consoleEntries('metrics')).toHaveLength(2);
  });

  it('retains explicit console logging on a marked local preview', () => {
    useAddress('http://192.168.12.138:4174/live/?radioDebug=1');
    markPreview();
    install();
    for (let index = 0; index < 6; index++) tick(0.1);
    expect(window.rayanRadioDebug!.getSamples()).toHaveLength(6);
    expect(consoleEntries('debug-enabled')).toMatchObject([{ enabledBy: 'query', consoleEnabled: true }]);
    expect(consoleEntries('metrics')).toHaveLength(2);
  });

  it.each([
    'https://rayanfm.net/en/live/',
    'http://8.8.8.8:4174/live/',
    'http://192.168.12.138.example:4174/live/',
    'file:///live/index.html',
  ])('does not infer local preview from a marker on %s', href => {
    useAddress(href);
    markPreview();
    const read = vi.fn(() => state);
    install(read);
    tick();
    expect(window.rayanRadioDebug).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
    expect(consoleInfo).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each(['0', 'true', '', '2'])('honors explicit radioDebug=%s as a local-preview opt-out', requested => {
    useAddress(`http://192.168.12.138:4174/live/?radioDebug=${requested}`);
    markPreview();
    const read = vi.fn(() => state);
    install(read);
    tick();
    expect(window.rayanRadioDebug).toBeUndefined();
    expect(read).not.toHaveBeenCalled();
    expect(consoleInfo).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([undefined, 'enabled'])('requires the exact preview marker on a LAN address (marker: %s)', content => {
    useAddress('http://192.168.12.138:4174/live/');
    if (content !== undefined) markPreview(content);
    install();
    expect(window.rayanRadioDebug).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('retains explicit query opt-in on the public website', () => {
    useAddress('https://rayanfm.net/en/live/?radioDebug=1');
    install();
    tick(0.1);
    expect(window.rayanRadioDebug?.getSamples()).toHaveLength(1);
    expect(consoleEntries('debug-enabled')).toMatchObject([{ enabledBy: 'query', consoleEnabled: true }]);
  });

  it('cleans up automatic preview capture and prevents its disposed API from restarting', () => {
    useAddress('http://192.168.12.138:4174/live/');
    markPreview();
    const cleanup = install();
    tick();
    const api = window.rayanRadioDebug!;
    cleanup();
    expect(window.rayanRadioDebug).toBeUndefined();
    expect(vi.getTimerCount()).toBe(0);
    api.startConsole();
    expect(vi.getTimerCount()).toBe(0);
    expect(api.getSamples()).toHaveLength(1);
  });

  it('preserves an unsupported decoded-byte counter as null', () => {
    install();
    tick(0.1);
    tick(0.1);
    const samples = window.rayanRadioDebug!.getSamples();
    expect(samples.every(sample => sample.audioDecodedBytes === null && sample.decodedBytesDelta === null)).toBe(true);
  });

  it('reports zero and advancing decoded-byte counts without treating zero as unsupported', () => {
    state = { ...state, audioDecodedBytes: 0, captureStreamSupported: true, visualizerAttached: true, nativeResumeCount: 2 };
    install();
    tick(0.1);
    tick(0.1);
    expect(window.rayanRadioDebug!.getSamples().at(-1)?.decodedBytesDelta).toBe(0);
    state = { ...state, audioDecodedBytes: 512 };
    tick(0.1);
    expect(window.rayanRadioDebug!.getSamples().at(-1)).toMatchObject({ audioDecodedBytes: 512, decodedBytesDelta: 512 });
    expect(window.rayanRadioDebug!.snapshot()).toMatchObject({ captureStreamSupported: true, visualizerAttached: true, nativeResumeCount: 2 });
  });

  it.each(['new-source', 'counter-regression'])('resets decoded-byte deltas after %s', change => {
    state = { ...state, audioDecodedBytes: 1000 };
    install();
    tick(0.1);
    state = change === 'new-source' ? { ...state, sourceIndex: 1, audioDecodedBytes: 1400 }
      : { ...state, audioDecodedBytes: 100 };
    tick(0.1);
    expect(window.rayanRadioDebug!.getSamples().at(-1)?.decodedBytesDelta).toBeNull();
    state = { ...state, audioDecodedBytes: state.audioDecodedBytes! + 200 };
    tick(0.1);
    expect(window.rayanRadioDebug!.getSamples().at(-1)?.decodedBytesDelta).toBe(200);
  });

  it('captures the provided detached-player snapshot, clock deltas and events without controlling media', () => {
    const read = vi.fn(() => state);
    install(read);
    vi.advanceTimersByTime(100);
    state = { ...state, timestamp: 110, currentTime: 2.1 };
    vi.advanceTimersByTime(100);
    const samples = window.rayanRadioDebug!.getSamples();
    expect(samples).toHaveLength(2);
    expect(samples[0].clockDelta).toBeNull();
    expect(samples[1].clockDelta).toBeCloseTo(0.1);
    expect(window.rayanRadioDebug?.snapshot()).toMatchObject({ currentTime: 2.1, bufferedAhead: 6, errorCode: null });
    expect(window.rayanRadioDebug?.getEvents()).toEqual(events);
    expect(document.querySelector('audio')).toBeNull();
  });

  it('samples only foreground listening intent and resets deltas across skipped periods', () => {
    install();
    vi.advanceTimersByTime(100);
    visible = 'hidden';
    state = { ...state, currentTime: 4 };
    vi.advanceTimersByTime(500);
    visible = 'visible';
    state = { ...state, wantedPlaying: false };
    vi.advanceTimersByTime(100);
    state = { ...state, wantedPlaying: true, currentTime: 7 };
    vi.advanceTimersByTime(100);
    expect(window.rayanRadioDebug?.getSamples().map(sample => sample.clockDelta)).toEqual([null, null]);
  });

  it('keeps a bounded three-minute history and includes stationary media-clock samples', () => {
    install();
    vi.advanceTimersByTime(100 * 1810);
    const samples = window.rayanRadioDebug!.getSamples();
    expect(samples).toHaveLength(1800);
    expect(samples.every(sample => sample.clockDelta === 0)).toBe(true);
  });

  it('captures every 100 milliseconds and logs metrics every 500 milliseconds', () => {
    install();
    expect(consoleEntries('debug-enabled')).toMatchObject([{ sampleIntervalMs: 100, consoleIntervalMs: 500 }]);
    vi.advanceTimersByTime(99);
    expect(window.rayanRadioDebug!.getSamples()).toHaveLength(0);
    vi.advanceTimersByTime(1);
    expect(window.rayanRadioDebug!.getSamples()).toHaveLength(1);
    expect(consoleEntries('metrics')).toHaveLength(1);
    for (let index = 0; index < 4; index++) tick(0.1);
    expect(window.rayanRadioDebug!.getSamples()).toHaveLength(5);
    expect(consoleEntries('metrics')).toHaveLength(1);
    tick(0.1);
    expect(window.rayanRadioDebug!.getSamples()).toHaveLength(6);
    expect(consoleEntries('metrics')).toHaveLength(2);
  });

  it('copies and freezes samples, nested ranges, events and export arrays without exposing extra snapshot fields', () => {
    const provider = { ...state, streamUrl: 'https://private.example/secret', title: 'Programme title' };
    install(() => provider);
    vi.advanceTimersByTime(100);
    const api = window.rayanRadioDebug!;
    const report = api.exportReport();
    expect(Object.isFrozen(report)).toBe(true);
    expect(Object.isFrozen(report.samples)).toBe(true);
    expect(Object.isFrozen(report.samples[0])).toBe(true);
    expect(Object.isFrozen(report.samples[0].bufferedRanges)).toBe(true);
    expect(Object.isFrozen(report.samples[0].bufferedRanges![0])).toBe(true);
    expect(Object.isFrozen(report.events[0].details)).toBe(true);
    expect(JSON.stringify(report)).not.toContain('private.example');
    expect(JSON.stringify(report)).not.toContain('Programme title');
    (provider.bufferedRanges![0] as { end: number }).end = 20;
    (events[0].details as Record<string, unknown>).confirmedPlayback = false;
    expect(report.samples[0].bufferedRanges![0].end).toBe(8);
    expect(report.events[0].details.confirmedPlayback).toBe(true);
    expect(api.getSamples()).not.toBe(report.samples);
    expect(api.getEvents()).not.toBe(report.events);
  });

  it('clears sample history and resets its next delta without mutating controller events', () => {
    install();
    vi.advanceTimersByTime(100);
    window.rayanRadioDebug!.clear();
    expect(window.rayanRadioDebug!.getSamples()).toEqual([]);
    expect(window.rayanRadioDebug!.getEvents()).toHaveLength(1);
    state.currentTime = 5;
    vi.advanceTimersByTime(100);
    expect(window.rayanRadioDebug!.getSamples()[0].clockDelta).toBeNull();
  });

  it('stops capture but retains the report until controller cleanup', () => {
    const cleanup = install();
    vi.advanceTimersByTime(100);
    const api = window.rayanRadioDebug!;
    api.stop();
    vi.advanceTimersByTime(5000);
    expect(api.getSamples()).toHaveLength(1);
    expect(window.rayanRadioDebug).toBe(api);
    expect(vi.getTimerCount()).toBe(0);
    cleanup();
    expect(window.rayanRadioDebug).toBeUndefined();
  });

  it('stops an obsolete registry and does not let stale cleanup remove its replacement', () => {
    const oldRead = vi.fn(() => state);
    const oldCleanup = install(oldRead);
    vi.advanceTimersByTime(100);
    const oldApi = window.rayanRadioDebug!;
    const nextRead = vi.fn(() => ({ ...state, sourceIndex: 1 }));
    install(nextRead);
    const nextApi = window.rayanRadioDebug!;
    oldCleanup();
    vi.advanceTimersByTime(200);
    expect(window.rayanRadioDebug).toBe(nextApi);
    expect(oldApi.getSamples()).toHaveLength(1);
    expect(oldRead).toHaveBeenCalledOnce();
    expect(nextApi.getSamples()).toHaveLength(2);
    expect(vi.getTimerCount()).toBe(1);
  });

  it('contains provider failures and resumes sampling after a snapshot getter recovers', () => {
    let failing = true;
    install(() => {
      if (failing) throw new Error('Native getter failed');
      return state;
    }, () => { throw new Error('Event getter failed'); });
    expect(window.rayanRadioDebug!.snapshot()).toBeNull();
    expect(window.rayanRadioDebug!.getEvents()).toEqual([]);
    expect(() => vi.advanceTimersByTime(500)).not.toThrow();
    expect(window.rayanRadioDebug!.getSamples()).toEqual([]);
    failing = false;
    vi.advanceTimersByTime(100);
    expect(window.rayanRadioDebug!.getSamples()).toHaveLength(1);
  });

  it('automatically logs labeled native metrics at most twice per second with a normal advancing clock', () => {
    install();
    expect(consoleEntries('debug-enabled')).toHaveLength(1);
    tick();
    for (let index = 0; index < 40; index++) tick(0.1);
    const metrics = consoleEntries('metrics');
    expect(metrics.length).toBeGreaterThanOrEqual(8);
    expect(metrics.length).toBeLessThanOrEqual(9);
    expect(metrics.at(-1)).toMatchObject({ readyState: 4, networkState: 2, bufferedAhead: 6 });
    expect(typeof metrics.at(-1)?.readyStateLabel).toBe('string');
    expect(typeof metrics.at(-1)?.networkStateLabel).toBe('string');
    const latest = window.rayanRadioDebug!.getSamples().at(-1)!;
    expect(latest.sampleIntervalMs).toBe(100);
    expect(latest.clockDelta).toBeCloseTo(0.1);
    expect(latest.clockRate).toBeCloseTo(1);
    expect(latest.clockStalledMs).toBe(0);
    expect(Number.isNaN(Date.parse(latest.wallTime))).toBe(false);
    expect(consoleEntries('clock-not-advancing')).toHaveLength(0);
  });

  it('warns once for a continuously stationary healthy clock and reports actual progress returning once', () => {
    install();
    tick();
    for (let index = 0; index < 40; index++) tick();
    const warnings = consoleEntries('clock-not-advancing');
    expect(warnings).toHaveLength(1);
    expect(warnings[0].clockStalledMs).toBeGreaterThanOrEqual(2000);
    tick(0.1);
    for (let index = 0; index < 10; index++) tick(0.1);
    expect(consoleEntries('clock-advanced')).toHaveLength(1);
    expect(consoleEntries('clock-not-advancing')).toHaveLength(1);
  });

  it.each([
    ['paused', { paused: true }],
    ['interrupted', { audioSessionState: 'interrupted' }],
    ['unready', { readyState: 2 }],
    ['buffering', { buffering: true }],
    ['recovering', { recovering: true }],
    ['failed', { errorCode: 2 }],
    ['ended', { ended: true }],
    ['without a media clock', { currentTime: null }],
  ] as const)('does not describe %s media as an unexplained clock stall', (_label, patch) => {
    state = { ...state, ...patch };
    install();
    for (let index = 0; index < 50; index++) tick();
    expect(consoleEntries('clock-not-advancing')).toHaveLength(0);
  });

  it.each([
    ['paused', { paused: true }],
    ['interrupted', { audioSessionState: 'interrupted' }],
    ['loading', { readyState: 2, buffering: true }],
  ] as const)('starts a fresh warning baseline after %s media becomes ready', (_label, patch) => {
    state = { ...state, ...patch };
    install();
    for (let index = 0; index < 50; index++) tick();
    state = { ...state, paused: false, audioSessionState: null, readyState: 4, buffering: false };
    tick();
    expect(window.rayanRadioDebug!.getSamples().at(-1)!.clockStalledMs).toBe(0);
    for (let index = 0; index < 17; index++) tick();
    expect(consoleEntries('clock-not-advancing')).toHaveLength(0);
  });

  it('resets clock measurements across background suspension instead of counting it as a stall', () => {
    install();
    tick();
    for (let index = 0; index < 15; index++) tick();
    visible = 'hidden';
    vi.advanceTimersByTime(10000);
    visible = 'visible';
    tick(0, 10000);
    const resumed = window.rayanRadioDebug!.getSamples().at(-1)!;
    expect(resumed.clockDelta).toBeNull();
    expect(resumed.clockRate).toBeNull();
    for (let index = 0; index < 10; index++) tick();
    expect(consoleEntries('clock-not-advancing')).toHaveLength(0);
  });

  it('resets derivatives after a long callback gap while preserving the observable interval', () => {
    install();
    tick();
    for (let index = 0; index < 15; index++) tick();
    tick(0, 10000);
    const delayed = window.rayanRadioDebug!.getSamples().at(-1)!;
    expect(delayed.sampleIntervalMs).toBe(10000);
    expect(delayed.clockDelta).toBeNull();
    expect(delayed.clockRate).toBeNull();
    expect((delayed.clockStalledMs ?? 0)).toBeLessThan(2000);
    for (let index = 0; index < 10; index++) tick();
    expect(consoleEntries('clock-not-advancing')).toHaveLength(0);
  });

  it.each(['new-source', 'backward-clock'])('resets measurements for %s without inheriting the old stall duration', change => {
    install();
    tick();
    for (let index = 0; index < 15; index++) tick();
    if (change === 'new-source') state = { ...state, sourceIndex: 1 };
    else state = { ...state, currentTime: 0 };
    tick();
    const changed = window.rayanRadioDebug!.getSamples().at(-1)!;
    expect(changed.clockDelta).toBeNull();
    expect(changed.clockRate).toBeNull();
    for (let index = 0; index < 10; index++) tick();
    expect(consoleEntries('clock-not-advancing')).toHaveLength(0);
  });

  it('resets clock measurements after a snapshot getter failure', () => {
    let failing = false;
    install(() => {
      if (failing) throw new Error('Native snapshot temporarily unavailable');
      return state;
    });
    tick();
    for (let index = 0; index < 15; index++) tick();
    failing = true;
    tick();
    failing = false;
    tick();
    const resumed = window.rayanRadioDebug!.getSamples().at(-1)!;
    expect(resumed.clockDelta).toBeNull();
    expect(resumed.clockRate).toBeNull();
    for (let index = 0; index < 10; index++) tick();
    expect(consoleEntries('clock-not-advancing')).toHaveLength(0);
  });

  it('uses monotonic intervals when the wall clock jumps', () => {
    install();
    tick();
    tick(0.1);
    vi.setSystemTime(new Date('2030-01-01T00:00:00Z'));
    tick(0.1);
    const latest = window.rayanRadioDebug!.getSamples().at(-1)!;
    expect(latest.sampleIntervalMs).toBe(100);
    expect(latest.clockRate).toBeCloseTo(1);
    expect(latest.clockStalledMs).toBe(0);
    expect(consoleEntries('clock-not-advancing')).toHaveLength(0);
    expect(consoleEntries('metrics').length).toBeLessThanOrEqual(1);
  });

  it('can silence console metrics while capture continues and restart logging without adding timers', () => {
    const cleanup = install();
    const api = window.rayanRadioDebug!;
    tick();
    api.stopConsole();
    const initialLogs = consoleEntries('metrics').length;
    const initialSamples = api.getSamples().length;
    for (let index = 0; index < 8; index++) tick(0.1);
    expect(api.getSamples().length).toBeGreaterThan(initialSamples);
    expect(consoleEntries('metrics')).toHaveLength(initialLogs);
    api.startConsole();
    api.startConsole();
    expect(vi.getTimerCount()).toBe(1);
    for (let index = 0; index < 8; index++) tick(0.1);
    expect(consoleEntries('metrics').length).toBeGreaterThan(initialLogs);
    api.stop();
    expect(vi.getTimerCount()).toBe(0);
    const stoppedSamples = api.getSamples().length;
    api.startConsole();
    api.startConsole();
    expect(vi.getTimerCount()).toBe(1);
    tick(0.1);
    expect(api.getSamples()).toHaveLength(stoppedSamples + 1);
    cleanup();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('keeps sampling when console logging throws', () => {
    consoleInfo.mockImplementation(() => { throw new Error('Console is unavailable'); });
    consoleWarn.mockImplementation(() => { throw new Error('Console is unavailable'); });
    expect(() => install()).not.toThrow();
    for (let index = 0; index < 12; index++) expect(() => tick()).not.toThrow();
    expect(window.rayanRadioDebug!.getSamples()).toHaveLength(12);
  });

  it('does not let a disposed API restart a timer after controller cleanup or replacement', () => {
    const oldCleanup = install();
    const oldApi = window.rayanRadioDebug!;
    tick();
    oldCleanup();
    oldApi.startConsole();
    expect(vi.getTimerCount()).toBe(0);
    install();
    const nextApi = window.rayanRadioDebug!;
    oldApi.startConsole();
    oldCleanup();
    expect(vi.getTimerCount()).toBe(1);
    expect(window.rayanRadioDebug).toBe(nextApi);
    tick();
    expect(oldApi.getSamples()).toHaveLength(1);
    expect(nextApi.getSamples()).toHaveLength(1);
  });

  it('includes report schema and timing context to align samples with diagnostic events', () => {
    install();
    tick();
    const report = window.rayanRadioDebug!.exportReport();
    expect(report.schemaVersion).toBe(2);
    expect(Number.isNaN(Date.parse(report.exportedAt))).toBe(false);
    expect(report.timeOrigin === null || Number.isFinite(report.timeOrigin)).toBe(true);
    expect(Object.isFrozen(report)).toBe(true);
  });
});
