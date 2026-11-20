// Adapted from the station's supplied Shoutstream player embed.
// Keep all player styling inside the shadow root so site CSS cannot alter it.
export const DEFAULT_SHOUTSTREAM_CONFIG = Object.freeze({
  name: 'Rayan FM 90.2',
  src: 'https://broadcast.shoutstream.co.uk/stream/8078/stream',
  meta: 'https://broadcast.shoutstream.co.uk:2020/json/stream/8078',
  logo: 'https://rayanfm.net/assets/logos/RayanGoogleProfile.png',
  site: 'https://rayanfm.net/',
  accent: '#204491',
  theme: 'light',
});

const defaultLabels = {
  play: 'Play live radio', pause: 'Pause live radio', mute: 'Mute radio', unmute: 'Unmute radio', volume: 'Volume',
  ready: 'Ready', connecting: 'Connecting', buffering: 'Buffering', reconnecting: 'Reconnecting', paused: 'Paused',
  onAir: 'On air', pressPlay: 'Press play', streamError: 'Stream error', loadingInfo: 'Loading info',
  stationArtwork: 'Station artwork', liveRadio: 'Live radio', offline: 'Offline', addStreamUrl: 'Add stream URL', couldNotPlay: 'Could not play',
};
const mountedPlayers = new WeakMap();
const compiledUtilities = ".fixed{position:fixed}.relative{position:relative}.absolute{position:absolute}.inset-x-[0px]{left:0;right:0}.bottom-[0px]{bottom:0}.z-[2147483000]{z-index:2147483000}.flex{display:flex}.grid{display:grid}.hidden{display:none}.block{display:block}.w-full{width:100%}.flex-1{flex:1 1 0%}.shrink-0{flex-shrink:0}.items-center{align-items:center}.justify-center{justify-content:center}.justify-between{justify-content:space-between}.overflow-hidden{overflow:hidden}.whitespace-nowrap{white-space:nowrap}.text-ellipsis{text-overflow:ellipsis}.uppercase{text-transform:uppercase}.no-underline{text-decoration:none}.cursor-pointer{cursor:pointer}";

