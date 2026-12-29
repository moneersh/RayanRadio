<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef } from 'vue';
import { ApiError, request } from '../api';
import { CMS_TIME_ZONE_LABEL } from '../time';
import { isRadioManagerSessionError } from './radioReport';
import { formatTimestamp } from './report';
import { parseRadioSchedule, scheduleDateLabel, scheduleEventTimes, shiftScheduleDate, stationScheduleDate, validScheduleDate, type RadioScheduleReport } from './radioScheduleReport';

const emit = defineEmits<{ (event: 'auth-required'): void }>();
const now = ref(Date.now());
const today = computed(() => stationScheduleDate(now.value));
const minimum = computed(() => shiftScheduleDate(today.value, -31));
const maximum = computed(() => shiftScheduleDate(today.value, 6));
const selectedDate = ref(today.value);
const report = shallowRef<RadioScheduleReport | null>(null);
const loading = ref(false);
const failed = ref(false);
const error = ref('');
const authRequired = ref(false);
const refreshAt = ref(0);
const wait = computed(() => Math.max(0, Math.ceil((refreshAt.value - now.value) / 1000)));
const stale = computed(() => report.value !== null && (report.value.stale || failed.value || now.value - Date.parse(report.value.updatedAt) >= 120000));
const rows = computed(() => report.value?.date === selectedDate.value ? report.value.events.map(event => ({ ...event, times: scheduleEventTimes(event, selectedDate.value) })) : []);
const typeLabels = { playlist: 'Playlist', dj: 'DJ', event: 'Event' };
let mounted = false;
let active = true;
let disposed = false;
let sequence = 0;
let nextPollAt = 0;
let controller: AbortController | undefined;
let poll: number | undefined;
let clock: number | undefined;
const canRun = () => mounted && active && !disposed && document.visibilityState !== 'hidden';
function clearPoll() { if (poll !== undefined) window.clearTimeout(poll); poll = undefined; }
function schedulePoll() {
  clearPoll();
  if (canRun() && !loading.value && !authRequired.value) poll = window.setTimeout(() => { poll = undefined; void load(); }, Math.max(0, nextPollAt - Date.now()));
}
async function load(manual = false) {
  now.value = Date.now();
  if (!canRun() || loading.value || authRequired.value || manual && wait.value > 0) return;
  if (selectedDate.value < minimum.value || selectedDate.value > maximum.value) {
    selectedDate.value = today.value;
    report.value = null;
  }
  const date = selectedDate.value;
  const id = ++sequence;
  controller?.abort();
  const current = new AbortController();
  controller = current;
  loading.value = true;
  error.value = '';
  nextPollAt = now.value + 60000;
  if (manual) refreshAt.value = now.value + 15000;
  clearPoll();
  try {
    const result = parseRadioSchedule(await request<unknown>(`/api/admin/analytics/radio/schedule?date=${date}`, { method: 'GET', signal: current.signal }), date);
    if (!canRun() || id !== sequence || current.signal.aborted || selectedDate.value !== date) return;
    report.value = result;
    failed.value = false;
  } catch (value) {
    if (!canRun() || id !== sequence || current.signal.aborted || selectedDate.value !== date) return;
    failed.value = true;
    if (isRadioManagerSessionError(value)) {
      authRequired.value = true;
      report.value = null;
      error.value = 'Sign in again to view the broadcast schedule.';
      emit('auth-required');
    } else {
      error.value = 'The broadcast schedule could not be refreshed. Try again.';
      const retry = value instanceof ApiError ? value.retryAfterSeconds : undefined;
      if (retry && retry > 0 && retry <= 3600) {
        nextPollAt = Math.max(nextPollAt, Date.now() + retry * 1000);
        refreshAt.value = Math.max(refreshAt.value, nextPollAt);
      }
    }
  } finally {
    if (id === sequence) { loading.value = false; now.value = Date.now(); schedulePoll(); }
  }
}
function cancel() { sequence++; controller?.abort(); loading.value = false; clearPoll(); }
function selectDate(date: string) {
  now.value = Date.now();
  if (!validScheduleDate(date) || date < minimum.value || date > maximum.value || date === selectedDate.value) return;
  cancel();
  selectedDate.value = date;
  report.value = null;
  failed.value = false;
  error.value = '';
  refreshAt.value = 0;
  nextPollAt = 0;
  void load();
}
function changeDate(event: Event) {
  if (!(event.target instanceof HTMLInputElement)) return;
  selectDate(event.target.value);
  event.target.value = selectedDate.value;
}
function suspend() { cancel(); if (clock !== undefined) window.clearInterval(clock); clock = undefined; }
function resume() {
  if (!canRun()) return;
  now.value = Date.now();
  if (clock === undefined) clock = window.setInterval(() => { now.value = Date.now(); }, 1000);
  if (loading.value || authRequired.value) return;
  if (Date.now() >= nextPollAt) void load();
  else schedulePoll();
}
function visibilityChanged() { if (document.visibilityState === 'hidden') suspend(); else resume(); }
onMounted(() => { mounted = true; document.addEventListener('visibilitychange', visibilityChanged); resume(); });
onActivated(() => { active = true; resume(); });
onDeactivated(() => { active = false; suspend(); });
onBeforeUnmount(() => { disposed = true; mounted = false; suspend(); document.removeEventListener('visibilitychange', visibilityChanged); });
</script>

