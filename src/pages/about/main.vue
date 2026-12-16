<template>
  <div
    class="about-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <section
      class="about-hero"
      :style="{ backgroundImage: `url('${currentBackground}')` }"
    >
      <div
        class="hero-shade"
        aria-hidden="true"
      />
      <RadioWaveform class="about-background-wave" />
      <div class="about-container container mx-auto">
        <span
          class="hero-eyebrow"
          dir="ltr"
        >RAYAN FM · 90.2</span>
        <h1>{{ t('about.heroTitle') }}</h1>
        <p>{{ t('about.heroDescription1') }}</p>
        <nav
          class="section-nav"
          :aria-label="t('about.sections.label')"
        >
          <router-link
            v-if="hasChairman"
            :to="localizedPath('/about/chairman-message', locale)"
            @click="trackChairmanOpen"
          >
            {{ t('about.chairman.title') }}
          </router-link>
          <a
            href="#mechanisms"
            @click="openSection('mechanisms')"
          >{{ t('about.mechanisms.title') }}</a>
          <a
            href="#goals"
            @click="openSection('goals')"
          >{{ t('about.goals.title') }}</a>
          <a
            href="#editorial"
            @click="openSection('editorial')"
          >{{ t('about.editorialStandards.title') }}</a>
          <a
            href="#team"
            @click="openSection('team')"
          >{{ t('about.meetOurTeam') }}</a>
        </nav>
        <div class="about-hero-share">
          <SmartShare
            id="about"
            type="page"
            :title="t('about.heroTitle') + ' | Rayan FM 90.2'"
            :description="t('about.heroDescription1')"
            :image="SITE_PREVIEW_IMAGE"
            :url="SITE_URL + localizedPath('/about', locale)"
          />
        </div>
      </div>
    </section>

    <div class="about-overview about-container container mx-auto">
      <p class="overview-hint">
        {{ t('about.sections.hint') }}
      </p>
      <div
        ref="disclosureList"
        class="about-disclosures"
      >
        <div
          v-show="hasChairman"
          class="about-disclosure-slot"
          data-about-section="chairman-message"
        >
          <AboutDisclosure
            id="chairman-message"
            :title="t('about.chairman.title')"
            :preview="t('about.sections.chairmanPreview')"
            :paths="['M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V5Z', 'M5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-4 0h8']"
            :expanded="expandedSection === 'chairman-message'"
            :emphasized="emphasizedSection === 'chairman-message'"
            :open-label="t('about.sections.open')"
            :close-label="t('about.sections.close')"
            :href="localizedPath('/about/chairman-message', locale)"
            @toggle="toggleSection('chairman-message')"
            @navigate="trackChairmanOpen"
          >
            <ChairmanMessage
              embedded
              @availability="onChairmanAvailability"
            />
          </AboutDisclosure>
        </div>

        <div
          class="about-disclosure-slot"
          data-about-section="mechanisms"
        >
          <AboutDisclosure
            id="mechanisms"
            :title="t('about.mechanisms.title')"
            :preview="t('about.mechanisms.description')"
            :paths="mechanisms[3].paths"
            :expanded="expandedSection === 'mechanisms'"
            :emphasized="emphasizedSection === 'mechanisms'"
            :open-label="t('about.sections.open')"
            :close-label="t('about.sections.close')"
            @toggle="toggleSection('mechanisms')"
          >
            <ul
              class="mechanisms-grid"
              role="list"
            >
              <li
                v-for="mechanism in mechanisms"
                :key="mechanism.key"
                class="mechanism-card"
              >
                <span
                  class="detail-icon"
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    focusable="false"
                  >
                    <path
                      v-for="path in mechanism.paths"
                      :key="path"
                      :d="path"
                    />
                  </svg>
                </span>
                <p>{{ t(`about.mechanisms.${mechanism.key}`) }}</p>
              </li>
            </ul>
          </AboutDisclosure>
        </div>

        <div
          class="about-disclosure-slot"
          data-about-section="goals"
        >
          <AboutDisclosure
            id="goals"
            :title="t('about.goals.title')"
            :preview="t('about.sections.goalsPreview')"
            :paths="standards[0].paths"
            :expanded="expandedSection === 'goals'"
            :emphasized="emphasizedSection === 'goals'"
            :open-label="t('about.sections.open')"
            :close-label="t('about.sections.close')"
            @toggle="toggleSection('goals')"
          >
            <div class="goals-heading">
              <p class="section-detail-intro">
                {{ t('about.sections.goalsPreview') }}
              </p>
              <div class="w-28 shrink-0 sm:w-48">
                <GoalsIllustration />
              </div>
            </div>
            <ul
              class="goals-grid"
              role="list"
            >
              <li
                v-for="goal in goals"
                :key="goal.key"
                class="goal-card"
              >
                <span
                  class="detail-icon"
                  aria-hidden="true"
                >
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    focusable="false"
                  >
                    <path
                      v-for="path in goal.paths"
                      :key="path"
                      :d="path"
                    />
                  </svg>
                </span>
                <p>{{ t(`about.goals.${goal.key}`) }}</p>
              </li>
            </ul>
          </AboutDisclosure>
        </div>

        <div
          class="about-disclosure-slot"
          data-about-section="editorial"
        >
          <AboutDisclosure
            id="editorial"
            :title="t('about.editorialStandards.title')"
            :preview="t('about.sections.editorialPreview')"
            :paths="standards[6].paths"
            :expanded="expandedSection === 'editorial'"
            :emphasized="emphasizedSection === 'editorial'"
            :open-label="t('about.sections.open')"
            :close-label="t('about.sections.close')"
            @toggle="toggleSection('editorial')"
          >
            <div class="editorial-layout">
              <div class="section-heading">
                <p>{{ t('about.editorialStandards.description') }}</p>
                <div class="mt-6 w-44 max-w-full sm:w-52">
                  <EditorialIllustration />
                </div>
              </div>
              <ul
                class="standards-grid"
                role="list"
              >
                <li
                  v-for="standard in standards"
                  :key="standard.key"
                >
                  <span
                    class="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/10 ring-1 ring-inset ring-white/10"
                    aria-hidden="true"
                  >
                    <svg
                      class="h-6 w-6"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      stroke-width="1.7"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      focusable="false"
                    >
                      <path
                        v-for="path in standard.paths"
                        :key="path"
                        :d="path"
                      />
                    </svg>
                  </span>
                  <span>{{ t(`about.editorialStandards.${standard.key}`) }}</span>
                </li>
              </ul>
            </div>
          </AboutDisclosure>
        </div>

        <div
          class="about-disclosure-slot"
          data-about-section="team"
        >
          <AboutDisclosure
            id="team"
            :title="directoryCopy.heading"
            :preview="directoryCopy.description"
            :paths="teamPaths"
            :expanded="expandedSection === 'team'"
            :emphasized="emphasizedSection === 'team'"
            :open-label="t('about.sections.open')"
            :close-label="t('about.sections.close')"
            @toggle="toggleSection('team')"
          >
            <ul
              v-if="teamProfiles.length"
              class="team-profiles"
              role="list"
            >
              <li
                v-for="profile in teamProfiles"
                :key="profile.id"
              >
                <router-link
                  :to="profile.path"
                  class="team-profile-link"
                >
                  <span class="team-profile-name">{{ profile.name }}</span>
                  <span class="team-profile-position">{{ profile.position }}</span>
                  <span
                    class="team-profile-arrow"
                    aria-hidden="true"
                  >↗</span>
                </router-link>
              </li>
            </ul>
            <p
              v-else
              class="team-profile-status"
              role="status"
            >
              {{ teamStatus }}
            </p>
            <router-link
              :to="teamDirectoryPath(locale)"
              class="about-team-directory-link"
            >
              {{ locale === 'ar' ? 'تعرّف على الفريق' : 'View the team' }}
              <svg
                class="h-5 w-5 shrink-0"
                :class="locale === 'ar' ? 'rotate-180' : ''"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.8"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              ><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
            </router-link>
          </AboutDisclosure>
        </div>
      </div>
    </div>
    <PageNavigation destination="live" />
  </div>
