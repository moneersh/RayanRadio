<template>
  <section
    class="program-detail"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <div class="detail-container container mx-auto">
      <router-link
        :to="localizedPath('/programs#station-programs', locale)"
        class="back-link"
      >
        <svg
          class="back-arrow"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          aria-hidden="true"
        ><path d="M20 12H4m6-6-6 6 6 6" /></svg>
        {{ locale === 'ar' ? 'العودة إلى البرامج' : 'Back to Programs' }}
      </router-link>

      <div class="detail-layout">
        <aside class="artwork-panel">
          <div
            class="program-artwork"
            :class="{ 'artwork-fallback': hasImageError || !artworkUrl }"
          >
            <img
              v-if="!hasImageError && artworkUrl"
              :src="artworkUrl"
              :alt="localizedTitle"
              width="800"
              height="800"
              fetchpriority="high"
              decoding="async"
              @error="hasImageError = true"
            >
            <img
              v-else
              :src="logoUrl"
              alt="Rayan FM"
              class="fallback-logo"
              width="557"
              height="776"
              fetchpriority="high"
              decoding="async"
            >
          </div>
          <div class="program-facts">
            <p class="program-facts-title">
              {{ locale === 'ar' ? 'معلومات البرنامج' : 'Program Info' }}
            </p>
            <dl>
              <div><dt>{{ locale === 'ar' ? 'الفئة' : 'Category' }}</dt><dd>{{ localizedCategory }}</dd></div>
              <div v-if="program.duration">
                <dt>{{ locale === 'ar' ? 'المدة' : 'Duration' }}</dt><dd>{{ localizedDuration }}</dd>
              </div>
              <div v-if="program.frequency">
                <dt>{{ locale === 'ar' ? 'التكرار' : 'Frequency' }}</dt><dd>{{ localizedFrequency }}</dd>
              </div>
            </dl>
          </div>
        </aside>

        <div class="detail-content">
          <span class="program-category">{{ localizedCategory }}</span>
          <h1>{{ localizedTitle }}</h1>
          <p
            v-if="localizedHost"
            class="program-host"
          >
            {{ t('programs.host') }} <strong>{{ localizedHost }}</strong>
          </p>
          <div class="program-detail-actions">
            <SmartShare
              :id="program.id"
              type="program"
              :title="localizedTitle"
              :description="shareDescription"
              :image="shareImage"
              :url="shareUrl"
            />
          </div>
          <div
            v-if="localizedSchedule"
            class="schedule-panel"
          >
            <span
              class="schedule-icon"
              aria-hidden="true"
            >
              <svg
                width="23"
                height="23"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
              ><rect
                x="3"
                y="5"
                width="18"
                height="16"
                rx="3"
              /><path d="M7 3v4m10-4v4M3 11h18" /></svg>
            </span>
            <div><h2>{{ t('programs.schedule') }}</h2><p>{{ localizedSchedule }}</p></div>
          </div>

          <article
            v-if="localizedDescription"
            class="description-panel"
          >
            <h2>{{ locale === 'ar' ? 'عن البرنامج' : 'About the Program' }}</h2>
            <MarkdownContent
              class="program-description-content"
              :content="localizedDescription || ''"
              :heading-level="3"
            />
          </article>

          <div
            v-if="localizedTags.length"
            class="program-tags"
          >
            <h2>{{ locale === 'ar' ? 'وسوم البرنامج' : 'Program hashtags' }}</h2>
            <ul>
              <li
                v-for="tag in localizedTags"
                :key="tag"
              >
                <bdi>{{ hashtag(tag) }}</bdi>
              </li>
            </ul>
          </div>

          <div class="listen-panel">
            <span
              class="listen-frequency"
              dir="ltr"
            >FM 90.2</span>
            <button
              type="button"
              class="listen-button"
              :aria-pressed="radioActive"
              @click="playLive"
            >
              <span
                v-if="radioConnecting"
                class="loading loading-spinner loading-xs"
                aria-hidden="true"
              />
              <svg
                v-else
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              ><path :d="radioIcon" /></svg>
              {{ radioActionLabel }}
            </button>
          </div>
          <p
            v-if="playError"
            class="play-error"
            role="alert"
          >
            {{ t('player.error') }}
          </p>
        </div>
      </div>
      <ProgramEpisodes
        v-if="program.playlistId"
        :key="program.id"
        :playlist-id="program.playlistId"
      />
    </div>
  </section>
