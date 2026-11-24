<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import EmployeeProfiles from './EmployeeProfiles.vue';
import ChairmanMessage from './ChairmanMessage.vue';
import FacebookComments from './FacebookComments.vue';
import WebsiteAnalytics from './analytics/WebsiteAnalytics.vue';
import LiveRadioAnalytics from './analytics/LiveRadioAnalytics.vue';
import YouTubeAnalytics from './analytics/YouTubeAnalytics.vue';
import FacebookAnalytics from './analytics/FacebookAnalytics.vue';
import InstagramAnalytics from './analytics/InstagramAnalytics.vue';

type Section = 'employees' | 'chairman' | 'comments' | 'website' | 'radio' | 'youtube' | 'facebook' | 'instagram';
const readSection = (): Section => window.location.hash === '#/chairman-message' ? 'chairman'
  : window.location.hash === '#/facebook-comments' ? 'comments'
  : window.location.hash === '#/analytics/instagram' ? 'instagram'
  : window.location.hash === '#/analytics/facebook' ? 'facebook'
  : window.location.hash === '#/analytics/youtube' ? 'youtube'
  : window.location.hash === '#/analytics/radio' ? 'radio'
  : window.location.hash === '#/analytics/website' ? 'website' : 'employees';
const section = ref<Section>(readSection());
const views = { employees: EmployeeProfiles, chairman: ChairmanMessage, comments: FacebookComments, website: WebsiteAnalytics, radio: LiveRadioAnalytics, youtube: YouTubeAnalytics, facebook: FacebookAnalytics, instagram: InstagramAnalytics };
const currentView = computed(() => views[section.value]);
const oauthNotice = ref<string | null>(null);
const oauthFailureMessages: Record<string, string> = {
  denied: 'YouTube authorization was not completed. Connect YouTube again when you are ready.',
  state_invalid: 'This YouTube connection attempt expired or could not be verified. Start a new connection.',
  code_invalid: 'This YouTube connection attempt could not be verified. Start a new connection.',
  channel_mismatch: 'Google authorized a different channel. Connect again and select the Rayan FM YouTube channel.',
  offline_access_required: 'Google did not grant continued read-only access. Reconnect YouTube and approve the requested permissions.',
  scope_required: 'YouTube did not grant the required read-only channel permissions. Reconnect and approve those permissions.',
  not_configured: 'YouTube authorization still needs setup for this CMS. Complete the connection settings, then try again.',
  reconnect_required: 'The YouTube authorization needs to be renewed. Connect the channel again.',
};
const fallbackOAuthFailure = 'YouTube authorization could not be completed. Try connecting the channel again.';
function readOAuthOutcome() {
  const url = new URL(window.location.href);
  const results = url.searchParams.getAll('youtube');
  if (!results.length) return;
  if (results.includes('error')) {
    const reasons = url.searchParams.getAll('reason');
    const reason = results.length === 1 && reasons.length === 1 ? reasons[0] : '';
    oauthNotice.value = Object.hasOwn(oauthFailureMessages, reason) ? oauthFailureMessages[reason] : fallbackOAuthFailure;
  }
  url.searchParams.delete('youtube');
  url.searchParams.delete('reason');
  window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
}
const scrollPositions: Record<Section, number> = { employees: 0, chairman: 0, comments: 0, website: 0, radio: 0, youtube: 0, facebook: 0, instagram: 0 };
const shell = ref<HTMLElement | null>(null);
const navigation = ref<HTMLElement | null>(null);
let navigationObserver: InstanceType<typeof window.ResizeObserver> | undefined;
function updateNavigationHeight() {
  const height = navigation.value?.getBoundingClientRect().height;
  if (height && shell.value) shell.value.style.setProperty('--cms-navigation-height', `${Math.ceil(height)}px`);
}
let navigationVersion = 0;

function activateSection(next: Section) {
  if (section.value === next) return;
  scrollPositions[section.value] = window.scrollY;
  section.value = next;
  const version = ++navigationVersion;
  void nextTick(() => {
    if (version === navigationVersion) window.scrollTo({ top: scrollPositions[next], left: 0, behavior: 'auto' });
  });
}

const syncSection = () => activateSection(readSection());

