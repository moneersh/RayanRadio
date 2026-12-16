<template>
  <component
    :is="props.embedded ? 'div' : 'section'"
    class="staff-section"
    :class="{ 'is-embedded': props.embedded, 'is-page-header': props.pageHeader }"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    :aria-labelledby="props.embedded ? undefined : 'staff-team-title'"
  >
    <div class="staff-container container mx-auto">
      <nav
        v-if="props.pageHeader"
        class="mb-4"
        :aria-label="locale === 'ar' ? 'مسار التصفح' : 'Page navigation'"
      >
        <router-link
          :to="locale === 'en' ? '/en/about/' : '/about/'"
          class="staff-page-back inline-flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-transparent bg-rayan-blue px-5 py-3 text-sm font-bold text-white no-underline transition-colors hover:bg-rayan-royal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange motion-reduce:transition-none sm:w-auto"
        >
          <svg
            class="staff-page-back-arrow h-5 w-5 shrink-0"
            :class="locale === 'ar' ? 'rotate-180' : ''"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
            aria-hidden="true"
          ><path d="M20 12H4m6-6-6 6 6 6" /></svg>
          {{ locale === 'ar' ? 'العودة إلى من نحن' : 'Back to About' }}
        </router-link>
      </nav>
      <header class="staff-intro">
        <div class="staff-intro-copy">
          <span class="staff-eyebrow">
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              aria-hidden="true"
              focusable="false"
            ><path d="M3 10v4m4-7v10m5-14v18m5-14v10m4-7v4" /></svg>
            {{ teamLabels.eyebrow }}
          </span>
          <component
            :is="props.pageHeader ? 'h1' : 'h2'"
            v-if="!props.embedded"
            id="staff-team-title"
          >
            {{ teamTitle || $t("about.meetOurTeam") }}
          </component>
          <MarkdownContent
            v-if="teamDescription"
            :content="teamDescription"
            :heading-level="props.pageHeader ? 2 : 3"
            class="staff-description"
          />
          <div
            v-if="pageShareUrl"
            class="staff-page-share"
          >
            <SmartShare
              id="team"
              type="page"
              :title="pageShareTitle"
              :description="pageShareDescription"
              :image="SITE_PREVIEW_IMAGE"
              :url="pageShareUrl"
              class="w-full sm:w-auto [&_.smart-share-trigger]:!min-h-[48px] [&_.smart-share-trigger]:!w-full [&_.smart-share-trigger]:!rounded-xl [&_.smart-share-trigger]:!border-rayan-gray [&_.smart-share-trigger]:!px-5 [&_.smart-share-trigger]:!py-3 [&_.smart-share-trigger]:!text-sm [&_.smart-share-trigger:hover]:!border-rayan-royal/40 [&_.smart-share-trigger:hover]:!bg-rayan-light"
            />
          </div>
          <div
            v-if="teamMembers.length"
            class="staff-summary"
          >
            <svg
              width="22"
              height="22"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.7"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
              focusable="false"
            ><path d="M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM5 21v-2a7 7 0 0 1 14 0v2M18 4a3 3 0 0 1 0 6m3 11v-2a7 7 0 0 0-3-5M6 4a3 3 0 0 0 0 6M3 21v-2a7 7 0 0 1 3-5" /></svg>
            <strong>{{ teamMembers.length.toLocaleString(locale) }}</strong>
            <span>{{ teamMembers.length === 1 ? teamLabels.member : teamLabels.members }}</span>
          </div>
        </div>
        <div class="staff-intro-art">
          <TeamIllustration />
          <span
            class="staff-station-label"
            dir="ltr"
            aria-hidden="true"
          >RAYAN FM · 90.2</span>
        </div>
      </header>

      <div
        v-if="staffStore.error"
        class="staff-status"
        :role="props.pageHeader ? 'alert' : 'status'"
      >
        <p>{{ teamStatus }}</p>
        <button
          v-if="props.pageHeader"
          type="button"
          @click="refreshTeam"
        >
          {{ locale === 'ar' ? 'إعادة المحاولة' : 'Try again' }}
        </button>
      </div>
      <p
        v-if="staffStore.loading"
        class="staff-status"
        role="status"
      >
        {{ locale === 'ar' ? 'جارٍ تحميل معلومات الفريق' : 'Loading team information' }}
      </p>
      <p
        v-if="!staffStore.loading && !staffStore.error && staffStore.staffData && teamMembers.length === 0"
        class="staff-empty"
        role="status"
      >
        {{ locale === 'ar' ? 'لا توجد معلومات منشورة عن أعضاء الفريق حالياً.' : 'No staff profiles are currently published.' }}
      </p>

      <div
        ref="staffGrid"
        class="staff-grid"
      >
        <div
          v-for="member in teamMembers"
          :key="member.id"
          class="staff-card-slot"
          :data-member-id="member.id"
        >
          <article
            class="staff-card card"
            :class="{ 'is-scroll-active': activeMemberId === member.id }"
          >
            <router-link
              :to="member.profilePath"
              class="staff-portrait"
              :aria-label="locale === 'ar' ? `الملف التعريفي — ${member.name}` : `View profile — ${member.name}`"
            >
              <img
                v-if="member.image && !brokenImages.has(member.image)"
                :src="member.image"
                :alt="member.name"
                width="640"
                height="720"
                loading="lazy"
                decoding="async"
                @error="brokenImages.add(member.image)"
              >
              <span
                v-else
                class="staff-photo-fallback"
                aria-hidden="true"
              >{{ initials(member.name) }}</span>
              <div
                class="staff-portrait-shade"
                aria-hidden="true"
              />
              <div
                class="staff-portrait-signature"
                aria-hidden="true"
              >
                <span class="staff-role-icon">
                  <svg
                    width="26"
                    height="26"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.7"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    focusable="false"
                  >
                    <path
                      v-for="path in member.iconPaths"
                      :key="path"
                      :d="path"
                    />
                  </svg>
                </span>
                <svg
                  class="staff-soundwave"
                  width="91"
                  height="32"
                  viewBox="0 0 91 32"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="3"
                  stroke-linecap="round"
                  focusable="false"
                ><path d="M3 13v6m8-10v14m8-18v22m8-15v8m8-18v28m8-22v16m8-13v10m8-16v22m8-17v12m8-9v6m8-12v18" /></svg>
              </div>
            </router-link>

            <div class="staff-card-body card-body">
              <component
                :is="props.pageHeader ? 'h2' : 'h3'"
                class="staff-name"
              >
                <router-link :to="member.profilePath">
                  {{ member.name }}
                </router-link>
              </component>
              <p class="staff-position">
                {{ member.position }}
              </p>
              <MarkdownContent
                v-if="member.bio"
                :content="member.bio"
                :heading-level="props.pageHeader ? 3 : 4"
                class="staff-bio"
              />
              <StaffSocialLinks
                :name="member.name"
                :links="member.socialLinks"
              />
              <div class="staff-card-actions">
                <router-link
                  :to="member.profilePath"
                  class="staff-profile-link inline-flex min-h-[48px] flex-auto items-center justify-center gap-3 whitespace-nowrap rounded-xl border border-transparent bg-rayan-blue px-5 py-3 text-sm font-bold text-white no-underline transition-colors hover:bg-rayan-royal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange motion-reduce:transition-none"
                >
                  {{ locale === 'ar' ? 'عرض الملف التعريفي' : 'View profile' }}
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
                <SmartShare
                  :id="member.id"
                  type="team"
                  :title="member.name"
                  :description="member.shareDescription"
                  :image="member.shareImage"
                  :url="member.shareUrl"
                  variant="button"
                  class="flex-auto [&_.smart-share-trigger]:!min-h-[48px] [&_.smart-share-trigger]:!w-full [&_.smart-share-trigger]:!rounded-xl [&_.smart-share-trigger]:!border-rayan-gray [&_.smart-share-trigger]:!px-5 [&_.smart-share-trigger]:!py-3 [&_.smart-share-trigger]:!text-sm [&_.smart-share-trigger:hover]:!border-rayan-royal/40 [&_.smart-share-trigger:hover]:!bg-rayan-light"
                />
              </div>
            </div>
          </article>
        </div>
      </div>
    </div>
  </component>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { useStaffStore } from "../stores/useStaffStore";
