<script setup lang="ts">
import { computed, onActivated, onDeactivated, onBeforeUnmount, onMounted, ref } from 'vue';
import { ApiError, request } from './api';
import { CMS_TIME_ZONE, CMS_TIME_ZONE_LABEL } from './time';
import type { AdminSession } from './types';

interface Comment {
  id: string; text: string; postUrl: string; createdAt: string; status: 'pending' | 'approved' | 'hidden';
  pinned: boolean; sourceHidden: boolean; sourceDeleted: boolean; screeningReason: string | null;
  verifiedAt: string; validUntil: string; revision: number;
}
interface Report {
  comments: Comment[];
  settings: { enabled: boolean; displayCount: number; rotationHours: number; maxAgeDays: number; revision: number };
  sync: { configured: boolean; webhookConfigured: boolean; status: string; lastSuccessAt: string | null; lastError: string | null; hasMore: boolean; probeCount: number };
  nextCursor: string | null;
}
const endpoint = '/api/admin/facebook-comments';
const report = ref<Report | null>(null);
const session = ref<AdminSession | null>(null);
const filter = ref('pending');
const cursor = ref('');
const busy = ref(false);
const problem = ref('');
const notice = ref('');
const signedOut = ref(false);
const connectionError = ref<string | null>(null);
const now = ref(Date.now());
let generation = 0;
let active = true;
let clock: number | undefined;
const date = (value: string | null) => value ? new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: CMS_TIME_ZONE }).format(new Date(value)) + ` ${CMS_TIME_ZONE_LABEL}` : 'Not yet';
const sourceLink = (value: string) => /^https:\/\/www\.facebook\.com\/160133870515753_[1-9]\d{0,29}$/.test(value) ? value : 'https://www.facebook.com/RayanFMRadio';
function eligible(comment: Comment) {
  // An expired snapshot may be reverified by the backend during approval.
  return !comment.sourceHidden && !comment.sourceDeleted && !comment.screeningReason;
}
function visibilityWarning(comment: Comment) {
  if (comment.sourceDeleted) return 'Removed or inaccessible on Facebook.';
  if (comment.sourceHidden) return 'Hidden on Facebook.';
  if (comment.screeningReason) return `Screening flag: ${comment.screeningReason}. This comment cannot be approved.`;
  if (Date.parse(comment.createdAt) < now.value - 90 * 86400000) return 'This comment is older than 90 days and cannot appear on the website. Choose a more recent comment.';
  if (!Number.isFinite(Date.parse(comment.validUntil)) || Date.parse(comment.validUntil) <= now.value) return 'Source verification expired. This comment is not shown on the website until Facebook verification succeeds again. Sync Facebook to refresh it.';
  return null;
}
function connectionProblem(code: string | null | undefined) {
  if (code === 'facebook_comments_reconnect_required') return 'Facebook Page authorization needs renewal. Your Google CMS sign-in remains active. Ask an authorized Page owner to reconnect the Page securely, then choose “Test up to 10 comments” again. If Meta requests account confirmation, complete that first. Never paste the token here.';
  if (code === 'facebook_comments_permission_required') return 'Meta has not granted Facebook comment access. Your Google CMS sign-in remains active. An authorized Page owner must renew the Page connection with pages_read_user_content, then test again. Never paste the token here.';
  return null;
}
function sourceProblem(code: string | null | undefined) {
  if (code === 'facebook_comments_invalid_response') return 'Facebook returned an incomplete or unsupported response. Source verification could not finish. Try synchronization again; if this continues, ask the site owner to check the Facebook connection.';
  if (code === 'facebook_comments_timeout') return 'Facebook did not respond in time. Reload the saved comments to check progress before starting another sync.';
  if (code === 'facebook_comments_unavailable') return 'Facebook could not be reached. Reload the saved comments to check what was saved, then try synchronization again.';
  if (code === 'facebook_comments_source_unavailable') return 'The Facebook post or comment is unavailable at its source. Sync Facebook and review its current status before approving it.';
  return null;
}
const connectionIssue = computed(() => {
  const code = connectionError.value || report.value?.sync.lastError;
  return connectionProblem(code) ? code : null;
});
const collectionBlocked = computed(() => Boolean(connectionIssue.value));
const showImportProgress = computed(() => Boolean(report.value?.sync.lastSuccessAt && report.value.sync.hasMore && !report.value.sync.lastError && !connectionError.value));
const emptyMessage = computed(() => collectionBlocked.value
  ? 'Facebook comment collection is blocked until the Page connection is restored. An authorized Page owner needs to renew access, then run the connection test to import comments for review.'
  : 'No comments in this view. Collect real comments using the connection test or synchronization. Nothing is published automatically.');
