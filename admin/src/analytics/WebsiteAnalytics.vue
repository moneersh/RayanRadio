<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue';
import { ApiError, request } from '../api';
import { countryDisplayName } from './countryPresentation';
import { formatCount, formatDate, formatDuration, formatRate, formatTimestamp, formatTimeZone, parseReport } from './report';
import type { AnalyticsRange, ChartMetric, WebsiteAnalyticsReport } from './types';
import type { AdminSession } from '../types';
import { platformOwner } from '../newsroom';
import GoogleTools from './GoogleTools.vue';

const props = defineProps<{ session?: AdminSession | null }>();
const emit = defineEmits<{ (event: 'auth-required'): void; (event: 'loaded', range: AnalyticsRange): void }>();
const ranges: { value: AnalyticsRange; label: string }[] = [{ value: '7d', label: '7 days' }, { value: '28d', label: '28 days' }, { value: '90d', label: '90 days' }];
const metrics: { key: keyof WebsiteAnalyticsReport['summary']; label: string; format?: 'rate' | 'duration' }[] = [
  { key: 'activeUsers', label: 'Active users' }, { key: 'totalUsers', label: 'Total users' },
  { key: 'screenPageViews', label: 'Page views' }, { key: 'sessions', label: 'Sessions' },
  { key: 'newUsers', label: 'New users' }, { key: 'engagementRate', label: 'Engagement rate', format: 'rate' },
  { key: 'averageSessionDuration', label: 'Avg. session duration', format: 'duration' },
];
const chartMetrics: { key: ChartMetric; label: string }[] = [{ key: 'activeUsers', label: 'Active users' }, { key: 'screenPageViews', label: 'Page views' }, { key: 'sessions', label: 'Sessions' }];
const range = ref<AnalyticsRange>('28d');
const report = shallowRef<WebsiteAnalyticsReport | null>(null);
const loading = ref(false);
const failure = ref<{ title: string; message: string; auth: boolean } | null>(null);
const chartMetric = ref<ChartMetric>('activeUsers');
const chartElement = ref<HTMLElement | null>(null);
const chartWidth = ref(720);
const now = ref(Date.now());
const retryAvailableAt = ref(0);
let sequence = 0;
let controller: AbortController | undefined;
let observer: InstanceType<typeof window.ResizeObserver> | undefined;
let clock: number | undefined;
let active = false;
let nextAutomaticAttempt = 0;

const rangeLabel = (value: AnalyticsRange) => `${Number(value.slice(0, -1))} completed days`;
const hasDifferentRange = computed(() => report.value !== null && report.value.range !== range.value);
const refreshWait = computed(() => {
  const serverAt = report.value?.range === range.value && report.value.cache.refreshAvailableAt ? Date.parse(report.value.cache.refreshAvailableAt) : 0;
  return Math.max(0, Math.ceil((Math.max(serverAt, retryAvailableAt.value) - now.value) / 1000));
});
const knownEmpty = computed(() => {
  if (!report.value) return false;
  const values = ['activeUsers', 'totalUsers', 'screenPageViews', 'sessions', 'newUsers'] as const;
  return values.every(key => report.value!.summary[key] === 0)
    && !report.value.daily.some(day => Object.values(day).some(value => typeof value === 'number' && value > 0))
    && !report.value.pages.some(row => row.screenPageViews !== null && row.screenPageViews > 0)
    && !report.value.countries.some(row => row.activeUsers !== null && row.activeUsers > 0)
    && !report.value.channels.some(row => row.sessions !== null && row.sessions > 0)
    && !report.value.sources.some(row => row.sessions !== null && row.sessions > 0)
    && !report.value.events.some(row => row.eventCount !== null && row.eventCount > 0)
    && !report.value.languages.some(row => row.screenPageViews !== null && row.screenPageViews > 0);
});
const daily = computed(() => report.value?.daily || []);
const chairmanPaths = new Set(['/about/chairman-message/', '/en/about/chairman-message/']);
const chairmanRows = computed(() => report.value?.pages.filter(row => chairmanPaths.has(row.pagePath)) || []);
const chairmanPageViews = computed(() => chairmanRows.value.reduce((sum, row) => sum + (row.screenPageViews ?? 0), 0));
const chairmanActiveUsers = computed(() => chairmanRows.value.reduce((sum, row) => sum + (row.activeUsers ?? 0), 0));
const chairmanEngagement = computed(() => {
  const values = chairmanRows.value.map(row => row.averageSessionDuration).filter((value): value is number => value !== null);
  return values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null;
});
const chairmanLanguages = computed(() => {
  const map = new Map<string, number>();
  for (const row of report.value?.languages || []) {
    if (!chairmanPaths.has(row.pagePath) || row.screenPageViews === null) continue;
    map.set(row.language || 'Unknown', (map.get(row.language || 'Unknown') || 0) + row.screenPageViews);
  }
  return [...map.entries()].sort((a, b) => b[1] - a[1]).map(([language, views]) => ({ language, views }));
});
const chairmanShares = computed(() => (report.value?.events || [])
  .filter(row => ['share', 'copy_link', 'copy_message'].includes(row.eventName))
  .reduce((sum, row) => sum + (row.eventCount ?? 0), 0));
