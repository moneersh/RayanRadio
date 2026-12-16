<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { ApiError, onSessionInvalidated, request } from './api';
import type { AdminSession } from './types';
import EmployeeProfiles from './EmployeeProfiles.vue';
import ProgramManagement from './ProgramManagement.vue';
import HRWorkspace from './hr/HRWorkspace.vue';
import { permission } from './hr/types';
import ChairmanMessage from './ChairmanMessage.vue';
import FacebookComments from './FacebookComments.vue';
import MessengerManagement from './MessengerManagement.vue';
import PublishingCenter from './PublishingCenter.vue';
import WebsiteAnalytics from './analytics/WebsiteAnalytics.vue';
import LiveRadioAnalytics from './analytics/LiveRadioAnalytics.vue';
import YouTubeAnalytics from './analytics/YouTubeAnalytics.vue';
import YouTubeSynchronization from './YouTubeSynchronization.vue';
import FacebookAnalytics from './analytics/FacebookAnalytics.vue';
import InstagramAnalytics from './analytics/InstagramAnalytics.vue';
import stationLogo from '../../src/assets/logos/logo.png';

type Section = 'employees' | 'programs' | 'opportunities' | 'chairman' | 'comments' | 'messenger' | 'publishing' | 'website' | 'radio' | 'youtube' | 'youtube-sync' | 'facebook' | 'instagram';
const readSection = (): Section => window.location.hash === '#/chairman-message' ? 'chairman'
  : window.location.hash === '#/youtube-sync' ? 'youtube-sync'
  : window.location.hash === '#/programs' ? 'programs'
  : /^#\/opportunities(?:\/|$)/.test(window.location.hash) ? 'opportunities'
  : window.location.hash === '#/facebook-comments' ? 'comments'
  : window.location.hash === '#/messenger' ? 'messenger'
  : window.location.hash === '#/publishing' ? 'publishing'
  : window.location.hash === '#/analytics/instagram' ? 'instagram'
  : window.location.hash === '#/analytics/facebook' ? 'facebook'
  : window.location.hash === '#/analytics/youtube' ? 'youtube'
  : window.location.hash === '#/analytics/radio' ? 'radio'
  : window.location.hash === '#/analytics/website' ? 'website' : 'employees';
const section = ref<Section>(readSection());
const workspaceSession = ref<AdminSession | null>(null);
const cmsAccess = computed(() => workspaceSession.value?.email.toLowerCase() === 'rayanfm90.2@gmail.com' && workspaceSession.value.cmsAccess !== false);
const hrAccess = computed(() => permission(workspaceSession.value, 'hr.access'));
const workspaceKey = computed(() => JSON.stringify([workspaceSession.value?.email, cmsAccess.value, workspaceSession.value?.hrRole, workspaceSession.value?.hrPermissions]));
const views = { employees: EmployeeProfiles, programs: ProgramManagement, opportunities: HRWorkspace, chairman: ChairmanMessage, comments: FacebookComments, messenger: MessengerManagement, publishing: PublishingCenter, website: WebsiteAnalytics, radio: LiveRadioAnalytics, youtube: YouTubeAnalytics, 'youtube-sync': YouTubeSynchronization, facebook: FacebookAnalytics, instagram: InstagramAnalytics };
const currentView = computed(() => views[cmsAccess.value ? section.value : 'opportunities']);
const authPhase = ref<'checking' | 'ready' | 'signed-out' | 'forbidden' | 'error'>('checking');
let authVersion = 0;
let active = true;
let sessionTask: Promise<void> | undefined;
let sessionController: AbortController | undefined;
let sessionTimer: number | undefined;
let unsubscribeSession: (() => void) | undefined;

function hideWorkspace(error?: ApiError) {
  authVersion++;
  sessionController?.abort();
  authPhase.value = error?.status === 403 ? 'forbidden' : 'signed-out';
  workspaceSession.value = null;
}

