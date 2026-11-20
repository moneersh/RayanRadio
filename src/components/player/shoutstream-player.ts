export interface ShoutstreamPlayerConfig {
  name?: string;
  src?: string;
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
  volume: number;
  status: string;
  mode: "idle" | "loading" | "playing" | "error";
  artist: string;
  stationName: string;
  artwork: string;
  currentTrack: { title: string; image?: string } | null;
}

export interface ShoutstreamPlayerController {
  play(): Promise<void>;
  pause(): void;
  togglePlay(): Promise<void>;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setLabels(labels: Record<string, string>): void;
  onArtworkError(): void;
  destroy(): void;
}

export interface ShoutstreamPlayerOptions {
  labels?: Record<string, string>;
  volume?: number;
  muted?: boolean;
  onState?: (state: ShoutstreamPlaybackState) => void;
  onVisualization?: (bars: readonly VisualizerBar[]) => void;
}

interface StreamMetadata {
  title?: string;
  artist?: string;
  art?: string;
  station?: string;
  online?: boolean | null;
}

type MetadataPath = readonly string[];
type PlaybackMode = ShoutstreamPlaybackState["mode"];

// Audio and stream metadata only. Vue owns all markup, styling and UI state.
export const DEFAULT_SHOUTSTREAM_CONFIG: Readonly<
  Required<ShoutstreamPlayerConfig>
> = Object.freeze({
  name: "Rayan FM 90.2",
  src: "https://broadcast.shoutstream.co.uk/stream/8078/stream",
  meta: "https://broadcast.shoutstream.co.uk:2020/json/stream/8078",
  logo: "/assets/logos/RayanGoogleProfile.png",
});

export const IDLE_VISUALIZER_BARS: readonly VisualizerBar[] = Object.freeze(
  [9, 14, 19, 11, 23, 16, 27, 13, 21, 17, 25, 12, 20, 15].map((height) =>
    Object.freeze({ height, opacity: 0.45 }),
  ),
);

