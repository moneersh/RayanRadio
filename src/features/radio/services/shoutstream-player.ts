import { useEventListener } from "@vueuse/core";
import { createStreamVisualizer } from "./stream-visualizer";
import { createShakaAudio } from "./shaka-audio";
import { SHOUTSTREAM_LINKS } from '../config/shoutstream';
import { installPlayerDebug, type PlaybackSnapshot } from '../analytics/player-debug';
import {
  createPlayerDiagnostics,
  type PlayerDiagnosticEvent,
} from "../analytics/player-diagnostics";

export interface ShoutstreamPlayerConfig {
  name?: string;
  src?: string;
  /** Alternate routes to this station, tried only after playback fails. */
  fallbackSrcs?: readonly string[];
  meta?: string;
  logo?: string;
}

export interface VisualizerBar {
  height: number;
  opacity: number;
}

export interface ShoutstreamPlaybackState {
  isPlaying: boolean;
  isLive: boolean;
  isLoading: boolean;
  isMuted: boolean;
  hasPlayIntent: boolean;
  isAwaitingNativeResume: boolean;
  isOnline: boolean;
  isBuffering: boolean;
  reconnectAttempts: number;
  volume: number;
  status: string;
  mode: "idle" | "loading" | "playing" | "error";
  artist: string;
  stationName: string;
  artwork: string;
  currentTrack: { title: string; image?: string } | null;
}

export interface ShoutstreamPlayerController {
  play(source?: 'user' | 'media-session'): Promise<void>;
  /** Listener-requested fresh live connection even if the native clock advances. */
  restart(): Promise<void>;
  pause(source?: "user" | "media-session"): void;
  togglePlay(): Promise<void>;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setLabels(labels: Record<string, string>): void;
  onArtworkError(): void;
  getDiagnostics(): readonly PlayerDiagnosticEvent[];
  getPlaybackSnapshot(): Readonly<PlaybackSnapshot>;
  destroy(): void;
}

export interface ShoutstreamPlayerOptions {
  labels?: Record<string, string>;
  volume?: number;
  muted?: boolean;
  onState?: (state: ShoutstreamPlaybackState) => void;
  onVisualization?: (bars: readonly VisualizerBar[]) => void;
  onDiagnostic?: (event: PlayerDiagnosticEvent) => void;
  logDiagnostics?: boolean;
}

interface StreamMetadata {
  title?: string;
  artist?: string;
  art?: string;
  station?: string;
  online?: boolean | null;
  expiresAt?: number;
}

const METADATA_MAX_AGE_MS = 120000;

type MetadataPath = readonly string[];
type PlaybackMode = ShoutstreamPlaybackState["mode"];
type BrowserAudioSession = {
  type: string;
  state?: "inactive" | "active" | "interrupted";
  addEventListener?: EventTarget["addEventListener"];
  removeEventListener?: EventTarget["removeEventListener"];
};

// Audio and stream metadata only. Vue owns all markup, styling and UI state.
export const DEFAULT_SHOUTSTREAM_CONFIG: Readonly<
  Required<ShoutstreamPlayerConfig>
> = Object.freeze({
  name: "Rayan FM 90.2",
  src: SHOUTSTREAM_LINKS.stream,
  fallbackSrcs: Object.freeze([]),
  meta: SHOUTSTREAM_LINKS.publicMetadata,
  logo: "/assets/logos/RayanGoogleProfile.png",
});

export const STREAM_RECOVERY = Object.freeze({
  nativePauseGraceMs: 250,
  watchdogIntervalMs: 5000,
  stallTimeoutMs: 20000,
  playAttemptTimeoutMs: 20000,
  bufferingTimeoutMs: 5000,
  retryDelayMs: 1000,
  maxRetryDelayMs: 15000,
  stablePlaybackMs: 30000,
});

export const IDLE_VISUALIZER_BARS: readonly VisualizerBar[] = Object.freeze(
  [9, 14, 19, 11, 23, 16, 27, 13, 21, 17, 25, 12, 20, 15].map((height) =>
    Object.freeze({ height, opacity: 0.45 }),
  ),
);

const LIVE_BROADCAST_TITLE_MARKERS = [
  "راديو الريان90.2 FM",
  "مباشر الآن | LIVE NOW",
];
const normalizeBroadcastTitle = (value: string) =>
  value
    .normalize("NFKC")
    .replace(/[\u200e\u200f\u202a-\u202e\u2066-\u2069]/gu, "")
    .replace(/\p{M}/gu, "")
    .replace(/\s+/gu, " ")
    .trim()
    .toLowerCase()
    .replace(/\s/gu, "");

export function isLiveBroadcastTitle(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const title = normalizeBroadcastTitle(value);
  return LIVE_BROADCAST_TITLE_MARKERS.some((marker) =>
    title.includes(normalizeBroadcastTitle(marker)),
  );
}