function verifySession(initial = false): Promise<void> {
  if (sessionTask) return sessionTask;
  const version = ++authVersion;
  if (initial) authPhase.value = 'checking';
  const controller = new AbortController();
  sessionController = controller;
  const timeout = window.setTimeout(() => controller.abort(), 10000);
  const task: Promise<void> = (async () => {
    try {
      const session = await request<AdminSession>('/api/admin/session', { signal: controller.signal });
      if (!active || version !== authVersion) return;
      const mainAdministrator = typeof session?.email === 'string' && session.email.toLowerCase() === 'rayanfm90.2@gmail.com';
      const hrMember = typeof session?.email === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(session.email)
        && ['hr_manager', 'hr_reviewer'].includes(session.hrRole || '') && session.cmsAccess === false
        && Array.isArray(session.hrPermissions) && session.hrPermissions.every(item => typeof item === 'string') && session.hrPermissions.includes('hr.access');
      if ((!mainAdministrator && !hrMember) || typeof session.csrfToken !== 'string' || !session.csrfToken.trim()) throw new ApiError(403, 'access_denied');
      workspaceSession.value = session;
      if (!cmsAccess.value) {
        if (!hrAccess.value) throw new ApiError(403, 'access_denied');
        if (section.value !== 'opportunities') {
          window.history.replaceState(null, '', '#/opportunities');
          activateSection('opportunities');
        }
      } else if (section.value === 'opportunities' && !hrAccess.value) activateSection('employees');
      authPhase.value = 'ready';
    } catch (error) {
      if (!active || version !== authVersion) return;
      if (error instanceof ApiError && (error.status === 401 || error.status === 403)) {
        authPhase.value = error.status === 403 ? 'forbidden' : 'signed-out';
      } else if (initial) authPhase.value = 'error';
      // A temporary network failure during revalidation does not discard a draft.
    } finally {
      window.clearTimeout(timeout);
      if (sessionController === controller) {
        sessionController = undefined;
        sessionTask = undefined;
      }
    }
  })();
  sessionTask = task;
  return task;
}

function resumeSession() {
  if (authPhase.value === 'ready' && document.visibilityState !== 'hidden') void verifySession();
}
function pageShown(event: Event) {
  if ('persisted' in event && event.persisted) {
    sessionController?.abort();
    sessionTask = undefined;
    void verifySession(true);
  } else resumeSession();
}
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
const scrollPositions: Record<Section, number> = { employees: 0, programs: 0, opportunities: 0, chairman: 0, comments: 0, messenger: 0, publishing: 0, website: 0, radio: 0, youtube: 0, 'youtube-sync': 0, facebook: 0, instagram: 0 };
const shell = ref<HTMLElement | null>(null);
const navigation = ref<HTMLElement | null>(null);
let navigationObserver: InstanceType<typeof window.ResizeObserver> | undefined;
function updateNavigationHeight() {
  const height = navigation.value?.getBoundingClientRect().height;
  if (height && shell.value) shell.value.style.setProperty('--cms-navigation-height', `${Math.ceil(height)}px`);
  const menu = navigation.value?.querySelector('nav');
  const current = menu?.querySelector<HTMLElement>('a[aria-current="page"]');
  if (window.innerWidth <= 760 && menu && current && menu.scrollWidth > menu.clientWidth) {
    const left = current.offsetLeft - menu.offsetLeft;
    if (left < menu.scrollLeft || left + current.offsetWidth > menu.scrollLeft + menu.clientWidth) menu.scrollLeft = Math.max(0, left - 12);
  }
}
watch(navigation, element => {
  navigationObserver?.disconnect();
  if (element && typeof window.ResizeObserver !== 'undefined') {
    navigationObserver = new window.ResizeObserver(updateNavigationHeight);
    navigationObserver.observe(element);
  }
  updateNavigationHeight();
}, { flush: 'post' });
let navigationVersion = 0;

function activateSection(next: Section) {
  if (authPhase.value === 'ready' && ((!cmsAccess.value && next !== 'opportunities') || (next === 'opportunities' && !hrAccess.value))) return;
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
  const hash = next === 'employees' ? '#/employees' : next === 'programs' ? '#/programs' : next === 'youtube-sync' ? '#/youtube-sync' : next === 'opportunities' ? '#/opportunities' : next === 'chairman' ? '#/chairman-message' : next === 'comments' ? '#/facebook-comments' : next === 'messenger' ? '#/messenger' : next === 'publishing' ? '#/publishing' : `#/analytics/${next}`;
  if (window.location.hash !== hash) window.history.pushState(null, '', hash);
  activateSection(next);
}

onMounted(() => {
  unsubscribeSession = onSessionInvalidated(hideWorkspace);
  readOAuthOutcome();
  window.addEventListener('hashchange', syncSection);
  window.addEventListener('popstate', syncSection);
  window.addEventListener('resize', updateNavigationHeight);
  window.addEventListener('focus', resumeSession);
  window.addEventListener('pageshow', pageShown);
  document.addEventListener('visibilitychange', resumeSession);
  sessionTimer = window.setInterval(resumeSession, 60000);
  void verifySession(true);
});
onBeforeUnmount(() => {
  active = false;
  authVersion++;
  unsubscribeSession?.();
  sessionController?.abort();
  window.clearInterval(sessionTimer);
  navigationVersion++;
  window.removeEventListener('hashchange', syncSection);
  window.removeEventListener('popstate', syncSection);
  window.removeEventListener('resize', updateNavigationHeight);
  window.removeEventListener('focus', resumeSession);
  window.removeEventListener('pageshow', pageShown);
  document.removeEventListener('visibilitychange', resumeSession);
  navigationObserver?.disconnect();
});
</script>