function navigate(next: Section, event: MouseEvent) {
  if (event.ctrlKey || event.metaKey || event.altKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  const hash = next === 'employees' ? '#/employees' : next === 'chairman' ? '#/chairman-message' : next === 'comments' ? '#/facebook-comments' : `#/analytics/${next}`;
  if (window.location.hash !== hash) window.history.pushState(null, '', hash);
  activateSection(next);
}

onMounted(() => {
  readOAuthOutcome();
  window.addEventListener('hashchange', syncSection);
  window.addEventListener('popstate', syncSection);
  window.addEventListener('resize', updateNavigationHeight);
  if (typeof window.ResizeObserver !== 'undefined' && navigation.value) {
    navigationObserver = new window.ResizeObserver(updateNavigationHeight);
    navigationObserver.observe(navigation.value);
  }
  updateNavigationHeight();
});
onBeforeUnmount(() => {
  navigationVersion++;
  window.removeEventListener('hashchange', syncSection);
  window.removeEventListener('popstate', syncSection);
  window.removeEventListener('resize', updateNavigationHeight);
  navigationObserver?.disconnect();
});
</script>

<template>
  <div
    ref="shell"
    class="cms-shell"
  >
    <header
      ref="navigation"
      class="cms-navigation"
    >
      <a
        class="cms-home"
        href="#/employees"
        aria-label="Rayan FM CMS home"
        @click="navigate('employees', $event)"
      >
        <span
          class="cms-home-mark"
          aria-hidden="true"
        >R</span>
        <span>Rayan FM <strong>CMS</strong></span>
      </a>
      <nav aria-label="CMS sections">
        <a
          href="#/employees"
          :aria-current="section === 'employees' ? 'page' : undefined"
          @click="navigate('employees', $event)"
        >Employee Profiles</a>
        <a
          href="#/chairman-message"
          :aria-current="section === 'chairman' ? 'page' : undefined"
          @click="navigate('chairman', $event)"
        >Chairman Message</a>
        <a
          href="#/facebook-comments"
          :aria-current="section === 'comments' ? 'page' : undefined"
          @click="navigate('comments', $event)"
        >Facebook Comments</a>
        <div class="cms-analytics-navigation">
          <span>Unified Analytics</span>
          <a
            href="#/analytics/website"
            :aria-current="section === 'website' ? 'page' : undefined"
            @click="navigate('website', $event)"
          >Website</a>
          <a
            href="#/analytics/radio"
            :aria-current="section === 'radio' ? 'page' : undefined"
            @click="navigate('radio', $event)"
          >Live radio</a>
          <a
            href="#/analytics/youtube"
            :aria-current="section === 'youtube' ? 'page' : undefined"
            @click="navigate('youtube', $event)"
          >YouTube</a>
          <a
            href="#/analytics/facebook"
            :aria-current="section === 'facebook' ? 'page' : undefined"
            @click="navigate('facebook', $event)"
          >Facebook</a>
          <a
            href="#/analytics/instagram"
            :aria-current="section === 'instagram' ? 'page' : undefined"
            @click="navigate('instagram', $event)"
          >Instagram</a>
        </div>
      </nav>
    </header>
    <div
      class="cms-section"
      :class="{ 'analytics-section': section !== 'employees' && section !== 'chairman' }"
    >
      <div
        v-if="oauthNotice"
        class="cms-oauth-notice"
        role="alert"
        aria-labelledby="cms-oauth-notice-title"
      >
        <div>
          <h2 id="cms-oauth-notice-title">
            YouTube connection was not completed
          </h2>
          <p>{{ oauthNotice }}</p>
        </div>
        <button
          type="button"
          aria-label="Dismiss YouTube connection notice"
          @click="oauthNotice = null"
        >
          Dismiss
        </button>
      </div>
      <KeepAlive>
        <component :is="currentView" />
      </KeepAlive>
    </div>
  </div>
</template>

<style scoped>
.cms-shell { --cms-navigation-height: 72px; min-height: 100vh; min-height: 100dvh; }
.cms-navigation { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: 72px; padding: 12px 30px; border-bottom: 1px solid #dce3ef; background: #fff; }
.cms-home { display: inline-flex; align-items: center; gap: 11px; flex-shrink: 0; color: #25397c; font-size: 1rem; font-weight: 700; text-decoration: none; }
.cms-home strong { margin-left: 5px; font-size: .875rem; font-weight: 500; }
.cms-home-mark { display: grid; place-items: center; width: 34px; height: 40px; border-radius: 9px; box-shadow: inset 0 -3px #f57e20; background: #25397c; color: #fff; font-size: 1.4rem; font-weight: 800; }
.cms-navigation nav { display: flex; align-items: center; gap: 20px; }
.cms-navigation nav a { display: inline-flex; align-items: center; min-height: 44px; padding: 10px 14px; border-radius: 8px; color: #53627b; font-size: .875rem; font-weight: 600; text-decoration: none; white-space: nowrap; }
.cms-navigation nav a:hover { background: #f2f5fb; color: #25397c; }
.cms-navigation nav a[aria-current="page"] { background: #eaf0fb; color: #25397c; box-shadow: inset 0 -2px #f57e20; }
.cms-analytics-navigation { display: flex; align-items: center; gap: 10px; padding-left: 20px; border-left: 1px solid #e2e7f1; }
.cms-analytics-navigation > span { color: #7b879b; font-size: .875rem; }
.cms-section { min-width: 0; }
.cms-section.analytics-section { width: 100%; max-width: 1600px; margin-inline: auto; padding: 36px clamp(18px, 4vw, 48px) 56px; }
.cms-oauth-notice { display: flex; align-items: start; justify-content: space-between; gap: 20px; margin-bottom: 24px; padding: 18px 20px; border: 1px solid #eed5c7; border-radius: 9px; background: #fff8f3; color: #945144; font-size: .875rem; line-height: 1.8; }
.cms-oauth-notice h2 { margin: 0 0 5px; font-size: .9375rem; font-weight: 700; }
.cms-oauth-notice p { margin: 0; }
.cms-oauth-notice button { flex-shrink: 0; min-height: 44px; padding: 8px 12px; border: 1px solid #e2c5b5; border-radius: 7px; color: #945144; background: #fff; font-size: .875rem; font-weight: 600; }
.cms-oauth-notice button:focus-visible { outline: 3px solid #f57e20; outline-offset: 3px; }
.cms-section :deep(.workspace), .cms-section :deep(.entry-page) { min-height: calc(100vh - var(--cms-navigation-height)); min-height: calc(100dvh - var(--cms-navigation-height)); }
.cms-section :deep(.directory-panel) { top: var(--cms-navigation-height); height: calc(100vh - var(--cms-navigation-height)); height: calc(100dvh - var(--cms-navigation-height)); }
.cms-section :deep(.translation-preview) { top: calc(var(--cms-navigation-height) + 24px); }
@media (max-width: 1400px) {
  .cms-shell { --cms-navigation-height: 124px; }
  .cms-navigation { flex-direction: column; align-items: stretch; gap: 8px; padding: 10px 20px; }
  .cms-home { align-self: flex-start; }
  .cms-navigation nav { justify-content: space-between; gap: 8px; }
  .cms-analytics-navigation { gap: 6px; padding-left: 12px; }
  .cms-navigation nav a { padding: 9px 10px; }
  .cms-section.analytics-section { padding: 24px 20px 40px; }
}
@media (max-width: 850px) {
  .cms-section :deep(.directory-panel) { top: auto; height: auto; }
}
@media (max-width: 1000px) {
  .cms-analytics-navigation > span { display: none; }
}
@media (max-width: 760px) {
  .cms-shell { --cms-navigation-height: 264px; }
  .cms-navigation nav { flex-direction: column; align-items: stretch; gap: 4px; }
  .cms-navigation nav > a { align-self: flex-start; }
  .cms-analytics-navigation { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); padding-left: 0; border-left: 0; }
  .cms-analytics-navigation a { justify-content: center; }
  .cms-analytics-navigation > span { display: none; }
  .cms-oauth-notice { flex-direction: column; gap: 12px; }
}
@media (max-width: 420px) {
  .cms-navigation { padding-inline: 12px; }
  .cms-analytics-navigation > span { max-width: 65px; font-size: .75rem; line-height: 1.3; }
  .cms-navigation nav a { padding-inline: 8px; font-size: .8125rem; }
}
</style>
