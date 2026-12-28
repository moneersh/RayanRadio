import type { PlayerDiagnosticEvent } from './player-diagnostics';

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
  visibility: string;
  wantedPlaying: boolean;
  buffering: boolean;
  recovering: boolean;
  sourceIndex: number;
  sourceCount: number;
}

export interface PlayerDebugSample extends PlaybackSnapshot {
  clockDelta: number | null;
}

export interface PlayerDebugReport {
  snapshot: Readonly<PlaybackSnapshot> | null;
  samples: readonly Readonly<PlayerDebugSample>[];
  events: readonly PlayerDiagnosticEvent[];
}

export interface PlayerDebug {
  snapshot(): Readonly<PlaybackSnapshot> | null;
  getSamples(): readonly Readonly<PlayerDebugSample>[];
  getEvents(): readonly PlayerDiagnosticEvent[];
  exportReport(): Readonly<PlayerDebugReport>;
  /** Clear sampled history; the controller's diagnostic history is retained. */
  clear(): void;
  /** Stop sampling while keeping the captured report available. */
  stop(): void;
}

declare global {
  interface Window {
    rayanRadioDebug?: PlayerDebug;
  }
}

const SAMPLE_INTERVAL_MS = 250;
const SAMPLE_LIMIT = 720;
const owners = new WeakMap<Window, () => void>();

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
): () => void {
  try {
    if (typeof window === 'undefined' || new URLSearchParams(window.location.search).get('radioDebug') !== '1') return () => {};
    const host = window;
    owners.get(host)?.();
    const samples: Readonly<PlayerDebugSample>[] = [];
    let previousTime: number | null = null;
    let timer: ReturnType<typeof setInterval> | undefined;
    let stopped = false;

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
    const stop = () => {
      stopped = true;
      clearInterval(timer);
      timer = undefined;
      previousTime = null;
    };
    const api: PlayerDebug = Object.freeze({
      snapshot,
      getSamples,
      getEvents,
      exportReport: () => Object.freeze({ snapshot: snapshot(), samples: getSamples(), events: getEvents() }),
      clear: () => { samples.length = 0; previousTime = null; },
      stop,
    });
    const cleanup = () => {
      stop();
      try { if (host.rayanRadioDebug === api) delete host.rayanRadioDebug; } catch { /* Optional global may be protected. */ }
      if (owners.get(host) === cleanup) owners.delete(host);
    };
    // Install before scheduling anything: a protected global cannot leak a timer.
    host.rayanRadioDebug = api;
    owners.set(host, cleanup);
    const sample = () => {
      try {
        if (stopped || host.document.visibilityState !== 'visible') { previousTime = null; return; }
        const value = snapshot();
        if (!value || !value.wantedPlaying || value.visibility !== 'visible') { previousTime = null; return; }
        const clockDelta = previousTime === null || value.currentTime === null ? null : value.currentTime - previousTime;
        previousTime = value.currentTime;
        samples.push(Object.freeze({ ...value, clockDelta }));
        if (samples.length > SAMPLE_LIMIT) samples.splice(0, samples.length - SAMPLE_LIMIT);
      } catch { previousTime = null; }
    };
    try { timer = setInterval(sample, SAMPLE_INTERVAL_MS); } catch { cleanup(); }
    return cleanup;
  } catch {
    // Debugging must never prevent startup in restricted or unsupported contexts.
    return () => {};
  }
}
