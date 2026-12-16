import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { installNewsRadio } from '../../src/features/radio/services/news-radio';
import { renderNewsWaveBackdrop, STATION_DIAL_WAVE } from '../../shared/station-hero.mjs';

class NewsAudio extends EventTarget {
  static instances: NewsAudio[] = [];
  static result = () => Promise.resolve();
  src = ''; preload = ''; volume = 1; muted = false; paused = true; ended = false;
  currentTime = 0; readyState = 4; error: { code: number } | null = null;
  play = vi.fn(() => {
    this.paused = false; this.dispatchEvent(new Event('play'));
    return NewsAudio.result().then(() => { if (!this.paused) this.dispatchEvent(new Event('playing')); });
  });
  pause = vi.fn(() => { const changed = !this.paused; this.paused = true; if (changed) this.dispatchEvent(new Event('pause')); });
  load = vi.fn(() => { this.paused = true; this.error = null; });
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); NewsAudio.instances.push(this); }
}
class Metadata {
  constructor(init: MediaMetadataInit) { Object.assign(this, init); }
}

describe('News radio controls', () => {
  let cleanup: (() => void) | undefined;
  let handlers: Map<MediaSessionAction, MediaSessionActionHandler | null>;
  let session: { metadata: MediaMetadata | null; playbackState: MediaSessionPlaybackState; setActionHandler: ReturnType<typeof vi.fn>; setPositionState: ReturnType<typeof vi.fn> };
  const anchor = () => document.querySelector<HTMLAnchorElement>('#listen')!;
  const button = () => document.querySelector<HTMLButtonElement>('#radio-toggle')!;
  function open(locale = 'en') {
    document.documentElement.lang = locale;
    document.body.innerHTML = '<main>' + renderNewsWaveBackdrop() + `<svg class="waveform"><path d="${STATION_DIAL_WAVE}"/></svg>` + '<p id="article">Published article stays intact</p><a id="listen" href="https://rayanfm.net/en/#home-listen-title" data-news-radio-toggle><span data-news-radio-label>Listen Live</span><svg></svg></a></main>'
      + '<section id="news-radio-player" hidden><span data-news-radio-title></span><span data-news-radio-status></span><button id="radio-toggle" type="button" data-news-radio-toggle><span data-news-radio-label>Listen Live</span></button></section>';
    cleanup = installNewsRadio();
  }
  beforeEach(() => {
    localStorage.clear();
    vi.useFakeTimers(); NewsAudio.instances = []; NewsAudio.result = () => Promise.resolve();
    handlers = new Map();
    session = { metadata: null, playbackState: 'none', setActionHandler: vi.fn((action, handler) => handlers.set(action, handler)), setPositionState: vi.fn() };
    vi.stubGlobal('Audio', NewsAudio); vi.stubGlobal('MediaMetadata', Metadata);
    vi.stubGlobal('navigator', { mediaSession: session, onLine: true });
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1)); vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, text: async () => JSON.stringify({ now_playing: { song: { title: '<script>News programme</script>', artist: 'Presenter' } } }) })));
  });
  afterEach(() => { cleanup?.(); cleanup = undefined; document.body.innerHTML = ''; document.documentElement.lang = 'en'; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  it.each(['ar', 'en'])('enhances %s controls without autoplay or replacing the article and keeps fallback navigation', async locale => {
    open(locale); await flushPromises();
    expect(NewsAudio.instances).toHaveLength(0);
    expect(document.querySelector('#article')?.textContent).toBe('Published article stays intact');
    expect(anchor().href).toBe('https://rayanfm.net/en/#home-listen-title');
    expect(anchor().getAttribute('role')).toBe('button');
    expect(button().textContent).toBe(locale === 'ar' ? 'استمع مباشرة' : 'Listen Live');
    expect(document.getElementById('news-radio-player')?.hidden).toBe(false);
    expect(session.metadata).toBeNull();
  });

  it('animates and resets the server-rendered news content background using the native player', async () => {
    open();
    const wave = () => document.querySelector('.news-content-wave-backdrop path')?.getAttribute('d');
    expect(wave()).toBe(STATION_DIAL_WAVE);
    button().click();
    await flushPromises();
    const frames = vi.mocked(requestAnimationFrame).mock.calls;
    expect(frames.length).toBeGreaterThan(0);
    frames[frames.length - 1][0](0);
    expect(wave()).not.toBe(STATION_DIAL_WAVE);
    expect(document.querySelector('main .waveform path')?.getAttribute('d')).toBe(wave());
    button().click();
    expect(wave()).toBe(STATION_DIAL_WAVE);
    expect(NewsAudio.instances).toHaveLength(1);
  });

  it('shares one audio element across all toggles and cancels a pending request on the second click', async () => {
    let resolve!: () => void; NewsAudio.result = () => new Promise<void>(done => { resolve = done; });
    open(); anchor().click();
    expect(NewsAudio.instances).toHaveLength(1);
    const audio = NewsAudio.instances[0];
    expect(anchor().getAttribute('aria-pressed')).toBe('true');
    expect(button().textContent).toBe('Cancel playback');
    button().click();
    expect(audio.paused).toBe(true);
    expect(anchor().getAttribute('aria-pressed')).toBe('false');
    resolve(); await flushPromises();
    expect(audio.paused).toBe(true);
    NewsAudio.result = () => Promise.resolve(); anchor().click(); await flushPromises();
    expect(NewsAudio.instances).toHaveLength(1);
    expect(button().textContent).toBe('Pause');
    button().click(); expect(audio.paused).toBe(true);
  });

  it('supports Space on enhanced links and leaves modified navigation clicks alone', async () => {
    open();
    const navigation = new MouseEvent('click', { bubbles: true, cancelable: true, ctrlKey: true });
    anchor().addEventListener('click', event => event.preventDefault(), { once: true });
    anchor().dispatchEvent(navigation);
    expect(NewsAudio.instances).toHaveLength(0);
    anchor().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    await flushPromises(); expect(NewsAudio.instances).toHaveLength(1);
    anchor().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', repeat: true, bubbles: true, cancelable: true }));
    expect(NewsAudio.instances[0].paused).toBe(false);
    anchor().dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true }));
    expect(NewsAudio.instances[0].paused).toBe(true);
  });

  it('uses lock-screen controls for the same background audio and puts metadata into text only', async () => {
    open(); await flushPromises(); anchor().click(); await flushPromises();
    const audio = NewsAudio.instances[0];
    expect(session.playbackState).toBe('playing');
    expect(document.querySelector('[data-news-radio-title]')?.textContent).toBe('<script>News programme</script>');
    expect(document.querySelector('[data-news-radio-title] script')).toBeNull();
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    document.dispatchEvent(new Event('visibilitychange'));
    expect(audio.paused).toBe(false);
    handlers.get('pause')?.({ action: 'pause' }); await flushPromises();
    expect(button().getAttribute('aria-pressed')).toBe('false');
    handlers.get('play')?.({ action: 'play' }); await flushPromises();
    expect(audio.paused).toBe(false); expect(NewsAudio.instances).toHaveLength(1);
    const cached = new PageTransitionEvent('pagehide', { persisted: true }); window.dispatchEvent(cached);
    expect(audio.paused).toBe(false);
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false }));
    expect(audio.paused).toBe(true); expect(session.metadata).toBeNull();
    expect(document.getElementById('news-radio-player')?.hidden).toBe(true);
  });

  it('reserves the measured player height through label changes, resize and BFCache and removes it on cleanup', () => {
    let height = 90.1;
    let resize = () => {};
    const disconnect = vi.fn();
    vi.stubGlobal('ResizeObserver', class {
      constructor(callback: () => void) { resize = callback; }
      observe = vi.fn(); disconnect = disconnect;
    });
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
      return { height: this.id === 'news-radio-player' ? height : 0 } as DOMRect;
    });
    NewsAudio.result = () => new Promise<void>(() => {});
    open('ar');
    const space = () => document.documentElement.style.getPropertyValue('--news-radio-space');
    expect(space()).toBe('99px');
    height = 110.5; anchor().click();
    expect(button().textContent).toBe('إلغاء التشغيل');
    expect(space()).toBe('119px');
    height = 120; resize(); expect(space()).toBe('128px');
    height = 140; window.dispatchEvent(new Event('resize')); expect(space()).toBe('148px');
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true }));
    expect(disconnect).not.toHaveBeenCalled(); expect(space()).toBe('148px');
    cleanup?.(); expect(disconnect).toHaveBeenCalledOnce(); expect(space()).toBe('');
    height = 160; resize(); window.dispatchEvent(new Event('resize'));
    expect(space()).toBe('');
  });

  it('shows a blocked-play status and keeps every control available for a new listener gesture', async () => {
    NewsAudio.result = () => Promise.reject(new DOMException('Needs gesture', 'NotAllowedError'));
    open(); anchor().click(); await flushPromises();
    expect(document.querySelector('[data-news-radio-status]')?.textContent).toBe('Press play');
    expect(button().textContent).toBe('Listen Live');
    NewsAudio.result = () => Promise.resolve(); button().click(); await flushPromises();
    expect(session.playbackState).toBe('playing');
    expect(NewsAudio.instances).toHaveLength(1);
  });
});
