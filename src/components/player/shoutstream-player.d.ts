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

export const DEFAULT_SHOUTSTREAM_CONFIG: Readonly<Required<ShoutstreamPlayerConfig>>;
export const IDLE_VISUALIZER_BARS: readonly VisualizerBar[];

export function createShoutstreamPlayer(
  config?: ShoutstreamPlayerConfig,
  options?: ShoutstreamPlayerOptions,
): ShoutstreamPlayerController;
