<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue';
import { ApiError, request } from '../api';
import { formatCount, formatDate, formatDuration, formatTimestamp, formatTimeZone } from './report';
import { authorizationDestination, countryName, formatLikes, formatMoney, formatWatchHours, formatYouTubeMonth, groupYouTubeMonths, navigateToYouTube, parseYouTubeConnection, parseYouTubeLiveReport, parseYouTubeReport, videoHref, type YouTubeConnection, type YouTubeLiveReport, type YouTubeReport } from './youtubeReport';
import type { AnalyticsRange } from './types';

type Failure = { title: string; message: string; auth: boolean; reconnect: boolean; setup: boolean };
type DailyMetric = 'views' | 'estimatedMinutesWatched' | 'subscribersGained' | 'subscribersLost';
const emit = defineEmits<{ (event: 'auth-required'): void; (event: 'loaded', range: AnalyticsRange): void }>();
const range = ref<AnalyticsRange>('28d');
const connection = shallowRef<YouTubeConnection | null>(null);
const report = shallowRef<YouTubeReport | null>(null);
const live = shallowRef<YouTubeLiveReport | null>(null);
const connectionLoading = ref(false), loading = ref(false), connecting = ref(false), liveLoading = ref(false);
const failure = ref<Failure | null>(null), liveFailure = ref<Failure | null>(null);
const reportOutdated = ref(false), liveOutdated = ref(false);
const includeMonetary = ref(false);
const disconnectNotice = ref('');
const now = ref(Date.now()), retryAvailableAt = ref(0);
const chartMetric = ref<DailyMetric>('views'), chartWidth = ref(720);
const chartElement = ref<HTMLElement | null>(null);
let mounted = false, active = true, disposed = false;
let statusSequence = 0, reportSequence = 0, connectSequence = 0, liveSequence = 0;
let statusController: AbortController | undefined, reportController: AbortController | undefined, connectController: AbortController | undefined, liveController: AbortController | undefined;
let clock: number | undefined, livePoll: number | undefined, liveNextAt = 0;
let observer: InstanceType<typeof window.ResizeObserver> | undefined;
const ranges = [{ value: '7d', label: '7 days' }, { value: '28d', label: '28 days' }, { value: '90d', label: '90 days' }] as const;
const summaryMetrics = [
  { key: 'views', label: 'Video views', format: 'count' },
  { key: 'estimatedMinutesWatched', label: 'Watch hours', format: 'hours' },
  { key: 'subscribersGained', label: 'Subscribers gained', format: 'count' },
  { key: 'subscribersLost', label: 'Subscribers lost', format: 'count' },
  { key: 'averageViewDuration', label: 'Avg. view duration', format: 'duration' },
  { key: 'likes', label: 'Likes', format: 'likes' },
  { key: 'comments', label: 'Comments', format: 'count' },
] as const;
const revenueMetrics = [
  { key: 'estimatedRevenue', label: 'Estimated revenue', hint: 'Estimated net revenue from supported sources' },
  { key: 'estimatedAdRevenue', label: 'Estimated ad revenue', hint: 'Estimated net advertising revenue' },
  { key: 'cpm', label: 'CPM', hint: 'Gross revenue per 1,000 ad impressions' },
  { key: 'playbackBasedCpm', label: 'Playback-based CPM', hint: 'Gross revenue per 1,000 monetized playbacks' },
  { key: 'monetizedPlaybacks', label: 'Monetized playbacks', hint: 'Playbacks with at least one ad impression' },
  { key: 'rpm', label: 'Effective RPM', hint: 'Estimated revenue ÷ video views × 1,000' },
] as const;
const chartMetrics: { key: DailyMetric; label: string }[] = [{ key: 'views', label: 'Views' }, { key: 'estimatedMinutesWatched', label: 'Watch hours' }, { key: 'subscribersGained', label: 'Subscribers gained' }, { key: 'subscribersLost', label: 'Subscribers lost' }];
const selectedDifferentRange = computed(() => report.value !== null && report.value.range !== range.value);
const showStale = computed(() => report.value !== null && (reportOutdated.value || selectedDifferentRange.value));
const needsReconnect = computed(() => Boolean(failure.value?.reconnect || liveFailure.value?.reconnect));
const liveStale = computed(() => live.value !== null && (liveOutdated.value || now.value - Date.parse(live.value.generatedAt) >= 120000));
const refreshWait = computed(() => {
  const serverAt = report.value?.range === range.value && report.value.cache.refreshAvailableAt ? Date.parse(report.value.cache.refreshAvailableAt) : 0;
  return Math.max(0, Math.ceil((Math.max(serverAt, retryAvailableAt.value) - now.value) / 1000));
});
const hasActivity = computed(() => report.value !== null && Object.values(report.value.summary).some(value => value !== null && value > 0));
const knownZero = computed(() => report.value !== null && Object.values(report.value.summary).every(value => value === 0) && !hasActivity.value);
const hasLikeAdjustments = computed(() => report.value !== null && ((report.value.summary.likes !== null && report.value.summary.likes < 0) || report.value.videos.some(video => video.likes !== null && video.likes < 0)));
const revenueExplanation = computed(() => {
  const revenue = report.value?.revenue;
  if (!revenue) return 'Revenue figures appear only when YouTube returns an authorized monetary report.';
  if (revenue.status === 'available') return 'YouTube revenue figures are estimates, not final payouts. Missing values remain unavailable.';
  if (revenue.reason === 'monetary_scope_required') return 'Estimated revenue access has not been granted. Reconnect YouTube with revenue reports enabled to request it.';
  if (revenue.reason === 'no_data') return 'YouTube returned no monetary rows for this period. Revenue is unavailable, rather than confirmed zero.';
  return 'YouTube did not provide monetary reports for this channel and period. Check channel permissions and revenue eligibility; this does not mean revenue was zero.';
});
const seriesName = computed(() => chartMetrics.find(item => item.key === chartMetric.value)!.label);
const chartDaily = computed(() => report.value?.daily || []);
const monthly = computed(() => groupYouTubeMonths(chartDaily.value));
const dayValue = (day: YouTubeReport['daily'][number]): number | null => day[chartMetric.value] === null ? null : chartMetric.value === 'estimatedMinutesWatched' ? day.estimatedMinutesWatched! / 60 : day[chartMetric.value];
const plot = computed(() => {
  const width = chartWidth.value, left = 48, right = width - 18, top = 18, bottom = 180;
  const maximum = Math.max(0, ...chartDaily.value.map(day => dayValue(day) ?? 0));
  const rawStep = maximum / 4, unit = rawStep > 0 ? Math.pow(10, Math.floor(Math.log10(rawStep))) : 1, fraction = rawStep / unit;
  const step = Math.max(chartMetric.value === 'estimatedMinutesWatched' ? .01 : 1, (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * unit), ceiling = step * 4;
  const start = chartDaily.value[0] ? Date.parse(`${chartDaily.value[0].date}T00:00:00Z`) : 0;
  const end = chartDaily.value.length ? Date.parse(`${chartDaily.value[chartDaily.value.length - 1].date}T00:00:00Z`) : start;
  const x = (date: string) => start === end ? (left + right) / 2 : left + (right - left) * (Date.parse(`${date}T00:00:00Z`) - start) / (end - start);
  const y = (value: number) => bottom - value / ceiling * (bottom - top);
  const segments: string[] = [], points: { x: number; y: number; value: number; date: string }[] = [];
  let current = '', previousDate = 0;
  chartDaily.value.forEach(day => {
    const value = dayValue(day), date = Date.parse(`${day.date}T00:00:00Z`);
    if (value === null || (previousDate && date - previousDate > 86400000)) { if (current) segments.push(current); current = ''; }
    if (value !== null) {
      current += `${current ? ' L' : 'M'}${x(day.date).toFixed(2)},${y(value).toFixed(2)}`;
      points.push({ x: x(day.date), y: y(value), value, date: day.date });
    }
    previousDate = date;
  });
  if (current) segments.push(current);
  const dateIndices = [...new Set([0, Math.floor((chartDaily.value.length - 1) / 2), chartDaily.value.length - 1])].filter(index => index >= 0 && index < chartDaily.value.length);
  return { left, right, segments, points, ticks: [0, 1, 2, 3, 4].map(index => ({ value: step * index, y: y(step * index) })), dates: dateIndices.map(index => ({ x: x(chartDaily.value[index].date), label: formatDate(chartDaily.value[index].date, true), anchor: index === 0 ? 'start' : index === chartDaily.value.length - 1 ? 'end' : 'middle' })) };
});
const formatChartValue = (value: number) => chartMetric.value === 'estimatedMinutesWatched' && value > 0 && value < .01 ? '<0.01' : new Intl.NumberFormat('en', { maximumFractionDigits: chartMetric.value === 'estimatedMinutesWatched' ? 2 : 0 }).format(value);
const rangeLabel = (value: AnalyticsRange) => `${Number(value.slice(0, -1))} completed days`;
const canRun = () => mounted && active && !disposed && document.visibilityState !== 'hidden';

function failureInfo(error: unknown): Failure {
  const code = error instanceof ApiError ? error.code : '';
  const base = { auth: false, reconnect: false, setup: false };
  if (code.endsWith('_not_configured')) return { ...base, setup: true, title: 'YouTube connection needs setup', message: 'Finish configuring YouTube authorization for this CMS before requesting channel reports.' };
  if (['youtube_analytics_not_connected', 'youtube_analytics_reconnect_required', 'youtube_analytics_scope_required'].includes(code) || code.startsWith('youtube_oauth_') && /(reconnect|required|scope|not_connected)/.test(code)) return { ...base, reconnect: true, title: 'Connect YouTube to continue', message: 'The channel connection needs authorization. Reconnect using the account with access to the Rayan FM YouTube channel.' };
  if (code === 'youtube_analytics_channel_mismatch') return { ...base, reconnect: true, title: 'The connected channel needs attention', message: 'The authorized channel does not match the channel configured for Rayan FM. Reconnect with the correct channel account.' };
  if (code === 'youtube_analytics_permission_denied') return { ...base, reconnect: true, title: 'YouTube report access needs attention', message: 'YouTube did not allow these reports. Check the channel account permissions and reconnect. Your CMS sign-in is still separate.' };
  if (!code.startsWith('youtube_') && error instanceof ApiError && (error.status === 401 || error.status === 403)) return { ...base, auth: true, title: 'Sign in to view YouTube analytics', message: 'Your manager session needs verification. Continue with the approved Google account.' };
  if (code === 'youtube_analytics_refresh_limited' || code === 'youtube_analytics_rate_limited') return { ...base, title: 'YouTube refresh is temporarily limited', message: 'Wait before trying again. Any last successful report remains available below.' };
  if (code === 'youtube_analytics_timeout') return { ...base, title: 'The YouTube request timed out', message: 'YouTube did not return the report in time. Please try again.' };
  return { ...base, title: 'YouTube data could not be loaded', message: error instanceof ApiError && error.status === 0 ? 'Check your connection and try again. No replacement figures have been generated.' : 'The CMS could not retrieve a valid YouTube response. Please try again.' };
}

function noteFailure(error: unknown, updateRetry = true): Failure {
  const value = failureInfo(error);
  if (value.auth) emit('auth-required');
  const retry = error instanceof ApiError ? error.retryAfterSeconds : undefined;
  if (updateRetry && typeof retry === 'number' && Number.isFinite(retry) && retry > 0 && retry <= 3600) retryAvailableAt.value = Date.now() + retry * 1000;
  return value;
}

async function checkConnection() {
  if (!canRun() || connectionLoading.value || connecting.value) return;
  const id = ++statusSequence, controller = new AbortController();
  statusController?.abort(); statusController = controller;
  connectionLoading.value = true;
  failure.value = null;
  try {
    const value = parseYouTubeConnection(await request<unknown>('/api/admin/oauth/youtube/status', { signal: controller.signal }));
    if (!canRun() || id !== statusSequence || controller.signal.aborted) return;
    if (connection.value?.channel?.id !== value.channel?.id) { report.value = null; live.value = null; }
    connection.value = value;
    if (value.connected) includeMonetary.value = value.monetary;
    connectionLoading.value = false;
    if (value.configured && value.connected) { void loadReport(); void loadLive(); }
    else { report.value = null; live.value = null; clearLivePoll(); }
  } catch (error) {
    if (canRun() && id === statusSequence && !controller.signal.aborted) { failure.value = noteFailure(error); reportOutdated.value = true; }
  } finally { if (id === statusSequence) connectionLoading.value = false; }
}

async function loadReport(refresh = false) {
  if (!canRun() || !connection.value?.configured || !connection.value.connected || connectionLoading.value || connecting.value || (refresh && refreshWait.value > 0)) return;
  const requestedRange = range.value, id = ++reportSequence, controller = new AbortController();
  reportController?.abort(); reportController = controller;
  loading.value = true; failure.value = null;
  try {
    const value = parseYouTubeReport(await request<unknown>(`/api/admin/analytics/youtube?range=${requestedRange}${refresh ? '&refresh=1' : ''}`, { signal: controller.signal }), requestedRange);
    if (!canRun() || id !== reportSequence || controller.signal.aborted) return;
    if (connection.value.channel && connection.value.channel.id !== value.channelId) throw new ApiError(403, 'youtube_analytics_channel_mismatch');
    report.value = value; reportOutdated.value = false; retryAvailableAt.value = 0; now.value = Date.now();
    emit('loaded', value.range);
  } catch (error) {
    if (canRun() && id === reportSequence && !controller.signal.aborted) { failure.value = noteFailure(error); reportOutdated.value = true; if (failure.value.reconnect) { report.value = null; live.value = null; clearLivePoll(); } }
  } finally { if (id === reportSequence) loading.value = false; }
}

async function connectYouTube() {
  if (!canRun() || connecting.value || connectionLoading.value || !connection.value?.configured) return;
  const id = ++connectSequence, controller = new AbortController();
  connectController?.abort(); connectController = controller;
  connecting.value = true; failure.value = null;
  let navigating = false;
  try {
    const session = await request<{ csrfToken?: string }>('/api/admin/session', { signal: controller.signal });
    if (!canRun() || id !== connectSequence || controller.signal.aborted) return;
    if (typeof session.csrfToken !== 'string' || !session.csrfToken) throw new ApiError(401, 'sign_in_required');
    const result = await request<{ authorizationUrl?: string }>('/api/admin/oauth/youtube/connect', {
      method: 'POST', signal: controller.signal,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken }, body: JSON.stringify({ monetary: includeMonetary.value }),
    });
    if (!canRun() || id !== connectSequence || controller.signal.aborted) return;
    const destination = authorizationDestination(result.authorizationUrl);
    if (!destination) throw new ApiError(502, 'youtube_analytics_invalid_response');
    navigateToYouTube(destination); navigating = true;
  } catch (error) {
    if (canRun() && id === connectSequence && !controller.signal.aborted) failure.value = noteFailure(error);
  } finally { if (id === connectSequence && !navigating) { connecting.value = false; scheduleLive(); } }
}

