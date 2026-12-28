import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { installNewsRadio } from '../../src/features/radio/services/news-radio';
import { PLAYER_PREFERENCES_KEY } from '../../src/features/radio/composables/usePlayerPreferences';
import type { PublicRadioStatus } from '../../src/features/radio/services/radio-status';

class NewsParityAudio extends EventTarget {
  static instances: NewsParityAudio[] = [];
  static result: () => Promise<void> = () => Promise.resolve();
  src = ''; preload = ''; volume = 1; muted = false; paused = true; ended = false;
  currentTime = 0; readyState = 4; error: { code: number } | null = null;
  play = vi.fn(() => {
    this.paused = false;
    this.dispatchEvent(new Event('play'));
    return NewsParityAudio.result().then(() => {
      if (!this.paused) this.dispatchEvent(new Event('playing'));
    });
  });
  pause = vi.fn(() => {
    const changed = !this.paused;
    this.paused = true;
    if (changed) this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn(() => { this.paused = true; this.error = null; });
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); NewsParityAudio.instances.push(this); }
}

const statusReading = (overrides: Partial<PublicRadioStatus> = {}): PublicRadioStatus => ({
  station: 'Rayan FM', online: true, currentListeners: 3, currentSong: null,
  activeSource: null, updatedAt: new Date().toISOString(), stale: false, ...overrides,
});
const stationLogo = 'https://rayanfm.net/assets/logos/rayan-logo.png';
const cover = 'https://broadcast.shoutstream.co.uk/cover.jpg';