</template>

<script setup lang="ts">
import { localizedPath, programPath, SITE_PREVIEW_IMAGE, SITE_URL } from "../../../seo/site";
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import type { Program } from "../types/programs";
import { useRadioToggle } from "../../radio/composables/useRadioToggle";
import { programImageUrl } from "../services/programsApi";
import logoUrl from "../../../assets/logos/logo.png";
import ProgramEpisodes from "./ProgramEpisodes.vue";
import MarkdownContent from "../../../components/common/MarkdownContent.vue";
import SmartShare from "../../sharing/components/SmartShare.vue";
import { articleMarkdownPlainText } from "../../../../shared/article-markdown.mjs";

const props = defineProps<{ program: Program }>();
const { locale, t } = useI18n();
const { radioActive, radioConnecting, radioActionLabel, radioIcon, toggleRadioPlayback } = useRadioToggle(() => t('hero.listenLive'));
const hasImageError = ref(false);
const playError = ref(false);
const artworkUrl = computed(() => programImageUrl(props.program.image));
const localizedTitle = computed(() => locale.value === "en" ? props.program.titleEn || props.program.title : props.program.title);
const localizedDescription = computed(() => locale.value === "en" ? props.program.descriptionEn || props.program.description : props.program.description);
const shareUrl = computed(() => `${SITE_URL}${localizedPath(programPath(props.program), locale.value)}`);
const shareImage = computed(() => {
  const image = artworkUrl.value;
  if (!image) return SITE_PREVIEW_IMAGE;
  return /^https?:\/\//i.test(image) ? image : `${SITE_URL}${image.startsWith('/') ? '' : '/'}${image}`;
});
const shareDescription = computed(() => articleMarkdownPlainText(localizedDescription.value || '') || t('share.programFallbackDescription'));
const localizedSchedule = computed(() => locale.value === "en" ? props.program.scheduleEn || props.program.schedule : props.program.schedule);
const localizedHost = computed(() => locale.value === "en" ? props.program.hostEn || props.program.host : props.program.host);
const localizedTags = computed(() => (locale.value === "en" ? props.program.tagsEn?.length ? props.program.tagsEn : props.program.tags : props.program.tags) || []);
const hashtag = (tag: string) => `#${tag.trim().replace(/\s+/g, "_")}`;
const categories: Record<string, [string, string]> = {
  general: ["عام", "General"],
  morning: ["صباحي", "Morning"], interactive: ["تفاعلي", "Interactive"],
  heritage: ["تراث", "Heritage"], legal: ["قانوني", "Legal"], lifestyle: ["منوعات", "Lifestyle"],
};
const localizedCategory = computed(() => (locale.value === "en" ? props.program.categoryLabelEn || props.program.categoryLabel : props.program.categoryLabel) || categories[props.program.category]?.[locale.value === "ar" ? 0 : 1] || props.program.category);
const durations: Record<string, string> = { "3 ساعات": "3 hours", "ساعة واحدة": "1 hour", "فقرة قصيرة": "Short segment", "فقرة": "Segment" };
const frequencies: Record<string, string> = { "يومياً": "Daily", "أسبوعياً": "Weekly" };
const localizedDuration = computed(() => locale.value === "en" ? props.program.durationEn || durations[props.program.duration || ""] || props.program.duration : props.program.duration);
const localizedFrequency = computed(() => locale.value === "en" ? props.program.frequencyEn || frequencies[props.program.frequency || ""] || props.program.frequency : props.program.frequency);
watch(() => [props.program.id, props.program.image], () => { hasImageError.value = false; playError.value = false; });
const playLive = async () => {
  playError.value = false;
  try { await toggleRadioPlayback(); }
  catch { playError.value = true; }
};
</script>