export function createShoutstreamPlayer(
  config: ShoutstreamPlayerConfig = DEFAULT_SHOUTSTREAM_CONFIG,
  options: ShoutstreamPlayerOptions = {},
): ShoutstreamPlayerController {
  const settings = { ...DEFAULT_SHOUTSTREAM_CONFIG, ...config };
  const cleanUrl = (value: unknown) =>
    /^https?:\/\/[^\s]+$/i.test(String(value || "")) ? String(value) : "";
  const streamUrl = (value: unknown): string => {
    if (typeof value !== "string" || /[\s\\]/u.test(value)) return "";
    try {
      const url = new URL(value);
      if (!['https:', 'http:'].includes(url.protocol) || !url.hostname || url.username || url.password || url.hash
        || window.location.protocol === 'https:' && url.protocol !== 'https:') return "";
      return url.href;
    } catch { return ""; }
  };
  const name = String(settings.name || DEFAULT_SHOUTSTREAM_CONFIG.name).slice(
    0,
    80,
  );
  const sources = [...new Set([
    settings.src,
    ...(Array.isArray(settings.fallbackSrcs) ? settings.fallbackSrcs : []),
  ].map(streamUrl).filter(Boolean))];
  let sourceIndex = 0;
  const unsupportedSources = new Set<number>();
  const metaUrl = cleanUrl(settings.meta);
  const logo = /^\/(?!\/)/.test(settings.logo || "")
    ? settings.logo
    : cleanUrl(settings.logo);
  let labels = { liveRadio: "Live radio", ...options.labels };
  const diagnostics = createPlayerDiagnostics({
    onRecord: options.onDiagnostic,
    log: options.logDiagnostics,
  });
  let destroyed = false,
    playing = false,
    loading = false,
    muted = Boolean(options.muted);
  const initialVolume = options.volume;
  let volume =
    typeof initialVolume === "number" && Number.isFinite(initialVolume)
      ? Math.max(0, Math.min(1, initialVolume))
      : 0.8;
  let audio: HTMLAudioElement | null = null;
  let audioCleanup: (() => void) | null = null;
  let nativeVolume: { element: HTMLAudioElement; volume: number; muted: boolean } | null = null;
  let syncingVolume = false;
  let animationFrame = 0;
  let visualizationVersion = 0;
  let streamVisualizer: ReturnType<typeof createStreamVisualizer> = null;
  let visualizationSamples: readonly VisualizerBar[] | null = null;
  let wantedPlaying = false,
    generation = 0;
  let playPromise: Promise<void> | null = null;
  let playAttemptStartedAt: number | null = null;
  let watchdogInterval: ReturnType<typeof setInterval> | undefined;
  let recoveryTimeout: ReturnType<typeof setTimeout> | undefined;
  let requiredReloadPending = false;
  let recoveryPreservesAttempt = false;
  let nativePauseTimeout: ReturnType<typeof setTimeout> | undefined;
  let nativePauseVersion = 0;
  let cancelPlayAttempt: (() => void) | null = null;
  let retryDelay: number = STREAM_RECOVERY.retryDelayMs;
  let recoveryReason: string | null = null;
  let recoveryStartedAt: number | null = null;
  let recoveryAttempts = 0;
  // Keep retry telemetry across briefly resolved play promises. Recoverable
  // failures retain listening intent until playback succeeds or is cancelled.
  let reconnectAttempts = 0;
  let startupRequestedAt: number | null = null;
  let lastMediaTime: number | null = null;
  let lastProgressAt = 0;
  let stableSince: number | null = null;
  let buffering = false;
  let bufferingEpisodeMediaTime: number | null = null;
  let attemptHasProgress = false;
  let hasConfirmedPlayback = false;
  let reloadingAudio = false;
  let interruptionPending = false;
  let blockNativeInterruptionResume = false;
  let needsFreshConnection = false;
  let nativePauseStartedAt: number | null = null;
  let resumedNativePauseDurationMs: number | null = null;
  let nativeResumePending = false;
  let nativeResumeCount = 0;
  let browserAudioSession: BrowserAudioSession | null = null;
  try { browserAudioSession = (navigator as Navigator & { audioSession?: BrowserAudioSession }).audioSession || null; } catch { /* Optional API. */ }
  let networkOffline = false;
  try { networkOffline = navigator.onLine === false; } catch { /* Optional connectivity hint. */ }
  let metadataInterval: ReturnType<typeof setInterval> | undefined;
  let metadataRequest: AbortController | null = null;
  let metadataTimeout: ReturnType<typeof setTimeout> | undefined;
  let artworkCandidate = "",
    stateKey = "ready";
  let mode: PlaybackMode = "idle";
  let metadata: StreamMetadata = {};
  let ownedAudioSession: { session: BrowserAudioSession; previousType: string } | null = null;
  const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  const emit = () => {
    if (!destroyed)
      options.onState?.({
        isPlaying: playing,
        isLoading: loading,
        isMuted: muted,
        volume,
        isLive: true,
        hasPlayIntent: wantedPlaying,
        isAwaitingNativeResume: nativeResumePending,
        isOnline: !networkOffline,
        isBuffering: buffering,
        reconnectAttempts,
        status: stateKey,
        mode,
        artist: metadata.artist || "",
        stationName: metadata.station || name,
        artwork: artworkCandidate,
        currentTrack: {
          title: (metadata.title || labels.liveRadio).slice(0, 120),
          image: artworkCandidate || undefined,
        },
      });
  };
  const setMode = (key: string, nextMode: PlaybackMode = "idle") => {
    if (destroyed) return;
    stateKey = key;
    mode = nextMode;
    loading = mode === "loading";
    emit();
  };
  const writeVolume = (element: HTMLAudioElement) => {
    syncingVolume = true;
    try {
      if (element.volume !== volume) element.volume = volume;
      // iOS keeps media volume under hardware control, including a requested
      // zero. Native mute must still silence it without changing preferences.
      const outputMuted = muted || volume === 0;
      if (element.muted !== outputMuted) element.muted = outputMuted;
    } finally {
      // Read back after both writes. Fixed-volume devices can keep returning 1;
      // their own queued mute events must not overwrite the requested volume.
      nativeVolume = { element, volume: element.volume, muted: element.muted };
      syncingVolume = false;
    }
  };
  const syncVolume = () => { if (audio) writeVolume(audio); };
  const restoreAudioSession = () => {
    const owned = ownedAudioSession;
    ownedAudioSession = null;
    if (!owned) return;
    try {
      const current = (navigator as Navigator & { audioSession?: BrowserAudioSession }).audioSession;
      if (current === owned.session && current.type === "playback") current.type = owned.previousType;
    } catch { /* Audio-session support must never affect native playback. */ }
  };
  const claimAudioSession = () => {
    try {
      const session = (navigator as Navigator & { audioSession?: BrowserAudioSession }).audioSession;
      if (!session || session.type === "playback") return;
      ownedAudioSession = null;
      const previousType = session.type;
      if (typeof previousType !== "string") return;
      session.type = "playback";
      if (session.type === "playback") ownedAudioSession = { session, previousType };
    } catch { /* Browsers without writable audio sessions use native defaults. */ }
  };
  const getPlaybackSnapshot = (): Readonly<PlaybackSnapshot> => {
    let audioSessionState: BrowserAudioSession["state"] | null = null;
    let audioSessionType: string | null = null;
    try { audioSessionState = browserAudioSession?.state ?? null; } catch { /* Optional API. */ }
    try { audioSessionType = browserAudioSession?.type ?? null; } catch { /* Optional API. */ }
    let audioDecodedBytes: number | null = null;
    let captureStreamSupported = false;
    try {
      const native = audio as (HTMLAudioElement & { webkitAudioDecodedByteCount?: number; captureStream?: unknown; mozCaptureStream?: unknown }) | null;
      const decoded = native?.webkitAudioDecodedByteCount;
      if (typeof decoded === 'number' && Number.isFinite(decoded) && decoded >= 0) audioDecodedBytes = decoded;
      captureStreamSupported = typeof native?.captureStream === 'function' || typeof native?.mozCaptureStream === 'function';
    } catch { /* Nonstandard media statistics are optional and read-only. */ }
    const nativeTime = audio?.currentTime;
    const currentTime = typeof nativeTime === 'number' && Number.isFinite(nativeTime) ? nativeTime : null;
    let bufferedRanges: PlaybackSnapshot['bufferedRanges'] = null;
    let bufferedAhead: number | null = null;
    try {
      const buffered = audio?.buffered;
      if (buffered && currentTime !== null) {
        const ranges: { start: number; end: number }[] = [];
        let ahead = 0;
        const rangeCount = buffered.length;
        for (let index = 0; index < rangeCount; index++) {
          const start = buffered.start(index), end = buffered.end(index);
          if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) continue;
          if (ranges.length < 32) ranges.push(Object.freeze({ start, end }));
          if (start <= currentTime && currentTime <= end) ahead = Math.max(ahead, end - currentTime);
        }
        bufferedRanges = Object.freeze(ranges);
        // Later buffered islands cannot bridge a gap at the playback position.
        // The serialized range cap must not hide the actual containing range.
        bufferedAhead = ahead;
      }
    } catch { /* Native TimeRanges can change while the stream is reloading. */ }
    return Object.freeze({
      timestamp: performance.now(),
      currentTime,
      paused: audio?.paused ?? null,
      ended: audio?.ended ?? null,
      readyState: audio?.readyState ?? null,
      networkState: audio?.networkState ?? null,
      errorCode: audio?.error?.code ?? null,
      bufferedRanges,
      bufferedAhead,
      muted: audio?.muted ?? null,
      volume: audio?.volume ?? null,
      audioSessionState,
      audioSessionType,
      audioSessionStateSupported: audioSessionState === 'active' || audioSessionState === 'inactive' || audioSessionState === 'interrupted',
      audioDecodedBytes,
      captureStreamSupported,
      visualizerAttached: streamVisualizer !== null,
      nativeResumeCount,
      visibility: document.visibilityState,
      wantedPlaying,
      buffering,
      recovering: recoveryReason !== null,
      sourceIndex,
      sourceCount: sources.length,
    });
  };
  const nativePlaybackDetails = () => {
    const snapshot = getPlaybackSnapshot();
    return {
      nativePaused: snapshot.paused,
      currentTime: snapshot.currentTime,
      readyState: snapshot.readyState,
      networkState: snapshot.networkState,
      bufferedAhead: snapshot.bufferedAhead,
      errorCode: snapshot.errorCode,
      audioSessionState: snapshot.audioSessionState,
      audioSessionType: snapshot.audioSessionType,
      audioSessionStateSupported: snapshot.audioSessionStateSupported,
      audioDecodedBytes: snapshot.audioDecodedBytes,
      captureStreamSupported: snapshot.captureStreamSupported,
      visualizerAttached: snapshot.visualizerAttached,
      nativeResumeCount,
      visibility: snapshot.visibility,
    };
  };
  const setArtwork = (url: unknown) => {
    if (!destroyed) artworkCandidate = cleanUrl(url) || logo;
  };
  const onArtworkError = () => {
    if (destroyed) return;
    artworkCandidate = logo && artworkCandidate !== logo ? logo : "";
    emit();
  };
  const cleanTrack = (value: unknown) =>
    String(value ?? "")
      .replace(/^now\s*playing\s*:\s*/i, "")
      .trim();
  const isRecord = (value: unknown): value is Record<string, unknown> =>
    value !== null && typeof value === "object";
  const getPath = (object: unknown, path: MetadataPath): unknown =>
    path.reduce<unknown>(
      (value, key) => (isRecord(value) ? value[key] : undefined),
      object,
    );
  const first = (object: unknown, paths: readonly MetadataPath[]) => {
    for (const path of paths) {
      const value = getPath(object, path);
      if (typeof value === "string" && value.trim()) return value.trim();
      if (typeof value === "number" && Number.isFinite(value))
        return String(value);
    }
    return "";
  };
  const firstBool = (object: unknown, paths: readonly MetadataPath[]) => {
    for (const path of paths) {
      const value = getPath(object, path);
      if (typeof value === "boolean") return value;
      if (typeof value === "number") return value > 0;
      if (typeof value === "string") {
        if (
          ["true", "yes", "online", "on", "1", "playing"].includes(
            value.toLowerCase().trim(),
          )
        )
          return true;
        if (
          ["false", "no", "offline", "off", "0", "stopped"].includes(
            value.toLowerCase().trim(),
          )
        )
          return false;
      }
    }
    return null;
  };
  const genericFind = (
    object: unknown,
    keys: readonly string[],
    depth = 0,
  ): string => {
    if (depth > 5 || !isRecord(object)) return "";
    const entries = Object.entries(object).filter(
      ([key]) => !/history|recent|played|playlist|upcoming/i.test(key),
    );
    for (const [key, value] of entries)
      if (
        keys.includes(key.toLowerCase()) &&
        typeof value === "string" &&
        value.trim()
      )
        return value.trim();
    for (const [, value] of entries)
      if (isRecord(value)) {
        const found = genericFind(value, keys, depth + 1);
        if (found) return found;
      }
    return "";
  };
  const splitTrack = (value: unknown) => {
    const text = cleanTrack(value);
    for (const separator of [" - ", " – ", " — ", " | "]) {
      const index = text.indexOf(separator);
      if (index > 0 && index < text.length - separator.length)
        return {
          artist: text.slice(0, index).trim(),
          title: text.slice(index + separator.length).trim(),
        };
    }
    return { artist: "", title: text };
  };
  const parseMetadata = (data: unknown): StreamMetadata => {
    if (!isRecord(data)) return {};
    const d = Array.isArray(data) ? data[0] || {} : data;
    // A cached Worker snapshot can describe the last known programme without
    // claiming it is still on air. Never retain stale titles or artwork.
    if (isRecord(d) && d.stale === true) return {};
    const normalized = isRecord(d) && d.station === "Rayan FM" && "updatedAt" in d;
    const updatedAt = normalized && typeof d.updatedAt === "string" ? Date.parse(d.updatedAt) : NaN;
    if (normalized && (!Number.isFinite(updatedAt) || updatedAt > Date.now() + 30000
      || Date.now() - updatedAt >= METADATA_MAX_AGE_MS)) return {};
    if (normalized && d.online === false) return { online: false };
    let source = getPath(d, ["icestats", "source"]);
    if (Array.isArray(source))
      source =
        source.find(
          (item) =>
            isRecord(item) && (item.title || item.artist || item.server_name),
        ) || source[0];
    let artist = first(d, [
      ["now_playing", "song", "artist"],
      ["nowplaying", "song", "artist"],
      ["current_song", "artist"],
      ["currenttrack", "artist"],
      ["current_track", "artist"],
      ["song", "artist"],
      ["artist"],
    ]);
    let title = first(d, [
      ["now_playing", "song", "title"],
      ["nowplaying", "song", "title"],
      ["current_song", "title"],
      ["currenttrack", "title"],
      ["current_track", "title"],
      ["song", "title"],
      ["songtitle"],
      ["currentSong"],
      ["tracktitle"],
    ]);
    let text = first(d, [
      ["now_playing", "song", "text"],
      ["nowplaying", "song", "text"],
      ["nowplaying"],
      ["now_playing"],
      ["current_song"],
      ["currenttrack"],
      ["songtitle"],
      ["currentSong"],
      ["song"],
    ]);
    if (isRecord(source)) {
      artist ||= typeof source.artist === "string" ? source.artist.trim() : "";
      title ||= typeof source.title === "string" ? source.title.trim() : "";
      text ||= typeof source.title === "string" ? source.title.trim() : "";
    }
    if ((!artist || !title) && text) {
      const split = splitTrack(text);
      artist ||= split.artist;
      title ||= split.title;
    }
    title ||= genericFind(d, [
      "songtitle",
      "tracktitle",
      "title",
      "track",
      "nowplaying",
    ]);
    artist ||= genericFind(d, ["artist", "author"]);
    let art = first(d, [
      ["now_playing", "song", "art"],
      ["now_playing", "song", "artwork"],
      ["now_playing", "song", "cover"],
      ["nowplaying", "song", "art"],
      ["nowplaying", "song", "artwork"],
      ["coverart"],
      ["coverArt"],
      ["cover_art"],
      ["albumart"],
      ["album_art"],
      ["artwork"],
      ["art"],
    ]);
    art ||= genericFind(d, [
      "coverart",
      "cover_art",
      "albumart",
      "album_art",
      "artwork",
      "image",
      "cover",
      "art",
    ]);
    try {
      art = art ? cleanUrl(new URL(art, metaUrl).href) : "";
    } catch {
      art = "";
    }
    let station = first(d, [
      ["station", "name"],
      ["station", "display_name"],
      ["station"],
      ["servername"],
      ["server_name"],
      ["servertitle"],
      ["name"],
    ]);
    if (isRecord(source) && !station)
      station = String(
        source.server_name || source.server_description || "",
      ).trim();
    return {
      ...(normalized ? { expiresAt: updatedAt + METADATA_MAX_AGE_MS } : {}),
      artist: cleanTrack(artist),
      title: cleanTrack(title),
      art,
      station,
      online: firstBool(d, [
        ["is_online"],
        ["status"],
        ["online"],
        ["streamstatus"],
        ["stream_status"],
      ]),
    };
  };
  const refreshArtwork = () => {
    setArtwork(metadata.art);
  };
  const expireMetadata = () => {
    if (metadata.expiresAt === undefined || Date.now() < metadata.expiresAt) return false;
    metadata = {};
    refreshArtwork();
    return true;
  };
  const fetchMetadata = async () => {
    if (destroyed || !metaUrl) return;
    if (expireMetadata()) emit();
    metadataRequest?.abort();
    clearTimeout(metadataTimeout);
    const request = new AbortController();
    metadataRequest = request;
    metadataTimeout = setTimeout(() => request.abort(), 7000);
    try {
      const response = await fetch(metaUrl, {
        cache: "no-store",
        credentials: "omit",
        signal: request.signal,
        headers: { Accept: "application/json,text/plain,*/*" },
      });
      if (!response.ok) throw new Error("Metadata unavailable");
      const text = await response.text();
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        const wrapped = text.match(/^[^(]*\((.*)\)\s*;?$/s);
        if (!wrapped) throw new Error("Invalid metadata");
        data = JSON.parse(wrapped[1]);
      }
      if (destroyed || request.signal.aborted || request !== metadataRequest)
        return;
      metadata = parseMetadata(data);
      refreshArtwork();
      if (!playing && !wantedPlaying && !loading) {
        if (metadata.online === false) setMode("offline", "error");
        else if (stateKey === "loadingInfo" || stateKey === "offline")
          setMode("ready");
      }
      emit();
    } catch {
      if (!destroyed && request === metadataRequest) {
        if (expireMetadata()) emit();
        if (stateKey === "loadingInfo") setMode("ready");
      }
    } finally {
      if (request === metadataRequest) {
        clearTimeout(metadataTimeout);
        metadataTimeout = undefined;
        metadataRequest = null;
      }
    }
  };
  const publishBars = (bars: readonly VisualizerBar[]) => {
    if (!destroyed) options.onVisualization?.(bars);
  };
  const refreshVisualization = () => {
    if (!visualizationSamples) return;
    // captureStream samples are before the element's volume/mute adjustment.
    // Scale once here so every shared waveform reflects the player controls.
    const gain = muted ? 0 : volume;
    publishBars(visualizationSamples.map(bar => ({
      height: 4 + (bar.height - 4) * gain,
      opacity: 0.45 + (bar.opacity - 0.45) * gain,
    })));
  };
  const idleBars = () => {
    visualizationSamples = null;
    publishBars(IDLE_VISUALIZER_BARS);
  };
  const stopViz = () => {
    visualizationVersion++;
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    streamVisualizer?.dispose();
    streamVisualizer = null;
    idleBars();
  };
  const fallbackViz = (version: number) => {
    if (version !== visualizationVersion) return;
    // The callback no longer owns a pending frame. A canceled older callback
    // must not clear the sentinel belonging to a newer visualization.
    animationFrame = 0;
    if (destroyed || !playing || reducedMotion?.matches || document.visibilityState === "hidden") {
      stopViz();
      return;
    }
    const now = performance.now() / 120;
    const measured = streamVisualizer?.read(IDLE_VISUALIZER_BARS.length);
    visualizationSamples = measured ?? IDLE_VISUALIZER_BARS.map((_, index) => {
      const bass = (Math.sin(now * 0.68 + index * 0.52) + 1) / 2;
      const mid = (Math.sin(now * 0.96 + index * 0.87) + 1) / 2;
      const hit = (Math.sin(now * 0.31 + index * 1.71) + 1) / 2;
      return {
        height: 5 + (bass * 0.5 + mid * 0.35 + hit * 0.15) * 27,
        opacity: 0.55 + bass * 0.4,
      };
    });
    refreshVisualization();
    animationFrame = requestAnimationFrame(() => fallbackViz(version));
  };
  const startViz = () => {
    if (!playing || reducedMotion?.matches || document.visibilityState === "hidden") {
      stopViz();
      return;
    }
    // Native playing, media progress and the play promise can all confirm one
    // connection. Keep its capture stream, AudioContext and RAF alive once.
    if (animationFrame) return;
    streamVisualizer ??= audio ? createStreamVisualizer(audio) : null;
    const version = visualizationVersion;
    animationFrame = requestAnimationFrame(() => fallbackViz(version));
  };
  const clearRecoveryTimeout = () => {
    clearTimeout(recoveryTimeout);
    recoveryTimeout = undefined;
    requiredReloadPending = false;
    recoveryPreservesAttempt = false;
  };
  const clearNativePause = () => {
    clearTimeout(nativePauseTimeout);
    nativePauseTimeout = undefined;
    nativePauseVersion++;
  };
  const cancelAttempt = () => {
    const cancel = cancelPlayAttempt;
    cancelPlayAttempt = null;
    cancel?.();
    playPromise = null;
    playAttemptStartedAt = null;
  };
  const mediaTime = () => typeof audio?.currentTime === "number" && Number.isFinite(audio.currentTime)
    ? audio.currentTime : null;
  const resetProgress = () => {
    attemptHasProgress = false;
    lastMediaTime = mediaTime();
    lastProgressAt = Date.now();
    stableSince = null;
  };
  const resetBufferingEpisodes = () => {
    bufferingEpisodeMediaTime = null;
  };
  const noteRecovery = (reason: string) => {
    if (recoveryReason !== null) return;
    attemptHasProgress = false;
    recoveryReason = reason;
    recoveryStartedAt = Date.now();
    recoveryAttempts = 0;
  };
  const clearRecovery = () => {
    recoveryReason = null;
    recoveryStartedAt = null;
    recoveryAttempts = 0;
  };
  const sessionInterrupted = () => {
    try { return browserAudioSession?.state === "interrupted"; } catch { return false; }
  };
  const canClassifyNativePause = () => {
    try {
      const state = browserAudioSession?.state;
      return state === "active" || state === "inactive";
    }
    catch { return false; }
  };
  const suspendForInterruption = () => {
    if (destroyed || !wantedPlaying || interruptionPending) return;
    clearNativePause();
    noteRecovery("interruption");
    diagnostics.record("interruption", "warn", {
      source: "audio-session",
      state: "interrupted",
      confirmedPlayback: hasConfirmedPlayback,
      ...nativePlaybackDetails(),
    });
    interruptionPending = true;
    nativeResumePending = false;
    resetBufferingEpisodes();
    needsFreshConnection = true;
    playing = false;
    buffering = false;
    stableSince = null;
    generation++;
    clearRecoveryTimeout();
    clearInterval(watchdogInterval);
    watchdogInterval = undefined;
    cancelAttempt();
    stopViz();
    // Keep listening intent and the playback category so the browser can
    // return audio focus after a call. Do not retry while the call owns it.
    setMode("paused");
  };
  const beginConnectionBuffering = (reason: string, newEpisode = false) => {
    const wasBuffering = buffering;
    buffering = true;
    playing = false;
    stableSince = null;
    stopViz();
    if (!wasBuffering || newEpisode) diagnostics.record("buffering", "warn", {
      reason,
      restartRequested: true,
      online: !networkOffline,
      ...nativePlaybackDetails(),
    });
    setMode(networkOffline ? "offline" : "buffering", "loading");
  };
  const captureNativePauseDuration = () => {
    if (nativePauseStartedAt === null) return;
    resumedNativePauseDurationMs = Math.max(0, performance.now() - nativePauseStartedAt);
    nativePauseStartedAt = null;
  };
  const markPlaying = () => {
    if (sessionInterrupted()) { suspendForInterruption(); return; }
    if (nativeResumePending) return;
    // An underflow requests a fresh connection even if a queued media
    // event briefly reports recovery before the zero-delay retry runs.
    if (requiredReloadPending) return;
    // A queued playing/timeupdate event can arrive after readiness has fallen.
    // Keep the deadline and recovery state until native media can play ahead.
    if (!audio || audio.paused || audio.error || audio.ended || audio.readyState < 3) return;
    // A ready element or fulfilled play promise can still have a frozen clock.
    // Only native progress confirms that the recovery attempt has succeeded.
    if (recoveryReason !== null && !attemptHasProgress) return;
    // iOS can emit playing at HAVE_FUTURE_DATA while still stopped at the
    // underflow position. Preserve buffering until output time moves or native
    // readiness reaches HAVE_ENOUGH_DATA; a queued event alone is insufficient.
    if (buffering && bufferingEpisodeMediaTime !== null && audio.readyState < 4) {
      const current = mediaTime();
      if (current === null || current <= bufferingEpisodeMediaTime + 0.01) return;
    }
    clearNativePause();
    const wasPlaying = playing;
    const nativePauseDurationMs = resumedNativePauseDurationMs
      ?? (nativePauseStartedAt === null ? null : Math.max(0, performance.now() - nativePauseStartedAt));
    if (nativePauseDurationMs !== null) {
      nativeResumeCount++;
      nativePauseStartedAt = null;
      resumedNativePauseDurationMs = null;
    }
    const recoveredFrom = recoveryReason;
    const recoveryAttemptCount = recoveredFrom ? recoveryAttempts : 0;
    const recoveryDurationMs = recoveredFrom && recoveryStartedAt !== null
      ? Math.max(0, Date.now() - recoveryStartedAt) : null;
    const firstConfirmedPlayback = !hasConfirmedPlayback;
    const startupMs = startupRequestedAt === null ? null : Math.max(0, Date.now() - startupRequestedAt);
    startupRequestedAt = null;
    // Actual media events/progress also establish success if a browser leaves
    // its play() promise pending after audio has already started.
    cancelPlayAttempt?.();
    hasConfirmedPlayback = true;
    interruptionPending = false;
    needsFreshConnection = false;
    buffering = false;
    bufferingEpisodeMediaTime = null;
    clearRecoveryTimeout();
    clearRecovery();
    playing = true;
    watchPlayback();
    setMode("onAir", "playing");
    if (!wasPlaying) {
      if (recoveredFrom) {
        diagnostics.record("recovery-succeeded", "info", {
          reason: recoveredFrom,
          attempts: recoveryAttemptCount,
          downtimeMs: recoveryDurationMs,
          nativePauseDurationMs,
          ...nativePlaybackDetails(),
        });
      }
      diagnostics.record("playback-started", "info", {
        confirmedPlayback: true,
        recoveryConfirmation: Boolean(recoveredFrom && !firstConfirmedPlayback),
        ...(startupMs === null ? {} : { startupMs }),
        nativePauseDurationMs,
        ...nativePlaybackDetails(),
      });
    }
    startViz();
  };
  const observeProgress = () => {
    const current = mediaTime();
    if (current === null) return false;
    const advanced = lastMediaTime !== null && current > lastMediaTime + 0.01;
    lastMediaTime = current;
    if (!advanced) return false;
    const now = Date.now();
    if (audio && !audio.paused && !audio.error && !audio.ended && audio.readyState >= 3)
      attemptHasProgress = true;
    lastProgressAt = now;
    stableSince ??= now;
    if (now - stableSince >= STREAM_RECOVERY.stablePlaybackMs) {
      retryDelay = STREAM_RECOVERY.retryDelayMs;
      if (reconnectAttempts > 0) { reconnectAttempts = 0; emit(); }
    }
    // A browser may resume buffered playback without a new `playing` event.
    if (wantedPlaying && audio && !audio.paused && !audio.error && !audio.ended
      && (!playing || buffering || recoveryTimeout !== undefined)) markPlaying();
    return true;
  };
  const stopListening = (
    key: string,
    nextMode: PlaybackMode = "idle",
    pauseSource: "native" | "user" | "media-session" = "native",
  ) => {
    // The browser may already have queued a native resume for after the call.
    // An explicit controller Play can clear this cancellation; that queued
    // event must not override the listener's intervening Pause.
    const wasWantedPlaying = wantedPlaying;
    const wasRecovering = recoveryReason !== null;
    blockNativeInterruptionResume ||= nativeResumePending || resumedNativePauseDurationMs !== null
      || recoveryReason === "native-pause" || interruptionPending || sessionInterrupted()
      || pauseSource !== "native" && wasWantedPlaying && Boolean(audio?.paused);
    clearNativePause();
    wantedPlaying = false;
    nativeResumePending = false;
    interruptionPending = false;
    needsFreshConnection = Boolean(audio);
    playing = false;
    buffering = false;
    resetBufferingEpisodes();
    generation++;
    clearRecoveryTimeout();
    clearInterval(watchdogInterval);
    watchdogInterval = undefined;
    cancelAttempt();
    stopViz();
    nativePauseStartedAt = null;
    resumedNativePauseDurationMs = null;
    restoreAudioSession();
    clearRecovery();
    startupRequestedAt = null;
    if (key === "paused" && wasWantedPlaying) {
      diagnostics.record("playback-paused", "info", {
        source: pauseSource,
        recovering: wasRecovering,
        confirmedPlayback: hasConfirmedPlayback,
        resumePolicy: 'explicit-play-required',
        ...nativePlaybackDetails(),
      });
    } else if (nextMode === "error") {
      diagnostics.record("playback-failed", "error", {
        reason: key,
        recovering: wasRecovering,
        confirmedPlayback: hasConfirmedPlayback,
        online: !networkOffline,
      });
    }
    setMode(key, nextMode);
  };
  const awaitNativeResume = () => {
    if (destroyed || !wantedPlaying || nativeResumePending) return;
    clearNativePause();
    noteRecovery("native-pause");
    nativeResumePending = true;
    needsFreshConnection = true;
    playing = false;
    buffering = false;
    resetBufferingEpisodes();
    stableSince = null;
    generation++;
    clearRecoveryTimeout();
    clearInterval(watchdogInterval);
    watchdogInterval = undefined;
    cancelAttempt();
    stopViz();
    diagnostics.record("playback-paused", "info", {
      source: "native",
      recovering: true,
      confirmedPlayback: hasConfirmedPlayback,
      resumePolicy: "await-native-resume",
      ...nativePlaybackDetails(),
    });
    diagnostics.record("recovery-scheduled", "warn", {
      reason: recoveryReason || "native-pause",
      attempt: recoveryAttempts + 1,
      delayMs: null,
      waitingForNativeResume: true,
      online: !networkOffline,
      ...nativePlaybackDetails(),
    });
    // A native Pause can be a headset action or an unreported phone call.
    // Preserve recovery intent without requesting focus while it stays paused.
    setMode("paused");
  };
  const classifyNativePause = () => {
    // Native media can pause before Audio Session reports the interruption.
    // Keep that short ordering window separate from explicit Pause commands.
    if (nativePauseTimeout !== undefined) return;
    const version = ++nativePauseVersion;
    playing = false;
    buffering = false;
    resetBufferingEpisodes();
    needsFreshConnection = true;
    stableSince = null;
    generation++;
    clearRecoveryTimeout();
    clearInterval(watchdogInterval);
    watchdogInterval = undefined;
    cancelAttempt();
    stopViz();
    nativePauseTimeout = setTimeout(() => {
      if (destroyed || version !== nativePauseVersion || !wantedPlaying) return;
      nativePauseTimeout = undefined;
      if (sessionInterrupted()) suspendForInterruption();
      else if (audio && !audio.paused && !audio.error && !audio.ended) {
        // Native output can resume while JavaScript media events are delayed.
        // Keep that connection instead of converting its old pause into Stop.
        resumeNativeRecovery(true);
        if (!observeProgress()) resetProgress();
        watchPlayback();
        if (audio.readyState >= 3) markPlaying();
        else enterBuffering("waiting");
        if (!playing && recoveryReason !== null)
          scheduleReconnect(Math.max(STREAM_RECOVERY.bufferingTimeoutMs, retryDelay), recoveryReason, false, true);
      }
      else awaitNativeResume();
    }, STREAM_RECOVERY.nativePauseGraceMs);
    setMode("paused");
  };
  // Chrome can use MEDIA_ERR_SRC_NOT_SUPPORTED/NotSupportedError for an
  // offline or failed HTTP request too. A previously working stream retains
  // retry intent. On initial failure, try each configured route before treating
  // an online format rejection as terminal: it may be a blocked stream port.
  const unsupportedFormat = () => {
    if (networkOffline || hasConfirmedPlayback) return false;
    unsupportedSources.add(sourceIndex);
    return unsupportedSources.size >= sources.length;
  };
  const scheduleReconnect = (delay: number = retryDelay, reason = "playback", requireReload = false, preserveAttempt = false) => {
    if (destroyed || !wantedPlaying || nativeResumePending) return;
    if (recoveryTimeout !== undefined) {
      // A known native failure no longer needs the buffer-fill grace period.
      // Replace that deadline with normal retry backoff; duplicate failures or
      // waiting events keep sharing their already scheduled retry.
      if (preserveAttempt || !recoveryPreservesAttempt) return;
      clearRecoveryTimeout();
    }
    if (sessionInterrupted()) { suspendForInterruption(); return; }
    if (interruptionPending || nativePauseTimeout !== undefined) return;
    const wasRecovering = recoveryReason !== null;
    if (!wasRecovering) {
      attemptHasProgress = false;
      recoveryReason = reason;
      recoveryStartedAt = Date.now();
      recoveryAttempts = 0;
    }
    // A buffering deadline gives the current fresh connection time to fill.
    // Its waiting events must not cancel its pending native/library play.
    if (!preserveAttempt) {
      generation++;
      cancelAttempt();
    }
    requiredReloadPending = requireReload;
    recoveryPreservesAttempt = preserveAttempt;
    playing = false;
    buffering = true;
    stableSince = null;
    stopViz();
    setMode(networkOffline ? "offline" : "reconnecting", "loading");
    // Offline is a retry hint, not a permanent disable: devices can misreport it.
    const wait = networkOffline ? Math.max(delay, STREAM_RECOVERY.maxRetryDelayMs) : delay;
    diagnostics.record("recovery-scheduled", "warn", {
      reason: recoveryReason || reason,
      attempt: recoveryAttempts + 1,
      delayMs: wait,
      online: !networkOffline,
      ...nativePlaybackDetails(),
    });
    recoveryTimeout = setTimeout(() => {
      recoveryTimeout = undefined;
      const mustReload = requiredReloadPending;
      requiredReloadPending = false;
      recoveryPreservesAttempt = false;
      if (destroyed || !wantedPlaying || nativePauseTimeout !== undefined) return;
      if (!mustReload && observeProgress() && playing) return;
      void startPlayback(true, false, true);
    }, wait);
  };
  const checkPlayback = () => {
    if (destroyed || !wantedPlaying || !audio) return;
    if (sessionInterrupted()) { suspendForInterruption(); return; }
    if (nativeResumePending) {
      if (audio.paused || audio.error || audio.ended) return;
      resumeNativeRecovery();
    }
    if (nativePauseTimeout !== undefined) return;
    // A frozen page can miss the focus-return event even though the native
    // Audio Session now reports active. Reconcile that confirmed state before
    // leaving recovery suspended; inactive still does not grant audio focus.
    if (interruptionPending) { onAudioSessionChange(); return; }
    // Sample native playback first: background JavaScript timers can be suspended
    // for minutes even though the phone has continued to play healthy audio.
    if (observeProgress()) return;
    if ((buffering || mediaTime() !== null) && Date.now() - lastProgressAt >= STREAM_RECOVERY.stallTimeoutMs)
      scheduleReconnect(undefined, "stalled");
  };
  const watchPlayback = () => {
    if (watchdogInterval === undefined)
      watchdogInterval = setInterval(checkPlayback, STREAM_RECOVERY.watchdogIntervalMs);
  };
  const enterBuffering = (reason: "waiting" | "stalled") => {
    if (!wantedPlaying || !audio || audio.paused || audio.error || audio.ended || reloadingAudio) return;
    if (sessionInterrupted()) { suspendForInterruption(); return; }
    if (nativeResumePending) resumeNativeRecovery();
    if (interruptionPending || nativePauseTimeout !== undefined) return;
    observeProgress();
    const wasBuffering = buffering;
    if (!wasBuffering) bufferingEpisodeMediaTime = playing ? mediaTime() : null;
    // Enter recovery immediately for Start and Resume as well as established
    // playback. A fresh retry's waiting event belongs to its existing deadline.
    const restartRequested = audio.readyState < 4 && recoveryReason === null;
    buffering = true;
    playing = false;
    stableSince = null;
    stopViz();
    if (!wasBuffering) diagnostics.record("buffering", "warn", {
      reason,
      restartRequested,
      online: !networkOffline,
      ...nativePlaybackDetails(),
    });
    setMode(networkOffline ? "offline" : "buffering", "loading");
    if (restartRequested) scheduleReconnect(0, "buffering", true);
    else if (audio.readyState < 4 && recoveryReason !== null)
      scheduleReconnect(Math.max(STREAM_RECOVERY.bufferingTimeoutMs, retryDelay), recoveryReason, false, true);
  };
  const resumeNativeRecovery = (observedNativeResume = false) => {
    const resuming = observedNativeResume || nativeResumePending || nativePauseTimeout !== undefined
      || nativePauseStartedAt !== null && recoveryReason === null
      || hasConfirmedPlayback && !wantedPlaying;
    if (!resuming) return;
    if (!wantedPlaying) {
      reconnectAttempts = 0;
      retryDelay = STREAM_RECOVERY.retryDelayMs;
      startupRequestedAt = Date.now();
    }
    wantedPlaying = true;
    nativeResumePending = false;
    clearNativePause();
    captureNativePauseDuration();
    noteRecovery("native-pause");
    resetProgress();
    playing = false;
    watchPlayback();
    beginConnectionBuffering(recoveryReason || "native-pause", true);
    scheduleReconnect(0, recoveryReason || "native-pause", true);
  };
  const releaseAudio = () => {
    const previous = audio;
    audio = null;
    nativeVolume = null;
    audioCleanup?.();
    audioCleanup = null;
    if (previous) {
      previous.pause();
      previous.removeAttribute("src");
      previous.load();
    }
  };
  const recordMediaFailure = (code: number | undefined) => {
    diagnostics.record("playback-failed", "warn", {
      reason: `media-error-${code ?? "unknown"}`,
      confirmedPlayback: hasConfirmedPlayback,
      recovering: recoveryReason !== null,
      online: !networkOffline,
      ...nativePlaybackDetails(),
    });
  };
  const makeAudio = () => {
    // Keep native media output independent of JavaScript animation and Web Audio
    // contexts, which browsers can suspend when the page enters the background.
    const element = new Audio();
    element.preload = "none";
    writeVolume(element);
    const cleanups: (() => void)[] = [];
    const bind = (
      event: keyof HTMLMediaElementEventMap,
      handler: () => void,
    ) => {
      const guarded = () => {
        if (!destroyed && audio === element) handler();
      };
      element.addEventListener(event, guarded);
      cleanups.push(() => element.removeEventListener(event, guarded));
    };
    bind("volumechange", () => {
      if (syncingVolume || nativeVolume?.element !== element) return;
      const previous = nativeVolume;
      const nextVolume = element.volume;
      const nextMuted = element.muted;
      const volumeChanged = Number.isFinite(nextVolume) && nextVolume !== previous.volume;
      const muteChanged = nextMuted !== previous.muted;
      if (!volumeChanged && !muteChanged) return;
      let changed = false;
      // Only native deltas count. A fixed native reading of 1 does not reveal
      // system volume and must not replace a lower website volume preference.
      if (volumeChanged) {
        const bounded = Math.max(0, Math.min(1, nextVolume));
        if (volume !== bounded) { volume = bounded; changed = true; }
      }
      if (muteChanged && muted !== nextMuted) {
        muted = nextMuted;
        changed = true;
      }
      // Release only zero-volume safety mute when native volume rises, and
      // reassert it if a native unmute arrives while volume is still zero.
      syncVolume();
      if (changed) {
        refreshVisualization();
        emit();
      }
    });
    bind("loadstart", () => {
      if (wantedPlaying) setMode(networkOffline ? "offline" : recoveryReason ? "reconnecting" : "connecting", "loading");
    });
    bind("emptied", () => {
      // load() resets the native clock after the new attempt was initialized.
      // Compare its first progress sample with that new resource's zero time.
      if (wantedPlaying) resetProgress();
    });
    bind("play", () => {
      // Native lock-screen controls can resume the element directly in browsers
      // without custom Media Session actions. Ignore an obsolete queued event.
      if (element.paused) return;
      if (blockNativeInterruptionResume) { element.pause(); return; }
      if (sessionInterrupted()) { suspendForInterruption(); return; }
      resumeNativeRecovery();
      clearNativePause();
      claimAudioSession();
      if (!wantedPlaying) {
        reconnectAttempts = 0;
        retryDelay = STREAM_RECOVERY.retryDelayMs;
        startupRequestedAt = Date.now();
        resetProgress();
      }
      wantedPlaying = true;
      watchPlayback();
      if (!playing) setMode(networkOffline ? "offline" : recoveryReason ? "reconnecting" : "connecting", "loading");
    });
    bind("waiting", () => {
      enterBuffering("waiting");
    });
    bind("stalled", () => {
      // Fetching may stall while buffered audio is still playing normally.
      if (!wantedPlaying) return;
      observeProgress();
      if (element.readyState < 3 || !playing) {
        enterBuffering("stalled");
      }
    });
    bind("playing", () => {
      if (sessionInterrupted()) { suspendForInterruption(); return; }
      if (blockNativeInterruptionResume || !wantedPlaying || element.paused) {
        element.pause();
        return;
      }
      if (element.error || element.ended) return;
      resumeNativeRecovery();
      observeProgress();
      markPlaying();
    });
    bind("timeupdate", () => { if (wantedPlaying) observeProgress(); });
    bind("pause", () => {
      // A queued pause from an earlier attempt must not cancel a later resume.
      if (!element.paused || reloadingAudio) return;
      if (!wantedPlaying && mode === "error") return;
      if (wantedPlaying && !element.error && !element.ended) nativePauseStartedAt ??= performance.now();
      if (wantedPlaying && sessionInterrupted()) { suspendForInterruption(); return; }
      if (wantedPlaying && interruptionPending) return;
      // A failed connection can queue pause before error. Retain recovery
      // intent rather than misclassifying it as the listener pressing Pause.
      if (wantedPlaying && element.error && recoveryTimeout === undefined) {
        nativeResumePending = false;
        if (element.error.code === 4 && unsupportedFormat()) {
          recordMediaFailure(element.error.code);
          stopListening("streamError", "error");
        }
        else scheduleReconnect(undefined, element.error.code === 4 ? "media-error-4" : "media-error");
        return;
      }
      // Native EOF queues pause before ended. A later headset/OS pause while
      // a retry is already pending still cancels the listener's intent.
      if (wantedPlaying && element.ended && recoveryTimeout === undefined) {
        nativeResumePending = false;
        scheduleReconnect(undefined, "ended");
        return;
      }
      if (wantedPlaying && !element.error && !element.ended && canClassifyNativePause()) {
        classifyNativePause();
        return;
      }
      awaitNativeResume();
    });
    bind("error", () => {
      if (!wantedPlaying) return;
      nativeResumePending = false;
      clearNativePause();
      const code = element.error?.code;
      recordMediaFailure(code);
      if (code === 4 && unsupportedFormat()) stopListening("streamError", "error");
      else {
        scheduleReconnect(undefined, code === 4 ? "media-error-4" : "media-error");
      }
    });
    bind("ended", () => {
      if (wantedPlaying) {
        nativeResumePending = false;
        clearNativePause();
        scheduleReconnect(undefined, "ended");
      }
    });
    audioCleanup = () => cleanups.forEach((cleanup) => cleanup());
    return element;
  };
  const engine = createShakaAudio({
    audio: () => audio ??= makeAudio(),
    source: sources[0] || '',
    onLoading: value => { reloadingAudio = value; },
    onError: code => {
      if (destroyed || !wantedPlaying || reloadingAudio || recoveryTimeout !== undefined && !recoveryPreservesAttempt) return;
      nativeResumePending = false;
      clearNativePause();
      diagnostics.record('playback-failed', 'warn', { reason: `shaka-error-${code}` });
      scheduleReconnect(undefined, 'shaka-error');
    },
  });
  const startPlayback = (reload = false, explicit = false, failover = false, trigger: 'user' | 'media-session' | 'recovery' | 'restart' = 'recovery'): Promise<void> => {
    if (destroyed) return Promise.resolve();
    if (!explicit && nativeResumePending) return Promise.resolve();
    nativeResumePending = false;
    if (!explicit && nativePauseTimeout !== undefined) return Promise.resolve();
    clearNativePause();
    // A new application request is distinct from the browser restoring its
    // existing native connection after a pause.
    nativePauseStartedAt = null;
    resetBufferingEpisodes();
    if (!sources.length) {
      diagnostics.record("playback-failed", "error", { reason: "missing-stream-url" });
      setMode("addStreamUrl", "error");
      return Promise.resolve();
    }
    clearRecoveryTimeout();
    cancelAttempt();
    wantedPlaying = true;
    if (!explicit && sessionInterrupted()) { suspendForInterruption(); return Promise.resolve(); }
    interruptionPending = false;
    claimAudioSession();
    // Switch routes only when a failed request is actually retried. Connectivity
    // hints and phone interruptions must not disturb a healthy connection.
    if (failover && !networkOffline && sources.length > 1) sourceIndex = (sourceIndex + 1) % sources.length;
    if (!audio) audio = makeAudio();
    const element = audio,
      attempt = ++generation;
    if (!explicit && recoveryReason !== null) {
      recoveryAttempts += 1;
      reconnectAttempts += 1;
      retryDelay = Math.min(STREAM_RECOVERY.retryDelayMs * 2 ** Math.min(reconnectAttempts, 4), STREAM_RECOVERY.maxRetryDelayMs);
    }
    diagnostics.record("playback-attempt", "info", {
      reload,
      explicit,
      trigger,
      recovering: recoveryReason !== null,
      attempt: recoveryAttempts,
      retryDelayMs: retryDelay,
      online: !networkOffline,
      sourceIndex,
      sourceCount: sources.length,
      ...nativePlaybackDetails(),
    });
    playAttemptStartedAt = Date.now();
    playing = false;
    resetProgress();
    watchPlayback();
    if (recoveryReason !== null) beginConnectionBuffering(recoveryReason, explicit);
    else {
      buffering = false;
      setMode(networkOffline ? "offline" : reload ? "reconnecting" : "connecting", "loading");
    }
    let timeout: ReturnType<typeof setTimeout> | undefined;
    let cancel!: () => void;
    const deadline = new Promise<void>((resolve, reject) => {
      cancel = () => { clearTimeout(timeout); resolve(); };
      timeout = setTimeout(() => reject(new Error("Playback timed out")), STREAM_RECOVERY.playAttemptTimeoutMs);
    });
    cancelPlayAttempt = cancel;
    let enginePlay: Promise<void>;
    try {
      enginePlay = engine.play(sources[sourceIndex], Boolean(reload || needsFreshConnection || element.error || element.ended),
        () => !destroyed && wantedPlaying && generation === attempt && audio === element);
    } catch (error) { enginePlay = Promise.reject(error); }
    // Canceling/reloading native media can leave an obsolete play promise pending.
    // A deadline and generation guard keep it from blocking every future retry.
    const pending = Promise.race([enginePlay, deadline])
      .then(() => {
        if (destroyed || !wantedPlaying || generation !== attempt || audio !== element) return;
        // A resolved play promise can overtake a queued pause/error/waiting
        // event. Only healthy native output confirms this attempt; its real
        // events or the existing stall watchdog retain responsibility otherwise.
        if (element.paused || element.error || element.ended || element.readyState < 3) return;
        markPlaying();
      })
      .catch((error) => {
        if (destroyed || !wantedPlaying || generation !== attempt) return;
        const errorName = typeof error?.name === "string" ? error.name : "PlaybackError";
        diagnostics.record("playback-failed", "warn", {
          reason: errorName,
          confirmedPlayback: hasConfirmedPlayback,
          recovering: recoveryReason !== null,
          online: !networkOffline,
        });
        if (sessionInterrupted()) suspendForInterruption();
        else if (error?.name === "NotAllowedError") stopListening("pressPlay", "error");
        else if (error?.name === "AbortError" && !hasConfirmedPlayback) stopListening("paused");
        else if ((error?.name === "NotSupportedError" || element.error?.code === 4) && unsupportedFormat()) stopListening("streamError", "error");
        else scheduleReconnect(undefined, errorName === "NetworkError" ? "network-error" : "play-rejected");
      })
      .finally(() => {
        clearTimeout(timeout);
        if (cancelPlayAttempt === cancel) cancelPlayAttempt = null;
        if (playPromise === pending) {
          playPromise = null;
          playAttemptStartedAt = null;
        }
      });
    playPromise = pending;
    // This timer survives a play() promise resolving without output progress.
    // Give each fresh connection a fill window; never reload it on every wait.
    if (generation === attempt && wantedPlaying && recoveryReason !== null)
      scheduleReconnect(Math.max(STREAM_RECOVERY.bufferingTimeoutMs, retryDelay), recoveryReason, false, true);
    return pending;
  };
  const play = (source: 'user' | 'media-session' = 'user'): Promise<void> => {
    if (destroyed) return Promise.resolve();
    nativePauseStartedAt = null;
    resumedNativePauseDurationMs = null;
    clearNativePause();
    blockNativeInterruptionResume = false;
    if (sessionInterrupted()) {
      // A notification Play is a new listener action. Let native playback
      // request focus once even if an interruption state has not cleared.
      // The OS still controls focus; automatic attempts remain suspended.
      reconnectAttempts = 0;
      retryDelay = STREAM_RECOVERY.retryDelayMs;
      startupRequestedAt = Date.now();
      return startPlayback(true, true, false, source);
    }
    // Notification actions can run while ordinary background timers remain
    // suspended. Sample native progress and expire old attempts here so Play
    // never depends on a watchdog/deadline getting its next timer callback.
    const advanced = observeProgress();
    const nativeHealthy = audio && !audio.paused && !audio.error && !audio.ended;
    const staleAttempt = playAttemptStartedAt !== null
      && Date.now() - playAttemptStartedAt >= STREAM_RECOVERY.playAttemptTimeoutMs;
    const stalled = !advanced && mediaTime() !== null
      && Date.now() - lastProgressAt >= STREAM_RECOVERY.stallTimeoutMs;
    if (playPromise && nativeHealthy && (advanced || !staleAttempt && !stalled)) return playPromise;
    if (!playPromise && playing && !buffering && nativeHealthy && !stalled) return Promise.resolve();
    const reload = staleAttempt || stalled || recoveryTimeout !== undefined || buffering
      || Boolean(hasConfirmedPlayback && audio?.paused);
    if (hasConfirmedPlayback && audio?.paused) noteRecovery("resume");
    reconnectAttempts = 0;
    retryDelay = STREAM_RECOVERY.retryDelayMs;
    unsupportedSources.clear();
    if (!hasConfirmedPlayback) sourceIndex = 0;
    startupRequestedAt = Date.now();
    return startPlayback(reload, true, false, source);
  };
  const restart = (): Promise<void> => {
    if (destroyed) return Promise.resolve();
    nativePauseStartedAt = null;
    resumedNativePauseDurationMs = null;
    clearNativePause();
    blockNativeInterruptionResume = false;
    reconnectAttempts = 0;
    retryDelay = STREAM_RECOVERY.retryDelayMs;
    unsupportedSources.clear();
    clearRecovery();
    noteRecovery("restart");
    stopViz();
    startupRequestedAt = Date.now();
    // Run inside the listener's tap: an advancing native clock cannot establish
    // audible output, and ordinary Play intentionally coalesces healthy media.
    return startPlayback(true, true, false, 'restart');
  };
  const pause = (source: "user" | "media-session" = "user") => {
    if (destroyed) return;
    // A real Pause during the ordering window cancels even a native resume
    // that the browser has already queued for a later interruption end.
    if (nativePauseTimeout !== undefined) blockNativeInterruptionResume = true;
    stopListening("paused", "idle", source);
    audio?.pause();
  };
  const setVolume = (value: number) => {
    if (destroyed) return;
    volume = Math.max(0, Math.min(1, Number(value) || 0));
    if (volume > 0) muted = false;
    syncVolume();
    refreshVisualization();
    emit();
  };
  const setMuted = (value: boolean) => {
    if (!destroyed) {
      muted = Boolean(value);
      syncVolume();
      refreshVisualization();
      emit();
    }
  };
  const setLabels = (next: Record<string, string>) => {
    if (destroyed) return;
    labels = { ...labels, ...next };
    emit();
  };
  const onMotionChange = () => (playing ? startViz() : stopViz());
  const onAudioSessionChange = () => {
    if (destroyed || !wantedPlaying) return;
    if (sessionInterrupted()) { suspendForInterruption(); return; }
    // Inactive does not grant audio focus. Only a confirmed end of the
    // interruption may resume automatically; explicit Pause always wins.
    if (!interruptionPending || browserAudioSession?.state !== "active") return;
    interruptionPending = false;
    resetProgress();
    watchPlayback();
    if (audio && !audio.paused && !audio.error && !audio.ended) {
      if (nativePauseStartedAt !== null) {
        resumeNativeRecovery(true);
        return;
      }
      // An interruption without a native Pause can preserve its connection.
      if (audio.readyState >= 3) markPlaying();
      if (!playing) scheduleReconnect(STREAM_RECOVERY.bufferingTimeoutMs, "interruption", false, true);
      return;
    }
    captureNativePauseDuration();
    void startPlayback(true);
  };
  const onVisibilityChange = () => {
    if (document.visibilityState === "hidden") stopViz();
    else {
      void fetchMetadata();
      checkPlayback();
      if (playing) startViz();
    }
  };
  const onOnline = () => {
    networkOffline = false;
    emit();
    void fetchMetadata();
    if (!wantedPlaying) return;
    if (nativeResumePending) { checkPlayback(); return; }
    if (nativePauseTimeout !== undefined) {
      if (sessionInterrupted()) suspendForInterruption();
      return;
    }
    if (!requiredReloadPending && observeProgress()) return;
    if (recoveryTimeout !== undefined) {
      const requireReload = requiredReloadPending;
      clearRecoveryTimeout();
      scheduleReconnect(0, "online", requireReload);
    } else {
      if (stateKey === "offline" && !playing) setMode(buffering ? "buffering" : "connecting", "loading");
      checkPlayback();
    }
  };
  const onOffline = () => {
    networkOffline = true;
    if (recoveryTimeout !== undefined) {
      const requireReload = requiredReloadPending;
      clearRecoveryTimeout();
      scheduleReconnect(undefined, "offline", requireReload);
    } else if (wantedPlaying && !playing) setMode("offline", "loading");
    else emit();
  };
  const onFocus = () => {
    if (document.visibilityState === "hidden") return;
    checkPlayback();
    if (playing) startViz();
  };
  const stopWindowEvents: (() => void)[] = [];
  const stopPlayerDebug = installPlayerDebug(getPlaybackSnapshot, () => diagnostics.getEntries(), { restart });
  const controller: ShoutstreamPlayerController = {
    play,
    restart,
    pause,
    togglePlay: () =>
      nativeResumePending ? play() : playing || wantedPlaying ? (pause(), Promise.resolve()) : play(),
    setVolume,
    setMuted,
    setLabels,
    onArtworkError,
    getDiagnostics: () => diagnostics.getEntries(),
    getPlaybackSnapshot,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      nativeResumePending = false;
      nativePauseStartedAt = null;
      resumedNativePauseDurationMs = null;
      resetBufferingEpisodes();
      stopPlayerDebug();
      wantedPlaying = false;
      playing = false;
      generation++;
      clearNativePause();
      clearRecoveryTimeout();
      clearInterval(watchdogInterval);
      cancelAttempt();
      clearInterval(metadataInterval);
      clearTimeout(metadataTimeout);
      metadataRequest?.abort();
      stopViz();
      clearRecovery();
      reducedMotion?.removeEventListener?.("change", onMotionChange);
      stopWindowEvents.forEach((stop) => stop());
      try { browserAudioSession?.removeEventListener?.("statechange", onAudioSessionChange); } catch { /* Optional API. */ }
      restoreAudioSession();
      engine.destroy();
      releaseAudio();
    },
  };
  reducedMotion?.addEventListener?.("change", onMotionChange);
  stopWindowEvents.push(
    useEventListener(document, "visibilitychange", onVisibilityChange),
    // Chromium can thaw a background page without making it visible first.
    useEventListener(document, "resume", checkPlayback),
    useEventListener(window, "online", onOnline),
    useEventListener(window, "offline", onOffline),
    useEventListener(window, "pageshow", onVisibilityChange),
    useEventListener(window, "focus", onFocus),
  );
  try { browserAudioSession?.addEventListener?.("statechange", onAudioSessionChange); } catch { /* Optional API. */ }
  idleBars();
  if (sources.length) engine.prepare();
  refreshArtwork();
  if (metaUrl) {
    setMode("loadingInfo");
    void fetchMetadata();
    metadataInterval = setInterval(fetchMetadata, 15000);
  }
  emit();
  return controller;
}
