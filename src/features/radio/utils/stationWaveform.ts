import { STATION_DIAL_WAVE } from "../../../../shared/station-hero.mjs";
import { IDLE_VISUALIZER_BARS, type VisualizerBar } from "../services/shoutstream-player";

export function stationWaveformPath(bars: readonly VisualizerBar[]): string {
  if (bars === IDLE_VISUALIZER_BARS || !bars.length) return STATION_DIAL_WAVE;
  return Array.from({ length: 27 }, (_, index) => {
    const position = index * (bars.length - 1) / 26;
    const left = Math.floor(position);
    const fraction = position - left;
    const level = bars[left].height * (1 - fraction) + bars[Math.min(left + 1, bars.length - 1)].height * fraction;
    const height = Math.min(76, Math.max(4, level * 2.35));
    return `M${4 + index * 12} ${(40 - height / 2).toFixed(2)}v${height.toFixed(2)}`;
  }).join('');
}
