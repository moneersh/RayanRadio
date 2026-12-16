import { afterEach, describe, expect, it, vi } from 'vitest';
import { createStreamVisualizer, frequencyBars } from '../../src/features/radio/services/stream-visualizer';

afterEach(() => { vi.unstubAllGlobals(); });

describe('non-invasive stream visualization', () => {
  it('uses measured frequency levels and handles silence', () => {
    expect(frequencyBars(new Uint8Array(256), 14).every(bar => bar.height === 4)).toBe(true);
    expect(frequencyBars(new Uint8Array(256).fill(255), 14).every(bar => bar.height === 32)).toBe(true);
  });

  it('falls back without creating an audio context if media capture is unsupported', () => {
    const createContext = vi.fn();
    vi.stubGlobal('AudioContext', createContext);
    expect(createStreamVisualizer({} as HTMLAudioElement)).toBeNull();
    expect(createContext).not.toHaveBeenCalled();
  });

  it('samples the captured stream without connecting to native playback and cleans up', () => {
    const track = { muted: false, readyState: 'live', stop: vi.fn() };
    const stream = { getTracks: () => [track], getAudioTracks: () => [track] };
    const analyser = {
      frequencyBinCount: 256, disconnect: vi.fn(),
      getByteFrequencyData: (values: Uint8Array) => values.fill(200),
    };
    const source = { connect: vi.fn(), disconnect: vi.fn() };
    const close = vi.fn().mockResolvedValue(undefined);
    const createMediaElementSource = vi.fn();
    const context = { state: 'running', createMediaStreamSource: vi.fn(() => source),
      createMediaElementSource, createAnalyser: () => analyser, close };
    vi.stubGlobal('AudioContext', function () { return context; });
    const audio = { captureStream: () => stream, pause: vi.fn(), play: vi.fn() };
    const viz = createStreamVisualizer(audio as unknown as HTMLAudioElement)!;
    expect(viz.read(14)?.every(bar => bar.height > 4)).toBe(true);
    expect(source.connect).toHaveBeenCalledOnce();
    expect(source.connect).toHaveBeenCalledWith(analyser);
    expect(createMediaElementSource).not.toHaveBeenCalled();
    track.muted = true;
    expect(viz.read(14)).toBeNull();
    viz.dispose();
    expect(track.stop).toHaveBeenCalledOnce();
    expect(close).toHaveBeenCalledOnce();
    expect(audio.pause).not.toHaveBeenCalled();
    expect(audio.play).not.toHaveBeenCalled();
  });
});
