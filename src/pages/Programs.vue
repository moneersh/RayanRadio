<template>
  <div
    class="programs-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <section
      class="programs-hero"
      :style="{ backgroundImage: `url('${currentBackground}')` }"
    >
      <div
        class="hero-shade"
        aria-hidden="true"
      />
      <div class="programs-container container mx-auto">
        <span
          class="hero-eyebrow"
          dir="ltr"
        >RAYAN FM · 90.2</span>
        <h1>{{ t('programs.title') }}</h1>
        <p>{{ t('programs.subtitle') }}</p>
        <div class="hero-actions">
          <a
            href="#programs"
            class="programs-button button-orange"
          >{{ t('youtube.browseVideos') }}</a>
          <button
            type="button"
            class="programs-button button-glass"
            @click="playLive"
          >
            <svg
              width="19"
              height="19"
              viewBox="0 0 24 24"
              fill="currentColor"
              aria-hidden="true"
            ><path d="M8 5v14l11-7z" /></svg>
            {{ t('hero.listenLive') }}
          </button>
        </div>
      </div>
    </section>

    <section
      id="programs"
      class="programs-section"
      aria-labelledby="programs-title"
    >
      <div class="programs-container container mx-auto">
        <div class="catalog-heading">
          <div class="section-heading">
            <span
              class="section-mark"
              aria-hidden="true"
            />
            <h2 id="programs-title">
              {{ t('youtube.libraryTitle') }}
            </h2>
          </div>
          <a
            :href="YOUTUBE_CHANNEL_URL"
            target="_blank"
            rel="noopener"
            class="channel-link"
          ><span>{{ t('youtube.channelAttribution') }}</span><bdi dir="ltr">@RayanFMRadio</bdi><span aria-hidden="true">↗</span></a>
        </div>

        <div class="youtube-disclosure">
          <p>{{ t('youtube.catalogNotice') }}</p>
          <p>{{ t('youtube.usageAgreement') }}</p>
          <ul class="disclosure-links">
            <li>
              <router-link :to="localizedPath('/privacy-policy', locale)">
                {{ t('youtube.privacyPolicy') }}
              </router-link>
            </li>
            <li>
              <a
                href="https://www.youtube.com/t/terms"
                target="_blank"
                rel="noopener noreferrer"
              >{{ t('youtube.youtubeTerms') }}<span aria-hidden="true">↗</span></a>
            </li>
            <li>
              <a
                href="https://policies.google.com/privacy"
                target="_blank"
                rel="noopener noreferrer"
              >{{ t('youtube.googlePrivacy') }}<span aria-hidden="true">↗</span></a>
            </li>
          </ul>
          <button
            type="button"
            class="text-button"
            :class="catalogVisible ? 'hide-youtube' : 'show-youtube'"
            :aria-expanded="catalogVisible"
            aria-controls="youtube-catalog"
            @click="toggleYouTube"
          >
            {{ t(catalogVisible ? 'youtube.hideVideos' : 'youtube.showVideos') }}
          </button>
        </div>

        <div
          v-if="catalogVisible"
          id="youtube-catalog"
        >
          <div class="catalog-toolbar">
            <p
              v-if="catalogStore.catalog"
              class="catalog-summary"
            >
              {{ t('youtube.showingCount', { shown: number(catalogStore.videos.length), total: number(selectedTotal) }) }}
            </p>
          </div>
          <nav
            v-if="catalogStore.catalog"
            class="category-filters"
            :aria-label="t('youtube.filterCategories')"
          >
            <button
              type="button"
              class="category-filter"
              :class="{ active: !catalogStore.selectedCategory }"
              :aria-pressed="!catalogStore.selectedCategory"
              data-category=""
              @click="chooseCategory('')"
            >
              {{ t('youtube.allVideos') }} <span>{{ number(catalogStore.catalog.totalVideos) }}</span>
            </button>
            <button
              v-for="category in catalogStore.catalog.categories"
              :key="category.id"
              type="button"
              class="category-filter"
              :class="{ active: catalogStore.selectedCategory === category.id }"
              :aria-pressed="catalogStore.selectedCategory === category.id"
              :data-category="category.id"
              @click="chooseCategory(category.id)"
            >
              <bdi>{{ category.title }}</bdi><span>{{ number(category.videoCount) }}</span>
            </button>
          </nav>
          <p
            v-if="catalogStore.catalog?.syncedAt"
            class="sync-date"
          >
            {{ t('youtube.updated') }} <time :datetime="catalogStore.catalog.syncedAt">{{ formatDate(catalogStore.catalog.syncedAt) }}</time>
          </p>
          <p
            v-if="catalogStore.catalog?.status === 'syncing'"
            class="sync-notice"
            role="status"
          >
            {{ t('youtube.syncing') }}
          </p>
          <p
            v-if="catalogStore.catalogRefreshed"
            class="sync-notice"
            role="status"
          >
            {{ t('youtube.catalogUpdated') }}
          </p>

          <div
            v-if="selectedVideo"
            ref="playerRegion"
            class="selected-player"
          >
            <YouTubePlayer
              :key="selectedVideo.id"
              :video="selectedVideo"
              @close="closePlayer()"
            />
          </div>
          <div
            v-if="catalogStore.loading"
            class="programs-message"
            role="status"
            aria-live="polite"
          >
            {{ t('youtube.loading') }}
          </div>
          <div
            v-else-if="catalogStore.error && catalogStore.error !== 'loadMore'"
            class="programs-message"
            role="alert"
          >
            <p>{{ t('youtube.loadError') }}</p>
            <button
              type="button"
              class="programs-button button-blue retry-youtube"
              @click="retryCatalog"
            >
              {{ t('youtube.retry') }}
            </button>
          </div>
          <div
            v-else-if="!catalogStore.videos.length"
            class="programs-message"
            role="status"
          >
            <p>{{ t(catalogStore.selectedCategory ? 'youtube.emptyCategory' : catalogStore.catalog?.status === 'syncing' ? 'youtube.initialSync' : 'youtube.empty') }}</p>
            <button
              type="button"
              class="programs-button button-blue"
              @click="catalogStore.initialize()"
            >
              {{ t('youtube.refresh') }}
            </button>
          </div>
          <div
            v-else
            class="programs-grid"
            :aria-label="t('youtube.videoResults')"
          >
            <article
              v-for="video in catalogStore.videos"
              :key="video.id"
              class="video-card"
            >
              <component
                :is="canPreview(video) ? 'button' : 'a'"
                :type="canPreview(video) ? 'button' : undefined"
                :href="canPreview(video) ? undefined : youtubeWatchUrl(video.id)"
                :target="canPreview(video) ? undefined : '_blank'"
                :rel="canPreview(video) ? undefined : 'noopener noreferrer'"
                class="video-preview"
                :aria-label="t(canPreview(video) ? 'youtube.openVideo' : 'youtube.openExternalVideo', { title: video.title })"
                :data-video-id="video.id"
                @click="canPreview(video) && openVideo(video, $event)"
              >
                <img
                  v-if="video.thumbnailUrl && !brokenThumbnails.has(video.id)"
                  :src="video.thumbnailUrl"
                  alt=""
                  loading="lazy"
                  width="480"
                  height="270"
                  referrerpolicy="strict-origin-when-cross-origin"
                  @error="brokenThumbnails.add(video.id)"
                >
                <span
                  v-else
                  class="thumbnail-placeholder"
                  aria-hidden="true"
                >RAYAN FM · 90.2</span>
                <span
                  class="video-play"
                  aria-hidden="true"
                ><svg
                  width="25"
                  height="25"
                  viewBox="0 0 24 24"
                  fill="currentColor"
                ><path d="M8 5v14l11-7z" /></svg></span>
                <span
                  v-if="video.liveBroadcastContent === 'live'"
                  class="video-duration live-badge"
                >{{ t('youtube.live') }}</span>
                <span
                  v-else-if="video.liveBroadcastContent === 'upcoming'"
                  class="video-duration"
                >{{ t('youtube.upcoming') }}</span>
                <span
                  v-else-if="video.durationSeconds !== null && video.durationSeconds > 0"
                  class="video-duration"
                  dir="ltr"
                >{{ formatDuration(video.durationSeconds) }}</span>
              </component>
              <div class="video-copy">
                <p
                  v-if="canPreview(video)"
                  class="video-preview-label"
                >
                  {{ t('youtube.previewLabel') }}
                </p>
                <h3 dir="auto">
                  {{ video.title }}
                </h3>
                <time
                  v-if="video.publishedAt"
                  class="video-date"
                  :datetime="video.publishedAt"
                >{{ formatDate(video.publishedAt) }}</time>
                <p
                  v-if="video.description"
                  class="video-description"
                  dir="auto"
                >
                  {{ video.description }}
                </p>
                <p
                  v-if="!video.embeddable"
                  class="video-availability"
                >
                  {{ t('youtube.externalOnly') }}
                </p>
                <a
                  :href="youtubeWatchUrl(video.id)"
                  target="_blank"
                  rel="noopener"
                  class="video-watch"
                >{{ t('youtube.watchOnYouTube') }}<span aria-hidden="true">↗</span></a>
              </div>
            </article>
          </div>
          <div
            v-if="catalogStore.error === 'loadMore'"
            class="load-more-error"
            role="alert"
          >
            {{ t('youtube.loadMoreError') }}
          </div>
          <div
            v-if="(catalogStore.nextCursor || catalogStore.refreshRequired) && !catalogStore.loading"
            class="load-more-row"
          >
            <button
              type="button"
              class="programs-button button-blue load-more"
              :disabled="catalogStore.loadingMore"
              @click="catalogStore.loadMore()"
            >
              {{ t(catalogStore.loadingMore ? 'youtube.loadingMore' : catalogStore.refreshRequired ? 'youtube.refresh' : 'youtube.loadMore') }}
            </button>
          </div>
        </div>
      </div>
    </section>

    <section class="programs-cta">
      <div class="programs-container container mx-auto">
        <div class="listen-panel">
          <div>
            <span
              class="cta-frequency"
              dir="ltr"
            >FM 90.2</span>
            <h2>{{ t('hero.listenLive') }}</h2>
            <p>{{ t('youtube.liveDescription') }}</p>
          </div>
          <div class="listen-actions">
            <button
              type="button"
              class="programs-button button-orange"
              @click="playLive"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              ><path d="M8 5v14l11-7z" /></svg>{{ t('player.liveStream') }}
            </button>
            <span class="app-coming-soon">{{ t('youtube.appComingSoon') }}</span>
          </div>
        </div>
      </div>
    </section>
    <StationPrograms />
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import YouTubePlayer from '../components/programs/YouTubePlayer.vue';
import StationPrograms from '../components/programs/StationPrograms.vue';
import { useYouTubeCatalog } from '../store/useYouTubeCatalog';
import { usePlayerStore } from '../store/usePlayerStore';
import { useSeo } from '../composables/useSeo';
import { useRandomBackground } from '../composables/useRandomBackground';
import { localizedPath } from '../seo/site';
import { YOUTUBE_CHANNEL_URL, youtubeWatchUrl } from '../utils/youtubeApi';
import type { YouTubeVideo } from '../types/youtube';

