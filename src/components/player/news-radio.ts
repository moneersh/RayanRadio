import { createShoutstreamPlayer, type ShoutstreamPlaybackState } from './shoutstream-player';
import { createRadioMediaSession } from './media-session';

const labels = {
  en: { listen: 'Listen Live', pause: 'Pause', cancel: 'Cancel playback', live: 'Live radio', ready: 'Ready', connecting: 'Connecting', buffering: 'Buffering', reconnecting: 'Reconnecting', paused: 'Paused', onAir: 'On air', pressPlay: 'Press play', streamError: 'Stream error', addStreamUrl: 'Stream unavailable', loadingInfo: 'Loading info' },
  ar: { listen: 'استمع مباشرة', pause: 'إيقاف', cancel: 'إلغاء التشغيل', live: 'البث الإذاعي المباشر', ready: 'جاهز', connecting: 'جارٍ الاتصال', buffering: 'جارٍ التحميل', reconnecting: 'جارٍ إعادة الاتصال', paused: 'متوقف مؤقتاً', onAir: 'على الهواء', pressPlay: 'اضغط للتشغيل', streamError: 'خطأ في البث', addStreamUrl: 'البث غير متاح', loadingInfo: 'جارٍ تحميل المعلومات' },
};

/** Enhance the editorial News shell without hydrating or replacing its article. */
export function installNewsRadio(document: Document = window.document) {
  const root = document.getElementById('news-radio-player');
  if (!root) return () => {};
  const locale = document.documentElement.lang === 'en' ? 'en' : 'ar';
  const t = labels[locale];
  const controls = [...document.querySelectorAll<HTMLElement>('[data-news-radio-toggle]')];
  const titles = [...root.querySelectorAll<HTMLElement>('[data-news-radio-title]')];
  const artists = [...root.querySelectorAll<HTMLElement>('[data-news-radio-artist]')];
  const statuses = [...root.querySelectorAll<HTMLElement>('[data-news-radio-status]')];
  const view = document.defaultView;
  let destroyed = false;
  const updateHeight = () => {
    if (destroyed) return;
    const height = root.getBoundingClientRect().height;
    if (height > 0) document.documentElement.style.setProperty('--news-radio-space', `${Math.ceil(height) + 8}px`);
  };
  let state: ShoutstreamPlaybackState | null = null;
  let media: ReturnType<typeof createRadioMediaSession> | null = null;
  const render = (next: ShoutstreamPlaybackState) => {
    state = next;
    const active = next.isPlaying || next.hasPlayIntent;
    const label = active ? next.isLoading ? t.cancel : t.pause : t.listen;
    for (const control of controls) {
      control.setAttribute('aria-pressed', String(active));
      control.setAttribute('aria-label', label);
      const text = control.querySelector('[data-news-radio-label]');
      if (text) text.textContent = label;
    }
    const nextTitle = next.currentTrack?.title || t.live;
    const nextArtist = next.artist || 'Rayan FM 90.2';
    const nextStatus = t[next.status as keyof typeof t] || t.ready;
    for (const title of titles) { title.textContent = nextTitle; title.title = nextTitle; }
    for (const artist of artists) artist.textContent = nextArtist;
    for (const status of statuses) status.textContent = nextStatus;
    root.classList.toggle('is-loading', Boolean(next.isLoading));
    media?.update({ title: nextTitle, artist: nextArtist,
      stationName: 'Rayan FM 90.2', liveLabel: t.live, artwork: '/assets/logos/rayan-icon-512.png',
      playbackState: next.isPlaying ? 'playing' : 'paused' });
    updateHeight();
  };
  const controller = createShoutstreamPlayer({}, { labels: { liveRadio: t.live }, onState: render });
  media = createRadioMediaSession({ play: controller.play, pause: controller.pause, stop: controller.pause });
  if (state) render(state);
  const click = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    void controller.togglePlay();
  };
  const keydown = (event: KeyboardEvent) => {
    // Enter already activates a native anchor; Space supplies button semantics.
    if (event.key !== ' ' || event.repeat || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
      || !(event.currentTarget instanceof HTMLAnchorElement)) return;
    event.preventDefault();
    void controller.togglePlay();
  };
  for (const control of controls) {
    if (control instanceof HTMLAnchorElement) control.setAttribute('role', 'button');
    control.addEventListener('click', click);
    control.addEventListener('keydown', keydown);
  }
  root.hidden = false;
  document.body.classList.add('has-news-radio');
  const ResizeObserverClass = view?.ResizeObserver;
  const resizeObserver = typeof ResizeObserverClass === 'function' ? new ResizeObserverClass(updateHeight) : null;
  resizeObserver?.observe(root, { box: 'border-box' });
  view?.addEventListener('resize', updateHeight);
  updateHeight();
  const destroy = () => {
    if (destroyed) return;
    destroyed = true;
    for (const control of controls) {
      control.removeEventListener('click', click);
      control.removeEventListener('keydown', keydown);
      control.removeAttribute('aria-pressed');
      control.removeAttribute('aria-label');
      if (control instanceof HTMLAnchorElement) control.removeAttribute('role');
      const text = control.querySelector('[data-news-radio-label]');
      if (text) text.textContent = t.listen;
    }
    view?.removeEventListener('pagehide', pagehide);
    view?.removeEventListener('resize', updateHeight);
    resizeObserver?.disconnect();
    document.documentElement.style.removeProperty('--news-radio-space');
    root.classList.remove('is-loading');
    controller.destroy();
    media?.destroy();
    root.hidden = true;
    document.body.classList.remove('has-news-radio');
  };
  const pagehide = (event: PageTransitionEvent) => { if (!event.persisted) destroy(); };
  view?.addEventListener('pagehide', pagehide);
  return destroy;
}
