import { createShoutstreamPlayer, IDLE_VISUALIZER_BARS, isLiveBroadcastTitle, type ShoutstreamPlaybackState } from './shoutstream-player';
import { createRadioMediaSession } from './media-session';
import { usePlayerPreferences } from '../composables/usePlayerPreferences';
import { trackRadioPlaybackDiagnostic } from '../analytics/player-analytics';
import { fetchRadioStatus, installRadioStatusPolling, type PublicRadioStatus } from './radio-status';
import { formatListenerEstimate } from '../utils/radioListeners';
import { stationWaveformPath } from '../utils/stationWaveform';
import { radioConfig } from '../config/radio';
import { shoutstreamFallbacks } from '../config/shoutstream';

const labels = {
  en: { listen: 'Listen Live', play: 'Play', pause: 'Pause', cancel: 'Cancel playback', live: 'Live Stream', ready: 'Ready', connecting: 'Connecting', buffering: 'Buffering', reconnecting: 'Reconnecting', offline: 'Offline', paused: 'Paused', onAir: 'On air', pressPlay: 'Press play', streamError: 'Stream error', addStreamUrl: 'Stream unavailable', loadingInfo: 'Loading info', mute: 'Mute', unmute: 'Unmute', volume: 'Volume', online: 'On air', stale: 'Delayed', unavailable: 'Unavailable', listeners: 'estimated listeners' },
  ar: { listen: 'استمع مباشرة', play: 'تشغيل', pause: 'إيقاف', cancel: 'إلغاء التشغيل', live: 'البث المباشر', ready: 'جاهز', connecting: 'جارٍ الاتصال', buffering: 'جارٍ التحميل', reconnecting: 'جارٍ إعادة الاتصال', offline: 'غير متصل', paused: 'متوقف مؤقتاً', onAir: 'على الهواء', pressPlay: 'اضغط للتشغيل', streamError: 'خطأ في البث', addStreamUrl: 'البث غير متاح', loadingInfo: 'جارٍ تحميل المعلومات', mute: 'كتم الصوت', unmute: 'إلغاء كتم الصوت', volume: 'الصوت', online: 'مباشر', stale: 'بيانات متأخرة', unavailable: 'غير متاح', listeners: 'مستمعًا تقديريًا' },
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
  const artwork = root.querySelector<HTMLImageElement>('[data-news-radio-artwork]');
  const artworkFallback = root.querySelector<SVGElement>('[data-news-radio-artwork-fallback]');
  const mute = root.querySelector<HTMLButtonElement>('[data-news-radio-mute]');
  const volume = root.querySelector<HTMLInputElement>('[data-news-radio-volume]');
  const bars = [...root.querySelectorAll<HTMLElement>('[data-news-radio-bar]')];
  const backdropPaths = [...document.querySelectorAll<SVGPathElement>('.news-content-wave-backdrop path, main .waveform path')];
  const playIcon = root.querySelector<SVGElement>('[data-news-radio-play-icon]');
  const pauseIcon = root.querySelector<SVGElement>('[data-news-radio-pause-icon]');
  const spinner = root.querySelector<SVGElement>('[data-news-radio-spinner]');
  const stats = root.querySelector<HTMLElement>('[data-news-radio-stats]');
  const connection = root.querySelector<HTMLElement>('[data-news-radio-connection]');
  const listeners = root.querySelector<HTMLElement>('[data-news-radio-listeners]');
  const listenerCopy = root.querySelector<HTMLElement>('[data-news-radio-listener-copy]');
  const listenerLabel = root.querySelector<HTMLElement>('[data-news-radio-listener-label]');
  const stationName = locale === 'ar' ? 'راديو الريان' : 'Rayan FM';
  const stationLogo = 'https://rayanfm.net/assets/logos/rayan-logo.png';
  const view = document.defaultView;
  const preferences = usePlayerPreferences();
  let destroyed = false;
  const updateHeight = () => {
    if (destroyed) return;
    const height = root.getBoundingClientRect().height;
    if (height > 0) {
      document.documentElement.style.setProperty('--news-radio-space', `${Math.ceil(height) + 8}px`);
      document.documentElement.style.setProperty('--radio-player-height', `${Math.ceil(height)}px`);
    }
  };
  let state: ShoutstreamPlaybackState | null = null;
  let radioStatus: PublicRadioStatus | null = null;
  let lastFreshPublicSong: string | null = null;
  let liveArtworkFailed = false;
  let hadLiveTitle = false;
  let hasLiveTitle = false;
  let media: ReturnType<typeof createRadioMediaSession> | null = null;
  const render = (next: ShoutstreamPlaybackState) => {
    state = next;
    preferences.persist(next);
    const active = !next.isAwaitingNativeResume && (next.isPlaying || next.hasPlayIntent);
    const label = active ? next.isLoading ? t.cancel : t.pause : t.listen;
    for (const control of controls) {
      control.setAttribute('aria-pressed', String(active));
      control.setAttribute('aria-label', control.classList.contains('player-play') ? active ? t.pause : t.play : label);
      const text = control.querySelector('[data-news-radio-label]');
      if (text) text.textContent = label;
    }
    const suppliedTitle = next.currentTrack?.title;
    const broadcastTitle = suppliedTitle && suppliedTitle !== t.live
      ? suppliedTitle : radioStatus?.online && !radioStatus.stale ? radioStatus.currentSong || '' : '';
    const nextTitle = broadcastTitle || suppliedTitle || t.live;
    const nextArtist = next.artist || stationName;
    hasLiveTitle = isLiveBroadcastTitle(broadcastTitle);
    if (hasLiveTitle !== hadLiveTitle) liveArtworkFailed = false;
    hadLiveTitle = hasLiveTitle;
    const nextArtwork = radioStatus?.stale || radioStatus?.online === false ? stationLogo
      : hasLiveTitle ? liveArtworkFailed ? stationLogo : 'https://rayanfm.net/assets/images/live-studio.webp'
        : next.artwork;
    const nextStatus = t[next.status as keyof typeof t] || t.ready;
    for (const title of titles) { title.textContent = nextTitle; title.title = nextTitle; }
    for (const artist of artists) artist.textContent = nextArtist;
    for (const status of statuses) status.textContent = nextStatus;
    root.classList.toggle('is-loading', Boolean(next.isLoading));
    root.classList.toggle('is-playing', next.isPlaying);
    root.classList.toggle('has-error', next.mode === 'error');
    const show = (element: Element | null, visible: boolean) => element?.toggleAttribute('hidden', !visible);
    show(spinner, next.isLoading);
    show(pauseIcon, !next.isLoading && next.isPlaying);
    show(playIcon, !next.isLoading && !next.isPlaying);
    if (artwork) {
      if (nextArtwork && artwork.getAttribute('src') !== nextArtwork) artwork.src = nextArtwork;
      show(artwork, Boolean(nextArtwork));
      show(artworkFallback, !nextArtwork);
      artwork.parentElement?.classList.toggle('is-station-artwork', nextArtwork === stationLogo);
    }
    const effectiveVolume = next.isMuted ? 0 : next.volume;
    if (volume) {
      volume.value = String(effectiveVolume);
      volume.style.setProperty('--volume', `${effectiveVolume * 100}%`);
    }
    if (mute) {
      mute.setAttribute('aria-label', effectiveVolume === 0 ? t.unmute : t.mute);
      mute.setAttribute('aria-pressed', String(effectiveVolume === 0));
      mute.querySelector('[data-news-radio-volume-icon]')?.setAttribute('d', effectiveVolume === 0
        ? 'm16 9 5 6m0-6-5 6' : effectiveVolume < 0.5
          ? 'M15 8a6 6 0 0 1 0 8' : 'M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14');
    }
    const connectionLabel = !radioStatus ? t.unavailable : radioStatus.stale ? t.stale
      : radioStatus.online ? t.online : locale === 'ar' ? 'متوقف' : t.offline;
    const countVisible = typeof radioStatus?.currentListeners === 'number';
    const count = formatListenerEstimate(radioStatus?.stale ? null : radioStatus?.currentListeners, locale);
    if (connection) connection.textContent = connectionLabel;
    if (listeners) listeners.textContent = count;
    if (listenerLabel) listenerLabel.textContent = t.listeners;
    show(listeners, countVisible);
    show(listenerCopy, countVisible);
    for (const separator of root.querySelectorAll('[data-news-radio-listener-separator]')) show(separator, countVisible);
    if (stats) {
      stats.classList.toggle('stats-unavailable', !radioStatus || radioStatus.stale);
      stats.title = countVisible ? `${connectionLabel} · ${count} ${t.listeners}` : connectionLabel;
    }
    const mediaTitle = document.visibilityState === 'hidden' && nextTitle === t.live
      ? lastFreshPublicSong || nextTitle : nextTitle;
    media?.update({ title: mediaTitle, artist: nextArtist,
      stationName: `${stationName} 90.2`, liveLabel: t.live,
      artwork: nextArtwork === stationLogo ? '/assets/logos/rayan-icon-512.png' : nextArtwork,
      playbackState: next.isPlaying ? 'playing' : 'paused' });
    updateHeight();
  };
  const controller = createShoutstreamPlayer({
    name: stationName, logo: stationLogo, src: radioConfig.streamUrl,
    fallbackSrcs: shoutstreamFallbacks(radioConfig.streamUrl), meta: radioConfig.jsonUrl,
  }, {
    volume: preferences.preferences.value.volume,
    muted: preferences.preferences.value.isMuted,
    labels: { liveRadio: t.live },
    onState: render,
    onDiagnostic: trackRadioPlaybackDiagnostic,
    onVisualization: values => {
      values.forEach((bar, index) => {
        if (bars[index]) {
          bars[index].style.height = `${bar.height}px`;
          bars[index].style.opacity = String(bar.opacity);
        }
      });
      if (backdropPaths.length) {
        const path = stationWaveformPath(values);
        backdropPaths.forEach(wave => wave.setAttribute("d", path));
      }
    },
  });
  media = createRadioMediaSession({ play: () => controller.play('media-session'),
    pause: () => controller.pause('media-session'), stop: () => controller.pause('media-session') },
  { nativePauseWhilePlaying: true, nativePlaybackState: true });
  if (state) render(state);
  const localHost = view?.location.hostname || '';
  const localStatus = ['localhost', '[::1]'].includes(localHost) || /^127\.\d+\.\d+\.\d+$/.test(localHost);
  const stopStatusPolling = installRadioStatusPolling(status => {
    if (destroyed) return;
    if (status && !status.stale) lastFreshPublicSong = status.currentSong;
    else if (document.visibilityState !== 'hidden') lastFreshPublicSong = null;
    radioStatus = status;
    if (state) render(state);
  }, localStatus ? signal => fetchRadioStatus(signal, { baseUrl: view!.location.origin, development: true }) : undefined);
  const changeVolume = () => { if (volume) controller.setVolume(Number(volume.value)); };
  const toggleMute = () => {
    if (state?.volume === 0 && !state.isMuted) controller.setVolume(0.8);
    else controller.setMuted(!state?.isMuted);
  };
  const artworkError = () => {
    if (hasLiveTitle) {
      liveArtworkFailed = true;
      if (state) render(state);
    } else controller.onArtworkError();
  };
  volume?.addEventListener('input', changeVolume);
  mute?.addEventListener('click', toggleMute);
  artwork?.addEventListener('error', artworkError);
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
    stopStatusPolling();
    preferences.stop();
    volume?.removeEventListener('input', changeVolume);
    mute?.removeEventListener('click', toggleMute);
    artwork?.removeEventListener('error', artworkError);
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
    document.documentElement.style.removeProperty('--radio-player-height');
    root.classList.remove('is-loading', 'is-playing', 'has-error');
    controller.destroy();
    backdropPaths.forEach(wave => wave.setAttribute("d", stationWaveformPath(IDLE_VISUALIZER_BARS)));
    media?.destroy();
    root.hidden = true;
    document.body.classList.remove('has-news-radio');
  };
  const pagehide = (event: PageTransitionEvent) => { if (!event.persisted) destroy(); };
  view?.addEventListener('pagehide', pagehide);
  return destroy;
}