const { locale, t } = useI18n({ useScope: 'global' });
const catalogStore = useYouTubeCatalog();
const playerStore = usePlayerStore();
const { currentBackground } = useRandomBackground();
const catalogVisible = ref(true);
const selectedVideo = ref<YouTubeVideo | null>(null);
const playerRegion = ref<HTMLElement | null>(null);
const brokenThumbnails = ref(new Set<string>());
let openingButton: HTMLElement | null = null;
const selectedTotal = computed(() => catalogStore.selectedCategory
  ? catalogStore.catalog?.categories.find(category => category.id === catalogStore.selectedCategory)?.videoCount ?? 0
  : catalogStore.catalog?.totalVideos ?? 0);
const number = (value: number) => new Intl.NumberFormat(locale.value === 'ar' ? 'ar' : 'en').format(value);
const canPreview = (video: YouTubeVideo) => video.embeddable && video.liveBroadcastContent === 'none';
const formatDate = (value: string) => new Intl.DateTimeFormat(locale.value === 'ar' ? 'ar' : 'en', { year: 'numeric', month: 'long', day: 'numeric' }).format(new Date(value));
const formatDuration = (seconds: number) => {
  const whole = Math.floor(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor(whole % 3600 / 60);
  return `${hours ? `${hours}:` : ''}${hours ? String(minutes).padStart(2, '0') : minutes}:${String(whole % 60).padStart(2, '0')}`;
};

async function closePlayer(restoreFocus = true) {
  selectedVideo.value = null;
  if (restoreFocus) {
    await nextTick();
    if (openingButton?.isConnected) openingButton.focus({ preventScroll: true });
  }
}
function toggleYouTube() {
  catalogVisible.value = !catalogVisible.value;
  if (catalogVisible.value) void catalogStore.initialize();
  else {
    void closePlayer(false);
    catalogStore.cancelRequests();
  }
}
async function chooseCategory(category: string) {
  void closePlayer(false);
  await catalogStore.selectCategory(category);
}
function retryCatalog() {
  if (!catalogStore.catalog) void catalogStore.initialize();
  else void catalogStore.selectCategory(catalogStore.selectedCategory);
}
async function openVideo(video: YouTubeVideo, event: Event) {
  if (!canPreview(video)) return;
  openingButton = event.currentTarget as HTMLElement;
  playerStore.stop();
  selectedVideo.value = video;
  await nextTick();
  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  playerRegion.value?.scrollIntoView?.({ block: 'start', behavior: reducedMotion ? 'auto' : 'smooth' });
}
async function playLive() {
  await closePlayer(false);
  try { await playerStore.playLiveStream(); } catch { /* The radio player presents playback feedback. */ }
}
watch(() => playerStore.isPlaying, playing => { if (playing && selectedVideo.value) void closePlayer(false); });
onMounted(() => { void catalogStore.initialize(); });
onBeforeUnmount(() => catalogStore.cancelRequests());
useSeo();
</script>

<style scoped>
.programs-page { color: #25397C; background: #F5F7FC; }
.programs-container { padding-inline: 24px; }
.programs-page [id] { scroll-margin-top: 120px; }
.programs-hero { position: relative; isolation: isolate; padding-block: 64px; background-size: cover; background-position: center; background-color: #25397C; color: #fff; }
.hero-shade { position: absolute; inset: 0; z-index: -1; background: linear-gradient(110deg, rgb(15 29 71 / 95%), rgb(37 57 124 / 87%), rgb(26 77 159 / 72%)); }
.hero-eyebrow { display: inline-flex; font: 600 12px/1.5 "Inter", sans-serif; letter-spacing: 0.16em; color: #ffb47b; margin-bottom: 16px; }
.programs-hero h1 { font-size: clamp(36px, 4.5vw, 56px); font-weight: 800; line-height: 1.4; margin: 0 0 14px; }
.programs-hero p { font-size: 18px; line-height: 1.9; color: #e0e8f7; margin: 0; max-width: 68ch; }
.hero-actions { display: flex; flex-wrap: wrap; gap: 12px; margin-top: 26px; }
.programs-button { display: inline-flex; align-items: center; justify-content: center; gap: 10px; min-height: 48px; padding: 12px 22px; border: 1px solid transparent; border-radius: 12px; font-size: 14px; font-weight: 700; text-decoration: none; cursor: pointer; transition: background 180ms ease, border-color 180ms ease; }
.button-orange { background: #F57E20; color: #172656; }
.button-orange:hover { background: #ffa356; }
.button-glass { background: rgb(255 255 255 / 5%); border-color: rgb(255 255 255 / 30%); color: #fff; }
.button-glass:hover { background: rgb(255 255 255 / 12%); border-color: #fff; }
.button-blue { background: #25397C; color: #fff; }
.button-blue:hover { background: #1A4D9F; }
.programs-section { padding-block: 64px; }
.section-heading { display: flex; align-items: center; gap: 12px; margin-bottom: 28px; }
.section-mark { width: 4px; height: 28px; border-radius: 3px; background: #F57E20; }
.section-heading h2 { font-size: clamp(24px, 3vw, 32px); font-weight: 800; line-height: 1.5; margin: 0; }
.programs-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 24px; }
.programs-message { display: grid; justify-items: center; gap: 16px; border: 1px solid #DEE5F3; border-radius: 18px; padding: 48px 24px; background: #fff; color: #4a5d82; text-align: center; }
.programs-cta { padding-bottom: 64px; }
.listen-panel { display: flex; align-items: center; justify-content: space-between; gap: 36px; padding: 40px; border-radius: 24px; background: linear-gradient(115deg, #25397C, #1A4D9F); color: #fff; }
.cta-frequency { display: inline-flex; font: 600 11px/1.5 "Inter", sans-serif; letter-spacing: 0.14em; color: #ffb47b; margin-bottom: 10px; }
.listen-panel h2 { font-size: 28px; font-weight: 800; line-height: 1.5; margin: 0 0 8px; }
.listen-panel p { max-width: 62ch; font-size: 15px; line-height: 1.9; color: #dce5f7; margin: 0; }
.listen-actions { display: flex; flex-direction: column; align-items: center; gap: 12px; flex-shrink: 0; }
.app-coming-soon { font-size: 12px; color: #dce5f7; }
.programs-page :is(a, button):focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 12px; }
@media (max-width: 1023px) { .programs-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (max-width: 767px) {
  .programs-container { padding-inline: 20px; }
  .programs-hero { padding-block: 44px; }
  .programs-hero p { font-size: 16px; }
  .programs-section { padding-block: 40px; }
  .programs-cta { padding-bottom: 40px; }
  .listen-panel { flex-direction: column; align-items: flex-start; gap: 24px; padding: 28px; border-radius: 18px; }
  .listen-actions { align-items: flex-start; }
}
@media (max-width: 560px) { .programs-grid { grid-template-columns: minmax(0, 1fr); gap: 20px; } }
@media (prefers-reduced-motion: reduce) { .programs-page * { transition: none !important; } }

.catalog-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 16px; margin-bottom: 28px; }
.catalog-heading .section-heading { margin-bottom: 0; }
.channel-link { display: inline-flex; align-items: center; flex-wrap: wrap; gap: 8px; min-height: 44px; color: #25397c; font-size: 13px; text-decoration: none; }
.channel-link bdi { font-weight: 700; text-decoration: underline; text-underline-offset: 4px; }
.youtube-disclosure { margin-bottom: 24px; padding: 20px 24px; border: 1px solid #dee5f3; border-radius: 14px; background: #fff; }
.youtube-disclosure p { max-width: 100ch; margin: 0 0 8px; color: #4a5d82; font-size: 14px; line-height: 1.8; }
.disclosure-links { display: flex; flex-wrap: wrap; gap: 4px 22px; margin: 8px 0; padding: 0; list-style: none; }
.disclosure-links a { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; color: #25397c; font-size: 14px; font-weight: 600; text-underline-offset: 4px; }
.catalog-toolbar { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; margin-block: 12px 20px; }
.catalog-summary { margin: 0; color: #4a5d82; font-size: 14px; line-height: 1.8; }
.text-button { min-height: 44px; padding: 8px 0; border: 0; color: #25397c; background: none; font-size: 13px; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
.category-filters { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 18px; }
.category-filter { display: inline-flex; align-items: center; gap: 9px; min-height: 44px; max-width: 100%; padding: 10px 16px; border: 1px solid #dee5f3; border-radius: 12px; background: #fff; color: #4a5d82; font-size: 13px; line-height: 1.6; cursor: pointer; }
.category-filter bdi { overflow-wrap: anywhere; }
.category-filter span { flex-shrink: 0; color: #68799a; font-size: 11px; font-variant-numeric: tabular-nums; }
.category-filter:hover { border-color: #25397c; }
.category-filter.active { border-color: #25397c; background: #25397c; color: #fff; }
.category-filter.active span { color: #dce5f7; }
.sync-date { margin: 0 0 24px; color: #68799a; font-size: 12px; line-height: 1.8; }
.sync-notice { margin: 0 0 24px; padding: 14px 18px; border-inline-start: 3px solid #f57e20; background: #fff0e4; color: #25397c; font-size: 14px; line-height: 1.8; }
.selected-player { scroll-margin-top: 110px; }
.video-card { min-width: 0; overflow: hidden; border: 1px solid #dee5f3; border-radius: 18px; background: #fff; }
.video-preview { display: block; position: relative; width: 100%; aspect-ratio: 16 / 9; padding: 0; border: 0; color: #fff; background: #25397c; text-decoration: none; cursor: pointer; }
.video-preview img { display: block; width: 100%; height: 100%; object-fit: cover; }
.thumbnail-placeholder { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; padding-bottom: 64px; background: linear-gradient(135deg, #25397c, #1a4d9f); font-size: 11px; letter-spacing: 0.1em; }
.video-play { display: inline-flex; position: absolute; inset-block-start: 50%; inset-inline-start: 50%; align-items: center; justify-content: center; width: 52px; height: 52px; border-radius: 50%; background: rgb(15 29 71 / 86%); transform: translate(-50%, -50%); transition: background 180ms ease; }
[dir="rtl"] .video-play { transform: translate(50%, -50%); }
.video-preview:hover .video-play { background: #a8480c; }
.video-duration { position: absolute; inset-block-end: 10px; inset-inline-end: 10px; padding: 4px 7px; border-radius: 5px; color: #fff; background: rgb(15 29 71 / 92%); font-size: 11px; font-weight: 700; line-height: 1.5; }
.live-badge { background: #a02c23; }
.video-copy { display: flex; align-items: flex-start; flex-direction: column; padding: 22px; }
.video-preview-label { margin: 0 0 8px; color: #a8480c; font-size: 14px; line-height: 1.7; font-weight: 600; }
.video-copy h3 { margin: 0 0 10px; color: #25397c; font-size: 17px; font-weight: 700; line-height: 1.7; overflow-wrap: anywhere; }
.video-date { color: #68799a; font-size: 12px; line-height: 1.7; }
.video-description { display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; margin: 12px 0 0; color: #4a5d82; font-size: 13px; line-height: 1.9; overflow-wrap: anywhere; white-space: pre-line; }
.video-availability { margin: 12px 0 0; color: #a8480c; font-size: 12px; line-height: 1.8; }
.video-watch { display: inline-flex; align-items: center; gap: 7px; min-height: 44px; margin-top: 12px; color: #25397c; font-size: 13px; font-weight: 600; text-underline-offset: 4px; }
.load-more-row { display: flex; justify-content: center; margin-top: 32px; }
.programs-button:disabled { opacity: 0.65; cursor: wait; }
.load-more-error { margin-top: 24px; color: #8f2a20; font-size: 14px; text-align: center; line-height: 1.8; }
@media (max-width: 767px) { .video-copy { padding: 20px; } }
</style>