async function disconnectYouTube() {
  if (!canRun() || connecting.value || connectionLoading.value) return;
  if (!window.confirm('Disconnect YouTube reporting and remove its saved authorization and reports? This does not delete videos or change your Google account.')) return;
  const id = ++connectSequence, controller = new AbortController();
  connectController?.abort(); connectController = controller;
  connecting.value = true; failure.value = null; disconnectNotice.value = '';
  reportSequence++; liveSequence++;
  reportController?.abort(); liveController?.abort();
  loading.value = false; liveLoading.value = false; clearLivePoll();
  try {
    const session = await request<{ csrfToken?: string }>('/api/admin/session', { signal: controller.signal });
    if (!canRun() || id !== connectSequence || controller.signal.aborted) return;
    if (!session.csrfToken) throw new ApiError(401, 'sign_in_required');
    const result = await request<{ connected: false; removed: boolean; revoked: boolean }>('/api/admin/oauth/youtube/connection', {
      method: 'DELETE', signal: controller.signal, headers: { 'X-CSRF-Token': session.csrfToken },
    });
    if (!canRun() || id !== connectSequence || controller.signal.aborted) return;
    if (result.connected !== false || typeof result.removed !== 'boolean' || typeof result.revoked !== 'boolean') throw new ApiError(502, 'youtube_analytics_invalid_response');
    report.value = null; live.value = null; liveFailure.value = null;
    if (connection.value) connection.value = { ...connection.value, connected: false, channel: null, scopes: [], monetary: false, connectedAt: null };
    disconnectNotice.value = result.revoked
      ? 'YouTube access revoked and saved CMS connection removed.'
      : 'No saved CMS connection remains. Check Google permissions to remove any remaining authorization.';
  } catch (error) {
    if (canRun() && id === connectSequence && !controller.signal.aborted) { failure.value = noteFailure(error); reportOutdated.value = true; liveOutdated.value = true; }
  } finally {
    if (id === connectSequence) { connecting.value = false; scheduleLive(); }
  }
}

