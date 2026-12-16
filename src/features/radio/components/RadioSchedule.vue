<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { radioConfig } from "../config/radio";
import { useRadioRefresh } from "../composables/useRadioRefresh";
import {
  parseRadioSchedule,
  scheduleDateKey,
  scheduleQueryDays,
  type RadioScheduleEvent,
  type ScheduleRange,
} from "../utils/radio-schedule";

const props = defineProps<{ range: ScheduleRange }>();
const emit = defineEmits<{ load: []; error: [] }>();
const { t, locale } = useI18n();
const events = ref<RadioScheduleEvent[]>([]);
const queriedDays = ref<{ key: string; available: boolean }[]>([]);
const loading = ref(true);
const failed = ref(false);
let controller: AbortController | null = null;
let active = true;

const days = computed(() => {
  const grouped = new Map<string, RadioScheduleEvent[]>();
  for (const event of events.value) {
    const key = scheduleDateKey(event.start);
    if (!key) continue;
    const group = grouped.get(key) || [];
    group.push(event);
    grouped.set(key, group);
  }
  const dates = props.range === "week"
    ? queriedDays.value
    : [...grouped.keys()].map(key => ({ key, available: true }));
  return dates.map(day => ({
    ...day,
    label: new Intl.DateTimeFormat(locale.value, {
      timeZone: "Asia/Damascus",
      weekday: "long",
      day: "numeric",
      month: "short",
    }).format(new Date(`${day.key}T12:00:00Z`)),
    events: grouped.get(day.key) || [],
  }));
});

const timeRange = (event: RadioScheduleEvent) => {
  const options: Intl.DateTimeFormatOptions = {
    timeZone: "Asia/Damascus",
    hour: "2-digit",
    minute: "2-digit",
  };
  const start = new Intl.DateTimeFormat(locale.value, options).format(new Date(event.start));
  const end = new Intl.DateTimeFormat(locale.value, options).format(new Date(event.end));
  return `${start} – ${end}`;
};

const load = async (background = false) => {
  controller?.abort();
  controller = new AbortController();
  const requestController = controller;
  if (!background) {
    loading.value = true;
    failed.value = false;
  }
  const timeout = setTimeout(() => requestController.abort(), 10000);
  try {
    const ranges = scheduleQueryDays(props.range);
    const results = await Promise.all(ranges.map(async range => {
      try {
        const url = new URL(radioConfig.scheduleEventsUrl, window.location.origin);
        url.searchParams.set("start", range.start);
        url.searchParams.set("end", range.end);
        const response = await fetch(url, {
          method: "GET",
          credentials: "omit",
          cache: "no-store",
          headers: { Accept: "application/json" },
          signal: requestController.signal,
        });
        if (!response.ok) throw new Error("Schedule unavailable");
        const text = await response.text();
        if (text.length > 262144) throw new Error("Schedule response is too large");
        return {
          ok: true,
          events: parseRadioSchedule(JSON.parse(text)).filter(event =>
            scheduleDateKey(event.start) >= range.start && scheduleDateKey(event.start) < range.end,
          ),
        };
      } catch {
        return { ok: false, events: [] };
      }
    }));
    if (!results.some(result => result.ok)) throw new Error("Schedule unavailable");
    const parsed = results.flatMap(result => result.events)
      .sort((left, right) => Date.parse(left.start) - Date.parse(right.start));
    if (!active || requestController !== controller) return;
    events.value = parsed;
    queriedDays.value = ranges.map((range, index) => ({ key: range.start, available: results[index].ok }));
    loading.value = false;
    failed.value = false;
    emit("load");
  } catch {
    if (!active || requestController !== controller) return;
    events.value = [];
    loading.value = false;
    failed.value = true;
    emit("error");
  } finally {
    clearTimeout(timeout);
  }
};

watch(() => props.range, () => { void load(); }, { immediate: true });
useRadioRefresh(() => load(true));

onUnmounted(() => {
  active = false;
  controller?.abort();
});
</script>

