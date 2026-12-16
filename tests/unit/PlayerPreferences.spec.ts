import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { usePlayerPreferences, PLAYER_PREFERENCES_KEY } from '../../src/features/radio/composables/usePlayerPreferences';
import { usePlayerStore, type PlayerController } from '../../src/features/radio/stores/usePlayerStore';

const cleanups: (() => void)[] = [];
function preferences(...args: Parameters<typeof usePlayerPreferences>) {
  const result = usePlayerPreferences(...args);
  cleanups.push(result.stop);
  return result;
}
function controller(): PlayerController {
  return {
    play: vi.fn(async () => {}), pause: vi.fn(), togglePlay: vi.fn(async () => {}),
    setVolume: vi.fn(), setMuted: vi.fn(), destroy: vi.fn(),
  };
}

beforeEach(() => {
  window.localStorage.clear();
  setActivePinia(createPinia());
});
afterEach(() => {
  for (const stop of cleanups.splice(0)) stop();
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe('player preferences', () => {
  it('uses current store preferences without writing defaults or restoring listening intent', () => {
    const store = usePlayerStore();
    store.updatePlayback({ volume: 0.35, isMuted: true });
    const saved = preferences(store);
    expect(saved.preferences.value).toEqual({ volume: 0.35, isMuted: true });
    expect(store.hasPlayIntent).toBe(false);
    expect(window.localStorage.getItem(PLAYER_PREFERENCES_KEY)).toBeNull();
  });

  it('restores zero volume and mute before the controller is registered', () => {
    window.localStorage.setItem(PLAYER_PREFERENCES_KEY, JSON.stringify({ volume: 0, isMuted: true, hasPlayIntent: true }));
    const store = usePlayerStore();
    preferences(store);
    const player = controller();
    // Native volume synchronization can report an old mute value first.
    vi.mocked(player.setVolume).mockImplementation(volume => store.updatePlayback({ volume, isMuted: false }));
    store.registerController(player);
    expect(player.setVolume).toHaveBeenCalledWith(0);
    expect(player.setMuted).toHaveBeenCalledWith(true);
    expect(player.play).not.toHaveBeenCalled();
    expect(store.hasPlayIntent).toBe(false);
    store.unregisterController(player);
  });

  it('saves only volume and mute and restores them in a new store', () => {
    const store = usePlayerStore();
    const saved = preferences(store);
    store.updatePlayback({ volume: 0.42, isMuted: true, hasPlayIntent: true, isPlaying: true });
    expect(JSON.parse(window.localStorage.getItem(PLAYER_PREFERENCES_KEY)!)).toEqual({ volume: 0.42, isMuted: true });
    saved.stop();
    setActivePinia(createPinia());
    const reloaded = usePlayerStore();
    preferences(reloaded);
    expect(reloaded.volume).toBe(0.42);
    expect(reloaded.isMuted).toBe(true);
    expect(reloaded.isPlaying).toBe(false);
    expect(reloaded.hasPlayIntent).toBe(false);
  });

  it.each([
    ['invalid JSON', '{broken'],
    ['a primitive', 'true'],
    ['an array', '[0,true]'],
    ['invalid fields', '{"volume":"0.5","isMuted":"true"}'],
    ['nonfinite volume', '{"volume":1e999,"isMuted":null}'],
  ])('ignores %s in storage', (_description, raw) => {
    window.localStorage.setItem(PLAYER_PREFERENCES_KEY, raw);
    const store = usePlayerStore();
    store.updatePlayback({ volume: 0.23, isMuted: true });
    expect(() => preferences(store)).not.toThrow();
    expect(store.volume).toBe(0.23);
    expect(store.isMuted).toBe(true);
    expect(store.hasPlayIntent).toBe(false);
  });

  it.each([[-2, 0], [4, 1]])('clamps stored volume %s to %s', (volume, expected) => {
    window.localStorage.setItem(PLAYER_PREFERENCES_KEY, JSON.stringify({ volume, isMuted: false }));
    const saved = preferences();
    expect(saved.preferences.value).toEqual({ volume: expected, isMuted: false });
  });

  it('works without Pinia for the News player and keeps its persisted object limited', () => {
    const saved = preferences();
    saved.persist({ volume: 0, isMuted: false, hasPlayIntent: true, artwork: 'private' });
    expect(saved.preferences.value).toEqual({ volume: 0, isMuted: false });
    expect(JSON.parse(window.localStorage.getItem(PLAYER_PREFERENCES_KEY)!)).toEqual({ volume: 0, isMuted: false });
    saved.persist({ volume: Number.NaN, isMuted: 'yes' });
    expect(saved.preferences.value).toEqual({ volume: 0, isMuted: false });
  });

  it('keeps controls usable when obtaining browser storage is blocked', () => {
    vi.spyOn(window, 'localStorage', 'get').mockImplementation(() => { throw new DOMException('Blocked', 'SecurityError'); });
    const store = usePlayerStore();
    expect(() => preferences(store)).not.toThrow();
    expect(() => { store.setVolume(0.2); store.setMuted(true); }).not.toThrow();
    expect(store.volume).toBe(0.2);
    expect(store.isMuted).toBe(true);
  });

  it('ignores blocked storage reads and writes while keeping preferences in memory', () => {
    const blocked = {
      getItem: vi.fn(() => { throw new DOMException('Blocked', 'SecurityError'); }),
      setItem: vi.fn(() => { throw new DOMException('Full', 'QuotaExceededError'); }),
      removeItem: vi.fn(),
    };
    const saved = preferences(undefined, blocked);
    expect(() => saved.persist({ volume: 0.2, isMuted: true })).not.toThrow();
    expect(saved.preferences.value).toEqual({ volume: 0.2, isMuted: true });
    expect(blocked.getItem).toHaveBeenCalled();
    const writeBlocked = { ...blocked, getItem: vi.fn(() => null) };
    const writableMemory = preferences(undefined, writeBlocked);
    expect(() => writableMemory.persist({ volume: 0.4 })).not.toThrow();
    expect(writeBlocked.setItem).toHaveBeenCalled();
    expect(writableMemory.preferences.value.volume).toBe(0.4);
  });

  it('stops persistence when its owning player is destroyed', () => {
    const store = usePlayerStore();
    const saved = preferences(store);
    store.setVolume(0.6);
    saved.stop();
    store.setVolume(0.1);
    expect(JSON.parse(window.localStorage.getItem(PLAYER_PREFERENCES_KEY)!).volume).toBe(0.6);
  });
});

describe('shared player runtime state', () => {
  it('mirrors status, connection, buffering, attempts and metadata while retaining preferences on unregister', () => {
    const store = usePlayerStore();
    const player = controller();
    store.registerController(player);
    store.updatePlayback({
      status: 'reconnecting', artist: 'Artist', stationName: 'Rayan FM', artwork: '/cover.webp',
      currentTrack: { title: 'Programme' }, isOnline: false, isBuffering: true, reconnectAttempts: 3,
      isLoading: true, hasPlayIntent: true, volume: 0.2, isMuted: true,
    });
    expect(store).toMatchObject({ status: 'reconnecting', isOnline: false, isBuffering: true, reconnectAttempts: 3,
      artist: 'Artist', stationName: 'Rayan FM', artwork: '/cover.webp' });
    store.updatePlayback({ reconnectAttempts: Number.NaN });
    expect(store.reconnectAttempts).toBe(3);
    store.unregisterController(player);
    expect(store).toMatchObject({ status: 'ready', isPlaying: false, hasPlayIntent: false, isLoading: false,
      isBuffering: false, reconnectAttempts: 0, currentTrack: null, artist: '', stationName: '', artwork: '',
      volume: 0.2, isMuted: true });
  });

  it('clears recovery indicators when stopped without an active engine', () => {
    const store = usePlayerStore();
    store.updatePlayback({ status: 'reconnecting', isBuffering: true, reconnectAttempts: 2, isLoading: true, hasPlayIntent: true });
    store.stop();
    expect(store).toMatchObject({ status: 'paused', isBuffering: false, reconnectAttempts: 0, isLoading: false, hasPlayIntent: false });
  });
});