export function createShoutstreamPlayer(
  config: ShoutstreamPlayerConfig = DEFAULT_SHOUTSTREAM_CONFIG,
  options: ShoutstreamPlayerOptions = {},
): ShoutstreamPlayerController {
  const settings = { ...DEFAULT_SHOUTSTREAM_CONFIG, ...config };
  const cleanUrl = (value: unknown) =>
    /^https?:\/\/[^\s]+$/i.test(String(value || "")) ? String(value) : "";
  const name = String(settings.name || DEFAULT_SHOUTSTREAM_CONFIG.name).slice(
    0,
    80,
  );
  const src = cleanUrl(settings.src),
    metaUrl = cleanUrl(settings.meta);
  const logo = /^\/(?!\/)/.test(settings.logo || "")
    ? settings.logo
    : cleanUrl(settings.logo);
  let labels = { liveRadio: "Live radio", ...options.labels };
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
  let audioContext: AudioContext | null = null;
  let analyser: AnalyserNode | null = null;
  let frequencyData: Uint8Array<ArrayBuffer> | null = null;
  let animationFrame = 0,
    zeroFrames = 0;
  let triedPlain = false,
    wantedPlaying = false,
    generation = 0;
  let playPromise: Promise<void> | null = null;
  let fallbackPromise: Promise<void> | null = null;
  let metadataInterval: ReturnType<typeof setInterval> | undefined;
  let metadataRequest: AbortController | null = null;
  let metadataTimeout: ReturnType<typeof setTimeout> | undefined;
  let artworkCandidate = "",
    stateKey = "ready";
  let mode: PlaybackMode = "idle";
  let metadata: StreamMetadata = {};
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
  const syncVolume = () => {
    if (audio) {
      audio.volume = volume;
      audio.muted = muted;
    }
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
  const fetchMetadata = async () => {
    if (destroyed || !metaUrl) return;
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
      if (
        !destroyed &&
        request === metadataRequest &&
        stateKey === "loadingInfo"
      )
        setMode("ready");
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
  const idleBars = () => publishBars(IDLE_VISUALIZER_BARS);
  const stopViz = () => {
    if (animationFrame) cancelAnimationFrame(animationFrame);
    animationFrame = 0;
    idleBars();
  };
  const fallbackViz = () => {
    if (destroyed || !playing || reducedMotion?.matches) return;
    const now = performance.now() / 120;
    publishBars(
      IDLE_VISUALIZER_BARS.map((_, index) => {
        const bass = (Math.sin(now * 0.68 + index * 0.52) + 1) / 2;
        const mid = (Math.sin(now * 0.96 + index * 0.87) + 1) / 2;
        const hit = (Math.sin(now * 0.31 + index * 1.71) + 1) / 2;
        return {
          height: 5 + (bass * 0.5 + mid * 0.35 + hit * 0.15) * 27,
          opacity: 0.55 + bass * 0.4,
        };
      }),
    );
    animationFrame = requestAnimationFrame(fallbackViz);
  };
  const analyserViz = () => {
    if (destroyed || !playing || reducedMotion?.matches) return;
    if (!analyser || !frequencyData) return fallbackViz();
    const frequencySnapshot = frequencyData;
    analyser.getByteFrequencyData(frequencySnapshot);
    let total = 0;
    const usable = Math.min(frequencySnapshot.length, 96),
      count = IDLE_VISUALIZER_BARS.length;
    const bars = IDLE_VISUALIZER_BARS.map((_, index) => {
      const start = Math.floor((index * usable) / count),
        end = Math.max(start + 1, Math.floor(((index + 1) * usable) / count));
      let sum = 0;
      for (let i = start; i < end; i++) sum += frequencySnapshot[i];
      let value = sum / (end - start) / 255;
      total += value;
      value = Math.min(1, value * 1.45);
      return {
        height: 5 + Math.pow(value, 0.82) * 27,
        opacity: 0.48 + value * 0.5,
      };
    });
    publishBars(bars);
    zeroFrames = total / count < 0.004 ? zeroFrames + 1 : 0;
    if (zeroFrames > 40) {
      analyser = null;
      frequencyData = null;
      return fallbackViz();
    }
    animationFrame = requestAnimationFrame(analyserViz);
  };
  const startViz = () => {
    stopViz();
    zeroFrames = 0;
    if (!reducedMotion?.matches)
      animationFrame = requestAnimationFrame(
        analyser && frequencyData ? analyserViz : fallbackViz,
      );
  };
  const closeContext = () => {
    const previous = audioContext;
    audioContext = null;
    analyser = null;
    frequencyData = null;
    try {
      previous?.close()?.catch(() => {});
    } catch {
      /* Already closed. */
    }
  };
  const releaseAudio = () => {
    const previous = audio;
    audio = null;
    audioCleanup?.();
    audioCleanup = null;
    if (previous) {
      previous.pause();
      previous.removeAttribute("src");
      previous.load();
    }
  };
  const makeAudio = (useCors: boolean) => {
    const element = new Audio();
    element.preload = "none";
    if (useCors) element.crossOrigin = "anonymous";
    element.src = src;
    element.volume = volume;
    element.muted = muted;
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
    bind("loadstart", () => {
      if (wantedPlaying) setMode("connecting", "loading");
    });
    bind("waiting", () => {
      if (wantedPlaying) setMode("buffering", "loading");
    });
    bind("stalled", () => {
      if (wantedPlaying) setMode("reconnecting", "loading");
    });
    bind("playing", () => {
      if (!wantedPlaying) {
        element.pause();
        return;
      }
      playing = true;
      setMode("onAir", "playing");
      startViz();
    });
    bind("pause", () => {
      playing = false;
      stopViz();
      if (!wantedPlaying) setMode("paused");
    });
    bind("error", () => {
      if (!wantedPlaying) return;
      if (!triedPlain && element.crossOrigin) void switchToPlain();
      else {
        wantedPlaying = false;
        playing = false;
        stopViz();
        setMode("streamError", "error");
      }
    });
    audioCleanup = () => cleanups.forEach((cleanup) => cleanup());
    return element;
  };
  const setupAnalyser = () => {
    try {
      const AudioContext =
        window.AudioContext ||
        (window as Window & { webkitAudioContext?: typeof window.AudioContext })
          .webkitAudioContext;
      if (!AudioContext || !audio || reducedMotion?.matches) return;
      audioContext = new AudioContext();
      const source = audioContext.createMediaElementSource(audio);
      analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      analyser.smoothingTimeConstant = 0.58;
      frequencyData = new Uint8Array(analyser.frequencyBinCount);
      source.connect(analyser);
      analyser.connect(audioContext.destination);
    } catch {
      closeContext();
    }
  };
  const playAudio = async (element: HTMLAudioElement, attempt: number) => {
    await element.play();
    if (
      destroyed ||
      !wantedPlaying ||
      generation !== attempt ||
      audio !== element
    ) {
      element.pause();
      return;
    }
    playing = true;
    setMode("onAir", "playing");
    startViz();
  };
  const switchToPlain = (): Promise<void> => {
    if (fallbackPromise) return fallbackPromise;
    if (destroyed || !wantedPlaying || triedPlain) return Promise.resolve();
    triedPlain = true;
    playing = false;
    stopViz();
    releaseAudio();
    closeContext();
    const attempt = ++generation;
    audio = makeAudio(false);
    const element = audio;
    setMode("connecting", "loading");
    fallbackPromise = playAudio(element, attempt)
      .catch(() => {
        if (!destroyed && wantedPlaying && generation === attempt) {
          wantedPlaying = false;
          playing = false;
          setMode("pressPlay", "error");
        }
      })
      .finally(() => {
        fallbackPromise = null;
      });
    return fallbackPromise;
  };
  const play = (): Promise<void> => {
    if (destroyed) return Promise.resolve();
    const pending = playPromise || fallbackPromise;
    if (pending) return pending;
    if (playing) return Promise.resolve();
    if (!src) {
      setMode("addStreamUrl", "error");
      return Promise.resolve();
    }
    wantedPlaying = true;
    if (!audio) {
      audio = makeAudio(true);
      setupAnalyser();
    }
    const element = audio,
      attempt = ++generation;
    setMode("connecting", "loading");
    if (audioContext?.state === "suspended")
      audioContext.resume().catch(() => {});
    playPromise = playAudio(element, attempt)
      .catch(async (error) => {
        if (destroyed || !wantedPlaying || generation !== attempt) return;
        if (
          error?.name !== "NotAllowedError" &&
          !triedPlain &&
          element.crossOrigin
        )
          await switchToPlain();
        else {
          wantedPlaying = false;
          playing = false;
          stopViz();
          setMode(
            error?.name === "NotAllowedError" ? "pressPlay" : "couldNotPlay",
            "error",
          );
        }
      })
      .finally(() => {
        playPromise = null;
      });
    return playPromise;
  };
  const pause = () => {
    if (destroyed) return;
    wantedPlaying = false;
    generation++;
    playing = false;
    audio?.pause();
    stopViz();
    setMode("paused");
  };
  const setVolume = (value: number) => {
    if (destroyed) return;
    volume = Math.max(0, Math.min(1, Number(value) || 0));
    if (volume > 0) muted = false;
    syncVolume();
    emit();
  };
  const setMuted = (value: boolean) => {
    if (!destroyed) {
      muted = Boolean(value);
      syncVolume();
      emit();
    }
  };
  const setLabels = (next: Record<string, string>) => {
    if (destroyed) return;
    labels = { ...labels, ...next };
    emit();
  };
  const onMotionChange = () => (playing ? startViz() : stopViz());
  const controller: ShoutstreamPlayerController = {
    play,
    pause,
    togglePlay: () =>
      playing || wantedPlaying ? (pause(), Promise.resolve()) : play(),
    setVolume,
    setMuted,
    setLabels,
    onArtworkError,
    destroy() {
      if (destroyed) return;
      destroyed = true;
      wantedPlaying = false;
      playing = false;
      generation++;
      clearInterval(metadataInterval);
      clearTimeout(metadataTimeout);
      metadataRequest?.abort();
      stopViz();
      reducedMotion?.removeEventListener?.("change", onMotionChange);
      releaseAudio();
      closeContext();
    },
  };
  reducedMotion?.addEventListener?.("change", onMotionChange);
  idleBars();
  refreshArtwork();
  if (metaUrl) {
    setMode("loadingInfo");
    void fetchMetadata();
    metadataInterval = setInterval(fetchMetadata, 15000);
  }
  emit();
  return controller;
}
