import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SHOUTSTREAM_LINKS } from '../../src/features/radio/config/shoutstream';

const adaptiveSource = 'https://media.example/live.mpd';
const adaptiveBackup = 'https://media.example/backup.mpd';

class FakeAudio extends EventTarget {
  src = '';
  preload = 'none';
  paused = true;
  canPlayType(_type: string) { return ''; }
  play = vi.fn(() => { this.paused = false; return Promise.resolve(); });
  load = vi.fn(() => {
    this.paused = true;
    this.dispatchEvent(new Event('pause'));
  });
}

class FakeShakaPlayer extends EventTarget {
  static LoadMode = { SRC_EQUALS: 3, MEDIA_SOURCE: 2 };
  static instances: FakeShakaPlayer[] = [];
  static supported = true;
  static attachResult: () => Promise<void> = () => Promise.resolve();
  static loadResult: (source: string) => Promise<void> = () => Promise.resolve();
  static destroyResult: () => Promise<void> = () => Promise.resolve();
  static isBrowserSupported() { return this.supported; }
  audio: FakeAudio | undefined;
  destroyed = false;
  mode = FakeShakaPlayer.LoadMode.SRC_EQUALS;
  getLoadMode() { return this.mode; }
  configure = vi.fn();
  attach = vi.fn(async (audio: FakeAudio) => {
    this.audio = audio;
    await FakeShakaPlayer.attachResult();
  });
  load = vi.fn(async (source: string) => {
    await FakeShakaPlayer.loadResult(source);
    if (this.audio && !this.destroyed) this.audio.src = this.mode === FakeShakaPlayer.LoadMode.MEDIA_SOURCE
      ? 'blob:shaka-managed-media-source' : source;
  });
  destroy = vi.fn(async () => {
    this.destroyed = true;
    await FakeShakaPlayer.destroyResult();
    if (this.audio) this.audio.src = '';
  });
  constructor() { super(); FakeShakaPlayer.instances.push(this); }
}

const installAll = vi.fn();
vi.mock('shaka-player', () => ({
  default: {
    Player: FakeShakaPlayer,
    polyfill: { installAll },
    util: { Error: { Severity: { CRITICAL: 2 } } },
  },
}));

function deferred() {
  let resolve!: () => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<void>((done, fail) => { resolve = done; reject = fail; });
  return { promise, resolve, reject };
}

// Import completion and the engine's attach/load chain both use microtasks.
async function settle() {
  await vi.dynamicImportSettled();
  for (let index = 0; index < 12; index++) await Promise.resolve();
}

let createShakaAudio: typeof import('../../src/features/radio/services/shaka-audio').createShakaAudio;
let engine: ReturnType<typeof createShakaAudio> | undefined;
let audio: FakeAudio;
let current: boolean;
let onLoading: ReturnType<typeof vi.fn>;
let onError: ReturnType<typeof vi.fn>;

function setup(source = adaptiveSource) {
  engine = createShakaAudio({
    audio: () => audio as unknown as HTMLAudioElement,
    source,
    onLoading,
    onError,
  });
  return engine;
}

async function prepared(source = adaptiveSource) {
  const playback = setup(source);
  playback.prepare();
  await settle();
  expect(FakeShakaPlayer.instances).toHaveLength(1);
  return { playback, shaka: FakeShakaPlayer.instances[0] };
}

beforeEach(async () => {
  vi.resetModules();
  FakeShakaPlayer.instances = [];
  FakeShakaPlayer.supported = true;
  FakeShakaPlayer.attachResult = () => Promise.resolve();
  FakeShakaPlayer.loadResult = () => Promise.resolve();
  FakeShakaPlayer.destroyResult = () => Promise.resolve();
  installAll.mockReset();
  audio = new FakeAudio();
  current = true;
  onLoading = vi.fn();
  onError = vi.fn();
  vi.stubGlobal('Audio', FakeAudio);
  ({ createShakaAudio } = await import('../../src/features/radio/services/shaka-audio'));
});

afterEach(async () => {
  engine?.destroy();
  engine = undefined;
  vi.useRealTimers();
  await settle();
  vi.unstubAllGlobals();
});

