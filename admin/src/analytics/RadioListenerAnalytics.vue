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
import ListenerWorldMap from './ListenerWorldMap.vue';
import RadioListenerConnection from './RadioListenerConnection.vue';
import { formatCount, formatTimestamp } from './report';
import {
  isRadioManagerSessionError,
  parseRadioListeners,
  type RadioListenerReport,
} from './radioReport';

withDefaults(defineProps<{ canManageConnection?: boolean }>(), { canManageConnection: false });
const report = shallowRef<RadioListenerReport | null>(null);
const loading = ref(false);
const authRequired = ref(false);
const failed = ref(false);
const now = ref(Date.now());
const refreshAt = ref(0);
let mounted = false;
let active = true;
let disposed = false;
let sequence = 0;
let nextPollAt = 0;
let controller: AbortController | undefined;
let poll: number | undefined;
let clock: number | undefined;
const wait = computed(() => Math.max(0, Math.ceil((refreshAt.value - now.value) / 1000)));
const available = computed(
  () =>
    !authRequired.value &&
    report.value?.availability === 'available' &&
    Boolean(report.value.updatedAt) &&
    now.value - Date.parse(report.value.updatedAt!) < 120000,
);
const stale = computed(() => available.value && (report.value?.stale || failed.value));
const setup = computed(
  () => !authRequired.value && report.value?.availability === 'not_configured',
);
const estimatedCountries = computed(() => report.value?.source === 'shoutcast');
const reasonMessage = computed(() => {
  switch (report.value?.reason) {
    case 'invalid_api_key':
      return 'The provider rejected the private listener connection. Ask the site owner to reconnect authorized API access.';
    case 'provider_timeout':
      return 'The provider did not respond in time. This view will retry while it is open.';
    case 'incomplete_snapshot':
      return 'The provider returned an incomplete connection list. No partial totals are shown.';
    case 'capacity_exceeded':
      return 'The provider connection list exceeded the reporting limit. No partial totals are shown.';
    case 'country_database_unavailable':
      return 'Country lookup data is unavailable. The site owner needs to restore it before listener locations can be shown.';
    default:
      return 'The provider could not supply a complete, valid listener snapshot. This view will retry while it is open.';
  }
});
const breakdowns = computed(() => [
  {
    key: 'platforms',
    heading: 'Listening apps and players',
    note: 'Identified from player-specific user-agent hints. A generic browser cannot identify the website or directory used to listen.',
    rows: available.value ? report.value!.platforms : [],
    unknown: available.value ? report.value!.unknownPlatformListeners : null,
    unknownLabel: 'Unknown app or player',
  },
  {
    key: 'devices',
    heading: 'Devices and operating systems',
    note: 'Identified from device and operating-system hints in the stream connection’s user-agent.',
    rows: available.value ? report.value!.devices : [],
    unknown: available.value ? report.value!.unknownDeviceListeners : null,
    unknownLabel: 'Unknown device',
  },
]);
const share = (listeners: number | null) =>
  available.value && report.value?.totalListeners && listeners !== null
    ? `${Math.round((listeners / report.value.totalListeners) * 100)}%`
    : '—';
const canRun = () => mounted && active && !disposed && document.visibilityState !== 'hidden';

