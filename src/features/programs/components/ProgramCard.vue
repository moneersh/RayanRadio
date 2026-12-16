<template>
  <router-link
    :to="localizedPath(programPath(program), locale)"
    class="program-card"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <div
      class="program-image"
      :class="{ 'image-fallback': hasImageError || !imageUrl }"
    >
      <img
        v-if="!hasImageError && imageUrl"
        :src="imageUrl"
        :alt="localizedTitle"
        loading="lazy"
        decoding="async"
        width="640"
        height="640"
        @error="hasImageError = true"
      >
      <img
        v-else
        :src="logoUrl"
        alt="Rayan FM"
        class="fallback-logo"
        width="557"
        height="776"
        loading="lazy"
        decoding="async"
      >
    </div>
    <div class="program-copy">
      <span
        v-if="localizedCategory"
        class="program-category"
      >{{ localizedCategory }}</span>
      <component :is="headingLevel">
        {{ localizedTitle }}
      </component>
      <p
        v-if="localizedDescription"
        class="program-description"
      >
        {{ localizedDescription }}
      </p>
      <p
        v-if="localizedHost"
        class="program-host"
      >
        {{ t('programs.host') }} {{ localizedHost }}
      </p>
      <p
        v-if="localizedSchedule"
        class="program-schedule"
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.6"
          stroke-linecap="round"
          aria-hidden="true"
        ><rect
          x="3"
          y="5"
          width="18"
          height="16"
          rx="3"
        /><path d="M7 3v4m10-4v4M3 11h18" /></svg>
        <span>{{ localizedSchedule }}</span>
      </p>
      <dl
        v-if="localizedDuration || localizedFrequency"
        class="program-meta"
      >
        <div v-if="localizedDuration">
          <dt>{{ locale === 'ar' ? 'المدة' : 'Duration' }}</dt>
          <dd>{{ localizedDuration }}</dd>
        </div>
        <div v-if="localizedFrequency">
          <dt>{{ locale === 'ar' ? 'التكرار' : 'Frequency' }}</dt>
          <dd>{{ localizedFrequency }}</dd>
        </div>
      </dl>
      <ul
        v-if="localizedTags.length"
        class="program-tags"
        :aria-label="locale === 'ar' ? 'وسوم البرنامج' : 'Program hashtags'"
      >
        <li
          v-for="tag in localizedTags"
          :key="tag"
        >
          <bdi>{{ hashtag(tag) }}</bdi>
        </li>
      </ul>
      <span class="program-details">{{ t('programs.details') }}<svg
        class="details-arrow"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.7"
        aria-hidden="true"
      ><path d="M4 12h16m-6-6 6 6-6 6" /></svg></span>
    </div>
  </router-link>
</template>

<script setup lang="ts">
import { localizedPath, programPath } from "../../../seo/site";
import type { Program } from "../types/programs";
import { useI18n } from "vue-i18n";
import { computed, ref, watch } from "vue";
import { programImageUrl } from "../services/programsApi";
import logoUrl from "../../../assets/logos/logo.png";
import { articleMarkdownPlainText } from '../../../../shared/article-markdown.mjs';

const props = withDefaults(defineProps<{ program: Program; headingLevel?: 'h2' | 'h3' }>(), { headingLevel: 'h3' });
const { locale, t } = useI18n();
const hasImageError = ref(false);
const categories: Record<string, [string, string]> = {
  general: ['عام', 'General'], morning: ['صباحي', 'Morning'], interactive: ['تفاعلي', 'Interactive'],
  heritage: ['تراث', 'Heritage'], legal: ['قانوني', 'Legal'], lifestyle: ['منوعات', 'Lifestyle'],
};
const imageUrl = computed(() => programImageUrl(props.program.image));
const localizedTitle = computed(() => locale.value === "en" ? props.program.titleEn || props.program.title : props.program.title);
const localizedSchedule = computed(() => locale.value === "en" ? props.program.scheduleEn || props.program.schedule : props.program.schedule);
const localizedDescription = computed(() => articleMarkdownPlainText(locale.value === "en" ? props.program.descriptionEn || props.program.description : props.program.description));
const localizedHost = computed(() => locale.value === "en" ? props.program.hostEn || props.program.host : props.program.host);
const localizedCategory = computed(() => (locale.value === "en" ? props.program.categoryLabelEn || props.program.categoryLabel : props.program.categoryLabel) || categories[props.program.category]?.[locale.value === 'ar' ? 0 : 1] || props.program.category);
const localizedDuration = computed(() => locale.value === "en" ? props.program.durationEn || props.program.duration : props.program.duration);
const localizedFrequency = computed(() => locale.value === "en" ? props.program.frequencyEn || props.program.frequency : props.program.frequency);
const localizedTags = computed(() => (locale.value === "en" && props.program.tagsEn?.length ? props.program.tagsEn : props.program.tags)?.slice(0, 3) || []);
const hashtag = (tag: string) => `#${tag.trim().replace(/^#+/, '').replace(/\s+/g, '_')}`;
watch(() => [props.program.id, props.program.image], () => { hasImageError.value = false; });
</script>