describe('Shaka radio engine', () => {
  it.each([
    SHOUTSTREAM_LINKS.stream,
    SHOUTSTREAM_LINKS.directStream,
    'https://media.example/radio.aac',
    'https://media.example/radio.mp3',
    'https://media.example/live',
  ])('keeps progressive radio native without importing or preparing a library (%s)', async source => {
    const playback = setup(source);
    playback.prepare();
    await settle();
    expect(installAll).not.toHaveBeenCalled();
    expect(FakeShakaPlayer.instances).toHaveLength(0);
    expect(audio.src).toBe('');
    expect(audio.play).not.toHaveBeenCalled();
    const start = playback.play(source, false, () => current);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.src).toBe(source);
    await start;
  });

  it.each(['application/x-mpegurl', 'application/vnd.apple.mpegurl'])(
    'keeps HLS native when the browser supports %s', async supportedType => {
      const source = 'https://media.example/live.m3u8';
      vi.spyOn(audio, 'canPlayType').mockImplementation(type => type === supportedType ? 'probably' : '');
      const playback = setup(source);
      playback.prepare();
      await settle();
      expect(installAll).not.toHaveBeenCalled();
      const start = playback.play(source, false, () => current);
      expect(audio.play).toHaveBeenCalledOnce();
      expect(audio.src).toBe(source);
      await start;
    },
  );

  it('prepares the optional adaptive engine without starting playback', async () => {
    const { shaka } = await prepared();
    expect(installAll).toHaveBeenCalledOnce();
    expect(shaka.attach).toHaveBeenCalledWith(audio, false);
    expect(shaka.configure).toHaveBeenCalledWith({ streaming: { processSrcEqualMetadata: false } });
    expect(shaka.load).toHaveBeenCalledWith(adaptiveSource, null, 'application/dash+xml');
    expect(audio.preload).toBe('none');
    expect(audio.play).not.toHaveBeenCalled();
    expect(onLoading.mock.calls).toEqual([[true], [false]]);
  });

  it('uses native playback synchronously for a first radio tap', async () => {
    const playback = setup(SHOUTSTREAM_LINKS.stream);
    playback.prepare();
    const start = playback.play(SHOUTSTREAM_LINKS.stream, false, () => current);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.src).toBe(SHOUTSTREAM_LINKS.stream);
    await start;
    await settle();
    expect(FakeShakaPlayer.instances).toHaveLength(0);
    // No mid-stream handoff, including on a later explicit preparation request.
    playback.prepare();
    await settle();
    expect(FakeShakaPlayer.instances).toHaveLength(0);
  });

  it('uses the native fallback when Shaka does not support the browser', async () => {
    FakeShakaPlayer.supported = false;
    const playback = setup();
    playback.prepare();
    await settle();
    await playback.play(adaptiveSource, false, () => current);
    expect(FakeShakaPlayer.instances).toHaveLength(0);
    expect(audio.play).toHaveBeenCalledOnce();
  });

  it('retains native playback if library initialization fails', async () => {
    installAll.mockImplementation(() => { throw new Error('Unsupported platform polyfill'); });
    const playback = setup();
    playback.prepare();
    await settle();
    await playback.play(adaptiveSource, false, () => current);
    expect(FakeShakaPlayer.instances).toHaveLength(0);
    expect(audio.play).toHaveBeenCalledOnce();
  });

  it('plays and reconnects a prepared source synchronously on the same element', async () => {
    const { playback, shaka } = await prepared();
    const start = playback.play(adaptiveSource, false, () => current);
    expect(audio.play).toHaveBeenCalledOnce();
    await start;
    audio.paused = true;
    const resume = playback.play(adaptiveSource, true, () => current);
    expect(audio.load).toHaveBeenCalledOnce();
    expect(audio.play).toHaveBeenCalledTimes(2);
    expect(shaka.load).toHaveBeenCalledOnce();
    await resume;
    expect(onLoading.mock.calls).toEqual([[true], [false], [true], [false]]);
  });

  it('keeps asynchronous source replacement pauses inside the loading guard', async () => {
    const { playback, shaka } = await prepared();
    const pauses: boolean[] = [];
    let loading = false;
    onLoading.mockImplementation(value => { loading = value; });
    audio.addEventListener('pause', () => pauses.push(loading));
    FakeShakaPlayer.loadResult = async () => {
      await Promise.resolve();
      audio.load();
    };
    await playback.play(adaptiveBackup, true, () => current);
    expect(shaka.load).toHaveBeenLastCalledWith(adaptiveBackup, null, 'application/dash+xml');
    expect(pauses).toEqual([true]);
    expect(audio.src).toBe(adaptiveBackup);
    expect(audio.play).toHaveBeenCalledOnce();
  });

  it('does not start late playback when Pause cancels a pending initial attachment', async () => {
    const attachment = deferred();
    FakeShakaPlayer.attachResult = () => attachment.promise;
    const playback = setup();
    playback.prepare();
    await settle();
    const start = playback.play(adaptiveSource, false, () => current);
    current = false;
    attachment.resolve();
    await start;
    expect(audio.play).not.toHaveBeenCalled();
  });

  it('does not start late playback when Pause cancels a pending source replacement', async () => {
    const { playback } = await prepared();
    const replacement = deferred();
    FakeShakaPlayer.loadResult = () => replacement.promise;
    const start = playback.play(adaptiveBackup, true, () => current);
    current = false;
    replacement.resolve();
    await start;
    expect(audio.play).not.toHaveBeenCalled();
  });

  it('supersedes a pending source replacement when a new Play returns to the original source', async () => {
    const { playback, shaka } = await prepared();
    const obsolete = deferred();
    let originalRequest = true;
    FakeShakaPlayer.loadResult = source => {
      if (source === adaptiveBackup) return obsolete.promise;
      obsolete.reject(new Error('Superseded load'));
      return Promise.resolve();
    };
    const oldStart = playback.play(adaptiveBackup, true, () => originalRequest)
      .catch(error => error);
    originalRequest = false;
    await playback.play(adaptiveSource, true, () => current);
    expect(shaka.load.mock.calls.map(([source]) => source)).toEqual([
      adaptiveSource,
      adaptiveBackup,
      adaptiveSource,
    ]);
    expect(await oldStart).toMatchObject({ message: 'Superseded load' });
    expect(audio.src).toBe(adaptiveSource);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('preserves a Shaka MSE source and reconnects it through Shaka', async () => {
    const source = 'https://media.example/live.mpd';
    const { playback, shaka } = await prepared(source);
    shaka.mode = FakeShakaPlayer.LoadMode.MEDIA_SOURCE;
    audio.src = 'blob:shaka-managed-media-source';
    await playback.play(source, false, () => current);
    expect(audio.src).toBe('blob:shaka-managed-media-source');
    expect(shaka.load).toHaveBeenCalledOnce();
    await playback.play(source, true, () => current);
    expect(shaka.load).toHaveBeenCalledTimes(2);
    expect(shaka.load).toHaveBeenLastCalledWith(source, null, 'application/dash+xml');
    expect(audio.src).toBe('blob:shaka-managed-media-source');
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledTimes(2);
  });

  it('destroys a pending attachment without loading or playing it later', async () => {
    const attachment = deferred();
    FakeShakaPlayer.attachResult = () => attachment.promise;
    const playback = setup();
    playback.prepare();
    await settle();
    const shaka = FakeShakaPlayer.instances[0];
    const start = playback.play(adaptiveSource, false, () => current);
    playback.destroy();
    attachment.resolve();
    await start;
    expect(shaka.destroy).toHaveBeenCalledOnce();
    expect(shaka.load).not.toHaveBeenCalled();
    expect(audio.play).not.toHaveBeenCalled();
  });

  it('does not play a source that finishes loading after destruction', async () => {
    const loading = deferred();
    FakeShakaPlayer.loadResult = () => loading.promise;
    const playback = setup();
    playback.prepare();
    await settle();
    const shaka = FakeShakaPlayer.instances[0];
    const start = playback.play(adaptiveSource, false, () => current);
    playback.destroy();
    loading.resolve();
    await start;
    expect(shaka.destroy).toHaveBeenCalledOnce();
    expect(audio.play).not.toHaveBeenCalled();
  });

  it('waits for failed Shaka cleanup before starting the native fallback', async () => {
    FakeShakaPlayer.loadResult = () => Promise.reject(new Error('Shaka load failed'));
    const cleanup = deferred();
    FakeShakaPlayer.destroyResult = () => cleanup.promise;
    const playback = setup();
    playback.prepare();
    await settle();
    const shaka = FakeShakaPlayer.instances[0];
    expect(shaka.destroy).toHaveBeenCalledOnce();
    const start = playback.play(adaptiveSource, false, () => current);
    expect(audio.play).not.toHaveBeenCalled();
    cleanup.resolve();
    await start;
    expect(audio.src).toBe(adaptiveSource);
    expect(audio.play).toHaveBeenCalledOnce();
  });

  it.each(['attach', 'load'] as const)('bounds a hung preparation %s before using native playback', async stage => {
    vi.useFakeTimers();
    const hung = deferred();
    if (stage === 'attach') FakeShakaPlayer.attachResult = () => hung.promise;
    else FakeShakaPlayer.loadResult = () => hung.promise;
    const playback = setup();
    playback.prepare();
    await settle();
    const shaka = FakeShakaPlayer.instances[0];
    const start = playback.play(adaptiveSource, false, () => current);
    await vi.advanceTimersByTimeAsync(9999);
    expect(audio.play).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(1);
    await start;
    expect(shaka.destroy).toHaveBeenCalledOnce();
    expect(audio.src).toBe(adaptiveSource);
    expect(audio.play).toHaveBeenCalledOnce();
    hung.resolve();
    await settle();
    expect(shaka.load).toHaveBeenCalledTimes(stage === 'attach' ? 0 : 1);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.src).toBe(adaptiveSource);
  });

  it('reports critical runtime errors only while the Shaka engine is active', async () => {
    const { playback, shaka } = await prepared();
    shaka.dispatchEvent(new CustomEvent('error', { detail: { code: 1001, severity: 1 } }));
    expect(onError).not.toHaveBeenCalled();
    shaka.dispatchEvent(new CustomEvent('error', { detail: { code: 3016, severity: 2 } }));
    expect(onError).toHaveBeenCalledOnce();
    expect(onError).toHaveBeenCalledWith(3016);
    playback.destroy();
    shaka.dispatchEvent(new CustomEvent('error', { detail: { code: 3016, severity: 2 } }));
    expect(onError).toHaveBeenCalledOnce();
  });
});
