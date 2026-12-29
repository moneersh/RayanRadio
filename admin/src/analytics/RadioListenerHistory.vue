<script setup lang="ts">
import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  shallowRef,
} from "vue";
import { ApiError, request } from "../api";
import { CMS_TIME_ZONE, CMS_TIME_ZONE_LABEL } from "../time";
import { formatCount, formatTimestamp } from "./report";
import { isRadioManagerSessionError } from "./radioReport";
import {
  parseRadioHistory,
  type RadioHistoryDays,
  type RadioHistoryPoint,
  type RadioHistoryReport,
} from "./radioHistoryReport";

const emit = defineEmits<{ (event: "auth-required"): void }>();
const days = ref<RadioHistoryDays>(7);
const ranges: { days: RadioHistoryDays; label: string }[] = [
  { days: 1, label: "24 hours" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];
const report = shallowRef<RadioHistoryReport | null>(null);
const loading = ref(false);
const failure = ref(false);
const authRequired = ref(false);
const selectedIndex = ref<number | null>(null);
const tableOpen = ref(false);
const now = ref(Date.now());
const refreshAt = ref(0);
const saved = new Map<RadioHistoryDays, RadioHistoryReport>();
let mounted = false,
  active = true,
  disposed = false,
  sequence = 0,
  nextPollAt = 0;
let controller: AbortController | undefined;
let poll: number | undefined;
let clock: number | undefined;
const canRun = () =>
  mounted && active && !disposed && document.visibilityState !== "hidden";
const wait = computed(() =>
  Math.max(0, Math.ceil((refreshAt.value - now.value) / 1000)),
);
const readings = computed(
  () => report.value?.points.filter((point) => point.sampleCount > 0) || [],
);
const selected = computed(
  () => readings.value[selectedIndex.value ?? readings.value.length - 1],
);
const latest = computed(() => readings.value.at(-1));
const highestPeak = computed(() => {
  const values = readings.value.flatMap((point) =>
    point.peakListeners === null ? [] : [point.peakListeners],
  );
  return values.length ? Math.max(...values) : null;
});
const width = 1000,
  height = 300,
  left = 64,
  right = 24,
  top = 22,
  bottom = 42;
const graphWidth = width - left - right,
  graphHeight = height - top - bottom;
const maximum = computed(() => {
  const raw = Math.max(
    1,
    ...readings.value.flatMap((point) => [
      point.currentListeners ?? 0,
      point.peakListeners ?? 0,
    ]),
  );
  const step = Math.max(1, 10 ** Math.floor(Math.log10(raw / 4)));
  return Math.ceil(raw / (step * 4)) * step * 4;
});
const ticks = computed(() =>
  [0, 1, 2, 3, 4].map((index) => (maximum.value * index) / 4),
);
const x = (at: string) =>
  left +
  (graphWidth * (Date.parse(at) - Date.parse(report.value!.from))) /
    Math.max(1, Date.parse(report.value!.to) - Date.parse(report.value!.from));
const y = (value: number) => top + graphHeight * (1 - value / maximum.value);
function segments(key: "currentListeners" | "peakListeners") {
  const paths: string[] = [];
  let current = "",
    previous = 0;
  for (const point of report.value?.points || []) {
    const value = point[key],
      at = Date.parse(point.at);
    if (
      value === null ||
      (previous && at - previous > report.value!.bucketMinutes * 60000 * 1.5)
    ) {
      if (current) paths.push(current);
      current = "";
    }
    if (value !== null)
      current += `${current ? "L" : "M"}${x(point.at).toFixed(2)},${y(value).toFixed(2)} `;
    previous = at;
  }
  if (current) paths.push(current);
  return paths;
}
const currentPaths = computed(() => segments("currentListeners"));
const peakPaths = computed(() => segments("peakListeners"));
function isolatedPoints(key: "currentListeners" | "peakListeners") {
  const points = report.value?.points || [];
  const connected = (point: RadioHistoryPoint | undefined, at: string) =>
    point?.[key] != null &&
    Math.abs(Date.parse(point.at) - Date.parse(at)) <=
      report.value!.bucketMinutes * 60000 * 1.5;
  return points.filter(
    (point, index) =>
      point[key] !== null &&
      !connected(points[index - 1], point.at) &&
      !connected(points[index + 1], point.at),
  );
}
const currentDots = computed(() => isolatedPoints("currentListeners"));
const peakDots = computed(() => isolatedPoints("peakListeners"));
const axisCount = (value: number) =>
  new Intl.NumberFormat("en", {
    notation: "compact",
    maximumFractionDigits: 1,
  }).format(value);
const dateLabel = (at: string, includeTime = false) =>
  new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    ...(includeTime ? { hour: "numeric", minute: "2-digit" } : {}),
    timeZone: CMS_TIME_ZONE,
  }).format(new Date(at));