function clearPoll() {
  if (poll !== undefined) window.clearTimeout(poll);
  poll = undefined;
}
function schedule() {
  clearPoll();
  if (!canRun() || loading.value || authRequired.value) return;
  poll = window.setTimeout(
    () => {
      poll = undefined;
      void load();
    },
    Math.max(0, nextPollAt - Date.now()),
  );
}
async function load(manual = false) {
  now.value = Date.now();
  if (!canRun() || loading.value || authRequired.value || (manual && wait.value)) return;
  const id = ++sequence;
  controller?.abort();
  const current = new AbortController();
  controller = current;
  loading.value = true;
  nextPollAt = Date.now() + 60000;
  if (manual) refreshAt.value = nextPollAt;
  clearPoll();
  try {
    const result = await request<unknown>('/api/admin/analytics/radio/listeners', {
      signal: current.signal,
    });
    const parsed = parseRadioListeners(result);
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    report.value = parsed;
    failed.value = false;
  } catch (error) {
    if (!canRun() || id !== sequence || current.signal.aborted) return;
    failed.value = true;
    if (isRadioManagerSessionError(error)) {
      authRequired.value = true;
      report.value = null;
    }
    const retry = error instanceof ApiError ? error.retryAfterSeconds : undefined;
    if (retry && retry <= 3600) {
      nextPollAt = Math.max(nextPollAt, Date.now() + retry * 1000);
      refreshAt.value = Math.max(refreshAt.value, nextPollAt);
    }
  } finally {
    if (id === sequence) {
      loading.value = false;
      now.value = Date.now();
      schedule();
    }
  }
}
function connectionChanged() {
  sequence++;
  controller?.abort();
  loading.value = false;
  report.value = null;
  failed.value = false;
  refreshAt.value = 0;
  nextPollAt = 0;
  clearPoll();
  if (canRun() && !authRequired.value) void load();
}
function connectionAuthRequired() {
  authRequired.value = true;
  report.value = null;
  suspend();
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
  if (clock === undefined)
    clock = window.setInterval(() => {
      now.value = Date.now();
    }, 1000);
  if (loading.value || authRequired.value) return;
  if (Date.now() >= nextPollAt) void load();
  else schedule();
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
onActivated(() => {
  active = true;
  resume();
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
    class="radio-listeners"
    aria-labelledby="radio-listeners-title"
    :aria-busy="loading"
  >
    <header class="listener-heading">
      <div>
        <p class="listener-eyebrow">
          CURRENT AUDIENCE
        </p>
        <h2 id="radio-listeners-title">
          Where and how listeners connect
        </h2>
        <p>Current stream connections grouped by country, listening app and device.</p>
      </div>
      <button
        class="listener-action"
        type="button"
        :disabled="loading || wait > 0 || authRequired"
        @click="load(true)"
      >
        {{ loading ? 'Updating listeners…' : 'Refresh listeners' }}
      </button>
    </header>
    <p class="listener-refresh-note">
      {{
        wait
          ? `Listener refresh available in ${wait}s`
          : 'Listener breakdowns update every 60 seconds while open.'
      }}
    </p>
    <RadioListenerConnection
      v-if="canManageConnection"
      @changed="connectionChanged"
      @auth-required="connectionAuthRequired"
    />
    <div
      v-if="authRequired"
      class="listener-notice"
      role="alert"
    >
      <h3>Sign in to view listener details</h3>
      <p>Your staff session needs verification.</p>
      <a
        class="listener-action"
        href="/api/admin/login"
      >Continue with Google</a>
    </div>
    <div
      v-else-if="setup"
      class="listener-notice listener-setup"
      role="status"
    >
      <h3>{{ canManageConnection ? 'Connect private listener reporting' : 'Listener breakdowns unavailable' }}</h3>
      <p>
        {{
          !canManageConnection
            ? 'Ask the site owner to connect an authorized listener source. Current stream totals remain available above.'
            : report?.reason === 'invalid_api_key'
              ? reasonMessage
              : 'The public stream feed supplies totals only. Connect an authorized listener source above to add country, app and device breakdowns.'
        }}
      </p>
      <a
        v-if="canManageConnection"
        class="listener-action"
        href="https://broadcast.shoutstream.co.uk:2020"
        target="_blank"
        rel="noopener noreferrer"
      >Open Shoutstream control panel</a>
    </div>
    <div
      v-else-if="!available && (!loading || report)"
      class="listener-notice"
      role="status"
    >
      <h3>Listener breakdowns unavailable</h3>
      <p>{{ reasonMessage }}</p>
    </div>
    <p
      v-else-if="loading && !report"
      class="listener-loading"
      role="status"
    >
      Loading private listener reporting…
    </p>
    <div
      v-if="stale"
      class="listener-notice listener-stale"
      role="status"
    >
      <h3>Showing the last successful listener snapshot</h3>
      <p>
        These breakdowns are not a current live reading. Last successful update:
        {{ formatTimestamp(report?.updatedAt ?? null) }}.
      </p>
    </div>
    <div class="listener-overview">
      <div>
        <span>{{ stale ? 'Last known connections' : 'Connections in this snapshot' }}</span><strong data-listener-total>{{
          available ? formatCount(report?.totalListeners) : '—'
        }}</strong>
      </div>
      <p v-if="available && report?.updatedAt">
        {{ stale ? 'Last successful update' : 'Listener snapshot' }}
        <time :datetime="report.updatedAt">{{ formatTimestamp(report.updatedAt) }}</time>
      </p>
      <p v-else>
        Waiting for an authorized provider snapshot.
      </p>
    </div>
    <div class="listener-panels">
      <section
        class="listener-card listener-country-card"
        aria-labelledby="listener-country-title"
      >
        <h3 id="listener-country-title">
          Listeners around the world
        </h3>
        <p class="listener-note">
          {{
            estimatedCountries
              ? 'Approximate country estimated locally from the connection IP. Proxies and relays may obscure the location. Unknown locations are counted separately.'
              : 'Country reported by the provider. Unknown locations are counted separately.'
          }}
          <template v-if="estimatedCountries">
            <a
              href="https://db-ip.com"
              target="_blank"
              rel="noopener noreferrer"
            >IP Geolocation by DB-IP</a><span v-if="report?.countryDatabaseDate">
              · DB-IP Lite database {{ report.countryDatabaseDate }}</span>.
          </template>
        </p>
        <ListenerWorldMap
          :countries="available ? report!.countries : []"
          :total-listeners="available ? report!.totalListeners : null"
          :unknown-listeners="available ? report!.unknownCountryListeners : null"
          :available="available"
        />
      </section>
      <div class="listener-platform-panels">
        <section
          v-for="group in breakdowns"
          :key="group.key"
          class="listener-card"
          :aria-labelledby="`listener-${group.key}-title`"
        >
          <h3 :id="`listener-${group.key}-title`">
            {{ group.heading }}
          </h3>
          <p class="listener-note">
            {{ group.note }}
          </p>
          <ul
            v-if="available"
            class="listener-groups"
            :data-breakdown="group.key"
          >
            <li
              v-for="row in group.rows"
              :key="row.key"
            >
              <div>
                <span>{{ row.name }}</span><strong>{{ formatCount(row.listeners) }}
                  <small>{{ share(row.listeners) }}</small></strong>
              </div>
              <div
                class="listener-bar"
                aria-hidden="true"
              >
                <span
                  :style="{ width: share(row.listeners) === '—' ? '0%' : share(row.listeners) }"
                />
              </div>
            </li>
            <li class="listener-unknown">
              <div>
                <span>{{ group.unknownLabel }}</span><strong>{{ formatCount(group.unknown) }}
                  <small>{{ share(group.unknown) }}</small></strong>
              </div>
            </li>
          </ul>
          <p
            v-else
            class="listener-empty"
          >
            {{ group.key === 'platforms' ? 'App and player' : 'Device' }} breakdown unavailable
          </p>
        </section>
      </div>
    </div>
    <p class="listener-source">
      Source:
      {{
        report?.source === 'shoutcast'
          ? 'SHOUTcast current connections, with local DB-IP Lite country estimates'
          : 'Shoutstream / MediaCP current connections'
      }}. These figures count connections, not unique people or website visits. Apps and devices are
      classified only when the connection’s user-agent identifies them; a web browser does not
      reveal whether someone came from Rayan FM, Radio Garden or another directory. Listener
      addresses and raw user-agents are not displayed or stored by this report.
    </p>
  </section>
</template>

<style scoped>
.radio-listeners { min-width: 0; margin-top: 38px; padding-top: 32px; border-top: 1px solid #dbe3ef; }.listener-heading { display: flex; justify-content: space-between; align-items: start; gap: 22px; }.listener-eyebrow { margin: 0 0 6px; color: #7d8aa1; font-size: .75rem; font-weight: 700; letter-spacing: .12em; }.listener-heading h2 { margin: 0 0 10px; color: #283852; font-size: 1.4rem; line-height: 1.4; }.listener-heading p:last-child { max-width: 65ch; margin: 0; color: #60738f; font-size: .9375rem; line-height: 1.8; }.listener-action { display: inline-flex; justify-content: center; align-items: center; min-height: 44px; flex-shrink: 0; padding: 10px 14px; border: 1px solid #ccd8e8; border-radius: 8px; background: #fff; color: #344d80; font-size: .875rem; font-weight: 600; text-decoration: none; }.listener-action:disabled { opacity: .6; }.listener-action:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }.listener-refresh-note { margin: 12px 0 0; color: #75859d; font-size: .875rem; line-height: 1.7; }
.listener-notice { padding: 20px 22px; margin-top: 22px; border: 1px solid #e5d7c8; border-radius: 10px; background: #fff9f2; color: #805b32; }.listener-notice h3 { margin: 0 0 7px; font-size: 1rem; line-height: 1.6; }.listener-notice p { margin: 0; max-width: 90ch; font-size: .9375rem; line-height: 1.8; }.listener-notice .listener-action { margin-top: 16px; }.listener-setup { border-color: #d3deed; background: #f5f8fd; color: #4b6285; }.listener-loading { margin: 20px 0; color: #60738f; font-size: .9375rem; line-height: 1.8; }
.listener-overview { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 16px; margin: 24px 0 20px; }.listener-overview > div { display: flex; align-items: center; gap: 16px; color: #60738f; font-size: .875rem; }.listener-overview strong { color: #25397c; font-size: 1.8rem; font-variant-numeric: tabular-nums; }.listener-overview > p { margin: 0; color: #75859d; font-size: .875rem; line-height: 1.8; }
.listener-panels { display: grid; grid-template-columns: minmax(0, 1.6fr) minmax(280px, 1fr); gap: 24px; align-items: start; }.listener-card { min-width: 0; padding: 25px; border: 1px solid #dfe6f1; border-radius: 12px; background: #fff; }.listener-card h3 { margin: 0; color: #34496d; font-size: 1.0625rem; line-height: 1.6; }.listener-note,.listener-empty { margin: 9px 0 0; color: #60738f; font-size: .875rem; line-height: 1.8; }.listener-platform-panels { display: grid; gap: 22px; min-width: 0; }.listener-groups { list-style: none; padding: 0; margin: 25px 0 0; }.listener-groups li { margin-top: 20px; }.listener-groups li > div:first-child { display: flex; justify-content: space-between; gap: 12px; color: #465d80; font-size: .9375rem; line-height: 1.7; }.listener-groups strong { flex-shrink: 0; color: #25397c; font-weight: 650; font-variant-numeric: tabular-nums; }.listener-groups small { display: inline-block; min-width: 36px; margin-left: 8px; color: #7a89a0; font-size: .8125rem; text-align: end; font-weight: 400; }.listener-bar { height: 6px; margin-top: 10px; overflow: hidden; border-radius: 5px; background: #edf2f8; }.listener-bar span { display: block; height: 100%; border-radius: inherit; background: #25397c; }.listener-unknown { padding-top: 18px; border-top: 1px solid #e5ebf3; }.listener-empty { padding-block: 25px 12px; }.listener-source { max-width: 120ch; margin: 22px 0 0; color: #75859d; font-size: .875rem; line-height: 1.8; }
@media (max-width: 1100px) { .listener-panels { grid-template-columns: minmax(0, 1fr); }.listener-platform-panels { grid-template-columns: repeat(2, minmax(0, 1fr)); } }@media (max-width: 700px) { .listener-heading { flex-direction: column; gap: 18px; }.listener-heading h2 { font-size: 1.25rem; }.listener-card { padding: 21px; }.listener-platform-panels { grid-template-columns: minmax(0, 1fr); }.listener-notice { padding: 18px; } }@media (max-width: 380px) { .listener-card { padding: 18px; }.listener-overview > div { align-items: start; flex-direction: column; gap: 7px; } }
</style>