function clearLivePoll() { if (livePoll !== undefined) window.clearTimeout(livePoll); livePoll = undefined; }
function scheduleLive() {
  clearLivePoll();
  if (!canRun() || !connection.value?.connected || liveLoading.value || liveFailure.value?.auth || liveFailure.value?.reconnect) return;
  livePoll = window.setTimeout(() => { livePoll = undefined; void loadLive(); }, Math.max(0, liveNextAt - Date.now()));
}
async function loadLive() {
  if (!canRun() || !connection.value?.configured || !connection.value.connected || liveLoading.value || connecting.value) return;
  const id = ++liveSequence, controller = new AbortController();
  liveController?.abort(); liveController = controller;
  liveLoading.value = true; liveFailure.value = null; liveNextAt = Date.now() + 30000; clearLivePoll();
  try {
    const value = parseYouTubeLiveReport(await request<unknown>('/api/admin/analytics/youtube/live', { signal: controller.signal }));
    if (!canRun() || id !== liveSequence || controller.signal.aborted) return;
    live.value = value; liveOutdated.value = false;
    if (value.status === 'unavailable' && value.reason) {
      const issue = failureInfo(new ApiError(502, value.reason));
      if (issue.reconnect || issue.setup) liveFailure.value = issue;
    }
  } catch (error) {
    if (canRun() && id === liveSequence && !controller.signal.aborted) {
      liveFailure.value = noteFailure(error, false); liveOutdated.value = true;
      const retry = error instanceof ApiError ? error.retryAfterSeconds : undefined;
      if (typeof retry === 'number' && Number.isFinite(retry) && retry > 0 && retry <= 3600) liveNextAt = Math.max(liveNextAt, Date.now() + retry * 1000);
    }
  } finally { if (id === liveSequence) { liveLoading.value = false; scheduleLive(); } }
}

