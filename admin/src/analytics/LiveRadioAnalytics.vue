<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef } from 'vue';
import { ApiError, request } from '../api';
import type { AdminSession } from '../types';
import { platformOwner } from '../newsroom';
import { formatCount, formatTimestamp } from './report';
import { formatUptime, hasStationMismatch, parseRadioReport, type RadioAnalyticsReport } from './radioReport';
import RadioListenerAnalytics from './RadioListenerAnalytics.vue';
import RadioListenerVisibility from './RadioListenerVisibility.vue';
import RadioBroadcastSchedule from './RadioBroadcastSchedule.vue';
import RadioTransferMonitor from './RadioTransferMonitor.vue';
import RadioListenerHistory from './RadioListenerHistory.vue';
import RadioBroadcastConfiguration from './RadioBroadcastConfiguration.vue';

const props = withDefaults(defineProps<{ session?: AdminSession | null }>(), { session: null });
const canManage = computed(() => platformOwner(props.session) && props.session?.cmsAccess !== false);
const emit = defineEmits<{ (event: 'auth-required'): void; (event: 'loaded'): void }>();
const report = shallowRef<RadioAnalyticsReport | null>(null);
const loading = ref(false);
const failure = ref<{ title: string; message: string; auth: boolean } | null>(null);
const lastRequestFailed = ref(false);
const now = ref(Date.now());
const refreshAvailableAt = ref(0);
let nextPollAt = 0;
let mounted = false;
let sectionActive = true;
let disposed = false;
let sequence = 0;
let controller: AbortController | undefined;
let clock: number | undefined;
let poll: number | undefined;

const refreshWait = computed(() => Math.max(0, Math.ceil((refreshAvailableAt.value - now.value) / 1000)));
const stale = computed(() => report.value !== null && (report.value.stale || lastRequestFailed.value
  || now.value - Date.parse(report.value.updatedAt) >= 120000));
const stationMismatch = computed(() => hasStationMismatch(report.value?.reportedStation ?? null));
const status = computed(() => !report.value ? 'Unavailable' : `${stale.value ? 'Last known: ' : ''}${report.value.online ? 'Online' : 'Offline'}`);
const metrics = [
  { key: 'currentListeners', label: 'Current listeners', hint: 'Connections listening now' },
  { key: 'peakListeners', label: 'Peak listeners', hint: 'Peak reported by the stream server' },
  { key: 'uniqueListeners', label: 'Unique listeners', hint: 'Unique count reported by the stream server' },
  { key: 'maxListeners', label: 'Listener capacity', hint: 'Maximum connections reported by the server' },
] as const;

function canRun() {
  return mounted && sectionActive && !disposed && document.visibilityState !== 'hidden';
}

function clearPoll() {
  if (poll !== undefined) window.clearTimeout(poll);
  poll = undefined;
}

function schedulePoll() {
  clearPoll();
  if (!canRun() || loading.value || failure.value?.auth) return;
  poll = window.setTimeout(() => {
    poll = undefined;
    void load();
  }, Math.max(0, nextPollAt - Date.now()));
}

function failureInfo(error: unknown) {
  if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
    return { title: 'Sign in to view live radio analytics', message: 'Your staff session needs verification. Continue with the approved Google account.', auth: true };
  }
  return {
    title: 'Live radio statistics are unavailable',
    message: error instanceof ApiError && error.status === 0
      ? 'Check your connection. The stream server could not be reached through the CMS.'
      : 'The stream server could not provide a valid current snapshot. The CMS will retry while this view is open.',
    auth: false,
  };
}

async function load(manual = false) {
  now.value = Date.now();
  if (!canRun() || loading.value || (manual && refreshWait.value > 0)) return;
  const requestId = ++sequence;
  controller?.abort();
  const currentController = new AbortController();
  controller = currentController;
  loading.value = true;
  failure.value = null;
  nextPollAt = now.value + 30000;
  if (manual) refreshAvailableAt.value = now.value + 30000;
  clearPoll();
  try {
    const result = await request<unknown>('/api/admin/analytics/radio', { signal: currentController.signal });
    const parsed = parseRadioReport(result);
    if (!canRun() || requestId !== sequence || currentController.signal.aborted) return;
    report.value = parsed;
    lastRequestFailed.value = false;
    emit('loaded');
  } catch (error) {
    if (!canRun() || requestId !== sequence || currentController.signal.aborted) return;
    failure.value = failureInfo(error);
    lastRequestFailed.value = true;
    const retryAfter = error instanceof ApiError ? error.retryAfterSeconds : undefined;
    if (typeof retryAfter === 'number' && Number.isFinite(retryAfter) && retryAfter > 0 && retryAfter <= 3600) {
      const retryAt = Date.now() + retryAfter * 1000;
      refreshAvailableAt.value = Math.max(refreshAvailableAt.value, retryAt);
      nextPollAt = Math.max(nextPollAt, retryAt);
    }
    if (failure.value.auth) emit('auth-required');
  } finally {
    if (requestId === sequence) {
      loading.value = false;
      now.value = Date.now();
      schedulePoll();
    }
  }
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
  if (clock === undefined) clock = window.setInterval(() => { now.value = Date.now(); }, 1000);
  if (loading.value || failure.value?.auth) return;
  if (Date.now() >= nextPollAt) void load();
  else schedulePoll();
}

