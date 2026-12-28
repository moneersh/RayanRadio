import type shaka from 'shaka-player';
import { SHOUTSTREAM_LINKS } from '../config/shoutstream';

interface ShakaAudioOptions {
  audio: () => HTMLAudioElement;
  source: string;
  onLoading: (loading: boolean) => void;
  onError: (code: number) => void;
}

let library: Promise<typeof shaka> | undefined;
const loadLibrary = () => library ??= import('shaka-player').then(({ default: shaka }) => {
  shaka.polyfill.installAll();
  return shaka;
});

function mimeType(source: string): string | undefined {
  // The provider's URLs have no extension. Avoid a MIME-discovery HTTP request
  // against a continuous stream, whose response never finishes.
  if (source === SHOUTSTREAM_LINKS.stream || source === SHOUTSTREAM_LINKS.directStream) return 'audio/aac';
  const extension = new URL(source).pathname.split('.').pop()?.toLowerCase();
  return ({ aac: 'audio/aac', mp3: 'audio/mpeg', m3u8: 'application/x-mpegurl', mpd: 'application/dash+xml', ogg: 'audio/ogg' } as Record<string, string>)[extension || ''];
}

/** One engine and one media element, shared by the Vue and editorial players. */
export function createShakaAudio(options: ShakaAudioOptions) {
  let phase: 'pending' | 'preparing' | 'shaka' | 'native' = 'pending';
  let player: shaka.Player | null = null;
  let preparation: Promise<void> | undefined;
  let loadedSource = '';
  let sourceLoads = 0;
  let srcEqualsMode: number;
  let destroyed = false;
  let loading = 0;

  const withLoading = async (operation: () => Promise<void>) => {
    if (++loading === 1) options.onLoading(true);
    try { await operation(); }
    finally { if (--loading === 0) options.onLoading(false); }
  };
  const disposePlayer = async () => {
    const previous = player;
    player = null;
    if (previous) await previous.destroy().catch(() => {});
  };

  const prepare = () => {
    if (preparation || destroyed || phase !== 'pending') return;
    const type = mimeType(options.source);
    // Progressive radio belongs to the native element. Preparing a library
    // first can move play() outside the iOS/Android listener's tap handler.
    if (type !== 'application/x-mpegurl' && type !== 'application/dash+xml') {
      phase = 'native';
      return;
    }
    // Also covers non-browser rendering and environments without native Audio.
    if (typeof Audio === 'undefined' || typeof Audio.prototype.canPlayType !== 'function') {
      phase = 'native';
      return;
    }
    try {
      const element = options.audio();
      if (element.canPlayType(type) || type === 'application/x-mpegurl'
        && element.canPlayType('application/vnd.apple.mpegurl')) {
        phase = 'native';
        return;
      }
    } catch { /* Optional format detection must not disable the fallback. */ }
    preparation = loadLibrary().then(async shaka => {
      // A quick first tap selects native playback for this controller. Never
      // attach a late-loading library to an already playing element.
      if (destroyed || phase !== 'pending') return;
      if (!shaka.Player.isBrowserSupported()) { phase = 'native'; return; }
      srcEqualsMode = shaka.Player.LoadMode.SRC_EQUALS;
      phase = 'preparing';
      await withLoading(async () => {
        let timeout: ReturnType<typeof setTimeout> | undefined;
        try {
          const instance = player = new shaka.Player();
          instance.configure({ streaming: { processSrcEqualMetadata: false } });
          instance.addEventListener('error', event => {
            const error = (event as Event & { detail?: shaka.util.Error }).detail;
            if (!destroyed && phase === 'shaka' && error?.severity === shaka.util.Error.Severity.CRITICAL) {
              options.onError(error.code);
            }
          });
          // Do not initialize MSE for the station's native AAC audio. The
          // element uses preload=none, so preparation does not start listening.
          await Promise.race([
            (async () => {
              await instance.attach(options.audio(), false);
              if (destroyed || player !== instance) return;
              await instance.load(options.source, null, mimeType(options.source));
            })(),
            new Promise<never>((_, reject) => {
              timeout = setTimeout(() => reject(new Error('Player preparation timed out')), 10000);
            }),
          ]);
          if (destroyed || player !== instance) return;
          loadedSource = options.source;
          phase = 'shaka';
        } catch {
          // Finish Shaka cleanup before handing the same element to native
          // playback; asynchronous destroy must not clear a newer source.
          await disposePlayer();
          if (!destroyed) phase = 'native';
        } finally { clearTimeout(timeout); }
      });
    }).catch(() => { if (!destroyed) phase = 'native'; });
  };

  const play = (source: string, reload: boolean, current: () => boolean): Promise<void> => {
    if (destroyed || !current()) return Promise.resolve();
    if (phase === 'pending') phase = 'native';
    if (phase === 'preparing') return preparation!.then(() => play(source, reload, current));
    const element = options.audio();
    const nativeSource = phase === 'native' || player?.getLoadMode() === srcEqualsMode;
    if (phase === 'shaka' && player && (sourceLoads > 0 || loadedSource !== source || reload && !nativeSource)) {
      const instance = player;
      sourceLoads++;
      return withLoading(async () => {
        try {
          // Starting a new Shaka load cancels its older operation, including a
          // timed-out change that has not updated loadedSource yet.
          await instance.load(source, null, mimeType(source));
          if (destroyed || !current()) return;
          loadedSource = source;
        } finally { sourceLoads--; }
      }).then(() => {
        if (!destroyed && current()) return element.play();
      });
    }
    // Shaka owns native src= playback for AAC. Reloading the same source uses
    // the element directly so notification Play keeps its synchronous gesture.
    // This is also the cold-start/unsupported-browser native fallback.
    if (phase === 'native' && element.src !== source) element.src = source;
    if (reload) {
      options.onLoading(true);
      try { element.load(); }
      finally { options.onLoading(loading > 0); }
    }
    return element.play();
  };

  return {
    prepare,
    play,
    destroy() {
      destroyed = true;
      void disposePlayer();
    },
  };
}
