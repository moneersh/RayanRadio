<script setup lang="ts">
import { computed } from "vue";
import { radioVisualization } from "../stores/radioVisualization";
import { stationWaveformPath } from "../utils/stationWaveform";

const dialWave = computed(() => stationWaveformPath(radioVisualization.value));
</script>

<template>
  <svg
    viewBox="0 0 320 80"
    fill="none"
    stroke="currentColor"
    stroke-width="4"
    stroke-linecap="round"
    aria-hidden="true"
    dir="ltr"
    focusable="false"
  >
    <path :d="dialWave" />
  </svg>
</template>