</template>

<script setup lang="ts">
import RadioWaveform from "../../features/radio/components/RadioWaveform.vue";
import PageNavigation from "../../components/common/PageNavigation.vue";
import { computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch } from "vue";
import AboutDisclosure from "../../features/about/components/AboutDisclosure.vue";
import ChairmanMessage from "../../features/about/components/ChairmanMessage.vue";
import EditorialIllustration from "../../features/about/components/EditorialIllustration.vue";
import GoalsIllustration from "../../features/about/components/GoalsIllustration.vue";
import { TEAM_DIRECTORY_COPY, teamDirectoryPath } from "../../../shared/team-directory.mjs";
import { staffProfilePath } from "../../../shared/staff-profile.mjs";
import { useStaffStore } from "../../features/staff/stores/useStaffStore";
import { useSeo } from "../../composables/useSeo";
import { useI18n } from "vue-i18n";
import { useRandomBackground } from "../../composables/useRandomBackground";
import { localizedPath, SITE_URL, SITE_PREVIEW_IMAGE } from "../../seo/site";
import SmartShare from "../../features/sharing/components/SmartShare.vue";
import { trackChairmanEvent } from "../../services/analytics/analytics";
import type { PublishedChairmanMessage } from "../../features/about/types/chairman";

const { t, locale } = useI18n();
type SectionId = "chairman-message" | "mechanisms" | "goals" | "editorial" | "team";
const directoryCopy = computed(() => TEAM_DIRECTORY_COPY[locale.value === 'en' ? 'en' : 'ar']);
const expandedSection = ref<SectionId | null>(null);
const emphasizedSection = ref<string | null>(null);
const hasChairman = ref(Boolean(inject<PublishedChairmanMessage | null>("prerender-chairman-message", null)));
const disclosureList = ref<HTMLElement | null>(null);
let cardObserver: IntersectionObserver | null = null;
let touchMedia: ReturnType<typeof window.matchMedia> | undefined;
let motionMedia: ReturnType<typeof window.matchMedia> | undefined;

