<script setup lang="ts">
import { ref } from 'vue';
import { seasonalConfig } from '../seasonal.config';
import FestiveLights from './FestiveLights.vue';
import Snowfall from './Snowfall.vue';
import NewYearCountdown from './NewYearCountdown.vue';

defineProps<{ locale: 'ar' | 'en'; remainingSeconds: number; isDocumentVisible: boolean }>();
const dismissed = ref(false);
</script>

<template>
  <div
    v-if="!dismissed"
    class="seasonal-decorations"
    :class="{ 'seasonal-background': !isDocumentVisible }"
  >
    <FestiveLights v-if="seasonalConfig.festiveLights" />
    <Snowfall v-if="seasonalConfig.snowfall" />
    <aside
      class="seasonal-card"
      :class="{ 'seasonal-card-compact': !seasonalConfig.countdown }"
      :dir="locale === 'ar' ? 'rtl' : 'ltr'"
      :lang="locale"
      :aria-label="locale === 'ar' ? 'مع الريان في العام الجديد' : 'A new year with Rayan FM'"
    >
      <NewYearCountdown
        v-if="seasonalConfig.countdown"
        :locale="locale"
        :remaining-seconds="remainingSeconds"
      />
      <button
        class="seasonal-dismiss"
        type="button"
        :aria-label="locale === 'ar' ? 'إخفاء الزينة الموسمية' : 'Hide seasonal decorations'"
        :title="locale === 'ar' ? 'إخفاء الزينة الموسمية' : 'Hide seasonal decorations'"
        @click="dismissed = true"
      >
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          aria-hidden="true"
        ><path d="m6 6 12 12M6 18 18 6" /></svg>
      </button>
    </aside>
  </div>
</template>

<style scoped>
.seasonal-decorations { pointer-events: none; }
.seasonal-background :deep(.festive-bulb),
.seasonal-background :deep(.seasonal-snowflake) { animation-play-state: paused; }
.seasonal-card {
  position: fixed;
  inset-inline-end: max(20px, env(safe-area-inset-right, 0px), env(safe-area-inset-left, 0px));
  bottom: calc(var(--radio-player-height, calc(108px + env(safe-area-inset-bottom))) + 16px);
  z-index: 45;
  display: flex;
  align-items: flex-start;
  gap: 4px;
  width: 286px;
  max-width: calc(100vw - 32px);
  padding-block: 12px;
  padding-inline: 16px 6px;
  border: 1px solid #8d7890;
  border-radius: 16px;
  color: #fff;
  background: linear-gradient(125deg, #182950, #25397c);
  box-shadow: 0 6px 24px rgb(14 26 58 / 20%);
  pointer-events: none;
}
.seasonal-card :deep(.seasonal-countdown) { flex: 1; }
.seasonal-card-compact { width: auto; padding: 0; }
.seasonal-dismiss {
  display: grid;
  place-items: center;
  flex: none;
  width: 44px;
  height: 44px;
  min-width: 44px;
  min-height: 44px;
  padding: 0;
  border: 0;
  border-radius: 12px;
  color: #d9e2f6;
  background: transparent;
  cursor: pointer;
  pointer-events: auto;
}
.seasonal-dismiss:hover { color: #fff; background: rgb(255 255 255 / 10%); }
.seasonal-dismiss:focus-visible { outline: 2px solid #ffcb91; outline-offset: -3px; }
@media (max-width: 600px) {
  .seasonal-card { inset-inline-end: max(12px, env(safe-area-inset-right, 0px), env(safe-area-inset-left, 0px)); bottom: calc(var(--radio-player-height, calc(108px + env(safe-area-inset-bottom))) + 10px); width: 260px; padding-block: 9px; padding-inline: 12px 4px; }
  .seasonal-card-compact { width: auto; padding: 0; }
}
</style>