<template>
  <div class="radio-schedule">
    <p
      v-if="loading"
      class="radio-schedule-message"
      role="status"
    >
      {{ t("radio.loadingSchedule") }}
    </p>
    <p
      v-else-if="failed"
      class="radio-schedule-message"
      role="alert"
    >
      {{ t("radio.scheduleUnavailable") }}
    </p>
    <p
      v-else-if="!days.length"
      class="radio-schedule-message"
      role="status"
    >
      {{ t("radio.scheduleEmpty") }}
    </p>
    <div
      v-else-if="props.range === 'today'"
      class="radio-schedule-days"
    >
      <section
        v-for="day in days"
        :key="day.key"
        class="radio-schedule-day"
      >
        <h3>{{ day.label }}</h3>
        <article
          v-for="event in day.events"
          :key="event.id"
          class="radio-schedule-event"
        >
          <time
            :datetime="event.start"
            dir="ltr"
          >
            {{ timeRange(event) }}
          </time>
          <h4 dir="auto">
            {{ event.title }}
          </h4>
        </article>
      </section>
    </div>
    <div
      v-else
      class="radio-schedule-table-wrap"
      role="region"
      :aria-label="t('radio.weeklySchedule')"
      tabindex="0"
    >
      <table class="radio-schedule-table">
        <caption class="sr-only">
          {{ t("radio.weeklySchedule") }}
        </caption>
        <thead>
          <tr>
            <th
              v-for="day in days"
              :key="day.key"
              scope="col"
            >
              <time :datetime="day.key">{{ day.label }}</time>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td
              v-for="day in days"
              :key="day.key"
            >
              <article
                v-for="event in day.events"
                :key="event.id"
                class="radio-schedule-event"
              >
                <time
                  :datetime="event.start"
                  dir="ltr"
                >
                  {{ timeRange(event) }}
                </time>
                <h4 dir="auto">
                  {{ event.title }}
                </h4>
              </article>
              <p
                v-if="!day.events.length"
                class="radio-schedule-day-empty"
              >
                {{ t(day.available ? "radio.scheduleEmpty" : "radio.scheduleUnavailable") }}
              </p>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </div>
</template>

<style scoped>
.radio-schedule-message { display: grid; min-height: 260px; place-items: center; margin: 0; padding: 24px; border: 1px solid #dce4f2; border-radius: 16px; background: #fff; color: #526485; font-size: 15px; font-weight: 700; text-align: center; }
.radio-schedule-days { display: grid; gap: 18px; }
.radio-schedule-day { padding: 20px; border: 1px solid #dce4f2; border-radius: 18px; background: #fff; box-shadow: 0 10px 28px rgb(37 57 124 / 6%); }
.radio-schedule-day h3 { margin: 0 0 14px; color: #25397c; font-size: 16px; font-weight: 800; }
.radio-schedule-event { display: grid; grid-template-columns: 132px minmax(0, 1fr); align-items: start; gap: 14px; padding: 14px 0; border-top: 1px solid #edf1f8; }
.radio-schedule-event:first-of-type { border-top: 0; }
.radio-schedule-event time { color: #a8480d; font-size: 12px; font-weight: 800; line-height: 1.7; }
.radio-schedule-event h4 { margin: 0; color: #25397c; font-size: 14px; font-weight: 700; line-height: 1.7; overflow-wrap: anywhere; }
.radio-schedule-table-wrap { overflow-x: auto; border: 1px solid #dce4f2; border-radius: 18px; background: #fff; box-shadow: 0 10px 28px rgb(37 57 124 / 6%); }
.radio-schedule-table-wrap:focus-visible { outline: 2px solid #f57e20; outline-offset: 3px; }
.radio-schedule-table { width: 100%; min-width: 1120px; table-layout: fixed; border-collapse: collapse; color: #25397c; }
.radio-schedule-table th, .radio-schedule-table td { padding: 16px 12px; border-top: 1px solid #edf1f8; border-inline-start: 1px solid #edf1f8; text-align: start; vertical-align: top; }
.radio-schedule-table th:first-child, .radio-schedule-table td:first-child { border-inline-start: 0; }
.radio-schedule-table thead th { border-top: 0; color: #25397c; background: #f5f7fc; font-size: 13px; font-weight: 800; line-height: 1.7; }
.radio-schedule-table .radio-schedule-event { grid-template-columns: minmax(0, 1fr); gap: 5px; }
.radio-schedule-table .radio-schedule-event:first-child { padding-top: 0; }
.radio-schedule-day-empty { margin: 0; color: #526485; font-size: 12px; line-height: 1.7; }
.sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; border: 0; }
@media (max-width: 639px) {
  .radio-schedule-event { grid-template-columns: minmax(0, 1fr); gap: 5px; }
}
</style>
