import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import ShoutstreamPlayer from '../../src/features/radio/components/ShoutstreamPlayer.vue';
import { usePlayerStore } from '../../src/features/radio/stores/usePlayerStore';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

class RestartAudio extends EventTarget {
  static instances: RestartAudio[] = [];
  static result: () => Promise<void> = () => Promise.resolve();
  src = '';
  preload = '';
  volume = 1;
  muted = false;
  paused = true;
  ended = false;
  error: MediaError | null = null;
  currentTime = 0;
  readyState = 4;
  play = vi.fn(() => {
    this.paused = false;
    return RestartAudio.result().then(() => {
      this.dispatchEvent(new Event('play'));
      this.dispatchEvent(new Event('playing'));
    });
  });
  pause = vi.fn(() => {
    const changed = !this.paused;
    this.paused = true;
    if (changed) this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn(() => {
    this.paused = true;
    this.error = null;
    this.ended = false;
    this.currentTime = 0;
  });
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); RestartAudio.instances.push(this); }
}

let wrapper: VueWrapper | undefined;

async function open() {
  const pinia = createPinia();
  const i18n = createI18n({ legacy: false, locale: 'en', messages: { ar, en } });
  wrapper = mount(ShoutstreamPlayer, {
    global: { plugins: [pinia, i18n], stubs: { RouterLink: { template: '<a><slot /></a>' }, SmartShare: true } },
  });
  await flushPromises();
  return { player: wrapper, store: usePlayerStore(pinia), i18n };
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  RestartAudio.instances = [];
  RestartAudio.result = () => Promise.resolve();
  vi.stubGlobal('Audio', RestartAudio);
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => '{}', json: async () => ({}) })));
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('manual radio restart control', () => {
  it('appears after listening begins and forces a fresh native request synchronously from the tap', async () => {
    const { player, store } = await open();
    expect(player.find('.player-restart').exists()).toBe(false);
    await store.playLiveStream();
    await flushPromises();
    const audio = RestartAudio.instances[0];
    const button = player.get('.player-restart');
    expect(button.attributes('aria-label')).toBe(en.player.restart);
    expect(button.attributes('title')).toBe(en.player.restart);
    expect(player.classes()).toContain('has-restart');
    audio.currentTime = 42;
    // Assert before a promise or Vue tick: the trusted tap reaches load/play
    // synchronously rather than losing mobile playback activation in a timer.
    button.element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(RestartAudio.instances).toHaveLength(1);
    await flushPromises();
    store.stop();
    await flushPromises();
    expect(player.find('.player-restart').exists()).toBe(false);
  });

  it('provides Arabic labels without replacing the player', async () => {
    const { player, store, i18n } = await open();
    await store.playLiveStream();
    i18n.global.locale.value = 'ar';
    await flushPromises();
    expect(player.get('.player-restart').attributes('aria-label')).toBe(ar.player.restart);
    expect(player.get('.player-restart').attributes('title')).toBe(ar.player.restart);
    expect(player.attributes('dir')).toBe('rtl');
    expect(RestartAudio.instances).toHaveLength(1);
  });

  it('offers a restart after a terminal playback failure', async () => {
    RestartAudio.result = () => Promise.reject(new DOMException('User activation required', 'NotAllowedError'));
    const { player, store } = await open();
    await store.playLiveStream();
    await flushPromises();
    expect(store.hasPlayIntent).toBe(false);
    expect(player.classes()).toContain('has-error');
    expect(player.get('.player-restart').attributes('aria-label')).toBe(en.player.restart);
  });
});
