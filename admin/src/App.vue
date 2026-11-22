<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import EmployeeProfiles from './EmployeeProfiles.vue';
import WebsiteAnalytics from './analytics/WebsiteAnalytics.vue';
import LiveRadioAnalytics from './analytics/LiveRadioAnalytics.vue';

type Section = 'employees' | 'website' | 'radio';
const readSection = (): Section => window.location.hash === '#/analytics/radio' ? 'radio'
  : window.location.hash === '#/analytics/website' ? 'website' : 'employees';
const section = ref<Section>(readSection());
const views = { employees: EmployeeProfiles, website: WebsiteAnalytics, radio: LiveRadioAnalytics };
const currentView = computed(() => views[section.value]);
const scrollPositions: Record<Section, number> = { employees: 0, website: 0, radio: 0 };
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
  const hash = next === 'employees' ? '#/employees' : `#/analytics/${next}`;
  if (window.location.hash !== hash) window.history.pushState(null, '', hash);
  activateSection(next);
}

onMounted(() => {
  window.addEventListener('hashchange', syncSection);
  window.addEventListener('popstate', syncSection);
});
onBeforeUnmount(() => {
  navigationVersion++;
  window.removeEventListener('hashchange', syncSection);
  window.removeEventListener('popstate', syncSection);
});
</script>

<template>
  <div class="cms-shell">
    <header class="cms-navigation">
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
        </div>
      </nav>
    </header>
    <div
      class="cms-section"
      :class="{ 'analytics-section': section !== 'employees' }"
    >
      <KeepAlive>
        <component :is="currentView" />
      </KeepAlive>
    </div>
  </div>
</template>

<style scoped>
.cms-shell { --cms-navigation-height: 72px; min-height: 100vh; min-height: 100dvh; }
.cms-navigation { position: sticky; top: 0; z-index: 30; display: flex; align-items: center; justify-content: space-between; gap: 24px; min-height: var(--cms-navigation-height); padding: 12px 30px; border-bottom: 1px solid #dce3ef; background: #fff; }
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
.cms-section :deep(.workspace), .cms-section :deep(.entry-page) { min-height: calc(100vh - var(--cms-navigation-height)); min-height: calc(100dvh - var(--cms-navigation-height)); }
.cms-section :deep(.directory-panel) { top: var(--cms-navigation-height); height: calc(100vh - var(--cms-navigation-height)); height: calc(100dvh - var(--cms-navigation-height)); }
.cms-section :deep(.translation-preview) { top: calc(var(--cms-navigation-height) + 24px); }
@media (max-width: 850px) {
  .cms-shell { --cms-navigation-height: 124px; }
  .cms-navigation { flex-direction: column; align-items: stretch; gap: 8px; padding: 10px 20px; }
  .cms-home { align-self: flex-start; }
  .cms-navigation nav { justify-content: space-between; gap: 8px; }
  .cms-analytics-navigation { gap: 6px; padding-left: 12px; }
  .cms-navigation nav a { padding: 9px 10px; }
  .cms-section :deep(.directory-panel) { top: auto; height: auto; }
  .cms-section.analytics-section { padding: 24px 20px 40px; }
}
@media (max-width: 620px) {
  .cms-analytics-navigation > span { display: none; }
}
@media (max-width: 420px) {
  .cms-navigation { padding-inline: 12px; }
  .cms-analytics-navigation > span { max-width: 65px; font-size: .75rem; line-height: 1.3; }
  .cms-navigation nav a { padding-inline: 8px; font-size: .8125rem; }
}
</style>
