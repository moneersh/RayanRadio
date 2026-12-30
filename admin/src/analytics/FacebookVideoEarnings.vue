<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue';
import { ApiError, request } from '../api';
import { formatTimestamp } from './report';
import { facebookReason, formatFacebookCount, formatFacebookMoney, parseFacebookVideoReport, type FacebookVideo, type FacebookVideoReport } from './facebookReport';
import type { AnalyticsRange } from './types';

const props = defineProps<{ range: AnalyticsRange; pageId: string | null }>();
const emit = defineEmits<{ (event: 'auth-required'): void }>();
const report = shallowRef<FacebookVideoReport | null>(null);
const items = shallowRef<FacebookVideo[]>([]);
const loading = ref(false), failure = ref(''), stale = ref(false), refreshBlocked = ref(false);
let mounted = false, active = true, disposed = false, generation = 0;
let controller: AbortController | undefined, deadline: number | undefined, cooldown: number | undefined, autoRefresh: number | undefined;
let cooldownUntil = 0;
const canRun = () => mounted && active && !disposed && document.visibilityState !== 'hidden';
function setCooldown(until: number) {
  cooldownUntil = until;
  if (cooldown !== undefined) window.clearTimeout(cooldown);
  refreshBlocked.value = until > Date.now();
  cooldown = refreshBlocked.value ? window.setTimeout(() => { refreshBlocked.value = false; cooldown = undefined; }, Math.min(until - Date.now(), 2_147_483_647)) : undefined;
}
function clearAutoRefresh() {
  if (autoRefresh !== undefined) window.clearTimeout(autoRefresh);
  autoRefresh = undefined;
}
function scheduleAutoRefresh() {
  clearAutoRefresh();
  if (!canRun()) return;
  const delay = Math.max(failure.value ? 300000 : 900000, cooldownUntil - Date.now());
  autoRefresh = window.setTimeout(() => {
    autoRefresh = undefined;
    if (canRun() && !loading.value) void load();
  }, delay);
}
async function load(more = false, refresh = false) {
  if (!canRun() || loading.value || more && !report.value?.nextCursor || refresh && refreshBlocked.value) return;
  clearAutoRefresh();
  let authFailure = false;
  const selectedRange = props.range, current = ++generation, signal = new AbortController();
  controller?.abort(); controller = signal; loading.value = true; failure.value = '';
  deadline = window.setTimeout(() => signal.abort(), 35000);
  const cursor = more ? report.value?.nextCursor : null;
  try {
    const query = new window.URLSearchParams({ range: selectedRange });
    if (cursor) query.set('cursor', cursor);
    if (refresh && !more) query.set('refresh', '1');
    const value = parseFacebookVideoReport(await request<unknown>(`/api/admin/analytics/facebook/videos?${query}`, { signal: signal.signal }), selectedRange);
    if (!canRun() || current !== generation || signal.signal.aborted) return;
    if (props.pageId && value.page.id !== props.pageId || more && report.value?.page.id !== value.page.id) throw new ApiError(403, 'facebook_analytics_page_mismatch');
    if (more && value.nextCursor && value.nextCursor === cursor) throw new ApiError(502, 'facebook_analytics_invalid_response');
    const existing = more ? items.value : [], seen = new Set(existing.map(item => item.id));
    const accumulated = [...existing, ...value.items.filter(item => !seen.has(item.id))];
    items.value = value.financialAccess?.canViewFinancials === false ? accumulated.map(item => ({ ...item,
      estimatedEarnings: { ...item.estimatedEarnings, status: 'unavailable', value: null, reason: 'financial_access_restricted', currency: null, unit: null },
    })) : accumulated;
    report.value = value; stale.value = false;
    setCooldown(value.cache.refreshAvailableAt ? Date.parse(value.cache.refreshAvailableAt) : 0);
  } catch (error) {
    if (!canRun() || current !== generation) return;
    if (error instanceof ApiError && !error.code.startsWith('facebook_') && [401, 403].includes(error.status)) { authFailure = true; emit('auth-required'); }
    if (error instanceof ApiError && error.retryAfterSeconds) setCooldown(Date.now() + error.retryAfterSeconds * 1000);
    failure.value = error instanceof ApiError && error.status === 429 ? 'Meta temporarily limited video reporting. Wait before refreshing.'
      : 'Video reporting could not be loaded. No earnings have been estimated by this website.';
    stale.value = report.value !== null;
  } finally {
    if (current === generation) {
      if (deadline !== undefined) window.clearTimeout(deadline);
      deadline = undefined; controller = undefined; loading.value = false;
      if (!authFailure) scheduleAutoRefresh();
    }
  }
}
function suspend() {
  clearAutoRefresh();
  generation++; controller?.abort(); controller = undefined;
  if (deadline !== undefined) window.clearTimeout(deadline);
  if (cooldown !== undefined) window.clearTimeout(cooldown);
  deadline = cooldown = undefined; loading.value = false;
  if (report.value) stale.value = true;
}
function reset() {
  suspend(); report.value = null; items.value = []; failure.value = ''; stale.value = false; refreshBlocked.value = false; cooldownUntil = 0;
  void load();
}
function resume() {
  if (!canRun()) return;
  setCooldown(Math.max(cooldownUntil, report.value?.cache.refreshAvailableAt ? Date.parse(report.value.cache.refreshAvailableAt) : 0));
  void load();
}
function visible() { if (document.visibilityState === 'hidden') suspend(); else resume(); }
watch(() => [props.range, props.pageId], reset);
onMounted(() => { mounted = true; document.addEventListener('visibilitychange', visible); resume(); });
onActivated(() => { active = true; resume(); });
onDeactivated(() => { active = false; suspend(); });
onBeforeUnmount(() => { disposed = true; mounted = false; suspend(); document.removeEventListener('visibilitychange', visible); });
</script>

