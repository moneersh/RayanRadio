<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, shallowRef } from 'vue';
import { ApiError, request } from '../api';
import { isRadioManagerSessionError } from './radioReport';

interface ListenerVisibility {
  listenersVisible: boolean;
  revision: number;
  updatedAt: string | null;
}

const emit = defineEmits<{ (event: 'auth-required'): void }>();
const endpoint = '/api/admin/analytics/radio/visibility';
const visibility = shallowRef<ListenerVisibility | null>(null);
const loading = ref(false);
const saving = ref(false);
const error = ref('');
const notice = ref('');
const authRequired = ref(false);
let mounted = false;
let active = true;
let disposed = false;
let sequence = 0;
let controller: AbortController | undefined;
const canRun = () => mounted && active && !disposed && document.visibilityState !== 'hidden';

function parseVisibility(value: unknown): ListenerVisibility {
  if (!value || typeof value !== 'object' || Array.isArray(value))
    throw new ApiError(502, 'radio_visibility_invalid_response');
  const data = value as Record<string, unknown>;
  const fields = new Set(['listenersVisible', 'revision', 'updatedAt']);
  if (Object.keys(data).some(key => !fields.has(key))
    || typeof data.listenersVisible !== 'boolean'
    || !Number.isSafeInteger(data.revision) || Number(data.revision) < 1
    || !(data.updatedAt === null || typeof data.updatedAt === 'string'
      && Number.isFinite(Date.parse(data.updatedAt))
      && new Date(data.updatedAt).toISOString() === data.updatedAt))
    throw new ApiError(502, 'radio_visibility_invalid_response');
  return {
    listenersVisible: data.listenersVisible,
    revision: Number(data.revision),
    updatedAt: data.updatedAt as string | null,
  };
}

function recordFailure(value: unknown) {
  if (isRadioManagerSessionError(value)) {
    authRequired.value = true;
    visibility.value = null;
    error.value = 'Your manager session needs verification. Sign in again to change website visibility.';
    emit('auth-required');
  } else if (value instanceof ApiError && value.status === 429) {
    error.value = 'Too many changes. Wait a moment and try again.';
  } else if (value instanceof ApiError && value.code === 'csrf_token_invalid') {
    error.value = 'Your manager session changed. Reload the setting and try again.';
  } else {
    error.value = 'Website visibility could not be confirmed. Reload the setting and try again.';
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
  notice.value = '';
  try {
    const result = parseVisibility(await request<unknown>(endpoint, { signal: current.signal }));
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    visibility.value = result;
  } catch (value) {
    if (canRun() && id === sequence && !current.signal.aborted) {
      visibility.value = null;
      recordFailure(value);
    }
  } finally {
    if (id === sequence) loading.value = false;
  }
}

async function change() {
  if (!canRun() || !visibility.value || loading.value || saving.value || authRequired.value) return;
  const previous = visibility.value;
  const listenersVisible = !previous.listenersVisible;
  const id = ++sequence;
  controller?.abort();
  const current = new AbortController();
  controller = current;
  saving.value = true;
  error.value = '';
  notice.value = '';
  try {
    const session = await request<{ csrfToken?: string }>('/api/admin/session', { signal: current.signal });
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    if (typeof session.csrfToken !== 'string' || !session.csrfToken.trim())
      throw new ApiError(401, 'sign_in_required');
    const result = parseVisibility(await request<unknown>(endpoint, {
      method: 'PUT',
      signal: current.signal,
      headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrfToken },
      body: JSON.stringify({ listenersVisible, revision: previous.revision }),
    }));
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    if (result.listenersVisible !== listenersVisible || result.revision <= previous.revision)
      throw new ApiError(502, 'radio_visibility_invalid_response');
    visibility.value = result;
    notice.value = listenersVisible
      ? 'Listener count shown on the website. Open pages update on their next status refresh.'
      : 'Listener count hidden on the website. Open pages update on their next status refresh.';
  } catch (value) {
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    if (value instanceof ApiError && value.status === 409) {
      try {
        const latest = parseVisibility(await request<unknown>(endpoint, { signal: current.signal }));
        if (!canRun() || id !== sequence || current.signal.aborted) return;
        visibility.value = latest;
        error.value = 'Another manager changed website visibility. The current setting has been reloaded; try again.';
      } catch (reloadError) {
        if (!canRun() || id !== sequence || current.signal.aborted) return;
        visibility.value = null;
        recordFailure(reloadError);
      }
    } else recordFailure(value);
  } finally {
    if (id === sequence) saving.value = false;
  }
}

