import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installPlayerDebug, type PlaybackSnapshot } from '../../src/features/radio/analytics/player-debug';
import type { PlayerDiagnosticEvent } from '../../src/features/radio/analytics/player-diagnostics';

let state: PlaybackSnapshot;
let events: PlayerDiagnosticEvent[];
let cleanups: (() => void)[];
let visible: DocumentVisibilityState;

function install(read = () => state, diagnostics = () => events) {
  const cleanup = installPlayerDebug(read, diagnostics);
  cleanups.push(cleanup);
  return cleanup;
}

beforeEach(() => {
  vi.useFakeTimers();
  window.history.replaceState({}, '', '/live/?radioDebug=1');
  visible = 'visible';
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visible);
  state = {
    timestamp: 10, currentTime: 2, paused: false, ended: false, readyState: 4,
    networkState: 2, errorCode: null, bufferedRanges: [{ start: 0, end: 8 }],
    bufferedAhead: 6, muted: false, volume: 0.8, audioSessionState: null,
    visibility: 'visible', wantedPlaying: true, buffering: false, recovering: false,
    sourceIndex: 0, sourceCount: 2,
  };
  events = [{ timestamp: '2026-12-27T00:00:00.000Z', event: 'playback-started', level: 'info', details: { confirmedPlayback: true } }];
  cleanups = [];
});

afterEach(() => {
  cleanups.forEach(cleanup => cleanup());
  delete window.rayanRadioDebug;
  window.history.replaceState({}, '', '/');
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('opt-in native player diagnostics', () => {
  it.each(['', '?radioDebug=0', '?radioDebug=true'])('does not install or sample without the exact opt-in (%s)', search => {
    window.history.replaceState({}, '', `/live/${search}`);
    const read = vi.fn(() => state);
    install(read);
    expect(window.rayanRadioDebug).toBeUndefined();
    vi.advanceTimersByTime(5000);
    expect(read).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('captures the provided detached-player snapshot, clock deltas and events without controlling media', () => {
    const read = vi.fn(() => state);
    install(read);
    vi.advanceTimersByTime(250);
    state = { ...state, timestamp: 260, currentTime: 2.25 };
    vi.advanceTimersByTime(250);
    expect(window.rayanRadioDebug?.getSamples().map(sample => sample.clockDelta)).toEqual([null, 0.25]);
    expect(window.rayanRadioDebug?.snapshot()).toMatchObject({ currentTime: 2.25, bufferedAhead: 6, errorCode: null });
    expect(window.rayanRadioDebug?.getEvents()).toEqual(events);
    expect(document.querySelector('audio')).toBeNull();
  });

  it('samples only foreground listening intent and resets deltas across skipped periods', () => {
    install();
    vi.advanceTimersByTime(250);
    visible = 'hidden';
    state = { ...state, currentTime: 4 };
    vi.advanceTimersByTime(500);
    visible = 'visible';
    state = { ...state, wantedPlaying: false };
    vi.advanceTimersByTime(250);
    state = { ...state, wantedPlaying: true, currentTime: 7 };
    vi.advanceTimersByTime(250);
    expect(window.rayanRadioDebug?.getSamples().map(sample => sample.clockDelta)).toEqual([null, null]);
  });

  it('keeps a bounded three-minute history and includes stationary media-clock samples', () => {
    install();
    vi.advanceTimersByTime(250 * 730);
    const samples = window.rayanRadioDebug!.getSamples();
    expect(samples).toHaveLength(720);
    expect(samples.every(sample => sample.clockDelta === 0)).toBe(true);
  });

  it('copies and freezes samples, nested ranges, events and export arrays without exposing extra snapshot fields', () => {
    const provider = { ...state, streamUrl: 'https://private.example/secret', title: 'Programme title' };
    install(() => provider);
    vi.advanceTimersByTime(250);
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
    vi.advanceTimersByTime(250);
    window.rayanRadioDebug!.clear();
    expect(window.rayanRadioDebug!.getSamples()).toEqual([]);
    expect(window.rayanRadioDebug!.getEvents()).toHaveLength(1);
    state.currentTime = 5;
    vi.advanceTimersByTime(250);
    expect(window.rayanRadioDebug!.getSamples()[0].clockDelta).toBeNull();
  });

  it('stops capture but retains the report until controller cleanup', () => {
    const cleanup = install();
    vi.advanceTimersByTime(250);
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
    vi.advanceTimersByTime(250);
    const oldApi = window.rayanRadioDebug!;
    const nextRead = vi.fn(() => ({ ...state, sourceIndex: 1 }));
    install(nextRead);
    const nextApi = window.rayanRadioDebug!;
    oldCleanup();
    vi.advanceTimersByTime(500);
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
    vi.advanceTimersByTime(250);
    expect(window.rayanRadioDebug!.getSamples()).toHaveLength(1);
  });
});
