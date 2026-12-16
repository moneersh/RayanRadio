<script setup lang="ts">
import RadioWaveform from "../../radio/components/RadioWaveform.vue";
import "../../../assets/styles/station-hero.css";
</script>

<template>
  <div
    class="news-content-wave-backdrop"
    aria-hidden="true"
  >
    <RadioWaveform
      v-for="wave in 3"
      :key="wave"
      class="news-content-wave"
      preserveAspectRatio="none"
    />
  </div>
</template>
