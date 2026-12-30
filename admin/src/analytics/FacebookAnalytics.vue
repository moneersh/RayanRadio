<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue';
import { ApiError, request } from '../api';
import { CMS_TIME_ZONE_LABEL } from '../time';
import { formatDate, formatTimestamp, formatTimeZone } from './report';
import { facebookReason, formatFacebookCount, formatFacebookMoney, formatFacebookMonth, groupFacebookMonths, parseFacebookConfiguration, parseFacebookReport, type FacebookConfiguration, type FacebookDaily, type FacebookMetric, type FacebookReport } from './facebookReport';
import type { AnalyticsRange } from './types';
import type { AdminSession } from '../types';
import { newsroomPermission } from '../newsroom';
import FacebookConnection from './FacebookConnection.vue';
import FacebookVideoEarnings from './FacebookVideoEarnings.vue';

type DailyMetric = 'views' | 'uniqueViewers' | 'engagement';
type Failure = { title: string; message: string; auth: boolean };
const props = defineProps<{ session?: AdminSession | null }>();
const emit = defineEmits<{ (event: 'auth-required'): void; (event: 'loaded', range: AnalyticsRange): void }>();
const facebookAccess = computed(() => newsroomPermission(props.session, 'newsroom.analytics.facebook.read'));
const connectionRevision = ref(0);
const range = ref<AnalyticsRange>('28d');
const configuration = shallowRef<FacebookConfiguration | null>(null);
const report = shallowRef<FacebookReport | null>(null);
const setupLoading = ref(false), loading = ref(false), outdated = ref(false);
const failure = ref<Failure | null>(null);
const now = ref(Date.now()), retryAvailableAt = ref(0);
const chartMetric = ref<DailyMetric>('views'), chartWidth = ref(720), chartElement = ref<HTMLElement | null>(null);
let mounted = false, active = true, disposed = false, setupSequence = 0, reportSequence = 0;
let setupController: AbortController | undefined, reportController: AbortController | undefined;
let clock: number | undefined, autoRefresh: number | undefined, observer: InstanceType<typeof window.ResizeObserver> | undefined;
const ranges = [{ value: '7d', label: '7 days' }, { value: '28d', label: '28 days' }, { value: '90d', label: '90 days' }] as const;
const metrics = [{ key: 'views', label: 'Content views' }, { key: 'uniqueViewers', label: 'Unique viewers' }, { key: 'followers', label: 'Current followers' }, { key: 'engagement', label: 'Engagement' }] as const;
const chartMetrics: { key: DailyMetric; label: string }[] = [{ key: 'views', label: 'Content views' }, { key: 'uniqueViewers', label: 'Unique viewers in each bucket' }, { key: 'engagement', label: 'Engagement' }];
const revenues = [{ key: 'contentMonetizationEarnings', label: 'Content monetization earnings' }, { key: 'approximateEarnings', label: 'Approximate earnings' }] as const;
const rangeLabel = (value: AnalyticsRange) => `${Number(value.slice(0, -1))}-day request window`;
const canRun = () => mounted && active && !disposed && document.visibilityState !== 'hidden';
const differentRange = computed(() => report.value !== null && report.value.range !== range.value);
const stale = computed(() => report.value !== null && (outdated.value || differentRange.value));
const refreshWait = computed(() => {
  const serverAt = report.value?.range === range.value && report.value.cache.refreshAvailableAt ? Date.parse(report.value.cache.refreshAvailableAt) : 0;
  return Math.max(0, Math.ceil((Math.max(serverAt, retryAvailableAt.value) - now.value) / 1000));
});
const daily = computed(() => report.value?.daily.items || []);
const monthly = computed(() => groupFacebookMonths(daily.value));
const seriesName = computed(() => chartMetrics.find(metric => metric.key === chartMetric.value)!.label);
const plot = computed(() => {
  const left = 48, right = chartWidth.value - 18, top = 18, bottom = 180;
  const maximum = Math.max(0, ...daily.value.map(day => day[chartMetric.value] ?? 0));
  const rawStep = maximum / 4, unit = rawStep > 0 ? Math.pow(10, Math.floor(Math.log10(rawStep))) : 1, fraction = rawStep / unit;
  const step = Math.max(1, (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * unit), ceiling = step * 4;
  const start = daily.value[0] ? Date.parse(`${daily.value[0].date}T00:00:00Z`) : 0;
  const end = daily.value.length ? Date.parse(`${daily.value[daily.value.length - 1].date}T00:00:00Z`) : start;
  const x = (date: string) => start === end ? (left + right) / 2 : left + (right - left) * (Date.parse(`${date}T00:00:00Z`) - start) / (end - start);
  const y = (value: number) => bottom - value / ceiling * (bottom - top);
  const segments: string[] = [], points: { x: number; y: number; value: number; date: string }[] = [];
  let current = '', previousDate = 0;
  daily.value.forEach((day: FacebookDaily) => {
    const value = day[chartMetric.value], date = Date.parse(`${day.date}T00:00:00Z`);
    if (value === null || previousDate && date - previousDate > 86400000) { if (current) segments.push(current); current = ''; }
    if (value !== null) { current += `${current ? ' L' : 'M'}${x(day.date).toFixed(2)},${y(value).toFixed(2)}`; points.push({ x: x(day.date), y: y(value), value, date: day.date }); }
    previousDate = date;
  });
  if (current) segments.push(current);
  const indices = [...new Set([0, Math.floor((daily.value.length - 1) / 2), daily.value.length - 1])].filter(index => index >= 0 && index < daily.value.length);
  return { left, right, points, segments, ticks: [0, 1, 2, 3, 4].map(index => ({ value: step * index, y: y(step * index) })), dates: indices.map(index => ({ x: x(daily.value[index].date), label: formatDate(daily.value[index].date, true), anchor: index === 0 ? 'start' : index === daily.value.length - 1 ? 'end' : 'middle' })) };
});

function metricNote(key: string, metric: FacebookMetric): string {
  if (metric.status === 'unavailable') return facebookReason(metric.reason);
  if (key === 'followers') return 'Latest Page total, independent of the selected dates.';
  if (key === 'uniqueViewers') return metric.period === 'week' ? 'Meta’s deduplicated weekly audience.' : metric.period === 'days_28' ? 'Meta’s deduplicated 28-day audience.' : 'Provider-reported unique audience for its reporting period.';
  return 'Sum of the reported daily buckets for this request window.';
}
function failureInfo(error: unknown): Failure {
  const code = error instanceof ApiError ? error.code : '';
  if (code === 'facebook_analytics_not_configured') return { title: 'Facebook reporting needs setup', message: 'Complete the secure Facebook Page connection on the server, then retry.', auth: false };
  if (code.startsWith('facebook_') && /(token|reconnect|permission|scope|page_mismatch)/.test(code)) return { title: 'Facebook Page access needs attention', message: 'Check or renew the Facebook Page authorization in the secure connection settings, then retry. Your Google manager sign-in is separate.', auth: false };
  if (!code.startsWith('facebook_') && error instanceof ApiError && (error.status === 401 || error.status === 403)) return { title: 'Sign in to view Facebook analytics', message: 'Your manager session needs verification. Continue with the approved Google account.', auth: true };
  if (code === 'facebook_analytics_refresh_limited' || code === 'facebook_analytics_rate_limited') return { title: 'Facebook refresh is temporarily limited', message: 'Wait before trying again. Any last successful report remains available below.', auth: false };
  return { title: 'Facebook data could not be loaded', message: error instanceof ApiError && error.status === 0 ? 'Check your connection and try again. No replacement figures have been generated.' : 'Meta could not provide a valid Page report. Please try again.', auth: false };
}
function noteFailure(error: unknown) {
  failure.value = failureInfo(error);
  if (failure.value.auth) emit('auth-required');
  const retry = error instanceof ApiError ? error.retryAfterSeconds : undefined;
  if (typeof retry === 'number' && Number.isFinite(retry) && retry > 0 && retry <= 3600) retryAvailableAt.value = Date.now() + retry * 1000;
  outdated.value = true;
}
async function checkConfiguration() {
  if (!canRun() || setupLoading.value) return;
  const id = ++setupSequence, controller = new AbortController();
  setupController?.abort(); setupController = controller; setupLoading.value = true; failure.value = null;
  try {
    const response = await request<unknown>('/api/admin/analytics/facebook/status', { signal: controller.signal });
    if (!canRun() || id !== setupSequence || controller.signal.aborted) return;
    const value = parseFacebookConfiguration(response);
    if (configuration.value?.pageId !== value.pageId) report.value = null;
    configuration.value = value; setupLoading.value = false;
    if (value.configured) void loadReport();
    else report.value = null;
  } catch (error) { if (canRun() && id === setupSequence && !controller.signal.aborted) noteFailure(error); }
  finally { if (id === setupSequence) setupLoading.value = false; }
}
function clearAutoRefresh() {
  if (autoRefresh !== undefined) window.clearTimeout(autoRefresh);
  autoRefresh = undefined;
}
function scheduleAutoRefresh() {
  clearAutoRefresh();
  if (!canRun() || failure.value?.auth || !configuration.value?.configured) return;
  const delay = Math.max(failure.value ? 300000 : 900000, retryAvailableAt.value - Date.now());
  autoRefresh = window.setTimeout(() => {
    autoRefresh = undefined;
    if (canRun() && !loading.value && !setupLoading.value) void loadReport();
  }, delay);
}
function connectionChanged() {
  clearAutoRefresh();
  reportSequence++; reportController?.abort(); loading.value = false;
  setupSequence++; setupController?.abort(); setupLoading.value = false;
  configuration.value = null; report.value = null; failure.value = null; retryAvailableAt.value = 0;
  connectionRevision.value++;
  void checkConfiguration();
}
async function loadReport(refresh = false) {
  if (!canRun() || !configuration.value?.configured || setupLoading.value || refresh && refreshWait.value > 0) return;
  clearAutoRefresh();
  const requestedRange = range.value, id = ++reportSequence, controller = new AbortController();
  reportController?.abort(); reportController = controller; loading.value = true; failure.value = null;
  try {
    const response = await request<unknown>(`/api/admin/analytics/facebook?range=${requestedRange}${refresh ? '&refresh=1' : ''}`, { signal: controller.signal });
    if (!canRun() || id !== reportSequence || controller.signal.aborted) return;
    const value = parseFacebookReport(response, requestedRange);
    if (configuration.value.pageId && configuration.value.pageId !== value.page.id) throw new ApiError(403, 'facebook_analytics_page_mismatch');
    report.value = value; outdated.value = false; retryAvailableAt.value = 0; now.value = Date.now(); emit('loaded', value.range);
  } catch (error) { if (canRun() && id === reportSequence && !controller.signal.aborted) noteFailure(error); }
  finally { if (id === reportSequence) { loading.value = false; scheduleAutoRefresh(); } }
}
function suspend() {
  clearAutoRefresh();
  setupSequence++; reportSequence++; setupController?.abort(); reportController?.abort(); setupLoading.value = false; loading.value = false;
  if (report.value) outdated.value = true;
  if (clock !== undefined) window.clearInterval(clock);
  clock = undefined; observer?.disconnect();
}
function resume() {
  if (!canRun()) return;
  now.value = Date.now();
  if (clock === undefined) clock = window.setInterval(() => { now.value = Date.now(); }, 1000);
  const resize = () => { const width = chartElement.value?.clientWidth; if (width) chartWidth.value = Math.max(280, Math.min(1200, Math.round(width))); };
  resize();
  if (typeof window.ResizeObserver !== 'undefined' && chartElement.value) { observer ??= new window.ResizeObserver(resize); observer.observe(chartElement.value); }
  void checkConfiguration();
}
const visibilityChanged = () => { if (document.visibilityState === 'hidden') suspend(); else resume(); };
watch(range, () => { void loadReport(); });
onMounted(() => { mounted = true; document.addEventListener('visibilitychange', visibilityChanged); resume(); });
onActivated(() => { active = true; resume(); });
onDeactivated(() => { active = false; suspend(); });
onBeforeUnmount(() => { disposed = true; mounted = false; suspend(); document.removeEventListener('visibilitychange', visibilityChanged); });
</script>

<template>
  <main
    class="facebook-analytics"
    aria-labelledby="facebook-analytics-title"
    :aria-busy="setupLoading || loading"
  >
    <div class="fb-heading">
      <div>
        <p class="fb-eyebrow">
          META PAGE INSIGHTS
        </p><h1 id="facebook-analytics-title">
          Facebook analytics
        </h1><p class="fb-description">
          Read-only Page performance, reported audience, and monetization availability. Reports refresh automatically every 15 minutes while this dashboard is visible.
        </p>
      </div>
      <div class="fb-toolbar">
        <div
          class="fb-ranges"
          role="group"
          aria-label="Facebook report period"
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
        </div><button
          class="fb-action fb-refresh"
          type="button"
          :disabled="loading || setupLoading || refreshWait > 0 || !configuration?.configured"
          @click="loadReport(true)"
        >
          <span
            v-if="loading"
            class="fb-spinner"
            aria-hidden="true"
          />{{ loading ? 'Loading…' : 'Refresh' }}
        </button>
      </div>
    </div>
    <p
      v-if="refreshWait > 0"
      class="fb-cooldown"
      role="status"
    >
      Refresh available in {{ refreshWait }}s.
    </p>
    <FacebookConnection
      v-if="facebookAccess && session"
      :session="session"
      @changed="connectionChanged"
      @auth-required="emit('auth-required')"
    />
    <div
      v-if="failure"
      class="fb-notice fb-error"
      role="alert"
    >
      <div><h2>{{ failure.title }}</h2><p>{{ failure.message }}</p></div><a
        v-if="failure.auth"
        class="fb-action"
        href="/api/admin/login"
      >Continue with Google</a><button
        v-else
        class="fb-action"
        type="button"
        :disabled="setupLoading || loading || refreshWait > 0"
        @click="checkConfiguration"
      >
        Retry
      </button>
    </div>
    <section
      class="fb-connection"
      aria-labelledby="fb-page-title"
    >
      <div class="fb-connection-heading">
        <div>
          <p class="fb-eyebrow">
            FACEBOOK PAGE
          </p><h2
            id="fb-page-title"
            dir="auto"
          >
            {{ report?.page.name || (setupLoading ? 'Checking Page configuration…' : 'Rayan FM Page reporting') }}
          </h2>
        </div><span
          v-if="configuration"
          class="fb-configuration-label"
          :class="{ 'fb-configured': configuration.configured }"
        >{{ configuration.configured ? 'Server settings ready' : 'Setup required' }}</span>
      </div>
      <p class="fb-connection-description">
        {{ configuration?.configured ? 'Page authorization is managed securely on the server. Metric availability is verified when a report is loaded.' : configuration ? 'Complete the secure Facebook Page setup to enable reporting, then choose Retry.' : 'Checking the protected Page reporting configuration.' }}
      </p>
      <button
        v-if="configuration && !configuration.configured && !failure"
        class="fb-action fb-setup-retry"
        type="button"
        :disabled="setupLoading"
        @click="checkConfiguration"
      >
        Retry
      </button>
    </section>
    <p
      v-if="loading"
      class="fb-loading"
      role="status"
    >
      {{ report ? 'Loading the selected Facebook report…' : 'Loading Facebook Page analytics…' }}
    </p>
    <div
      v-if="stale && report"
      class="fb-notice fb-stale"
      role="status"
    >
      <div><h2>Showing the last successful report: {{ rangeLabel(report.range) }}</h2><p>{{ differentRange ? `The selected ${rangeLabel(range)} is not available yet.` : 'These figures have not been updated by the latest request.' }} Retrieved <time :datetime="report.generatedAt">{{ formatTimestamp(report.generatedAt) }}</time>.</p></div>
    </div>
    <div
      v-if="report"
      class="fb-report-context"
    >
      <p><strong>{{ report.page.name }} · {{ rangeLabel(report.range) }}</strong></p><p>Provider request dates (UTC): {{ formatDate(report.period.startDate) }} – {{ formatDate(report.period.endDate) }}</p><p class="fb-report-meta">
        <span>{{ report.period.providerTimeZone ? `Provider timezone: ${formatTimeZone(report.period.providerTimeZone)}` : 'Provider reporting timezone not verified' }}</span><span>Retrieved <time :datetime="report.generatedAt">{{ formatTimestamp(report.generatedAt) }}</time></span><span
          v-if="report.cache.cached"
          class="fb-cached"
        >Cached report</span>
      </p>
    </div>
    <div class="fb-summary">
      <section
        v-for="metric in metrics"
        :key="metric.key"
        class="fb-metric"
        :data-metric="metric.key"
        :aria-labelledby="`fb-${metric.key}`"
      >
        <h2 :id="`fb-${metric.key}`">
          {{ metric.label }}
        </h2><p>{{ formatFacebookCount(report?.summary[metric.key].value) }}</p><template v-if="report">
          <span class="fb-metric-note">{{ metricNote(metric.key, report.summary[metric.key]) }}</span><span
            v-if="report.summary[metric.key].coverage"
            class="fb-metric-coverage"
          >{{ report.summary[metric.key].coverage!.observedDays }} / {{ report.summary[metric.key].coverage!.expectedDays }} expected buckets reported</span><span
            v-if="report.summary[metric.key].asOf"
            class="fb-metric-asof"
          >As of <time :datetime="report.summary[metric.key].asOf!">{{ formatTimestamp(report.summary[metric.key].asOf) }}</time></span>
        </template>
      </section>
    </div>
    <p class="fb-semantics-note">
      Unique viewers are deduplicated within Meta’s stated audience period. Followers are a current Page snapshot. Neither is added across daily buckets.
    </p>

    <section
      class="fb-panel fb-trends"
      aria-labelledby="fb-trends-title"
    >
      <div class="fb-panel-heading">
        <div>
          <h2 id="fb-trends-title">
            Daily reported buckets
          </h2><p>Dates label the end of Meta’s reporting buckets, rather than an assumed day-start timezone.</p>
        </div><fieldset class="fb-chart-controls">
          <legend class="fb-sr-only">
            Facebook daily chart metric
          </legend><label
            v-for="metric in chartMetrics"
            :key="metric.key"
          ><input
            v-model="chartMetric"
            type="radio"
            name="facebook-daily-metric"
            :value="metric.key"
          ><span>{{ metric.label }}</span></label>
        </fieldset>
      </div>
      <p
        v-if="report?.daily.status === 'unavailable'"
        class="fb-section-note"
      >
        {{ facebookReason(report.daily.reason) }}
      </p>
      <div
        ref="chartElement"
        class="fb-chart"
      >
        <svg
          v-if="plot.points.length"
          :viewBox="`0 0 ${chartWidth} 225`"
          role="img"
          aria-labelledby="fb-chart-title fb-chart-description"
        ><title id="fb-chart-title">{{ seriesName }} by reported bucket-end date</title><desc id="fb-chart-description">Only returned bucket dates and values are shown. Gaps indicate missing dates or measurements. The daily table includes Meta’s original end timestamps.</desc><g class="fb-chart-grid"><g
          v-for="tick in plot.ticks"
          :key="tick.value"
        ><line
          :x1="plot.left"
          :x2="plot.right"
          :y1="tick.y"
          :y2="tick.y"
        /><text
          :x="plot.left - 8"
          :y="tick.y + 4"
          text-anchor="end"
        >{{ formatFacebookCount(tick.value) }}</text></g></g><path
          v-for="(segment, index) in plot.segments"
          :key="index"
          :d="segment"
          class="fb-chart-line"
        /><circle
          v-for="point in plot.points"
          :key="point.date"
          :cx="point.x"
          :cy="point.y"
          r="3.5"
          class="fb-chart-point"
        ><title>{{ formatDate(point.date) }}: {{ formatFacebookCount(point.value) }} {{ seriesName.toLowerCase() }}</title></circle><text
          v-for="date in plot.dates"
          :key="date.x"
          :x="date.x"
          y="207"
          :text-anchor="date.anchor"
          class="fb-chart-date"
        >{{ date.label }}</text></svg><p
          v-else
          class="fb-chart-empty"
        >
          {{ configuration?.configured ? 'Meta did not provide daily measurements for this metric and request window.' : 'Complete the Facebook Page setup to view reported daily buckets.' }}
        </p>
      </div>
      <details class="fb-daily-details">
        <summary>View reported daily data</summary><div
          v-if="daily.length"
          class="fb-table-scroll"
        >
          <table>
            <caption class="fb-sr-only">
              Facebook daily reporting buckets and original end timestamps
            </caption><thead>
              <tr>
                <th scope="col">
                  Bucket-end date
                </th><th scope="col">
                  End time ({{ CMS_TIME_ZONE_LABEL }})
                </th><th scope="col">
                  Views
                </th><th scope="col">
                  Unique viewers in bucket
                </th><th scope="col">
                  Engagement
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="day in daily"
                :key="day.date"
              >
                <th scope="row">
                  {{ formatDate(day.date) }}
                </th><td>
                  <time
                    :datetime="day.endTime"
                    :title="formatTimestamp(day.endTime)"
                  >{{ formatTimestamp(day.endTime) }}</time>
                </td><td>{{ formatFacebookCount(day.views) }}</td><td>{{ formatFacebookCount(day.uniqueViewers) }}</td><td>{{ formatFacebookCount(day.engagement) }}</td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="fb-table-empty"
        >
          No daily buckets have been returned.
        </p>
      </details>
      <details class="fb-monthly-details">
        <summary>Monthly groups of reported bucket-end dates</summary><p class="fb-monthly-note">
          Totals use only returned views and engagement. Months may be partial and processing gaps may exclude buckets. Missing returned measurements stay unavailable. Unique viewers and follower snapshots are not summed.
        </p><div
          v-if="monthly.length"
          class="fb-table-scroll"
        >
          <table>
            <caption class="fb-sr-only">
              Monthly groups of reported Facebook bucket-end dates
            </caption><thead>
              <tr>
                <th scope="col">
                  Month
                </th><th scope="col">
                  Reported buckets
                </th><th scope="col">
                  Views
                </th><th scope="col">
                  Engagement
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="month in monthly"
                :key="month.month"
                :data-month="month.month"
              >
                <th scope="row">
                  {{ formatFacebookMonth(month.month) }}
                </th><td>{{ formatFacebookCount(month.reportedBuckets) }}</td><td>{{ formatFacebookCount(month.views) }}</td><td>{{ formatFacebookCount(month.engagement) }}</td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="fb-table-empty"
        >
          No reported daily buckets are available to group by month.
        </p>
      </details>
    </section>

    <section
      class="fb-panel fb-posts"
      aria-labelledby="fb-posts-title"
    >
      <div class="fb-panel-heading">
        <div>
          <h2 id="fb-posts-title">
            Top posts in the returned sample
          </h2><p>Up to {{ report?.posts.limit ?? 5 }} posts published within the requested window. Measurements are lifetime readings, not totals for the selected dates.</p>
        </div>
      </div><p
        v-if="report?.posts.status === 'unavailable'"
        class="fb-section-note"
      >
        {{ facebookReason(report.posts.reason) }}
      </p><div
        v-if="report?.posts.items.length"
        class="fb-table-scroll"
      >
        <table>
          <caption class="fb-sr-only">
            Bounded sample of Facebook posts with lifetime metrics
          </caption><thead>
            <tr>
              <th scope="col">
                Post
              </th><th scope="col">
                Published
              </th><th scope="col">
                Views (lifetime)
              </th><th scope="col">
                Engagement (lifetime)
              </th><th scope="col">
                Reactions
              </th><th scope="col">
                Comments
              </th><th scope="col">
                Shares
              </th>
            </tr>
          </thead><tbody>
            <tr
              v-for="(post, index) in report.posts.items"
              :key="`${post.id}-${index}`"
            >
              <th scope="row">
                <a
                  v-if="post.url"
                  :href="post.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="auto"
                >{{ post.message.slice(0, 240) || 'View Facebook post' }}</a><span
                  v-else
                  dir="auto"
                >{{ post.message.slice(0, 240) || 'Facebook post' }}</span><span
                  v-if="post.views.status === 'unavailable' || post.engagement.status === 'unavailable'"
                  class="fb-post-unavailable"
                >{{ post.views.status === 'unavailable' ? `Views: ${facebookReason(post.views.reason)}` : '' }} {{ post.engagement.status === 'unavailable' ? `Engagement: ${facebookReason(post.engagement.reason)}` : '' }}</span>
              </th><td>{{ formatTimestamp(post.createdAt) }}</td><td>{{ formatFacebookCount(post.views.value) }}</td><td>{{ formatFacebookCount(post.engagement.value) }}</td><td>{{ formatFacebookCount(post.reactions) }}</td><td>{{ formatFacebookCount(post.comments) }}</td><td>{{ formatFacebookCount(post.shares) }}</td>
            </tr>
          </tbody>
        </table>
      </div><p
        v-else
        class="fb-table-empty"
      >
        No post rows have been returned. This is not a complete count of Page posts.
      </p><p
        v-if="report?.posts.hasMore"
        class="fb-post-coverage"
      >
        More posts exist beyond this bounded sample. Rankings apply only to the returned content.
      </p>
    </section>
    <FacebookVideoEarnings
      v-if="facebookAccess && configuration?.configured"
      :key="connectionRevision"
      :range="range"
      :page-id="configuration.pageId"
      @auth-required="emit('auth-required')"
    />
    <div class="fb-content-availability">
      <section
        v-if="!facebookAccess"
        class="fb-panel"
        aria-labelledby="fb-videos-title"
      >
        <div class="fb-panel-heading">
          <div>
            <h2 id="fb-videos-title">
              Videos
            </h2><p>Video insights availability</p>
          </div>
        </div><p
          class="fb-section-note"
          data-availability="videos"
        >
          {{ report ? facebookReason(report.videos.reason) : 'Video insights are unavailable until a supported Page report is verified.' }}
        </p>
      </section><section
        class="fb-panel"
        aria-labelledby="fb-reels-title"
      >
        <div class="fb-panel-heading">
          <div>
            <h2 id="fb-reels-title">
              Reels
            </h2><p>Reels insights availability</p>
          </div>
        </div><p
          class="fb-section-note"
          data-availability="reels"
        >
          Reels with a verified Reel permalink appear in the video report above. Lifetime plays are requested separately; A Page-wide read-only report has not been verified.
        </p>
      </section>
    </div>
    <section
      class="fb-revenue"
      aria-labelledby="fb-revenue-title"
    >
      <div class="fb-section-heading">
        <h2 id="fb-revenue-title">
          Estimated monetization
        </h2><span>Separate metrics · Estimated amounts</span>
      </div><p class="fb-revenue-note">
        Amounts are unavailable until Meta’s currency and monetary units are verified. Estimates are not confirmed payouts.
      </p><div class="fb-revenue-metrics">
        <section
          v-for="metric in revenues"
          :key="metric.key"
          class="fb-metric"
          :data-revenue="metric.key"
          :aria-labelledby="`fb-money-${metric.key}`"
        >
          <h3 :id="`fb-money-${metric.key}`">
            {{ metric.label }}
          </h3><p>{{ formatFacebookMoney(report?.revenue[metric.key]) }}</p><span class="fb-metric-note">{{ report?.revenue[metric.key].status === 'available' ? `Verified currency: ${report.revenue[metric.key].currency}` : facebookReason(report?.revenue[metric.key].reason) }}</span>
        </section>
      </div>
      <details
        v-if="report?.revenueVerification && report.financialAccess?.canManage"
        class="fb-revenue-note"
      >
        <summary>Owner-only earnings verification</summary>
        <p>These are unconverted provider values for complete daily bucket coverage, not currency amounts. Compare each metric independently against the exact Page and matching bucket dates in Meta Business Suite. Do not configure units from an unmatched or rounded total.</p>
        <ul>
          <li
            v-for="metric in revenues"
            :key="metric.key"
          >
            {{ metric.label }}: <template v-if="report.revenueVerification[metric.key]">
              {{ report.revenueVerification[metric.key]?.rawTotal }} raw units · {{ report.revenueVerification[metric.key]?.buckets }} buckets ·
              {{ formatTimestamp(report.revenueVerification[metric.key]?.firstBucketEnd ?? null) }} – {{ formatTimestamp(report.revenueVerification[metric.key]?.lastBucketEnd ?? null) }}
            </template><template v-else>
              No complete scalar series
            </template>
          </li>
        </ul>
      </details>
    </section>
    <p class="fb-source">
      Source: Meta Graph API Page Insights. A dash (—) means a reported value is unavailable, not zero.
    </p>
  </main>
</template>

<style scoped>
.facebook-analytics { min-width: 0; color: #283852; }
.fb-heading { display: flex; align-items: start; justify-content: space-between; gap: 24px; margin-bottom: 22px; }
.fb-eyebrow { margin: 0; color: #7d8aa1; font-size: .75rem; font-weight: 750; letter-spacing: .12em; line-height: 1.6; }
.fb-heading h1 { margin: 5px 0 8px; font-size: 1.65rem; font-weight: 750; letter-spacing: -.035em; line-height: 1.35; }
.fb-description { margin: 0; max-width: 65ch; color: #76859d; font-size: .875rem; line-height: 1.8; }
.fb-toolbar { display: flex; align-items: center; flex-shrink: 0; gap: 10px; margin-top: 6px; }
.fb-ranges { display: flex; padding: 3px; border: 1px solid #dce3ef; border-radius: 9px; background: #fff; }
.fb-ranges button { min-height: 36px; min-width: 64px; padding: 8px 10px; border: 0; border-radius: 6px; background: none; color: #6d7c96; font-size: .875rem; font-weight: 600; white-space: nowrap; }
.fb-ranges button[aria-pressed=true] { background: #edf1fa; color: #25397c; }
.fb-action { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 10px 14px; border: 1px solid #d4deed; border-radius: 8px; background: #fff; color: #344d80; font-size: .875rem; font-weight: 650; text-decoration: none; }
.fb-action:hover:not(:disabled) { border-color: #9badd0; background: #f8faff; }
.fb-action:disabled { opacity: .55; cursor: not-allowed; }
.fb-action:focus-visible, .fb-ranges button:focus-visible, summary:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.fb-cooldown { margin: 0 0 15px; color: #8792a6; font-size: .8125rem; text-align: right; }
.fb-spinner { width: 14px; height: 14px; border: 2px solid #25397c40; border-top-color: #25397c; border-radius: 50%; animation: fb-spin .8s linear infinite; }
.fb-notice { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin: 18px 0; padding: 17px 20px; border: 1px solid; border-radius: 9px; font-size: .875rem; line-height: 1.75; }
.fb-notice h2 { margin: 0 0 5px; font-size: .9375rem; font-weight: 700; }
.fb-notice p { margin: 0; }
.fb-notice .fb-action { flex-shrink: 0; }
.fb-error { color: #945144; background: #fff8f3; border-color: #eed5c7; }
.fb-stale { color: #8a662c; background: #fffaf0; border-color: #ecdec0; }
.fb-connection { margin-bottom: 24px; padding: 23px 25px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.fb-connection-heading { display: flex; align-items: center; justify-content: space-between; gap: 15px; }
.fb-connection h2 { margin: 6px 0 0; color: #34496d; font-size: 1.125rem; font-weight: 650; line-height: 1.6; overflow-wrap: anywhere; }
.fb-configuration-label { flex-shrink: 0; padding: 5px 10px; border-radius: 6px; background: #f4f1eb; color: #8a714b; font-size: .875rem; font-weight: 600; }
.fb-configured { background: #edf2f9; color: #536e96; }
.fb-connection-description { margin: 10px 0 0; color: #7a89a0; font-size: .875rem; line-height: 1.8; }
.fb-setup-retry { margin-top: 15px; }
.fb-loading { margin: 18px 0; color: #667c9e; font-size: .875rem; line-height: 1.8; }
.fb-report-context { margin: 24px 0 20px; color: #546785; font-size: .875rem; line-height: 1.8; }
.fb-report-context p { margin: 0; }
.fb-report-context strong { color: #344767; font-weight: 650; }
.fb-report-meta { display: flex; flex-wrap: wrap; gap: 5px 16px; margin-top: 7px !important; color: #8792a6; font-size: .8125rem; }
.fb-cached { padding: 0 7px; border-radius: 4px; color: #637b9e; background: #eaf0f9; }
.fb-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 15px; }
.fb-metric { min-width: 0; padding: 21px 20px 23px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.fb-metric h2, .fb-metric h3 { margin: 0; color: #75839b; font-size: .875rem; font-weight: 550; line-height: 1.65; }
.fb-metric > p { margin: 12px 0 0; color: #25397c; font-size: 1.9rem; font-weight: 750; line-height: 1.2; letter-spacing: -.04em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.fb-metric-note, .fb-metric-coverage, .fb-metric-asof { display: block; margin-top: 12px; color: #7d8ba1; font-size: .8125rem; line-height: 1.8; }
.fb-metric-coverage, .fb-metric-asof { margin-top: 7px; }
.fb-semantics-note { margin: 14px 0 25px; color: #7d8ba1; font-size: .8125rem; line-height: 1.8; }
.fb-panel { min-width: 0; overflow: hidden; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.fb-panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 21px 23px; border-bottom: 1px solid #edf0f6; }
.fb-panel-heading h2 { margin: 0; color: #34496d; font-size: .9375rem; font-weight: 700; line-height: 1.6; }
.fb-panel-heading p { margin: 5px 0 0; max-width: 90ch; color: #8b96a8; font-size: .8125rem; line-height: 1.7; }
.fb-section-note { margin: 0; padding: 20px 23px; color: #7d8ba1; font-size: .875rem; line-height: 1.8; }
.fb-chart-controls { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; border: 0; }
.fb-chart-controls label { position: relative; display: block; color: #7b89a0; font-size: .875rem; }
.fb-chart-controls input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.fb-chart-controls span { display: block; padding: 7px 10px; border: 1px solid transparent; border-radius: 6px; line-height: 1.5; cursor: pointer; }
.fb-chart-controls input:checked + span { color: #25397c; border-color: #dce4f1; background: #f2f5fb; }
.fb-chart-controls input:focus-visible + span { outline: 3px solid #f57e20; outline-offset: 2px; }
.fb-chart { min-height: 215px; margin: 16px 18px 0; }
.fb-chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.fb-chart-grid line { stroke: #edf0f6; stroke-width: 1; }
.fb-chart-grid text, .fb-chart-date { fill: #8c98ad; font-size: 12px; font-family: inherit; }
.fb-chart-line { fill: none; stroke: #365591; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
.fb-chart-point { fill: #fff; stroke: #365591; stroke-width: 1.8; }
.fb-chart-empty { display: flex; align-items: center; justify-content: center; min-height: 210px; margin: 0; padding: 20px; color: #8b96a8; font-size: .875rem; text-align: center; line-height: 1.8; }
.fb-daily-details, .fb-monthly-details { margin: 0 23px 20px; padding-top: 5px; }
.fb-daily-details summary, .fb-monthly-details summary { width: fit-content; padding: 9px 0; color: #4a638c; font-size: .875rem; font-weight: 600; cursor: pointer; }
.fb-daily-details .fb-table-scroll, .fb-monthly-details .fb-table-scroll { margin-top: 9px; border: 1px solid #e5eaf2; border-radius: 8px; }
.fb-monthly-note { margin: 7px 0 12px; color: #7d8ba1; font-size: .8125rem; line-height: 1.8; }
.fb-table-scroll { max-height: 420px; overflow: auto; }
.fb-table-scroll table { width: 100%; border-collapse: collapse; font-size: .875rem; line-height: 1.7; }
.fb-table-scroll th, .fb-table-scroll td { padding: 12px 22px; text-align: left; vertical-align: top; border-bottom: 1px solid #edf0f6; }
.fb-table-scroll thead th { position: sticky; top: 0; background: #fafbfd; color: #8b97ab; font-size: .875rem; font-weight: 650; white-space: nowrap; }
.fb-table-scroll tbody th { min-width: 12ch; max-width: 38ch; color: #53698a; font-weight: 500; overflow-wrap: anywhere; }
.fb-table-scroll td { color: #344a6d; font-weight: 600; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.fb-table-scroll thead th:not(:first-child) { text-align: right; }
.fb-table-scroll a { color: #46628f; text-decoration: none; }
.fb-table-scroll a:hover { text-decoration: underline; }
.fb-table-scroll tr:last-child th, .fb-table-scroll tr:last-child td { border-bottom: 0; }
.fb-table-empty { display: flex; align-items: center; justify-content: center; min-height: 110px; margin: 0; padding: 25px; color: #8b96a8; font-size: .875rem; text-align: center; line-height: 1.8; }
.fb-posts { margin-top: 24px; }
.fb-post-unavailable { display: block; margin-top: 8px; color: #8b96a8; font-size: .75rem; font-weight: 400; line-height: 1.8; }
.fb-post-coverage { margin: 0; padding: 16px 23px; color: #7d8ba1; font-size: .8125rem; line-height: 1.8; }
.fb-content-availability, .fb-revenue-metrics { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 22px; margin-top: 24px; }
.fb-revenue { margin-top: 28px; }
.fb-section-heading { display: flex; align-items: center; justify-content: space-between; gap: 15px; }
.fb-section-heading h2 { margin: 0; color: #34496d; font-size: 1.0625rem; font-weight: 700; line-height: 1.7; }
.fb-section-heading > span { color: #8792a6; font-size: .875rem; line-height: 1.7; }
.fb-revenue-note { margin: 10px 0 17px; color: #7a89a0; font-size: .875rem; line-height: 1.8; }
.fb-revenue-metrics { margin-top: 15px; }
.fb-source { margin: 20px 0 0; color: #8e9aad; font-size: .75rem; line-height: 1.8; }
.fb-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@keyframes fb-spin { to { transform: rotate(360deg); } }
@media (max-width: 1200px) { .fb-panel-heading { align-items: start; flex-direction: column; } }
@media (max-width: 1000px) { .fb-heading { flex-direction: column; gap: 17px; }.fb-toolbar { margin-top: 0; }.fb-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 700px) { .fb-heading h1 { font-size: 1.5rem; }.fb-summary { gap: 12px; }.fb-metric { padding: 18px; }.fb-metric > p { font-size: 1.7rem; }.fb-connection { padding: 20px; }.fb-notice { align-items: start; flex-direction: column; gap: 12px; }.fb-panel-heading { padding: 19px; }.fb-chart { margin-inline: 10px; }.fb-daily-details, .fb-monthly-details { margin-inline: 19px; }.fb-table-scroll th, .fb-table-scroll td { padding-inline: 19px; }.fb-content-availability, .fb-revenue-metrics { grid-template-columns: minmax(0, 1fr); gap: 16px; } }
@media (max-width: 380px) { .fb-toolbar { flex-wrap: wrap; gap: 10px; }.fb-ranges button { min-width: 60px; }.fb-summary { grid-template-columns: minmax(0, 1fr); }.fb-section-heading { align-items: start; flex-direction: column; gap: 4px; }.fb-connection-heading { align-items: start; flex-direction: column; gap: 10px; } }
@media (prefers-reduced-motion: reduce) { .fb-spinner { animation: none; } }
</style>