function suspend() {
  sequence++;
  controller?.abort();
  loading.value = false;
  saving.value = false;
  notice.value = '';
}
function visibilityChanged() {
  if (document.visibilityState === 'hidden') suspend();
  else void load();
}
function resume() { void load(); }
onMounted(() => {
  mounted = true;
  document.addEventListener('visibilitychange', visibilityChanged);
  window.addEventListener('focus', resume);
  void load();
});
onActivated(() => { active = true; void load(); });
onDeactivated(() => { active = false; suspend(); });
onBeforeUnmount(() => {
  disposed = true;
  mounted = false;
  suspend();
  document.removeEventListener('visibilitychange', visibilityChanged);
  window.removeEventListener('focus', resume);
});
</script>

<template>
  <section
    class="radio-visibility"
    aria-labelledby="radio-visibility-title"
    :aria-busy="loading || saving"
  >
    <div class="radio-visibility-heading">
      <div>
        <h2 id="radio-visibility-title">
          Website listener count
        </h2>
        <p id="radio-visibility-help">
          Control the listener count in the public radio player. Counts remain visible in this admin report.
        </p>
      </div>
      <div class="radio-visibility-control">
        <span id="radio-visibility-label">Show listener count on website</span>
        <button
          class="radio-visibility-switch"
          type="button"
          role="switch"
          :aria-checked="visibility?.listenersVisible === true"
          aria-labelledby="radio-visibility-label"
          aria-describedby="radio-visibility-help"
          :disabled="!visibility || loading || saving || authRequired"
          @click="change"
        >
          <span
            class="radio-visibility-track"
            aria-hidden="true"
          ><span /></span>
        </button>
      </div>
    </div>
    <p
      v-if="loading"
      role="status"
    >
      Checking website visibility…
    </p>
    <p
      v-else-if="saving"
      role="status"
    >
      Saving website visibility…
    </p>
    <p
      v-else-if="notice"
      role="status"
    >
      {{ notice }}
    </p>
    <p
      v-else-if="visibility"
      class="radio-visibility-saved"
    >
      {{ visibility.listenersVisible ? 'Shown on website' : 'Hidden on website' }}
    </p>
    <p
      v-if="error"
      class="radio-visibility-error"
      role="alert"
    >
      {{ error }}
    </p>
    <a
      v-if="authRequired"
      class="radio-visibility-action"
      href="/api/admin/login"
    >Continue with Google</a>
    <button
      v-else-if="error && !loading && !saving"
      class="radio-visibility-action"
      type="button"
      @click="load"
    >
      Reload visibility
    </button>
  </section>
</template>

<style scoped>
.radio-visibility { margin: 0 0 24px; padding: 20px 22px; border: 1px solid #d3deed; border-radius: 10px; background: #f5f8fd; color: #4b6285; }
.radio-visibility-heading { display: flex; align-items: center; justify-content: space-between; gap: 18px 28px; }
.radio-visibility h2 { margin: 0; color: #34496d; font-size: 1rem; line-height: 1.6; }
.radio-visibility p { max-width: 85ch; margin: 9px 0 0; font-size: .875rem; line-height: 1.8; }
.radio-visibility-control { display: flex; align-items: center; gap: 10px; flex-shrink: 0; max-width: 100%; font-size: .875rem; font-weight: 650; line-height: 1.6; }
.radio-visibility-switch { display: inline-flex; align-items: center; justify-content: center; min-width: 64px; min-height: 44px; padding: 10px; border: 0; border-radius: 8px; background: transparent; cursor: pointer; }
.radio-visibility-track { display: block; width: 44px; height: 24px; padding: 3px; border-radius: 14px; background: #94a3b8; transition: background .15s; }
.radio-visibility-track > span { display: block; width: 18px; height: 18px; border-radius: 50%; background: #fff; box-shadow: 0 1px 3px #28385230; transition: transform .15s; }
.radio-visibility-switch[aria-checked="true"] .radio-visibility-track { background: #25397c; }
.radio-visibility-switch[aria-checked="true"] .radio-visibility-track > span { transform: translateX(20px); }
.radio-visibility-switch:disabled { cursor: not-allowed; opacity: .55; }
.radio-visibility-switch:focus-visible, .radio-visibility-action:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.radio-visibility-saved { color: #536680; }
.radio-visibility .radio-visibility-error { color: #97382c; }
.radio-visibility-action { display: inline-flex; align-items: center; min-height: 44px; margin-top: 12px; padding: 10px 14px; border: 1px solid #ccd8e8; border-radius: 8px; color: #344d80; background: #fff; font-size: .875rem; font-weight: 600; text-decoration: none; }
@media (max-width: 1000px) { .radio-visibility-heading { align-items: start; flex-direction: column; gap: 12px; } }
@media (max-width: 700px) { .radio-visibility { padding: 18px; } .radio-visibility-control { width: 100%; justify-content: space-between; } }
@media (prefers-reduced-motion: reduce) { .radio-visibility-track, .radio-visibility-track > span { transition: none; } }
</style>
