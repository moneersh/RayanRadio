<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useI18n } from "vue-i18n";
import { useProgramsStore } from "../stores/useProgramsStore";
import ProgramCard from "./ProgramCard.vue";
import MarkdownContent from "../../../components/common/MarkdownContent.vue";
import SmartShare from "../../sharing/components/SmartShare.vue";
import { localizedPath, programPath, SITE_PREVIEW_IMAGE, SITE_URL } from "../../../seo/site";
import { programImageUrl } from "../services/programsApi";
import { articleMarkdownPlainText } from "../../../../shared/article-markdown.mjs";
import type { Program } from "../types/programs";

const { locale, t } = useI18n();
const props = defineProps<{ pageHeader?: boolean; hasPageHero?: boolean; hidePageShare?: boolean }>();
const primaryHeading = computed(() => props.pageHeader && !props.hasPageHero);
const store = useProgramsStore();
const programs = computed(() => store.featuredPrograms);
const copy = computed(() => {
  const page = store.page;
  if (!page) return null;
  return locale.value === 'en' ? {
    title: page.titleEn || page.title,
    description: page.descriptionEn || page.description,
    note: page.noteEn || page.note,
  } : page;
});
const pageShareTitle = computed(() => copy.value?.title || t('share.programsTitle'));
const pageShareDescription = computed(() => articleMarkdownPlainText(copy.value?.description || '') || t('share.programsDescription'));
const programShareUrl = (program: Program) => `${SITE_URL}${localizedPath(programPath(program), locale.value)}`;
const programShareTitle = (program: Program) => locale.value === 'en' ? program.titleEn || program.title : program.title;
const programShareDescription = (program: Program) => articleMarkdownPlainText(locale.value === 'en' ? program.descriptionEn || program.description : program.description) || t('share.programFallbackDescription');
const programShareImage = (program: Program) => {
  const image = programImageUrl(program.image);
  if (!image) return SITE_PREVIEW_IMAGE;
  return /^https?:\/\//i.test(image) ? image : `${SITE_URL}${image.startsWith('/') ? '' : '/'}${image}`;
};
onMounted(() => { if (!store.loaded && !store.loading) void store.fetchPrograms(); });
</script>

<template>
  <section
    id="station-programs"
    class="station-programs"
    :class="{ 'station-programs-page': pageHeader }"
    :aria-labelledby="copy?.title || pageHeader ? 'station-programs-title' : undefined"
  >
    <div class="station-programs-container container mx-auto">
      <p
        v-if="primaryHeading"
        class="station-programs-eyebrow"
        dir="ltr"
      >
        RAYAN FM · 90.2
      </p>
      <div
        v-if="copy?.title || pageHeader"
        class="station-programs-heading"
      >
        <span
          class="section-mark"
          aria-hidden="true"
        />
        <component
          :is="primaryHeading ? 'h1' : 'h2'"
          id="station-programs-title"
        >
          {{ copy?.title || t('programs.title') }}
        </component>
      </div>
      <MarkdownContent
        v-if="copy?.description"
        :content="copy.description"
        :heading-level="primaryHeading ? 2 : 3"
        class="station-programs-description"
      />
      <div
        v-if="pageHeader && !hidePageShare"
        class="station-programs-page-share"
      >
        <SmartShare
          id="programs"
          type="page"
          :title="pageShareTitle"
          :description="pageShareDescription"
          :image="SITE_PREVIEW_IMAGE"
          :url="`${SITE_URL}${localizedPath('/programs', locale)}`"
        />
      </div>
      <p
        v-if="store.loading"
        role="status"
      >
        {{ t('common.loading') }}
      </p>
      <div
        v-else-if="store.error"
        role="alert"
        class="station-programs-message"
      >
        <p>{{ locale === 'ar' ? 'تعذر تحميل البرامج.' : 'Programs could not be loaded.' }}</p>
        <button
          type="button"
          @click="store.fetchPrograms()"
        >
          {{ locale === 'ar' ? 'إعادة المحاولة' : 'Try again' }}
        </button>
      </div>
      <p v-else-if="store.loaded && !programs.length">
        {{ t('common.noData') }}
      </p>
      <ul class="station-programs-grid">
        <li
          v-for="program in programs"
          :key="program.id"
          class="station-program-item"
        >
          <ProgramCard
            :program="program"
            :heading-level="primaryHeading ? 'h2' : 'h3'"
            class="station-program-link"
          />
          <SmartShare
            :id="program.id"
            class="station-program-share"
            type="program"
            :title="programShareTitle(program)"
            :description="programShareDescription(program)"
            :image="programShareImage(program)"
            :url="programShareUrl(program)"
            variant="floating"
          />
        </li>
      </ul>
      <MarkdownContent
        v-if="copy?.note"
        :content="copy.note"
        :heading-level="primaryHeading ? 2 : 3"
        class="station-programs-note"
      />
    </div>
  </section>
</template>

<style scoped>
.station-programs { padding-block: 48px 56px; color: #25397c; background: #fff; border-top: 1px solid #dee5f3; }
.station-programs-page { border-top: 0; }
.station-programs-container { max-width: 1280px; padding-inline: 24px; }
.station-programs-eyebrow { margin: 0 0 14px; color: #a8480d; font: 700 12px/1.5 'Inter', sans-serif; letter-spacing: .12em; text-align: start; }
[dir='rtl'] .station-programs-eyebrow { text-align: right; }
.station-programs-heading { display: flex; align-items: center; gap: 12px; }
.section-mark { width: 4px; height: 32px; flex-shrink: 0; border-radius: 3px; background: #f57e20; }
.station-programs-heading :is(h1, h2) { margin: 0; font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; }
.station-programs-heading h1 { font-size: clamp(30px, 4vw, 42px); line-height: 1.35; }
.station-programs-description { max-width: 75ch; margin: 16px 0 32px; color: #4a5d82; font-size: 16px; line-height: 1.8; }
.station-programs-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; margin: 0; padding: 0; list-style: none; }
.station-programs-grid > li { min-width: 0; }
.station-program-item { position: relative; }
.station-program-share { position: absolute; z-index: 2; inset-block-start: 12px; inset-inline-end: 12px; }
.station-programs-page-share { margin: -12px 0 24px; }
.station-program-link { height: 100%; }
.station-programs-note { margin: 20px 0 0; color: #4a5d82; font-size: 13px; line-height: 1.9; }
.station-programs-message { margin-block: 20px; color: #4a5d82; }
.station-programs-message button { min-height: 44px; margin-top: 12px; padding: 8px 18px; border: 1px solid #25397c; border-radius: 8px; color: #25397c; background: #fff; cursor: pointer; }
.station-programs-message button:focus-visible { outline: 2px solid #f57e20; outline-offset: 3px; }
@media (max-width: 1023px) { .station-programs-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 767px) {
  .station-programs { padding-block: 36px 40px; }
  .station-programs-container { padding-inline: 20px; }
}
@media (max-width: 639px) { .station-programs-grid { grid-template-columns: minmax(0, 1fr); gap: 20px; } }
</style>
