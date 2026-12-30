<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef } from 'vue';
import { ApiError, request } from '../api';
import { newsroomPermission, platformOwner } from '../newsroom';
import type { AdminSession } from '../types';
import { formatTimestamp } from './report';
import { facebookAuthorizationDestination, navigateToFacebook, parseFacebookConnection, parseFacebookFinancialAccess, type FacebookConnection, type FacebookFinancialAccess } from './facebookReport';

const props = defineProps<{ session: AdminSession }>();
const emit = defineEmits<{ (event: 'changed'): void; (event: 'auth-required'): void }>();
const owner = computed(() => platformOwner(props.session));
const connection = shallowRef<FacebookConnection | null>(null);
const access = shallowRef<FacebookFinancialAccess | null>(null);
const visibility = ref<FacebookFinancialAccess['visibility']>('owner_only');
const loading = ref(false), changing = ref(false), failure = ref(''), notice = ref('');
let mounted = false, active = true, disposed = false, generation = 0;
let controller: AbortController | undefined, deadline: number | undefined;
const canRun = () => mounted && active && !disposed && document.visibilityState !== 'hidden'
  && newsroomPermission(props.session, 'newsroom.analytics.facebook.read');
const canManage = computed(() => owner.value && Boolean(props.session.csrfToken) && access.value?.canManage === true);

function fail(error: unknown) {
  if (error instanceof ApiError && !error.code.startsWith('facebook_') && [401, 403].includes(error.status)) emit('auth-required');
  failure.value = error instanceof ApiError && error.status === 429 ? 'Meta requests are temporarily limited. Wait before trying again.'
    : 'The Facebook connection or visibility setting could not be confirmed. Refresh status before retrying.';
}
function begin() {
  controller?.abort();
  if (deadline !== undefined) window.clearTimeout(deadline);
  const current = ++generation, signal = new AbortController();
  controller = signal; deadline = window.setTimeout(() => signal.abort(), 20000);
  return { current, signal, valid: () => canRun() && current === generation && !signal.signal.aborted };
}
function finish(current: number) {
  if (current !== generation) return;
  if (deadline !== undefined) window.clearTimeout(deadline);
  deadline = undefined; controller = undefined; loading.value = changing.value = false;
}
async function refresh() {
  if (!canRun() || loading.value || changing.value) return;
  const task = begin(); loading.value = true; failure.value = '';
  try {
    const [policy, status] = await Promise.all([
      request<unknown>('/api/admin/analytics/facebook/access', { signal: task.signal.signal }),
      owner.value ? request<unknown>('/api/admin/oauth/facebook/status', { signal: task.signal.signal }) : Promise.resolve(null),
    ]);
    if (!task.valid()) return;
    const previous = access.value;
    access.value = parseFacebookFinancialAccess(policy); visibility.value = access.value.visibility;
    connection.value = status === null ? null : parseFacebookConnection(status);
    if (notice.value === 'Facebook authorization completed. Checking Page reporting access.') {
      notice.value = connection.value?.connected ? 'Facebook authorization confirmed. Individual report access is checked when metrics load.'
        : 'Facebook authorization returned, but the saved Page connection could not be confirmed.';
    }
    if (previous && (previous.visibility !== access.value.visibility || previous.canViewFinancials !== access.value.canViewFinancials)) emit('changed');
  } catch (error) { if (canRun() && task.current === generation) fail(error); }
  finally { finish(task.current); }
}
async function manage(action: 'connect' | 'disconnect' | 'visibility') {
  if (!canRun() || !canManage.value || loading.value || changing.value
    || action !== 'visibility' && !connection.value?.configured) return;
  const task = begin(); changing.value = true; failure.value = ''; notice.value = '';
  let navigating = false;
  try {
    const headers = { 'Content-Type': 'application/json', 'X-CSRF-Token': props.session.csrfToken };
    if (action === 'connect') {
      const value = await request<{ authorizationUrl?: unknown }>('/api/admin/oauth/facebook/connect', {
        method: 'POST', headers, body: '{}', signal: task.signal.signal,
      });
      if (!task.valid()) return;
      const destination = facebookAuthorizationDestination(value.authorizationUrl);
      if (!destination) throw new ApiError(502, 'facebook_analytics_invalid_response');
      navigateToFacebook(destination); navigating = true;
    } else if (action === 'visibility') {
      const value = await request<unknown>('/api/admin/analytics/facebook/access', {
        method: 'PUT', headers, body: JSON.stringify({ visibility: visibility.value }), signal: task.signal.signal,
      });
      if (!task.valid()) return;
      access.value = parseFacebookFinancialAccess(value); visibility.value = access.value.visibility;
      notice.value = 'Financial visibility saved.'; emit('changed');
    } else {
      await request<unknown>('/api/admin/oauth/facebook/connection', { method: 'DELETE', headers, signal: task.signal.signal });
      if (!task.valid()) return;
      connection.value = null; notice.value = 'Facebook reporting disconnected.'; emit('changed');
    }
  } catch (error) { if (canRun() && task.current === generation) fail(error); }
  finally {
    if (!navigating) finish(task.current);
    if (action === 'disconnect' && canRun()) void refresh();
  }
}
function suspend() {
  generation++; controller?.abort(); controller = undefined;
  if (deadline !== undefined) window.clearTimeout(deadline);
  deadline = undefined; loading.value = changing.value = false;
}
function resume() { if (canRun()) void refresh(); }
function visible() { if (document.visibilityState === 'hidden') suspend(); else resume(); }
onMounted(() => {
  mounted = true;
  const url = new URL(window.location.href), outcome = url.searchParams.get('facebook');
  if (owner.value && outcome) {
    const reasons: Record<string, string> = { denied: 'Facebook authorization was declined.', state_invalid: 'The authorization expired. Start Connect Facebook again.', profile_mismatch: 'The Meta profile did not match the configured owner profile.', page_mismatch: 'The authorized Page did not match Rayan FM.', scope_required: 'Meta did not grant the required reporting permissions.', connection_failed: 'Facebook authorization could not be completed.' };
    notice.value = outcome === 'connected' ? 'Facebook authorization completed. Checking Page reporting access.' : reasons[url.searchParams.get('reason') || ''] || 'Facebook authorization was not completed.';
    url.searchParams.delete('facebook'); url.searchParams.delete('reason');
    window.history.replaceState(window.history.state, '', url.pathname + url.search + url.hash);
  }
  document.addEventListener('visibilitychange', visible); resume();
});
onActivated(() => { active = true; resume(); });
onDeactivated(() => { active = false; suspend(); });
onBeforeUnmount(() => { disposed = true; mounted = false; suspend(); document.removeEventListener('visibilitychange', visible); });
</script>

