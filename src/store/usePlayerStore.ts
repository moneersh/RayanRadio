import { defineStore } from "pinia";
import { useSiteStore } from "./useSiteStore";
import i18n from "../i18n";

interface PlayerState {
  isPlaying: boolean;
  isLive: boolean;
  isLoading: boolean;
  currentTrack: {
    title: string;
    image?: string;
    duration?: number;
    currentTime?: number;
  } | null;
  volume: number;
  isMuted: boolean;
  streamUrl: string;
  audioElement: HTMLAudioElement | null;
}

export const usePlayerStore = defineStore("player", {
  state: (): PlayerState => ({
    isPlaying: false,
    isLive: false,
    isLoading: false,
    currentTrack: null,
    volume: 0.8,
    isMuted: false,
    streamUrl: "https://broadcast.shoutstream.co.uk:8078/stream",
    audioElement: null,
  }),

  getters: {
    currentTrackTitle: (state) => state.currentTrack?.title || "إذاعة الريّان",
    progress: (state) => {
      if (!state.currentTrack?.duration || !state.currentTrack?.currentTime)
        return 0;
      return (
        (state.currentTrack.currentTime / state.currentTrack.duration) * 100
      );
    },
  },

  actions: {
    initializePlayer() {
      if (!this.audioElement) {
        this.audioElement = new Audio();
        this.audioElement.volume = this.volume;
        this.audioElement.crossOrigin = "anonymous";

        this.audioElement.addEventListener("play", () => {
          // Only update if state has actually changed to prevent recursion
          if (!this.isPlaying) {
            this.isPlaying = true;
          }
        });

        this.audioElement.addEventListener("pause", () => {
          // Only update if state has actually changed to prevent recursion
          if (this.isPlaying) {
            this.isPlaying = false;
          }
        });

        this.audioElement.addEventListener("timeupdate", () => {
          if (this.currentTrack && this.audioElement) {
            this.currentTrack.currentTime = this.audioElement.currentTime;
          }
        });

        this.audioElement.addEventListener("loadedmetadata", () => {
          if (this.currentTrack && this.audioElement) {
            this.currentTrack.duration = this.audioElement.duration;
          }
        });

        this.audioElement.addEventListener("error", () => {
          // Only update if state has actually changed to prevent recursion
          if (this.isPlaying) {
            this.isPlaying = false;
          }
        });

        this.audioElement.addEventListener("loadstart", () => {
          // Stream loading started
        });

        this.audioElement.addEventListener("canplay", () => {
          // Stream ready to play
        });
      }
    },

    async playLiveStream() {
      // Prevent concurrent play requests
      if (this.isLoading) {
        return;
      }

      this.isLoading = true;

      try {
        this.initializePlayer();
        const siteStore = useSiteStore();

        if (!this.audioElement) {
          throw new Error("Audio element not initialized");
        }

        const newStreamUrl = siteStore.settings.radioStream.liveUrl;

        // Only change src if it's different to avoid interrupting current stream
        if (this.audioElement.src !== newStreamUrl) {
          // Stop current audio before changing source
          if (!this.audioElement.paused) {
            this.audioElement.pause();
          }
          this.audioElement.src = newStreamUrl;
          this.streamUrl = newStreamUrl;
        }

        this.isLive = true;
        this.currentTrack = {
          title: i18n.global.t("player.liveStream"),
        }; // Wait for the audio to be ready before attempting to play
        if (this.audioElement.readyState < 3) {
          // HAVE_FUTURE_DATA
          await new Promise((resolve, reject) => {
            const timeoutId = setTimeout(() => {
              reject(new Error("Stream load timeout"));
            }, 10000); // 10 second timeout

            const onCanPlay = () => {
              clearTimeout(timeoutId);
              this.audioElement?.removeEventListener("canplay", onCanPlay);
              this.audioElement?.removeEventListener("error", onError);
              resolve(void 0);
            };

            const onError = () => {
              clearTimeout(timeoutId);
              this.audioElement?.removeEventListener("canplay", onCanPlay);
              this.audioElement?.removeEventListener("error", onError);
              reject(new Error("Stream load error"));
            };

            if (this.audioElement) {
              this.audioElement.addEventListener("canplay", onCanPlay, {
                once: true,
              });
              this.audioElement.addEventListener("error", onError, {
                once: true,
              });

              // Trigger loading if not already started
              this.audioElement.load();
            }
          });
        }

        await this.audioElement.play();
      } catch (error) {
        // Handle CORS or other streaming issues gracefully
        // eslint-disable-next-line no-console
        console.warn("Unable to play live stream:", error);
        this.isPlaying = false;

        // Throw a descriptive error for better UX
        throw new Error(
          "Unable to play live stream. Please check your internet connection."
        );
      } finally {
        this.isLoading = false;
      }
    },

    async playEpisode(episode: {
      title: string;
      audioUrl: string;
      image?: string;
    }) {
      // Prevent concurrent play requests
      if (this.isLoading) {
        return;
      }

      this.isLoading = true;

      try {
        this.initializePlayer();
        if (this.audioElement) {
          // Stop current audio before changing source
          if (!this.audioElement.paused) {
            this.audioElement.pause();
          }

          this.audioElement.src = episode.audioUrl;
          this.isLive = false;
          this.currentTrack = {
            title: episode.title,
            image: episode.image,
          };

          await this.audioElement.play();
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn("Error playing episode:", error);
        this.isPlaying = false;
      } finally {
        this.isLoading = false;
      }
    },

    async togglePlay() {
      if (!this.audioElement || this.isLoading) return;

      if (this.isPlaying) {
        this.audioElement.pause();
      } else {
        try {
          await this.audioElement.play();
        } catch (error) {
          // eslint-disable-next-line no-console
          console.warn(
            "Unable to play live stream. Please check your internet connection.",
            error
          );
          this.isPlaying = false;
        }
      }
    },

    stop() {
      if (this.audioElement) {
        this.audioElement.pause();
        this.audioElement.currentTime = 0;
        this.isPlaying = false;
      }
    },

    setVolume(volume: number) {
      this.volume = Math.max(0, Math.min(1, volume));
      if (this.audioElement) {
        this.audioElement.volume = this.isMuted ? 0 : this.volume;
      }
    },

    setMuted(muted: boolean) {
      this.isMuted = muted;
      if (this.audioElement) {
        this.audioElement.muted = muted;
        // If unmuting, restore the volume
        if (!muted) {
          this.audioElement.volume = this.volume;
        }
      }
    },

    toggleMute() {
      this.setMuted(!this.isMuted);
    },

    seek(time: number) {
      if (this.audioElement && !this.isLive) {
        this.audioElement.currentTime = time;
      }
    },
  },
});