const connectionMessage = computed(() => {
  const sync = report.value?.sync;
  const problem = connectionProblem(connectionIssue.value);
  if (problem) return problem;
  if (!sync?.configured) return 'The Facebook Page connection needs server-side setup.';
  const source = sourceProblem(sync.lastError);
  if (source) return source;
  if (sync.lastError) return 'Facebook synchronization is unavailable. Existing comments disappear when their source verification expires. Try again shortly.';
  return sync.lastSuccessAt ? 'Facebook synchronization is connected. Newly collected comments wait for your approval.' : 'Test the connection to collect up to 10 comments from one recent Page post.';
});
function failure(cause: unknown) {
  if (cause instanceof ApiError) {
    const problem = connectionProblem(cause.code);
    if (problem) { connectionError.value = cause.code; return problem; }
    if (cause.code === 'csrf_token_invalid') {
      session.value = null;
      return 'Your CMS session changed. Reload the saved comments, then choose the action again. Your Google sign-in may still be active.';
    }
    if ((cause.status === 401 || cause.status === 403) && !cause.code.startsWith('facebook_comments_')) {
      signedOut.value = true;
      session.value = null;
      report.value = null;
      return 'Sign in with the approved Google administrator account to continue.';
    }
    const source = sourceProblem(cause.code);
    if (source) return source;
    if (cause.status === 0) return 'The CMS could not be reached. Check your connection, then reload the saved comments before trying the action again.';
    if (cause.code === 'facebook_comments_not_eligible') return 'This comment is unavailable at its source or has a screening flag. Sync Facebook and review the latest comment before approving.';
    if (cause.code === 'facebook_comments_pin_limit') return 'Up to six comments can be pinned. Unpin another comment first.';
    if (cause.code === 'facebook_comments_approval_limit') return 'Up to 100 comments can be approved. Hide older selections before approving more.';
    if (cause.status === 409) return 'The comment or settings changed. Reload the latest saved data before trying again.';
    if (cause.status === 429) return 'A sync is running or requests are arriving too quickly. Wait one minute and try again.';
  }
  return 'The request could not be confirmed. Reload the saved comments before trying again.';
}
async function freshSession() {
  const value = await request<AdminSession>('/api/admin/session');
  if (value?.email !== 'rayanfm90.2@gmail.com' || typeof value.csrfToken !== 'string' || !value.csrfToken.trim()) throw new ApiError(403, 'access_denied');
  return value;
}
async function load() {
  const current = ++generation;
  busy.value = true;
  problem.value = '';
  now.value = Date.now();
  try {
    if (!session.value) {
      const value = await freshSession();
      if (!active || current !== generation) return;
      session.value = value;
      signedOut.value = false;
    }
    const value = await request<Report>(`${endpoint}?status=${filter.value}${cursor.value ? `&cursor=${cursor.value}` : ''}`);
    if (active && current === generation) { report.value = value; connectionError.value = null; }
  } catch (cause) { if (active && current === generation) problem.value = failure(cause); }
  finally { if (active && current === generation) busy.value = false; }
}
async function mutate(path: string, method: string, body: unknown) {
  if (!active || busy.value || !session.value) return;
  const current = ++generation;
  busy.value = true;
  problem.value = '';
  notice.value = '';
  try {
    const value = await freshSession();
    if (!active || current !== generation) return;
    session.value = value;
    signedOut.value = false;
    await request(endpoint + path, { method, headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': value.csrfToken }, body: JSON.stringify(body) });
    if (!active || current !== generation) return;
    notice.value = path === '/sync' ? 'Synchronization finished. Review collected comments below.' : 'Saved. The public section will refresh automatically.';
    await load();
  } catch (cause) { if (active && current === generation) { problem.value = failure(cause); if (!signedOut.value) await refreshAfterFailure(current); } }
  finally { if (active && current === generation) busy.value = false; }
}
async function refreshAfterFailure(current: number) {
  try {
    const value = await request<Report>(`${endpoint}?status=${filter.value}`);
    if (active && current === generation) { report.value = value; cursor.value = ''; now.value = Date.now(); }
  } catch { /* Keep the actionable error and require a manual reload. */ }
}
function chooseFilter() { cursor.value = ''; notice.value = ''; void load(); }
function more() { cursor.value = report.value?.nextCursor || ''; void load(); }
function startClock() { now.value = Date.now(); if (clock === undefined) clock = window.setInterval(() => { now.value = Date.now(); }, 60000); }
function stopClock() { if (clock !== undefined) window.clearInterval(clock); clock = undefined; }
onMounted(() => { startClock(); void load(); });
onActivated(() => { if (!active) { active = true; startClock(); void load(); } });
onDeactivated(() => { active = false; generation++; busy.value = false; stopClock(); });
onBeforeUnmount(() => { active = false; generation++; stopClock(); });
</script>

<template>
  <main class="comments-page">
    <header class="comments-heading">
      <div>
        <p class="comments-eyebrow">
          LISTENER VOICES
        </p>
        <h1>Facebook Comments</h1>
        <p>Review genuine comments from Rayan FM’s own Facebook posts before they appear on the website.</p>
      </div>
      <button
        :disabled="busy"
        @click="load"
      >
        Reload comments
      </button>
    </header>
    <p
      v-if="problem"
      class="comments-error"
      role="alert"
    >
      {{ problem }}
    </p>
    <p
      v-if="notice"
      class="comments-notice"
      role="status"
    >
      {{ notice }}
    </p>
    <a
      v-if="signedOut"
      href="/api/admin/login"
    >Sign in with Google</a>
    <section
      v-if="report"
      class="comments-setup"
      aria-labelledby="comments-connection"
    >
      <h2 id="comments-connection">
        Facebook connection
      </h2>
      <p>{{ connectionMessage }}</p>
      <a
        v-if="collectionBlocked"
        class="comments-connection-help"
        href="https://developers.facebook.com/tools/explorer/"
        target="_blank"
        rel="noopener noreferrer"
      >Open Meta connection tools</a>
      <p>Last successful sync: {{ date(report.sync.lastSuccessAt) }}. Initial sample collected: {{ report.sync.probeCount }} / 10.</p>
      <p v-if="!report.sync.webhookConfigured">
        Real-time webhooks need the Meta app secret, a private verification token, and the Page feed subscription. Scheduled reconciliation runs every 15 minutes.
      </p>
      <p v-if="showImportProgress">
        The post import has more pages to scan. Synchronization continues from its saved position.
      </p>
      <div class="comments-actions">
        <button
          :disabled="busy || !session || !report.sync.configured"
          @click="mutate('/sync', 'POST', { probe: true })"
        >
          Test up to 10 comments
        </button>
        <button
          :disabled="busy || !session || !report.sync.configured"
          @click="mutate('/sync', 'POST', { probe: false })"
        >
          Sync Facebook
        </button>
      </div>
    </section>
    <section
      v-if="report"
      class="comments-settings"
      aria-labelledby="comments-display"
    >
      <div>
        <h2 id="comments-display">
          Website display
        </h2>
        <p>Six approved comments rotate every six hours. Eligible comments are from the last 90 days. Names and profile photos are never displayed.</p>
        <p>Approval applies to the exact text shown. Edits require another review. Screening flags, source removal and expired verification prevent display.</p>
      </div>
      <button
        :disabled="busy || !session"
        @click="mutate('/settings', 'PUT', { enabled: !report.settings.enabled, revision: report.settings.revision })"
      >
        {{ report.settings.enabled ? 'Disable website section' : 'Enable website section' }}
      </button>
      <p>Website section: <strong>{{ report.settings.enabled ? 'Enabled — approved comments only' : 'Disabled' }}</strong></p>
    </section>
    <div class="comments-toolbar">
      <label for="comments-filter">Review status</label>
      <select
        id="comments-filter"
        v-model="filter"
        :disabled="busy"
        @change="chooseFilter"
      >
        <option value="all">
          All collected comments
        </option>
        <option value="pending">
          Pending review
        </option>
        <option value="approved">
          Approved comments
        </option>
        <option value="hidden">
          Hidden comments
        </option>
      </select>
      <span
        v-if="busy"
        role="status"
      >Loading…</span>
    </div>
    <p
      v-if="report && !report.comments.length && !busy"
      class="comments-empty"
    >
      {{ emptyMessage }}
    </p>
    <div
      v-if="report"
      class="comments-list"
    >
      <article
        v-for="comment in report.comments"
        :key="comment.id"
        class="comment-review"
      >
        <div class="comment-meta">
          <strong>{{ comment.status }}</strong><span v-if="comment.pinned">Pinned</span><time :datetime="comment.createdAt">{{ date(comment.createdAt) }}</time>
        </div>
        <blockquote dir="auto">
          {{ comment.text }}
        </blockquote>
        <p
          v-if="visibilityWarning(comment)"
          class="comment-warning"
        >
          {{ visibilityWarning(comment) }}
        </p>
        <a
          :href="sourceLink(comment.postUrl)"
          target="_blank"
          rel="noopener noreferrer"
        >View original Facebook post</a>
        <div class="comments-actions">
          <button
            :disabled="busy || !session || !eligible(comment) || comment.status === 'approved'"
            @click="mutate('/' + comment.id, 'PATCH', { action: 'approve', revision: comment.revision })"
          >
            Approve for website
          </button>
          <button
            :disabled="busy || !session || comment.status === 'hidden'"
            @click="mutate('/' + comment.id, 'PATCH', { action: 'hide', revision: comment.revision })"
          >
            Hide from website
          </button>
          <button
            :disabled="busy || !session || comment.status !== 'approved' || !eligible(comment)"
            @click="mutate('/' + comment.id, 'PATCH', { action: comment.pinned ? 'unpin' : 'pin', revision: comment.revision })"
          >
            {{ comment.pinned ? 'Unpin comment' : 'Pin comment' }}
          </button>
        </div>
      </article>
    </div>
    <div class="comments-actions">
      <button
        v-if="cursor"
        :disabled="busy"
        @click="chooseFilter"
      >
        First page
      </button>
      <button
        v-if="report?.nextCursor"
        :disabled="busy"
        @click="more"
      >
        Next page
      </button>
    </div>
  </main>
</template>

<style scoped>
.comments-page{max-width:1120px;margin:auto;padding:40px 24px 72px;color:#243879}.comments-heading{display:flex;align-items:flex-start;justify-content:space-between;gap:24px}.comments-eyebrow{font-size:13px;letter-spacing:.12em;color:#a8480c;font-weight:700}.comments-page h1{font-size:36px;margin:8px 0 12px}.comments-page h2{font-size:22px;margin:0 0 12px}.comments-page p{font-size:16px;line-height:1.8}.comments-page button,.comments-page select{min-height:44px;padding:10px 16px;border:1px solid #c9d3e8;border-radius:10px;background:#fff;color:#243879;font:inherit;cursor:pointer}.comments-page button:disabled{opacity:.5;cursor:default}.comments-page button:focus-visible,.comments-page a:focus-visible,.comments-page select:focus-visible{outline:3px solid #f57e20;outline-offset:3px}.comments-setup,.comments-settings,.comment-review{padding:24px;border:1px solid #dce3ef;border-radius:16px;background:#fff;margin-block:24px}.comments-error,.comment-warning{background:#fff1e9;color:#863c15;padding:14px;border-radius:8px}.comments-notice{padding:14px;background:#e8f5ed}.comments-actions,.comments-toolbar,.comment-meta{display:flex;align-items:center;gap:12px;flex-wrap:wrap}.comments-toolbar{margin-block:32px 16px}.comment-meta{font-size:14px;color:#556582}.comment-meta strong{text-transform:capitalize;color:#243879}.comment-review blockquote{margin:20px 0;font-size:18px;line-height:1.9;white-space:pre-wrap;overflow-wrap:anywhere}.comments-actions{margin-top:20px}.comments-empty{padding:28px;border:1px dashed #c9d3e8;border-radius:16px}.comment-review a{display:inline-flex;min-height:44px;align-items:center;color:#243879;text-underline-offset:4px}@media(max-width:640px){.comments-heading{flex-direction:column}.comments-page h1{font-size:30px}.comments-setup,.comments-settings,.comment-review{padding:20px}}
</style>
