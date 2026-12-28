import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createShoutstreamPlayer,
  IDLE_VISUALIZER_BARS,
  type ShoutstreamPlaybackState,
  type ShoutstreamPlayerController,
  type VisualizerBar,
} from '../../src/features/radio/services/shoutstream-player';

class MotionPreference extends EventTarget {
  matches = false;
  change(matches: boolean) {
    this.matches = matches;
    this.dispatchEvent(new Event('change'));
  }
}

class VisualizationContext {
  static instances: VisualizationContext[] = [];
  state: AudioContextState = 'running';
  source = { connect: vi.fn(), disconnect: vi.fn() };
  analyser = {
    fftSize: 0,
    smoothingTimeConstant: 0,
    frequencyBinCount: 256,
    getByteFrequencyData: (values: Uint8Array) => values.fill(120),
    disconnect: vi.fn(),
  };
  createMediaStreamSource = vi.fn(() => this.source);
  createAnalyser = vi.fn(() => this.analyser);
  close = vi.fn(async () => { this.state = 'closed'; });
  constructor() { VisualizationContext.instances.push(this); }
}

class VisualizationAudio extends EventTarget {
  static instances: VisualizationAudio[] = [];
  static captures: { muted: boolean; readyState: string; stop: ReturnType<typeof vi.fn> }[] = [];
  static captureAvailable = true;
  src = '';
  preload = '';
  volume = 1;
  muted = false;
  paused = true;
  currentTime = 0;
  readyState = 4;
  ended = false;
  error: MediaError | null = null;
  captureStream = VisualizationAudio.captureAvailable ? vi.fn(() => {
    const track = { muted: false, readyState: 'live', stop: vi.fn() };
    VisualizationAudio.captures.push(track);
    return { getTracks: () => [track], getAudioTracks: () => [track] };
  }) : undefined;
  play = vi.fn(async () => {
    this.paused = false;
    this.dispatchEvent(new Event('play'));
    this.dispatchEvent(new Event('playing'));
  });
  pause = vi.fn(() => {
    const changed = !this.paused;
    this.paused = true;
    if (changed) this.dispatchEvent(new Event('pause'));
  });
  load = vi.fn();
  removeAttribute(name: string) { if (name === 'src') this.src = ''; }
  constructor() { super(); VisualizationAudio.instances.push(this); }
}

let controller: ShoutstreamPlayerController | undefined;
let latest: ShoutstreamPlaybackState;
let latestBars: readonly VisualizerBar[];
let motion: MotionPreference;
let visibility: DocumentVisibilityState;
let frames: Map<number, FrameRequestCallback>;
let nextFrame: number;
let restoreSession: (() => void) | undefined;

async function start() {
  controller = createShoutstreamPlayer({ meta: '' }, {
    logDiagnostics: false,
    onState: state => { latest = state; },
    onVisualization: bars => { latestBars = bars; },
  });
  await controller.play();
  return { player: controller, audio: VisualizationAudio.instances[0] };
}

function runFrame() {
  const [id, callback] = frames.entries().next().value as [number, FrameRequestCallback];
  frames.delete(id);
  callback(performance.now());
}

beforeEach(() => {
  vi.useFakeTimers();
  VisualizationAudio.instances = [];
  VisualizationAudio.captures = [];
  VisualizationAudio.captureAvailable = true;
  VisualizationContext.instances = [];
  latestBars = [];
  motion = new MotionPreference();
  visibility = 'visible';
  frames = new Map();
  nextFrame = 0;
  const originalSession = Object.getOwnPropertyDescriptor(navigator, 'audioSession');
  Object.defineProperty(navigator, 'audioSession', { configurable: true, value: undefined });
  restoreSession = () => {
    if (originalSession) Object.defineProperty(navigator, 'audioSession', originalSession);
    else delete (navigator as Navigator & { audioSession?: unknown }).audioSession;
  };
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility);
  vi.stubGlobal('Audio', VisualizationAudio);
  vi.stubGlobal('AudioContext', VisualizationContext);
  vi.stubGlobal('matchMedia', vi.fn(() => motion));
  vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
    const id = ++nextFrame;
    frames.set(id, callback);
    return id;
  }));
  vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => { frames.delete(id); }));
});