<template>
  <section
    class="radio-schedule"
    aria-labelledby="radio-schedule-title"
    :aria-busy="loading"
  >
    <div class="radio-schedule-heading">
      <div>
        <h2 id="radio-schedule-title">
          Broadcast schedule
        </h2><p>MediaCP service 332 · {{ CMS_TIME_ZONE_LABEL }} time</p>
      </div>
      <a
        href="https://broadcast.shoutstream.co.uk:2020/controller/Event/332"
        target="_blank"
        rel="noopener noreferrer"
        class="schedule-action"
      >Open MediaCP schedule</a>
    </div>
    <div class="schedule-controls">
      <button
        class="schedule-action"
        type="button"
        :disabled="selectedDate <= minimum || authRequired"
        aria-label="Previous day"
        @click="selectDate(shiftScheduleDate(selectedDate, -1))"
      >
        Previous day
      </button>
      <label for="radio-schedule-date">Schedule date<input
        id="radio-schedule-date"
        type="date"
        :value="selectedDate"
        :min="minimum"
        :max="maximum"
        :disabled="authRequired"
        @change="changeDate"
      ></label>
      <button
        class="schedule-action"
        type="button"
        :disabled="selectedDate >= maximum || authRequired"
        aria-label="Next day"
        @click="selectDate(shiftScheduleDate(selectedDate, 1))"
      >
        Next day
      </button>
      <button
        class="schedule-action"
        type="button"
        :disabled="selectedDate === today || authRequired"
        @click="selectDate(today)"
      >
        Today
      </button>
      <button
        class="schedule-action"
        type="button"
        :disabled="loading || wait > 0 || authRequired"
        @click="load(true)"
      >
        {{ loading ? 'Loading…' : 'Refresh schedule' }}
      </button>
    </div>
    <p class="schedule-limit">
      Upcoming dates are limited to the next seven days by MediaCP.
    </p>
    <h3>{{ scheduleDateLabel(selectedDate) }}</h3>
    <p
      v-if="loading"
      role="status"
    >
      Loading the selected day's schedule…
    </p>
    <p
      v-if="wait > 0"
      class="schedule-refresh-note"
    >
      Refresh available in {{ wait }}s
    </p>
    <p
      v-if="error"
      class="schedule-error"
      role="alert"
    >
      {{ error }}
    </p>
    <a
      v-if="authRequired"
      href="/api/admin/login"
      class="schedule-action"
    >Continue with Google</a>
    <p
      v-if="report && stale"
      class="schedule-stale"
      role="status"
    >
      Showing the last successful schedule for this date. Last successful update: {{ formatTimestamp(report.updatedAt) }}.
    </p>
    <p
      v-else-if="report"
      class="schedule-updated"
    >
      Schedule updated {{ formatTimestamp(report.updatedAt) }}. Refreshes every 60 seconds while open.
    </p>
    <template v-if="report && !authRequired">
      <p
        v-if="!rows.length"
        class="schedule-empty"
      >
        No scheduled events for {{ selectedDate }} in {{ CMS_TIME_ZONE_LABEL }} time.
      </p>
      <div
        v-else
        class="schedule-table-wrap"
      >
        <table class="schedule-table">
          <caption class="schedule-sr-only">
            Broadcast schedule in {{ CMS_TIME_ZONE_LABEL }} time for {{ selectedDate }}
          </caption>
          <thead>
            <tr>
              <th scope="col">
                Time
              </th><th scope="col">
                Program or playlist
              </th><th scope="col">
                Type
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="event in rows"
              :key="`${event.id}-${event.startsAt}-${event.endsAt}`"
            >
              <td class="schedule-time">
                <time :datetime="event.startsAt">{{ event.times.start }}</time> – <time :datetime="event.endsAt">{{ event.times.end }}</time><span
                  v-if="event.times.previousDay"
                  class="schedule-continuation"
                >Continued from previous day</span><span
                  v-if="event.times.nextDay"
                  class="schedule-continuation"
                >Continues next day</span>
              </td>
              <td
                class="schedule-title"
                dir="auto"
              >
                {{ event.title }}
              </td><td>{{ typeLabels[event.type] }}</td>
            </tr>
          </tbody>
        </table>
      </div>
    </template>
    <p class="schedule-note">
      Entries marked BACKUP are placeholders until matching audio is assigned.
    </p>
    <p class="schedule-note">
      This view is read-only. Scheduled entries do not confirm what is currently on air.
    </p>
  </section>
