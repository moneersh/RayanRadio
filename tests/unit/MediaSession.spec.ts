import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises } from '@vue/test-utils';
import { createRadioMediaSession, type RadioMediaSessionState } from '../../src/features/radio/services/media-session';

class FakeMetadata implements MediaMetadata {
  title: string;
  artist: string;
  album: string;
  artwork: ReadonlyArray<MediaImage>;
  constructor(init: MediaMetadataInit = {}) {
    this.title = init.title || ''; this.artist = init.artist || ''; this.album = init.album || ''; this.artwork = init.artwork || [];
  }
}

function setup(nativePauseWhilePlaying = false, nativePlaybackState = false) {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  const session = {
    metadata: null as MediaMetadata | null,
    playbackState: 'none' as MediaSessionPlaybackState,
    setActionHandler: vi.fn((action: MediaSessionAction, handler: MediaSessionActionHandler | null) => { handlers.set(action, handler); }),
    setPositionState: vi.fn(),
  };
  const commands = { play: vi.fn(async () => {}), pause: vi.fn(), stop: vi.fn() };
  const bridge = createRadioMediaSession(commands, { mediaSession: session, MediaMetadata: FakeMetadata, origin: 'https://rayanfm.net', nativePauseWhilePlaying, nativePlaybackState });
  return { bridge, commands, handlers, session };
}

// WebKit-style declared-session restoration model for variant event ordering,
// not a reproduction of a physical iPhone call. An effective explicit Playing
// -> Paused assignment during an interruption cancels restoration; an internal
// native mirror update does not. Current and older engines can settle the
// public mirror and queued media event in different orders.
class InterruptionMediaSession {
  metadata: MediaMetadata | null = null;
  private mirroredState: MediaSessionPlaybackState = 'none';
  private nativePlaying = false;
  private interrupted = false;
  private restorePlayback = false;
  readonly writes: MediaSessionPlaybackState[] = [];
  resumes = 0;
  handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  setActionHandler = vi.fn((action: MediaSessionAction, handler: MediaSessionActionHandler | null) => { this.handlers.set(action, handler); });
  setPositionState = vi.fn();

  get playbackState() { return this.mirroredState; }
  set playbackState(next: MediaSessionPlaybackState) {
    this.writes.push(next);
    if (this.mirroredState === next) return;
    if (this.interrupted && this.mirroredState === 'playing' && next !== 'playing') this.restorePlayback = false;
    this.mirroredState = next;
  }

  nativeStateChanged(state: 'playing' | 'paused') {
    this.nativePlaying = state === 'playing';
    // The browser's internal mirror bypasses the JavaScript property setter.
    this.mirroredState = state;
  }

  beginInterruption(mirrorBeforeEvent: boolean) {
    this.restorePlayback = this.nativePlaying;
    this.interrupted = true;
    this.nativePlaying = false;
    if (mirrorBeforeEvent) this.nativeStateChanged('paused');
  }

  endInterruption(mayResumePlaying = true) {
    this.interrupted = false;
    if (!mayResumePlaying || !this.restorePlayback) return false;
    this.nativeStateChanged('playing');
    this.resumes++;
    return true;
  }
}
const playing = (changes: Partial<RadioMediaSessionState> = {}): RadioMediaSessionState => ({ playbackState: 'playing', ...changes });
afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });

describe('radio media session bridge', () => {
  it('waits for confirmed playback instead of claiming a session on a play request or metadata load', () => {
    const { bridge, session } = setup();
    bridge.update({ playbackState: 'none', title: 'Current provider title' });
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
    expect(session.setActionHandler).not.toHaveBeenCalled();
    bridge.update(playing());
    expect(session.playbackState).toBe('playing');
    expect(session.metadata).toMatchObject({ title: 'Live radio', artist: 'Rayan FM 90.2', album: 'Rayan FM 90.2' });
    expect(session.metadata?.artwork).toContainEqual({ src: 'https://rayanfm.net/assets/logos/rayan-icon-512.png', sizes: '512x512', type: 'image/png' });
    bridge.destroy();
  });

  it('routes headset controls to the same controller and waits for its confirmed state updates', async () => {
    const { bridge, commands, handlers, session } = setup();
    bridge.update(playing());
    handlers.get('pause')?.({ action: 'pause' });
    expect(commands.pause).toHaveBeenCalledOnce();
    expect(session.playbackState).toBe('playing');
    bridge.update({ playbackState: 'paused' });
    expect(session.playbackState).toBe('paused');
    handlers.get('play')?.({ action: 'play' });
    expect(commands.play).toHaveBeenCalledOnce();
    expect(session.playbackState).toBe('paused');
    bridge.update(playing());
    handlers.get('stop')?.({ action: 'stop' });
    expect(commands.stop).toHaveBeenCalledOnce();
    bridge.update({ playbackState: 'none' });
    expect(session.playbackState).toBe('none');
    await flushPromises(); bridge.destroy();
  });

  it('uses pause for stop when no separate stop operation is provided', () => {
    const { session, handlers } = setup();
    const pause = vi.fn();
    const bridge = createRadioMediaSession({ play: vi.fn(), pause }, { mediaSession: session, MediaMetadata: FakeMetadata });
    bridge.update(playing()); handlers.get('stop')?.({ action: 'stop' });
    expect(pause).toHaveBeenCalledOnce();
    bridge.destroy();
  });

  it('keeps remote controls responsive after a state-only interruption reset', () => {
    const { bridge, commands, handlers, session } = setup();
    bridge.update(playing({ title: 'Current broadcast' }));
    const ownedMetadata = session.metadata;
    session.playbackState = 'none';
    handlers.get('play')?.({ action: 'play' });
    expect(commands.play).toHaveBeenCalledOnce();
    bridge.update({ playbackState: 'paused', title: 'Current broadcast' });
    expect(session.metadata).toBe(ownedMetadata);
    expect(session.playbackState).toBe('paused');
    handlers.get('pause')?.({ action: 'pause' });
    expect(commands.pause).toHaveBeenCalledOnce();
    bridge.destroy();
    expect(session.metadata).toBeNull();
    expect(handlers.get('play')).toBeNull();
  });

  it('keeps controls usable after an empty metadata reset and republishes the unchanged broadcast', () => {
    const { bridge, commands, handlers, session } = setup();
    bridge.update(playing({ title: 'Current broadcast' }));
    const previousMetadata = session.metadata;
    session.metadata = null;
    session.playbackState = 'none';

    handlers.get('play')?.({ action: 'play' });
    expect(commands.play).toHaveBeenCalledOnce();
    bridge.update({ playbackState: 'paused', title: 'Current broadcast' });
    expect(session.metadata).not.toBeNull();
    expect(session.metadata).not.toBe(previousMetadata);
    expect(session.metadata).toMatchObject({ title: 'Current broadcast' });
    expect(session.playbackState).toBe('paused');

    session.metadata = null;
    handlers.get('pause')?.({ action: 'pause' });
    expect(commands.pause).toHaveBeenCalledOnce();
    bridge.destroy();
    expect(handlers.get('play')).toBeNull();
    expect(handlers.get('pause')).toBeNull();
  });

  it('publishes real title, artist, artwork and locale changes without re-registering handlers', () => {
    const { bridge, session } = setup();
    bridge.update(playing({ title: 'A supplied track', artist: 'A supplied artist', artwork: 'https://covers.example/current.webp', stationName: 'Rayan FM' }));
    expect(session.metadata).toMatchObject({ title: 'A supplied track', artist: 'A supplied artist', album: 'Rayan FM 90.2' });
    expect(session.metadata?.artwork[0]).toEqual({ src: 'https://covers.example/current.webp', type: 'image/webp' });
    const first = session.metadata;
    const registrations = session.setActionHandler.mock.calls.length;
    bridge.update(playing({ title: 'أغنية من البث', artist: 'فنان من البث', artwork: '/artwork/new.png', stationName: 'راديو الريان', liveLabel: 'البث المباشر' }));
    expect(session.metadata).not.toBe(first);
    expect(session.metadata).toMatchObject({ title: 'أغنية من البث', artist: 'فنان من البث', album: 'راديو الريان 90.2' });
    expect(session.metadata?.artwork[0]).toEqual({ src: 'https://rayanfm.net/artwork/new.png', type: 'image/png' });
    expect(session.setActionHandler).toHaveBeenCalledTimes(registrations);
    bridge.update({ playbackState: 'paused', liveLabel: 'البث المباشر', stationName: 'راديو الريان', artwork: 'javascript:alert(1)' });
    expect(session.metadata?.title).toBe('البث المباشر');
    expect(session.metadata?.artwork).toEqual([{ src: 'https://rayanfm.net/assets/logos/rayan-icon-512.png', sizes: '512x512', type: 'image/png' }]);
    bridge.destroy();
  });

  it('disables seeking and track navigation and never supplies invented position or duration', () => {
    const { bridge, session, handlers } = setup();
    bridge.update(playing());
    for (const action of ['seekto', 'seekforward', 'seekbackward', 'nexttrack', 'previoustrack'] as const) expect(handlers.get(action)).toBeNull();
    expect(session.setPositionState).toHaveBeenCalledWith();
    expect(session.setPositionState.mock.calls.every(args => args.length === 0)).toBe(true);
    bridge.destroy();
  });

  it('continues installing available actions when individual browser actions throw', () => {
    const { session, handlers } = setup();
    session.setActionHandler.mockImplementation((action, handler) => {
      if (['stop', 'seekto'].includes(action)) throw new Error('Unsupported action');
      handlers.set(action, handler);
    });
    session.setPositionState.mockImplementation(() => { throw new Error('Unsupported position state'); });
    const pause = vi.fn();
    const bridge = createRadioMediaSession({ play: vi.fn(), pause }, { mediaSession: session, MediaMetadata: FakeMetadata });
    expect(() => bridge.update(playing())).not.toThrow();
    handlers.get('pause')?.({ action: 'pause' });
    expect(pause).toHaveBeenCalledOnce();
    expect(session.playbackState).toBe('playing');
    expect(() => bridge.destroy()).not.toThrow();
  });

  it('supports browsers without MediaMetadata or Media Session without affecting audio', () => {
    const commands = { play: vi.fn(), pause: vi.fn() };
    const unsupported = createRadioMediaSession(commands, { mediaSession: null, MediaMetadata: null });
    expect(() => { unsupported.update(playing()); unsupported.destroy(); }).not.toThrow();
    const { session, handlers } = setup();
    const bridge = createRadioMediaSession(commands, { mediaSession: session, MediaMetadata: null });
    bridge.update(playing());
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('playing');
    handlers.get('pause')?.({ action: 'pause' });
    expect(commands.pause).toHaveBeenCalledOnce();
    bridge.destroy();
  });

  it('detects browser Media Session APIs without requiring injected dependencies', () => {
    const { session } = setup();
    vi.stubGlobal('navigator', { mediaSession: session });
    vi.stubGlobal('MediaMetadata', FakeMetadata);
    const bridge = createRadioMediaSession({ play: vi.fn(), pause: vi.fn() });
    bridge.update(playing({ title: 'A real broadcast title' }));
    expect(session.metadata?.title).toBe('A real broadcast title');
    expect(session.metadata?.artwork[0]).toMatchObject({ sizes: '512x512', type: 'image/png' });
    expect(new URL(session.metadata!.artwork[0].src).pathname).toBe('/assets/logos/rayan-icon-512.png');
    bridge.destroy();
  });

  it('contains partial browser property failures while leaving available controls usable', () => {
    const { session, handlers } = setup();
    Object.defineProperty(session, 'metadata', { get: () => null, set: () => { throw new Error('Read-only metadata'); }, configurable: true });
    Object.defineProperty(session, 'playbackState', { get: () => 'none', set: () => { throw new Error('Read-only state'); }, configurable: true });
    const pause = vi.fn();
    const bridge = createRadioMediaSession({ play: vi.fn(), pause }, { mediaSession: session, MediaMetadata: FakeMetadata });
    expect(() => bridge.update(playing())).not.toThrow();
    handlers.get('pause')?.({ action: 'pause' });
    expect(pause).toHaveBeenCalledOnce();
    expect(() => bridge.destroy()).not.toThrow();
    expect(handlers.get('pause')).toBeNull();
  });

  it('keeps remote controls and state usable when the optional metadata getter throws', () => {
    const { bridge, commands, session, handlers } = setup();
    let publishedMetadata: MediaMetadata | null = null;
    Object.defineProperty(session, 'metadata', {
      get: () => { throw new Error('Metadata is unreadable'); },
      set: (metadata: MediaMetadata | null) => { publishedMetadata = metadata; },
      configurable: true,
    });

    bridge.update(playing({ title: 'Current broadcast' }));
    expect(publishedMetadata).toMatchObject({ title: 'Current broadcast' });
    expect(session.playbackState).toBe('playing');
    const unchangedMetadata = publishedMetadata;
    bridge.update(playing({ title: 'Current broadcast' }));
    expect(publishedMetadata).toBe(unchangedMetadata);

    // Remote Play must reach the controller within the native action, even
    // when only the metadata part of the browser implementation is unusable.
    handlers.get('play')?.({ action: 'play' });
    expect(commands.play).toHaveBeenCalledOnce();
    handlers.get('pause')?.({ action: 'pause' });
    expect(commands.pause).toHaveBeenCalledOnce();
    bridge.update({ playbackState: 'paused', title: 'Current broadcast' });
    expect(session.playbackState).toBe('paused');

    bridge.destroy();
    expect(publishedMetadata).toBeNull();
    expect(session.playbackState).toBe('none');
    expect(handlers.get('play')).toBeNull();
    expect(handlers.get('pause')).toBeNull();
  });

  it('contains metadata construction failures and rejected or throwing audio actions', async () => {
    class BrokenMetadata extends FakeMetadata { constructor() { super(); throw new Error('Unsupported metadata'); } }
    const { session, handlers } = setup();
    const play = vi.fn(() => Promise.reject(new Error('Gesture required')));
    const pause = vi.fn(() => { throw new Error('No audio'); });
    const bridge = createRadioMediaSession({ play, pause }, { mediaSession: session, MediaMetadata: BrokenMetadata });
    expect(() => bridge.update(playing())).not.toThrow();
    expect(session.playbackState).toBe('playing');
    expect(() => handlers.get('play')?.({ action: 'play' })).not.toThrow();
    expect(() => handlers.get('pause')?.({ action: 'pause' })).not.toThrow();
    await flushPromises();
    expect(play).toHaveBeenCalledOnce();
    bridge.destroy();
  });

  it('removes owned controls and metadata on destroy and makes saved handlers inert', () => {
    const { bridge, session, handlers, commands } = setup();
    bridge.update(playing());
    const savedPlayHandler = handlers.get('play');
    bridge.destroy(); bridge.destroy();
    expect(session.metadata).toBeNull(); expect(session.playbackState).toBe('none');
    for (const action of ['play', 'pause', 'stop'] as const) expect(handlers.get(action)).toBeNull();
    savedPlayHandler?.({ action: 'play' }); bridge.update(playing());
    expect(commands.play).not.toHaveBeenCalled(); expect(session.metadata).toBeNull();
  });

  it('does not overwrite or clear metadata and controls claimed by a newer bridge', () => {
    const { bridge: first, session, handlers, commands: firstCommands } = setup();
    first.update(playing({ title: 'First stream' }));
    const oldHandler = handlers.get('play');
    const secondCommands = { play: vi.fn(), pause: vi.fn() };
    const second = createRadioMediaSession(secondCommands, { mediaSession: session, MediaMetadata: FakeMetadata });
    second.update(playing({ title: 'Second stream' }));
    const secondMetadata = session.metadata;
    first.update(playing({ title: 'Late first metadata' })); first.destroy();
    expect(session.metadata).toBe(secondMetadata);
    oldHandler?.({ action: 'play' }); handlers.get('play')?.({ action: 'play' });
    expect(firstCommands.play).not.toHaveBeenCalled(); expect(secondCommands.play).toHaveBeenCalledOnce();
    second.destroy();
  });

  it('leaves an external player alone when it replaces the shared session metadata', () => {
    const { bridge, commands, session, handlers } = setup();
    bridge.update(playing());
    const previousPlay = handlers.get('play');
    const previousPause = handlers.get('pause');
    const externalMetadata = new FakeMetadata({ title: 'Another player' });
    const externalPlay = vi.fn();
    session.metadata = externalMetadata; session.setActionHandler('play', externalPlay);
    previousPlay?.({ action: 'play' });
    previousPause?.({ action: 'pause' });
    bridge.update(playing({ title: 'Late radio update' })); bridge.destroy();
    expect(commands.play).not.toHaveBeenCalled();
    expect(commands.pause).not.toHaveBeenCalled();
    expect(session.metadata).toBe(externalMetadata);
    expect(handlers.get('play')).toBe(externalPlay);
    expect(session.playbackState).toBe('playing');
  });

  it('uses current-origin absolute station artwork in local development and rejects credential-bearing artwork', () => {
    const { session } = setup();
    const bridge = createRadioMediaSession({ play: vi.fn(), pause: vi.fn() }, { mediaSession: session, MediaMetadata: FakeMetadata, origin: 'http://localhost:3000' });
    bridge.update(playing({ artwork: 'https://user:secret@covers.example/art.png' }));
    expect(session.metadata?.artwork).toEqual([{ src: 'http://localhost:3000/assets/logos/rayan-icon-512.png', sizes: '512x512', type: 'image/png' }]);
    bridge.destroy();
  });

  it('delegates Pause during confirmed playback without changing custom Play or Stop commands', () => {
    const { bridge, commands, handlers, session } = setup(true);
    bridge.update({ playbackState: 'paused', title: 'Connecting' });
    expect(session.setActionHandler).not.toHaveBeenCalled();
    bridge.update(playing({ title: 'Current broadcast' }));
    expect(handlers.get('pause')).toBeNull();
    expect(session.playbackState).toBe('playing');
    handlers.get('play')?.({ action: 'play' });
    handlers.get('stop')?.({ action: 'stop' });
    expect(commands.play).toHaveBeenCalledOnce();
    expect(commands.stop).toHaveBeenCalledOnce();
    expect(commands.pause).not.toHaveBeenCalled();
    bridge.destroy();
  });

  it('keeps the native-pause policy cached across metadata updates in each playback state', () => {
    const { bridge, handlers, session } = setup(true);
    bridge.update(playing({ title: 'First broadcast' }));
    const registrations = session.setActionHandler.mock.calls.length;
    bridge.update(playing({ title: 'Second broadcast', artwork: 'https://covers.example/second.webp' }));
    bridge.update(playing({ title: 'Third broadcast', stationName: 'راديو الريان' }));
    expect(session.setActionHandler).toHaveBeenCalledTimes(registrations);
    expect(handlers.get('pause')).toBeNull();
    bridge.update({ playbackState: 'paused', title: 'Connection interrupted' });
    const pause = handlers.get('pause');
    expect(pause).toBeTypeOf('function');
    const pausedRegistrations = session.setActionHandler.mock.calls.length;
    bridge.update({ playbackState: 'paused', title: 'Waiting for connection' });
    bridge.update({ playbackState: 'paused', title: 'Connection failed' });
    expect(session.setActionHandler).toHaveBeenCalledTimes(pausedRegistrations);
    expect(handlers.get('pause')).toBe(pause);
    bridge.destroy();
  });

  it('invalidates a retained custom Pause when confirmed playback restores native handling', () => {
    const { bridge, commands, handlers } = setup(true);
    bridge.update(playing());
    bridge.update({ playbackState: 'paused' });
    const previousPause = handlers.get('pause');
    expect(previousPause).toBeTypeOf('function');
    bridge.update(playing());
    expect(handlers.get('pause')).toBeNull();
    previousPause?.({ action: 'pause' });
    expect(commands.pause).not.toHaveBeenCalled();

    // A callback queued for an older paused period must not cancel a later
    // request even if that newer request is also waiting for playback.
    bridge.update({ playbackState: 'paused' });
    const currentPause = handlers.get('pause');
    expect(currentPause).toBeTypeOf('function');
    expect(currentPause).not.toBe(previousPause);
    previousPause?.({ action: 'pause' });
    expect(commands.pause).not.toHaveBeenCalled();
    currentPause?.({ action: 'pause' });
    expect(commands.pause).toHaveBeenCalledOnce();
    bridge.destroy();
  });

  it('routes Pause to cancellation while an established session is paused during a failed reconnect', async () => {
    const { bridge, commands, handlers, session } = setup(true);
    bridge.update(playing());
    bridge.update({ playbackState: 'paused', title: 'Reconnecting' });
    let finish!: () => void;
    commands.play.mockImplementationOnce(() => new Promise<undefined>(resolve => { finish = () => resolve(undefined); }));
    handlers.get('play')?.({ action: 'play' });
    expect(commands.play).toHaveBeenCalledOnce();
    // No confirmed playing state has arrived, so the native element cannot
    // cancel the controller's outstanding request on its own.
    bridge.update({ playbackState: 'paused', title: 'Press play' });
    session.playbackState = 'none';
    handlers.get('pause')?.({ action: 'pause' });
    expect(commands.pause).toHaveBeenCalledOnce();
    finish();
    await flushPromises();
    bridge.destroy();
  });

  it('makes retained native-policy callbacks inert after another bridge takes ownership or is destroyed', () => {
    const { bridge: first, session, handlers, commands: firstCommands } = setup(true);
    first.update(playing({ title: 'First stream' }));
    first.update({ playbackState: 'paused', title: 'First stream' });
    const previousPause = handlers.get('pause');
    const previousPlay = handlers.get('play');
    const secondCommands = { play: vi.fn(), pause: vi.fn(), stop: vi.fn() };
    const second = createRadioMediaSession(secondCommands, {
      mediaSession: session, MediaMetadata: FakeMetadata, nativePauseWhilePlaying: true,
    });
    second.update(playing({ title: 'Second stream' }));
    expect(handlers.get('pause')).toBeNull();
    second.update({ playbackState: 'paused', title: 'Second stream' });
    const currentPause = handlers.get('pause');
    const secondMetadata = session.metadata;
    first.update({ playbackState: 'paused', title: 'Late first update' });
    first.destroy();
    previousPause?.({ action: 'pause' });
    previousPlay?.({ action: 'play' });
    expect(firstCommands.pause).not.toHaveBeenCalled();
    expect(firstCommands.play).not.toHaveBeenCalled();
    expect(session.metadata).toBe(secondMetadata);
    expect(handlers.get('pause')).toBe(currentPause);
    currentPause?.({ action: 'pause' });
    expect(secondCommands.pause).toHaveBeenCalledOnce();
    second.destroy();
    currentPause?.({ action: 'pause' });
    second.update(playing());
    expect(secondCommands.pause).toHaveBeenCalledOnce();
    expect(session.metadata).toBeNull();
    for (const action of ['play', 'pause', 'stop'] as const) expect(handlers.get(action)).toBeNull();
  });

  it('does not assign the native playback-state mirror during claim, metadata updates or pauses', () => {
    const { bridge, session, handlers } = setup(true, true);
    let nativeState: MediaSessionPlaybackState = 'playing';
    const assignState = vi.fn((value: MediaSessionPlaybackState) => { nativeState = value; });
    Object.defineProperty(session, 'playbackState', { configurable: true, get: () => nativeState, set: assignState });

    bridge.update(playing({ title: 'First broadcast' }));
    bridge.update(playing({ title: 'Second broadcast' }));
    expect(session.playbackState).toBe('playing');
    expect(handlers.get('pause')).toBeNull();
    expect(assignState).not.toHaveBeenCalled();

    nativeState = 'paused';
    bridge.update({ playbackState: 'paused', title: 'Second broadcast' });
    bridge.update({ playbackState: 'paused', title: 'Updated while paused' });
    expect(session.metadata?.title).toBe('Updated while paused');
    expect(handlers.get('pause')).toBeTypeOf('function');
    expect(assignState).not.toHaveBeenCalled();

    nativeState = 'playing';
    bridge.update(playing());
    expect(handlers.get('pause')).toBeNull();
    expect(assignState).not.toHaveBeenCalled();
    bridge.destroy();
    expect(assignState).toHaveBeenCalledOnce();
    expect(assignState).toHaveBeenCalledWith('none');
  });

  it.each([
    { nativePlaybackState: true, expectedResumes: [true, true] },
    { nativePlaybackState: false, expectedResumes: [true, false] },
  ])('preserves modeled repeated interruption restoration with native state delegation $nativePlaybackState', ({ nativePlaybackState, expectedResumes }) => {
    const session = new InterruptionMediaSession();
    const commands = { play: vi.fn(), pause: vi.fn(), stop: vi.fn() };
    const bridge = createRadioMediaSession(commands, {
      mediaSession: session, MediaMetadata: FakeMetadata,
      nativePauseWhilePlaying: true, nativePlaybackState,
    });
    session.nativeStateChanged('playing');
    bridge.update(playing({ title: 'Current broadcast' }));
    const restored: boolean[] = [];

    for (const mirrorBeforeEvent of [true, false]) {
      // The first cycle mirrors state before the page handles its native pause;
      // the next delivers the pause before that mirror update has settled.
      session.beginInterruption(mirrorBeforeEvent);
      bridge.update({ playbackState: 'paused', title: 'Current broadcast' });
      expect(session.handlers.get('pause')).toBeTypeOf('function');
      if (nativePlaybackState) expect(session.playbackState).toBe(mirrorBeforeEvent ? 'paused' : 'playing');
      session.nativeStateChanged('paused');
      const shouldResume = session.endInterruption();
      restored.push(shouldResume);
      // Resume is conditional on the modeled platform decision, not an event
      // the test fires unconditionally to make the controller appear healthy.
      if (shouldResume) bridge.update(playing({ title: 'Current broadcast' }));
    }

    expect(restored).toEqual(expectedResumes);
    expect(session.resumes).toBe(expectedResumes.filter(Boolean).length);
    expect(commands.play).not.toHaveBeenCalled();
    expect(commands.pause).not.toHaveBeenCalled();
    if (nativePlaybackState) {
      expect(session.writes).toEqual([]);
      expect(session.playbackState).toBe('playing');
      expect(session.handlers.get('pause')).toBeNull();
    } else {
      // The explicit-state mode remains available for non-native engines;
      // this contrast proves the model detects the interruption setter hazard.
      expect(session.writes).toEqual(['playing', 'paused', 'playing', 'paused']);
      expect(session.playbackState).toBe('paused');
    }
    bridge.destroy();
  });

  it('does not invent native resumption when the platform withholds resume permission', () => {
    const session = new InterruptionMediaSession();
    const commands = { play: vi.fn(), pause: vi.fn(), stop: vi.fn() };
    const bridge = createRadioMediaSession(commands, {
      mediaSession: session, MediaMetadata: FakeMetadata,
      nativePauseWhilePlaying: true, nativePlaybackState: true,
    });
    session.nativeStateChanged('playing');
    bridge.update(playing());
    session.beginInterruption(false);
    bridge.update({ playbackState: 'paused' });
    expect(session.playbackState).toBe('playing');
    session.nativeStateChanged('paused');
    expect(session.endInterruption(false)).toBe(false);
    bridge.update({ playbackState: 'paused', title: 'Paused by the platform' });
    expect(session.resumes).toBe(0);
    expect(session.playbackState).toBe('paused');
    expect(session.writes).toEqual([]);
    expect(commands.play).not.toHaveBeenCalled();
    expect(session.handlers.get('play')).toBeTypeOf('function');
    expect(session.handlers.get('stop')).toBeTypeOf('function');
    bridge.destroy();
  });

  it('retains pending Play, cancellation and Stop without writing native playback state', async () => {
    const { bridge, commands, session, handlers } = setup(true, true);
    const assignState = vi.fn();
    Object.defineProperty(session, 'playbackState', { configurable: true, get: () => 'none', set: assignState });
    bridge.update(playing({ title: 'Current broadcast' }));
    bridge.update({ playbackState: 'paused', title: 'Reconnecting' });
    let finish!: () => void;
    commands.play.mockImplementationOnce(() => new Promise<undefined>(resolve => { finish = () => resolve(undefined); }));
    handlers.get('play')?.({ action: 'play' });
    bridge.update({ playbackState: 'paused', title: 'Connection failed' });
    handlers.get('pause')?.({ action: 'pause' });
    handlers.get('stop')?.({ action: 'stop' });
    expect(commands.play).toHaveBeenCalledOnce();
    expect(commands.pause).toHaveBeenCalledOnce();
    expect(commands.stop).toHaveBeenCalledOnce();
    expect(session.metadata?.title).toBe('Connection failed');
    expect(assignState).not.toHaveBeenCalled();
    finish();
    await flushPromises();
    bridge.destroy();
    expect(assignState).toHaveBeenCalledOnce();
    expect(assignState).toHaveBeenCalledWith('none');
  });
});