function visibilityChanged() {
  if (document.visibilityState === 'hidden') suspend();
  else resume();
}

onMounted(() => {
  mounted = true;
  document.addEventListener('visibilitychange', visibilityChanged);
  resume();
});
onActivated(() => { sectionActive = true; resume(); });
onDeactivated(() => { sectionActive = false; suspend(); });
onBeforeUnmount(() => {
  disposed = true;
  mounted = false;
  suspend();
  document.removeEventListener('visibilitychange', visibilityChanged);
});
</script>

<template>
  <main
    class="live-radio-analytics"
    aria-labelledby="live-radio-title"
    :aria-busy="loading"
  >
    <div class="lr-heading">
      <div>
        <p class="lr-eyebrow">
          STREAM SERVER
        </p>
        <h1 id="live-radio-title">
          Live radio analytics
        </h1>
        <p class="lr-description">
          Current stream connections and broadcast status for Rayan FM.
        </p>
      </div>
      <div class="lr-refresh-control">
        <button
          class="lr-action lr-refresh"
          type="button"
          :disabled="loading || refreshWait > 0"
          @click="load(true)"
        >
          <span
            v-if="loading"
            class="lr-spinner"
            aria-hidden="true"
          />
          {{ loading ? 'Updating…' : 'Refresh' }}
        </button>
        <p class="lr-refresh-note">
          {{ refreshWait > 0 ? `Refresh available in ${refreshWait}s` : 'Updates every 30 seconds while open' }}
        </p>
      </div>
    </div>

    <div
      v-if="failure"
      class="lr-notice lr-error"
      role="alert"
    >
      <div><h2>{{ failure.title }}</h2><p>{{ failure.message }}</p></div>
      <a
        v-if="failure.auth"
        class="lr-action"
        href="/api/admin/login"
      >Continue with Google</a>
    </div>
    <p
      v-if="loading"
      class="lr-loading"
      role="status"
    >
      {{ report ? 'Checking the stream server for an updated snapshot…' : 'Loading stream server statistics…' }}
    </p>
    <div
      v-if="stale && report"
      class="lr-notice lr-stale"
      role="status"
    >
      <div>
        <h2>Showing the last successful stream snapshot</h2>
        <p>These figures are not a current live reading. Last successful stream update: <time :datetime="report.updatedAt">{{ formatTimestamp(report.updatedAt) }}</time>.</p>
      </div>
    </div>
    <RadioListenerVisibility
      v-if="canManage"
      @auth-required="emit('auth-required')"
    />

    <div class="lr-context">
      <div
        class="lr-status"
        :class="{ 'lr-online': report?.online && !stale, 'lr-offline': report && !report.online && !stale }"
        data-metric="status"
      >
        <span
          aria-hidden="true"
          class="lr-status-dot"
        />
        <span>Stream status <strong>{{ status }}</strong></span>
      </div>
      <p class="lr-updated">
        <template v-if="report">
          {{ stale ? 'Last successful update' : 'Stream snapshot' }} <time :datetime="report.updatedAt">{{ formatTimestamp(report.updatedAt) }}</time>
        </template>
        <template v-else>
          Stream snapshot unavailable
        </template>
      </p>
    </div>

    <div class="lr-metrics">
      <section
        v-for="metric in metrics"
        :key="metric.key"
        class="lr-metric"
        :class="{ 'lr-primary-metric': metric.key === 'currentListeners' }"
        :data-metric="metric.key"
        :aria-labelledby="`lr-${metric.key}`"
      >
        <h2 :id="`lr-${metric.key}`">
          {{ metric.label }}
        </h2>
        <p>{{ formatCount(report?.[metric.key]) }}</p>
        <span>{{ metric.hint }}</span>
      </section>
    </div>

    <div class="lr-panels">
      <section
        class="lr-panel lr-current-title"
        aria-labelledby="lr-current-title"
      >
        <p class="lr-eyebrow">
          ON THE STREAM
        </p>
        <h2 id="lr-current-title">
          Current title
        </h2>
        <p
          class="lr-track"
          :class="{ 'lr-track-waiting': !report?.currentSong }"
        >
          {{ report?.currentSong || 'Waiting for a track title' }}
        </p>
        <p class="lr-panel-note">
          {{ report?.currentSong ? 'Title supplied by the stream server.' : 'The stream server has not provided a current title.' }}
        </p>
      </section>
      <section
        class="lr-panel lr-server-details"
        aria-labelledby="lr-server-details"
      >
        <h2 id="lr-server-details">
          Stream server details
        </h2>
        <dl>
          <div data-metric="bitrateKbps">
            <dt>Bitrate</dt><dd>{{ report?.bitrateKbps === null || report?.bitrateKbps === undefined ? '—' : `${formatCount(report.bitrateKbps)} kbps` }}</dd>
          </div>
          <div data-metric="uptimeSeconds">
            <dt>Reported uptime</dt><dd>{{ formatUptime(report?.uptimeSeconds) }}</dd>
          </div>
          <div data-metric="directoryListed">
            <dt>Public stream directory</dt><dd>{{ report?.directoryListed === true ? 'Listed' : report?.directoryListed === false ? 'Not listed' : '—' }}</dd>
          </div>
          <div
            class="lr-station-name"
            data-metric="station"
          >
            <dt>Station</dt><dd>{{ report?.station || '—' }}</dd>
          </div>
        </dl>
        <details class="lr-diagnostics">
          <summary>Provider metadata diagnostics</summary>
          <dl>
            <div data-metric="reportedStation">
              <dt>Reported station</dt><dd>{{ report?.reportedStation || '—' }}</dd>
            </div>
          </dl>
          <p
            v-if="stationMismatch"
            class="lr-metadata-notice"
          >
            The provider name is set to Rayan FM. The broadcast source still reports a different name; its metadata update is pending.
          </p>
        </details>
      </section>
    </div>
    <p class="lr-source">
      Source: radio stream server. Listener counts are separate from website visits in Google Analytics. A dash (—) means the server did not provide that measurement.
    </p>
    <RadioBroadcastConfiguration v-if="canManage" />
    <RadioListenerHistory @auth-required="emit('auth-required')" />
    <RadioTransferMonitor
      v-if="canManage"
      @auth-required="emit('auth-required')"
    />
    <RadioBroadcastSchedule
      v-if="canManage"
      @auth-required="emit('auth-required')"
    />
    <RadioListenerAnalytics :can-manage-connection="canManage" />
  </main>
