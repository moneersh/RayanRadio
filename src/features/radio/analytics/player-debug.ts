import type { PlayerDiagnosticEvent } from './player-diagnostics';
import { isLocalPublicApiPage, isPublicApiPreview } from '../../../services/publicApiOrigin';

export interface PlaybackSnapshot {
  /** Monotonic milliseconds from performance.now(), not media time. */
  timestamp: number;
  currentTime: number | null;
  paused: boolean | null;
  ended: boolean | null;
  readyState: number | null;
  networkState: number | null;
  errorCode: number | null;
  bufferedRanges: readonly Readonly<{ start: number; end: number }>[] | null;
  bufferedAhead: number | null;
  muted: boolean | null;
  volume: number | null;
  audioSessionState: string | null;
  audioSessionType: string | null;
  audioSessionStateSupported: boolean;
  audioDecodedBytes: number | null;
  captureStreamSupported: boolean;
  visualizerAttached: boolean;
  nativeResumeCount: number;
  visibility: string;
  wantedPlaying: boolean;
  buffering: boolean;
  recovering: boolean;
  sourceIndex: number;
  sourceCount: number;
}

export interface PlayerDebugSample extends PlaybackSnapshot {
  wallTime: string;
  sampleIntervalMs: number | null;
  clockDelta: number | null;
  clockRate: number | null;
  clockStalledMs: number | null;
  decodedBytesDelta: number | null;
}

export interface PlayerDebugReport {
  schemaVersion: 2;
  exportedAt: string;
  timeOrigin: number | null;
  snapshot: Readonly<PlaybackSnapshot> | null;
  samples: readonly Readonly<PlayerDebugSample>[];
  events: readonly PlayerDiagnosticEvent[];
}

export interface PlayerDebug {
  snapshot(): Readonly<PlaybackSnapshot> | null;
  getSamples(): readonly Readonly<PlayerDebugSample>[];
  getEvents(): readonly PlayerDiagnosticEvent[];
  exportReport(): Readonly<PlayerDebugReport>;
  /** Explicit listener request; never called by the metrics sampler. */
  restart(): Promise<void>;
  /** Clear sampled history; the controller's diagnostic history is retained. */
  clear(): void;
  /** Enable console metrics; restart capture if it was stopped. */
  startConsole(): void;
  /** Silence console metrics while retaining the sampled history. */
  stopConsole(): void;
  /** Stop sampling while keeping the captured report available. */
  stop(): void;
}

declare global {
  interface Window {
    rayanRadioDebug?: PlayerDebug;
  }
}

const SAMPLE_INTERVAL_MS = 100;
const SAMPLE_LIMIT = 1800;
const CONSOLE_INTERVAL_MS = 500;
const OBSERVATION_GAP_MS = 2000;
const CLOCK_WARNING_MS = 2000;
const READY_STATE_LABELS = ['HAVE_NOTHING', 'HAVE_METADATA', 'HAVE_CURRENT_DATA', 'HAVE_FUTURE_DATA', 'HAVE_ENOUGH_DATA'];
const NETWORK_STATE_LABELS = ['NETWORK_EMPTY', 'NETWORK_IDLE', 'NETWORK_LOADING', 'NETWORK_NO_SOURCE'];
const owners = new WeakMap<Window, () => void>();

function writeConsole(event: string, details: object, warn = false) {
  try {
    const line = JSON.stringify(details);
    if (warn) console.warn('[Rayan FM player]', event, line);
    // eslint-disable-next-line no-console -- Opt-in playback measurements requested by the listener.
    else console.info('[Rayan FM player]', event, line);
  } catch { /* Console access must never stop capture or control playback. */ }
}

function consoleMetrics(sample: Readonly<PlayerDebugSample>) {
  const round = (value: number | null) => value === null ? null : Math.round(value * 1000) / 1000;
  return Object.freeze({
    ...sample,
    currentTime: round(sample.currentTime),
    clockDelta: round(sample.clockDelta),
    clockRate: round(sample.clockRate),
    bufferedAhead: round(sample.bufferedAhead),
    readyStateLabel: sample.readyState === null ? 'UNAVAILABLE' : READY_STATE_LABELS[sample.readyState] || 'UNKNOWN',
    networkStateLabel: sample.networkState === null ? 'UNAVAILABLE' : NETWORK_STATE_LABELS[sample.networkState] || 'UNKNOWN',
  });
}