<style scoped>
.program-detail { padding-block: 32px 64px; background: #F5F7FC; color: #25397C; }
.detail-container { padding-inline: 24px; }
.back-link { display: inline-flex; align-items: center; gap: 10px; min-height: 44px; margin-bottom: 28px; color: #25397C; text-decoration: none; font-size: 14px; font-weight: 600; }
.back-link:hover { text-decoration: underline; text-underline-offset: 5px; }
[dir="rtl"] .back-arrow { transform: rotate(180deg); }
.detail-layout { display: grid; grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.5fr); gap: 48px; align-items: start; }
.artwork-panel { position: sticky; top: 116px; overflow: hidden; border: 1px solid #DEE5F3; border-radius: 20px; background: #fff; }
.program-artwork { aspect-ratio: 1; background: #edf1fa; }
.program-artwork img { width: 100%; height: 100%; object-fit: cover; }
.artwork-fallback { display: flex; align-items: center; justify-content: center; background: #fff; }
.program-artwork .fallback-logo { width: 60%; height: 80%; object-fit: contain; }
.program-facts { padding: 24px; border-top: 1px solid #DEE5F3; }
.program-facts-title { font-size: 17px; font-weight: 700; margin: 0 0 18px; }
.program-facts dl { display: grid; gap: 14px; margin: 0; }
.program-facts dl > div { display: flex; align-items: baseline; justify-content: space-between; gap: 16px; }
.program-facts dt { font-size: 13px; color: #4a5d82; }
.program-facts dd { font-size: 14px; font-weight: 600; margin: 0; }
.program-category { display: inline-flex; padding: 6px 12px; border-radius: 8px; background: #fff0e4; color: #a8480d; font-size: 12px; font-weight: 600; margin-bottom: 14px; }
.detail-content h1 { font-size: clamp(30px, 4vw, 46px); font-weight: 800; line-height: 1.45; margin: 0 0 14px; }
.program-host { font-size: 14px; color: #4a5d82; line-height: 1.8; margin: 0 0 24px; }
.program-host strong { font-weight: 600; color: #25397C; }
.program-detail-actions { display: flex; flex-wrap: wrap; gap: 12px; margin: 0 0 22px; }
.schedule-panel { display: flex; align-items: flex-start; gap: 16px; padding: 24px; background: #fff; border: 1px solid #DEE5F3; border-radius: 16px; margin-bottom: 24px; }
.schedule-icon { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 44px; height: 44px; background: #edf1fa; border-radius: 12px; }
.schedule-panel h2 { margin: 0 0 6px; font-size: 12px; font-weight: 600; color: #4a5d82; }
.schedule-panel p { margin: 0; font-size: 16px; font-weight: 600; line-height: 1.8; }
.description-panel { padding: 28px; border: 1px solid #DEE5F3; border-radius: 16px; background: #fff; margin-bottom: 24px; }
.description-panel h2, .program-tags h2 { font-size: 20px; font-weight: 700; line-height: 1.5; margin: 0 0 14px; }
.description-panel p { color: #4a5d82; font-size: 16px; line-height: 2; margin: 0; }
.description-panel .program-description-content { color: #4a5d82; font-size: 16px; line-height: 2; }
.program-tags { margin-bottom: 28px; }
.program-tags h2 { font-size: 15px; }
.program-tags ul { display: flex; flex-wrap: wrap; gap: 8px; padding: 0; margin: 0; list-style: none; }
.program-tags li { max-width: 100%; padding: 7px 12px; border: 1px solid #DEE5F3; border-radius: 8px; background: #fff; color: #4a5d82; font-size: 12px; line-height: 1.6; overflow-wrap: anywhere; }
.listen-panel { display: flex; align-items: center; justify-content: space-between; gap: 20px; padding: 20px 24px; background: #25397C; border-radius: 16px; }
.listen-frequency { color: #e0e8f7; font: 600 13px/1.5 "Inter", sans-serif; letter-spacing: 0.1em; }
.listen-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 12px 20px; border: 0; border-radius: 12px; color: #172656; background: #F57E20; font-size: 14px; font-weight: 700; cursor: pointer; transition: background 180ms ease; }
.listen-button:hover { background: #ffa356; }
.play-error { color: #b42323; font-size: 14px; margin-top: 12px; }
.program-detail :is(a, button):focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 10px; }
@media (max-width: 1023px) { .detail-layout { gap: 28px; } }
@media (max-width: 767px) {
  .program-detail { padding-block: 20px 40px; }
  .detail-container { padding-inline: 20px; }
  .detail-layout { grid-template-columns: minmax(0, 1fr); }
  .artwork-panel { position: static; }
  .program-artwork { aspect-ratio: 4 / 3; }
  .description-panel, .schedule-panel { padding: 22px; }
  .listen-panel { padding: 20px; }
}
@media (max-width: 380px) { .listen-panel { flex-direction: column; align-items: stretch; } }
@media (prefers-reduced-motion: reduce) { .program-detail * { transition: none !important; } }
</style>
