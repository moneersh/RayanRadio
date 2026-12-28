export interface RadioMediaSessionCommands {
  play(): void | Promise<void>;
  pause(): void | Promise<void>;
  stop?(): void | Promise<void>;
}

export interface RadioMediaSessionState {
  title?: string | null;
  artist?: string | null;
  artwork?: string | null;
  liveLabel?: string;
  stationName?: string;
  /** Confirmed audio state only; a pending play request is still `none` or `paused`. */
  playbackState: MediaSessionPlaybackState;
}

type MediaSessionLike = Partial<Pick<MediaSession, 'metadata' | 'playbackState' | 'setActionHandler' | 'setPositionState'>>;
export interface RadioMediaSessionEnvironment {
  mediaSession?: MediaSessionLike | null;
  MediaMetadata?: typeof MediaMetadata | null;
  origin?: string;
  /** Preserve browser interruption handling during confirmed native playback. */
  nativePauseWhilePlaying?: boolean;
  /** Let the persistent native media element manage system playback state. */
  nativePlaybackState?: boolean;
}

const owners = new WeakMap<object, symbol>();
const STATION_NAME = 'Rayan FM 90.2';
const FALLBACK_ORIGIN = 'https://rayanfm.net';
const UNSUPPORTED_LIVE_ACTIONS: readonly MediaSessionAction[] = ['seekbackward', 'seekforward', 'seekto', 'previoustrack', 'nexttrack', 'skipad'];
// eslint-disable-next-line no-control-regex -- Normalize provider control characters before OS presentation.
const cleanText = (value: string | null | undefined, fallback = '') => (value || '').replace(/[\u0000-\u001f\u007f]/gu, ' ').trim().slice(0, 512) || fallback;
const loopback = (hostname: string) => ['localhost', '[::1]'].includes(hostname) || /^127\.\d+\.\d+\.\d+$/.test(hostname);

function artworkUrl(value: string | null | undefined, origin: string): string | null {
  if (!value || value.length > 2048) return null;
  try {
    const url = new URL(value, origin);
    return !url.username && !url.password && (url.protocol === 'https:' || url.protocol === 'http:' && loopback(url.hostname)) ? url.href : null;
  } catch { return null; }
}

function currentOrigin(configured?: string): string {
  try {
    const url = new URL(configured || globalThis.location?.origin || FALLBACK_ORIGIN);
    if (!url.username && !url.password && (url.protocol === 'https:' || url.protocol === 'http:' && loopback(url.hostname))) return url.origin;
  } catch { /* SSR and opaque origins use the public station origin. */ }
  return FALLBACK_ORIGIN;
}

