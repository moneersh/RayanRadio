<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef } from 'vue';
import { ApiError, request } from '../api';
import { CMS_TIME_ZONE_LABEL } from '../time';
import { isRadioManagerSessionError } from './radioReport';
import { formatCount, formatTimestamp } from './report';
import { parseRadioTransferReport, TRANSFER_STATUSES, transferDirection, transferFailureLabel, transferModeLabel, transferOperationLabel, transferPhaseLabel, transferReasonLabel, transferRunLabel, transferStatusLabel, type RadioTransferReport, type RadioTransferRun, type TransferStatus } from './radioTransferReport';

const emit = defineEmits<{ (event: 'auth-required'): void }>();
const report = shallowRef<RadioTransferReport | null>(null);
const loading = ref(false);
const failed = ref(false);
const authRequired = ref(false);
const now = ref(Date.now());
const refreshAt = ref(0);
const filter = ref<TransferStatus | 'all'>('all');
const search = ref('');
const selectedRun = ref<{ runId: string; attempt: number } | null>(null);
const viewingPreviousRun = computed(() => selectedRun.value !== null && (selectedRun.value.runId !== report.value?.latest?.runId || selectedRun.value.attempt !== report.value?.latest?.attempt));
const detailsMissing = ref(false);
const latest = computed(() => {
  if (!selectedRun.value) return report.value?.latest ?? null;
  const selected = report.value?.selected;
  return !detailsMissing.value && selected?.runId === selectedRun.value.runId && selected.attempt === selectedRun.value.attempt ? selected : null;
});
const activeRun = computed(() => latest.value !== null && ['starting', 'running'].includes(latest.value.status));
const receiptStale = computed(() => activeRun.value && latest.value !== null && now.value - Date.parse(latest.value.receivedAt) >= (report.value?.staleAfterSeconds ?? 120) * 1000);
const scanStale = computed(() => latest.value?.scanAt !== null && latest.value?.scanAt !== undefined && now.value - Date.parse(latest.value.scanAt) >= 45 * 60000);
const countsKnown = computed(() => latest.value !== null && (latest.value.scanAt !== null || latest.value.counts.total > 0));
const refreshWait = computed(() => Math.max(0, Math.ceil((refreshAt.value - now.value) / 1000)));
const shownItems = computed(() => {
  const query = search.value.trim().toLocaleLowerCase();
  return latest.value?.items.filter(item => (filter.value === 'all' || item.status === filter.value)
    && (!query || `${item.path}\n${item.from ?? ''}`.toLocaleLowerCase().includes(query))) ?? [];
});
function runStatus(run: RadioTransferRun): string {
  return ['starting', 'running'].includes(run.status) && now.value - Date.parse(run.receivedAt) >= (report.value?.staleAfterSeconds ?? 120) * 1000 ? 'Update delayed' : transferRunLabel(run);
}
const statusText = computed(() => latest.value ? runStatus(latest.value) : 'Awaiting reports');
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
  if (!canRun() || loading.value || authRequired.value || manual && refreshWait.value > 0) return;
  const id = ++sequence;
  const selection = selectedRun.value;
  controller?.abort();
  const current = new AbortController();
  controller = current;
  loading.value = true;
  nextPollAt = now.value + 15000;
  if (manual) refreshAt.value = nextPollAt;
  clearPoll();
  try {
    const query = selection ? `?runId=${selection.runId}&attempt=${selection.attempt}` : '';
    const parsed = parseRadioTransferReport(await request<unknown>(`/api/admin/analytics/radio/transfers${query}`, { method: 'GET', signal: current.signal, cache: 'no-store' }));
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    if (selection && (parsed.selected?.runId !== selection.runId || parsed.selected.attempt !== selection.attempt)) throw new ApiError(502, 'radio_transfer_invalid_response');
    report.value = parsed;
    failed.value = false;
    detailsMissing.value = false;
  } catch (value) {
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    failed.value = true;
    if (isRadioManagerSessionError(value)) {
      authRequired.value = true;
      report.value = null;
      search.value = '';
      filter.value = 'all';
      emit('auth-required');
    } else {
      detailsMissing.value = selection !== null && value instanceof ApiError && value.status === 404;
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
function selectRun(run: RadioTransferRun | null) {
  sequence++;
  controller?.abort();
  clearPoll();
  loading.value = false;
  selectedRun.value = run ? { runId: run.runId, attempt: run.attempt } : null;
  detailsMissing.value = false;
  failed.value = false;
  filter.value = 'all';
  search.value = '';
  refreshAt.value = 0;
  nextPollAt = 0;
  void load();
}
function suspend() {
  sequence++;
  controller?.abort();
  loading.value = false;
  clearPoll();
  if (clock !== undefined) window.clearInterval(clock);
  clock = undefined;
}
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
    class="transfer-monitor"
    aria-labelledby="transfer-monitor-title"
    :aria-busy="loading"
  >
    <div class="tm-heading">
      <div>
        <p class="tm-eyebrow">
          MEDIA LIBRARY
        </p>
        <h2 id="transfer-monitor-title">
          Transfer monitor
        </h2>
        <p class="tm-description">
          Google Drive ↔ MediaCP FTP · Service 332
        </p>
      </div>
      <div class="tm-refresh">
        <button
          type="button"
          class="tm-button"
          :disabled="loading || refreshWait > 0 || authRequired"
          @click="load(true)"
        >
          {{ loading ? 'Updating…' : 'Refresh transfers' }}
        </button>
        <p>{{ refreshWait > 0 ? `Refresh available in ${refreshWait}s` : 'Checks every 15 seconds while open' }}</p>
      </div>
    </div>

    <div
      v-if="failed"
      class="tm-notice tm-error"
      role="alert"
    >
      <p v-if="authRequired">
        Sign in again to view private transfer reports.
      </p>
      <p v-else>
        {{ detailsMissing ? 'Details for this run are no longer available. Choose another run or return to latest.' : latest ? 'The monitor could not be refreshed. Showing the last received report.' : 'Transfer reports could not be loaded. The monitor will retry while this view is open.' }}
      </p>
      <a
        v-if="authRequired"
        class="tm-button"
        href="/api/admin/login"
      >Continue with Google</a>
    </div>
    <p
      v-if="loading && !report"
      class="tm-empty"
      role="status"
    >
      Loading transfer reports…
    </p>
    <div
      v-if="report && !report.latest && !selectedRun"
      class="tm-empty tm-no-data"
      role="status"
    >
      <h3>No transfer reports yet</h3>
      <p>Reporting has not connected to the CMS yet. The queue and sync result are unknown until a run reports.</p>
    </div>

    <div
      v-if="selectedRun && !authRequired"
      class="tm-notice tm-previous-run"
    >
      <p>{{ viewingPreviousRun ? 'Viewing previous run' : 'Viewing selected run' }} #{{ selectedRun.runId }} · attempt {{ selectedRun.attempt }}. This report describes that run's library scan.</p>
      <button
        class="tm-button"
        type="button"
        @click="selectRun(null)"
      >
        Back to latest
      </button>
    </div>

    <template v-if="latest">
      <div class="tm-run-heading">
        <div>
          <span
            class="tm-badge tm-run-status"
            :class="{ 'tm-badge-running': activeRun && !receiptStale, 'tm-badge-verified': latest.status === 'complete', 'tm-badge-failed': latest.status === 'failed' || latest.status === 'conflicts', 'tm-badge-waiting': receiptStale }"
          >{{ statusText }}</span>
          <h3>{{ selectedRun ? 'Selected run' : activeRun ? 'Current run' : 'Latest run' }}</h3>
          <p>{{ transferModeLabel(latest.mode) }} · {{ transferPhaseLabel(latest.phase) }}</p>
        </div>
        <a
          class="tm-run-link"
          :href="latest.url"
          target="_blank"
          rel="noopener noreferrer"
        >View run #{{ latest.runId }}<span v-if="latest.attempt > 1"> · attempt {{ latest.attempt }}</span> ↗</a>
      </div>
      <p
        v-if="receiptStale"
        class="tm-notice tm-warning tm-stale"
        role="status"
      >
        No update has arrived from this active run for over two minutes. Its current state is unknown; the last reported operations remain below.
      </p>
      <p
        v-if="scanStale"
        class="tm-notice tm-warning tm-scan-stale"
        role="status"
      >
        The last reported library scan is over 45 minutes old. The queue may have changed. Scheduled runs can be delayed.
      </p>
      <p
        v-if="latest.mode === 'dry-run'"
        class="tm-notice tm-plan-note"
      >
        Dry run: these operations were planned only. No library changes were applied.
      </p>
      <p
        v-if="latest.error"
        class="tm-notice tm-error tm-run-error"
      >
        {{ latest.error.code === 'conflicts' ? 'Conflicting library changes need review.' : latest.error.code === 'cancelled' ? 'This run stopped before completion.' : 'This run did not finish successfully.' }}
        {{ transferFailureLabel(latest.error.class) }}
        Last reported stage: {{ transferPhaseLabel(latest.error.phase) }}. Check the run for further details.
      </p>

      <dl class="tm-times">
        <div><dt>Started</dt><dd><time :datetime="latest.startedAt">{{ formatTimestamp(latest.startedAt) }}</time></dd></div>
        <div>
          <dt>Last library scan</dt><dd>
            <time
              v-if="latest.scanAt"
              :datetime="latest.scanAt"
            >{{ formatTimestamp(latest.scanAt) }}</time><span v-else>Not reported yet</span>
          </dd>
        </div>
        <div><dt>Last report received</dt><dd><time :datetime="latest.receivedAt">{{ formatTimestamp(latest.receivedAt) }}</time></dd></div>
        <div v-if="latest.finishedAt">
          <dt>Finished</dt><dd><time :datetime="latest.finishedAt">{{ formatTimestamp(latest.finishedAt) }}</time></dd>
        </div>
      </dl>
      <dl class="tm-counts">
        <div
          v-for="state in TRANSFER_STATUSES"
          :key="state"
          :data-transfer-count="state"
        >
          <dt>{{ transferStatusLabel(state) }}</dt><dd>{{ countsKnown ? formatCount(latest.counts[state]) : '—' }}</dd>
        </div>
      </dl>
      <div
        v-if="countsKnown && latest.counts.total > 0"
        class="tm-progress"
      >
        <p id="transfer-progress-label">
          <strong>{{ formatCount(latest.counts.verified) }} of {{ formatCount(latest.counts.total) }}</strong> operations verified
        </p>
        <progress
          :value="latest.counts.verified"
          :max="latest.counts.total"
          aria-labelledby="transfer-progress-label"
        />
        <p class="tm-note">
          Verified means an operation passed its checks. The run is complete only after its results are saved. Progress counts operations, not file bytes.
        </p>
      </div>
      <p
        v-else-if="!countsKnown"
        class="tm-empty"
      >
        Waiting for a library scan. No queue has been reported for this run yet.
      </p>
      <p
        v-else-if="latest.status === 'complete'"
        class="tm-empty tm-idle"
      >
        {{ latest.mode === 'dry-run' ? 'No operations were planned in this scan.' : 'No operations were needed in this run.' }}
      </p>

      <template v-if="latest.items.length">
        <div class="tm-filters">
          <label for="transfer-status-filter">Operation status<select
            id="transfer-status-filter"
            v-model="filter"
          ><option value="all">All statuses</option><option
            v-for="state in TRANSFER_STATUSES"
            :key="state"
            :value="state"
          >{{ transferStatusLabel(state) }}</option></select></label>
          <label
            class="tm-search"
            for="transfer-path-search"
          >Find a file or folder<input
            id="transfer-path-search"
            v-model="search"
            type="search"
            maxlength="512"
            placeholder="Search reported paths"
          ></label>
        </div>
        <p
          v-if="latest.truncated"
          class="tm-note tm-truncated"
        >
          This report includes {{ formatCount(latest.items.length) }} of {{ formatCount(latest.counts.total) }} operations. Counts include the full plan.
        </p>
        <div
          v-if="shownItems.length"
          class="tm-table-wrap"
          tabindex="0"
          aria-label="Reported transfer operations"
        >
          <table class="tm-table tm-operations">
            <caption class="tm-sr-only">
              Reported operations from the latest library scan
            </caption>
            <thead>
              <tr>
                <th scope="col">
                  File or folder
                </th><th scope="col">
                  Operation
                </th><th scope="col">
                  Direction
                </th><th scope="col">
                  Status
                </th>
              </tr>
            </thead>
            <tbody>
              <tr
                v-for="item in shownItems"
                :key="item.id"
              >
                <td class="tm-file">
                  <span
                    class="tm-path"
                    dir="auto"
                  >{{ item.path }}</span><span
                    v-if="item.from"
                    class="tm-detail"
                  >From: <bdi>{{ item.from }}</bdi></span><span
                    v-if="item.reason"
                    class="tm-detail"
                  >{{ transferReasonLabel(item.reason) }}</span>
                </td>
                <td>{{ transferOperationLabel(item.type) }}</td><td>{{ transferDirection(item) }}</td>
                <td>
                  <span
                    class="tm-badge"
                    :class="`tm-badge-${item.status}`"
                  >{{ transferStatusLabel(item.status) }}</span>
                </td>
              </tr>
            </tbody>
          </table>
        </div>
        <p
          v-else
          class="tm-empty"
          role="status"
        >
          No reported operations match these filters.
        </p>
      </template>
      <p
        v-if="latest.storage.warning"
        class="tm-notice tm-warning"
      >
        MediaCP storage is approaching its reserved limit.
      </p>
    </template>

    <div
      v-if="report && report.runs.length"
      class="tm-history"
    >
      <h3>Recent runs</h3>
      <div
        class="tm-table-wrap"
        tabindex="0"
        aria-label="Recent transfer runs"
      >
        <table class="tm-table tm-runs">
          <caption class="tm-sr-only">
            Recent library synchronization runs
          </caption>
          <thead>
            <tr>
              <th scope="col">
                Run
              </th><th scope="col">
                Status
              </th><th scope="col">
                Verified operations
              </th><th scope="col">
                Started
              </th><th scope="col">
                Finished
              </th>
            </tr>
          </thead>
          <tbody>
            <tr
              v-for="run in report.runs"
              :key="`${run.runId}/${run.attempt}`"
            >
              <td>
                <a
                  :href="run.url"
                  target="_blank"
                  rel="noopener noreferrer"
                >#{{ run.runId }}<span v-if="run.attempt > 1"> · attempt {{ run.attempt }}</span> ↗</a><span class="tm-detail">{{ transferModeLabel(run.mode) }}</span><button
                  class="tm-history-detail"
                  type="button"
                  :aria-label="`View details for run ${run.runId}, attempt ${run.attempt}`"
                  :disabled="authRequired || selectedRun?.runId === run.runId && selectedRun?.attempt === run.attempt"
                  @click="selectRun(run)"
                >
                  View details
                </button>
              </td>
              <td>{{ runStatus(run) }}</td><td>{{ run.counts.total > 0 || run.status === 'complete' ? `${formatCount(run.counts.verified)} / ${formatCount(run.counts.total)}` : '—' }}</td>
              <td><time :datetime="run.startedAt">{{ formatTimestamp(run.startedAt) }}</time></td><td>
                <time
                  v-if="run.finishedAt"
                  :datetime="run.finishedAt"
                >{{ formatTimestamp(run.finishedAt) }}</time><span v-else>Not reported</span>
              </td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
    <p class="tm-footer">
      Reports describe the queue at the time of a library scan. The 15-minute schedule requests runs at :07, :22, :37 and :52 each hour ({{ CMS_TIME_ZONE_LABEL }} time); timing can vary.
    </p>
  </section>
</template>

<style scoped>
.transfer-monitor { margin: 28px 0; padding: 26px; min-width: 0; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; color: #34496d; }
.tm-heading, .tm-run-heading { display: flex; align-items: start; justify-content: space-between; gap: 18px; flex-wrap: wrap; }
.tm-eyebrow { margin: 0 0 5px; color: #548580; font-size: .7rem; font-weight: 750; letter-spacing: .12em; }
.transfer-monitor h2 { margin: 0; color: #263b60; font-size: 1.25rem; line-height: 1.5; letter-spacing: -.02em; }
.tm-description { margin: 6px 0 0; color: #718199; font-size: .875rem; line-height: 1.7; }
.tm-refresh { text-align: right; }
.tm-refresh p, .tm-note, .tm-footer { margin: 8px 0 0; color: #75839a; font-size: .75rem; line-height: 1.8; }
.tm-button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 14px; border: 1px solid #c9d9dc; border-radius: 8px; color: #326a68; background: #f8fcfb; font-size: .875rem; font-weight: 650; text-decoration: none; }
.tm-button:hover:not(:disabled) { border-color: #82aaa5; background: #eef7f5; }
.tm-button:disabled { opacity: .55; cursor: not-allowed; }
.tm-button:focus-visible, .tm-run-link:focus-visible, .tm-table a:focus-visible, .tm-filters input:focus-visible, .tm-filters select:focus-visible, .tm-table-wrap:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.tm-run-heading { margin-top: 25px; padding-top: 23px; border-top: 1px solid #e5ebf2; align-items: center; }
.transfer-monitor h3 { margin: 0; color: #34496d; font-size: 1rem; line-height: 1.6; }
.tm-run-heading h3 { display: inline; margin-left: 10px; }
.tm-run-heading p { margin: 8px 0 0; color: #75839a; font-size: .8125rem; }
.tm-run-link, .tm-table a { color: #2a706b; font-size: .8125rem; font-weight: 600; text-decoration: underline; text-underline-offset: 3px; }
.tm-badge { display: inline-flex; align-items: center; padding: 4px 9px; border-radius: 5px; color: #62758e; background: #eef2f7; font-size: .75rem; font-weight: 650; line-height: 1.5; white-space: nowrap; }
.tm-badge-running { color: #286d71; background: #e5f3f3; }
.tm-badge-verified { color: #397453; background: #eaf5ed; }
.tm-badge-failed, .tm-badge-blocked { color: #984d42; background: #fcf0ec; }
.tm-badge-waiting { color: #886735; background: #fbf4e7; }
.tm-times { display: flex; gap: 16px 30px; flex-wrap: wrap; margin: 23px 0; }
.tm-times dt { color: #7a879a; font-size: .75rem; line-height: 1.7; }
.tm-times dd { margin: 5px 0 0; color: #536781; font-size: .8125rem; line-height: 1.7; }
.tm-counts { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); margin: 20px 0; border: 1px solid #e1e8f1; border-radius: 9px; background: #fafbfd; }
.tm-counts > div { min-width: 0; padding: 15px 17px; border-right: 1px solid #e1e8f1; }
.tm-counts > div:last-child { border-right: 0; }
.tm-counts dt { color: #74839b; font-size: .75rem; line-height: 1.7; }
.tm-counts dd { margin: 5px 0 0; color: #2e466a; font-size: 1.55rem; font-weight: 700; line-height: 1.4; font-variant-numeric: tabular-nums; overflow-wrap: anywhere; }
.tm-counts [data-transfer-count=running] dd, .tm-counts [data-transfer-count=verified] dd { color: #2d7973; }
.tm-counts [data-transfer-count=failed] dd { color: #a15d50; }
.tm-progress { margin: 21px 0; }
.tm-progress > p:first-child { margin: 0 0 9px; color: #718199; font-size: .8125rem; }
.tm-progress strong { color: #344f70; font-weight: 650; }
.tm-progress progress { display: block; width: 100%; height: 7px; border: 0; border-radius: 5px; overflow: hidden; background: #e9eef4; accent-color: #498c84; }
.tm-progress progress::-webkit-progress-bar { background: #e9eef4; }
.tm-progress progress::-webkit-progress-value { background: #498c84; }
.tm-progress progress::-moz-progress-bar { background: #498c84; }
.tm-notice { margin: 17px 0; padding: 13px 15px; border: 1px solid #d9e8e5; border-radius: 8px; background: #f5faf9; color: #4d706d; font-size: .8125rem; line-height: 1.8; overflow-wrap: anywhere; }
.tm-notice p { margin: 0; }
.tm-notice .tm-button { margin-top: 12px; }
.tm-warning { border-color: #ecdec0; color: #856431; background: #fffaf0; }
.tm-error { border-color: #eed5c7; color: #945144; background: #fff8f3; }
.tm-empty { padding: 16px 0; color: #708198; font-size: .875rem; line-height: 1.8; }
.tm-no-data { margin-top: 22px; padding: 25px; border: 1px dashed #d6e1e9; border-radius: 9px; background: #fafcfd; }
.tm-no-data p { margin: 8px 0 0; }
.tm-filters { display: flex; align-items: end; flex-wrap: wrap; gap: 12px; margin: 24px 0 15px; }
.tm-filters label { display: flex; flex-direction: column; gap: 6px; color: #637795; font-size: .75rem; font-weight: 600; }
.tm-filters input, .tm-filters select { min-height: 42px; max-width: 100%; padding: 8px 11px; border: 1px solid #d5dfeb; border-radius: 7px; background: #fff; color: #344d70; font: inherit; font-size: .8125rem; }
.tm-search { flex: 1; max-width: 420px; min-width: 180px; }
.tm-table-wrap { max-width: 100%; overflow-x: auto; border: 1px solid #e2e9f1; border-radius: 8px; }
.tm-table { width: 100%; border-collapse: collapse; text-align: left; font-size: .8125rem; line-height: 1.7; }
.tm-table th, .tm-table td { padding: 13px 15px; border-bottom: 1px solid #e7ecf3; text-align: left; vertical-align: top; }
.tm-table th { color: #73839a; background: #f6f8fb; font-size: .75rem; font-weight: 600; white-space: nowrap; }
.tm-table tbody tr:last-child td { border-bottom: 0; }
.tm-table td:not(.tm-file) { min-width: 100px; }
.tm-file { width: 46%; min-width: 220px; }
.tm-path { display: block; color: #344d70; font-weight: 600; overflow-wrap: anywhere; white-space: pre-wrap; }
.tm-detail { display: block; margin-top: 3px; color: #8190a4; font-size: .75rem; overflow-wrap: anywhere; }
.tm-history { margin-top: 30px; }
.tm-history h3 { margin-bottom: 13px; }
.tm-history-detail { display: block; margin-top: 6px; min-height: 32px; padding: 4px 0; border: 0; background: none; color: #2a706b; font: inherit; font-size: .75rem; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; }
.tm-history-detail:disabled { opacity: .5; cursor: default; }
.tm-history-detail:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.tm-previous-run { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; }
.tm-previous-run .tm-button { margin: 0; flex-shrink: 0; }
.tm-runs td { white-space: nowrap; }
.tm-truncated { margin-bottom: 10px; }
.tm-footer { margin-top: 23px; padding-top: 17px; border-top: 1px solid #e5ebf2; }
.tm-sr-only { position: absolute; width: 1px; height: 1px; padding: 0; margin: -1px; overflow: hidden; clip: rect(0, 0, 0, 0); white-space: nowrap; border: 0; }
@media (max-width: 800px) { .tm-counts { grid-template-columns: repeat(3, minmax(0, 1fr)); } .tm-counts > div:nth-child(3) { border-right: 0; } .tm-counts > div:nth-child(-n+3) { border-bottom: 1px solid #e1e8f1; } }
@media (max-width: 600px) { .transfer-monitor { padding: 18px; } .tm-heading { gap: 16px; } .tm-refresh { text-align: left; } .tm-heading, .tm-run-heading { align-items: stretch; } .tm-times { gap: 12px 22px; } .tm-counts > div { padding: 12px; } .tm-counts dd { font-size: 1.3rem; } .tm-table th, .tm-table td { padding: 11px; } .tm-filters label { flex: 1; } .tm-search { max-width: none; } .tm-no-data { padding: 18px; } }
</style>