function suspend() {
  statusSequence++; reportSequence++; connectSequence++; liveSequence++;
  statusController?.abort(); reportController?.abort(); connectController?.abort(); liveController?.abort();
  connectionLoading.value = false; loading.value = false; connecting.value = false; liveLoading.value = false;
  if (report.value) reportOutdated.value = true;
  if (live.value) liveOutdated.value = true;
  if (clock !== undefined) window.clearInterval(clock);
  clock = undefined; clearLivePoll(); observer?.disconnect();
}
function resume() {
  if (!canRun()) return;
  now.value = Date.now();
  if (clock === undefined) clock = window.setInterval(() => { now.value = Date.now(); }, 1000);
  const resize = () => { const width = chartElement.value?.clientWidth; if (width) chartWidth.value = Math.max(280, Math.min(1200, Math.round(width))); };
  resize();
  if (typeof window.ResizeObserver !== 'undefined' && chartElement.value) { observer ??= new window.ResizeObserver(resize); observer.observe(chartElement.value); }
  void checkConnection();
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
    class="youtube-analytics"
    aria-labelledby="youtube-analytics-title"
    :aria-busy="loading || connectionLoading || connecting"
  >
    <div class="yt-heading">
      <div>
        <p class="yt-eyebrow">
          YOUTUBE ANALYTICS
        </p><h1 id="youtube-analytics-title">
          YouTube analytics
        </h1><p class="yt-description">
          Channel performance, audience, and estimated revenue for Rayan FM.
        </p>
      </div>
      <div class="yt-toolbar">
        <div
          class="yt-ranges"
          role="group"
          aria-label="YouTube report period"
        >
          <button
            v-for="option in ranges"
            :key="option.value"
            type="button"
            :aria-pressed="range === option.value"
            :disabled="connecting"
            @click="range = option.value"
          >
            {{ option.label }}
          </button>
        </div>
        <button
          class="yt-action yt-refresh"
          type="button"
          :disabled="loading || connectionLoading || connecting || refreshWait > 0 || !connection?.connected"
          @click="loadReport(true)"
        >
          <span
            v-if="loading"
            class="yt-spinner"
            aria-hidden="true"
          />{{ loading ? 'Loading…' : 'Refresh' }}
        </button>
      </div>
    </div>
    <p
      v-if="refreshWait > 0"
      class="yt-cooldown"
      role="status"
    >
      Refresh available in {{ refreshWait }}s.
    </p>
    <div
      v-if="failure"
      class="yt-notice yt-error"
      role="alert"
    >
      <div><h2>{{ failure.title }}</h2><p>{{ failure.message }}</p></div>
      <a
        v-if="failure.auth"
        class="yt-action"
        href="/api/admin/login"
      >Continue with Google</a>
      <button
        v-else-if="!failure.setup && !failure.reconnect"
        class="yt-action"
        type="button"
        :disabled="connectionLoading || loading || connecting || refreshWait > 0"
        @click="checkConnection"
      >
        Retry
      </button>
    </div>
    <section
      class="yt-connection"
      aria-labelledby="yt-connection-title"
    >
      <div class="yt-connection-heading">
        <div>
          <p class="yt-eyebrow">
            CHANNEL CONNECTION
          </p><h2 id="yt-connection-title">
            {{ connection?.channel?.title || (connectionLoading ? 'Checking YouTube connection…' : 'Connect the Rayan FM channel') }}
          </h2>
        </div><span
          v-if="connection?.connected"
          class="yt-connected"
        >Connected</span>
      </div>
      <p
        v-if="disconnectNotice"
        role="status"
        class="yt-connection-description"
      >
        {{ disconnectNotice }}
      </p>
      <template v-if="connection && !connection.configured">
        <p class="yt-setup">
          YouTube authorization is not configured for this CMS. Finish the Google OAuth connection settings to enable channel reports.
        </p>
        <button
          type="button"
          class="yt-action yt-disconnect"
          :disabled="connecting || connectionLoading"
          @click="disconnectYouTube"
        >
          Remove any saved connection
        </button>
      </template>
      <template v-else-if="connection?.configured">
        <p class="yt-connection-description">
          {{ connection.connected ? `Read-only channel access · ${connection.monetary ? 'Revenue permission granted' : 'Revenue permission not granted'}` : 'Authorize the account that owns or has access to the Rayan FM YouTube channel. This is separate from your CMS sign-in.' }}
        </p>
        <details
          class="yt-connection-settings"
          :open="!connection.connected || needsReconnect"
        >
          <summary>{{ connection.connected ? 'Connection settings' : 'Connect YouTube' }}</summary>
          <p>Google will ask which channel and read-only permissions to authorize. Revenue access does not guarantee that YouTube will provide monetary reports.</p>
          <p>
            We store an encrypted refresh token and channel connection details to retrieve reports.
            <a
              href="https://rayanfm.net/en/privacy-policy/#privacy-google"
              target="_blank"
              rel="noopener noreferrer"
            >Privacy policy and data deletion</a>.
            <a
              href="https://security.google.com/settings/security/permissions"
              target="_blank"
              rel="noopener noreferrer"
            >Manage Google permissions</a>.
          </p>
          <label class="yt-scope-choice"><input
            v-model="includeMonetary"
            type="checkbox"
            :disabled="connecting || connectionLoading"
          ><span>Include estimated revenue and advertising reports</span></label>
          <button
            class="yt-action yt-connect"
            type="button"
            :disabled="connecting || connectionLoading"
            @click="connectYouTube"
          >
            {{ connecting ? 'Continuing to Google…' : connection.connected ? 'Reconnect YouTube' : 'Connect YouTube' }}
          </button>
          <button
            type="button"
            class="yt-action yt-disconnect"
            :disabled="connecting || connectionLoading"
            @click="disconnectYouTube"
          >
            Disconnect and remove saved data
          </button>
        </details>
      </template>
      <p
        v-else
        class="yt-connection-description"
      >
        {{ connectionLoading ? 'Checking the protected channel connection…' : 'Connection details are unavailable. Retry when your manager session is verified.' }}
      </p>
    </section>

    <section
      class="yt-panel yt-live"
      aria-labelledby="yt-live-title"
      :aria-busy="liveLoading"
    >
      <div class="yt-panel-heading">
        <div>
          <h2 id="yt-live-title">
            YouTube livestreams
          </h2><p>Live viewers are separate from the historical report period. Checks every 30 seconds while this view is open.</p>
        </div><span
          v-if="liveLoading"
          class="yt-live-check"
          role="status"
        >Checking…</span>
      </div>
      <div
        v-if="liveFailure"
        class="yt-live-message yt-live-error"
        role="alert"
      >
        <p>{{ liveFailure.message }}</p><a
          v-if="liveFailure.auth"
          href="/api/admin/login"
        >Continue with Google</a>
      </div>
      <p
        v-if="liveStale"
        class="yt-live-message yt-live-stale"
      >
        Showing the last successful livestream check. These are not current live readings.
      </p>
      <div
        v-if="live?.status === 'available' && live.streams.length"
        class="yt-live-streams"
      >
        <article
          v-for="stream in live.streams"
          :key="stream.videoId"
          class="yt-live-stream"
        >
          <div>
            <h3>
              <a
                v-if="videoHref(stream.videoId)"
                :href="videoHref(stream.videoId)!"
                target="_blank"
                rel="noopener noreferrer"
                dir="auto"
              >{{ stream.title || stream.videoId }}</a><span
                v-else
                dir="auto"
              >{{ stream.title || 'YouTube livestream' }}</span>
            </h3><p v-if="stream.actualStartTime">
              Started {{ formatTimestamp(stream.actualStartTime) }}
            </p>
          </div><div class="yt-concurrent">
            <span>{{ liveStale ? 'Last reported viewers' : 'Concurrent viewers' }}</span><strong>{{ formatCount(stream.concurrentViewers) }}</strong>
          </div>
        </article>
      </div>
      <p
        v-else
        class="yt-live-empty"
      >
        {{ live?.status === 'available' ? liveStale ? 'The last check found no active livestream.' : 'No active livestream.' : !connection?.connected ? 'Connect YouTube to check for active livestreams.' : liveLoading && !live ? 'Checking for active livestreams…' : 'Livestream status is unavailable. No viewer count has been assumed.' }}
      </p>
      <p
        v-if="live"
        class="yt-live-timestamp"
      >
        {{ liveStale ? 'Last successful check' : 'Checked' }} <time :datetime="live.generatedAt">{{ formatTimestamp(live.generatedAt) }}</time>
      </p>
    </section>

    <p
      v-if="loading"
      class="yt-loading"
      role="status"
    >
      {{ report ? 'Loading the selected YouTube report…' : 'Loading YouTube channel analytics…' }}
    </p>
    <div
      v-if="showStale && report"
      class="yt-notice yt-stale"
      role="status"
    >
      <div><h2>Showing the last successful report: {{ rangeLabel(report.range) }}</h2><p>{{ selectedDifferentRange ? `The selected ${rangeLabel(range)} report is not available yet.` : 'These figures have not been updated by the latest request.' }} Retrieved <time :datetime="report.generatedAt">{{ formatTimestamp(report.generatedAt) }}</time>.</p></div>
    </div>
    <div
      v-if="report"
      class="yt-report-context"
    >
      <p><strong>{{ report.channel.title }} · {{ rangeLabel(report.range) }}</strong> · {{ formatDate(report.period.startDate) }} – {{ formatDate(report.period.endDate) }}</p><p class="yt-report-meta">
        <span>YouTube timezone: {{ formatTimeZone(report.period.timeZone) }}</span><span>Retrieved <time :datetime="report.generatedAt">{{ formatTimestamp(report.generatedAt) }}</time></span><span
          v-if="report.cache.cached"
          class="yt-cached"
        >Cached report</span>
      </p>
    </div>
    <p class="yt-lag-note">
      YouTube reports can lag behind the selected dates. Missing days and withheld audience data are not assumed to be zero.
    </p>
    <p
      v-if="knownZero"
      class="yt-zero-notice"
    >
      YouTube returned zero activity for the available summary metrics in this report.
    </p>
    <div class="yt-summary">
      <section
        v-for="metric in summaryMetrics"
        :key="metric.key"
        class="yt-metric"
        :data-metric="metric.key"
        :aria-labelledby="`yt-${metric.key}`"
      >
        <h2 :id="`yt-${metric.key}`">
          {{ metric.label }}
        </h2><p>{{ metric.format === 'hours' ? formatWatchHours(report?.summary[metric.key]) : metric.format === 'duration' ? formatDuration(report?.summary[metric.key]) : metric.format === 'likes' ? formatLikes(report?.summary[metric.key]) : formatCount(report?.summary[metric.key]) }}</p>
      </section>
    </div>

    <p
      v-if="hasLikeAdjustments"
      class="yt-like-adjustment-note"
    >
      Signed like counts reflect adjustments reported by YouTube.
    </p>

    <section
      class="yt-revenue"
      aria-labelledby="yt-revenue-title"
    >
      <div class="yt-section-heading">
        <h2 id="yt-revenue-title">
          Estimated revenue
        </h2><span>{{ report?.revenue.status === 'available' ? 'USD · Estimates' : 'Revenue unavailable' }}</span>
      </div>
      <p
        class="yt-revenue-note"
        :class="{ 'yt-revenue-unavailable': report && report.revenue.status !== 'available' }"
      >
        {{ revenueExplanation }}
      </p>
      <div class="yt-revenue-metrics">
        <section
          v-for="metric in revenueMetrics"
          :key="metric.key"
          class="yt-metric yt-money-metric"
          :data-revenue="metric.key"
          :aria-labelledby="`yt-revenue-${metric.key}`"
        >
          <h3 :id="`yt-revenue-${metric.key}`">
            {{ metric.label }}
          </h3><p>{{ metric.key === 'monetizedPlaybacks' ? formatCount(report?.revenue[metric.key]) : formatMoney(report?.revenue[metric.key]) }}</p><span>{{ metric.hint }}</span>
        </section>
      </div>
    </section>

    <section
      class="yt-panel yt-trends"
      aria-labelledby="yt-trends-title"
    >
      <div class="yt-panel-heading">
        <div>
          <h2 id="yt-trends-title">
            Daily performance
          </h2><p>Only dates and values returned by YouTube are shown.</p>
        </div><fieldset class="yt-chart-controls">
          <legend class="yt-sr-only">
            Daily chart metric
          </legend><label
            v-for="metric in chartMetrics"
            :key="metric.key"
          ><input
            v-model="chartMetric"
            type="radio"
            name="youtube-daily-metric"
            :value="metric.key"
          ><span>{{ metric.label }}</span></label>
        </fieldset>
      </div>
      <div
        ref="chartElement"
        class="yt-chart"
      >
        <svg
          v-if="plot.points.length"
          :viewBox="`0 0 ${chartWidth} 225`"
          role="img"
          aria-labelledby="yt-chart-title yt-chart-description"
        ><title id="yt-chart-title">{{ seriesName }} by day</title><desc id="yt-chart-description">Returned daily values for {{ report ? rangeLabel(report.range) : 'the selected report' }}. Gaps indicate missing dates or measurements. An accessible daily data table follows.</desc><g class="yt-chart-grid"><g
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
        >{{ formatChartValue(tick.value) }}</text></g></g><path
          v-for="(segment, index) in plot.segments"
          :key="index"
          :d="segment"
          class="yt-chart-line"
        /><circle
          v-for="point in plot.points"
          :key="point.date"
          :cx="point.x"
          :cy="point.y"
          r="3.5"
          class="yt-chart-point"
        ><title>{{ formatDate(point.date) }}: {{ formatChartValue(point.value) }} {{ seriesName.toLowerCase() }}</title></circle><text
          v-for="date in plot.dates"
          :key="date.x"
          :x="date.x"
          y="207"
          :text-anchor="date.anchor"
          class="yt-chart-date"
        >{{ date.label }}</text></svg>
        <p
          v-else
          class="yt-chart-empty"
        >
          {{ !connection?.connected ? 'Connect your YouTube channel to view daily performance.' : 'YouTube did not provide daily measurements for this metric and period.' }}
        </p>
      </div>
      <details class="yt-daily-details">
        <summary>View daily data table</summary><div
          v-if="report?.daily.length"
          class="yt-table-scroll"
        >
          <table>
            <caption class="yt-sr-only">
              Daily YouTube channel performance
            </caption><thead>
              <tr>
                <th scope="col">
                  Date
                </th><th scope="col">
                  Views
                </th><th scope="col">
                  Watch hours
                </th><th scope="col">
                  Subscribers gained
                </th><th scope="col">
                  Subscribers lost
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="day in report.daily"
                :key="day.date"
              >
                <th scope="row">
                  {{ formatDate(day.date) }}
                </th><td>{{ formatCount(day.views) }}</td><td>{{ formatWatchHours(day.estimatedMinutesWatched) }}</td><td>{{ formatCount(day.subscribersGained) }}</td><td>{{ formatCount(day.subscribersLost) }}</td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="yt-table-empty"
        >
          No daily rows have been returned.
        </p>
      </details>
      <details class="yt-monthly-details">
        <summary>Monthly groups within selected dates</summary>
        <p class="yt-monthly-note">
          Totals from reported days only. Months may be partial and processing gaps may exclude days. A dash (—) means a returned measurement needed for that total is missing.
        </p>
        <div
          v-if="monthly.length"
          class="yt-table-scroll"
        >
          <table>
            <caption class="yt-sr-only">
              Monthly groups of reported daily YouTube data within the selected dates
            </caption>
            <thead>
              <tr>
                <th scope="col">
                  Month
                </th><th scope="col">
                  Reported days
                </th><th scope="col">
                  Views
                </th><th scope="col">
                  Watch hours
                </th><th scope="col">
                  Subscribers gained
                </th><th scope="col">
                  Subscribers lost
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="month in monthly"
                :key="month.month"
                :data-month="month.month"
              >
                <th scope="row">
                  {{ formatYouTubeMonth(month.month) }}
                </th><td>{{ formatCount(month.reportedDays) }}</td><td>{{ formatCount(month.views) }}</td><td>{{ formatWatchHours(month.estimatedMinutesWatched) }}</td><td>{{ formatCount(month.subscribersGained) }}</td><td>{{ formatCount(month.subscribersLost) }}</td>
              </tr>
            </tbody>
          </table>
        </div>
        <p
          v-else
          class="yt-table-empty"
        >
          No daily rows have been returned to group by month.
        </p>
      </details>
    </section>

    <div class="yt-tables">
      <section
        class="yt-panel yt-videos"
        aria-labelledby="yt-videos-title"
      >
        <div class="yt-panel-heading">
          <div>
            <h2 id="yt-videos-title">
              Top videos
            </h2><p>Performance during the displayed report period.</p>
          </div>
        </div><div
          v-if="report?.videos.length"
          class="yt-table-scroll"
        >
          <table>
            <caption class="yt-sr-only">
              YouTube top video performance
            </caption><thead>
              <tr>
                <th scope="col">
                  Video
                </th><th scope="col">
                  Views
                </th><th scope="col">
                  Watch hours
                </th><th scope="col">
                  Avg. duration
                </th>
                <th scope="col">
                  Likes
                </th>
                <th scope="col">
                  Comments
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="(video, index) in report.videos"
                :key="`${video.videoId}-${index}`"
              >
                <th scope="row">
                  <a
                    v-if="videoHref(video.videoId)"
                    :href="videoHref(video.videoId)!"
                    target="_blank"
                    rel="noopener noreferrer"
                    dir="auto"
                  >{{ video.title || video.videoId }}</a><span
                    v-else
                    dir="auto"
                  >{{ video.title || video.videoId || 'Video title unavailable' }}</span>
                </th><td>{{ formatCount(video.views) }}</td><td>{{ formatWatchHours(video.estimatedMinutesWatched) }}</td><td>{{ formatDuration(video.averageViewDuration) }}</td><td data-video-metric="likes">
                  {{ formatLikes(video.likes) }}
                </td><td data-video-metric="comments">
                  {{ formatCount(video.comments) }}
                </td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="yt-table-empty"
        >
          No top-video rows have been returned for this period.
        </p>
      </section>
      <section
        class="yt-panel yt-countries"
        aria-labelledby="yt-countries-title"
      >
        <div class="yt-panel-heading">
          <div>
            <h2 id="yt-countries-title">
              Audience countries
            </h2><p>Geographic reports may omit data for privacy.</p>
          </div>
        </div><div
          v-if="report?.countries.length"
          class="yt-table-scroll"
        >
          <table>
            <caption class="yt-sr-only">
              YouTube audience by country
            </caption><thead>
              <tr>
                <th scope="col">
                  Country
                </th><th scope="col">
                  Views
                </th><th scope="col">
                  Watch hours
                </th>
              </tr>
            </thead><tbody>
              <tr
                v-for="(country, index) in report.countries"
                :key="`${country.country}-${index}`"
              >
                <th scope="row">
                  {{ countryName(country.country) }}
                </th><td>{{ formatCount(country.views) }}</td><td>{{ formatWatchHours(country.estimatedMinutesWatched) }}</td>
              </tr>
            </tbody>
          </table>
        </div><p
          v-else
          class="yt-table-empty"
        >
          No audience-country rows have been returned for this period.
        </p>
      </section>
    </div>
    <p class="yt-source">
      Sources: YouTube Analytics API for channel reports and YouTube Data API for video information and livestream checks. A dash (—) means a value is unavailable.
    </p>
  </main>
</template>

<style scoped>
.youtube-analytics { min-width: 0; color: #283852; }
.yt-heading { display: flex; align-items: start; justify-content: space-between; gap: 24px; margin-bottom: 22px; }
.yt-eyebrow { margin: 0; color: #7d8aa1; font-size: .75rem; font-weight: 750; letter-spacing: .12em; line-height: 1.6; }
.yt-heading h1 { margin: 5px 0 8px; font-size: 1.65rem; font-weight: 750; letter-spacing: -.035em; line-height: 1.35; }
.yt-description { margin: 0; max-width: 65ch; color: #76859d; font-size: .875rem; line-height: 1.8; }
.yt-toolbar { display: flex; align-items: center; flex-shrink: 0; gap: 10px; margin-top: 6px; }
.yt-ranges { display: flex; padding: 3px; border: 1px solid #dce3ef; border-radius: 9px; background: #fff; }
.yt-ranges button { min-height: 36px; min-width: 64px; padding: 8px 10px; border: 0; border-radius: 6px; background: none; color: #6d7c96; font-size: .875rem; font-weight: 600; white-space: nowrap; }
.yt-ranges button[aria-pressed=true] { background: #edf1fa; color: #25397c; }
.yt-action { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 10px 14px; border: 1px solid #d4deed; border-radius: 8px; background: #fff; color: #344d80; font-size: .875rem; font-weight: 650; text-decoration: none; }
.yt-action:hover:not(:disabled) { border-color: #9badd0; background: #f8faff; }
.yt-action:disabled, .yt-ranges button:disabled { opacity: .55; cursor: not-allowed; }
.yt-action:focus-visible, .yt-ranges button:focus-visible, summary:focus-visible, .yt-scope-choice input:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.yt-cooldown { margin: 0 0 15px; color: #8792a6; font-size: .8125rem; text-align: right; }
.yt-spinner { width: 14px; height: 14px; border: 2px solid #25397c40; border-top-color: #25397c; border-radius: 50%; animation: yt-spin .8s linear infinite; }
.yt-notice { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin: 18px 0; padding: 17px 20px; border: 1px solid; border-radius: 9px; font-size: .875rem; line-height: 1.75; }
.yt-notice h2 { margin: 0 0 5px; font-size: .9375rem; font-weight: 700; }
.yt-notice p { margin: 0; }
.yt-notice .yt-action { flex-shrink: 0; }
.yt-error { color: #945144; background: #fff8f3; border-color: #eed5c7; }
.yt-stale { color: #8a662c; background: #fffaf0; border-color: #ecdec0; }
.yt-connection { margin-bottom: 24px; padding: 23px 25px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.yt-connection-heading { display: flex; align-items: center; justify-content: space-between; gap: 15px; }
.yt-connection h2 { margin: 6px 0 0; color: #34496d; font-size: 1.125rem; font-weight: 650; line-height: 1.6; overflow-wrap: anywhere; }
.yt-connected { flex-shrink: 0; padding: 5px 10px; border-radius: 6px; background: #edf5f0; color: #48725b; font-size: .875rem; font-weight: 600; }
.yt-connection-description, .yt-setup { margin: 10px 0 0; color: #7a89a0; font-size: .875rem; line-height: 1.8; }
.yt-connection-settings { margin-top: 14px; font-size: .875rem; line-height: 1.8; }
.yt-connection-settings summary { display: list-item; width: fit-content; padding: 6px 0; color: #47608b; font-weight: 600; cursor: pointer; }
.yt-connection-settings > p { max-width: 90ch; margin: 10px 0; color: #7a89a0; }
.yt-scope-choice { display: flex; align-items: start; gap: 10px; width: fit-content; padding-block: 8px; color: #536987; cursor: pointer; }
.yt-scope-choice input { flex-shrink: 0; width: 17px; height: 17px; margin-top: 4px; accent-color: #25397c; }
.yt-connect { margin-top: 12px; background: #25397c; color: #fff; border-color: #25397c; }
.yt-connect:hover:not(:disabled) { background: #30478c; color: #fff; }
.yt-panel { min-width: 0; overflow: hidden; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.yt-panel-heading { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 21px 23px; border-bottom: 1px solid #edf0f6; }
.yt-panel-heading h2 { margin: 0; color: #34496d; font-size: .9375rem; font-weight: 700; line-height: 1.6; }
.yt-panel-heading p { margin: 5px 0 0; color: #8b96a8; font-size: .8125rem; line-height: 1.7; }
.yt-live { margin-bottom: 24px; }
.yt-live-check { color: #7a89a0; font-size: .875rem; }
.yt-live-message { margin: 16px 23px; color: #7b89a0; font-size: .875rem; line-height: 1.8; }
.yt-live-message p { margin: 0; }
.yt-live-error { color: #945144; }
.yt-live-error a { color: #25397c; }
.yt-live-stale { color: #8a662c; }
.yt-live-stream { display: flex; align-items: start; justify-content: space-between; gap: 25px; padding: 21px 23px; border-bottom: 1px solid #edf0f6; }
.yt-live-stream h3 { margin: 0; color: #405a83; font-size: 1rem; font-weight: 600; line-height: 1.8; overflow-wrap: anywhere; }
.yt-live-stream a { color: inherit; text-decoration: none; }
.yt-live-stream a:hover { text-decoration: underline; }
.yt-live-stream p { margin: 7px 0 0; color: #7a89a0; font-size: .875rem; line-height: 1.8; }
.yt-concurrent { min-width: 120px; flex-shrink: 0; text-align: right; }
.yt-concurrent span { display: block; color: #7a89a0; font-size: .875rem; line-height: 1.7; }
.yt-concurrent strong { display: block; margin-top: 5px; color: #25397c; font-size: 1.8rem; line-height: 1.3; font-variant-numeric: tabular-nums; }
.yt-live-empty { margin: 0; padding: 24px 23px; color: #8b96a8; font-size: .875rem; line-height: 1.8; }
.yt-live-timestamp { margin: 0; padding: 12px 23px 17px; color: #7a89a0; font-size: .875rem; line-height: 1.8; }
.yt-loading { margin: 18px 0; color: #667c9e; font-size: .875rem; line-height: 1.8; }
.yt-report-context { margin: 24px 0 12px; font-size: .875rem; line-height: 1.8; color: #546785; }
.yt-report-context p { margin: 0; }
.yt-report-context strong { color: #344767; font-weight: 650; }
.yt-report-meta { display: flex; flex-wrap: wrap; gap: 5px 16px; margin-top: 7px !important; color: #8792a6; font-size: .8125rem; }
.yt-cached { padding: 0 7px; border-radius: 4px; color: #637b9e; background: #eaf0f9; }
.yt-lag-note { margin: 12px 0 21px; color: #7d8ba1; font-size: .8125rem; line-height: 1.8; }
.yt-summary { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 15px; margin-bottom: 25px; }
.yt-like-adjustment-note { margin: -10px 0 24px; color: #7d8ba1; font-size: .875rem; line-height: 1.8; }
.yt-metric { min-width: 0; padding: 21px 20px 23px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.yt-metric h2, .yt-metric h3 { margin: 0; color: #75839b; font-size: .875rem; font-weight: 550; line-height: 1.65; }
.yt-metric > p { margin: 12px 0 0; color: #25397c; font-size: 1.9rem; font-weight: 750; line-height: 1.2; letter-spacing: -.04em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.yt-metric > span { display: block; margin-top: 12px; color: #8b96a8; font-size: .75rem; line-height: 1.8; }
.yt-zero-notice { margin: 0 0 20px; padding: 15px 18px; border: 1px solid #d6e4dc; border-radius: 8px; background: #f7fbf9; color: #597465; font-size: .875rem; line-height: 1.8; }
.yt-revenue { margin-bottom: 26px; }
.yt-section-heading { display: flex; align-items: center; justify-content: space-between; gap: 15px; }
.yt-section-heading h2 { margin: 0; color: #34496d; font-size: 1.0625rem; font-weight: 700; line-height: 1.7; }
.yt-section-heading > span { color: #8792a6; font-size: .875rem; line-height: 1.7; }
.yt-revenue-note { margin: 10px 0 17px; color: #7a89a0; font-size: .875rem; line-height: 1.8; }
.yt-revenue-unavailable { padding-left: 11px; border-left: 2px solid #f57e2066; }
.yt-revenue-metrics { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 15px; }
.yt-money-metric > p { font-size: 1.65rem; }
.yt-chart-controls { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; border: 0; }
.yt-chart-controls label { position: relative; display: block; color: #7b89a0; font-size: .875rem; }
.yt-chart-controls input { position: absolute; width: 1px; height: 1px; opacity: 0; }
.yt-chart-controls span { display: block; padding: 7px 10px; border: 1px solid transparent; border-radius: 6px; line-height: 1.5; cursor: pointer; }
.yt-chart-controls input:checked + span { color: #25397c; border-color: #dce4f1; background: #f2f5fb; }
.yt-chart-controls input:focus-visible + span { outline: 3px solid #f57e20; outline-offset: 2px; }
.yt-chart { min-height: 215px; margin: 16px 18px 0; }
.yt-chart svg { display: block; width: 100%; height: auto; overflow: visible; }
.yt-chart-grid line { stroke: #edf0f6; stroke-width: 1; }
.yt-chart-grid text, .yt-chart-date { fill: #8c98ad; font-size: 12px; font-family: inherit; }
.yt-chart-line { fill: none; stroke: #365591; stroke-width: 2.5; stroke-linecap: round; stroke-linejoin: round; }
.yt-chart-point { fill: #fff; stroke: #365591; stroke-width: 1.8; }
.yt-chart-empty { display: flex; align-items: center; justify-content: center; min-height: 210px; margin: 0; padding: 20px; color: #8b96a8; font-size: .875rem; text-align: center; line-height: 1.8; }
.yt-daily-details, .yt-monthly-details { margin: 0 23px 20px; padding-top: 5px; }
.yt-daily-details summary, .yt-monthly-details summary { width: fit-content; padding: 9px 0; color: #4a638c; font-size: .875rem; font-weight: 600; cursor: pointer; }
.yt-daily-details .yt-table-scroll, .yt-monthly-details .yt-table-scroll { margin-top: 9px; border: 1px solid #e5eaf2; border-radius: 8px; }
.yt-monthly-note { margin: 7px 0 12px; color: #7d8ba1; font-size: .8125rem; line-height: 1.8; }
.yt-tables { display: grid; grid-template-columns: minmax(0, 2fr) minmax(0, 1fr); gap: 22px; margin-top: 24px; }
.yt-table-scroll { max-height: 390px; overflow: auto; }
.yt-table-scroll table { width: 100%; border-collapse: collapse; font-size: .875rem; line-height: 1.7; }
.yt-table-scroll th, .yt-table-scroll td { padding: 12px 22px; text-align: left; vertical-align: top; border-bottom: 1px solid #edf0f6; }
.yt-table-scroll thead th { position: sticky; top: 0; background: #fafbfd; color: #8b97ab; font-size: .875rem; font-weight: 650; white-space: nowrap; }
.yt-table-scroll tbody th { min-width: 12ch; max-width: 38ch; color: #53698a; font-weight: 500; overflow-wrap: anywhere; }
.yt-table-scroll td { color: #344a6d; font-weight: 600; text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
.yt-table-scroll thead th:not(:first-child) { text-align: right; }
.yt-table-scroll a { color: #46628f; text-decoration: none; }
.yt-table-scroll a:hover { text-decoration: underline; }
.yt-table-scroll tr:last-child th, .yt-table-scroll tr:last-child td { border-bottom: 0; }
.yt-table-empty { display: flex; align-items: center; justify-content: center; min-height: 130px; margin: 0; padding: 25px; color: #8b96a8; font-size: .875rem; text-align: center; line-height: 1.8; }
.yt-source { margin: 20px 0 0; color: #8e9aad; font-size: .75rem; line-height: 1.8; }
.yt-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@keyframes yt-spin { to { transform: rotate(360deg); } }
@media (max-width: 1200px) { .yt-summary { grid-template-columns: repeat(3, minmax(0, 1fr)); }.yt-panel-heading { align-items: start; flex-direction: column; } }
@media (max-width: 1000px) { .yt-heading { flex-direction: column; gap: 17px; }.yt-toolbar { margin-top: 0; }.yt-tables { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 700px) { .yt-summary, .yt-revenue-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }.yt-heading h1 { font-size: 1.5rem; }.yt-metric { padding: 18px; }.yt-metric > p { font-size: 1.7rem; }.yt-money-metric > p { font-size: 1.5rem; }.yt-connection { padding: 20px; }.yt-notice { align-items: start; flex-direction: column; gap: 12px; }.yt-panel-heading { padding: 19px; }.yt-chart { margin-inline: 10px; }.yt-daily-details, .yt-monthly-details { margin-inline: 19px; }.yt-table-scroll th, .yt-table-scroll td { padding-inline: 19px; }.yt-live-stream { flex-direction: column; gap: 14px; padding: 19px; }.yt-concurrent { text-align: left; }.yt-live-message { margin-inline: 19px; }.yt-live-timestamp { padding-inline: 19px; } }
@media (max-width: 380px) { .yt-toolbar { flex-wrap: wrap; gap: 10px; }.yt-ranges button { min-width: 60px; }.yt-summary, .yt-revenue-metrics { grid-template-columns: minmax(0, 1fr); }.yt-section-heading { align-items: start; flex-direction: column; gap: 4px; }.yt-connection-heading { align-items: start; flex-direction: column; gap: 10px; } }
@media (prefers-reduced-motion: reduce) { .yt-spinner { animation: none; } }
</style>
