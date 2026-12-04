<script setup lang="ts">
import {
  computed,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  shallowRef,
} from 'vue';
import { ApiError, request } from '../api';
import {
  isRadioManagerSessionError,
  parseRadioListenerConnection,
  type RadioListenerConnectionStatus,
} from './radioReport';
import { formatTimestamp } from './report';

const emit = defineEmits<{ (event: 'changed'): void; (event: 'auth-required'): void }>();
const endpoint = '/api/admin/analytics/radio/connection';
const connection = shallowRef<RadioListenerConnectionStatus | null>(null);
const password = ref('');
const loading = ref(false);
const saving = ref(false);
const editing = ref(false);
const error = ref('');
const notice = ref('');
const authRequired = ref(false);
let mounted = false;
let active = true;
let disposed = false;
let sequence = 0;
let controller: AbortController | undefined;
const canRun = () => mounted && active && !disposed && document.visibilityState !== 'hidden';
const showForm = computed(
  () => connection.value?.canConnect && (!connection.value.connected || editing.value),
);
const provider = computed(() => (connection.value?.source === 'mediacp' ? 'MediaCP' : 'SHOUTcast'));

function failureMessage(value: unknown): string {
  if (isRadioManagerSessionError(value))
    return 'Your manager session needs verification. Sign in again to manage this connection.';
  if (value instanceof ApiError) {
    switch (value.code) {
      case 'radio_credentials_rejected':
        return 'SHOUTcast rejected that service password. Check the ordinary Password field in service 332 → Configure → General and try again. The saved connection was not replaced.';
      case 'radio_password_invalid':
        return 'Enter the SHOUTcast service password from service 332 → Configure → General and try again.';
      case 'radio_connection_timeout':
        return 'The radio server did not respond in time. Try connecting again.';
      case 'radio_connection_unavailable':
        return 'The CMS could not reach the fixed HTTP SHOUTcast listener reporting endpoint. Ask Shoutstream to check HTTP listener reporting for service 332. Any saved connection has been kept.';
      case 'radio_connection_invalid_response':
        return 'The radio server did not return a valid listener connection. The saved connection was not replaced.';
      case 'radio_country_database_unavailable':
        return 'The local country lookup database is unavailable. Ask the site owner to restore it, then try again. This does not mean the password was rejected.';
      case 'radio_connection_capacity_exceeded':
        return 'The radio server returned more connections than this report can safely process. No partial listener totals were accepted.';
      case 'radio_connection_managed_by_environment':
        return 'This connection is managed by the site owner in server configuration and cannot be disconnected here.';
      case 'csrf_token_invalid':
        return 'Your manager session changed. Refresh this page and try again.';
    }
    if (value.status === 429)
      return 'Too many connection attempts. Wait a moment before trying again.';
  }
  return 'The listener connection could not be confirmed. Try again; the existing broadcast has not been changed.';
}

function recordFailure(value: unknown) {
  error.value = failureMessage(value);
  if (isRadioManagerSessionError(value)) {
    authRequired.value = true;
    connection.value = null;
    emit('auth-required');
  }
}

async function load() {
  if (!canRun() || loading.value || saving.value || authRequired.value) return;
  const id = ++sequence;
  controller?.abort();
  const current = new AbortController();
  controller = current;
  loading.value = true;
  error.value = '';
  try {
    const result = parseRadioListenerConnection(
      await request<unknown>(endpoint, { signal: current.signal }),
    );
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    const previous = connection.value;
    connection.value = result;
    if (previous && JSON.stringify(previous) !== JSON.stringify(result)) emit('changed');
  } catch (value) {
    if (canRun() && id === sequence && !current.signal.aborted) recordFailure(value);
  } finally {
    if (id === sequence) loading.value = false;
  }
}