const staffStore = useStaffStore();
const teamProfiles = computed(() => staffStore.teamMembers.map(member => ({
  id: member.id,
  name: locale.value === 'ar' ? member.nameAr : member.nameEn,
  position: locale.value === 'ar' ? member.positionAr : member.positionEn,
  path: staffProfilePath(member, locale.value),
})));
const teamStatus = computed(() => {
  if (staffStore.error && !staffStore.loading) return locale.value === 'ar' ? 'معلومات الفريق غير متاحة مؤقتاً.' : 'Team information is temporarily unavailable.';
  if (staffStore.loading || !staffStore.staffData) return locale.value === 'ar' ? 'جارٍ تحميل معلومات الفريق…' : 'Loading team information…';
  return locale.value === 'ar' ? 'لا توجد ملفات تعريف منشورة حالياً.' : 'No staff profiles are currently published.';
});
const loadTeam = () => {
  if (!staffStore.loading && (!staffStore.staffData || staffStore.error)) void staffStore.fetchStaffData();
};
const teamPaths = [
  'M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z',
  'M5 21v-2a7 7 0 0 1 14 0v2',
  'M18 4a3 3 0 0 1 0 6m3 11v-2a7 7 0 0 0-3-5M6 4a3 3 0 0 0 0 6M3 21v-2a7 7 0 0 1 3-5',
];

