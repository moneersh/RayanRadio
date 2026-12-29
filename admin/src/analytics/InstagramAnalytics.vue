<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue';
import { ApiError, request } from '../api';
import { CMS_TIME_ZONE_LABEL } from '../time';
import { countryDisplayName } from './countryPresentation';
import { formatDate, formatTimestamp, formatTimeZone } from './report';
import { formatInstagramCount, instagramReason, parseInstagramConfiguration, parseInstagramReport, type InstagramConfiguration, type InstagramMetric, type InstagramReport } from './instagramReport';
import type { AnalyticsRange } from './types';

type Failure = { title: string; message: string; auth: boolean };
const emit = defineEmits<{ (event: 'auth-required'): void; (event: 'loaded', range: AnalyticsRange): void }>();
const range = ref<AnalyticsRange>('28d');
const configuration = shallowRef<InstagramConfiguration | null>(null), report = shallowRef<InstagramReport | null>(null);
const setupLoading = ref(false), loading = ref(false), outdated = ref(false), failure = ref<Failure | null>(null);
const now = ref(Date.now()), retryAvailableAt = ref(0), chartWidth = ref(720), chartElement = ref<HTMLElement | null>(null);
let mounted = false, active = true, disposed = false, setupSequence = 0, reportSequence = 0;
let setupController: AbortController | undefined, reportController: AbortController | undefined;
let clock: number | undefined, observer: InstanceType<typeof window.ResizeObserver> | undefined;
const ranges = [{ value: '7d', label: '7 days' }, { value: '28d', label: '28 days' }, { value: '90d', label: '90 days' }] as const;
const metrics = [{ key: 'followers', label: 'Current followers' }, { key: 'views', label: 'Content views' }, { key: 'reach', label: 'Accounts reached' }, { key: 'accountsEngaged', label: 'Accounts engaged' }, { key: 'interactions', label: 'Total interactions' }, { key: 'profileViews', label: 'Profile views' }] as const;
const mediaMetrics = [{ key: 'views', label: 'Views' }, { key: 'reach', label: 'Reach' }, { key: 'interactions', label: 'Interactions' }, { key: 'likes', label: 'Likes' }, { key: 'comments', label: 'Comments' }, { key: 'saves', label: 'Saves' }, { key: 'shares', label: 'Shares' }] as const;
const contentSections = [{ key: 'media', title: 'Posts and Reels in the returned sample', description: 'A bounded sample of up to five owned posts and Reels published within the requested dates. Measurements are lifetime readings, rather than activity earned only in those dates.' }, { key: 'stories', title: 'Current Stories', description: 'A snapshot of up to five currently available Stories, normally visible for 24 hours. This is separate from the selected date range and is not a historical Stories archive.' }] as const;
const audiences = [{ key: 'followers', title: 'Follower countries' }, { key: 'reached', title: 'Reached audience countries' }, { key: 'engaged', title: 'Engaged audience countries' }] as const;
const rangeLabel = (value: AnalyticsRange) => `${Number(value.slice(0, -1))}-day request window`;
const canRun = () => mounted && active && !disposed && document.visibilityState !== 'hidden';
const differentRange = computed(() => report.value !== null && report.value.range !== range.value);
const stale = computed(() => report.value !== null && (outdated.value || differentRange.value));
const refreshWait = computed(() => {
  const serverAt = report.value?.range === range.value && report.value.cache.refreshAvailableAt ? Date.parse(report.value.cache.refreshAvailableAt) : 0;
  return Math.max(0, Math.ceil((Math.max(serverAt, retryAvailableAt.value) - now.value) / 1000));
});
const daily = computed(() => report.value?.daily.items || []);
const plot = computed(() => {
  const left = 48, right = chartWidth.value - 20, top = 18, bottom = 180;
  const maximum = Math.max(0, ...daily.value.map(day => day.reach ?? 0));
  const rawStep = maximum / 4, unit = rawStep > 0 ? Math.pow(10, Math.floor(Math.log10(rawStep))) : 1, fraction = rawStep / unit;
  const step = Math.max(1, (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * unit), ceiling = step * 4;
  const start = daily.value[0] ? Date.parse(`${daily.value[0].date}T00:00:00Z`) : 0;
  const end = daily.value.length ? Date.parse(`${daily.value[daily.value.length - 1].date}T00:00:00Z`) : start;
  const x = (date: string) => start === end ? (left + right) / 2 : left + (right - left) * (Date.parse(`${date}T00:00:00Z`) - start) / (end - start);
  const y = (value: number) => bottom - value / ceiling * (bottom - top);
  const segments: string[] = [], points: { x: number; y: number; value: number; date: string }[] = [];
  let current = '', previousDate = 0;
  daily.value.forEach(day => {
    const value = day.reach, date = Date.parse(`${day.date}T00:00:00Z`);
    if (value === null || previousDate && date - previousDate > 86400000) { if (current) segments.push(current); current = ''; }
    if (value !== null) { current += `${current ? ' L' : 'M'}${x(day.date).toFixed(2)},${y(value).toFixed(2)}`; points.push({ x: x(day.date), y: y(value), value, date: day.date }); }
    previousDate = date;
  });
  if (current) segments.push(current);
  const indices = [...new Set([0, Math.floor((daily.value.length - 1) / 2), daily.value.length - 1])].filter(index => index >= 0 && index < daily.value.length);
  return { left, right, points, segments, ticks: [0, 1, 2, 3, 4].map(index => ({ value: step * index, y: y(step * index) })), dates: indices.map(index => ({ x: x(daily.value[index].date), label: formatDate(daily.value[index].date, true), anchor: index === 0 ? 'start' : index === daily.value.length - 1 ? 'end' : 'middle' })) };
});
function metricNote(key: string, metric: InstagramMetric): string {
  if (metric.status === 'unavailable') return instagramReason(metric.reason);
  if (key === 'followers') return 'Current account total, independent of the selected dates.';
  if (key === 'reach' || key === 'accountsEngaged') return 'Meta’s deduplicated account total for the requested window. Daily audience counts are not added together.';
  return 'Reported directly by Meta for the requested window.';
}
function failureInfo(error: unknown): Failure {
  const code = error instanceof ApiError ? error.code : '';
  if (code === 'instagram_analytics_not_configured') return { title: 'Instagram reporting needs setup', message: 'Complete the secure Instagram reporting connection on the server, then retry.', auth: false };
  if (code.startsWith('instagram_') && /(token|reconnect|permission|scope|account_mismatch|page_mismatch|account_not_linked)/.test(code)) return { title: 'Instagram access needs attention', message: 'Check the linked professional account and its read-only authorization, then retry. Your Google manager sign-in is separate.', auth: false };
  if (!code.startsWith('instagram_') && error instanceof ApiError && (error.status === 401 || error.status === 403)) return { title: 'Sign in to view Instagram analytics', message: 'Your manager session needs verification. Continue with the approved Google account.', auth: true };
  if (code === 'instagram_analytics_refresh_limited' || code === 'instagram_analytics_rate_limited') return { title: 'Instagram refresh is temporarily limited', message: 'Wait before trying again. Any last successful report remains available below.', auth: false };
  return { title: 'Instagram data could not be loaded', message: error instanceof ApiError && error.status === 0 ? 'Check your connection and try again. No replacement figures have been generated.' : 'Meta could not provide a valid Instagram report. Please try again.', auth: false };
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
    const response = await request<unknown>('/api/admin/analytics/instagram/status', { signal: controller.signal });
    if (!canRun() || id !== setupSequence || controller.signal.aborted) return;
    const value = parseInstagramConfiguration(response);
    if (configuration.value?.accountId !== value.accountId || configuration.value?.pageId !== value.pageId) report.value = null;
    configuration.value = value; setupLoading.value = false;
    if (value.configured) void loadReport(); else report.value = null;
  } catch (error) { if (canRun() && id === setupSequence && !controller.signal.aborted) noteFailure(error); }
  finally { if (id === setupSequence) setupLoading.value = false; }
}
async function loadReport(refresh = false) {
  if (!canRun() || !configuration.value?.configured || setupLoading.value || refresh && refreshWait.value > 0) return;
  const requestedRange = range.value, id = ++reportSequence, controller = new AbortController();
  reportController?.abort(); reportController = controller; loading.value = true; failure.value = null;
  try {
    const response = await request<unknown>(`/api/admin/analytics/instagram?range=${requestedRange}${refresh ? '&refresh=1' : ''}`, { signal: controller.signal });
    if (!canRun() || id !== reportSequence || controller.signal.aborted) return;
    const value = parseInstagramReport(response, requestedRange);
    if (configuration.value.accountId !== value.account.id || configuration.value.pageId !== value.page.id) throw new ApiError(403, 'instagram_analytics_account_mismatch');
    report.value = value; outdated.value = false; retryAvailableAt.value = 0; now.value = Date.now(); emit('loaded', value.range);
  } catch (error) { if (canRun() && id === reportSequence && !controller.signal.aborted) noteFailure(error); }
  finally { if (id === reportSequence) loading.value = false; }
}
function suspend() {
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
    class="instagram-analytics"
    aria-labelledby="instagram-analytics-title"
    :aria-busy="setupLoading || loading"
  >
    <div class="ig-heading">
      <div>
        <p class="ig-eyebrow">
          INSTAGRAM INSIGHTS
        </p>
        <h1 id="instagram-analytics-title">
          Instagram analytics
        </h1>
        <p class="ig-description">
          Read-only account performance, content insights and reported audience.
        </p>
      </div>
      <div class="ig-toolbar">
        <div
          class="ig-ranges"
          role="group"
          aria-label="Instagram report period"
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
          class="ig-action ig-refresh"
          type="button"
          :disabled="loading || setupLoading || refreshWait > 0 || !configuration?.configured"
          @click="loadReport(true)"
        >
          <span
            v-if="loading"
            class="ig-spinner"
            aria-hidden="true"
          />{{ loading ? 'Loading…' : 'Refresh' }}
        </button>
      </div>
    </div>
    <p
      v-if="refreshWait > 0"
      class="ig-cooldown"
      role="status"
    >
      Refresh available in {{ refreshWait }}s.
    </p>
    <div
      v-if="failure"
      class="ig-notice ig-error"
      role="alert"
    >
      <div><h2>{{ failure.title }}</h2><p>{{ failure.message }}</p></div>
      <a
        v-if="failure.auth"
        class="ig-action"
        href="/api/admin/login"
      >Continue with Google</a>
      <button
        v-else
        class="ig-action"
        type="button"
        :disabled="setupLoading || loading || refreshWait > 0"
        @click="checkConfiguration"
      >
        Retry
      </button>
    </div>
    <section
      class="ig-connection"
      aria-labelledby="ig-account-title"
    >
      <div class="ig-connection-heading">
        <div>
          <p class="ig-eyebrow">
            PROFESSIONAL ACCOUNT
          </p><h2
            id="ig-account-title"
            dir="auto"
          >
            {{ report ? `@${report.account.username}` : setupLoading ? 'Checking Instagram configuration…' : 'Rayan FM Instagram reporting' }}
          </h2>
        </div>
        <span
          v-if="configuration"
          class="ig-configuration-label"
          :class="{ 'ig-configured': configuration.configured }"
        >{{ configuration.configured ? 'Server settings ready' : 'Setup required' }}</span>
      </div>
      <p
        v-if="report?.account.name"
        class="ig-account-name"
        dir="auto"
      >
        {{ report.account.name }}
      </p>
      <p class="ig-connection-description">
        {{ configuration?.configured ? 'Authorization stays securely on the server. The linked account and available measurements are verified when a report loads.' : configuration ? 'Complete the secure Instagram reporting setup, then choose Retry.' : 'Checking the protected Instagram reporting configuration.' }}
      </p>
      <button
        v-if="configuration && !configuration.configured && !failure"
        class="ig-action ig-setup-retry"
        type="button"
        :disabled="setupLoading"
        @click="checkConfiguration"
      >
        Retry
      </button>
    </section>
    <p
      v-if="loading"
      class="ig-loading"
      role="status"
    >
      {{ report ? 'Loading the selected Instagram report…' : 'Loading Instagram analytics…' }}
    </p>
    <div
      v-if="stale && report"
      class="ig-notice ig-stale"
      role="status"
    >
      <div><h2>Showing the last successful report: {{ rangeLabel(report.range) }}</h2><p>{{ differentRange ? `The selected ${rangeLabel(range)} is not available yet.` : 'These figures have not been updated by the latest request.' }} Retrieved <time :datetime="report.generatedAt">{{ formatTimestamp(report.generatedAt) }}</time>.</p></div>
    </div>
    <div
      v-if="report"
      class="ig-report-context"
    >
      <p><strong>@{{ report.account.username }} · {{ rangeLabel(report.range) }}</strong></p>
      <p>Provider request dates (UTC): {{ formatDate(report.period.startDate) }} – {{ formatDate(report.period.endDate) }}</p>
      <p class="ig-report-meta">
        <span>{{ report.period.providerTimeZone ? `Provider timezone: ${formatTimeZone(report.period.providerTimeZone)}` : 'Provider reporting timezone not verified' }}</span><span>Retrieved <time :datetime="report.generatedAt">{{ formatTimestamp(report.generatedAt) }}</time></span><span
          v-if="report.cache.cached"
          class="ig-cached"
        >Cached report</span>
      </p>
    </div>
    <div class="ig-summary">
      <section
        v-for="metric in metrics"
        :key="metric.key"
        class="ig-metric"
        :data-metric="metric.key"
        :aria-labelledby="`ig-${metric.key}`"
      >
        <h2 :id="`ig-${metric.key}`">
          {{ metric.label }}
        </h2><p>{{ formatInstagramCount(report?.summary[metric.key].value) }}</p>
        <template v-if="report">
          <span class="ig-metric-note">{{ metricNote(metric.key, report.summary[metric.key]) }}</span><span
            v-if="report.summary[metric.key].asOf"
            class="ig-metric-asof"
          >As of <time :datetime="report.summary[metric.key].asOf!">{{ formatTimestamp(report.summary[metric.key].asOf) }}</time></span>
        </template>
      </section>
    </div>
    <p class="ig-semantics-note">
      Followers are a current account snapshot. Reached and engaged accounts are reported by Meta for the full requested window; daily unique counts are never summed into those totals.
    </p>
    <section
      class="ig-panel ig-trends"
      aria-labelledby="ig-trends-title"
    >
      <div class="ig-panel-heading">
        <div>
          <h2 id="ig-trends-title">
            Daily accounts reached
          </h2><p>Dates label the end of Meta’s returned daily reporting buckets. This chart does not calculate the deduplicated full-window audience.</p>
        </div>
      </div>
      <p
        v-if="report?.daily.status === 'unavailable'"
        class="ig-section-note"
      >
        {{ instagramReason(report.daily.reason) }}
      </p>
      <div
        ref="chartElement"
        class="ig-chart"
      >
        <svg
          v-if="plot.points.length"
          :viewBox="`0 0 ${chartWidth} 225`"
          role="img"
          aria-labelledby="ig-chart-title ig-chart-description"
        >
          <title id="ig-chart-title">Accounts reached by reported bucket-end date</title><desc id="ig-chart-description">Only returned dates and reach measurements are shown. Gaps indicate missing dates or measurements. Original provider timestamps are included in the daily table.</desc>
          <g class="ig-chart-grid"><g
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
          >{{ formatInstagramCount(tick.value) }}</text></g></g>
          <path
            v-for="(segment, index) in plot.segments"
            :key="index"
            :d="segment"
            class="ig-chart-line"
          />
          <circle
            v-for="point in plot.points"
            :key="point.date"
            :cx="point.x"
            :cy="point.y"
            r="3.5"
            class="ig-chart-point"
          ><title>{{ formatDate(point.date) }}: {{ formatInstagramCount(point.value) }} accounts reached</title></circle>
          <text
            v-for="date in plot.dates"
            :key="date.x"
            :x="date.x"
            y="207"
            :text-anchor="date.anchor"
            class="ig-chart-date"
          >{{ date.label }}</text>
        </svg>
        <p
          v-else
          class="ig-chart-empty"
        >
          {{ configuration?.configured ? 'Meta did not provide daily reach measurements for this request window.' : 'Complete the Instagram setup to view reported daily buckets.' }}
        </p>
      </div>
      <details class="ig-daily-details">
        <summary>View reported daily data</summary>
        <div
          v-if="daily.length"
          class="ig-table-scroll"
        >
          <table>
            <caption class="ig-sr-only">
              Daily Instagram reach and original bucket-end timestamps
            </caption><thead>
              <tr>
                <th scope="col">
                  Bucket-end date
                </th><th scope="col">
                  End time ({{ CMS_TIME_ZONE_LABEL }})
                </th><th scope="col">
                  Accounts reached in bucket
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
                </td><td>{{ formatInstagramCount(day.reach) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p
          v-else
          class="ig-table-empty"
        >
          No daily buckets have been returned.
        </p>
      </details>
    </section>
    <section
      v-for="section in contentSections"
      :key="section.key"
      class="ig-panel ig-content"
      :data-content="section.key"
      :aria-labelledby="`ig-${section.key}-title`"
    >
      <div class="ig-panel-heading">
        <div>
          <h2 :id="`ig-${section.key}-title`">
            {{ section.title }}
          </h2><p>{{ section.description }}</p>
        </div>
      </div>
      <p
        v-if="report?.[section.key].status === 'unavailable'"
        class="ig-section-note"
      >
        {{ instagramReason(report[section.key].reason) }}
      </p>
      <div
        v-if="report?.[section.key].items.length"
        class="ig-table-scroll"
      >
        <table>
          <caption class="ig-sr-only">
            {{ section.title }} with lifetime readings
          </caption><thead>
            <tr>
              <th scope="col">
                Content
              </th><th scope="col">
                Published
              </th><th
                v-for="metric in mediaMetrics"
                :key="metric.key"
                scope="col"
              >
                {{ metric.label }} (lifetime)
              </th>
            </tr>
          </thead><tbody>
            <tr
              v-for="item in report[section.key].items"
              :key="item.id"
            >
              <th scope="row">
                <span class="ig-content-type">{{ item.productType === 'REELS' ? 'Reel' : item.productType === 'STORY' ? 'Story' : item.type === 'CAROUSEL_ALBUM' ? 'Carousel' : 'Post' }}</span><a
                  v-if="item.url"
                  :href="item.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  dir="auto"
                >{{ item.caption || 'View on Instagram' }}</a><span
                  v-else
                  dir="auto"
                >{{ item.caption || 'Instagram content' }}</span>
              </th><td><time :datetime="item.createdAt">{{ formatTimestamp(item.createdAt) }}</time></td><td
                v-for="metric in mediaMetrics"
                :key="metric.key"
              >
                <span :title="item.metrics[metric.key].status === 'unavailable' ? instagramReason(item.metrics[metric.key].reason) : undefined">{{ formatInstagramCount(item.metrics[metric.key].value) }}</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p
        v-else
        class="ig-table-empty"
      >
        {{ section.key === 'stories' ? 'No current Story rows have been returned. This is not a historical Story count.' : 'No media rows have been returned. This is not a complete count of account posts.' }}
      </p>
      <p
        v-if="report"
        class="ig-content-note"
      >
        {{ report[section.key].hasMore ? 'Additional content exists outside this returned sample. ' : '' }}Availability varies by content type. A dash means the measurement is unavailable, rather than zero.
      </p>
    </section>
    <section
      class="ig-audience"
      aria-labelledby="ig-audience-title"
    >
      <div class="ig-section-heading">
        <h2 id="ig-audience-title">
          Audience countries
        </h2>
      </div><p class="ig-audience-note">
        These partial reported distributions cover Meta’s last-30-days audience timeframe, separate from the selected report dates. They are not a complete follower total. Restricted or missing audience groups are not replaced with zero.
      </p>
      <div class="ig-audience-grid">
        <section
          v-for="audience in audiences"
          :key="audience.key"
          class="ig-panel"
          :data-audience="audience.key"
          :aria-labelledby="`ig-audience-${audience.key}`"
        >
          <div class="ig-panel-heading">
            <div>
              <h3 :id="`ig-audience-${audience.key}`">
                {{ audience.title }}
              </h3><p v-if="report">
                Last 30 days (Meta audience timeframe)
              </p>
            </div>
          </div>
          <p
            v-if="report?.audience[audience.key].status === 'unavailable'"
            class="ig-section-note"
          >
            {{ instagramReason(report.audience[audience.key].reason) }}
          </p>
          <div
            v-if="report?.audience[audience.key].items.length"
            class="ig-table-scroll"
          >
            <table>
              <caption class="ig-sr-only">
                {{ audience.title }} for Meta’s audience timeframe
              </caption><thead>
                <tr>
                  <th scope="col">
                    Country
                  </th><th scope="col">
                    Reported accounts
                  </th>
                </tr>
              </thead><tbody>
                <tr
                  v-for="item in report.audience[audience.key].items"
                  :key="item.label"
                >
                  <th
                    scope="row"
                    dir="auto"
                  >
                    {{ countryDisplayName(item.label) }}
                  </th><td>{{ formatInstagramCount(item.value) }}</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p
            v-else-if="report?.audience[audience.key].status !== 'unavailable'"
            class="ig-table-empty"
          >
            No country rows have been returned.
          </p>
        </section>
      </div>
    </section>
    <p class="ig-monetization-note">
      Monetization earnings are not provided by this Instagram Insights connection.
    </p>
    <p class="ig-source">
      Source: Meta Instagram Insights. A dash (—) means a measurement is unavailable, not zero. Content readings and current Stories are separate from account totals.
    </p>
  </main>
</template>

<style scoped>
.instagram-analytics { width: 100%; min-width: 0; color: #34496d; }
.ig-heading { display: flex; align-items: start; justify-content: space-between; gap: 24px; margin-bottom: 22px; }
.ig-eyebrow { margin: 0; color: #7d8aa1; font-size: .875rem; font-weight: 750; letter-spacing: .1em; line-height: 1.6; }
.ig-heading h1 { margin: 5px 0 8px; font-size: 1.65rem; font-weight: 750; letter-spacing: -.035em; line-height: 1.35; }
.ig-description { margin: 0; max-width: 65ch; color: #76859d; font-size: 1rem; line-height: 1.8; }
.ig-toolbar { display: flex; align-items: center; flex-shrink: 0; gap: 10px; margin-top: 6px; }
.ig-ranges { display: flex; padding: 3px; border: 1px solid #dce3ef; border-radius: 9px; background: #fff; }
.ig-ranges button { min-height: 36px; min-width: 64px; padding: 8px 10px; border: 0; border-radius: 6px; background: none; color: #6d7c96; font-size: .875rem; font-weight: 600; white-space: nowrap; }
.ig-ranges button[aria-pressed=true] { background: #edf1fa; color: #25397c; }
.ig-action { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 10px 14px; border: 1px solid #d4deed; border-radius: 8px; background: #fff; color: #344d80; font-size: .875rem; font-weight: 650; text-decoration: none; }
.ig-action:hover:not(:disabled) { border-color: #9badd0; background: #f8faff; }
.ig-action:disabled { opacity: .55; cursor: not-allowed; }
.ig-action:focus-visible, .ig-ranges button:focus-visible, summary:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.ig-cooldown { margin: 0 0 15px; color: #8792a6; font-size: .875rem; text-align: right; }
.ig-spinner { width: 14px; height: 14px; border: 2px solid #25397c40; border-top-color: #25397c; border-radius: 50%; animation: ig-spin .8s linear infinite; }
.ig-notice { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin: 18px 0; padding: 17px 20px; border: 1px solid; border-radius: 9px; font-size: .875rem; line-height: 1.75; }
.ig-notice h2 { margin: 0 0 5px; font-size: .9375rem; font-weight: 700; }
.ig-notice p { margin: 0; }
.ig-notice .ig-action { flex-shrink: 0; }
.ig-error { color: #945144; background: #fff8f3; border-color: #eed5c7; }
.ig-stale { color: #8a662c; background: #fffaf0; border-color: #ecdec0; }
.ig-connection { margin-bottom: 24px; padding: 23px 25px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.ig-connection-heading { display: flex; align-items: center; justify-content: space-between; gap: 15px; }
.ig-connection h2 { margin: 6px 0 0; color: #34496d; font-size: 1.125rem; font-weight: 650; line-height: 1.6; overflow-wrap: anywhere; }
.ig-configuration-label { flex-shrink: 0; padding: 5px 10px; border-radius: 6px; background: #f4f1eb; color: #8a714b; font-size: .875rem; font-weight: 600; }
.ig-configured { background: #edf2f9; color: #536e96; }
.ig-account-name, .ig-connection-description { margin: 10px 0 0; color: #7a89a0; font-size: .875rem; line-height: 1.8; overflow-wrap: anywhere; }
.ig-setup-retry { margin-top: 15px; }
.ig-loading { margin: 18px 0; color: #667c9e; font-size: .875rem; line-height: 1.8; }
.ig-report-context { margin: 24px 0 20px; color: #546785; font-size: .875rem; line-height: 1.8; }
.ig-report-context p { margin: 0; }
.ig-report-context strong { color: #344767; font-weight: 650; }
.ig-report-meta { display: flex; flex-wrap: wrap; gap: 5px 16px; margin-top: 7px !important; color: #8792a6; font-size: .875rem; }
.ig-cached { padding: 0 7px; border-radius: 4px; color: #637b9e; background: #eaf0f9; }
.ig-summary { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 15px; }
.ig-metric { min-width: 0; padding: 21px 20px 23px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.ig-metric h2 { margin: 0; color: #75839b; font-size: .875rem; font-weight: 550; line-height: 1.65; }
.ig-metric > p { margin: 12px 0 0; color: #25397c; font-size: 1.9rem; font-weight: 750; line-height: 1.2; letter-spacing: -.04em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.ig-metric-note, .ig-metric-asof { display: block; margin-top: 12px; color: #7d8ba1; font-size: .875rem; line-height: 1.8; }
.ig-metric-asof { margin-top: 7px; }
.ig-semantics-note, .ig-audience-note, .ig-monetization-note { margin: 14px 0 25px; color: #7d8ba1; font-size: .875rem; line-height: 1.8; }
.ig-panel { min-width: 0; overflow: hidden; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.ig-panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 21px 23px; border-bottom: 1px solid #edf0f6; }
.ig-panel-heading h2, .ig-panel-heading h3 { margin: 0; color: #34496d; font-size: .9375rem; font-weight: 700; line-height: 1.6; }
.ig-panel-heading p { margin: 5px 0 0; max-width: 90ch; color: #8b96a8; font-size: .875rem; line-height: 1.7; }
.ig-section-note { margin: 0; padding: 20px 23px; color: #7d8ba1; font-size: .875rem; line-height: 1.8; }
.ig-chart { min-height: 215px; margin: 16px 18px 0; }
.ig-chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.ig-chart-grid line { stroke: #edf0f6; stroke-width: 1; }
.ig-chart-grid text, .ig-chart-date { fill: #8c98ad; font-size: 14px; font-family: inherit; }
.ig-chart-line { fill: none; stroke: #365591; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
.ig-chart-point { fill: #fff; stroke: #365591; stroke-width: 1.8; }
.ig-chart-empty { display: flex; align-items: center; justify-content: center; min-height: 210px; margin: 0; padding: 20px; color: #8b96a8; font-size: .875rem; text-align: center; line-height: 1.8; }
.ig-daily-details { margin: 0 23px 20px; padding-top: 5px; }
.ig-daily-details summary { width: fit-content; padding: 9px 0; color: #4a638c; font-size: .875rem; font-weight: 600; cursor: pointer; }
.ig-daily-details .ig-table-scroll { margin-top: 9px; border: 1px solid #e5eaf2; border-radius: 8px; }
.ig-table-scroll { max-height: 420px; overflow: auto; }
.ig-table-scroll table { width: 100%; border-collapse: collapse; font-size: .875rem; line-height: 1.7; }
.ig-table-scroll th, .ig-table-scroll td { padding: 12px 22px; text-align: left; vertical-align: top; border-bottom: 1px solid #edf0f6; }
.ig-table-scroll thead th { position: sticky; top: 0; background: #fafbfd; color: #8b97ab; font-size: .875rem; font-weight: 650; white-space: nowrap; }
.ig-table-scroll tbody th { min-width: 12ch; max-width: 38ch; color: #53698a; font-weight: 500; overflow-wrap: anywhere; }
.ig-table-scroll td { color: #344a6d; font-weight: 600; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.ig-table-scroll thead th:not(:first-child) { text-align: right; }
.ig-table-scroll a { color: #46628f; text-decoration: none; }
.ig-table-scroll a:hover { text-decoration: underline; }
.ig-table-scroll tr:last-child th, .ig-table-scroll tr:last-child td { border-bottom: 0; }
.ig-table-empty { display: flex; align-items: center; justify-content: center; min-height: 110px; margin: 0; padding: 25px; color: #8b96a8; font-size: .875rem; text-align: center; line-height: 1.8; }
.ig-content { margin-top: 24px; }
.ig-content-type { display: block; margin-bottom: 5px; color: #8b96a8; font-size: .875rem; }
.ig-content-note { margin: 0; padding: 16px 23px; color: #7d8ba1; font-size: .875rem; line-height: 1.8; }
.ig-audience { margin-top: 28px; }
.ig-section-heading h2 { margin: 0; color: #34496d; font-size: 1.0625rem; font-weight: 700; line-height: 1.7; }
.ig-audience-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 18px; }
.ig-monetization-note { margin-top: 24px; margin-bottom: 15px; }
.ig-source { margin: 20px 0 0; color: #8e9aad; font-size: .875rem; line-height: 1.8; }
.ig-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@keyframes ig-spin { to { transform: rotate(360deg); } }
@media (max-width: 1000px) { .ig-heading { flex-direction: column; gap: 17px; }.ig-toolbar { margin-top: 0; }.ig-summary { grid-template-columns: repeat(2, minmax(0, 1fr)); }.ig-audience-grid { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 700px) { .ig-heading h1 { font-size: 1.5rem; }.ig-summary { gap: 12px; }.ig-metric { padding: 18px; }.ig-metric > p { font-size: 1.7rem; }.ig-connection { padding: 20px; }.ig-notice { align-items: start; flex-direction: column; gap: 12px; }.ig-panel-heading { padding: 19px; }.ig-chart { margin-inline: 10px; }.ig-daily-details { margin-inline: 19px; }.ig-table-scroll th, .ig-table-scroll td { padding-inline: 19px; } }
@media (max-width: 380px) { .ig-toolbar { flex-wrap: wrap; gap: 10px; }.ig-ranges button { min-width: 60px; }.ig-summary { grid-template-columns: minmax(0, 1fr); }.ig-connection-heading { align-items: start; flex-direction: column; gap: 10px; } }
@media (prefers-reduced-motion: reduce) { .ig-spinner { animation: none; } }
</style>
