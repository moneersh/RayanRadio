<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import programData from "../../data/programs.json";
import { localizedPath } from "../../seo/site";
import type { Program } from "../../types/content";

const { locale } = useI18n();
const programs = programData.filter(program => program.isActive);
const copy = computed(() => locale.value === "ar" ? {
  title: "اكتشف برامج إذاعة الريّان",
  description: "تعرّف إلى أصوات إذاعة الريّان 90.2 وموضوعات برامجها ومواعيد بثها، من الشعر النبطي والتراث إلى قضايا المجتمع.",
  note: "توضح صفحات البرامج محتواها ومواعيد بثها. ويشغّل زر «استمع مباشرة» البث الحالي للإذاعة.",
  topics: "وسوم إذاعة الريّان",
  hashtags: ["إذاعة الريان", "جبل البازلت", "شعر نبطي", "تراث شعبي", "السويداء"],
} : {
  title: "Explore our radio programs",
  description: "Meet the voices, topics, and broadcast schedules on Rayan FM 90.2, from Nabati poetry and heritage to community conversations.",
  note: "Program pages describe our radio shows and schedules. Listen Live plays the station’s current broadcast.",
  topics: "Rayan FM hashtags",
  hashtags: ["RayanFM", "BasaltMountain", "NabatiPoetry", "FolkHeritage", "AsSuwayda"],
});
const title = (program: Program) => locale.value === "en" ? program.titleEn || program.title : program.title;
const tags = (program: Program) => (locale.value === "en" ? program.tagsEn || program.tags : program.tags)?.slice(0, 3) || [];
const hashtag = (tag: string) => `#${tag.trim().replace(/\s+/g, "_")}`;
</script>

<template>
  <section
    id="station-programs"
    class="station-programs"
    aria-labelledby="station-programs-title"
  >
    <div class="station-programs-container container mx-auto">
      <div class="station-programs-heading">
        <span
          class="section-mark"
          aria-hidden="true"
        />
        <h2 id="station-programs-title">
          {{ copy.title }}
        </h2>
      </div>
      <p class="station-programs-description">
        {{ copy.description }}
      </p>
      <ul class="station-programs-grid">
        <li
          v-for="program in programs"
          :key="program.id"
        >
          <router-link
            :to="localizedPath(`/programs/${program.id}`, locale)"
            class="station-program-link"
          >
            <h3>{{ title(program) }}</h3>
            <span class="station-program-tags">
              <bdi
                v-for="tag in tags(program)"
                :key="tag"
              >{{ hashtag(tag) }}</bdi>
            </span>
            <span
              class="program-link-arrow"
              aria-hidden="true"
            >↗</span>
          </router-link>
        </li>
      </ul>
      <p class="station-programs-note">
        {{ copy.note }}
      </p>
      <div class="station-hashtags">
        <h3>{{ copy.topics }}</h3>
        <ul>
          <li
            v-for="tag in copy.hashtags"
            :key="tag"
          >
            <bdi>{{ hashtag(tag) }}</bdi>
          </li>
        </ul>
      </div>
    </div>
  </section>
</template>

<style scoped>
.station-programs { padding-block: 56px 64px; color: #25397c; background: #fff; border-top: 1px solid #dee5f3; }
.station-programs-container { padding-inline: 24px; }
.station-programs-heading { display: flex; align-items: center; gap: 12px; }
.section-mark { width: 4px; height: 28px; flex-shrink: 0; border-radius: 3px; background: #f57e20; }
.station-programs-heading h2 { margin: 0; font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; }
.station-programs-description { max-width: 75ch; margin: 14px 0 28px; color: #4a5d82; font-size: 15px; line-height: 1.9; }
.station-programs-grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 16px; margin: 0; padding: 0; list-style: none; }
.station-programs-grid > li { min-width: 0; }
.station-program-link { position: relative; display: flex; flex-direction: column; gap: 14px; height: 100%; padding: 24px; padding-inline-end: 40px; border: 1px solid #dee5f3; border-radius: 16px; color: inherit; background: #f5f7fc; text-decoration: none; overflow-wrap: anywhere; transition: border-color 180ms ease, background 180ms ease; }
.station-program-link:hover { border-color: #f57e20; background: #fff8f2; }
.station-program-link:focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; }
.station-program-link h3 { margin: 0; font-size: 17px; line-height: 1.6; font-weight: 700; }
.station-program-tags { display: flex; flex-wrap: wrap; gap: 4px 10px; color: #4a5d82; font-size: 12px; line-height: 1.8; }
.program-link-arrow { position: absolute; inset-block-start: 26px; inset-inline-end: 18px; color: #a8480d; font-size: 18px; line-height: 1.4; }
[dir="rtl"] .program-link-arrow { transform: scaleX(-1); }
.station-programs-note { margin: 20px 0 0; color: #4a5d82; font-size: 13px; line-height: 1.9; }
.station-hashtags { display: flex; flex-wrap: wrap; align-items: baseline; gap: 12px 20px; margin-top: 28px; padding-top: 24px; border-top: 1px solid #dee5f3; }
.station-hashtags h3 { margin: 0; font-size: 13px; font-weight: 700; line-height: 1.8; }
.station-hashtags ul { display: flex; flex-wrap: wrap; gap: 8px 16px; margin: 0; padding: 0; list-style: none; }
.station-hashtags li { color: #4a5d82; font-size: 13px; line-height: 1.8; overflow-wrap: anywhere; }
@media (max-width: 1023px) { .station-programs-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 767px) {
  .station-programs { padding-block: 36px 40px; }
  .station-programs-container { padding-inline: 20px; }
  .station-program-link { padding-block: 20px; padding-inline-start: 20px; }
}
@media (max-width: 479px) { .station-programs-grid { grid-template-columns: minmax(0, 1fr); gap: 12px; } }
@media (prefers-reduced-motion: reduce) { .station-program-link { transition: none; } }
</style>