const toggleSection = (id: SectionId) => {
  if (expandedSection.value === id) expandedSection.value = null;
  else openSection(id);
};
const openSection = (id: SectionId) => {
  expandedSection.value = id;
  if (id === "team") loadTeam();
  void nextTick(() => document.getElementById(id)?.scrollIntoView?.({ block: "start" }));
};
const onChairmanAvailability = (available: boolean) => {
  hasChairman.value = available;
  if (!available && expandedSection.value === "chairman-message") expandedSection.value = null;
};
const trackChairmanOpen = () => trackChairmanEvent('chairman_message_open');
const openHashSection = () => {
  let hash: string;
  try { hash = decodeURIComponent(window.location.hash.slice(1)); } catch { return; }
  if (hash === 'team' || hash === 'staff-team-title') {
    openSection('team');
    return;
  }
  const sections: Record<string, SectionId> = {
    "chairman-message": "chairman-message", "chairman-message-title": "chairman-message",
    mechanisms: "mechanisms", "mechanisms-title": "mechanisms",
    goals: "goals", "goals-title": "goals",
    editorial: "editorial", "editorial-title": "editorial",
  };
  if (Object.prototype.hasOwnProperty.call(sections, hash)) openSection(sections[hash]);
};
const stopCardEmphasis = () => {
  cardObserver?.disconnect();
  cardObserver = null;
  emphasizedSection.value = null;
};
const observeCards = () => {
  stopCardEmphasis();
  if (!touchMedia?.matches || motionMedia?.matches || !disclosureList.value || typeof IntersectionObserver === "undefined") return;
  const visible = new Set<string>();
  const top = Math.round(window.innerHeight * 0.45);
  const bottom = Math.max(0, window.innerHeight - top - 1);
  const observer = new IntersectionObserver(entries => {
    if (cardObserver !== observer) return;
    for (const entry of entries) {
      const id = entry.target.getAttribute("data-about-section");
      if (!id) continue;
      if (entry.isIntersecting) visible.add(id);
      else visible.delete(id);
    }
    emphasizedSection.value = visible.values().next().value ?? null;
  }, { rootMargin: `-${top}px 0px -${bottom}px 0px`, threshold: 0 });
  cardObserver = observer;
  disclosureList.value.querySelectorAll("[data-about-section]").forEach(card => observer.observe(card));
};
watch(hasChairman, available => {
  void nextTick(() => {
    observeCards();
    if (available && expandedSection.value === "chairman-message") {
      document.getElementById("chairman-message")?.scrollIntoView?.({ block: "start" });
    }
  });
});
onMounted(() => {
  touchMedia = window.matchMedia?.("(hover: none) and (pointer: coarse)");
  motionMedia = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  touchMedia?.addEventListener?.("change", observeCards);
  motionMedia?.addEventListener?.("change", observeCards);
  window.addEventListener("resize", observeCards, { passive: true });
  window.addEventListener("hashchange", openHashSection);
  observeCards();
  openHashSection();
});
onBeforeUnmount(() => {
  stopCardEmphasis();
  touchMedia?.removeEventListener?.("change", observeCards);
  motionMedia?.removeEventListener?.("change", observeCards);
  window.removeEventListener("resize", observeCards);
  window.removeEventListener("hashchange", openHashSection);
});

const mechanisms = [
  {
    key: "item1", // Professional excellence: trophy.
    paths: [
      "M8 3h8v8a4 4 0 0 1-8 0V3Z",
      "M8 5H4v2a4 4 0 0 0 4 4m8-6h4v2a4 4 0 0 1-4 4",
      "M12 15v6m-4 0h8",
    ],
  },
  {
    key: "item2", // Love and belonging: home with a heart.
    paths: [
      "m3 10 9-7 9 7M5 9v11a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9",
      "m12 17.5-3.2-3.1a2 2 0 0 1 2.8-2.8l.4.4.4-.4a2 2 0 0 1 2.8 2.8L12 17.5Z",
    ],
  },
  {
    key: "item3", // Enlightenment and reasoning: light bulb.
    paths: [
      "M9 18h6m-5 3h4",
      "M8.5 14.5a6 6 0 1 1 7 0c-.9.65-1.5 1.7-1.5 3.5h-4c0-1.8-.6-2.85-1.5-3.5Z",
    ],
  },
  {
    key: "item4", // Modern broadcasting: antenna and radio waves.
    paths: [
      "M13.5 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
      "m8 21 4-10.5L16 21m-6.5-4h5",
      "M8.5 5.5a5 5 0 0 0 0 7m7-7a5 5 0 0 1 0 7",
      "M5.6 2.6a9 9 0 0 0 0 12.8M18.4 2.6a9 9 0 0 1 0 12.8",
    ],
  },
  {
    key: "item5", // Respectful dialogue: overlapping speech bubbles.
    paths: [
      "M14 3H5a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h1v4l4-4h4a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Z",
      "M19 8a2 2 0 0 1 2 2v7a2 2 0 0 1-2 2h-1v3l-4-3h-3a2 2 0 0 1-2-2",
      "M7 7h5m-5 3h3",
    ],
  },
];

