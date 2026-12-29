<script setup lang="ts">
import { computed, onActivated, onDeactivated, onBeforeUnmount, onMounted, ref } from 'vue';
import { request } from './api';
import { CMS_TIME_ZONE } from './time';
import type { AdminSession } from './types';

type Jobs = { pending: number; processing: number; done: number; failed: number };
type Snapshot = {
  checkedAt: number; syncedAt: number | null; lastFullAt: number | null; nextSyncAt: number;
  lastError: string | null; videoCount: number; playlistCount: number;
  phase: 'running' | 'queued' | 'retrying' | 'idle';
  run: { mode: string; startedAt: number; jobs: Jobs } | null;
  manualAvailableAt: number;
  quota: { day: string; used: number; limit: number };
  errors: { at: number; kind: string; code: string; attempt: number }[];
};
const props = defineProps<{ session: AdminSession | null }>();
const endpoint = '/api/admin/youtube-sync';
const snapshot = ref<Snapshot | null>(null);
const loading = ref(false);
const submitting = ref(false);
const error = ref('');
const notice = ref('');
const clock = ref(Date.now());
let active = false;
let timer: number | undefined;
let controller: AbortController | undefined;
let generation = 0;
const phaseLabels = { running: 'Synchronizing', queued: 'Queued', retrying: 'Waiting to retry', idle: 'Idle' };
const busy = computed(() => snapshot.value?.phase === 'running' || snapshot.value?.phase === 'queued');
const totalJobs = computed(() => Object.values(snapshot.value?.run?.jobs || {}).reduce((a, b) => a + b, 0));
const cooldown = computed(() => Math.max(0, Math.ceil(((snapshot.value?.manualAvailableAt || 0) - clock.value) / 1000)));
const exhausted = computed(() => Boolean(snapshot.value && snapshot.value.quota.used >= snapshot.value.quota.limit));
const canSync = computed(() => Boolean(snapshot.value && !error.value && props.session?.csrfToken && !busy.value && !exhausted.value && !cooldown.value && !submitting.value && !loading.value));
const stamp = (value: number | null | undefined) => value ? new Date(value).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone: CMS_TIME_ZONE }) : 'Not yet available';
const number = (value: number) => value.toLocaleString();
const messageFor = (outcome: string) => ({ accepted: 'Sync requested. The background worker will start shortly.', already_scheduled: 'A synchronization is already queued or running.', quota_exhausted: 'The catalog’s daily quota is exhausted.', cooldown: 'Please wait for the manual synchronization cooldown.' }[outcome] || 'Synchronization status updated.');

async function refresh() {
  if (!active || loading.value || submitting.value) return;
  loading.value = true;
  const version = generation, signal = new AbortController();
  controller = signal;
  const timeout = window.setTimeout(() => signal.abort(), 10000);
  try {
    const value = await request<Snapshot>(endpoint, { signal: signal.signal, cache: 'no-store' });
    if (active && version === generation) { snapshot.value = value; error.value = ''; clock.value = Date.now(); }
  } catch {
    if (active && version === generation) error.value = 'Could not load synchronization status. Try Refresh status.';
  } finally {
    window.clearTimeout(timeout);
    if (version === generation) { loading.value = false; controller = undefined; }
  }
}
async function syncNow() {
  if (!canSync.value || !props.session) return;
  submitting.value = true; notice.value = ''; error.value = '';
  const version = generation, signal = new AbortController();
  controller = signal;
  const timeout = window.setTimeout(() => signal.abort(), 10000);
  try {
    const result = await request<{ outcome: string; status: Snapshot }>(endpoint + '/refresh', {
      method: 'POST', signal: signal.signal, headers: { 'X-CSRF-Token': props.session.csrfToken },
    });
    if (active && version === generation) { snapshot.value = result.status; notice.value = messageFor(result.outcome); clock.value = Date.now(); }
  } catch {
    if (active && version === generation) error.value = 'The request could not be confirmed. Refresh status before retrying.';
  } finally {
    window.clearTimeout(timeout);
    if (version === generation) { submitting.value = false; controller = undefined; }
  }
}
function resume() {
  if (active) return;
  active = true;
  void refresh();
  timer = window.setInterval(() => {
    clock.value = Date.now();
    if (document.visibilityState !== 'hidden') void refresh();
  }, 5000);
}
function stop() {
  active = false; generation++;
  window.clearInterval(timer);
  controller?.abort(); controller = undefined;
  loading.value = submitting.value = false;
}
onMounted(resume);
onActivated(resume);
onDeactivated(stop);
onBeforeUnmount(stop);
</script>

