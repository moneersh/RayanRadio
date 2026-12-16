<script setup lang="ts">
import RadioWaveform from '../../features/radio/components/RadioWaveform.vue';

withDefaults(defineProps<{
  title: string;
  description: string;
  titleId: string;
  background?: string;
  eyebrow?: string;
}>(), {
  background: '/images/background/backgroundMic.webp',
  eyebrow: 'RAYAN FM · 90.2',
});
</script>

<template>
  <section
    class="station-hero"
    :style="{ backgroundImage: `url('${background || '/images/background/backgroundMic.webp'}')` }"
    :aria-labelledby="titleId"
  >
    <div
      class="station-hero-shade"
      aria-hidden="true"
    />
    <div class="station-hero-layout">
      <div class="station-hero-copy">
        <span class="station-hero-eyebrow">{{ eyebrow }}</span>
        <h1 :id="titleId">
          {{ title }}
        </h1>
        <p class="station-hero-description">
          {{ description }}
        </p>
        <div
          v-if="$slots.default"
          class="station-hero-actions"
        >
          <slot />
        </div>
      </div>
      <div
        class="station-hero-dial"
        dir="ltr"
        aria-hidden="true"
      >
        <span class="station-dial-label">RAYAN FM</span>
        <span class="station-dial-frequency">90.2<span>FM</span></span>
        <RadioWaveform class="station-dial-wave" />
        <div class="station-dial-scale">
          <span>88</span><span>90</span><span class="station-dial-marker">90.2</span><span>94</span><span>98</span><span>108</span>
        </div>
      </div>
    </div>
  </section>
</template>

<style src="../../assets/styles/station-hero.css"></style>