<style scoped>
.program-card { display: flex; flex-direction: column; height: 100%; overflow: hidden; border: 1px solid #DEE5F3; border-radius: 20px; background: #fff; color: #25397C; text-decoration: none; box-shadow: 0 4px 18px rgb(37 57 124 / 5%); transition: border-color 180ms ease, box-shadow 180ms ease, transform 180ms ease; }
.program-card:hover { border-color: #bac9e5; box-shadow: 0 12px 28px rgb(37 57 124 / 12%); transform: translateY(-3px); }
.program-image { aspect-ratio: 1; background: #edf1fa; overflow: hidden; border-bottom: 1px solid #edf1fa; }
.program-image img { display: block; width: 100%; height: 100%; object-fit: contain; }
.image-fallback { display: flex; align-items: center; justify-content: center; background: #fff; }
.program-image .fallback-logo { width: 60%; height: 80%; object-fit: contain; }
.program-copy { display: flex; flex: 1; flex-direction: column; padding: 24px; }
.program-category { align-self: flex-start; max-width: 100%; margin-bottom: 12px; padding: 5px 10px; border-radius: 7px; background: #fff0e4; color: #a8480d; font-size: 12px; font-weight: 600; line-height: 1.6; overflow-wrap: anywhere; }
.program-copy :is(h2, h3) { font-size: 22px; font-weight: 800; line-height: 1.45; margin: 0 0 12px; overflow-wrap: anywhere; }
.program-description { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; color: #4a5d82; font-size: 14px; line-height: 1.8; margin: 0 0 14px; white-space: pre-line; overflow-wrap: anywhere; }
.program-host { color: #25397C; font-size: 13px; line-height: 1.7; margin: 0 0 12px; overflow-wrap: anywhere; }
.program-schedule { display: flex; align-items: flex-start; gap: 8px; color: #4a5d82; font-size: 13px; line-height: 1.8; margin: 0 0 16px; padding: 12px 14px; border-radius: 10px; background: #f5f7fc; overflow-wrap: anywhere; }
.program-schedule svg { flex-shrink: 0; margin-top: 3px; }
.program-meta { display: flex; flex-wrap: wrap; gap: 12px 24px; margin: 0 0 18px; padding: 14px 0; border-block: 1px solid #edf1fa; }
.program-meta > div { display: grid; gap: 3px; min-width: 0; }
.program-meta dt { color: #4a5d82; font-size: 11px; line-height: 1.6; }
.program-meta dd { margin: 0; color: #25397c; font-size: 12px; font-weight: 600; line-height: 1.7; overflow-wrap: anywhere; }
.program-tags { display: flex; flex-wrap: wrap; gap: 6px; padding: 0; margin: 0 0 20px; list-style: none; }
.program-tags li { max-width: 100%; padding: 4px 8px; border-radius: 6px; background: #f5f7fc; color: #4a5d82; font-size: 11px; line-height: 1.8; overflow-wrap: anywhere; }
.program-details { display: flex; align-items: center; justify-content: space-between; gap: 12px; min-height: 44px; border-top: 1px solid #edf1fa; padding-top: 16px; margin-top: auto; font-size: 13px; font-weight: 700; }
.details-arrow { color: #a8480d; flex-shrink: 0; }
[dir="rtl"] .details-arrow { transform: rotate(180deg); }
.program-card:focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; }
@media (max-width: 560px) { .program-copy { padding: 20px; } }
@media (prefers-reduced-motion: reduce) { .program-card { transition: none; } .program-card:hover { transform: none; } }
</style>
