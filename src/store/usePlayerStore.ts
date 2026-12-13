import { defineStore } from "pinia";
import i18n from "../i18n";

export interface PlayerController {
  play(): Promise<void>;
  pause(): void;
  togglePlay(): Promise<void>;
  setVolume(volume: number): void;
  setMuted(muted: boolean): void;
  destroy(): void;
}

interface PlayerState {
  isPlaying: boolean;
  hasPlayIntent: boolean;
  isLive: boolean;
  isLoading: boolean;
  currentTrack: { title: string; image?: string } | null;
  volume: number;
  isMuted: boolean;
}

export type PlaybackUpdate = Partial<PlayerState>;

// The mounted player owns the only audio element. Keep its imperative controller
// outside Pinia's serializable state so Vue never proxies browser audio objects.
const controllers = new WeakMap<object, PlayerController>();

export const usePlayerStore = defineStore("player", {
  state: (): PlayerState => ({
    isPlaying: false,
    hasPlayIntent: false,
    isLive: true,
    isLoading: false,
    currentTrack: null,
    volume: 0.8,
    isMuted: false,
  }),

  getters: {
    currentTrackTitle: state => state.currentTrack?.title || i18n.global.t("player.liveRadio"),
  },

  actions: {
    registerController(controller: PlayerController) {
      const previous = controllers.get(this);
      if (previous === controller) return;
      if (previous) previous.destroy();
      controllers.set(this, controller);
      const { volume, isMuted } = this;
      controller.setVolume(volume);
      controller.setMuted(isMuted);
    },

    unregisterController(controller: PlayerController) {
      if (controllers.get(this) !== controller) return;
      controllers.delete(this);
      this.isPlaying = false;
      this.hasPlayIntent = false;
      this.isLoading = false;
    },

    updatePlayback(update: PlaybackUpdate) {
      if (update.isPlaying !== undefined) this.isPlaying = update.isPlaying;
      if (update.hasPlayIntent !== undefined) this.hasPlayIntent = update.hasPlayIntent;
      if (update.isLoading !== undefined) this.isLoading = update.isLoading;
      if (update.isLive !== undefined) this.isLive = update.isLive;
      if (update.isMuted !== undefined) this.isMuted = update.isMuted;
      if (update.volume !== undefined && Number.isFinite(update.volume)) {
        this.volume = Math.max(0, Math.min(1, update.volume));
      }
      if (update.currentTrack !== undefined) this.currentTrack = update.currentTrack;
    },

    async playLiveStream() {
      const controller = controllers.get(this);
      if (!controller) throw new Error("The radio player is not ready.");
      // Native phone state can change before its queued events reach the UI.
      // The controller checks actual media state and coalesces healthy requests.
      await controller.play();
    },

    async togglePlay() {
      const controller = controllers.get(this);
      if (!controller) return;
      await controller.togglePlay();
    },

    stop() {
      controllers.get(this)?.pause();
      this.isPlaying = false;
      this.hasPlayIntent = false;
      this.isLoading = false;
    },

    setVolume(volume: number) {
      if (!Number.isFinite(volume)) return;
      this.volume = Math.max(0, Math.min(1, volume));
      controllers.get(this)?.setVolume(this.volume);
    },

    setMuted(muted: boolean) {
      this.isMuted = muted;
      controllers.get(this)?.setMuted(muted);
    },

    toggleMute() {
      this.setMuted(!this.isMuted);
    },
  },
});