async function mutate(method: 'POST' | 'DELETE') {
  if (!canRun() || loading.value || saving.value || authRequired.value) return;
  if (method === 'POST' && (!connection.value?.canConnect || !password.value)) return;
  if (method === 'DELETE' && connection.value?.managedBy !== 'cms') return;
  const submittedPassword = password.value;
  password.value = '';
  const id = ++sequence;
  controller?.abort();
  const current = new AbortController();
  controller = current;
  saving.value = true;
  error.value = '';
  notice.value = '';
  let committed = false;
  try {
    const session = await request<{ csrfToken?: string }>('/api/admin/session', {
      signal: current.signal,
    });
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    if (typeof session.csrfToken !== 'string' || !session.csrfToken)
      throw new ApiError(401, 'sign_in_required');
    await request<unknown>(endpoint, {
      method,
      signal: current.signal,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
      ...(method === 'POST' ? { body: JSON.stringify({ password: submittedPassword }) } : {}),
    });
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    committed = true;
    password.value = '';
    editing.value = false;
    emit('changed');
    // Read back safe connection metadata; mutation responses never populate a password field.
    const result = parseRadioListenerConnection(
      await request<unknown>(endpoint, { signal: current.signal }),
    );
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    connection.value = result;
    notice.value =
      method === 'POST'
        ? 'Listener reporting connected. Updating the listener map…'
        : 'Saved SHOUTcast connection disconnected.';
  } catch (value) {
    if (canRun() && id === sequence && !current.signal.aborted) {
      if (committed && !isRadioManagerSessionError(value))
        error.value =
          'The change was saved, but connection status could not be refreshed. Retry the status check.';
      else recordFailure(value);
    }
  } finally {
    password.value = '';
    if (id === sequence) saving.value = false;
  }
}

function suspend() {
  password.value = '';
  editing.value = false;
  sequence++;
  controller?.abort();
  loading.value = false;
  saving.value = false;
}
function visibilityChanged() {
  if (document.visibilityState === 'hidden') suspend();
  else void load();
}
onMounted(() => {
  mounted = true;
  document.addEventListener('visibilitychange', visibilityChanged);
  void load();
});
onActivated(() => {
  active = true;
  void load();
});
onDeactivated(() => {
  active = false;
  suspend();
});
onBeforeUnmount(() => {
  disposed = true;
  mounted = false;
  suspend();
  document.removeEventListener('visibilitychange', visibilityChanged);
});
</script>