<template>
  <main
    class="sync-dashboard"
    aria-labelledby="sync-title"
  >
    <header class="sync-heading">
      <div>
        <h1 id="sync-title">
          YouTube Synchronization
        </h1>
        <p>Monitor the public episode catalog and request a fresh import from YouTube.</p>
      </div>
      <div class="sync-actions">
        <button
          class="button button-secondary"
          type="button"
          :disabled="loading || submitting"
          @click="refresh"
        >
          {{ loading ? 'Checking…' : 'Refresh status' }}
        </button>
        <button
          class="button button-primary"
          type="button"
          :disabled="!canSync"
          @click="syncNow"
        >
          {{ submitting ? 'Requesting…' : 'Sync Now' }}
        </button>
      </div>
    </header>
    <p
      v-if="error"
      class="sync-feedback error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      class="sync-feedback"
      role="status"
    >
      {{ notice }}
    </p>
    <p
      v-if="!snapshot && loading"
      role="status"
    >
      Loading synchronization status…
    </p>
    <template v-if="snapshot">
      <section
        class="sync-card"
        aria-labelledby="sync-progress"
      >
        <div class="sync-title-row">
          <h2 id="sync-progress">
            Synchronization progress
          </h2>
          <span
            class="sync-pill"
            :class="snapshot.phase"
          >{{ phaseLabels[snapshot.phase] }}</span>
        </div>
        <div v-if="snapshot.run">
          <p>{{ snapshot.run.mode === 'full' ? 'Full refresh' : 'Incremental refresh' }} · Started {{ stamp(snapshot.run.startedAt) }}</p>
          <progress
            :value="snapshot.run.jobs.done"
            :max="Math.max(1, totalJobs)"
            aria-label="Completed discovered synchronization jobs"
          />
          <p>{{ snapshot.run.jobs.done }} of {{ totalJobs }} discovered jobs complete. The total may increase as more pages are discovered.</p>
          <div class="sync-jobs">
            <span>{{ snapshot.run.jobs.pending }} pending</span>
            <span>{{ snapshot.run.jobs.processing }} processing</span>
            <span>{{ snapshot.run.jobs.failed }} awaiting retry</span>
          </div>
        </div>
        <p v-else-if="snapshot.phase === 'queued'">
          Waiting for the background worker to start.
        </p>
        <p v-else>
          Automatic incremental sync runs hourly; a full refresh runs daily.
        </p>
        <p v-if="cooldown && !busy">
          Manual sync available in {{ cooldown }} seconds.
        </p>
        <p
          v-if="exhausted"
          class="sync-feedback error"
        >
          Daily quota exhausted. Wait for the next Pacific quota day.
        </p>
        <p class="sync-muted">
          Status checked {{ stamp(snapshot.checkedAt) }} · Updates automatically every 5 seconds while this tab is visible.
        </p>
      </section>
      <div class="sync-metrics">
        <section class="sync-card">
          <h2>Published videos</h2><strong>{{ number(snapshot.videoCount) }}</strong>
        </section>
        <section class="sync-card">
          <h2>Published playlists</h2><strong>{{ number(snapshot.playlistCount) }}</strong>
        </section>
        <section class="sync-card">
          <h2>Last successful sync</h2><strong class="sync-date">{{ stamp(snapshot.syncedAt) }}</strong><p>Full refresh: {{ stamp(snapshot.lastFullAt) }}</p>
        </section>
        <section class="sync-card">
          <h2>Next scheduled sync</h2><strong class="sync-date">{{ busy ? 'After current run' : stamp(snapshot.nextSyncAt) }}</strong>
        </section>
      </div>
      <section
        class="sync-card"
        aria-labelledby="quota-title"
      >
        <h2 id="quota-title">
          YouTube API quota
        </h2>
        <div class="sync-title-row">
          <strong>{{ number(snapshot.quota.used) }} / {{ number(snapshot.quota.limit) }} units</strong><span>{{ number(Math.max(0, snapshot.quota.limit - snapshot.quota.used)) }} remaining</span>
        </div>
        <progress
          :value="snapshot.quota.used"
          :max="snapshot.quota.limit"
          aria-label="Catalog daily YouTube API quota used"
        />
        <p class="sync-muted">
          Catalog API requests only · Quota day {{ snapshot.quota.day }} (Pacific Time). Other applications using the same Google project are not counted here.
        </p>
      </section>
      <section
        class="sync-card"
        aria-labelledby="error-title"
      >
        <h2 id="error-title">
          Recent synchronization errors
        </h2>
        <p
          v-if="snapshot.lastError"
          class="sync-feedback error"
        >
          Last error: {{ snapshot.lastError }}
        </p>
        <p v-if="!snapshot.errors.length">
          No recorded errors.
        </p>
        <div
          v-else
          class="sync-table-wrap"
        >
          <table>
            <thead>
              <tr>
                <th scope="col">
                  Time
                </th><th scope="col">
                  Task
                </th><th scope="col">
                  Error code
                </th><th scope="col">
                  Attempt
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="(item, index) in snapshot.errors"
                :key="index"
              >
                <td>{{ stamp(item.at) }}</td><td>{{ item.kind }}</td><td>{{ item.code }}</td><td>{{ item.attempt }}</td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>
    </template>
  </main>
