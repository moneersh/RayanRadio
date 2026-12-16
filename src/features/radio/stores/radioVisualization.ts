import { shallowRef } from 'vue';
import { IDLE_VISUALIZER_BARS, type VisualizerBar } from '../services/shoutstream-player';

export const radioVisualization = shallowRef<readonly VisualizerBar[]>(IDLE_VISUALIZER_BARS);
