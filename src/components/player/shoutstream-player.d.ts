export interface ShoutstreamPlayerConfig {
  name?: string;
  src?: string;
  meta?: string;
  logo?: string;
  site?: string;
  accent?: string;
  theme?: "light" | "dark";
}

export interface ShoutstreamPlaybackState {
  isPlaying: boolean;
  isLive: boolean;
  isLoading: boolean;
  isMuted: boolean;
  volume: number;
  currentTrack: { title: string; image?: string } | null;
}

export interface ShoutstreamPlayerController {
  play(): Promise<void>;
  pause(): void;
  togglePlay(): Promise<void>;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  setLabels(labels: Record<string, string>): void;
  destroy(): void;
}

export interface ShoutstreamPlayerOptions {
  labels?: Record<string, string>;
  onState?: (state: ShoutstreamPlaybackState) => void;
}

export const DEFAULT_SHOUTSTREAM_CONFIG: Readonly<Required<ShoutstreamPlayerConfig>>;

export function mountShoutstreamPlayer(
  host: HTMLElement,
  config?: ShoutstreamPlayerConfig,
  options?: ShoutstreamPlayerOptions,
): ShoutstreamPlayerController;