</template>

<style scoped>
.live-radio-analytics { color: #283852; min-width: 0; }
.lr-heading { display: flex; align-items: start; justify-content: space-between; gap: 24px; margin-bottom: 24px; }
.lr-eyebrow { margin: 0; color: #7d8aa1; font-size: .75rem; font-weight: 750; letter-spacing: .12em; line-height: 1.6; }
.lr-heading h1 { margin: 5px 0 8px; font-size: 1.65rem; font-weight: 750; letter-spacing: -.035em; line-height: 1.35; }
.lr-description { margin: 0; max-width: 65ch; color: #76859d; font-size: .875rem; line-height: 1.8; }
.lr-refresh-control { flex-shrink: 0; text-align: right; }
.lr-action { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; padding: 10px 14px; border: 1px solid #d4deed; border-radius: 8px; color: #344d80; background: #fff; font-size: .875rem; font-weight: 650; text-decoration: none; }
.lr-action:hover:not(:disabled) { border-color: #9badd0; background: #f8faff; }
.lr-action:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.lr-action:disabled { opacity: .55; cursor: not-allowed; }
.lr-refresh-note { margin: 8px 0 0; color: #8792a6; font-size: .75rem; line-height: 1.6; }
.lr-spinner { width: 14px; height: 14px; border: 2px solid #25397c40; border-top-color: #25397c; border-radius: 50%; animation: lr-spin .8s linear infinite; }
.lr-loading { margin: 16px 0; color: #667c9e; font-size: .875rem; line-height: 1.7; }
.lr-notice { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin: 18px 0; padding: 17px 20px; border: 1px solid; border-radius: 9px; font-size: .875rem; line-height: 1.75; }
.lr-notice h2 { margin: 0 0 5px; font-size: .9375rem; font-weight: 700; }
.lr-notice p { margin: 0; overflow-wrap: anywhere; }
.lr-notice .lr-action { flex-shrink: 0; }
.lr-error { color: #945144; background: #fff8f3; border-color: #eed5c7; }
.lr-stale { color: #8a662c; background: #fffaf0; border-color: #ecdec0; }
.lr-context { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px 24px; margin: 26px 0 20px; padding-bottom: 18px; border-bottom: 1px solid #e0e6f0; }
.lr-status { display: flex; align-items: center; gap: 9px; color: #75839a; font-size: .875rem; line-height: 1.7; }
.lr-status strong { margin-left: 8px; color: #536680; font-weight: 650; }
.lr-status-dot { display: block; width: 8px; height: 8px; border-radius: 50%; background: #9aa6b7; flex-shrink: 0; }
.lr-online .lr-status-dot { background: #448369; box-shadow: 0 0 0 4px #44836912; }
.lr-online strong { color: #39745c; }
.lr-offline .lr-status-dot { background: #af6a50; }
.lr-offline strong { color: #a2664e; }
.lr-updated { margin: 0; color: #8792a6; font-size: .875rem; line-height: 1.8; }
.lr-metrics { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; margin-bottom: 24px; }
.lr-metric { min-width: 0; padding: 22px 21px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.lr-metric h2 { margin: 0; color: #75839b; font-size: .875rem; font-weight: 550; line-height: 1.65; }
.lr-metric > p { margin: 13px 0 11px; color: #25397c; font-size: 2.2rem; font-weight: 750; line-height: 1.2; letter-spacing: -.04em; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.lr-metric > span { color: #8b96a8; font-size: .75rem; line-height: 1.7; }
.lr-primary-metric { border-color: #d4dff2; box-shadow: inset 0 3px #f57e20; }
.lr-panels { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
.lr-panel { min-width: 0; padding: 25px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.lr-panel h2 { margin: 0; color: #34496d; font-size: .9375rem; font-weight: 700; line-height: 1.6; }
.lr-current-title h2 { margin-top: 6px; }
.lr-track { margin: 23px 0 11px; color: #25397c; font-size: 1.4rem; font-weight: 650; line-height: 1.6; overflow-wrap: anywhere; white-space: pre-wrap; }
.lr-track.lr-track-waiting { color: #8b96a8; font-size: 1.125rem; font-weight: 500; }
.lr-panel-note { margin: 0; color: #8b96a8; font-size: .75rem; line-height: 1.8; }
.lr-server-details dl { margin: 17px 0 0; }
.lr-server-details dl > div { display: flex; justify-content: space-between; gap: 16px; padding: 12px 0; border-bottom: 1px solid #edf0f6; font-size: .875rem; line-height: 1.7; }
.lr-server-details dl > div:last-child { padding-bottom: 0; border-bottom: 0; }
.lr-server-details dt { color: #8792a6; }
.lr-server-details dd { max-width: 65%; margin: 0; color: #465d81; font-weight: 600; text-align: right; overflow-wrap: anywhere; font-variant-numeric: tabular-nums; }
.lr-diagnostics { margin-top: 22px; border-top: 1px solid #edf0f6; }
.lr-diagnostics summary { padding: 13px 0 0; color: #637795; font-size: .875rem; line-height: 1.7; cursor: pointer; }
.lr-diagnostics summary:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; border-radius: 3px; }
.lr-diagnostics dl { margin-top: 3px; }
.lr-metadata-notice { margin: 12px 0 0; padding-left: 10px; border-left: 2px solid #d9e2f1; color: #75839a; font-size: .875rem; line-height: 1.8; }
.lr-source { margin: 20px 0 0; max-width: 100ch; color: #8e9aad; font-size: .75rem; line-height: 1.8; }
@keyframes lr-spin { to { transform: rotate(360deg); } }
@media (max-width: 1000px) { .lr-metrics { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 700px) { .lr-heading { flex-direction: column; gap: 18px; }.lr-heading h1 { font-size: 1.5rem; }.lr-refresh-control { display: flex; align-items: center; flex-wrap: wrap; gap: 10px 15px; text-align: left; }.lr-refresh-note { margin: 0; }.lr-panels { grid-template-columns: minmax(0, 1fr); gap: 18px; }.lr-metrics { gap: 12px; }.lr-metric { padding: 19px 17px; }.lr-panel { padding: 21px; }.lr-notice { align-items: start; flex-direction: column; gap: 12px; } }
@media (max-width: 380px) { .lr-metrics { grid-template-columns: minmax(0, 1fr); }.lr-server-details dl > div { gap: 10px; }.lr-panel { padding: 18px; } }
@media (prefers-reduced-motion: reduce) { .lr-spinner { animation: none; } }
</style>