const chartDaily = computed(() => {
  if (!daily.value.length) return [];
  const dates = daily.value.map(day => day.date).sort();
  const start = Date.parse(`${report.value?.period.startDate || dates[0]}T00:00:00Z`);
  const end = Date.parse(`${report.value?.period.endDate || dates[dates.length - 1]}T00:00:00Z`);
  const days = Math.round((end - start) / 86400000) + 1;
  if (!Number.isFinite(days) || days < 1 || days > 90) return daily.value;
  const byDate = new Map(daily.value.map(day => [day.date, day]));
  return Array.from({ length: days }, (_value, index) => {
    const date = new Date(start + index * 86400000).toISOString().slice(0, 10);
    return byDate.get(date) || { date, activeUsers: null, screenPageViews: null, sessions: null };
  });
});
const seriesName = computed(() => chartMetrics.find(metric => metric.key === chartMetric.value)!.label);
const hasChartValues = computed(() => chartDaily.value.some(day => day[chartMetric.value] !== null));
const plot = computed(() => {
  const width = chartWidth.value;
  const left = 48, right = width - 18, top = 18, bottom = 180;
  const maximum = Math.max(0, ...chartDaily.value.map(day => day[chartMetric.value] ?? 0));
  const rawStep = maximum / 4;
  const unit = rawStep > 0 ? Math.pow(10, Math.floor(Math.log10(rawStep))) : 1;
  const fraction = rawStep / unit;
  const step = Math.max(1, (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * unit);
  const ceiling = step * 4;
  const x = (index: number) => chartDaily.value.length === 1 ? (left + right) / 2 : left + (right - left) * index / Math.max(1, chartDaily.value.length - 1);
  const y = (value: number) => bottom - value / ceiling * (bottom - top);
  const segments: string[] = [];
  const points: { x: number; y: number; date: string; value: number }[] = [];
  let current = '';
  chartDaily.value.forEach((day, index) => {
    const value = day[chartMetric.value];
    if (value === null) { if (current) segments.push(current); current = ''; return; }
    current += `${current ? ' L' : 'M'}${x(index).toFixed(2)},${y(value).toFixed(2)}`;
    points.push({ x: x(index), y: y(value), date: day.date, value });
  });
  if (current) segments.push(current);
  const indices = [...new Set([0, Math.floor((chartDaily.value.length - 1) / 2), chartDaily.value.length - 1])].filter(index => index >= 0 && index < chartDaily.value.length);
  return {
    segments, points, left, right, bottom,
    ticks: [0, 1, 2, 3, 4].map(index => ({ value: step * index, y: y(step * index) })),
    dates: indices.map(index => ({ x: x(index), label: formatDate(chartDaily.value[index].date, true), anchor: index === 0 ? 'start' : index === chartDaily.value.length - 1 ? 'end' : 'middle' })),
  };
});
const qualityNotes = computed(() => {
  const quality = report.value?.dataQuality;
  if (!quality) return [];
  const notes: string[] = [];
  if (quality.subjectToThresholding) notes.push('Google marked one or more reports as subject to privacy thresholds. Some results may be limited.');
  if (quality.dataLossFromOtherRow) notes.push('Google reported data loss from an “(other)” row in one or more reports.');
  for (const sample of quality.sampling) notes.push(`Sampling reported for ${sample.report || 'a report'}: ${sample.samplesReadCount ?? '—'} of ${sample.samplingSpaceSize ?? '—'} samples.`);
  return notes;
});

function failureInfo(error: unknown) {
  const code = error instanceof ApiError ? error.code : 'analytics_unavailable';
  if (code === 'analytics_permission_denied') return { title: 'Google Analytics access needs attention', message: 'The analytics service account does not have access to this GA4 property. Add it to the property with Viewer access, then retry.', auth: false };
  if (code === 'analytics_not_configured') return { title: 'Google Analytics is not connected yet', message: 'Configure the GA4 property and service-account credentials for the CMS. No analytics figures are available until that connection is complete.', auth: false };
  if (code === 'analytics_credentials_invalid') return { title: 'Analytics credentials need attention', message: 'The CMS could not authenticate its analytics service account. Check its credentials and configuration, then retry.', auth: false };
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return { title: 'Sign in to view analytics', message: 'Your staff session needs verification. Continue with the approved Google account.', auth: true };
  if (code === 'analytics_refresh_limited') return { title: 'Refresh is temporarily limited', message: 'Wait before requesting another fresh report. The last successful report, if available, is shown below.', auth: false };
  if (code === 'analytics_rate_limited') return { title: 'Google Analytics quota is temporarily limited', message: 'Google could not provide another report right now. Wait and retry; any last successful report remains available below.', auth: false };
  if (code === 'analytics_timeout') return { title: 'The analytics request timed out', message: 'Google did not return the report in time. Please try again.', auth: false };
  return { title: 'The analytics report could not be loaded', message: error instanceof ApiError && error.status === 0 ? 'Check your connection and try again. No replacement figures have been generated.' : 'The analytics service could not provide a valid report. Please try again.', auth: false };
}

async function load(refresh = false) {
  if (!active) return;
  const requestedRange = range.value;
  const requestId = ++sequence;
  controller?.abort();
  const currentController = new AbortController();
  controller = currentController;
  loading.value = true;
  failure.value = null;
  try {
    const result = await request<unknown>(`/api/admin/analytics/website?range=${requestedRange}${refresh ? '&refresh=1' : ''}`, { signal: currentController.signal });
    const parsed = parseReport(result, requestedRange);
    if (!active || requestId !== sequence) return;
    report.value = parsed;
    retryAvailableAt.value = 0;
    now.value = Date.now();
    nextAutomaticAttempt = now.value + 60000;
    emit('loaded', parsed.range);
  } catch (error) {
    if (!active || requestId !== sequence || currentController.signal.aborted) return;
    failure.value = failureInfo(error);
    nextAutomaticAttempt = Date.now() + 5 * 60000;
    const retrySeconds = error instanceof ApiError ? error.retryAfterSeconds : undefined;
    if (typeof retrySeconds === 'number' && Number.isFinite(retrySeconds) && retrySeconds > 0 && retrySeconds <= 3600) {
      now.value = Date.now();
      retryAvailableAt.value = now.value + retrySeconds * 1000;
    }
    if (failure.value.auth) emit('auth-required');
  } finally {
    if (active && requestId === sequence) loading.value = false;
  }
}

function pageHref(value: string) {
  if (!value.startsWith('/')) return null;
  try { const url = new URL(value, 'https://rayanfm.net'); return url.origin === 'https://rayanfm.net' ? url.href : null; }
  catch { return null; }
}

function checkForUpdates() {
  now.value = Date.now();
  const expiresAt = report.value?.cache.expiresAt;
  if (!active || loading.value || !expiresAt || hasDifferentRange.value || failure.value?.auth
    || document.visibilityState !== 'visible' || refreshWait.value > 0 || now.value < nextAutomaticAttempt) return;
  if (Date.parse(expiresAt) <= now.value) void load();
}

const resize = () => { const width = chartElement.value?.clientWidth; if (width) chartWidth.value = Math.max(280, Math.min(1200, Math.round(width))); };
function resume() {
  if (active) return;
  active = true;
  resize();
  if (typeof window.ResizeObserver !== 'undefined' && chartElement.value) { observer ??= new window.ResizeObserver(resize); observer.observe(chartElement.value); }
  clock = window.setInterval(checkForUpdates, 1000);
  document.addEventListener('visibilitychange', checkForUpdates);
  if (!report.value || hasDifferentRange.value) void load();
  else checkForUpdates();
}
function suspend() {
  active = false; sequence++; controller?.abort(); controller = undefined; loading.value = false; observer?.disconnect();
  if (clock !== undefined) window.clearInterval(clock);
  clock = undefined; document.removeEventListener('visibilitychange', checkForUpdates);
}
watch(range, () => { void load(); });
onMounted(resume);
onActivated(resume);
onDeactivated(suspend);
onBeforeUnmount(suspend);
</script>

<template>
  <main
    class="website-analytics"
    aria-labelledby="website-analytics-title"
    :aria-busy="loading"
  >
    <div class="wa-heading">
      <div>
        <p class="wa-eyebrow">
          GOOGLE ANALYTICS 4
        </p><h1 id="website-analytics-title">
          Website analytics
        </h1><p class="wa-description">
          Website traffic and engagement for rayanfm.net.
        </p>
      </div>
      <div class="wa-toolbar">
        <div
          class="wa-ranges"
          role="group"
          aria-label="Report period"
        >
          <button
            v-for="option in ranges"
            :key="option.value"
            type="button"
            :aria-pressed="range === option.value"
            @click="range = option.value"
          >
            {{ option.label }}
          </button>
        </div>
        <button
          class="wa-refresh"
          type="button"
          :disabled="loading || refreshWait > 0"
          @click="load(true)"
        >
          <span
            v-if="loading"
            class="wa-spinner"
            aria-hidden="true"
          />{{ loading ? 'Loading…' : 'Refresh' }}
        </button>
      </div>
    </div>
    <GoogleTools
      :owner="platformOwner(props.session)"
      :checking="loading"
      :failed="Boolean(failure)"
      :generated-at="report?.generatedAt || null"
    />
    <p
      v-if="refreshWait > 0"
      class="wa-cooldown"
      role="status"
    >
      Refresh available in {{ refreshWait }}s.
    </p>
    <div
      v-if="failure"
      class="wa-notice wa-error"
      role="alert"
    >
      <div><h3>{{ failure.title }}</h3><p>{{ failure.message }}</p></div><a
        v-if="failure.auth"
        href="/api/admin/login"
        class="wa-action"
      >Continue with Google</a><button
        v-else
        type="button"
        class="wa-action"
        :disabled="loading || refreshWait > 0"
        @click="load()"
      >
        Retry
      </button>
    </div>
    <p
      v-if="loading"
      class="wa-loading"
      role="status"
    >
      {{ report ? 'Loading the requested report. The last successful report remains shown below.' : 'Loading Google Analytics data…' }}
    </p>
    <div
      v-if="report && (hasDifferentRange || failure)"
      class="wa-notice wa-stale"
      role="status"
    >
      <div>
        <strong>Showing the last successful report: {{ rangeLabel(report.range) }}.</strong><p v-if="hasDifferentRange">
          The selected {{ rangeLabel(range) }} report {{ loading ? 'is still loading' : 'is unavailable' }}. The figures below have not changed to that period.
        </p><p v-else>
          The latest request did not replace this report. Generated {{ formatTimestamp(report.generatedAt) }}.
        </p>
      </div>
    </div>
    <div class="wa-report-context">
      <p>
        <strong>Report shown:</strong> {{ report ? rangeLabel(report.range) : '—' }}<template v-if="report?.period.startDate && report.period.endDate">
          · {{ formatDate(report.period.startDate) }} – {{ formatDate(report.period.endDate) }}
        </template><span v-else-if="report"> · Exact property dates unavailable</span>
      </p>
      <div
        v-if="report"
        class="wa-report-meta"
      >
        <span>Property {{ report.propertyId || 'unavailable' }}</span><span>{{ report.period.timeZone ? `Property timezone: ${formatTimeZone(report.period.timeZone)}` : 'Property timezone unavailable' }}</span><span>Generated {{ formatTimestamp(report.generatedAt) }}</span><span
          v-if="report.cache.cached"
          class="wa-cached"
        >Cached report</span>
      </div>
      <p
        v-if="report"
        class="wa-freshness"
      >
        Checks for updates automatically while this tab is visible. These reports cover completed days, not live visitors; Google may take 24–48 hours to finish processing new activity.
      </p>
      <p
        v-else
        class="wa-report-meta"
      >
        Figures appear only after a report is returned by Google Analytics.
      </p>
    </div>
    <div
      v-if="knownEmpty"
      class="wa-empty-notice"
      role="status"
    >
      Google Analytics reported zero website activity for this period.
    </div>
    <div class="wa-summary">
      <article
        v-for="metric in metrics"
        :key="metric.key"
        class="wa-metric"
        :data-metric="metric.key"
      >
        <h3>{{ metric.label }}</h3><p>{{ metric.format === 'rate' ? formatRate(report?.summary[metric.key]) : metric.format === 'duration' ? formatDuration(report?.summary[metric.key]) : formatCount(report?.summary[metric.key]) }}</p>
      </article>
    </div>
    <aside
      v-if="qualityNotes.length"
      class="wa-quality"
      aria-labelledby="quality-title"
    >
      <h3 id="quality-title">
        Reporting notes from Google
      </h3><ul>
        <li
          v-for="note in qualityNotes"
          :key="note"
        >
          {{ note }}
        </li>
      </ul>
    </aside>
    <section
      class="wa-panel wa-trend"
      aria-labelledby="daily-title"
    >
      <div class="wa-panel-heading">
        <div>
          <h3 id="daily-title">
            Daily activity
          </h3><p>{{ report ? rangeLabel(report.range) : 'Report not yet available' }}</p>
        </div><fieldset class="wa-chart-controls">
          <legend class="wa-sr-only">
            Daily chart metric
          </legend><label
            v-for="metric in chartMetrics"
            :key="metric.key"
          ><input
            v-model="chartMetric"
            type="radio"
            name="analytics-chart-metric"
            :value="metric.key"
            :disabled="!report"
          ><span>{{ metric.label }}</span></label>
        </fieldset>
      </div>
      <div
        ref="chartElement"
        class="wa-chart"
      >
        <svg
          v-if="report && hasChartValues"
          :viewBox="`0 0 ${chartWidth} 225`"
          role="img"
          aria-labelledby="chart-title chart-description"
        ><title id="chart-title">{{ seriesName }} by day, {{ rangeLabel(report.range) }}</title><desc id="chart-description">Daily values from Google Analytics. Missing measurements are left as gaps. The complete figures are also available in the daily table below.</desc><g
          v-for="tick in plot.ticks"
          :key="tick.value"
          class="wa-chart-grid"
        ><line
          :x1="plot.left"
          :x2="plot.right"
          :y1="tick.y"
          :y2="tick.y"
        /><text
          :x="plot.left - 10"
          :y="tick.y + 4"
          text-anchor="end"
        >{{ new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 }).format(tick.value) }}</text></g><path
          v-for="(segment, index) in plot.segments"
          :key="index"
          class="wa-chart-line"
          :d="segment"
        /><circle
          v-for="point in plot.points"
          :key="point.date"
          :cx="point.x"
          :cy="point.y"
          r="3"
          class="wa-chart-point"
        ><title>{{ formatDate(point.date) }}: {{ formatCount(point.value) }} {{ seriesName.toLowerCase() }}</title></circle><text
          v-for="day in plot.dates"
          :key="day.label"
          :x="day.x"
          :y="plot.bottom + 27"
          :text-anchor="day.anchor"
          class="wa-chart-date"
        >{{ day.label }}</text></svg>
        <p
          v-else
          class="wa-chart-empty"
        >
          {{ loading && !report ? 'Waiting for daily figures…' : `No daily ${seriesName.toLowerCase()} values are available for this report.` }}
        </p>
      </div>
      <details
        v-if="daily.length"
        class="wa-daily-details"
      >
        <summary>View daily figures</summary><div class="wa-table-scroll">
          <table>
            <caption class="wa-sr-only">
              Daily activity for the {{ report ? rangeLabel(report.range) : '' }} report
            </caption><thead>
              <tr>
                <th scope="col">
                  Date
                </th><th scope="col">
                  Active users
                </th><th scope="col">
                  Page views
                </th><th scope="col">
                  Sessions
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="day in daily"
                :key="day.date"
              >
                <th scope="row">
                  {{ formatDate(day.date) }}
                </th><td>{{ formatCount(day.activeUsers) }}</td><td>{{ formatCount(day.screenPageViews) }}</td><td>{{ formatCount(day.sessions) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </details>
    </section>
    <section
      v-if="report"
      class="wa-panel wa-chairman"
      aria-labelledby="chairman-performance-title"
    >
      <div class="wa-panel-heading">
        <div>
          <h3 id="chairman-performance-title">
            Chairman's Message — Performance
          </h3>
          <p>Page views, active users, engagement time, language distribution and sharing activity for the dedicated chairman page.</p>
        </div>
      </div>
      <div class="wa-chairman-metrics">
        <div><span>Page views</span><strong>{{ formatCount(chairmanPageViews) }}</strong></div>
        <div><span>Active users</span><strong>{{ formatCount(chairmanActiveUsers) }}</strong></div>
        <div><span>Avg. engagement</span><strong>{{ formatDuration(chairmanEngagement) }}</strong></div>
        <div><span>Sharing actions</span><strong>{{ formatCount(chairmanShares) }}</strong></div>
      </div>
      <div
        v-if="chairmanLanguages.length"
        class="wa-chairman-languages"
      >
        <p>Language distribution</p>
        <ul>
          <li
            v-for="item in chairmanLanguages"
            :key="item.language"
          >
            <span>{{ item.language }}</span><strong>{{ formatCount(item.views) }}</strong>
          </li>
        </ul>
      </div>
      <p
        v-else
        class="wa-chairman-empty"
      >
        No chairman language rows were returned for this period.
      </p>
    </section>
    <div class="wa-tables">
      <section
        class="wa-panel"
        aria-labelledby="pages-title"
      >
        <div class="wa-panel-heading">
          <h3 id="pages-title">
            Top pages
          </h3>
        </div><div
          v-if="report?.pages.length"
          class="wa-table-scroll"
        >
          <table>
            <caption class="wa-sr-only">
              Top pages by page views
            </caption><thead>
              <tr>
                <th scope="col">
                  Page
                </th><th scope="col">
                  Page views
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="(row, index) in report.pages"
                :key="`${row.pagePath}-${index}`"
              >
                <th scope="row">
                  <a
                    v-if="pageHref(row.pagePath)"
                    :href="pageHref(row.pagePath)!"
                    target="_blank"
                    rel="noopener noreferrer"
                  >{{ row.pagePath }}</a><span v-else>{{ row.pagePath || 'Unavailable' }}</span>
                </th><td>{{ formatCount(row.screenPageViews) }}</td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="wa-table-empty"
        >
          {{ report ? 'No page rows were returned for this period.' : 'Page data is not yet available.' }}
        </p>
      </section>
      <section
        class="wa-panel"
        aria-labelledby="countries-title"
      >
        <div class="wa-panel-heading">
          <h3 id="countries-title">
            Countries
          </h3>
        </div><div
          v-if="report?.countries.length"
          class="wa-table-scroll"
        >
          <table>
            <caption class="wa-sr-only">
              Countries by active users
            </caption><thead>
              <tr>
                <th scope="col">
                  Country
                </th><th scope="col">
                  Active users
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="(row, index) in report.countries"
                :key="`${row.country}-${index}`"
              >
                <th scope="row">
                  {{ countryDisplayName(row.country || 'Unavailable') }}
                </th><td>{{ formatCount(row.activeUsers) }}</td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="wa-table-empty"
        >
          {{ report ? 'No country rows were returned for this period.' : 'Country data is not yet available.' }}
        </p>
      </section>
      <section
        class="wa-panel"
        aria-labelledby="channels-title"
      >
        <div class="wa-panel-heading">
          <h3 id="channels-title">
            Acquisition channels
          </h3>
        </div><div
          v-if="report?.channels.length"
          class="wa-table-scroll"
        >
          <table>
            <caption class="wa-sr-only">
              Acquisition channel groups by sessions
            </caption><thead>
              <tr>
                <th scope="col">
                  Channel
                </th><th scope="col">
                  Sessions
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="(row, index) in report.channels"
                :key="`${row.channel}-${index}`"
              >
                <th scope="row">
                  {{ row.channel || 'Unavailable' }}
                </th><td>{{ formatCount(row.sessions) }}</td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="wa-table-empty"
        >
          {{ report ? 'No channel rows were returned for this period.' : 'Channel data is not yet available.' }}
        </p>
      </section>
      <section
        class="wa-panel"
        aria-labelledby="events-title"
      >
        <div class="wa-panel-heading">
          <h3 id="events-title">
            Events
          </h3>
        </div><div
          v-if="report?.events.length"
          class="wa-table-scroll"
        >
          <table>
            <caption class="wa-sr-only">
              Recorded event counts
            </caption><thead>
              <tr>
                <th scope="col">
                  Event
                </th><th scope="col">
                  Count
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="(row, index) in report.events"
                :key="`${row.eventName}-${index}`"
              >
                <th scope="row">
                  {{ row.eventName || 'Unavailable' }}
                </th><td>{{ formatCount(row.eventCount) }}</td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="wa-table-empty"
        >
          {{ report ? 'No event rows were returned for this period.' : 'Event data is not yet available.' }}
        </p>
      </section>
      <section
        class="wa-panel wa-sources"
        aria-labelledby="sources-title"
      >
        <div class="wa-panel-heading">
          <div>
            <h3 id="sources-title">
              Referring channels and sources
            </h3><p>Top 20 session sources and media reported by Google, including search and social referrals when available. These are website visits, not each channel's own views or followers.</p>
          </div>
        </div><div
          v-if="report?.sources.length"
          class="wa-table-scroll"
        >
          <table>
            <caption class="wa-sr-only">
              Referring sources and media by website sessions
            </caption><thead>
              <tr>
                <th scope="col">
                  Source / medium
                </th><th scope="col">
                  Sessions
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="(row, index) in report.sources"
                :key="`${row.sourceMedium}-${index}`"
              >
                <th scope="row">
                  {{ row.sourceMedium || 'Unavailable' }}
                </th><td>{{ formatCount(row.sessions) }}</td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="wa-table-empty"
        >
          {{ report ? 'No referring source rows were returned for this period.' : 'Referring source data is not yet available.' }}
        </p>
      </section>
    </div>
    <p class="wa-source">
      Source: Google Analytics 4. All figures above belong to the report period shown, including when a newer request is unavailable.
    </p>
  </main>
</template>

<style scoped>
.wa-freshness{margin-top:10px!important;color:#667c9e;font-size:.8125rem;line-height:1.8}.wa-sources{grid-column:1/-1}
.wa-chairman{margin:24px 0}.wa-chairman-metrics{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px;padding:20px 23px}.wa-chairman-metrics>div{padding:16px;border:1px solid #e5eaf2;border-radius:10px;background:#fafbfd}.wa-chairman-metrics span{display:block;color:#75839b;font-size:.75rem;font-weight:650}.wa-chairman-metrics strong{display:block;margin-top:8px;color:#25397c;font-size:1.35rem;line-height:1.2}.wa-chairman-languages{padding:0 23px 22px}.wa-chairman-languages>p{margin:0 0 10px;color:#34496d;font-size:.875rem;font-weight:700}.wa-chairman-languages ul{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin:0;padding:0;list-style:none}.wa-chairman-languages li{display:flex;justify-content:space-between;gap:12px;padding:10px 12px;border:1px solid #e5eaf2;border-radius:8px;color:#53698a;font-size:.8125rem}.wa-chairman-languages strong{color:#25397c}.wa-chairman-empty{margin:0;padding:0 23px 22px;color:#8792a6;font-size:.8125rem}
.website-analytics{color:#283852;min-width:0}.wa-heading{display:flex;align-items:start;justify-content:space-between;gap:24px;margin-bottom:17px}.wa-eyebrow{color:#7d8aa1;font-size:.75rem;font-weight:750;letter-spacing:.12em;line-height:1.6}.wa-heading h1{margin:5px 0 8px;font-size:1.65rem;font-weight:750;letter-spacing:-.035em;line-height:1.35}.wa-description{max-width:65ch;color:#76859d;font-size:.875rem;line-height:1.8}.wa-toolbar{display:flex;align-items:center;gap:10px;flex-shrink:0;margin-top:6px}.wa-ranges{display:flex;padding:3px;border:1px solid #dce3ef;border-radius:9px;background:#fff}.wa-ranges button{min-height:36px;min-width:64px;padding:8px 10px;border:0;border-radius:6px;color:#6d7c96;background:none;font-size:.875rem;font-weight:600;white-space:nowrap}.wa-ranges button[aria-pressed=true]{color:#25397c;background:#edf1fa}.wa-refresh,.wa-action{display:inline-flex;align-items:center;justify-content:center;gap:8px;min-height:44px;padding:10px 14px;border:1px solid #d4deed;border-radius:8px;color:#344d80;background:#fff;font-size:.875rem;font-weight:650;text-decoration:none}.wa-refresh:hover:not(:disabled),.wa-action:hover:not(:disabled){border-color:#9badd0;background:#f8faff}.wa-refresh:disabled,.wa-action:disabled{opacity:.55;cursor:not-allowed}.wa-cooldown{margin-bottom:15px;color:#8792a6;font-size:.75rem;text-align:right}.wa-loading{margin:16px 0;color:#667c9e;font-size:.875rem;line-height:1.7}.wa-spinner{width:14px;height:14px;border:2px solid #25397c40;border-top-color:#25397c;border-radius:50%;animation:wa-spin .8s linear infinite}.wa-notice{display:flex;align-items:center;justify-content:space-between;gap:20px;margin:18px 0;padding:17px 20px;border:1px solid;border-radius:9px;font-size:.875rem;line-height:1.75}.wa-notice h3{margin:0 0 5px;font-size:.9375rem;font-weight:700}.wa-notice p{margin:0}.wa-notice .wa-action{flex-shrink:0}.wa-error{color:#945144;background:#fff8f3;border-color:#eed5c7}.wa-stale{color:#8a662c;background:#fffaf0;border-color:#ecdec0}.wa-stale strong{font-weight:650}.wa-stale p{margin-top:3px;font-size:.8125rem}.wa-report-context{margin:23px 0 24px;padding-bottom:20px;border-bottom:1px solid #e0e6f0;font-size:.875rem;line-height:1.8;color:#546785}.wa-report-context>p{margin:0}.wa-report-context strong{font-weight:650;color:#344767}.wa-report-meta{display:flex;flex-wrap:wrap;gap:4px 18px;margin-top:7px;color:#8792a6;font-size:.75rem;line-height:1.8}.wa-report-meta.wa-report-meta{margin-bottom:0}.wa-cached{padding:0 7px;border-radius:4px;background:#eaf0f9;color:#637b9e}.wa-summary{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:15px;margin-bottom:25px}.wa-metric{min-width:0;padding:21px 20px 23px;border:1px solid #dfe6f1;border-radius:12px;background:#fff}.wa-metric h3{margin:0;color:#75839b;font-size:.875rem;font-weight:550;line-height:1.65}.wa-metric>p{margin:12px 0 0;color:#25397c;font-size:1.9rem;font-weight:750;line-height:1.15;letter-spacing:-.04em;font-variant-numeric:tabular-nums;overflow-wrap:anywhere}.wa-empty-notice{margin-bottom:20px;padding:15px 18px;border:1px solid #d6e4dc;border-radius:8px;color:#597465;background:#f7fbf9;font-size:.875rem;line-height:1.7}.wa-panel{min-width:0;overflow:hidden;border:1px solid #dfe6f1;border-radius:12px;background:#fff}.wa-panel-heading{display:flex;align-items:center;justify-content:space-between;gap:16px;padding:21px 23px;border-bottom:1px solid #edf0f6}.wa-panel-heading h3{margin:0;color:#34496d;font-size:.9375rem;font-weight:700;line-height:1.5}.wa-panel-heading p{margin:5px 0 0;color:#8b96a8;font-size:.75rem;line-height:1.7}.wa-chart-controls{display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;border:0}.wa-chart-controls label{position:relative;display:block;font-size:.8125rem;color:#7b89a0}.wa-chart-controls input{position:absolute;opacity:0;width:1px;height:1px}.wa-chart-controls span{display:block;padding:7px 10px;border:1px solid transparent;border-radius:6px;line-height:1.5;cursor:pointer}.wa-chart-controls input:checked+span{color:#25397c;border-color:#dce4f1;background:#f2f5fb}.wa-chart-controls input:focus-visible+span{outline:3px solid #f57e20;outline-offset:2px}.wa-chart-controls input:disabled+span{cursor:default;opacity:.55}.wa-chart{min-height:215px;margin:16px 18px 0}.wa-chart svg{display:block;width:100%;height:auto;overflow:visible}.wa-chart-grid line{stroke:#edf0f6;stroke-width:1}.wa-chart-grid text,.wa-chart-date{fill:#8c98ad;font-size:12px;font-family:inherit}.wa-chart-line{fill:none;stroke:#365591;stroke-width:2.5;stroke-linecap:round;stroke-linejoin:round}.wa-chart-point{fill:#fff;stroke:#365591;stroke-width:1.8}.wa-chart-empty{display:flex;align-items:center;justify-content:center;min-height:210px;margin:0;padding:20px;color:#9aa5b6;font-size:.875rem;text-align:center;line-height:1.8}.wa-daily-details{margin:0 23px 20px;padding-top:5px}.wa-daily-details summary{padding:9px 0;color:#4a638c;font-size:.8125rem;font-weight:600;cursor:pointer}.wa-daily-details .wa-table-scroll{margin-top:9px;border:1px solid #e5eaf2;border-radius:8px}.wa-tables{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:22px;margin-top:24px}.wa-table-scroll{max-height:390px;overflow:auto}.wa-table-scroll table{width:100%;border-collapse:collapse;font-size:.8125rem;line-height:1.7}.wa-table-scroll th,.wa-table-scroll td{padding:12px 22px;text-align:left;vertical-align:top;border-bottom:1px solid #edf0f6}.wa-table-scroll thead th{position:sticky;top:0;color:#8b97ab;background:#fafbfd;font-size:.75rem;font-weight:650;white-space:nowrap}.wa-table-scroll tbody th{max-width:38ch;color:#53698a;font-weight:500;overflow-wrap:anywhere}.wa-table-scroll td{color:#344a6d;font-weight:600;text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}.wa-table-scroll thead th:not(:first-child){text-align:right}.wa-table-scroll a{color:#46628f;text-decoration:none}.wa-table-scroll a:hover{text-decoration:underline}.wa-table-scroll tr:last-child th,.wa-table-scroll tr:last-child td{border-bottom:0}.wa-table-empty{display:flex;align-items:center;justify-content:center;min-height:130px;margin:0;padding:25px;color:#97a3b6;font-size:.875rem;text-align:center;line-height:1.8}.wa-quality{margin-bottom:24px;padding:17px 20px;border:1px solid #e4decd;border-radius:9px;background:#fffcf5;color:#8d7852}.wa-quality h3{margin:0 0 6px;font-size:.875rem;font-weight:700;line-height:1.6}.wa-quality ul{margin:0;padding-left:20px;font-size:.8125rem;line-height:1.8}.wa-source{margin:20px 0 0;color:#8e9aad;font-size:.75rem;line-height:1.8}.wa-sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
@keyframes wa-spin{to{transform:rotate(360deg)}}
@media(max-width:1200px){.wa-heading{flex-direction:column;gap:17px}.wa-toolbar{margin-top:0}.wa-summary{grid-template-columns:repeat(3,minmax(0,1fr))}.wa-trend>.wa-panel-heading{align-items:start;flex-direction:column;gap:13px}}
@media(max-width:900px){.wa-chairman-metrics{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:700px){.wa-summary{grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.wa-tables{grid-template-columns:minmax(0,1fr);gap:18px}.wa-metric{padding:18px}.wa-metric>p{font-size:1.7rem}.wa-notice{align-items:start;flex-direction:column;gap:12px}.wa-panel-heading{padding:19px}.wa-chart{margin-inline:10px}.wa-daily-details{margin-inline:19px}.wa-table-scroll th,.wa-table-scroll td{padding:12px 19px}.wa-heading h1{font-size:1.5rem}.wa-report-meta{gap:5px 13px}}
@media(max-width:400px){.wa-toolbar{align-items:stretch;width:100%;gap:8px}.wa-ranges{flex:1}.wa-ranges button{min-width:0;flex:1;padding-inline:8px;font-size:.8125rem}.wa-refresh{padding-inline:11px;font-size:.8125rem}.wa-metric{padding:16px 14px}.wa-metric h3{font-size:.8125rem}.wa-metric>p{font-size:1.55rem}.wa-chart-controls{gap:4px}.wa-chart-controls span{padding-inline:7px;font-size:.75rem}.wa-report-context{font-size:.8125rem}.wa-chart{min-height:180px}.wa-chart-empty{min-height:180px}}
@media(prefers-reduced-motion:reduce){.wa-spinner{animation:none}}
</style>