function inspectPoint(event: globalThis.PointerEvent) {
  if (!report.value || !readings.value.length) return;
  const bounds = (
    event.currentTarget as globalThis.SVGSVGElement
  ).getBoundingClientRect();
  if (!bounds.width) return;
  const position = ((event.clientX - bounds.left) * width) / bounds.width;
  let closest = 0;
  for (let index = 1; index < readings.value.length; index++)
    if (
      Math.abs(x(readings.value[index].at) - position) <
      Math.abs(x(readings.value[closest].at) - position)
    )
      closest = index;
  selectedIndex.value = closest;
}
function clearPoll() {
  if (poll !== undefined) window.clearTimeout(poll);
  poll = undefined;
}
function schedule() {
  clearPoll();
  if (canRun() && !loading.value && !authRequired.value)
    poll = window.setTimeout(
      () => {
        poll = undefined;
        void load();
      },
      Math.max(0, nextPollAt - Date.now()),
    );
}
async function load(manual = false) {
  now.value = Date.now();
  if (
    !canRun() ||
    loading.value ||
    authRequired.value ||
    (manual && wait.value > 0)
  )
    return;
  const id = ++sequence,
    requestedDays = days.value,
    current = new AbortController();
  controller?.abort();
  controller = current;
  loading.value = true;
  failure.value = false;
  nextPollAt = now.value + 60000;
  if (manual) refreshAt.value = now.value + 30000;
  clearPoll();
  try {
    const parsed = parseRadioHistory(
      await request<unknown>(
        `/api/admin/analytics/radio/history?days=${requestedDays}`,
        { signal: current.signal },
      ),
      requestedDays,
    );
    if (
      !canRun() ||
      id !== sequence ||
      current.signal.aborted ||
      requestedDays !== days.value
    )
      return;
    saved.set(requestedDays, parsed);
    report.value = parsed;
    selectedIndex.value = null;
  } catch (error) {
    if (
      !canRun() ||
      id !== sequence ||
      current.signal.aborted ||
      requestedDays !== days.value
    )
      return;
    failure.value = true;
    if (isRadioManagerSessionError(error)) {
      authRequired.value = true;
      report.value = null;
      saved.clear();
      emit("auth-required");
    }
    const retry =
      error instanceof ApiError ? error.retryAfterSeconds : undefined;
    if (retry) {
      refreshAt.value = Math.max(refreshAt.value, Date.now() + retry * 1000);
      nextPollAt = Math.max(nextPollAt, refreshAt.value);
    }
  } finally {
    if (id === sequence) {
      loading.value = false;
      now.value = Date.now();
      schedule();
    }
  }
}
function changeRange(value: RadioHistoryDays) {
  if (days.value === value || authRequired.value) return;
  sequence++;
  controller?.abort();
  loading.value = false;
  days.value = value;
  report.value = saved.get(value) || null;
  selectedIndex.value = null;
  failure.value = false;
  nextPollAt = 0;
  refreshAt.value = 0;
  clearPoll();
  void load();
}
function suspend() {
  clearPoll();
  if (clock !== undefined) window.clearInterval(clock);
  clock = undefined;
  sequence++;
  controller?.abort();
  loading.value = false;
}
function resume() {
  if (!canRun()) return;
  now.value = Date.now();
  if (clock === undefined)
    clock = window.setInterval(() => {
      now.value = Date.now();
    }, 1000);
  if (loading.value || authRequired.value) return;
  if (Date.now() >= nextPollAt) void load();
  else schedule();
}
function visibilityChanged() {
  if (document.visibilityState === "hidden") suspend();
  else resume();
}
onMounted(() => {
  mounted = true;
  document.addEventListener("visibilitychange", visibilityChanged);
  resume();
});
onActivated(() => {
  active = true;
  resume();
});
onDeactivated(() => {
  active = false;
  suspend();
});
onBeforeUnmount(() => {
  disposed = true;
  mounted = false;
  suspend();
  document.removeEventListener("visibilitychange", visibilityChanged);
});
</script>