afterEach(() => {
  controller?.destroy();
  controller = undefined;
  restoreSession?.();
  restoreSession = undefined;
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('player visualization lifecycle', () => {
  it('keeps the first capture alive across native confirmation and the resolved play promise', async () => {
    const { audio } = await start();
    expect(latest.isPlaying).toBe(true);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(VisualizationContext.instances).toHaveLength(1);
    expect(VisualizationAudio.captures).toHaveLength(1);
    expect(VisualizationContext.instances[0].close).not.toHaveBeenCalled();
    expect(VisualizationAudio.captures[0].stop).not.toHaveBeenCalled();
    expect(frames.size).toBe(1);
  });

  it('does not rebuild capture or add overlapping frames for repeated playing, progress and focus events', async () => {
    const { audio } = await start();
    for (let index = 0; index < 3; index++) {
      runFrame();
      audio.currentTime += 1;
      audio.dispatchEvent(new Event('timeupdate'));
      audio.dispatchEvent(new Event('playing'));
      window.dispatchEvent(new Event('focus'));
      expect(frames.size).toBe(1);
    }
    expect(VisualizationContext.instances).toHaveLength(1);
    expect(VisualizationAudio.captures).toHaveLength(1);
    expect(VisualizationContext.instances[0].close).not.toHaveBeenCalled();
    expect(audio.load).not.toHaveBeenCalled();
    expect(audio.pause).not.toHaveBeenCalled();
  });

  it('releases hidden visualization once and creates only one replacement when the page returns', async () => {
    const { audio } = await start();
    const staleFrame = [...frames.values()][0];
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    expect(frames.size).toBe(0);
    expect(VisualizationContext.instances[0].close).toHaveBeenCalledOnce();
    expect(VisualizationAudio.captures[0].stop).toHaveBeenCalledOnce();
    expect(audio.pause).not.toHaveBeenCalled();
    visibility = 'visible';
    audio.currentTime += 2;
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
    window.dispatchEvent(new Event('focus'));
    const scheduledFrames = vi.mocked(requestAnimationFrame).mock.calls.length;
    staleFrame(performance.now());
    expect(requestAnimationFrame).toHaveBeenCalledTimes(scheduledFrames);
    expect(VisualizationContext.instances).toHaveLength(2);
    expect(VisualizationAudio.captures).toHaveLength(2);
    expect(VisualizationContext.instances[1].close).not.toHaveBeenCalled();
    expect(VisualizationAudio.captures[1].stop).not.toHaveBeenCalled();
    expect(frames.size).toBe(1);
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('honors reduced motion without repeatedly closing or recreating the same visualization', async () => {
    const { audio } = await start();
    motion.change(true);
    motion.change(true);
    expect(frames.size).toBe(0);
    expect(VisualizationContext.instances[0].close).toHaveBeenCalledOnce();
    expect(VisualizationAudio.captures[0].stop).toHaveBeenCalledOnce();
    motion.change(false);
    motion.change(false);
    expect(VisualizationContext.instances).toHaveLength(2);
    expect(VisualizationAudio.captures).toHaveLength(2);
    expect(frames.size).toBe(1);
    expect(audio.pause).not.toHaveBeenCalled();
    expect(audio.play).toHaveBeenCalledOnce();
  });

  it('cleans up once on Pause and does not allow an old frame or repeated destruction to restart visualization', async () => {
    const { player } = await start();
    const staleFrame = [...frames.values()][0];
    player.pause();
    expect(latest.isPlaying).toBe(false);
    expect(frames.size).toBe(0);
    staleFrame(performance.now());
    player.destroy();
    player.destroy();
    expect(frames.size).toBe(0);
    expect(VisualizationContext.instances).toHaveLength(1);
    expect(VisualizationContext.instances[0].close).toHaveBeenCalledOnce();
    expect(VisualizationAudio.captures[0].stop).toHaveBeenCalledOnce();
  });

  it('also keeps a single fallback animation when native media capture is unavailable', async () => {
    VisualizationAudio.captureAvailable = false;
    const { audio, player } = await start();
    for (let index = 0; index < 3; index++) {
      runFrame();
      audio.dispatchEvent(new Event('playing'));
      window.dispatchEvent(new Event('focus'));
      expect(frames.size).toBe(1);
    }
    expect(VisualizationContext.instances).toHaveLength(0);
    expect(VisualizationAudio.captures).toHaveLength(0);
    player.pause();
    expect(frames.size).toBe(0);
  });

  it.each([
    ['measured', true],
    ['fallback', false],
  ] as const)('scales %s bars immediately with volume and mute without restarting capture or animation', async (_, captureAvailable) => {
    VisualizationAudio.captureAvailable = captureAvailable;
    const { audio, player } = await start();
    runFrame();
    expect(latestBars).toHaveLength(14);
    const initialBars = latestBars.map(bar => ({ ...bar }));
    player.setVolume(1);
    const fullVolumeBars = latestBars.map(bar => ({ ...bar }));
    expect(fullVolumeBars.some(bar => bar.height > 4)).toBe(true);
    initialBars.forEach((bar, index) => {
      expect(bar.height).toBeCloseTo(4 + (fullVolumeBars[index].height - 4) * 0.8);
      expect(bar.opacity).toBeCloseTo(0.45 + (fullVolumeBars[index].opacity - 0.45) * 0.8);
    });
    const scheduledFrames = vi.mocked(requestAnimationFrame).mock.calls.length;

    const expectVolume = (volume: number) => {
      latestBars.forEach((bar, index) => {
        expect(bar.height).toBeCloseTo(4 + (fullVolumeBars[index].height - 4) * volume);
        expect(bar.opacity).toBeCloseTo(0.45 + (fullVolumeBars[index].opacity - 0.45) * volume);
      });
    };
    player.setVolume(0.25);
    expectVolume(0.25);
    player.setMuted(true);
    expectVolume(0);
    expect(audio.muted).toBe(true);
    player.setMuted(false);
    expectVolume(0.25);
    player.setVolume(0);
    expectVolume(0);
    player.setMuted(false);
    expectVolume(0);
    expect(audio.muted).toBe(true);
    player.setVolume(0.6);
    expectVolume(0.6);
    expect(audio.muted).toBe(false);

    expect(requestAnimationFrame).toHaveBeenCalledTimes(scheduledFrames);
    expect(frames.size).toBe(1);
    expect(VisualizationContext.instances).toHaveLength(captureAvailable ? 1 : 0);
    expect(VisualizationAudio.captures).toHaveLength(captureAvailable ? 1 : 0);
    if (captureAvailable) {
      expect(VisualizationContext.instances[0].close).not.toHaveBeenCalled();
      expect(VisualizationAudio.captures[0].stop).not.toHaveBeenCalled();
    }
    expect(audio.play).toHaveBeenCalledOnce();
    expect(audio.pause).not.toHaveBeenCalled();
    expect(audio.load).not.toHaveBeenCalled();
  });

  it('keeps paused, hidden and reduced-motion artwork idle when volume changes', async () => {
    const { player } = await start();
    runFrame();
    visibility = 'hidden';
    document.dispatchEvent(new Event('visibilitychange'));
    player.setVolume(0.2);
    expect(latestBars).toBe(IDLE_VISUALIZER_BARS);
    expect(frames.size).toBe(0);
    visibility = 'visible';
    document.dispatchEvent(new Event('visibilitychange'));
    runFrame();
    motion.change(true);
    player.setVolume(0.5);
    expect(latestBars).toBe(IDLE_VISUALIZER_BARS);
    expect(frames.size).toBe(0);
    motion.change(false);
    runFrame();
    player.pause();
    player.setVolume(1);
    player.setMuted(true);
    player.setMuted(false);
    expect(latestBars).toBe(IDLE_VISUALIZER_BARS);
    expect(frames.size).toBe(0);
  });
});