function copySnapshot(value: PlaybackSnapshot): Readonly<PlaybackSnapshot> {
  // Select technical fields explicitly: do not accidentally publish future
  // controller fields such as stream URLs, programme titles or credentials.
  return Object.freeze({
    timestamp: value.timestamp,
    currentTime: value.currentTime,
    paused: value.paused,
    ended: value.ended,
    readyState: value.readyState,
    networkState: value.networkState,
    errorCode: value.errorCode,
    bufferedRanges: value.bufferedRanges === null ? null : Object.freeze(value.bufferedRanges.slice(0, 32)
      .map(range => Object.freeze({ start: range.start, end: range.end }))),
    bufferedAhead: value.bufferedAhead,
    muted: value.muted,
    volume: value.volume,
    audioSessionState: value.audioSessionState,
    audioSessionType: value.audioSessionType,
    audioSessionStateSupported: value.audioSessionStateSupported,
    audioDecodedBytes: value.audioDecodedBytes,
    captureStreamSupported: value.captureStreamSupported,
    visualizerAttached: value.visualizerAttached,
    nativeResumeCount: value.nativeResumeCount,
    visibility: value.visibility,
    wantedPlaying: value.wantedPlaying,
    buffering: value.buffering,
    recovering: value.recovering,
    sourceIndex: value.sourceIndex,
    sourceCount: value.sourceCount,
  });
}