<template>
  <main
    v-if="authPhase !== 'ready'"
    class="cms-login"
    aria-labelledby="cms-login-title"
    aria-describedby="cms-login-description"
  >
    <div class="cms-login-card">
      <img
        :src="stationLogo"
        class="cms-login-logo"
        alt="Rayan FM"
        width="86"
        height="120"
      >
      <p class="cms-login-eyebrow">
        Rayan FM 90.2 · Team workspace
      </p>
      <h1 id="cms-login-title">
        Sign in to Rayan FM CMS
      </h1>
      <p
        id="cms-login-description"
        class="cms-login-description"
      >
        Manage the station’s content and analytics. Sign in with your authorized Google account to continue.
      </p>
      <p
        v-if="authPhase === 'checking'"
        class="cms-login-status"
        role="status"
      >
        Checking your sign-in…
      </p>
      <div
        v-else
        class="cms-login-actions"
      >
        <p
          v-if="authPhase === 'error'"
          role="alert"
        >
          Your sign-in could not be checked. Please try again.
        </p>
        <p
          v-if="authPhase === 'forbidden'"
          role="alert"
        >
          Use an authorized Google account to continue.
        </p>
        <button
          v-if="authPhase === 'error'"
          type="button"
          class="button button-secondary"
          @click="verifySession(true)"
        >
          Try again
        </button>
        <a
          href="/api/admin/login"
          class="button button-primary"
        >Continue with Google</a>
        <a
          v-if="authPhase === 'forbidden'"
          href="/cdn-cgi/access/logout?returnTo=https%3A%2F%2Fadmin.rayanfm.net%2F"
          class="text-link"
        >Use another account</a>
      </div>
    </div>
  </main>
  <div
    v-else
    ref="shell"
    class="cms-shell"
  >
    <header
      ref="navigation"
      class="cms-navigation"
    >
      <div class="cms-navigation-heading">
        <a
          class="cms-home"
          :href="cmsAccess ? '#/employees' : '#/opportunities'"
          aria-label="Rayan FM CMS home"
          @click="navigate(cmsAccess ? 'employees' : 'opportunities', $event)"
        >
          <span
            class="cms-home-mark"
            aria-hidden="true"
          >R</span>
          <span>Rayan FM <strong>CMS</strong></span>
        </a>
        <div class="cms-account-actions">
          <a
            href="https://rayanfm.net/about/"
            target="_blank"
            rel="noopener noreferrer"
          >View website</a>
          <a
            href="/cdn-cgi/access/logout?returnTo=https%3A%2F%2Fadmin.rayanfm.net%2F"
            class="cms-sign-out"
            @click="hideWorkspace()"
          >Sign out</a>
        </div>
      </div>
      <nav aria-label="CMS sections">
        <a
          v-if="cmsAccess"
          href="#/employees"
          :aria-current="section === 'employees' ? 'page' : undefined"
          @click="navigate('employees', $event)"
        >Employee Profiles</a>
        <a
          v-if="cmsAccess"
          href="#/programs"
          :aria-current="section === 'programs' ? 'page' : undefined"
          @click="navigate('programs', $event)"
        >Programs</a>
        <a
          v-if="cmsAccess"
          href="#/youtube-sync"
          :aria-current="section === 'youtube-sync' ? 'page' : undefined"
          @click="navigate('youtube-sync', $event)"
        >YouTube Sync</a>
        <a
          v-if="hrAccess"
          href="#/opportunities"
          :aria-current="section === 'opportunities' ? 'page' : undefined"
          @click="navigate('opportunities', $event)"
        >Opportunities</a>
        <a
          v-if="cmsAccess"
          href="#/chairman-message"
          :aria-current="section === 'chairman' ? 'page' : undefined"
          @click="navigate('chairman', $event)"
        >Chairman Message</a>
        <a
          v-if="cmsAccess"
          href="#/facebook-comments"
          :aria-current="section === 'comments' ? 'page' : undefined"
          @click="navigate('comments', $event)"
        >Facebook Comments</a>
        <a
          v-if="cmsAccess"
          href="#/messenger"
          :aria-current="section === 'messenger' ? 'page' : undefined"
          @click="navigate('messenger', $event)"
        >Messenger</a>
        <a
          v-if="cmsAccess"
          href="#/publishing"
          :aria-current="section === 'publishing' ? 'page' : undefined"
          @click="navigate('publishing', $event)"
        >Publishing Center</a>
        <div
          v-if="cmsAccess"
          class="cms-analytics-navigation"
        >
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
      :class="{ 'analytics-section': !['employees', 'programs', 'chairman'].includes(section) }"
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
      <KeepAlive :key="workspaceKey">
        <component
          :is="currentView"
          v-bind="['opportunities', 'youtube-sync'].includes(section) ? { session: workspaceSession } : {}"
        />
      </KeepAlive>
    </div>
  </div>