describe('News player presentation parity', () => {
  let stop: (() => void) | undefined;
  let metadata: { title: string; artist: string; art: string };
  let reading: Partial<PublicRadioStatus>;
  let statusRequest: (init?: RequestInit) => Promise<Response>;
  let fetcher: ReturnType<typeof vi.fn>;
  const element = <T extends Element = HTMLElement>(hook: string) => document.querySelector<T>(`[data-news-radio-${hook}]`)!;
  const root = () => document.getElementById('news-radio-player')!;
  const play = () => element<HTMLButtonElement>('toggle');
  const visibleIcons = () => ['play-icon', 'pause-icon', 'spinner'].filter(hook => !element(hook).hasAttribute('hidden'));

  function open() {
    document.documentElement.lang = 'en';
    document.body.innerHTML = `<main><p id="article">Published article</p></main>
      <section id="news-radio-player" class="radio-player news-radio" hidden>
        <div class="player-inner">
          <a class="player-artwork is-station-artwork" href="/en/live/">
            <img data-news-radio-artwork src="${stationLogo}" alt="Station artwork">
            <svg data-news-radio-artwork-fallback hidden></svg>
          </a>
          <button type="button" class="player-play" data-news-radio-toggle>
            <svg data-news-radio-play-icon></svg><svg data-news-radio-pause-icon hidden></svg>
            <svg data-news-radio-spinner hidden></svg><span data-news-radio-label>Play</span>
          </button>
          <div class="player-meta"><p data-news-radio-title></p><p data-news-radio-artist></p>
            <p data-news-radio-stats class="player-live-stats stats-unavailable">
              <span data-news-radio-connection></span><span data-news-radio-listener-copy hidden>
                <span aria-hidden="true"> · </span><bdi data-news-radio-listeners></bdi>
                <span data-news-radio-listener-label></span>
              </span>
            </p>
          </div>
          <div class="player-soundbar">${Array.from({ length: 14 }, () => '<span data-news-radio-bar></span>').join('')}</div>
          <div class="player-volume"><button type="button" data-news-radio-mute><svg><path data-news-radio-volume-icon></path></svg></button>
            <input data-news-radio-volume type="range" min="0" max="1" step="0.01">
          </div><span role="status" data-news-radio-status></span>
        </div>
      </section>`;
    stop = installNewsRadio();
  }

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-15T12:00:00Z'));
    localStorage.clear();
    NewsParityAudio.instances = [];
    NewsParityAudio.result = () => Promise.resolve();
    metadata = { title: 'Music programme', artist: 'Presenter', art: cover };
    reading = {};
    statusRequest = async () => new Response(JSON.stringify(statusReading(reading)), { status: 200 });
    fetcher = vi.fn((input: RequestInfo | URL, init?: RequestInit) => String(input).endsWith('/api/radio/status')
      ? statusRequest(init)
      : Promise.resolve(new Response(JSON.stringify({ now_playing: { song: metadata } }), { status: 200 })));
    vi.stubGlobal('fetch', fetcher);
    vi.stubGlobal('Audio', NewsParityAudio);
    vi.stubGlobal('requestAnimationFrame', vi.fn(() => 1));
    vi.stubGlobal('cancelAnimationFrame', vi.fn());
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn() })));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('visible');
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
  });

  afterEach(() => {
    stop?.();
    stop = undefined;
    document.body.innerHTML = '';
    vi.clearAllTimers();
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows only one play, pause or spinner icon and reflects confirmed playback and errors', async () => {
    let finish!: () => void;
    NewsParityAudio.result = () => new Promise<void>(resolve => { finish = resolve; });
    open();
    await flushPromises();
    expect(NewsParityAudio.instances).toHaveLength(0);
    expect(visibleIcons()).toEqual(['play-icon']);
    play().click();
    expect(visibleIcons()).toEqual(['spinner']);
    expect(root().classList.contains('is-playing')).toBe(false);
    finish();
    await flushPromises();
    expect(visibleIcons()).toEqual(['pause-icon']);
    expect(root().classList.contains('is-playing')).toBe(true);
    play().click();
    expect(visibleIcons()).toEqual(['play-icon']);
    expect(root().classList.contains('is-playing')).toBe(false);
    NewsParityAudio.result = () => Promise.reject(new DOMException('Gesture required', 'NotAllowedError'));
    play().click();
    await flushPromises();
    expect(visibleIcons()).toEqual(['play-icon']);
    expect(root().classList.contains('has-error')).toBe(true);
    expect(element('status').textContent).toBe('Press play');
    expect(NewsParityAudio.instances).toHaveLength(1);
  });

  it('restores mute and volume, changes both controls on the same audio element and saves preferences', async () => {
    localStorage.setItem(PLAYER_PREFERENCES_KEY, JSON.stringify({ volume: 0.3, isMuted: true }));
    open();
    await flushPromises();
    const range = element<HTMLInputElement>('volume');
    const mute = element<HTMLButtonElement>('mute');
    expect(range.value).toBe('0');
    expect(mute.getAttribute('aria-label')).toBe('Unmute');
    expect(NewsParityAudio.instances).toHaveLength(0);
    play().click();
    await flushPromises();
    const audio = NewsParityAudio.instances[0];
    expect(audio.volume).toBe(0.3);
    expect(audio.muted).toBe(true);
    mute.click();
    expect(range.value).toBe('0.3');
    expect(audio.muted).toBe(false);
    range.value = '0.45';
    range.dispatchEvent(new Event('input'));
    expect(audio.volume).toBe(0.45);
    expect(range.style.getPropertyValue('--volume')).toBe('45%');
    mute.click();
    expect(audio.muted).toBe(true);
    expect(JSON.parse(localStorage.getItem(PLAYER_PREFERENCES_KEY)!)).toEqual({ volume: 0.45, isMuted: true });
    expect(NewsParityAudio.instances).toEqual([audio]);
  });

  it('reflects native volume and mute in News controls and preferences without restarting playback', async () => {
    open();
    await flushPromises();
    play().click();
    await flushPromises();
    const audio = NewsParityAudio.instances[0];
    const range = element<HTMLInputElement>('volume');
    const mute = element<HTMLButtonElement>('mute');

    audio.volume = 0.27;
    audio.dispatchEvent(new Event('volumechange'));
    expect(range.value).toBe('0.27');
    expect(range.style.getPropertyValue('--volume')).toBe('27%');
    expect(JSON.parse(localStorage.getItem(PLAYER_PREFERENCES_KEY)!)).toEqual({ volume: 0.27, isMuted: false });

    audio.muted = true;
    audio.dispatchEvent(new Event('volumechange'));
    expect(range.value).toBe('0');
    expect(range.style.getPropertyValue('--volume')).toBe('0%');
    expect(mute.getAttribute('aria-label')).toBe('Unmute');
    expect(JSON.parse(localStorage.getItem(PLAYER_PREFERENCES_KEY)!)).toEqual({ volume: 0.27, isMuted: true });

    audio.muted = false;
    audio.dispatchEvent(new Event('volumechange'));
    expect(range.value).toBe('0.27');
    expect(range.style.getPropertyValue('--volume')).toBe('27%');
    expect(mute.getAttribute('aria-label')).toBe('Mute');
    range.value = '0.61';
    range.dispatchEvent(new Event('input'));
    expect(audio.volume).toBe(0.61);
    expect(range.style.getPropertyValue('--volume')).toBe('61%');
    expect(JSON.parse(localStorage.getItem(PLAYER_PREFERENCES_KEY)!)).toEqual({ volume: 0.61, isMuted: false });
    expect(root().classList.contains('is-playing')).toBe(true);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.pause).not.toHaveBeenCalled();
    expect(audio.load).not.toHaveBeenCalled();
    expect(NewsParityAudio.instances).toEqual([audio]);
  });

  it('uses live artwork with a station fallback, restores track artwork and treats provider strings as text', async () => {
    metadata.title = 'Rayan FM | مباشر الآن | LIVE NOW';
    open();
    await flushPromises();
    const image = element<HTMLImageElement>('artwork');
    expect(image.src).toBe('https://rayanfm.net/assets/images/live-studio.webp');
    image.dispatchEvent(new Event('error'));
    expect(image.src).toBe(stationLogo);
    expect(image.parentElement?.classList.contains('is-station-artwork')).toBe(true);
    metadata = { title: '<img src=x onerror=alert(1)> Song', artist: '<script>Presenter</script>', art: cover };
    await vi.advanceTimersByTimeAsync(15000);
    expect(image.src).toBe(cover);
    expect(image.parentElement?.classList.contains('is-station-artwork')).toBe(false);
    expect(element('title').textContent).toBe(metadata.title);
    expect(element('artist').textContent).toBe(metadata.artist);
    expect(element('title').querySelector('img')).toBeNull();
    expect(element('artist').querySelector('script')).toBeNull();
    expect(document.getElementById('article')?.textContent).toBe('Published article');
    expect(NewsParityAudio.instances).toHaveLength(0);
  });

  it('renders estimated, stale, offline and unknown listener readings consistently', async () => {
    open();
    await flushPromises();
    expect(element('connection').textContent).toBe('On air');
    expect(element('listeners').textContent).toBe('3');
    expect(element('listener-label').textContent).toBe('estimated listeners');
    expect(element('listener-copy').hasAttribute('hidden')).toBe(false);

    reading = { stale: true };
    await vi.advanceTimersByTimeAsync(30000);
    expect(element('connection').textContent).toBe('Delayed');
    expect(element('listeners').textContent).toBe('—');
    expect(element('stats').classList.contains('stats-unavailable')).toBe(true);
    expect(element<HTMLImageElement>('artwork').src).toBe(stationLogo);

    reading = { online: false, currentListeners: 0 };
    await vi.advanceTimersByTimeAsync(30000);
    expect(element('connection').textContent).toBe('Offline');
    expect(element('listeners').textContent).toBe('0');
    expect(element<HTMLImageElement>('artwork').src).toBe(stationLogo);

    reading = { currentListeners: null };
    await vi.advanceTimersByTimeAsync(30000);
    expect(element('listener-copy').hasAttribute('hidden')).toBe(true);
    expect(element('stats').textContent).not.toContain('3');
    statusRequest = async () => { throw new Error('Unavailable'); };
    await vi.advanceTimersByTimeAsync(30000);
    expect(element('connection').textContent).toBe('Unavailable');
    expect(element('listener-copy').hasAttribute('hidden')).toBe(true);
  });

  it('aborts status polling, ignores late readings and releases controls after cleanup', async () => {
    let finish!: (response: Response) => void;
    let signal: AbortSignal | null | undefined;
    statusRequest = init => {
      signal = init?.signal;
      return new Promise<Response>(resolve => { finish = resolve; });
    };
    open();
    await flushPromises();
    expect(element('connection').textContent).toBe('Unavailable');
    stop?.();
    stop = undefined;
    expect(signal?.aborted).toBe(true);
    finish(new Response(JSON.stringify(statusReading({ currentListeners: 99 })), { status: 200 }));
    await flushPromises();
    expect(element('connection').textContent).toBe('Unavailable');
    expect(root().hidden).toBe(true);
    const count = fetcher.mock.calls.length;
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('online'));
    play().click();
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetcher.mock.calls).toHaveLength(count);
    expect(NewsParityAudio.instances).toHaveLength(0);
    expect(vi.getTimerCount()).toBe(0);
  });
});