</template>

<style scoped>
.radio-schedule { margin: 28px 0; padding: 24px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; color: #34496d; min-width: 0; }
.radio-schedule-heading { display: flex; justify-content: space-between; align-items: start; gap: 18px; flex-wrap: wrap; }
.radio-schedule h2 { margin: 0; font-size: 1.125rem; line-height: 1.6; }
.radio-schedule h3 { margin: 22px 0 12px; font-size: 1rem; line-height: 1.6; }
.radio-schedule p { margin: 8px 0 0; font-size: .875rem; line-height: 1.8; }
.schedule-controls { display: flex; align-items: end; gap: 10px; flex-wrap: wrap; margin-top: 20px; }
.schedule-controls label { display: flex; flex-direction: column; gap: 5px; font-size: .875rem; font-weight: 600; }
.schedule-controls input { min-height: 44px; max-width: 100%; padding: 8px 12px; border: 1px solid #d4deed; border-radius: 8px; color: #344d80; background: #fff; font: inherit; }
.schedule-action { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 14px; border: 1px solid #d4deed; border-radius: 8px; color: #344d80; background: #fff; font-size: .875rem; font-weight: 600; text-decoration: none; }
.schedule-action:disabled { opacity: .55; cursor: not-allowed; }
.schedule-action:focus-visible, .schedule-controls input:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.schedule-limit, .schedule-updated, .schedule-note, .schedule-refresh-note { color: #75839a; }
.schedule-error { color: #97382c; }
.schedule-stale { padding: 12px; border: 1px solid #ecdec0; border-radius: 8px; background: #fffaf0; color: #805c27; }
.schedule-empty { padding: 20px 0; color: #637795; }
.schedule-table-wrap { max-width: 100%; overflow-x: auto; }
.schedule-table { width: 100%; border-collapse: collapse; font-size: .875rem; line-height: 1.7; }
.schedule-table th, .schedule-table td { padding: 12px 14px; border-bottom: 1px solid #e5ebf4; text-align: left; vertical-align: top; }
.schedule-table th { color: #75839a; font-weight: 600; background: #f7f9fd; }
.schedule-time { width: 190px; min-width: 150px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.schedule-title { min-width: 160px; overflow-wrap: anywhere; }
.schedule-continuation { display: block; color: #75839a; font-size: .8125rem; white-space: normal; }
.schedule-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 700px) { .radio-schedule { padding: 18px; } .schedule-controls { gap: 8px; } .schedule-table th, .schedule-table td { padding: 10px; } }
</style>
