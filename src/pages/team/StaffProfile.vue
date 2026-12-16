<template>
  <section
    v-if="member"
    class="staff-profile"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <div class="staff-profile-container container mx-auto">
      <router-link
        :to="teamDirectoryPath(locale)"
        :class="[backButtonClass, 'mb-6']"
      >
        <span
          class="staff-profile-back-arrow"
          aria-hidden="true"
        >←</span>
        {{ locale === 'ar' ? 'العودة إلى الفريق' : 'Back to the team' }}
      </router-link>
      <article class="staff-profile-layout">
        <figure class="staff-profile-portrait">
          <img
            v-if="picture && !imageFailed"
            class="staff-profile-photo"
            :src="picture"
            :alt="name"
            width="640"
            height="720"
            fetchpriority="high"
            decoding="async"
            @error="imageFailed = true"
          >
          <span
            v-else
            class="staff-profile-initials"
            aria-hidden="true"
          >{{ initials }}</span>
        </figure>
        <div class="staff-profile-content">
          <p
            class="staff-profile-eyebrow"
            dir="ltr"
          >
            RAYAN FM · 90.2
          </p>
          <h1
            class="staff-profile-name"
            dir="auto"
          >
            {{ name }}
          </h1>
          <p
            class="staff-profile-position"
            dir="auto"
          >
            {{ position }}
          </p>
          <section
            v-if="biography"
            class="staff-profile-biography"
            aria-labelledby="staff-profile-bio-title"
          >
            <h2 id="staff-profile-bio-title">
              {{ locale === 'ar' ? `عن ${name}` : `About ${name}` }}
            </h2>
            <MarkdownContent
              class="staff-profile-bio"
              :content="biography"
              :heading-level="3"
            />
          </section>
          <StaffSocialLinks
            class="staff-profile-social"
            :name="name"
            :links="member.socialLinks"
          />
          <div class="staff-profile-actions">
            <SmartShare
              :id="member.id"
              type="team"
              :title="name"
              :description="shareDescription"
              :image="shareImage"
              :url="shareUrl"
            />
          </div>
        </div>
      </article>
    </div>
  </section>
  <section
    v-else-if="staffStore.error || staffStore.loading || !staffStore.staffData"
    class="staff-profile staff-profile-state"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <div
      v-if="staffStore.error && !staffStore.loading"
      role="alert"
    >
      <h1>{{ locale === 'ar' ? 'معلومات الفريق غير متاحة مؤقتاً' : 'Team information is temporarily unavailable' }}</h1>
      <p>{{ locale === 'ar' ? 'تعذر تحميل الملف التعريفي. يرجى المحاولة بعد قليل.' : 'We could not load this profile. Please try again shortly.' }}</p>
      <button
        type="button"
        @click="loadProfile"
      >
        {{ locale === 'ar' ? 'إعادة المحاولة' : 'Try again' }}
      </button>
    </div>
    <div
      v-else
      role="status"
    >
      <h1>{{ locale === 'ar' ? 'الملف التعريفي' : 'Team profile' }}</h1>
      <p>{{ locale === 'ar' ? 'جارٍ تحميل معلومات الفريق…' : 'Loading team information…' }}</p>
    </div>
    <router-link
      :to="teamDirectoryPath(locale)"
      :class="backButtonClass"
    >
      <span
        class="staff-profile-back-arrow"
        aria-hidden="true"
      >←</span>
      {{ locale === 'ar' ? 'العودة إلى الفريق' : 'Back to the team' }}
    </router-link>
  </section>
  <NotFound v-else />
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useStaffStore } from '../../features/staff/stores/useStaffStore';
import { staffImageUrl } from '../../features/staff/services/staffApi';
import { teamDirectoryPath } from '../../../shared/team-directory.mjs';
import { useSeo } from '../../composables/useSeo';
import { staffProfileBio, staffProfileImage, staffProfileMatches, staffProfileName, staffProfilePath, staffProfilePosition } from '../../../shared/staff-profile.mjs';
import { articleMarkdownPlainText } from '../../../shared/article-markdown.mjs';
import { SITE_PREVIEW_IMAGE, SITE_URL } from '../../seo/site';
import MarkdownContent from '../../components/common/MarkdownContent.vue';
import StaffSocialLinks from '../../features/staff/components/StaffSocialLinks.vue';
import SmartShare from '../../features/sharing/components/SmartShare.vue';
import NotFound from '../not-found/main.vue';