const goals = [
  {
    key: "item1", // Preserving Basalt Mountain heritage: mountains and sun.
    paths: [
      "m2 20 7-13 7 13H2Zm12-9 3-5 5 14h-6",
      "m6.3 12 2.7 2 2.7-2",
      "M6 4.5a1.5 1.5 0 1 1-3 0 1.5 1.5 0 0 1 3 0Z",
    ],
  },
  {
    key: "item2", // Solving community service issues: wrench.
    paths: [
      "M14.5 6.5 18 10l3-3a6 6 0 0 1-7.6 7.6l-6 6a2.1 2.1 0 0 1-3-3l6-6A6 6 0 0 1 18 4l-3.5 2.5Z",
    ],
  },
  {
    key: "item3", // Dialogue and tolerance: speech bubble with a heart.
    paths: [
      "M19 3H5a2 2 0 0 0-2 2v11a2 2 0 0 0 2 2h2v4l5-4h7a2 2 0 0 0 2-2V5a2 2 0 0 0-2-2Z",
      "m12 14-3.2-3.1a2 2 0 0 1 2.8-2.8l.4.4.4-.4a2 2 0 0 1 2.8 2.8L12 14Z",
    ],
  },
  {
    key: "item4", // Listening to concerns and aspirations: headphones.
    paths: [
      "M3 14v-2a9 9 0 0 1 18 0v2",
      "M5 12H3v8h2a2 2 0 0 0 2-2v-4a2 2 0 0 0-2-2Zm14 0h2v8h-2a2 2 0 0 1-2-2v-4a2 2 0 0 1 2-2Z",
    ],
  },
  {
    key: "item5", // Positive social and cultural change: growing plant.
    paths: [
      "M12 21v-9M5 21h14",
      "M12 15H9a6 6 0 0 1-6-6V7h3a6 6 0 0 1 6 6v2Z",
      "M12 12h3a6 6 0 0 0 6-6V3h-3a6 6 0 0 0-6 6v3Z",
    ],
  },
  {
    key: "item6", // Objective local reporting: document and magnifier.
    paths: [
      "M10 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v4M7 7h7m-7 4h3m-3 4h1",
      "M20 16a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm-1 3 3 3",
    ],
  },
];

const standards = [
  {
    key: "accuracy", // Accuracy: target.
    paths: [
      "M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z",
      "M17 12a5 5 0 1 1-10 0 5 5 0 0 1 10 0Z",
      "M13 12a1 1 0 1 1-2 0 1 1 0 0 1 2 0Z",
    ],
  },
  {
    key: "neutrality", // Neutrality: balanced scales.
    paths: [
      "M12 3v18m-5 0h10M4 7h16",
      "m6 7-4 8a5 5 0 0 0 8 0L6 7Zm12 0-4 8a5 5 0 0 0 8 0l-4-8Z",
      "M2 15h8m4 0h8",
    ],
  },
  {
    key: "credibility", // Credibility: verified award.
    paths: [
      "M18 8a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z",
      "m9 8 2 2 4-4",
      "m8 12.5-1 9 5-3 5 3-1-9",
    ],
  },
  {
    key: "objectivity", // Objectivity: examining the facts.
    paths: [
      "M17 10a7 7 0 1 1-14 0 7 7 0 0 1 14 0Zm-2 5 6 6",
      "M7 8h6m-6 4h4",
    ],
  },
  {
    key: "privacy", // Privacy: secure lock.
    paths: [
      "M7 10V7a5 5 0 0 1 10 0v3",
      "M5 10h14a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1Z",
      "M12 14v3",
    ],
  },
  {
    key: "transparency", // Transparency: open eye.
    paths: [
      "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z",
      "M15 12a3 3 0 1 1-6 0 3 3 0 0 1 6 0Z",
    ],
  },
  {
    key: "integrity", // Integrity: shield and check.
    paths: [
      "m12 3 8 4v5c0 5-8 9-8 9s-8-4-8-9V7l8-4Z",
      "m8 12 3 3 5-6",
    ],
  },
  {
    key: "responsibility", // Responsibility: accountable reporting.
    paths: [
      "M9 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-3",
      "M9 2h6v4H9V2Z",
      "m8 13 2 2 5-5m-7 8h8",
    ],
  },
];

