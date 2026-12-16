import { useStorage, type StorageLike } from "@vueuse/core";
import { effectScope, readonly, watch } from "vue";

export interface PlayerPreferences {
  volume: number;
  isMuted: boolean;
}

interface PlayerPreferenceStore extends PlayerPreferences {
  updatePlayback(update: PlayerPreferences): void;
}

export const PLAYER_PREFERENCES_KEY = "rayan-radio-player-preferences";
const DEFAULT_PREFERENCES: Readonly<PlayerPreferences> = Object.freeze({ volume: 0.8, isMuted: false });

function normalizePreferences(value: unknown, fallback: PlayerPreferences): PlayerPreferences {
  const data = value && typeof value === "object" && !Array.isArray(value)
    ? value as Partial<PlayerPreferences> : {};
  return {
    volume: typeof data.volume === "number" && Number.isFinite(data.volume)
      ? Math.max(0, Math.min(1, data.volume)) : fallback.volume,
    isMuted: typeof data.isMuted === "boolean" ? data.isMuted : fallback.isMuted,
  };
}

/** Persist audio preferences only; restoring preferences never starts playback. */
export function usePlayerPreferences(store?: PlayerPreferenceStore, storage?: StorageLike) {
  const defaults = normalizePreferences(store, DEFAULT_PREFERENCES);
  const scope = effectScope();
  const preferences = scope.run(() => useStorage<PlayerPreferences>(PLAYER_PREFERENCES_KEY, defaults, storage, {
    writeDefaults: false,
    listenToStorageChanges: false,
    flush: "sync",
    serializer: {
      read(value) {
        try { return normalizePreferences(JSON.parse(value), defaults); }
        catch { return { ...defaults }; }
      },
      write(value) { return JSON.stringify(normalizePreferences(value, defaults)); },
    },
    onError: () => { /* Restricted storage must not affect playback. */ },
  }))!;
  const persist = (value: unknown) => {
    const next = normalizePreferences(value, preferences.value);
    if (next.volume !== preferences.value.volume || next.isMuted !== preferences.value.isMuted) {
      preferences.value = next;
    }
  };
  if (store) {
    store.updatePlayback(preferences.value);
    scope.run(() => watch(() => [store.volume, store.isMuted], () => persist(store), { flush: "sync" }));
  }
  return { preferences: readonly(preferences), persist, stop: () => scope.stop() };
}