const route = useRoute();
const router = useRouter();
const { locale } = useI18n();
const staffStore = useStaffStore();
// Same button look as the Home page "View all" action: filled brand blue, 48px tall, 12px radius.
const backButtonClass = 'staff-profile-back inline-flex items-center justify-center gap-2.5 min-h-[48px] rounded-xl border border-transparent bg-rayan-blue px-[22px] py-3 text-sm font-bold text-white no-underline transition-colors hover:bg-rayan-royal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange';
const member = computed(() => staffStore.teamMembers.find(item => staffProfileMatches(item, String(route.params.id))) || null);
const name = computed(() => member.value ? staffProfileName(member.value, locale.value) : '');
const position = computed(() => member.value ? staffProfilePosition(member.value, locale.value) : '');
const biography = computed(() => member.value ? staffProfileBio(member.value, locale.value) : '');
const picture = computed(() => member.value ? staffImageUrl(member.value.image) : '');
const shareUrl = computed(() => member.value ? `${SITE_URL}${staffProfilePath(member.value, locale.value)}` : '');
const shareImage = computed(() => member.value ? staffProfileImage(member.value) || SITE_PREVIEW_IMAGE : SITE_PREVIEW_IMAGE);
const shareDescription = computed(() => articleMarkdownPlainText(biography.value) || position.value);
const initials = computed(() => name.value.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join(''));
const imageFailed = ref(false);
const controller = new AbortController();
let mounted = false;
let requested = false;

useSeo();
watch([member, () => locale.value, () => route.path], ([profile]) => {
  if (!profile) return;
  const canonical = staffProfilePath(profile, locale.value);
  if (canonical !== route.path) void router.replace({ path: canonical, query: route.query, hash: route.hash });
}, { flush: 'post', immediate: true });
watch(() => [member.value?.id, member.value?.image], () => { imageFailed.value = false; });
const loadProfile = () => {
  if (staffStore.loading) return;
  requested = true;
  void staffStore.fetchStaffData(controller.signal);
};
// About can still be aborting its request during navigation. Start this page's
// request when that shared in-flight request settles, rather than showing 404.
watch(() => staffStore.loading, loading => { if (mounted && !loading && !requested) loadProfile(); });
onMounted(() => { mounted = true; loadProfile(); });
onBeforeUnmount(() => { mounted = false; controller.abort(); });
</script>

<style scoped>
.staff-profile { min-height: 60vh; padding-block: 28px 64px; color: #25397c; background: #f5f7fc; }
.staff-profile-container { max-width: 1240px; padding-inline: 24px; }
.staff-profile-back-arrow { display: inline-block; }
[dir="rtl"] .staff-profile-back-arrow { transform: scaleX(-1); }
@media (prefers-reduced-motion: reduce) { .staff-profile-back { transition: none; } }
.staff-profile-layout { display: grid; grid-template-columns: minmax(0, .8fr) minmax(0, 1.4fr); align-items: start; gap: 40px; }
.staff-profile-portrait { margin: 0; overflow: hidden; aspect-ratio: 8 / 9; border: 1px solid #dee5f3; border-radius: 22px; background: linear-gradient(135deg, #e3ebfa, #f8eee7); }
.staff-profile-photo { display: block; width: 100%; height: 100%; object-fit: cover; object-position: center 25%; }
.staff-profile-initials { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: #25397c; font-size: clamp(64px, 8vw, 120px); font-weight: 800; }
.staff-profile-content { min-width: 0; padding: 32px; border: 1px solid #dee5f3; border-top: 3px solid #f57e20; border-radius: 20px; background: #fff; }
.staff-profile-eyebrow { display: inline-block; margin: 0 0 16px; color: #a8480d; font-size: 12px; font-weight: 700; letter-spacing: .1em; }
.staff-profile-name { margin: 0; font-size: clamp(30px, 4vw, 44px); font-weight: 800; line-height: 1.5; overflow-wrap: anywhere; }
.staff-profile-position { margin: 12px 0 0; color: #1a4d9f; font-size: 18px; font-weight: 600; line-height: 1.8; overflow-wrap: anywhere; }
.staff-profile-biography { margin-top: 28px; padding-top: 24px; border-top: 1px solid #e6ebf5; }
.staff-profile-biography h2 { margin: 0 0 16px; font-size: 20px; font-weight: 700; line-height: 1.6; overflow-wrap: anywhere; }
.staff-profile-bio { color: #4a5d82; font-size: 16px; line-height: 2; overflow-wrap: anywhere; }
.staff-profile-social { margin-top: 24px; }
.staff-profile-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 20px; }
.staff-profile-state { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 20px; padding-inline: 24px; text-align: center; }
.staff-profile-state h1 { margin: 0 0 12px; font-size: 28px; font-weight: 800; }
.staff-profile-state p { margin: 0 0 20px; color: #4a5d82; line-height: 1.8; }
.staff-profile-state button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 20px; border-radius: 10px; font-size: 14px; font-weight: 600; }
.staff-profile-state button { border: 0; color: #fff; background: #25397c; cursor: pointer; }
.staff-profile :is(a, button):focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 8px; }
@media (max-width: 900px) { .staff-profile-layout { gap: 24px; grid-template-columns: minmax(0, .8fr) minmax(0, 1.2fr); } .staff-profile-content { padding: 24px; } }
@media (max-width: 639px) { .staff-profile { padding-block: 20px 40px; } .staff-profile-container { padding-inline: 20px; } .staff-profile-layout { grid-template-columns: minmax(0, 1fr); } .staff-profile-portrait { max-width: 420px; width: 100%; justify-self: center; } .staff-profile-content { padding: 22px; } .staff-profile-position { font-size: 16px; } }
</style>