import { staffImageUrl } from "../services/staffApi";
import type { StaffMember } from "../types/staff";
import TeamIllustration from "./TeamIllustration.vue";
import StaffSocialLinks from "./StaffSocialLinks.vue";
import MarkdownContent from "../../../components/common/MarkdownContent.vue";
import { staffProfilePath } from "../../../../shared/staff-profile.mjs";
import { TEAM_DIRECTORY_COPY, teamDirectoryPath } from "../../../../shared/team-directory.mjs";
import { articleMarkdownPlainText } from "../../../../shared/article-markdown.mjs";
import { SITE_PREVIEW_IMAGE, SITE_URL } from "../../../seo/site";
import SmartShare from "../../sharing/components/SmartShare.vue";

const { locale } = useI18n();
const props = withDefaults(defineProps<{ embedded?: boolean; pageHeader?: boolean }>(), { embedded: false, pageHeader: false });
const staffStore = useStaffStore();
const brokenImages = ref(new Set<string>());
const controller = new AbortController();
const staffGrid = ref<HTMLElement | null>(null);
const activeMemberId = ref<string | null>(null);
let scrollObserver: IntersectionObserver | null = null;
let touchMedia: ReturnType<typeof window.matchMedia> | undefined;
let motionMedia: ReturnType<typeof window.matchMedia> | undefined;

