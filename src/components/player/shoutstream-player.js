/* global AbortController, Audio, URL, cancelAnimationFrame, clearInterval, clearTimeout, fetch, performance, requestAnimationFrame, setInterval, setTimeout, window */
// Audio and stream metadata only. Vue owns all markup, styling and UI state.
export const DEFAULT_SHOUTSTREAM_CONFIG = Object.freeze({
  name: 'Rayan FM 90.2',
  src: 'https://broadcast.shoutstream.co.uk/stream/8078/stream',
  meta: 'https://broadcast.shoutstream.co.uk:2020/json/stream/8078',
  logo: '/assets/logos/RayanGoogleProfile.png',
});

export const IDLE_VISUALIZER_BARS = Object.freeze(
  [9, 14, 19, 11, 23, 16, 27, 13, 21, 17, 25, 12, 20, 15]
    .map(height => Object.freeze({ height, opacity: 0.45 })),
);

export function createShoutstreamPlayer(config = DEFAULT_SHOUTSTREAM_CONFIG, options = {}) {
  const c = { ...DEFAULT_SHOUTSTREAM_CONFIG, ...config };
  const cleanUrl = value => /^https?:\/\/[^\s]+$/i.test(String(value || '')) ? String(value) : '';
  const name = String(c.name || DEFAULT_SHOUTSTREAM_CONFIG.name).slice(0, 80);
  const src = cleanUrl(c.src), metaUrl = cleanUrl(c.meta);
  const logo = /^\/(?!\/)/.test(c.logo || '') ? c.logo : cleanUrl(c.logo);
  let labels = { liveRadio: 'Live radio', ...options.labels };
  let destroyed = false, playing = false, loading = false, muted = Boolean(options.muted);
  let volume = Number.isFinite(options.volume) ? Math.max(0, Math.min(1, options.volume)) : 0.8;
  let audio = null, audioCleanup = null, ctx = null, analyser = null, freq = null, raf = 0, zeroFrames = 0;
  let triedPlain = false, wantedPlaying = false, generation = 0, playPromise = null, fallbackPromise = null;
  let metaTimer = null, metaAbort = null, metaTimeout = null;
  let artworkCandidate = '', stateKey = 'ready', mode = 'idle', metadata = { title: '', artist: '', art: '' };
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const emit = () => {
    if (!destroyed) options.onState?.({
      isPlaying: playing, isLoading: loading, isMuted: muted, volume, isLive: true,
      hasPlayIntent: wantedPlaying, status: stateKey, mode,
      artist: metadata.artist || '', stationName: metadata.station || name,
      artwork: artworkCandidate,
      currentTrack: { title: (metadata.title || labels.liveRadio).slice(0, 120), image: artworkCandidate || undefined },
    });
  };
  const setMode = (key, nextMode = 'idle') => {
    if (destroyed) return;
    stateKey = key; mode = nextMode; loading = mode === 'loading'; emit();
  };
  const syncVolume = () => { if (audio) { audio.volume = volume; audio.muted = muted; } };
  const setArtwork = url => { if (!destroyed) artworkCandidate = cleanUrl(url) || logo; };
  const onArtworkError = () => {
    if (destroyed) return;
    artworkCandidate = logo && artworkCandidate !== logo ? logo : '';
    emit();
  };
  const escTrack = value => String(value ?? '').replace(/^now\s*playing\s*:\s*/i, '').trim();
  const isObj = value => value !== null && typeof value === 'object';
  const getPath = (object, path) => path.reduce((value, key) => isObj(value) ? value[key] : undefined, object);
  const first = (object, paths) => {
    for (const path of paths) {
      const value = getPath(object, path);
      if (typeof value === 'string' && value.trim()) return value.trim();
      if (typeof value === 'number' && Number.isFinite(value)) return String(value);
    }
    return '';
  };
  const firstBool = (object, paths) => {
    for (const path of paths) {
      const value = getPath(object, path);
      if (typeof value === 'boolean') return value;
      if (typeof value === 'number') return value > 0;
      if (typeof value === 'string') {
        if (['true', 'yes', 'online', 'on', '1', 'playing'].includes(value.toLowerCase().trim())) return true;
        if (['false', 'no', 'offline', 'off', '0', 'stopped'].includes(value.toLowerCase().trim())) return false;
      }
    }
    return null;
  };
  const genericFind = (object, keys, depth = 0) => {
    if (depth > 5 || !isObj(object)) return '';
    const entries = Object.entries(object).filter(([key]) => !/history|recent|played|playlist|upcoming/i.test(key));
    for (const [key, value] of entries) if (keys.includes(key.toLowerCase()) && typeof value === 'string' && value.trim()) return value.trim();
    for (const [, value] of entries) if (isObj(value)) {
      const found = genericFind(value, keys, depth + 1);
      if (found) return found;
    }
    return '';
  };
  const splitTrack = value => {
    const text = escTrack(value);
    for (const separator of [' - ', ' – ', ' — ', ' | ']) {
      const index = text.indexOf(separator);
      if (index > 0 && index < text.length - separator.length) return { artist: text.slice(0, index).trim(), title: text.slice(index + separator.length).trim() };
    }
    return { artist: '', title: text };
  };
  const parseMeta = data => {
    if (!isObj(data)) return {};
    const d = Array.isArray(data) ? data[0] || {} : data;
    let source = getPath(d, ['icestats', 'source']);
    if (Array.isArray(source)) source = source.find(item => isObj(item) && (item.title || item.artist || item.server_name)) || source[0];
    let artist = first(d, [['now_playing', 'song', 'artist'], ['nowplaying', 'song', 'artist'], ['current_song', 'artist'], ['currenttrack', 'artist'], ['current_track', 'artist'], ['song', 'artist'], ['artist']]);
    let title = first(d, [['now_playing', 'song', 'title'], ['nowplaying', 'song', 'title'], ['current_song', 'title'], ['currenttrack', 'title'], ['current_track', 'title'], ['song', 'title'], ['songtitle'], ['tracktitle']]);
    let text = first(d, [['now_playing', 'song', 'text'], ['nowplaying', 'song', 'text'], ['nowplaying'], ['now_playing'], ['current_song'], ['currenttrack'], ['songtitle'], ['song']]);
    if (isObj(source)) { artist ||= typeof source.artist === 'string' ? source.artist.trim() : ''; title ||= typeof source.title === 'string' ? source.title.trim() : ''; text ||= typeof source.title === 'string' ? source.title.trim() : ''; }
    if ((!artist || !title) && text) { const split = splitTrack(text); artist ||= split.artist; title ||= split.title; }
    title ||= genericFind(d, ['songtitle', 'tracktitle', 'title', 'track', 'nowplaying']);
    artist ||= genericFind(d, ['artist', 'author']);
    let art = first(d, [['now_playing', 'song', 'art'], ['now_playing', 'song', 'artwork'], ['now_playing', 'song', 'cover'], ['nowplaying', 'song', 'art'], ['nowplaying', 'song', 'artwork'], ['coverart'], ['cover_art'], ['albumart'], ['album_art'], ['artwork'], ['art']]);
    art ||= genericFind(d, ['coverart', 'cover_art', 'albumart', 'album_art', 'artwork', 'image', 'cover', 'art']);
    try { art = art ? cleanUrl(new URL(art, metaUrl).href) : ''; } catch { art = ''; }
    let station = first(d, [['station', 'name'], ['station', 'display_name'], ['servername'], ['server_name'], ['servertitle'], ['name']]);
    if (isObj(source) && !station) station = String(source.server_name || source.server_description || '').trim();
    return { artist: escTrack(artist), title: escTrack(title), art, station, online: firstBool(d, [['is_online'], ['status'], ['online'], ['streamstatus'], ['stream_status']]) };
  };
  const refreshArtwork = () => {
    setArtwork(metadata.art);
  };
  const fetchMeta = async () => {
    if (destroyed || !metaUrl) return;
    metaAbort?.abort();
    clearTimeout(metaTimeout);
    const request = new AbortController();
    metaAbort = request;
    metaTimeout = setTimeout(() => request.abort(), 7000);
    try {
      const response = await fetch(metaUrl, { cache: 'no-store', credentials: 'omit', signal: request.signal, headers: { Accept: 'application/json,text/plain,*/*' } });
      if (!response.ok) throw new Error('Metadata unavailable');
      const text = await response.text();
      let data;
      try { data = JSON.parse(text); } catch { const wrapped = text.match(/^[^(]*\((.*)\)\s*;?$/s); if (!wrapped) throw new Error('Invalid metadata'); data = JSON.parse(wrapped[1]); }
      if (destroyed || request.signal.aborted || request !== metaAbort) return;
      metadata = parseMeta(data);
      refreshArtwork();
      if (!playing && !wantedPlaying && !loading) {
        if (metadata.online === false) setMode('offline', 'error');
        else if (stateKey === 'loadingInfo' || stateKey === 'offline') setMode('ready');
      }
      emit();
    } catch {
      if (!destroyed && request === metaAbort && stateKey === 'loadingInfo') setMode('ready');
    } finally {
      if (request === metaAbort) { clearTimeout(metaTimeout); metaTimeout = null; metaAbort = null; }
    }
  };
  const publishBars = bars => { if (!destroyed) options.onVisualization?.(bars); };
  const idleBars = () => publishBars(IDLE_VISUALIZER_BARS);
  const stopViz = () => { if (raf) cancelAnimationFrame(raf); raf = 0; idleBars(); };
  const fallbackViz = () => {
    if (destroyed || !playing || reducedMotion?.matches) return;
    const now = performance.now() / 120;
    publishBars(IDLE_VISUALIZER_BARS.map((_, index) => {
      const bass = (Math.sin(now * .68 + index * .52) + 1) / 2;
      const mid = (Math.sin(now * .96 + index * .87) + 1) / 2;
      const hit = (Math.sin(now * .31 + index * 1.71) + 1) / 2;
      return { height: 5 + (bass * .5 + mid * .35 + hit * .15) * 27, opacity: .55 + bass * .4 };
    }));
    raf = requestAnimationFrame(fallbackViz);
  };
  const analyserViz = () => {
    if (destroyed || !playing || reducedMotion?.matches) return;
    if (!analyser || !freq) return fallbackViz();
    analyser.getByteFrequencyData(freq);
    let total = 0;
    const usable = Math.min(freq.length, 96), count = IDLE_VISUALIZER_BARS.length;
    const bars = IDLE_VISUALIZER_BARS.map((_, index) => {
      const start = Math.floor(index * usable / count), end = Math.max(start + 1, Math.floor((index + 1) * usable / count));
      let sum = 0; for (let i = start; i < end; i++) sum += freq[i];
      let value = sum / (end - start) / 255; total += value; value = Math.min(1, value * 1.45);
      return { height: 5 + Math.pow(value, .82) * 27, opacity: .48 + value * .5 };
    });
    publishBars(bars);
    zeroFrames = total / count < .004 ? zeroFrames + 1 : 0;
    if (zeroFrames > 40) { analyser = null; freq = null; return fallbackViz(); }
    raf = requestAnimationFrame(analyserViz);
  };
  const startViz = () => { stopViz(); zeroFrames = 0; if (!reducedMotion?.matches) raf = requestAnimationFrame(analyser && freq ? analyserViz : fallbackViz); };
  const closeContext = () => {
    const previous = ctx; ctx = null; analyser = null; freq = null;
    try { previous?.close()?.catch(() => {}); } catch { /* Already closed. */ }
  };
  const releaseAudio = () => {
    const previous = audio; audio = null;
    audioCleanup?.(); audioCleanup = null;
    if (previous) { previous.pause(); previous.removeAttribute('src'); previous.load(); }
  };
  const makeAudio = useCors => {
    const element = new Audio();
    element.preload = 'none';
    if (useCors) element.crossOrigin = 'anonymous';
    element.src = src; element.volume = volume; element.muted = muted;
    const cleanups = [];
    const bind = (event, handler) => {
      const guarded = () => { if (!destroyed && audio === element) handler(); };
      element.addEventListener(event, guarded);
      cleanups.push(() => element.removeEventListener(event, guarded));
    };
    bind('loadstart', () => { if (wantedPlaying) setMode('connecting', 'loading'); });
    bind('waiting', () => { if (wantedPlaying) setMode('buffering', 'loading'); });
    bind('stalled', () => { if (wantedPlaying) setMode('reconnecting', 'loading'); });
    bind('playing', () => {
      if (!wantedPlaying) { element.pause(); return; }
      playing = true; setMode('onAir', 'playing'); startViz();
    });
    bind('pause', () => { playing = false; stopViz(); if (!wantedPlaying) setMode('paused'); });
    bind('error', () => {
      if (!wantedPlaying) return;
      if (!triedPlain && element.crossOrigin) void switchToPlain();
      else { wantedPlaying = false; playing = false; stopViz(); setMode('streamError', 'error'); }
    });
    audioCleanup = () => cleanups.forEach(cleanup => cleanup());
    return element;
  };
  const setupAnalyser = () => {
    try {
      const AudioContext = window.AudioContext || window.webkitAudioContext;
      if (!AudioContext || reducedMotion?.matches) return;
      ctx = new AudioContext();
      const source = ctx.createMediaElementSource(audio);
      analyser = ctx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = .58;
      freq = new Uint8Array(analyser.frequencyBinCount); source.connect(analyser); analyser.connect(ctx.destination);
    } catch { closeContext(); }
  };
  const playAudio = async (element, attempt) => {
    await element.play();
    if (destroyed || !wantedPlaying || generation !== attempt || audio !== element) { element.pause(); return; }
    playing = true; setMode('onAir', 'playing'); startViz();
  };
  const switchToPlain = () => {
    if (fallbackPromise) return fallbackPromise;
    if (destroyed || !wantedPlaying || triedPlain) return Promise.resolve();
    triedPlain = true;
    playing = false; stopViz(); releaseAudio(); closeContext();
    const attempt = ++generation;
    audio = makeAudio(false);
    const element = audio;
    setMode('connecting', 'loading');
    fallbackPromise = playAudio(element, attempt).catch(() => {
      if (!destroyed && wantedPlaying && generation === attempt) { wantedPlaying = false; playing = false; setMode('pressPlay', 'error'); }
    }).finally(() => { fallbackPromise = null; });
    return fallbackPromise;
  };
  const play = () => {
    if (destroyed) return Promise.resolve();
    if (playPromise || fallbackPromise) return playPromise || fallbackPromise;
    if (playing) return Promise.resolve();
    if (!src) { setMode('addStreamUrl', 'error'); return Promise.resolve(); }
    wantedPlaying = true;
    if (!audio) { audio = makeAudio(true); setupAnalyser(); }
    const element = audio, attempt = ++generation;
    setMode('connecting', 'loading');
    if (ctx?.state === 'suspended') ctx.resume().catch(() => {});
    playPromise = playAudio(element, attempt).catch(async error => {
      if (destroyed || !wantedPlaying || generation !== attempt) return;
      if (error?.name !== 'NotAllowedError' && !triedPlain && element.crossOrigin) await switchToPlain();
      else { wantedPlaying = false; playing = false; stopViz(); setMode(error?.name === 'NotAllowedError' ? 'pressPlay' : 'couldNotPlay', 'error'); }
    }).finally(() => { playPromise = null; });
    return playPromise;
  };
  const pause = () => {
    if (destroyed) return;
    wantedPlaying = false; generation++; playing = false;
    audio?.pause(); stopViz(); setMode('paused');
  };
  const setVolume = value => {
    if (destroyed) return;
    volume = Math.max(0, Math.min(1, Number(value) || 0));
    if (volume > 0) muted = false;
    syncVolume(); emit();
  };
  const setMuted = value => { if (!destroyed) { muted = Boolean(value); syncVolume(); emit(); } };
  const setLabels = next => {
    if (destroyed) return;
    labels = { ...labels, ...next }; emit();
  };
  const onMotionChange = () => playing ? startViz() : stopViz();
  const controller = {
    play, pause, togglePlay: () => playing || wantedPlaying ? (pause(), Promise.resolve()) : play(),
    setVolume, setMuted, setLabels, onArtworkError,
    destroy() {
      if (destroyed) return;
      destroyed = true; wantedPlaying = false; playing = false; generation++;
      clearInterval(metaTimer); clearTimeout(metaTimeout); metaAbort?.abort();
      stopViz(); reducedMotion?.removeEventListener?.('change', onMotionChange);
      releaseAudio(); closeContext();
    },
  };
  reducedMotion?.addEventListener?.('change', onMotionChange);
  idleBars(); refreshArtwork();
  if (metaUrl) { setMode('loadingInfo'); void fetchMeta(); metaTimer = setInterval(fetchMeta, 15000); }
  emit();
  return controller;
}