export function mountShoutstreamPlayer(host, config = DEFAULT_SHOUTSTREAM_CONFIG, options = {}) {
  mountedPlayers.get(host)?.destroy();
  const c = { ...DEFAULT_SHOUTSTREAM_CONFIG, ...config };
  const preview = false;
  const twCss = compiledUtilities;
  const r = host.shadowRoot || host.attachShadow({ mode: 'open' });
  r.replaceChildren();
 const cleanUrl=v=>/^https?:\/\/[^\s]+$/i.test(String(v||''))?String(v):'';
 const name=String(c.name||'Your Radio Station').slice(0,70),src=cleanUrl(c.src),metaUrl=cleanUrl(c.meta),logo=cleanUrl(c.logo),site=cleanUrl(c.site),accent=/^#[0-9a-f]{6}$/i.test(c.accent||'')?c.accent:'#d9473f',light=c.theme==='light';
 const bg=light?'rgba(250,251,252,.985)':'rgba(9,11,14,.985)',fg=light?'#11151b':'#f7f8fa',mutedColor=light?'#66707d':'#9da6b2',line=light?'rgba(16,21,27,.11)':'rgba(255,255,255,.10)',panel=light?'#eef1f5':'#151a20',track=light?'#d5dae2':'#2b333d';
 const svgIcon=type=>{const a='aria-hidden="true" viewBox="0 0 24 24" focusable="false"';if(type==='play')return `<svg ${a}><path d="M8 5.5v13l10-6.5-10-6.5Z"/></svg>`;if(type==='pause')return `<svg ${a}><path d="M7 5h4v14H7V5Zm6 0h4v14h-4V5Z"/></svg>`;if(type==='spinner')return `<svg ${a} class="ssx-spinner-svg"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-dasharray="34 16"/></svg>`;if(type==='mute')return `<svg ${a}><path d="M4 10v4h4l5 4V6L8 10H4Zm12.2.2 1.4 1.4 1.4-1.4 1.4 1.4-1.4 1.4 1.4 1.4-1.4 1.4-1.4-1.4-1.4 1.4-1.4-1.4 1.4-1.4-1.4-1.4Z"/></svg>`;if(type==='vol-low')return `<svg ${a}><path d="M4 10v4h4l5 4V6L8 10H4Zm11.5-.9a1 1 0 0 1 1.4.1 4.6 4.6 0 0 1 0 5.6 1 1 0 1 1-1.5-1.3 2.6 2.6 0 0 0 0-3.1 1 1 0 0 1 .1-1.3Z"/></svg>`;if(type==='volume')return `<svg ${a}><path d="M4 10v4h4l5 4V6L8 10H4Zm11.2-1.8a1 1 0 0 1 1.4 0 5.3 5.3 0 0 1 0 7.6 1 1 0 0 1-1.4-1.4 3.3 3.3 0 0 0 0-4.8 1 1 0 0 1 0-1.4Zm2.8-2.7a1 1 0 0 1 1.4 0 9.2 9.2 0 0 1 0 13 1 1 0 0 1-1.4-1.4 7.2 7.2 0 0 0 0-10.2 1 1 0 0 1 0-1.4Z"/></svg>`;return `<svg ${a}><path d="M15 4v10.2a3.7 3.7 0 1 1-2-3.3V6.2l7-1.6v7.6a3.7 3.7 0 1 1-2-3.3V4.7L15 5.4V4Z"/></svg>`};
 const style=document.createElement('style');style.textContent=twCss+`
  :host{all:initial;display:block;width:100%;font-family:Arial,Helvetica,sans-serif}
  .ssx-root,.ssx-root *{box-sizing:border-box}
  .ssx-root{--a:${accent};--bg:${bg};--fg:${fg};--muted:${mutedColor};--line:${line};--panel:${panel};--track:${track};font-family:Arial,Helvetica,sans-serif;color:var(--fg)}
  .ssx-shell{width:100%;background:var(--bg);border-top:1px solid var(--line);box-shadow:0 -24px 70px rgba(0,0,0,.32);backdrop-filter:blur(22px);-webkit-backdrop-filter:blur(22px)}
  .ssx-preview{position:relative!important;left:auto!important;right:auto!important;bottom:auto!important;z-index:auto!important;padding:22px 0}
  .ssx-preview .ssx-shell{width:calc(100% - 24px);margin:0 auto;border:1px solid var(--line);border-radius:22px;overflow:hidden;box-shadow:0 24px 60px rgba(0,0,0,.16)}
  .ssx-accent{height:3px;background:linear-gradient(90deg,transparent,var(--a),transparent);opacity:.9}
  .ssx-inner{display:grid;grid-template-columns:auto auto minmax(0,1fr) auto auto;align-items:center;gap:13px;width:100%;max-width:1240px;min-height:78px;margin:0 auto;padding:10px 16px}
  .ssx-icon{display:inline-flex;align-items:center;justify-content:center;width:1em;height:1em;line-height:1}
  .ssx-icon svg{display:block;width:100%;height:100%;fill:currentColor;overflow:visible}
  .ssx-spinner-svg{fill:none!important}
  .ssx-art{position:relative;width:56px;height:56px;border-radius:16px;overflow:hidden;border:1px solid var(--line);background:linear-gradient(145deg,var(--panel),color-mix(in srgb,var(--a) 36%,var(--panel)));box-shadow:inset 0 1px 0 rgba(255,255,255,.07);color:#fff;text-decoration:none}
  .ssx-art img{display:block;width:100%;height:100%;object-fit:cover}
  .ssx-art-fallback{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;font-size:20px;color:#fff}
  .ssx-art.has-image .ssx-art-fallback{display:none}
  .ssx-play-wrap{position:relative;width:52px;height:52px;display:flex;align-items:center;justify-content:center}
  .ssx-play-ring{position:absolute;inset:0;border-radius:50%;border:1px solid color-mix(in srgb,var(--a) 56%,transparent);box-shadow:0 0 0 5px color-mix(in srgb,var(--a) 9%,transparent)}
  .ssx-playing .ssx-play-ring{animation:ssx-ring 1.7s ease-out infinite}
  .ssx-play{position:relative;width:46px;height:46px;border:0;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--a);color:#fff;box-shadow:0 10px 28px color-mix(in srgb,var(--a) 35%,transparent);cursor:pointer;font-size:15px;transition:transform .18s ease,filter .18s ease}
  .ssx-play:hover{transform:scale(1.055);filter:brightness(1.06)}
  .ssx-play:active{transform:scale(.97)}
  .ssx-meta{min-width:0;display:grid;grid-template-columns:minmax(0,1fr) auto;column-gap:16px;align-items:center}
  .ssx-text{min-width:0}
  .ssx-station{display:flex;align-items:center;gap:7px;margin-bottom:4px;color:var(--muted);font-size:8px;line-height:1;font-weight:800;letter-spacing:.15em;text-transform:uppercase;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ssx-station-name{min-width:0;overflow:hidden;text-overflow:ellipsis}
  .ssx-dot{width:6px;height:6px;border-radius:50%;background:var(--a);box-shadow:0 0 12px color-mix(in srgb,var(--a) 72%,transparent);flex:0 0 auto}
  .ssx-title{font-size:15px;line-height:1.18;font-weight:800;color:var(--fg);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ssx-artist{margin-top:4px;font-size:10px;line-height:1.15;font-weight:600;color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .ssx-bars{height:38px;width:110px;min-width:0;display:flex;align-items:center;justify-content:center;gap:4px;padding:0 4px}
  .ssx-bar{display:block;flex:0 0 3px;width:3px;height:7px;min-height:4px;max-height:32px;border-radius:999px;background:linear-gradient(to top,color-mix(in srgb,var(--a) 72%,#fff),var(--a));opacity:.38;transform-origin:center;transition:height 60ms linear,opacity 100ms ease}
  .ssx-playing .ssx-bar{opacity:.92}
  .ssx-controls{display:flex;align-items:center;gap:9px}
  .ssx-volbtn{width:36px;height:36px;border:1px solid var(--line);border-radius:12px;background:var(--panel);color:var(--fg);display:flex;align-items:center;justify-content:center;cursor:pointer;font-size:14px}
  .ssx-range{--vol:80%;direction:ltr;width:102px;height:5px;margin:0;appearance:none;-webkit-appearance:none;border:0;border-radius:999px;background:linear-gradient(to right,var(--a) 0 var(--vol),var(--track) var(--vol) 100%);cursor:pointer;outline:none}
  .ssx-range::-webkit-slider-runnable-track{height:5px;background:transparent;border:0}
  .ssx-range::-webkit-slider-thumb{width:15px;height:15px;margin-top:-5px;appearance:none;-webkit-appearance:none;border:3px solid var(--bg);border-radius:50%;background:var(--a);box-shadow:0 2px 10px rgba(0,0,0,.3)}
  .ssx-range::-moz-range-track{height:5px;background:transparent;border:0}
  .ssx-range::-moz-range-thumb{width:11px;height:11px;border:3px solid var(--bg);border-radius:50%;background:var(--a);box-shadow:0 2px 10px rgba(0,0,0,.3)}
  .ssx-side{display:flex;align-items:center;gap:11px}
  .ssx-state{min-width:74px;padding:7px 9px;border:1px solid var(--line);border-radius:999px;background:var(--panel);color:var(--muted);font-size:7px;line-height:1;font-weight:900;letter-spacing:.11em;text-align:center;text-transform:uppercase;white-space:nowrap}
  .ssx-playing .ssx-state{color:var(--a);border-color:color-mix(in srgb,var(--a) 30%,var(--line))}
  .ssx-error .ssx-state{color:#e65b5b}
  .ssx-credit{color:var(--muted);font-size:8px;line-height:1.1;font-weight:600;text-decoration:none;white-space:nowrap}
  .ssx-credit b{color:var(--fg)}
  .ssx-play:focus-visible,.ssx-volbtn:focus-visible,.ssx-range:focus-visible,.ssx-credit:focus-visible,.ssx-art:focus-visible{outline:2px solid var(--a);outline-offset:3px}
  .ssx-spin{animation:ssx-spin .72s linear infinite;transform-origin:center}
  @keyframes ssx-spin{to{transform:rotate(360deg)}}
  @keyframes ssx-ring{0%{transform:scale(.82);opacity:.8}100%{transform:scale(1.38);opacity:0}}
  /* Reserve space for the soundbar beside the text in both reading directions. */
  @media(max-width:900px){
    .ssx-inner{grid-template-columns:auto auto minmax(0,1fr) auto;gap:10px;padding:9px 11px;min-height:74px}
    .ssx-meta{column-gap:12px}
    .ssx-bars{width:72px}
    .ssx-bar:nth-child(n+9){display:none}
    .ssx-side{display:none}
    .ssx-range{width:78px}
  }
  @media(max-width:620px){
    .ssx-inner{gap:8px;min-height:66px;padding:8px 9px}
    .ssx-art{width:48px;height:48px;border-radius:13px}
    .ssx-play-wrap{width:46px;height:46px}
    .ssx-play{width:44px;height:44px}
    .ssx-meta{column-gap:8px}
    .ssx-title{font-size:13px}
    .ssx-artist{font-size:10px}
    .ssx-bars{width:36px;height:30px;gap:3px;padding:0}
    .ssx-bar{flex-basis:2px;width:2px;max-height:24px}
    .ssx-bar:nth-child(n+7){display:none}
    .ssx-range{display:none}
    .ssx-controls{gap:0}
    .ssx-volbtn{width:44px;height:44px}
  }
  @media(max-width:400px){
    .ssx-inner{gap:7px;padding-inline:8px}
    .ssx-art{width:44px;height:44px;border-radius:12px}
    .ssx-play-wrap{width:44px;height:44px}
    .ssx-meta{column-gap:6px}
    .ssx-station{font-size:7px}
    .ssx-title{font-size:12px}
    .ssx-artist{font-size:9px}
    .ssx-bars{width:25px;height:28px}
    .ssx-bar{max-height:22px}
    .ssx-bar:nth-child(n+6){display:none}
  }
  @media(prefers-reduced-motion:reduce){
    .ssx-spin,.ssx-playing .ssx-play-ring{animation:none!important}
  }
 `;
 const rootBox=document.createElement('div');rootBox.className=`ssx-root ${preview?'ssx-preview relative w-full':'relative w-full'} ssx-idle`;
 rootBox.innerHTML=`<div class="ssx-shell"><div class="ssx-accent"></div><div class="ssx-inner"><a class="ssx-art" aria-label="Station artwork"><img alt="" hidden><span class="ssx-art-fallback"><span class="ssx-icon">${svgIcon('music')}</span></span></a><div class="ssx-play-wrap"><span class="ssx-play-ring" aria-hidden="true"></span><button class="ssx-play" type="button" aria-label="Play live radio"><span class="ssx-icon ssx-playicon">${svgIcon('play')}</span></button></div><div class="ssx-meta"><div class="ssx-text"><div class="ssx-station"><span class="ssx-dot"></span><span class="ssx-station-name"></span></div><div class="ssx-title">Live radio</div><div class="ssx-artist"></div></div><div class="ssx-bars" aria-hidden="true">${'<i class="ssx-bar"></i>'.repeat(14)}</div></div><div class="ssx-controls"><button class="ssx-volbtn" type="button" aria-label="Mute radio"><span class="ssx-icon ssx-volicon">${svgIcon('volume')}</span></button><input class="ssx-range" aria-label="Volume" type="range" min="0" max="1" step="0.01" value="0.8"></div><div class="ssx-side"><span class="ssx-state">Ready</span><a class="ssx-credit" href="https://shoutstream.co.uk/" target="_blank" rel="noopener">Player by <b>Shoutstream</b></a></div></div></div>`;
 r.append(style,rootBox);
  const select = selector => r.querySelector(selector);
  const artWrap = select('.ssx-art'), img = select('.ssx-art img'), btn = select('.ssx-play');
  const playIcon = select('.ssx-playicon'), status = select('.ssx-state'), stationEl = select('.ssx-station-name');
  const titleEl = select('.ssx-title'), artistEl = select('.ssx-artist'), volBtn = select('.ssx-volbtn');
  const volIcon = select('.ssx-volicon'), vol = select('.ssx-range'), bars = [...r.querySelectorAll('.ssx-bar')];
  const shell = select('.ssx-shell');
  // Preserve the supplied design while making room for devices with a home indicator.
  const layoutStyle = document.createElement('style');
  layoutStyle.textContent = ':host{position:fixed!important;left:0!important;right:0!important;bottom:0!important;z-index:2147483000!important;width:100%!important}.ssx-root{position:relative!important}.ssx-root:dir(rtl){direction:rtl}.ssx-root:dir(ltr){direction:ltr}.ssx-shell{padding-bottom:env(safe-area-inset-bottom,0px)}.ssx-root:dir(rtl) .ssx-accent{background:linear-gradient(270deg,transparent,var(--a),transparent)}.ssx-root:dir(rtl) .ssx-text{text-align:right}.ssx-root:dir(rtl) .ssx-station{justify-content:flex-start}.ssx-root:dir(rtl) .ssx-art{background:linear-gradient(215deg,var(--panel),color-mix(in srgb,var(--a) 36%,var(--panel)))}.ssx-art img[hidden]{display:none}.ssx-side:empty{display:none}';
  r.append(layoutStyle);
  let labels = { ...defaultLabels, ...options.labels };
  let destroyed = false, playing = false, loading = false, muted = false, volume = 0.8;
  let audio = null, audioCleanup = null, ctx = null, analyser = null, freq = null, raf = 0, zeroFrames = 0;
  let triedPlain = false, wantedPlaying = false, generation = 0, playPromise = null, fallbackPromise = null;
  let metaTimer = null, metaAbort = null, metaTimeout = null, resizeObserver = null;
  let artworkCandidate = '', stateKey = 'ready', mode = 'idle', metadata = { title: '', artist: '', art: '' };
  const events = [];
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)');
  const listen = (element, event, handler) => {
    element.addEventListener(event, handler);
    events.push(() => element.removeEventListener(event, handler));
  };
  const emit = () => {
    if (!destroyed) options.onState?.({
      isPlaying: playing, isLoading: loading, isMuted: muted, volume, isLive: true,
      currentTrack: { title: metadata.title || labels.liveRadio, image: artworkCandidate || undefined },
    });
  };
  const setMode = (key, nextMode = 'idle') => {
    if (destroyed) return;
    stateKey = key;
    mode = nextMode;
    loading = mode === 'loading';
    status.textContent = labels[key] || key;
    rootBox.classList.remove('ssx-idle', 'ssx-loading', 'ssx-playing', 'ssx-error');
    rootBox.classList.add(`ssx-${mode}`);
    playIcon.classList.toggle('ssx-spin', loading);
    playIcon.innerHTML = svgIcon(loading ? 'spinner' : playing ? 'pause' : 'play');
    btn.setAttribute('aria-label', playing || wantedPlaying ? labels.pause : labels.play);
    emit();
  };
  const setVolumeUi = () => {
    const effective = muted ? 0 : volume;
    vol.value = String(effective);
    vol.style.setProperty('--vol', `${Math.round(effective * 100)}%`);
    volIcon.innerHTML = svgIcon(effective === 0 ? 'mute' : effective < 0.5 ? 'vol-low' : 'volume');
    volBtn.setAttribute('aria-label', muted || volume === 0 ? labels.unmute : labels.mute);
    if (audio) { audio.volume = volume; audio.muted = muted; }
  };
  const setArtwork = url => {
    if (destroyed) return;
    const chosen = cleanUrl(url) || logo;
    if (artworkCandidate === chosen && img.getAttribute('src') === chosen) return;
    artworkCandidate = chosen;
    img.hidden = !chosen;
    artWrap.classList.toggle('has-image', Boolean(chosen));
    if (chosen) img.src = chosen;
    else img.removeAttribute('src');
  };
  listen(img, 'error', () => {
    if (destroyed) return;
    if (logo && artworkCandidate !== logo) setArtwork(logo);
    else { artworkCandidate = ''; img.hidden = true; artWrap.classList.remove('has-image'); }
    emit();
  });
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
  const renderMetadata = () => {
    titleEl.textContent = (metadata.title || labels.liveRadio).slice(0, 120);
    artistEl.textContent = (metadata.artist || name).slice(0, 120);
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
      if (metadata.station) stationEl.textContent = metadata.station.slice(0, 80);
      renderMetadata();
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
  const idleBars = () => bars.forEach((bar, index) => { bar.style.height = `${6 + [3, 8, 13, 5, 17, 10, 21, 7, 15, 11, 19, 6, 14, 9][index % 14]}px`; bar.style.opacity = '.38'; });
  const stopViz = () => { if (raf) cancelAnimationFrame(raf); raf = 0; idleBars(); };
  const fallbackViz = () => {
    if (destroyed || !playing || reducedMotion?.matches) return;
    const now = performance.now() / 120;
    bars.forEach((bar, index) => {
      const bass = (Math.sin(now * .68 + index * .52) + 1) / 2, mid = (Math.sin(now * .96 + index * .87) + 1) / 2, hit = (Math.sin(now * .31 + index * 1.71) + 1) / 2;
      bar.style.height = `${(5 + (bass * .5 + mid * .35 + hit * .15) * 27).toFixed(1)}px`;
      bar.style.opacity = (.55 + bass * .4).toFixed(2);
    });
    raf = requestAnimationFrame(fallbackViz);
  };
  const analyserViz = () => {
    if (destroyed || !playing || reducedMotion?.matches) return;
    if (!analyser || !freq) return fallbackViz();
    analyser.getByteFrequencyData(freq);
    let total = 0;
    const usable = Math.min(freq.length, 96);
    bars.forEach((bar, index) => {
      const start = Math.floor(index * usable / bars.length), end = Math.max(start + 1, Math.floor((index + 1) * usable / bars.length));
      let sum = 0; for (let i = start; i < end; i++) sum += freq[i];
      let value = sum / (end - start) / 255; total += value; value = Math.min(1, value * 1.45);
      bar.style.height = `${(5 + Math.pow(value, .82) * 27).toFixed(1)}px`; bar.style.opacity = (.48 + value * .5).toFixed(2);
    });
    zeroFrames = total / bars.length < .004 ? zeroFrames + 1 : 0;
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
    setVolumeUi(); emit();
  };
  const setMuted = value => { if (!destroyed) { muted = Boolean(value); setVolumeUi(); emit(); } };
  const setLabels = next => {
    if (destroyed) return;
    labels = { ...defaultLabels, ...next };
    artWrap.setAttribute('aria-label', labels.stationArtwork);
    vol.setAttribute('aria-label', labels.volume);
    renderMetadata(); setVolumeUi(); setMode(stateKey, mode);
  };
  const updateHeight = () => {
    if (!destroyed) document.documentElement.style.setProperty('--radio-player-height', `${Math.ceil(shell.getBoundingClientRect().height)}px`);
  };
  const controller = {
    play, pause, togglePlay: () => playing || wantedPlaying ? (pause(), Promise.resolve()) : play(),
    setVolume, setMuted, setLabels,
    destroy() {
      if (destroyed) return;
      destroyed = true; wantedPlaying = false; playing = false; generation++;
      clearInterval(metaTimer); clearTimeout(metaTimeout); metaAbort?.abort();
      stopViz(); events.forEach(cleanup => cleanup()); resizeObserver?.disconnect();
      releaseAudio(); closeContext(); r.replaceChildren();
      if (mountedPlayers.get(host) === controller) { mountedPlayers.delete(host); document.documentElement.style.removeProperty('--radio-player-height'); }
    },
  };
  listen(btn, 'click', () => { void controller.togglePlay(); });
  listen(vol, 'input', () => setVolume(vol.value));
  listen(volBtn, 'click', () => { if (volume === 0 && !muted) setVolume(.8); else setMuted(!muted); });
  if (reducedMotion?.addEventListener) listen(reducedMotion, 'change', () => playing ? startViz() : stopViz());
  if (site) { artWrap.href = site; artWrap.target = '_blank'; artWrap.rel = 'noopener'; }
  else { artWrap.removeAttribute('href'); artWrap.setAttribute('aria-disabled', 'true'); }
  stationEl.textContent = name; img.alt = `${name} artwork`;
  idleBars(); setLabels(options.labels); renderMetadata();
  mountedPlayers.set(host, controller);
  if (typeof ResizeObserver !== 'undefined') { resizeObserver = new ResizeObserver(updateHeight); resizeObserver.observe(shell); }
  else listen(window, 'resize', updateHeight);
  updateHeight();
  if (metaUrl) { setMode('loadingInfo'); void fetchMeta(); metaTimer = setInterval(fetchMeta, 15000); }
  emit();
  return controller;
}