<template>
  <div class="facebook-management">
    <p
      v-if="notice"
      class="facebook-feedback"
      role="status"
    >
      {{ notice }}
    </p>
    <p
      v-if="failure"
      class="facebook-feedback facebook-error"
      role="alert"
    >
      {{ failure }}
    </p>
    <section
      v-if="owner"
      class="facebook-settings-card"
      aria-labelledby="facebook-owner-title"
      :aria-busy="loading || changing"
    >
      <h2 id="facebook-owner-title">
        Meta Business Suite connection
      </h2>
      <p>Only rayanfm90.2@gmail.com can connect, disconnect, or change reporting settings. Meta authorization is separate from your Google CMS sign-in.</p>
      <p
        v-if="connection"
        class="facebook-connection-state"
      >
        <strong>{{ connection.connected ? 'Page authorization available' : connection.source === 'server_token' ? 'Server Page credential present; access unverified' : 'Not connected' }}</strong>
        <span v-if="connection.page"> · {{ connection.page.name }} ({{ connection.page.id }})</span>
      </p>
      <p v-if="connection?.profileId">
        Pinned Meta profile: {{ connection.profileId }}
      </p>
      <p v-if="connection?.connectedAt">
        Connected {{ formatTimestamp(connection.connectedAt) }}<template v-if="connection.expiresAt">
          · Expires {{ formatTimestamp(connection.expiresAt) }}
        </template>
      </p>
      <p v-if="connection && !connection.configured">
        Owner authorization needs secure server setup before connection controls can be used.
      </p>
      <p>Video reporting requires Meta’s additional video insights permission. Reporting requests in this CMS are read-only. Metric availability is checked separately when each report loads.</p>
      <details v-if="connection?.connected">
        <summary>Recorded Meta user grants</summary>
        <ul>
          <li
            v-for="scope in connection.scopes"
            :key="scope"
          >
            <code>{{ scope }}</code>
          </li>
        </ul>
        <p>These are the saved user grants, not independent proof of video or earnings access.</p>
      </details>
      <p v-if="connection?.connected && connection.videoInsights">
        The signed-in Meta user granted pages_manage_engagement. This does not guarantee the Page token can read individual video reports; if access is denied, check the Page ANALYZE task, app access level and Page administrator access for earnings.
      </p>
      <p v-if="connection?.connected && !connection.videoInsights">
        Reconnect and approve video reporting permission to request video earnings.
      </p>
      <div class="facebook-settings-actions">
        <button
          class="facebook-connect"
          type="button"
          :disabled="loading || changing || !canManage || !connection?.configured"
          @click="manage('connect')"
        >
          {{ changing ? 'Working…' : connection?.connected ? 'Reconnect Facebook' : 'Connect Facebook' }}
        </button>
        <button
          v-if="connection && connection.source !== 'none'"
          class="facebook-disconnect"
          type="button"
          :disabled="loading || changing || !canManage || !connection.configured"
          @click="manage('disconnect')"
        >
          Disconnect reporting
        </button>
        <button
          type="button"
          :disabled="loading || changing"
          @click="refresh"
        >
          Refresh connection status
        </button>
        <a
          href="https://business.facebook.com/latest/monetization"
          target="_blank"
          rel="noopener noreferrer"
        >Open monetization in Meta Business Suite</a>
        <a
          href="https://business.facebook.com/"
          target="_blank"
          rel="noopener noreferrer"
        >Manage payouts in Meta</a>
      </div>
      <p>Bank and payout setup is handled in Meta by the account’s authorized financial administrator. This CMS displays estimates; they are not confirmed payouts or profit.</p>
    </section>
    <section
      class="facebook-settings-card"
      aria-labelledby="facebook-visibility-title"
      :aria-busy="loading || changing"
    >
      <h2 id="facebook-visibility-title">
        Financial visibility
      </h2>
      <p>Default: only rayanfm90.2@gmail.com. Authorized viewers need the “View Facebook analytics” permission assigned in Roles. Only rayanfm90.2@gmail.com manages the connection, financial visibility, and payout links.</p>
      <form
        v-if="canManage && access"
        @submit.prevent="manage('visibility')"
      >
        <label for="facebook-financial-visibility">Who can view Facebook earnings?</label>
        <select
          id="facebook-financial-visibility"
          v-model="visibility"
          :disabled="loading || changing"
        >
          <option value="owner_only">
            Only rayanfm90.2@gmail.com
          </option>
          <option value="newsroom_viewers">
            Authorized newsroom viewers (read-only)
          </option>
        </select>
        <button
          class="facebook-save-access"
          type="submit"
          :disabled="loading || changing || visibility === access.visibility"
        >
          Save financial visibility
        </button>
      </form>
      <p v-else-if="access">
        {{ access.visibility === 'owner_only' ? 'Earnings are visible only to the owner.' : 'Earnings are visible to authorized newsroom viewers.' }} You have read-only access.
      </p>
      <p v-else>
        Checking financial visibility…
      </p>
      <p v-if="access && !access.canViewFinancials">
        Financial amounts are restricted. You can still view the Page’s nonfinancial performance.
      </p>
      <button
        v-if="failure"
        type="button"
        :disabled="loading || changing"
        @click="refresh"
      >
        Retry visibility status
      </button>
    </section>
  </div>
</template>

<style scoped>
.facebook-management { margin-block: 22px; }
.facebook-settings-card { margin-block: 16px; padding: 22px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }
.facebook-settings-card h2 { margin: 0 0 10px; color: #34496d; font-size: 1rem; font-weight: 700; }
.facebook-settings-card p, .facebook-feedback { color: #61728e; font-size: .875rem; line-height: 1.8; overflow-wrap: anywhere; }
.facebook-settings-actions, form { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-block: 14px; }
button, a, select { min-height: 44px; padding: 10px 13px; border: 1px solid #d4deed; border-radius: 8px; background: #fff; color: #344d80; font: inherit; font-size: .875rem; text-decoration: none; }
a { display: inline-flex; align-items: center; }
label { flex-basis: 100%; font-size: .875rem; color: #34496d; }
select { max-width: 100%; min-width: 0; }
button { cursor: pointer; }
button:disabled, select:disabled { opacity: .55; cursor: not-allowed; }
:is(button,a,select):focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.facebook-error { color: #945144; }
</style>
