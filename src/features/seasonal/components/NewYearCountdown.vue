<script setup lang="ts">
import { computed } from 'vue';
import { seasonalConfig } from '../seasonal.config';

const props = defineProps<{ locale: 'ar' | 'en'; remainingSeconds: number }>();
const copy = computed(() => props.locale === 'ar' ? {
  welcoming: 'نستقبل', timeZone: 'بتوقيت السويداء', countdown: 'العد التنازلي للعام الجديد',
  days: 'يوم', hours: 'ساعة', minutes: 'دقيقة', seconds: 'ثانية',
} : {
  welcoming: 'Welcoming', timeZone: 'As-Suwayda time', countdown: 'New Year countdown',
  days: 'Days', hours: 'Hours', minutes: 'Mins', seconds: 'Secs',
});
const numberFormat = computed(() => new Intl.NumberFormat(props.locale, { useGrouping: false, minimumIntegerDigits: 2 }));
const year = computed(() => new Intl.DateTimeFormat(props.locale, {
  year: 'numeric', timeZone: seasonalConfig.timeZone,
}).format(new Date(seasonalConfig.end)));
const units = computed(() => {
  const seconds = Math.max(0, Math.ceil(props.remainingSeconds));
  return [
    { label: copy.value.days, value: Math.floor(seconds / 86400) },
    { label: copy.value.hours, value: Math.floor(seconds / 3600) % 24 },
    { label: copy.value.minutes, value: Math.floor(seconds / 60) % 60 },
    { label: copy.value.seconds, value: seconds % 60 },
  ];
});
</script>

<template>
  <div
    class="seasonal-countdown"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    :lang="locale"
  >
    <p class="countdown-heading">
      <span>{{ copy.welcoming }} <b>{{ year }}</b></span>
      <span class="countdown-zone">{{ copy.timeZone }}</span>
    </p>
    <div
      class="countdown-units"
      role="timer"
      aria-live="off"
      :aria-label="`${copy.countdown} · ${year} · ${copy.timeZone}`"
    >
      <span
        v-for="unit in units"
        :key="unit.label"
        class="countdown-unit"
      >
        <span class="countdown-value">{{ numberFormat.format(unit.value) }}</span>
        <span class="countdown-label">{{ unit.label }}</span>
      </span>
    </div>
  </div>
</template>

<style scoped>
.seasonal-countdown { min-width: 0; }
.countdown-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 2px 10px;
  margin: 0 0 8px;
  font-size: 12px;
  line-height: 1.6;
}
.countdown-heading b { color: #ffcb91; font-size: 15px; }
.countdown-zone { color: #d9e2f6; font-size: 9px; white-space: nowrap; }
.countdown-units { display: grid; grid-template-columns: repeat(4, minmax(36px, 1fr)); gap: 8px; }
.countdown-unit { display: grid; justify-items: center; gap: 1px; }
.countdown-value { color: #fff; font-size: 22px; font-weight: 700; font-variant-numeric: tabular-nums; line-height: 1.2; }
.countdown-label { color: #d9e2f6; font-size: 9px; line-height: 1.5; }
@media (max-width: 600px) {
  .countdown-heading { margin-bottom: 5px; }
  .countdown-value { font-size: 19px; }
}
</style>