const stopScrollEmphasis = () => {
  scrollObserver?.disconnect();
  scrollObserver = null;
  activeMemberId.value = null;
};

const observeScrollCards = () => {
  stopScrollEmphasis();
  if (!touchMedia?.matches || motionMedia?.matches || !staffGrid.value
    || typeof IntersectionObserver === "undefined") return;

  const visibleCards = new Set<string>();
  // A one-pixel band selects the card being read, including tall biographies.
  const topMargin = Math.round(window.innerHeight * 0.45);
  const bottomMargin = Math.max(0, window.innerHeight - topMargin - 1);
  const observer = new IntersectionObserver(entries => {
    if (scrollObserver !== observer) return;
    for (const entry of entries) {
      const id = entry.target.getAttribute("data-member-id");
      if (!id) continue;
      if (entry.isIntersecting) visibleCards.add(id);
      else visibleCards.delete(id);
    }
    activeMemberId.value = visibleCards.values().next().value ?? null;
  }, { rootMargin: `-${topMargin}px 0px -${bottomMargin}px 0px`, threshold: 0 });
  scrollObserver = observer;
  // Observe stable wrappers so scaling the card does not retrigger its observer.
  staffGrid.value.querySelectorAll(".staff-card-slot").forEach(card => observer.observe(card));
};

const teamLabels = computed(() => locale.value === "ar"
  ? { eyebrow: "الأصوات التي تصنع ريان", member: "عضو في الفريق", members: "أعضاء الفريق" }
  : { eyebrow: "The people behind the broadcast", member: "Team member", members: "Team members" });