<template>
  <section
    class="facebook-video-earnings"
    aria-labelledby="facebook-video-earnings-title"
    :aria-busy="loading"
  >
    <header>
      <div>
        <h2 id="facebook-video-earnings-title">
          Video and Reels reporting
        </h2><p>A bounded sample discovered from posts published in the selected {{ Number(range.slice(0, -1)) }}-day window. Video measurements are lifetime readings, not earnings for those dates or a complete list of Page videos. The first page refreshes every 15 minutes while visible.</p>
      </div>
      <button
        class="facebook-video-refresh"
        type="button"
        :disabled="loading || refreshBlocked"
        @click="load(false, true)"
      >
        Refresh video report
      </button>
    </header>
    <p class="facebook-video-disclaimer">
      Estimated ad-break earnings use Meta’s documented USD reporting units. They are separate from Page monetization metrics and are not confirmed payouts or profit. Missing amounts remain unavailable; no total is inferred.
    </p>
    <p
      v-if="report?.financialAccess && !report.financialAccess.canViewFinancials"
      class="facebook-video-restricted"
    >
      {{ facebookReason('financial_access_restricted') }}
    </p>
    <p
      v-if="failure"
      role="alert"
    >
      {{ failure }} <button
        type="button"
        :disabled="loading || refreshBlocked"
        @click="load()"
      >
        Retry video report
      </button>
    </p>
    <p
      v-if="stale && report"
      role="status"
    >
      Showing the last successful video report, retrieved {{ formatTimestamp(report.generatedAt) }}.
    </p>
    <p v-if="refreshBlocked">
      A short refresh cooldown applies. Existing measurements remain available.
    </p>
    <p
      v-if="loading"
      role="status"
    >
      Loading video reporting…
    </p>
    <p v-if="report?.status === 'unavailable'">
      {{ facebookReason(report.reason) }}
    </p>
    <div
      v-if="items.length"
      class="facebook-video-table"
    >
      <table>
        <caption>Published video sample · Lifetime measurements</caption>
        <thead>
          <tr>
            <th scope="col">
              Video
            </th><th scope="col">
              Published
            </th><th scope="col">
              Views (lifetime)
            </th><th scope="col">
              Estimated ad-break earnings (USD)
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="video in items"
            :key="video.id"
            :data-video-id="video.id"
          >
            <th scope="row">
              <a
                v-if="video.url"
                :href="video.url"
                target="_blank"
                rel="noopener noreferrer"
                dir="auto"
              >{{ video.title || 'View Facebook video' }}</a><span
                v-else
                dir="auto"
              >{{ video.title || 'Facebook video' }}</span>
            </th>
            <td>{{ formatTimestamp(video.createdAt) }}</td><td>
              {{ formatFacebookCount(video.views.value) }}
              <span v-if="video.views.status === 'unavailable'">{{ facebookReason(video.views.reason) }}</span>
              <span v-if="video.postViews">Post video views: {{ formatFacebookCount(video.postViews.value) }}<template v-if="video.postViews.status === 'unavailable'"> · {{ facebookReason(video.postViews.reason) }}</template></span>
              <span v-if="video.reelPlays">Reel plays (incl. replays): {{ formatFacebookCount(video.reelPlays.value) }}<template v-if="video.reelPlays.status === 'unavailable'"> · {{ facebookReason(video.reelPlays.reason) }}</template></span>
            </td>
            <td class="facebook-video-money">
              {{ formatFacebookMoney(video.estimatedEarnings) }}<span v-if="video.estimatedEarnings.status === 'unavailable'">{{ facebookReason(video.estimatedEarnings.reason) }}</span>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p v-else-if="report?.status === 'available' && !loading">
      No video rows were returned in this sample. This is not a count of all Page videos.
    </p>
    <button
      v-if="report?.hasMore"
      class="facebook-video-more"
      type="button"
      :disabled="loading"
      @click="load(true)"
    >
      Load more videos
    </button>
    <p v-if="report?.hasMore">
      More posts remain to be checked. Sample coverage may include posts without an eligible video.
    </p>
  </section>
</template>

<style scoped>
.facebook-video-earnings { margin-block: 24px; padding: 22px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; color: #53698a; font-size: .875rem; line-height: 1.8; }
header { display: flex; align-items: flex-start; justify-content: space-between; gap: 18px; }
h2 { margin: 0; color: #34496d; font-size: 1rem; font-weight: 700; }
p { margin-block: 10px; }
.facebook-video-disclaimer { color: #61728e; }
button { min-height: 44px; padding: 10px 13px; border: 1px solid #d4deed; border-radius: 8px; background: #fff; color: #344d80; font: inherit; cursor: pointer; }
button:disabled { opacity: .55; cursor: not-allowed; }
:is(button,a):focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.facebook-video-table { overflow: auto; margin-block: 16px; }
table { width: 100%; border-collapse: collapse; }
caption { text-align: start; padding-block: 8px; color: #61728e; }
th, td { padding: 12px; text-align: start; vertical-align: top; border-bottom: 1px solid #edf0f6; }
td { font-variant-numeric: tabular-nums; }
th { font-weight: 600; }
a { color: #344d80; }
.facebook-video-money { min-width: 160px; }
.facebook-video-money span { display: block; font-size: .75rem; font-weight: 400; }
@media (max-width: 700px) { header { flex-direction: column; } .facebook-video-earnings { padding: 18px; } }
</style>
