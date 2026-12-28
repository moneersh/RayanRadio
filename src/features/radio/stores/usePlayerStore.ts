import { defineStore } from "pinia";
import i18n from "../../../i18n";

export interface PlayerController {
  play(): Promise<void>;
  pause(): void;
  togglePlay(): Promise<void>;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  destroy(): void;
}

export interface PlayerState {
  isPlaying: boolean;
  hasPlayIntent: boolean;
  isAwaitingNativeResume: boolean;
  isLive: boolean;
  isLoading: boolean;
  currentTrack: { title: string; image?: string } | null;
  volume: number;
  isMuted: boolean;
  status: string;
  artist: string;
  stationName: string;
  artwork: string;
  isOnline: boolean;
  isBuffering: boolean;
  reconnectAttempts: number;
}

export type PlaybackUpdate = Partial<PlayerState>;

// The mounted player owns the only audio element. Keep its imperative controller
// outside Pinia's serializable state so Vue never proxies browser audio objects.
// Module scope, not a WeakMap keyed by the store: every action must reach the
// same controller, whatever proxy the caller invokes the action through.
let activeController: PlayerController | null = null;
const browserOnline = () => typeof navigator === "undefined" || navigator.onLine !== false;

export const usePlayerStore = defineStore("player", {
  state: (): PlayerState => ({
    isPlaying: false,
    hasPlayIntent: false,
    isAwaitingNativeResume: false,
    isLive: true,
    isLoading: false,
    currentTrack: null,
    volume: 0.8,
    isMuted: false,
    status: "ready",
    artist: "",
    stationName: "",
    artwork: "",
    isOnline: browserOnline(),
    isBuffering: false,
    reconnectAttempts: 0,
  }),

  getters: {
    currentTrackTitle: state => state.currentTrack?.title || i18n.global.t("player.liveRadio"),
  },

  actions: {
    registerController(controller: PlayerController) {
      const previous = activeController;
      if (previous === controller) return;
      activeController = controller;
      if (previous) previous.destroy();
      const { volume, isMuted } = this;
      controller.setVolume(volume);
      controller.setMuted(isMuted);
    },

    unregisterController(controller: PlayerController) {
      if (activeController !== controller) return;
      activeController = null;
      this.isPlaying = false;
      this.hasPlayIntent = false;
      this.isAwaitingNativeResume = false;
      this.isLoading = false;
      this.isLive = true;
      this.currentTrack = null;
      this.status = "ready";
      this.artist = "";
      this.stationName = "";
      this.artwork = "";
      this.isOnline = browserOnline();
      this.isBuffering = false;
      this.reconnectAttempts = 0;
    },

    updatePlayback(update: PlaybackUpdate) {
      if (update.isPlaying !== undefined) this.isPlaying = update.isPlaying;
      if (update.hasPlayIntent !== undefined) this.hasPlayIntent = update.hasPlayIntent;
      if (update.isAwaitingNativeResume !== undefined) this.isAwaitingNativeResume = update.isAwaitingNativeResume;
      if (update.isLoading !== undefined) this.isLoading = update.isLoading;
      if (update.isLive !== undefined) this.isLive = update.isLive;
      if (update.isMuted !== undefined) this.isMuted = update.isMuted;
      if (update.volume !== undefined && Number.isFinite(update.volume)) {
        this.volume = Math.max(0, Math.min(1, update.volume));
      }
      if (update.currentTrack !== undefined) this.currentTrack = update.currentTrack;
      if (typeof update.status === "string") this.status = update.status;
      if (typeof update.artist === "string") this.artist = update.artist;
      if (typeof update.stationName === "string") this.stationName = update.stationName;
      if (typeof update.artwork === "string") this.artwork = update.artwork;
      if (typeof update.isOnline === "boolean") this.isOnline = update.isOnline;
      if (typeof update.isBuffering === "boolean") this.isBuffering = update.isBuffering;
      if (Number.isSafeInteger(update.reconnectAttempts) && Number(update.reconnectAttempts) >= 0) {
        this.reconnectAttempts = update.reconnectAttempts!;
      }
    },

    async playLiveStream() {
      if (!activeController) throw new Error("The radio player is not ready.");
      // Native phone state can change before its queued events reach the UI.
      // The controller checks actual media state and coalesces healthy requests.
      await activeController.play();
    },

    async togglePlay() {
      if (!activeController) return;
      await activeController.togglePlay();
    },

    stop() {
      activeController?.pause();
      this.isPlaying = false;
      this.hasPlayIntent = false;
      this.isAwaitingNativeResume = false;
      this.isLoading = false;
      this.status = "paused";
      this.isBuffering = false;
      this.reconnectAttempts = 0;
    },

    setVolume(volume: number) {
      if (!Number.isFinite(volume)) return;
      this.volume = Math.max(0, Math.min(1, volume));
      activeController?.setVolume(this.volume);
    },

    setMuted(muted: boolean) {
      this.isMuted = muted;
      activeController?.setMuted(muted);
    },

    toggleMute() {
      this.setMuted(!this.isMuted);
    },
  },
});