const roleIcons = {
  technical: ["M5 4h14v16H5V4Zm0 8h14M8 8h2m-2 8h2m5-8h1m-1 8h1"],
  legal: ["M12 3v18m-5 0h10M4 7h16", "m6 7-4 8a5 5 0 0 0 8 0L6 7Zm12 0-4 8a5 5 0 0 0 8 0l-4-8Z", "M2 15h8m4 0h8"],
  creative: ["M14 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-9", "m12 12 7-7 2 2-7 7-3 1 1-3Zm-5 4h1"],
  heritage: ["M12 6c-3-2-6-2-10-1v15c4-1 7-1 10 1 3-2 6-2 10-1V5c-4-1-7-1-10 1v15", "M5 9h3m-3 4h3m8-4h3m-3 4h3"],
  community: ["M15 7a3 3 0 1 1-6 0 3 3 0 0 1 6 0ZM5 21v-2a7 7 0 0 1 14 0v2", "M18 4a3 3 0 0 1 0 6m3 11v-2a7 7 0 0 0-3-5M6 4a3 3 0 0 0 0 6M3 21v-2a7 7 0 0 1 3-5"],
  wellbeing: ["M20 4a5 5 0 0 0-7 0l-1 1-1-1a5 5 0 0 0-7 7l8 10 8-10a5 5 0 0 0 0-7Z", "M5 12h4l2-4 2 7 2-3h4"],
  editorial: ["M4 3h14v18H4V3Zm14 6h3v10a2 2 0 0 1-2 2", "M8 7h6m-6 4h6m-6 4h2m-2 3h6"],
  finance: ["M4 3v18h17M8 16v-4m5 4V8m5 8V5"],
  broadcast: ["M9 5a3 3 0 0 1 6 0v6a3 3 0 0 1-6 0V5Z", "M5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-4 0h8"],
};
const roleIcon = (member: StaffMember) => {
  const role = `${member.positionEn} ${member.speciality || ""}`.toLowerCase();
  if (/technical|systems|developer|engineer|broadcast operations/.test(role)) return roleIcons.technical;
  if (/legal|lawyer|law\b/.test(role)) return roleIcons.legal;
  if (/mental|psych|health/.test(role)) return roleIcons.wellbeing;
  if (/heritage|poet|poetry/.test(role)) return roleIcons.heritage;
  if (/rights|peace|civil society/.test(role)) return roleIcons.community;
  if (/design|video|digital content/.test(role)) return roleIcons.creative;
  if (/journalis|reporter|editor/.test(role)) return roleIcons.editorial;
  if (/financ|account/.test(role)) return roleIcons.finance;
  if (/host|presenter|producer|commenta|shows/.test(role)) return roleIcons.broadcast;
  return roleIcons.community;
};

const directoryCopy = computed(() => TEAM_DIRECTORY_COPY[locale.value === 'en' ? 'en' : 'ar']);
const teamTitle = computed(() => props.pageHeader ? directoryCopy.value.heading : locale.value === "ar" ? staffStore.staffData?.teamInfo.titleAr : staffStore.staffData?.teamInfo.titleEn);
const teamDescription = computed(() => props.pageHeader ? directoryCopy.value.description : locale.value === "ar" ? staffStore.staffData?.teamInfo.descriptionAr : staffStore.staffData?.teamInfo.descriptionEn);
const teamStatus = computed(() => locale.value === "ar"
  ? staffStore.staffData ? "تعذر تحديث معلومات الفريق مؤقتاً." : "معلومات الفريق غير متاحة مؤقتاً."
  : staffStore.staffData ? "Unable to refresh team information temporarily." : "Team information is temporarily unavailable.");
const absoluteAsset = (value: string) => !value ? SITE_PREVIEW_IMAGE : /^https?:\/\//i.test(value) ? value : `${SITE_URL}${value.startsWith('/') ? '' : '/'}${value}`;
const teamMembers = computed(() => staffStore.teamMembers.map(member => {
  const profilePath = staffProfilePath(member, locale.value);
  const bio = locale.value === "ar" ? member.bio.ar : member.bio.en;
  const image = staffImageUrl(member.image);
  const plainBio = articleMarkdownPlainText(bio);
  return {
    id: member.id,
    profilePath,
    shareUrl: `${SITE_URL}${profilePath}`,
    shareImage: absoluteAsset(image),
    name: locale.value === "ar" ? member.nameAr : member.nameEn,
    position: locale.value === "ar" ? member.positionAr : member.positionEn,
    image,
    bio,
    shareDescription: plainBio || (locale.value === "ar" ? `تعرّف إلى ${member.nameAr} ضمن فريق إذاعة الريّان 90.2.` : `Meet ${member.nameEn} on the Rayan FM 90.2 team.`),
    iconPaths: roleIcon(member),
    socialLinks: member.socialLinks,
  };
}));
const pageShareTitle = computed(() => teamTitle.value || directoryCopy.value.heading);
const pageShareDescription = computed(() => props.pageHeader ? directoryCopy.value.description : articleMarkdownPlainText(teamDescription.value || '') || directoryCopy.value.description);
const pageShareUrl = computed(() => props.pageHeader ? `${SITE_URL}${teamDirectoryPath(locale.value)}` : '');
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join("");
const refreshTeam = () => { void staffStore.fetchStaffData(controller.signal); };

