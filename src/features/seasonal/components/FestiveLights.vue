<template>
  <div
    class="festive-lights"
    aria-hidden="true"
  >
    <span
      v-for="bulb in 30"
      :key="bulb"
      class="festive-bulb"
      :style="{ '--bulb-delay': `${(bulb % 5) * -0.8}s` }"
    />
  </div>
</template>

<style scoped>
.festive-lights {
  position: fixed;
  inset: 0 0 auto;
  z-index: 51;
  display: flex;
  justify-content: space-around;
  height: 24px;
  overflow: hidden;
  border-top: 1px solid #e9c381;
  pointer-events: none;
}
.festive-bulb {
  --bulb-color: #ffda8d;
  position: relative;
  flex: none;
  width: 5px;
  height: 8px;
  margin-top: 6px;
  border-radius: 40% 40% 50% 50%;
  color: var(--bulb-color);
  background: currentColor;
  box-shadow: 0 0 7px 2px currentColor;
  opacity: 0.8;
  animation: seasonal-glow 4s ease-in-out var(--bulb-delay) infinite alternate;
}
.festive-bulb::before {
  position: absolute;
  inset: -6px 2px auto;
  height: 6px;
  background: #d6b984;
  content: "";
}
.festive-bulb:nth-child(3n) { --bulb-color: #ffa967; margin-top: 10px; }
.festive-bulb:nth-child(3n + 1) { --bulb-color: #c8e5ff; }
@keyframes seasonal-glow {
  to { opacity: 0.45; }
}
@media (max-width: 600px) {
  .festive-bulb:nth-child(n + 17) { display: none; }
}
@media (prefers-reduced-motion: reduce) {
  .festive-bulb { animation: none; }
}
</style>