<template>
  <section
    class="radio-connection"
    aria-labelledby="radio-connection-title"
    :aria-busy="loading || saving"
  >
    <div class="radio-connection-heading">
      <h3 id="radio-connection-title">
        Listener reporting connection
      </h3>
      <span
        v-if="connection?.connected"
        class="radio-connected"
      >{{ provider }} connected</span>
    </div>
    <p
      v-if="loading && !connection"
      role="status"
    >
      Checking the listener connection…
    </p>
    <p
      v-if="error"
      class="radio-connection-error"
      role="alert"
    >
      {{ error }}
    </p>
    <p
      v-if="notice"
      role="status"
    >
      {{ notice }}
    </p>
    <a
      v-if="authRequired"
      class="radio-connection-action"
      href="/api/admin/login"
    >Continue with Google</a>
    <button
      v-else-if="!connection && !loading"
      type="button"
      class="radio-connection-action"
      @click="load"
    >
      Retry connection status
    </button>
    <template v-if="connection && !authRequired">
      <p v-if="connection.connectedAt">
        Connected {{ formatTimestamp(connection.connectedAt) }}.
      </p>
      <p v-if="connection.managedBy === 'environment'">
        The site owner manages this connection in server configuration.
      </p>
      <p v-if="!connection.canConnect && !connection.connected">
        The server is not ready to save a listener connection. Ask the site owner to finish setup.
      </p>
      <p
        v-if="connection.source !== 'mediacp'"
        class="radio-connection-transport"
        role="note"
      >
        <strong>HTTP reporting:</strong> The password and returned connection data travel
        unencrypted between the CMS and the station server.
      </p>
      <form
        v-if="showForm"
        class="radio-connection-form"
        @submit.prevent="mutate('POST')"
      >
        <p>
          Connect to the station’s fixed HTTP SHOUTcast reporting endpoint at
          http://broadcast.shoutstream.co.uk:8078/admin.cgi, stream 1. In Shoutstream, open
          service 332 → Configure → General and use the ordinary <strong>Password</strong>
          field as the SHOUTcast reporting credential. The MediaCP account sign-in password
          is separate from this service password.
        </p>
        <p>
          This service credential can broadcast audio to the stream. The CMS uses it only for
          fixed, read-only listener requests; it does not change or restart the stream. The
          validated password is stored encrypted in the CMS and is never displayed again.
        </p>
        <label for="radio-broadcaster-password">SHOUTcast service password</label>
        <input
          id="radio-broadcaster-password"
          v-model="password"
          type="password"
          name="radio-broadcaster-password"
          autocomplete="off"
          maxlength="512"
          :disabled="saving"
          required
        >
        <div class="radio-connection-actions">
          <button
            type="submit"
            class="radio-connection-action"
            :disabled="saving || !password"
          >
            {{ saving ? 'Validating connection…' : 'Validate and connect' }}
          </button>
          <button
            v-if="connection.connected"
            type="button"
            class="radio-connection-action"
            :disabled="saving"
            @click="
              password = '';
              editing = false;
            "
          >
            Cancel
          </button>
        </div>
      </form>
      <div
        v-else
        class="radio-connection-actions"
      >
        <button
          v-if="connection.canConnect"
          type="button"
          class="radio-connection-action"
          :disabled="saving"
          @click="
            editing = true;
            password = '';
          "
        >
          Update saved password
        </button>
        <button
          v-if="connection.managedBy === 'cms'"
          type="button"
          class="radio-connection-action"
          :disabled="saving"
          @click="mutate('DELETE')"
        >
          {{ saving ? 'Disconnecting…' : 'Disconnect saved SHOUTcast connection' }}
        </button>
      </div>
    </template>
  </section>
</template>

<style scoped>
.radio-connection {
  margin-top: 22px;
  padding: 20px 22px;
  border: 1px solid #d3deed;
  border-radius: 10px;
  background: #f5f8fd;
  color: #4b6285;
}
.radio-connection-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  flex-wrap: wrap;
}
.radio-connection h3 {
  margin: 0;
  font-size: 1rem;
  line-height: 1.6;
}
.radio-connection p {
  max-width: 90ch;
  margin: 10px 0 0;
  font-size: 0.875rem;
  line-height: 1.8;
}
.radio-connected {
  color: #236443;
  font-size: 0.8125rem;
  font-weight: 650;
}
.radio-connection-form label {
  display: block;
  margin: 16px 0 7px;
  font-size: 0.875rem;
  font-weight: 600;
}
.radio-connection-form input {
  display: block;
  width: min(100%, 420px);
  min-height: 44px;
  padding: 10px 12px;
  border: 1px solid #ccd8e8;
  border-radius: 7px;
  color: #283852;
  background: #fff;
  font: inherit;
}
.radio-connection-actions {
  display: flex;
  gap: 10px;
  flex-wrap: wrap;
  margin-top: 16px;
}
.radio-connection-action {
  display: inline-flex;
  justify-content: center;
  align-items: center;
  min-height: 44px;
  margin-top: 12px;
  padding: 10px 14px;
  border: 1px solid #ccd8e8;
  border-radius: 8px;
  background: #fff;
  color: #344d80;
  font-size: 0.875rem;
  font-weight: 600;
  text-decoration: none;
}
.radio-connection-actions .radio-connection-action {
  margin-top: 0;
}
.radio-connection-action:disabled {
  opacity: 0.6;
}
.radio-connection-error {
  color: #97382c;
}
.radio-connection .radio-connection-transport {
  padding: 10px 12px;
  border-left: 3px solid #b6873c;
  border-radius: 4px;
  background: #fffaf0;
  color: #805c27;
}
@media (max-width: 700px) {
  .radio-connection {
    padding: 18px;
  }
}
</style>
