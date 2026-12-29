<script setup lang="ts">
// Deterministic positions avoid random work on every countdown update.
const flakes = Array.from({ length: 80 }, (_, index) => ({
  left: `${(index * 37 + 3) % 100}%`,
  size: `${5 + (index * 3) % 8}px`,
  duration: `${10 + (index * 7) % 9}s`,
  delay: `${-((index * 7.13) % 18)}s`,
  drift: `${(index % 2 ? 1 : -1) * (40 + (index % 5) * 20)}px`,
}));
</script>

<template>
  <div
    class="seasonal-snow"
    aria-hidden="true"
  >
    <span
      v-for="(flake, index) in flakes"
      :key="index"
      class="seasonal-snowflake"
      :style="{
        left: flake.left,
        width: flake.size,
        height: flake.size,
        '--fall-duration': flake.duration,
        '--fall-delay': flake.delay,
        '--fall-drift': flake.drift,
      }"
    />
  </div>
</template>

<style scoped>
.seasonal-snow {
  position: fixed;
  inset: 92px 0 var(--radio-player-height, calc(108px + env(safe-area-inset-bottom)));
  z-index: 40;
  overflow: hidden;
  pointer-events: none;
}
.seasonal-snowflake {
  position: absolute;
  top: -16px;
  border-radius: 50%;
  background: #fff;
  box-shadow: 0 0 3px rgb(170 197 229 / 60%);
  opacity: 0;
  animation: seasonal-fall var(--fall-duration) linear var(--fall-delay) infinite;
}
@keyframes seasonal-fall {
  5% { opacity: 0.9; }
  90% { opacity: 0.65; }
  100% { transform: translate3d(var(--fall-drift), 100vh, 0); opacity: 0; }
}
@media (max-width: 1023px) {
  .seasonal-snow { inset-block-start: 80px; }
}
@media (max-width: 600px) {
  .seasonal-snowflake:nth-child(n + 37) { display: none; }
}
@media (max-width: 480px) {
  .seasonal-snow { inset-block-start: 76px; }
}
@media (prefers-reduced-motion: reduce) {
  .seasonal-snow { display: none; }
  .seasonal-snowflake { animation: none; }
}
</style>