</template>

<style scoped>
.sync-dashboard { max-width: 1200px; margin: auto; padding: 28px 24px 48px; color: #25397c; display: grid; gap: 20px; }
.sync-heading, .sync-title-row, .sync-actions, .sync-jobs { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
.sync-heading h1 { margin: 0 0 6px; font-size: clamp(24px,4vw,32px); }
.sync-dashboard p { margin: 8px 0; color: #4a5d82; line-height: 1.65; }
.sync-actions button { min-height: 44px; }
.sync-card { min-width: 0; border: 1px solid #dee5f3; border-radius: 16px; padding: 20px; background: #fff; }
.sync-card h2 { font-size: 16px; margin: 0 0 12px; }
.sync-card strong { font-size: 26px; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.sync-card strong.sync-date { font-size: 18px; }
.sync-card .sync-muted { font-size: 13px; }
.sync-metrics { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 16px; }
.sync-pill { border-radius: 16px; background: #edf1fa; padding: 6px 12px; font-size: 13px; font-weight: 700; }
.sync-pill.running,.sync-pill.queued { background: #e5f0ff; color: #17467d; }
.sync-pill.retrying { background: #fff1d6; color: #825000; }
progress { width: 100%; height: 14px; accent-color: #25397c; margin-block: 12px; }
.sync-jobs { justify-content: flex-start; font-size: 14px; color: #4a5d82; }
.sync-feedback { padding: 12px 16px; border-radius: 10px; background: #eaf4ee; }
.sync-feedback.error { background: #fff0ed; color: #9f2b24; }
.sync-table-wrap { overflow-x: auto; }
table { border-collapse: collapse; width: 100%; text-align: left; font-size: 14px; }
th,td { padding: 12px; border-bottom: 1px solid #dee5f3; overflow-wrap: anywhere; }
@media(max-width:900px) { .sync-metrics { grid-template-columns: repeat(2,minmax(0,1fr)); } }
@media(max-width:480px) { .sync-dashboard { padding: 18px 12px; } .sync-metrics { grid-template-columns: 1fr; } .sync-actions { width: 100%; } .sync-actions button { flex: 1; } }
</style>