</template>

<style scoped>
.cms-login { display: grid; place-items: center; min-height: 100vh; min-height: 100dvh; padding: 40px 20px; border-top: 4px solid #f57e20; background: linear-gradient(120deg, #25397c 25%, #1a4d9f 100%); }
.cms-login-card { width: 100%; max-width: 480px; padding: clamp(28px, 5vw, 44px); border: 1px solid #dee5f3; border-radius: 24px; background: #fff; box-shadow: 0 24px 64px rgb(11 25 65 / 20%); text-align: center; }
.cms-login-logo { display: block; width: 86px; height: 120px; margin: 0 auto 24px; object-fit: contain; }
.cms-login .cms-login-eyebrow { margin-bottom: 12px; color: #a8480c; font-size: .875rem; font-weight: 700; line-height: 1.6; }
.cms-login h1 { margin: 0; color: #25397c; font-size: clamp(1.75rem, 5vw, 2rem); font-weight: 750; line-height: 1.3; letter-spacing: -.035em; }
.cms-login p { font-size: 1rem; line-height: 1.75; color: #4a5d82; }
.cms-login-description { margin-top: 16px; }
.cms-login-actions { display: flex; flex-direction: column; gap: 16px; margin-top: 28px; }
.cms-login-actions .button { min-height: 48px; font-size: 1rem; }
.cms-login-actions .text-link { align-self: center; min-height: 44px; display: inline-flex; align-items: center; font-size: .875rem; }
.cms-login-status { margin-top: 28px; }
.cms-shell { --cms-navigation-height: 124px; min-height: 100vh; min-height: 100dvh; }
.cms-navigation { position: sticky; top: 0; z-index: 30; display: flex; flex-direction: column; align-items: stretch; gap: 8px; min-height: 72px; padding: 12px 30px; border-bottom: 1px solid #dce3ef; background: #fff; }
.cms-navigation-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; }
.cms-account-actions { display: flex; align-items: center; gap: 12px; margin-inline-start: auto; }
.cms-account-actions a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 14px; border-radius: 8px; color: #25397c; font-size: .875rem; font-weight: 600; text-decoration: none; white-space: nowrap; }
.cms-account-actions a:hover { background: #f2f5fb; }
.cms-account-actions .cms-sign-out { border: 1px solid #d7ddea; }
.cms-home { display: inline-flex; align-items: center; gap: 11px; flex-shrink: 0; color: #25397c; font-size: 1rem; font-weight: 700; text-decoration: none; }
.cms-home strong { margin-left: 5px; font-size: .875rem; font-weight: 500; }
.cms-home-mark { display: grid; place-items: center; width: 34px; height: 40px; border-radius: 9px; box-shadow: inset 0 -3px #f57e20; background: #25397c; color: #fff; font-size: 1.4rem; font-weight: 800; }
.cms-navigation nav { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; }
.cms-navigation nav a { display: inline-flex; align-items: center; min-height: 44px; padding: 10px 14px; border-radius: 8px; color: #53627b; font-size: .875rem; font-weight: 600; text-decoration: none; white-space: nowrap; }
.cms-navigation nav a:hover { background: #f2f5fb; color: #25397c; }
.cms-navigation nav a[aria-current="page"] { background: #eaf0fb; color: #25397c; box-shadow: inset 0 -2px #f57e20; }
.cms-analytics-navigation { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; padding-left: 20px; border-left: 1px solid #e2e7f1; }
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
  .cms-shell { --cms-navigation-height: 180px; }
  .cms-navigation nav { flex-direction: row; flex-wrap: nowrap; align-items: center; justify-content: flex-start; gap: 4px; overflow-x: auto; }
  .cms-navigation nav a { flex-shrink: 0; white-space: nowrap; }
  .cms-analytics-navigation { display: contents; }
  .cms-analytics-navigation > span { display: none; }
  .cms-oauth-notice { flex-direction: column; gap: 12px; }
}
@media (max-width: 420px) {
  .cms-navigation { padding-inline: 12px; }
  .cms-analytics-navigation > span { max-width: 65px; font-size: .75rem; line-height: 1.3; }
  .cms-navigation nav a { padding-inline: 8px; font-size: .8125rem; }
}
</style>