// Random background
const { currentBackground } = useRandomBackground();

// SEO with comprehensive metadata
useSeo();
</script>

<style scoped>
.about-page { color: #25397C; background: #F5F7FC; }
.about-container { padding-inline: 24px; }
.about-page [id] { scroll-margin-top: 120px; }
.about-overview { padding-block: 30px 64px; }
.overview-hint { margin: 0 0 22px; color: #4a5d82; font-size: 14px; line-height: 1.8; }
.about-disclosures { display: grid; gap: 20px; }
.team-profiles { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; margin: 0; padding: 0; list-style: none; }
.team-profile-link { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: center; gap: 4px 12px; min-height: 44px; padding: 14px 18px; border: 1px solid #dee5f3; border-radius: 14px; color: #25397c; background: #fff; text-decoration: none; transition: border-color 180ms ease, background 180ms ease; }
.team-profile-link:hover { border-color: #f5b98a; background: #fff7f0; }
.team-profile-name { grid-column: 1; font-size: 16px; font-weight: 700; line-height: 1.6; overflow-wrap: anywhere; }
.team-profile-position { grid-column: 1; color: #4a5d82; font-size: 14px; line-height: 1.7; overflow-wrap: anywhere; }
.team-profile-arrow { grid-row: 1 / span 2; grid-column: 2; color: #a8480d; font-size: 14px; }
.team-profile-status { margin: 0 0 16px; color: #4a5d82; font-size: 15px; line-height: 1.9; }
.about-team-directory-link { display: inline-flex; align-items: center; justify-content: center; gap: 12px; min-height: 48px; margin-top: 18px; padding: 12px 20px; border: 1px solid transparent; border-radius: 12px; color: #fff; background: #25397c; font-size: 14px; font-weight: 700; line-height: 1.5; text-decoration: none; transition: background 180ms ease; }
.about-team-directory-link:hover { background: #1a4d9f; }
.about-team-directory-link:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; }
.about-disclosure-slot { min-width: 0; }
.detail-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 52px; height: 52px; margin-bottom: 18px; border: 1px solid rgb(37 57 124 / 10%); border-radius: 16px; background: linear-gradient(135deg, rgb(37 57 124 / 7%), rgb(245 126 32 / 10%)); color: #25397c; }
.detail-icon svg { width: 27px; height: 27px; }
.goal-card .detail-icon { margin-bottom: 0; }
.section-detail-intro { margin: 0; max-width: 55ch; color: #4a5d82; font-size: 16px; line-height: 1.9; }
.about-hero { position: relative; isolation: isolate; overflow: hidden; background-color: #25397C; background-size: cover; background-position: center; color: #fff; padding-block: 64px 56px; }
.hero-shade { position: absolute; inset: 0; z-index: -1; background: linear-gradient(110deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 88%), rgb(26 77 159 / 75%)); }
.about-background-wave { position: absolute; inset: 0; z-index: -1; width: 100%; height: 100%; color: #f57e20; opacity: .16; pointer-events: none; }
.hero-eyebrow { display: inline-flex; color: #ffb47b; font: 600 12px/1.5 "Inter", "Segoe UI", sans-serif; letter-spacing: 0.16em; margin-bottom: 16px; }
.about-hero h1 { margin: 0 0 20px; font-size: clamp(34px, 4.5vw, 56px); font-weight: 800; line-height: 1.4; }
.about-hero p { max-width: 82ch; margin: 0; font-size: 17px; line-height: 1.95; color: #e0e8f7; }
.section-nav { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 28px; }
.section-nav a { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 8px 16px; border: 1px solid rgb(255 255 255 / 25%); border-radius: 10px; color: #fff; font-size: 13px; text-decoration: none; background: rgb(255 255 255 / 5%); transition: background 180ms ease, border-color 180ms ease; }
.about-hero-share { display:flex; margin-top:20px; }
.about-hero-share :deep(.smart-share-trigger) { color:#fff; border-color:rgb(255 255 255 / 35%); background:rgb(255 255 255 / 5%); }
.about-hero-share :deep(.smart-share-trigger:hover) { border-color:#fff; background:rgb(255 255 255 / 12%); }
.section-nav a:hover { background: rgb(255 255 255 / 12%); border-color: #F57E20; }
.section-heading { max-width: 76ch; margin-bottom: 28px; }
.section-heading p { margin: 12px 0 0; color: #4a5d82; font-size: 16px; line-height: 1.9; }
.mechanisms-grid, .goals-grid, .standards-grid { list-style: none; margin: 0; padding: 0; }
.mechanisms-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 20px; }
.mechanism-card { padding: 28px; border: 1px solid #DEE5F3; border-radius: 18px; background: #fff; }
.mechanism-card p, .goal-card p { margin: 0; font-size: 15px; line-height: 1.9; color: #4a5d82; }
.goals-heading { display: flex; align-items: center; justify-content: space-between; gap: 20px; margin-bottom: 28px; }
.goals-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 20px; }
.goal-card { display: flex; align-items: flex-start; gap: 16px; padding: 24px; border: 1px solid #DEE5F3; border-radius: 16px; background: #F5F7FC; }
.editorial-layout { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1.4fr); gap: 36px; align-items: center; padding: 28px; border-radius: 16px; background: #25397c; color: #fff; }
.editorial-layout .section-heading { margin-bottom: 0; }
.editorial-layout .section-heading p { margin-top: 0; color: #dce5f7; }
.standards-grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.standards-grid li { display: flex; align-items: center; gap: 12px; padding: 16px; border: 1px solid rgb(255 255 255 / 16%); border-radius: 12px; background: rgb(255 255 255 / 5%); font-size: 14px; font-weight: 600; }
.standards-grid svg { flex-shrink: 0; color: #ffb47b; }
.about-page :deep(a:focus-visible) { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 10px; }
@media (max-width: 1023px) {
  .mechanisms-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .editorial-layout { grid-template-columns: minmax(0, 1fr); gap: 28px; }
}
@media (max-width: 767px) {
  .about-container { padding-inline: 20px; }
  .about-hero { padding-block: 44px 40px; }
  .about-hero p { font-size: 15px; }
  .about-overview { padding-block: 24px 40px; }
  .about-disclosures { gap: 16px; }
  .about-team-directory-link { width: 100%; margin-top: 16px; }
  .team-profiles { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .editorial-layout { padding: 20px; }
  .goals-grid { grid-template-columns: minmax(0, 1fr); gap: 14px; }
}
@media (max-width: 480px) {
  .mechanisms-grid { grid-template-columns: minmax(0, 1fr); gap: 14px; }
  .mechanism-card, .goal-card { padding: 22px; }
  .standards-grid { grid-template-columns: minmax(0, 1fr); gap: 10px; }
  .standards-grid li { padding: 12px; }
  .section-nav { gap: 8px; }
  .section-nav a { font-size: 12px; padding-inline: 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .about-page *, .about-page :deep(*) { animation: none !important; transition: none !important; }
}
</style>