<template>
  <section
    class="listener-history"
    aria-labelledby="listener-history-title"
    :aria-busy="loading"
  >
    <header class="history-heading">
      <div>
        <p class="history-eyebrow">
          AUDIENCE OVER TIME
        </p>
        <h2 id="listener-history-title">
          Listener history
        </h2>
        <p class="history-description">
          Current and peak audience, saved for the last three months.
        </p>
      </div>
      <button
        class="history-refresh"
        type="button"
        :disabled="loading || wait > 0 || authRequired"
        @click="load(true)"
      >
        {{
          loading
            ? "Updating…"
            : wait > 0
              ? `Refresh in ${wait}s`
              : "Refresh history"
        }}
      </button>
    </header>
    <div class="history-toolbar">
      <div
        class="history-ranges"
        role="group"
        aria-label="Listener history period"
      >
        <button
          v-for="range in ranges"
          :key="range.days"
          type="button"
          :aria-pressed="days === range.days"
          :disabled="authRequired"
          @click="changeRange(range.days)"
        >
          {{ range.label }}
        </button>
      </div>
      <span class="history-estimate">Actual stream listeners</span>
    </div>
    <div
      v-if="failure"
      class="history-notice"
      role="alert"
    >
      <template v-if="authRequired">
        Sign in again to view listener history.
        <a href="/api/admin/login">Continue with Google</a>
      </template>
      <template v-else>
        {{
          report
            ? "History could not be refreshed. The last saved report is shown."
            : "Listener history is unavailable. Please try again."
        }}
        <button
          type="button"
          :disabled="loading || wait > 0"
          @click="load(true)"
        >
          Try again
        </button>
      </template>
    </div>
    <p
      v-if="loading && !report"
      class="history-loading"
      role="status"
    >
      Loading listener history…
    </p>
    <div
      v-if="report && !readings.length"
      class="history-empty"
      role="status"
    >
      <span aria-hidden="true">↗</span>
      <h3>Your listener history starts here</h3>
      <p>
        New readings are saved every 15 minutes. The graph will build as
        readings arrive; earlier audience figures are not available.
      </p>
    </div>
    <template v-if="report && readings.length">
      <div class="history-summary">
        <div>
          <span>Latest recorded current</span><strong data-history-current>{{
            formatCount(latest?.currentListeners)
          }}</strong>
        </div>
        <div>
          <span>Highest reported peak</span><strong data-history-peak>{{ formatCount(highestPeak) }}</strong>
        </div>
        <div class="history-summary-period">
          <span>Saved snapshots</span><strong data-history-samples>{{
            formatCount(report.sampleCount)
          }}</strong>
        </div>
      </div>
      <div class="history-legend">
        <span><i class="history-current-key" />Current listeners</span><span><i class="history-peak-key" />Reported peak listeners</span>
      </div>
      <div class="history-chart-wrap">
        <svg
          class="history-chart"
          viewBox="0 0 1000 300"
          role="img"
          aria-labelledby="history-chart-title history-chart-description"
          @pointermove="inspectPoint"
          @pointerleave="selectedIndex = null"
        >
          <title id="history-chart-title">
            Current and peak listeners over {{ days }}
            {{ days === 1 ? "day" : "days" }}
          </title>
          <desc id="history-chart-description">
            Recorded stream connections. Missing readings leave gaps. Use the
            history slider or recorded values table to inspect exact figures.
            All times are {{ CMS_TIME_ZONE_LABEL }} time.
          </desc>
          <g
            class="history-grid"
            aria-hidden="true"
          >
            <g
              v-for="tick in ticks"
              :key="tick"
            >
              <line
                :x1="left"
                :x2="width - right"
                :y1="top + graphHeight * (1 - tick / maximum)"
                :y2="top + graphHeight * (1 - tick / maximum)"
              />
              <text
                :x="left - 12"
                :y="top + graphHeight * (1 - tick / maximum) + 4"
                text-anchor="end"
              >
                {{ axisCount(tick) }}
              </text>
            </g>
          </g>
          <g aria-hidden="true">
            <path
              v-for="(segment, index) in currentPaths"
              :key="`current-${index}`"
              :d="segment"
              class="history-line history-current"
              data-series="current"
            />
            <path
              v-for="(segment, index) in peakPaths"
              :key="`peak-${index}`"
              :d="segment"
              class="history-line history-peak"
              data-series="peak"
            />
            <circle
              v-for="point in currentDots"
              :key="`current-dot-${point.at}`"
              :cx="x(point.at)"
              :cy="y(point.currentListeners!)"
              r="2.7"
              class="history-current-dot"
            />
            <circle
              v-for="point in peakDots"
              :key="`peak-dot-${point.at}`"
              :cx="x(point.at)"
              :cy="y(point.peakListeners!)"
              r="2.7"
              class="history-peak-dot"
            />
          </g>
          <g
            v-if="selected"
            class="history-selected"
            aria-hidden="true"
          >
            <line
              :x1="x(selected.at)"
              :x2="x(selected.at)"
              :y1="top"
              :y2="height - bottom"
            />
            <circle
              v-if="selected.currentListeners !== null"
              :cx="x(selected.at)"
              :cy="y(selected.currentListeners)"
              r="4.5"
              class="history-current-dot"
            />
            <circle
              v-if="selected.peakListeners !== null"
              :cx="x(selected.at)"
              :cy="y(selected.peakListeners)"
              r="4.5"
              class="history-peak-dot"
            />
          </g>
          <g
            class="history-axis"
            aria-hidden="true"
          >
            <text
              :x="left"
              :y="height - 12"
            >
              {{ dateLabel(report.from, days === 1) }}
            </text>
            <text
              :x="width - right"
              :y="height - 12"
              text-anchor="end"
            >
              {{ dateLabel(report.to, days === 1) }}
            </text>
          </g>
        </svg>
      </div>
      <div
        v-if="selected"
        class="history-reading"
        aria-live="polite"
      >
        <time :datetime="selected.at">{{ formatTimestamp(selected.at) }}</time><span>Current
          <strong data-history-selected-current>{{
            formatCount(selected.currentListeners)
          }}</strong></span><span>Peak
          <strong data-history-selected-peak>{{
            formatCount(selected.peakListeners)
          }}</strong></span>
      </div>
      <label
        v-if="readings.length > 1"
        class="history-slider"
      >Explore saved readings<input
        type="range"
        min="0"
        :max="readings.length - 1"
        :value="selectedIndex ?? readings.length - 1"
        :aria-valuetext="
          selected
            ? `${formatTimestamp(selected.at)}; current ${formatCount(selected.currentListeners)}; peak ${formatCount(selected.peakListeners)}`
            : 'No reading selected'
        "
        @input="
          selectedIndex = Number(($event.target as HTMLInputElement).value)
        "
      ></label>
      <p class="history-note">
        {{
          report.bucketMinutes === 60
            ? "Hourly averages of current listeners and the highest reported peak in each hour."
            : "Snapshots saved every 15 minutes."
        }}
        Gaps mean no reading was recorded. All times are {{ CMS_TIME_ZONE_LABEL }} time.
      </p>
      <details
        class="history-values"
        @toggle="tableOpen = ($event.target as HTMLDetailsElement).open"
      >
        <summary>View recorded values</summary>
        <div
          v-if="tableOpen"
          class="history-table-scroll"
        >
          <table>
            <caption class="visually-hidden">
              Saved listener measurements
            </caption>
            <thead>
              <tr>
                <th scope="col">
                  Time ({{ CMS_TIME_ZONE_LABEL }})
                </th>
                <th scope="col">
                  Current
                </th>
                <th scope="col">
                  Peak
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="point in readings"
                :key="point.at"
              >
                <th scope="row">
                  {{ formatTimestamp(point.at) }}
                </th>
                <td>{{ formatCount(point.currentListeners) }}</td>
                <td>{{ formatCount(point.peakListeners) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </template>
    <p
      v-if="report"
      class="history-updated"
    >
      History checked
      <time :datetime="report.fetchedAt">{{
        formatTimestamp(report.fetchedAt)
      }}</time>
      · Retained for 90 days
    </p>
  </section>
</template>

<style scoped>
.listener-history {
  min-width: 0;
  margin-top: 30px;
  padding: 26px 28px;
  border: 1px solid #dce5f1;
  border-radius: 14px;
  background: #fff;
  box-shadow: 0 4px 18px #28385204;
  color: #283852;
}
.history-heading {
  display: flex;
  align-items: start;
  justify-content: space-between;
  gap: 20px;
}
.history-eyebrow {
  margin: 0;
  color: #8290a5;
  font-size: 0.7rem;
  font-weight: 750;
  letter-spacing: 0.13em;
}
.history-heading h2 {
  margin: 5px 0 8px;
  font-size: 1.35rem;
  letter-spacing: -0.025em;
}
.history-description {
  margin: 0;
  color: #71819a;
  font-size: 0.875rem;
  line-height: 1.7;
}
.history-refresh,
.history-notice button {
  min-height: 42px;
  padding: 9px 13px;
  border: 1px solid #d3deed;
  border-radius: 8px;
  background: #fff;
  color: #344d80;
  font: inherit;
  font-size: 0.8125rem;
  white-space: nowrap;
}
.history-refresh:disabled,
.history-ranges button:disabled,
.history-notice button:disabled {
  opacity: 0.55;
  cursor: not-allowed;
}
.history-refresh:focus-visible,
.history-ranges button:focus-visible,
.history-notice button:focus-visible,
.history-values summary:focus-visible {
  outline: 3px solid #f57e20;
  outline-offset: 3px;
}
.history-toolbar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px;
  margin-top: 24px;
}
.history-ranges {
  display: flex;
  gap: 3px;
  padding: 4px;
  border-radius: 9px;
  background: #f0f4fa;
}
.history-ranges button {
  min-height: 38px;
  padding: 8px 15px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: #6d7e98;
  font: inherit;
  font-size: 0.8125rem;
  font-weight: 650;
}
.history-ranges button[aria-pressed="true"] {
  background: #fff;
  color: #25397c;
  box-shadow: 0 1px 5px #28385212;
}
.history-estimate {
  padding: 5px 9px;
  border-radius: 20px;
  background: #f5f7fb;
  color: #7c8aa0;
  font-size: 0.7rem;
  line-height: 1.6;
}
.history-summary {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
  gap: 18px;
  margin: 28px 0 24px;
}
.history-summary > div {
  display: flex;
  flex-direction: column;
  gap: 7px;
}
.history-summary span {
  font-size: 0.75rem;
  color: #7c8ca4;
}
.history-summary strong {
  color: #25397c;
  font-size: 1.9rem;
  font-variant-numeric: tabular-nums;
  font-weight: 700;
  letter-spacing: -0.035em;
}
.history-summary > div:nth-child(2) strong {
  color: #d57922;
}
.history-summary-period strong {
  font-size: 1.4rem;
  color: #71819a;
}
.history-legend {
  display: flex;
  flex-wrap: wrap;
  gap: 22px;
  color: #667b99;
  font-size: 0.75rem;
}
.history-legend > span {
  display: flex;
  align-items: center;
  gap: 8px;
}
.history-legend i {
  width: 24px;
  height: 0;
  border-top: 3px solid #25397c;
}
.history-legend .history-peak-key {
  border-top-color: #dc923d;
  border-top-style: dashed;
}
.history-chart-wrap {
  margin: 10px -4px 0;
}
.history-chart {
  display: block;
  width: 100%;
  height: auto;
  min-height: 170px;
  overflow: visible;
  touch-action: pan-y;
}
.history-grid line {
  stroke: #e9eef6;
  stroke-width: 1;
}
.history-grid text,
.history-axis text {
  font-size: 12px;
  fill: #8a99ae;
  font-family: inherit;
}
.history-line {
  fill: none;
  stroke-width: 2.8;
  stroke-linejoin: round;
  stroke-linecap: round;
  vector-effect: non-scaling-stroke;
}
.history-current {
  stroke: #25397c;
}
.history-peak {
  stroke: #dc923d;
  stroke-dasharray: 5 5;
  stroke-width: 2.2;
}
.history-selected line {
  stroke: #bac7da;
  stroke-width: 1;
  stroke-dasharray: 3 4;
}
.history-selected circle {
  stroke: #fff;
  stroke-width: 2;
  vector-effect: non-scaling-stroke;
}
.history-current-dot {
  fill: #25397c;
}
.history-peak-dot {
  fill: #dc923d;
}
.history-reading {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px 24px;
  min-height: 44px;
  padding: 12px 16px;
  border: 1px solid #e4ebf5;
  border-radius: 9px;
  background: #f7f9fd;
  color: #75859d;
  font-size: 0.8125rem;
}
.history-reading time {
  margin-right: auto;
}
.history-reading strong {
  margin-left: 7px;
  color: #344d80;
  font-variant-numeric: tabular-nums;
}
.history-slider {
  display: flex;
  align-items: center;
  gap: 16px;
  margin-top: 17px;
  color: #7c8ca4;
  font-size: 0.75rem;
}
.history-slider input {
  flex: 1;
  min-width: 0;
  accent-color: #25397c;
  cursor: pointer;
}
.history-note,
.history-updated {
  margin: 16px 0 0;
  color: #8a98ae;
  font-size: 0.75rem;
  line-height: 1.8;
}
.history-updated {
  margin-top: 20px;
}
.history-values {
  margin-top: 17px;
  color: #667b99;
  font-size: 0.8125rem;
}
.history-values summary {
  display: inline-block;
  padding: 5px 0;
  cursor: pointer;
  text-decoration: underline;
  text-underline-offset: 4px;
}
.history-table-scroll {
  max-height: 320px;
  overflow: auto;
  margin-top: 12px;
}
.history-values table {
  width: 100%;
  border-collapse: collapse;
  font-variant-numeric: tabular-nums;
}
.history-values th,
.history-values td {
  padding: 9px 12px;
  border-bottom: 1px solid #e5ebf3;
  text-align: right;
  font-weight: 400;
}
.history-values th:first-child {
  text-align: left;
}
.history-values thead th {
  position: sticky;
  top: 0;
  background: #f6f9fd;
  font-weight: 650;
  color: #637995;
}
.history-notice {
  margin-top: 20px;
  padding: 14px 16px;
  border: 1px solid #eadcc9;
  border-radius: 9px;
  background: #fffaf3;
  color: #896332;
  font-size: 0.875rem;
  line-height: 1.8;
}
.history-notice button {
  margin-left: 10px;
  padding: 5px 10px;
  min-height: 36px;
  font-size: 0.75rem;
}
.history-notice a {
  margin-left: 8px;
  text-underline-offset: 3px;
}
.history-loading {
  margin: 30px 0;
  color: #7c8ca4;
  font-size: 0.875rem;
}
.history-empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  min-height: 260px;
  padding: 35px 20px;
  text-align: center;
}
.history-empty > span {
  display: grid;
  place-items: center;
  width: 48px;
  height: 48px;
  margin-bottom: 14px;
  border-radius: 14px;
  background: #f0f4fb;
  color: #5c71a2;
  font-size: 1.8rem;
}
.history-empty h3 {
  margin: 0 0 9px;
  font-size: 1rem;
}
.history-empty p {
  max-width: 54ch;
  margin: 0;
  color: #8493aa;
  font-size: 0.875rem;
  line-height: 1.8;
}
.visually-hidden {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
@media (max-width: 650px) {
  .listener-history {
    padding: 21px 18px;
  }
  .history-heading {
    flex-direction: column;
    gap: 14px;
  }
  .history-toolbar {
    margin-top: 19px;
  }
  .history-ranges {
    width: 100%;
  }
  .history-ranges button {
    flex: 1;
    padding-inline: 8px;
  }
  .history-summary {
    grid-template-columns: 1fr 1fr;
    gap: 20px 12px;
  }
  .history-summary-period {
    grid-column: 1/-1;
    flex-direction: row !important;
    align-items: baseline;
    gap: 12px !important;
  }
  .history-summary-period strong {
    font-size: 1rem;
  }
  .history-reading {
    padding: 12px;
  }
  .history-reading time {
    width: 100%;
  }
  .history-chart-wrap {
    margin-inline: -12px;
  }
  .history-chart {
    min-height: 155px;
  }
  .history-grid text,
  .history-axis text {
    font-size: 30px;
  }
  .history-slider {
    flex-direction: column;
    align-items: stretch;
    gap: 8px;
  }
  .history-values th,
  .history-values td {
    padding-inline: 7px;
  }
}
@media (prefers-reduced-motion: reduce) {
  .listener-history * {
    scroll-behavior: auto;
  }
}
</style>
