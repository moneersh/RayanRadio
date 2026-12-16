import type { VisualizerBar } from './shoutstream-player';

type CapturableAudio = HTMLAudioElement & {
  captureStream?: () => MediaStream;
  mozCaptureStream?: () => MediaStream;
};

/** Observe captured audio only; never connect the analyser to the speakers. */
export function createStreamVisualizer(element: HTMLAudioElement) {
  const audio = element as CapturableAudio;
  const capture = audio.captureStream ?? audio.mozCaptureStream;
  if (!capture || !window.AudioContext) return null;
  let context: AudioContext | undefined;
  let stream: MediaStream | undefined;
  let source: MediaStreamAudioSourceNode | undefined;
  let analyser: AnalyserNode | undefined;
  const dispose = () => {
    source?.disconnect();
    analyser?.disconnect();
    stream?.getTracks().forEach(track => track.stop());
    if (context && context.state !== 'closed') void context.close().catch(() => {});
  };
  try {
    stream = capture.call(audio);
    if (!stream.getAudioTracks().length) { dispose(); return null; }
    context = new window.AudioContext();
    source = context.createMediaStreamSource(stream);
    analyser = context.createAnalyser();
    analyser.fftSize = 512;
    analyser.smoothingTimeConstant = 0.75;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.frequencyBinCount);
    if (context.state === 'suspended') void context.resume().catch(() => {});
    return {
      read(count: number): VisualizerBar[] | null {
        if (context?.state !== 'running' || !stream?.getAudioTracks().some(track => !track.muted && track.readyState === 'live') || !analyser) return null;
        try {
          analyser.getByteFrequencyData(samples);
          return frequencyBars(samples, count);
        } catch { return null; }
      },
      dispose,
    };
  } catch {
    dispose();
    return null;
  }
}

export function frequencyBars(samples: Uint8Array, count: number): VisualizerBar[] {
  return Array.from({ length: count }, (_, index) => {
    // Logarithmic bands give speech and music's lower frequencies more space.
    const start = Math.floor(Math.pow(samples.length, index / count)) - 1;
    const end = Math.max(start + 1, Math.floor(Math.pow(samples.length, (index + 1) / count)) - 1);
    let peak = 0;
    for (let bin = start; bin < end; bin++) peak = Math.max(peak, samples[bin] ?? 0);
    const level = peak / 255;
    return { height: 4 + level * 28, opacity: 0.45 + level * 0.5 };
  });
}
