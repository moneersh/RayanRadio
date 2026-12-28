import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { defineComponent } from 'vue';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import ShoutstreamPlayer from '../../src/features/radio/components/ShoutstreamPlayer.vue';
import { usePlayerStore } from '../../src/features/radio/stores/usePlayerStore';
import { useRadioToggle } from '../../src/features/radio/composables/useRadioToggle';
import { installNewsRadio } from '../../src/features/radio/services/news-radio';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

class ResumeAudio extends EventTarget {
  static instances: ResumeAudio[] = [];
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
    this.readyState = 4;
    this.dispatchEvent(new Event('play'));
    return Promise.resolve().then(() => this.dispatchEvent(new Event('playing'))).then(() => {});
  });
  pause = vi.fn(() => {
    const changed = !this.paused;
    this.paused = true;
    if (changed) this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn(() => {
    this.paused = true;
    this.currentTime = 0;
    this.error = null;
    this.dispatchEvent(new Event('emptied'));
  });
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); ResumeAudio.instances.push(this); }
}

const HeroPlayer = defineComponent({
  components: { ShoutstreamPlayer },
  setup: () => useRadioToggle(() => 'Listen Live'),
  template: '<ShoutstreamPlayer /><button data-radio-cta :aria-pressed="radioActive" :aria-label="radioActionLabel" @click="toggleRadioPlayback"><svg><path :d="radioIcon" /></svg></button>',
});

let wrapper: VueWrapper | undefined;
let stopNews: (() => void) | undefined;

async function open(hero = false, locale = 'en') {
  const pinia = createPinia();
  const i18n = createI18n({ legacy: false, locale, messages: { ar, en } });
  wrapper = mount(hero ? HeroPlayer : ShoutstreamPlayer, {
    global: { plugins: [pinia, i18n], stubs: { RouterLink: { template: '<a><slot /></a>' }, SmartShare: true } },
  });
  await flushPromises();
  const store = usePlayerStore(pinia);
  await store.playLiveStream();
  await flushPromises();
  return { player: wrapper, store, audio: ResumeAudio.instances[0] };
}

function progress(audio: ResumeAudio) {
  audio.currentTime += 0.25;
  audio.dispatchEvent(new Event('timeupdate'));
}

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers();
  ResumeAudio.instances = [];
  vi.stubGlobal('Audio', ResumeAudio);
  vi.stubGlobal('navigator', { onLine: true, userAgent: 'test' });
  vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
  vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
  vi.stubGlobal('cancelAnimationFrame', vi.fn());
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => '{}', json: async () => ({}) })));
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  stopNews?.();
  stopNews = undefined;
  document.body.innerHTML = '';
  document.documentElement.lang = 'en';
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('native-resume playback controls', () => {
  it.each(['en', 'ar'])('offers one-tap %s Play after a native pause while retaining Restart', async locale => {
    const { player, store, audio } = await open(false, locale);
    audio.pause();
    await flushPromises();
    const labels = locale === 'ar' ? ar.player : en.player;
    expect(store.hasPlayIntent).toBe(true);
    expect(store.isAwaitingNativeResume).toBe(true);
    expect(player.get('.player-play').attributes('aria-label')).toBe(labels.play);
    expect(player.get('.player-play').attributes('aria-pressed')).toBe('false');
    expect(player.get('.player-restart').attributes('aria-label')).toBe(labels.restart);

    player.get('.player-play').element.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    await flushPromises();
    expect(store.isAwaitingNativeResume).toBe(false);
    expect(store.hasPlayIntent).toBe(true);
    expect(store.isPlaying).toBe(false);
    progress(audio);
    await flushPromises();
    expect(store.isPlaying).toBe(true);
    expect(ResumeAudio.instances).toEqual([audio]);

    await player.get('.player-play').trigger('click');
    expect(store.hasPlayIntent).toBe(false);
    expect(store.isAwaitingNativeResume).toBe(false);
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it('keeps the shared listening CTA label, icon and one-tap resume action aligned', async () => {
    const { player, store, audio } = await open(true);
    audio.pause();
    await flushPromises();
    const cta = player.get('[data-radio-cta]');
    expect(cta.attributes('aria-pressed')).toBe('false');
    expect(cta.attributes('aria-label')).toBe('Listen Live');
    expect(cta.get('path').attributes('d')).toBe('M8 5v14l11-7z');
    await cta.trigger('click');
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    progress(audio);
    await flushPromises();
    expect(store.isPlaying).toBe(true);
    expect(cta.attributes('aria-label')).toBe(en.player.pause);
    expect(cta.attributes('aria-pressed')).toBe('true');
  });

  it('clears the stored native-resume marker on explicit Stop and player teardown', async () => {
    const { player, store, audio } = await open();
    audio.pause();
    expect(store.isAwaitingNativeResume).toBe(true);
    store.stop();
    expect(store.isAwaitingNativeResume).toBe(false);
    expect(store.hasPlayIntent).toBe(false);
    await store.playLiveStream();
    progress(audio);
    audio.pause();
    expect(store.isAwaitingNativeResume).toBe(true);
    player.unmount();
    wrapper = undefined;
    expect(store.isAwaitingNativeResume).toBe(false);
    expect(store.hasPlayIntent).toBe(false);
  });

  it('resumes the News player with one click from its paused Play control', async () => {
    document.documentElement.lang = 'en';
    document.body.innerHTML = '<a href="/live/" data-news-radio-toggle><span data-news-radio-label>Listen Live</span></a>'
      + '<section id="news-radio-player"><button class="player-play" data-news-radio-toggle><span data-news-radio-label>Listen Live</span></button><span data-news-radio-status></span></section>';
    stopNews = installNewsRadio();
    const button = document.querySelector<HTMLButtonElement>('.player-play')!;
    button.click();
    await flushPromises();
    const audio = ResumeAudio.instances[0];
    audio.pause();
    expect(button.getAttribute('aria-pressed')).toBe('false');
    expect(button.getAttribute('aria-label')).toBe('Play');
    expect(button.textContent).toBe('Listen Live');
    expect(document.querySelector('[data-news-radio-status]')?.textContent).toBe('Paused');
    button.click();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(audio.load).toHaveBeenCalledOnce();
    await flushPromises();
    progress(audio);
    expect(button.getAttribute('aria-label')).toBe('Pause');
    button.click();
    expect(audio.paused).toBe(true);
    await vi.advanceTimersByTimeAsync(60000);
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(ResumeAudio.instances).toEqual([audio]);
  });
});