watch(() => teamMembers.value.map(member => member.id), observeScrollCards, { flush: "post" });

onMounted(() => {
  touchMedia = window.matchMedia?.("(hover: none) and (pointer: coarse)");
  motionMedia = window.matchMedia?.("(prefers-reduced-motion: reduce)");
  touchMedia?.addEventListener?.("change", observeScrollCards);
  motionMedia?.addEventListener?.("change", observeScrollCards);
  window.addEventListener("resize", observeScrollCards, { passive: true });
  observeScrollCards();
  refreshTeam();
});
onBeforeUnmount(() => {
  controller.abort();
  stopScrollEmphasis();
  touchMedia?.removeEventListener?.("change", observeScrollCards);
  motionMedia?.removeEventListener?.("change", observeScrollCards);
  window.removeEventListener("resize", observeScrollCards);
});
</script>

<style scoped>
.staff-section { padding-block: 64px; color: #25397c; background: #f5f7fc; }
.staff-container { padding-inline: 24px; }
.staff-section.is-embedded { padding-block: 0; background: transparent; }
.is-embedded .staff-container { padding-inline: 0; }
.staff-intro { display: grid; grid-template-columns: minmax(0, 1fr) minmax(180px, 260px); align-items: center; gap: 40px; margin-bottom: 36px; padding: 36px; border: 1px solid #dee5f3; border-radius: 24px; background: linear-gradient(120deg, #fff, #edf2fc); }
.staff-eyebrow { display: inline-flex; align-items: center; gap: 10px; margin-bottom: 14px; color: #a8480d; font-size: 14px; font-weight: 600; }
.staff-eyebrow svg { flex-shrink: 0; }
.staff-intro :is(h1, h2) { margin: 0 0 16px; font-size: clamp(26px, 3vw, 36px); font-weight: 800; line-height: 1.4; }
.is-page-header .staff-intro h1 { font-size: clamp(30px, 4vw, 44px); }
.staff-description { max-width: 76ch; margin: 0; color: #4a5d82; font-size: 16px; line-height: 1.9; }
.staff-page-share { margin-top: 18px; }
.staff-summary { display: inline-flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 22px; padding: 10px 16px; border: 1px solid #dee5f3; border-radius: 12px; background: #fff; font-size: 14px; }
.staff-card-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 20px; padding-top: 20px; border-top: 1px solid #dee5f3; }
.staff-summary svg { color: #1a4d9f; }
.staff-summary strong { font-size: 20px; line-height: 1; }
.staff-intro-art { width: 100%; max-width: 260px; justify-self: center; text-align: center; }
.staff-station-label { display: inline-block; margin-top: 12px; color: #4a5d82; font-size: 12px; font-weight: 700; letter-spacing: 0.16em; }
.staff-status, .staff-empty { padding: 20px; margin: 0 0 24px; border: 1px solid #dee5f3; border-radius: 16px; color: #4a5d82; background: #fff; text-align: center; font-size: 14px; line-height: 1.8; }
.staff-status p { margin: 0; }
.staff-status button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; margin-top: 12px; padding: 8px 18px; border: 0; border-radius: 10px; color: #fff; background: #25397c; font: inherit; font-weight: 600; cursor: pointer; }
.staff-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 28px; }
.staff-card-slot { display: flex; min-width: 0; }
.staff-card { position: relative; z-index: 0; display: flex; flex-direction: column; width: 100%; min-width: 0; overflow: hidden; border: 1px solid #dee5f3; border-radius: 22px; background: #fff; box-shadow: 0 4px 16px rgb(37 57 124 / 4%); transition: transform 220ms ease, box-shadow 220ms ease, border-color 220ms ease; }
.staff-portrait { position: relative; display: block; flex-shrink: 0; margin: 0; aspect-ratio: 8 / 9; overflow: hidden; background: linear-gradient(135deg, #e3ebfa, #f8eee7); }
.staff-portrait img { width: 100%; height: 100%; object-fit: cover; object-position: center 25%; transition: transform 350ms ease; }
.staff-photo-fallback { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: #25397c; font-size: 4rem; font-weight: 700; }
.staff-portrait-shade { position: absolute; inset: 50% 0 0; pointer-events: none; background: linear-gradient(transparent, rgb(20 37 83 / 65%)); }
.staff-portrait-signature { position: absolute; inset-inline: 20px; bottom: 18px; display: flex; align-items: center; justify-content: space-between; gap: 16px; pointer-events: none; }
.staff-role-icon { display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; width: 50px; height: 50px; border: 1px solid rgb(255 255 255 / 80%); border-radius: 15px; color: #25397c; background: #fff; box-shadow: 0 4px 12px rgb(20 37 83 / 12%); }
.staff-soundwave { color: #ffb47b; opacity: 0.95; }
.staff-card-body { display: block; flex: 1; padding: 26px; border-top: 3px solid #f57e20; }
.staff-name { margin: 0; color: #25397c; font-size: 22px; line-height: 1.5; font-weight: 800; overflow-wrap: anywhere; }
.staff-name a { color: inherit; text-decoration: none; }
.staff-name a:hover { text-decoration: underline; text-underline-offset: 4px; }
.staff-card :is(a, button):focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 12px; }
.staff-position { margin: 8px 0 0; color: #1a4d9f; font-size: 15px; line-height: 1.7; font-weight: 600; overflow-wrap: anywhere; }
.staff-bio { margin: 18px 0 0; padding-top: 18px; border-top: 1px solid #e6ebf5; color: #4a5d82; font-size: 16px; line-height: 1.85; overflow-wrap: anywhere; }
@media (hover: hover) {
  .staff-card:hover { z-index: 1; border-color: #b7c6e3; box-shadow: 0 16px 32px rgb(37 57 124 / 10%); transform: translateY(-4px) scale(1.02); }
  .staff-card:hover .staff-portrait img { transform: scale(1.035); }
}
@media (hover: none) and (pointer: coarse) {
  .staff-card.is-scroll-active { z-index: 1; border-color: #b7c6e3; box-shadow: 0 16px 32px rgb(37 57 124 / 10%); transform: translateY(-4px) scale(1.02); }
  .staff-card.is-scroll-active .staff-portrait img { transform: scale(1.035); }
}
@media (max-width: 1100px) {
  .staff-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px; }
  .staff-intro { grid-template-columns: minmax(0, 1fr) 200px; gap: 24px; padding: 28px; }
}
@media (max-width: 767px) {
  .staff-section { padding-block: 40px; }
  .staff-container { padding-inline: 20px; }
  .staff-intro { grid-template-columns: minmax(0, 1fr); padding: 24px; gap: 24px; }
  .staff-intro-art { max-width: 220px; }
  .staff-grid { gap: 20px; }
  .staff-card-body { padding: 22px; }
}
@media (max-width: 639px) {
  .staff-grid { grid-template-columns: minmax(0, 1fr); }
  .staff-intro { padding: 22px; border-radius: 20px; }
}
@media (prefers-reduced-motion: reduce) {
  .staff-card, .staff-portrait img { transition: none; }
  .staff-card:hover, .staff-card:hover .staff-portrait img,
  .staff-card.is-scroll-active, .staff-card.is-scroll-active .staff-portrait img { transform: none; }
}
</style>