/** Optional lock-screen/headset controls around the existing native audio controller. */
export function createRadioMediaSession(commands: RadioMediaSessionCommands, environment: RadioMediaSessionEnvironment = {}) {
  let session: MediaSessionLike | null = null;
  let Metadata: typeof MediaMetadata | null = null;
  try { session = environment.mediaSession !== undefined ? environment.mediaSession : globalThis.navigator?.mediaSession || null; } catch { /* API unavailable. */ }
  try { Metadata = environment.MediaMetadata !== undefined ? environment.MediaMetadata : globalThis.MediaMetadata || null; } catch { /* Metadata unavailable. */ }
  const origin = currentOrigin(environment.origin);
  const stationArtwork = new URL('/assets/logos/rayan-icon-512.png', origin).href;
  const token = Symbol('rayan-radio-media-session');
  const registered = new Set<MediaSessionAction>();
  let destroyed = false;
  let lastIncomingState: MediaSessionPlaybackState = 'none';
  let metadataMarker: MediaMetadata | null | undefined;
  let metadataObserved = false;
  let metadataKey = '';
  let pausePolicy: 'native' | 'custom' | undefined;
  let pauseVersion = 0;

  function ownsSession() {
    if (!session || owners.get(session) !== token) return false;
    try {
      // A different player can replace this document's session without using our bridge.
      const currentMetadata = session.metadata;
      if (metadataObserved && currentMetadata !== metadataMarker) {
        if (currentMetadata !== null && currentMetadata !== undefined) return false;
        // An empty platform reset does not identify a different player. Keep
        // the controls usable and republish unchanged metadata on the next
        // state update instead of waiting for playback to claim itself again.
        metadataKey = '';
      }
      // Playback status is not an ownership token. A state-only reset during a
      // browser interruption must not disable the handler needed to resume it.
    } catch { /* An unavailable metadata getter must not disable supported remote controls. */ }
    return true;
  }

  function invoke(command: () => void | Promise<void>) {
    if (destroyed || !ownsSession()) return;
    try { Promise.resolve(command()).catch(() => {}); } catch { /* Audio handles rejected/unsupported playback itself. */ }
  }

  function setHandler(action: MediaSessionAction, handler: MediaSessionActionHandler | null) {
    try {
      if (typeof session?.setActionHandler !== 'function') return;
      session.setActionHandler(action, handler);
      if (handler) registered.add(action);
      else registered.delete(action);
    } catch { /* Each browser supports a different subset of media actions. */ }
  }

  function syncPauseHandler() {
    const nextPolicy = environment.nativePauseWhilePlaying && lastIncomingState === 'playing' ? 'native' : 'custom';
    if (pausePolicy === nextPolicy) return;
    pausePolicy = nextPolicy;
    const version = ++pauseVersion;
    // A call can arrive as the same Pause action as a headset command. Let
    // native playback retain the browser's own interruption/resume bookkeeping.
    // Pending connections still need our handler: pausing an already-paused
    // element may emit no event and would otherwise leave retries running.
    setHandler('pause', nextPolicy === 'native' ? null : () => {
      if (version !== pauseVersion) return;
      invoke(() => commands.pause());
    });
  }

  function claim() {
    if (!session) return;
    owners.set(session, token);
    metadataObserved = false;
    metadataKey = '';
    try { metadataMarker = session.metadata; metadataObserved = true; } catch { /* Partial implementation. */ }
    setHandler('play', () => invoke(() => commands.play()));
    pausePolicy = undefined;
    syncPauseHandler();
    setHandler('stop', () => invoke(() => commands.stop ? commands.stop() : commands.pause()));
    for (const action of UNSUPPORTED_LIVE_ACTIONS) setHandler(action, null);
    // This is a non-seekable stream. Clear an earlier player's position; never invent duration.
    try { session.setPositionState?.(); } catch { /* Position state is optional. */ }
  }

  function update(state: RadioMediaSessionState) {
    if (destroyed || !session) return;
    const startedPlaying = state.playbackState === 'playing' && lastIncomingState !== 'playing';
    lastIncomingState = state.playbackState;
    if (startedPlaying && !ownsSession()) claim();
    if (!ownsSession()) return;
    syncPauseHandler();
    const station = cleanText(state.stationName, STATION_NAME);
    const album = /90[.,]2/.test(station) ? station : `${station} 90.2`;
    const art = artworkUrl(state.artwork, origin);
    const artwork: MediaImage[] = [{ src: stationArtwork, sizes: '512x512', type: 'image/png' }];
    if (art && art !== stationArtwork) {
      const extension = new URL(art).pathname.match(/\.(png|jpe?g|webp|gif|avif)$/i)?.[1].toLowerCase();
      artwork.unshift({ src: art, ...(extension ? { type: `image/${extension === 'jpg' ? 'jpeg' : extension}` } : {}) });
    }
    const init: MediaMetadataInit = {
      title: cleanText(state.title, cleanText(state.liveLabel, 'Live radio')),
      artist: cleanText(state.artist, album), album, artwork,
    };
    const key = JSON.stringify(init);
    if (Metadata && key !== metadataKey) {
      try {
        const metadata = new Metadata(init);
        session.metadata = metadata;
        metadataMarker = metadata;
        metadataObserved = true;
        try { metadataMarker = session.metadata; } catch { /* Metadata can be writable without being readable. */ }
        metadataKey = key;
      } catch { /* Metadata failure must never interrupt native audio or other controls. */ }
    }
    // Native HTML media already updates the browser's playback state. A script
    // write after an interruption pause can cancel its saved resume eligibility.
    // Keep the incoming state for our controls without feeding it back to the OS.
    if (!environment.nativePlaybackState) {
      try { session.playbackState = state.playbackState; } catch { /* Read-only/partial implementation. */ }
    }
  }

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    pauseVersion++;
    if (ownsSession() && session) {
      for (const action of registered) {
        try { session.setActionHandler?.(action, null); } catch { /* Unsupported cleanup remains harmless. */ }
      }
      try { session.metadata = null; } catch { /* Partial implementation. */ }
      try { session.playbackState = 'none'; } catch { /* Partial implementation. */ }
      try { session.setPositionState?.(); } catch { /* Optional API. */ }
    }
    if (session && owners.get(session) === token) owners.delete(session);
    registered.clear();
  }

  return { update, destroy };
}