/** Optional foreground evidence capture. It never controls media playback. */
export function installPlayerDebug(
  readSnapshot: () => PlaybackSnapshot,
  getDiagnostics: () => readonly PlayerDiagnosticEvent[],
  actions: { restart?: () => void | Promise<void> } = {},
): () => void {
  try {
    if (typeof window === 'undefined') return () => {};
    const requested = new URLSearchParams(window.location.search).get('radioDebug');
    const enabledBy = requested === '1' ? 'query'
      : requested === null && isLocalPublicApiPage(window.location) && isPublicApiPreview() ? 'local-preview' : null;
    if (!enabledBy) return () => {};
    const host = window;
    owners.get(host)?.();
    const samples: Readonly<PlayerDebugSample>[] = [];
    let previous: Readonly<PlaybackSnapshot> | null = null;
    let lastAdvanceAt: number | null = null;
    let lastConsoleAt: number | null = null;
    let warnedClock = false;
    let consoleEnabled = enabledBy === 'query';
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;
    let disposed = false;

    const snapshot = (): Readonly<PlaybackSnapshot> | null => {
      try { return copySnapshot(readSnapshot()); } catch { return null; }
    };
    const getEvents = (): readonly PlayerDiagnosticEvent[] => {
      try {
        return Object.freeze(getDiagnostics().map(event => Object.freeze({
          timestamp: event.timestamp,
          event: event.event,
          level: event.level,
          details: Object.freeze({ ...event.details }),
        })));
      } catch { return Object.freeze([]); }
    };
    const getSamples = () => Object.freeze(samples.slice());
    const resetObservation = () => {
      previous = null;
      lastAdvanceAt = null;
      warnedClock = false;
    };
    const stop = () => {
      stopped = true;
      consoleEnabled = false;
      clearInterval(timer);
      timer = undefined;
      resetObservation();
    };
    const sample = () => {
      try {
        if (stopped || host.document.visibilityState !== 'visible') { resetObservation(); return; }
        const value = snapshot();
        if (!value || !value.wantedPlaying || value.visibility !== 'visible') { resetObservation(); return; }
        const elapsed = previous === null ? null : value.timestamp - previous.timestamp;
        const continuous = previous !== null && elapsed !== null && elapsed >= 0 && elapsed <= OBSERVATION_GAP_MS
          && value.sourceIndex === previous.sourceIndex && value.paused === previous.paused
          && value.currentTime !== null && previous.currentTime !== null && value.currentTime >= previous.currentTime;
        const clockDelta = continuous ? value.currentTime! - previous!.currentTime! : null;
        const clockRate = clockDelta !== null && elapsed !== null && elapsed > 0 ? clockDelta / (elapsed / 1000) : null;
        const decodedBytesDelta = continuous && value.audioDecodedBytes !== null && previous!.audioDecodedBytes !== null
          && value.audioDecodedBytes >= previous!.audioDecodedBytes ? value.audioDecodedBytes - previous!.audioDecodedBytes : null;
        const nativeActive = value.currentTime !== null && value.paused === false && !value.ended
          && value.errorCode === null && value.audioSessionState !== 'interrupted';
        const eligibleForWarning = nativeActive && value.readyState !== null && value.readyState >= 3 && !value.buffering && !value.recovering;
        const previouslyEligible = previous !== null && previous.currentTime !== null && previous.paused === false && !previous.ended
          && previous.errorCode === null && previous.audioSessionState !== 'interrupted'
          && previous.readyState !== null && previous.readyState >= 3 && !previous.buffering && !previous.recovering;
        if (!continuous || !nativeActive || eligibleForWarning !== previouslyEligible) {
          lastAdvanceAt = nativeActive ? value.timestamp : null;
          warnedClock = false;
        }
        const advanced = clockDelta !== null && clockDelta > 0.01;
        if (nativeActive && advanced) lastAdvanceAt = value.timestamp;
        const entry: Readonly<PlayerDebugSample> = Object.freeze({
          ...value,
          wallTime: new Date().toISOString(),
          sampleIntervalMs: elapsed !== null && elapsed >= 0 ? elapsed : null,
          clockDelta,
          clockRate,
          decodedBytesDelta,
          clockStalledMs: nativeActive && lastAdvanceAt !== null ? Math.max(0, value.timestamp - lastAdvanceAt) : null,
        });
        previous = value;
        samples.push(entry);
        if (samples.length > SAMPLE_LIMIT) samples.splice(0, samples.length - SAMPLE_LIMIT);
        if (!consoleEnabled) return;
        const reportAdvanced = warnedClock && advanced;
        // This detects a stationary clock, never acoustic silence or its cause.
        const reportStalled = !warnedClock && entry.clockStalledMs !== null && entry.clockStalledMs >= CLOCK_WARNING_MS
          && eligibleForWarning;
        const reportMetrics = lastConsoleAt === null || value.timestamp < lastConsoleAt
          || value.timestamp - lastConsoleAt >= CONSOLE_INTERVAL_MS;
        if (!reportAdvanced && !reportStalled && !reportMetrics) return;
        const metrics = consoleMetrics(entry);
        if (reportAdvanced) {
          writeConsole('clock-advanced', metrics);
          warnedClock = false;
        }
        if (reportStalled) {
          writeConsole('clock-not-advancing', metrics, true);
          warnedClock = true;
        }
        if (reportMetrics) {
          writeConsole('metrics', metrics);
          lastConsoleAt = value.timestamp;
        }
      } catch { resetObservation(); }
    };
    const startSampling = () => {
      if (disposed || timer !== undefined) return;
      stopped = false;
      resetObservation();
      try { timer = setInterval(sample, SAMPLE_INTERVAL_MS); } catch { cleanup(); }
    };
    const api: PlayerDebug = Object.freeze({
      snapshot,
      getSamples,
      getEvents,
      exportReport: () => Object.freeze({
        schemaVersion: 2 as const,
        exportedAt: new Date().toISOString(),
        timeOrigin: Number.isFinite(performance.timeOrigin) ? performance.timeOrigin : null,
        snapshot: snapshot(), samples: getSamples(), events: getEvents(),
      }),
      restart: () => {
        if (disposed) return Promise.resolve();
        if (!actions.restart) {
          writeConsole('restart-unavailable', { reason: 'no-controller-action' }, true);
          return Promise.resolve();
        }
        writeConsole('restart-requested', { snapshot: snapshot() });
        try {
          // Invoke before any await so a real listener action retains its
          // browser activation. The phone's button is the preferred control.
          return Promise.resolve(actions.restart()).catch(() => {
            writeConsole('restart-request-failed', { reason: 'request-rejected' }, true);
          });
        } catch {
          writeConsole('restart-request-failed', { reason: 'request-rejected' }, true);
          return Promise.resolve();
        }
      },
      clear: () => { samples.length = 0; resetObservation(); },
      startConsole: () => {
        if (disposed) return;
        if (consoleEnabled && timer !== undefined) return;
        consoleEnabled = true;
        lastConsoleAt = null;
        startSampling();
      },
      stopConsole: () => { consoleEnabled = false; warnedClock = false; },
      stop,
    });
    const cleanup = () => {
      disposed = true;
      stop();
      try { if (host.rayanRadioDebug === api) delete host.rayanRadioDebug; } catch { /* Optional global may be protected. */ }
      if (owners.get(host) === cleanup) owners.delete(host);
    };
    // Install before scheduling anything: a protected global cannot leak a timer.
    host.rayanRadioDebug = api;
    owners.set(host, cleanup);
    writeConsole('debug-enabled', { schemaVersion: 2, enabledBy, consoleEnabled, sampleIntervalMs: SAMPLE_INTERVAL_MS, consoleIntervalMs: CONSOLE_INTERVAL_MS });
    startSampling();
    return cleanup;
  } catch {
    // Debugging must never prevent startup in restricted or unsupported contexts.
    return () => {};
  }
}
