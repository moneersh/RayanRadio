<template>
  <router-link
    :to="localizedPath(programPath(program), locale)"
    class="program-card"
  >
    <div
      class="program-image"
      :class="{ 'image-fallback': hasImageError }"
    >
      <img
        v-if="!hasImageError && programImageUrl(program.image)"
        :src="programImageUrl(program.image)"
        :alt="localizedTitle"
        loading="lazy"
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
        loading="lazy"
        decoding="async"
      >
    </div>
    <div class="program-copy">
      <h3>{{ localizedTitle }}</h3>
      <p class="program-description">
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
import { localizedPath, programPath } from "../../seo/site";
import type { Program } from "../../types/content";
import { useI18n } from "vue-i18n";
import { computed, ref } from "vue";
import { programImageUrl } from "../../utils/programsApi";
import logoUrl from "../../assets/logos/logo.png";

const props = defineProps<{ program: Program }>();
const { locale, t } = useI18n();
const hasImageError = ref(false);
const localizedTitle = computed(() => locale.value === "en" ? props.program.titleEn || props.program.title : props.program.title);
const localizedSchedule = computed(() => locale.value === "en" ? props.program.scheduleEn || props.program.schedule : props.program.schedule);
const localizedDescription = computed(() => locale.value === "en" ? props.program.descriptionEn || props.program.description : props.program.description);
const localizedHost = computed(() => locale.value === "en" ? props.program.hostEn || props.program.host : props.program.host);
</script>

<style scoped>
.program-card { display: flex; flex-direction: column; overflow: hidden; border: 1px solid #DEE5F3; border-radius: 18px; background: #fff; color: #25397C; text-decoration: none; transition: border-color 180ms ease, box-shadow 180ms ease; }
.program-card:hover { border-color: #bac9e5; box-shadow: 0 8px 24px rgb(37 57 124 / 9%); }
.program-image { aspect-ratio: 4 / 3; background: #edf1fa; overflow: hidden; }
.program-image img { width: 100%; height: 100%; object-fit: cover; }
.image-fallback { display: flex; align-items: center; justify-content: center; background: #fff; }
.program-image .fallback-logo { width: 60%; height: 80%; object-fit: contain; }
.program-copy { display: flex; flex: 1; flex-direction: column; padding: 24px; }
.program-copy h3 { font-size: 21px; font-weight: 700; line-height: 1.6; margin: 0 0 12px; }
.program-description { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden; color: #4a5d82; font-size: 14px; line-height: 1.9; margin: 0 0 14px; }
.program-host { color: #25397C; font-size: 12px; line-height: 1.8; margin: 0 0 12px; }
.program-schedule { display: flex; align-items: flex-start; gap: 8px; color: #4a5d82; font-size: 13px; line-height: 1.8; margin: 0 0 20px; }
.program-schedule svg { flex-shrink: 0; margin-top: 3px; }
.program-details { display: flex; align-items: center; justify-content: space-between; gap: 12px; border-top: 1px solid #edf1fa; padding-top: 16px; margin-top: auto; font-size: 13px; font-weight: 600; }
.details-arrow { color: #a8480d; flex-shrink: 0; }
[dir="rtl"] .details-arrow { transform: rotate(180deg); }
.program-card:focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; }
@media (prefers-reduced-motion: reduce) { .program-card { transition: none; } }
</style>
