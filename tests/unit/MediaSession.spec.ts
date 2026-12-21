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

function setup() {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler | null>();
  const session = {
    metadata: null as MediaMetadata | null,
    playbackState: 'none' as MediaSessionPlaybackState,
    setActionHandler: vi.fn((action: MediaSessionAction, handler: MediaSessionActionHandler | null) => { handlers.set(action, handler); }),
    setPositionState: vi.fn(),
  };
  const commands = { play: vi.fn(async () => {}), pause: vi.fn(), stop: vi.fn() };
  const bridge = createRadioMediaSession(commands, { mediaSession: session, MediaMetadata: FakeMetadata, origin: 'https://rayanfm.net' });
  return { bridge, commands, handlers, session };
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
});
