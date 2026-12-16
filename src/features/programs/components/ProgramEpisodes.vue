<template>
  <section
    v-if="playlist"
    class="program-episodes"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    aria-labelledby="program-episodes-title"
  >
    <div class="episodes-heading">
      <h2 id="program-episodes-title">
        {{ locale === 'ar' ? 'حلقات البرنامج' : 'Program episodes' }}
      </h2>
      <a
        :href="playlistUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="playlist-link"
      >{{ locale === 'ar' ? 'قائمة التشغيل على YouTube' : 'Playlist on YouTube' }} <span aria-hidden="true">↗</span></a>
    </div>

    <div class="episodes-disclosure">
      <p>{{ t('youtube.catalogNotice') }}</p>
      <p>{{ t('youtube.usageAgreement') }}</p>
      <ul>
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
          >{{ t('youtube.youtubeTerms') }}</a>
        </li>
        <li>
          <a
            href="https://policies.google.com/privacy"
            target="_blank"
            rel="noopener noreferrer"
          >{{ t('youtube.googlePrivacy') }}</a>
        </li>
      </ul>
      <button
        type="button"
        class="episodes-toggle"
        :aria-expanded="visible"
        aria-controls="program-episode-catalog"
        @click="toggleEpisodes"
      >
        {{ t(visible ? 'youtube.hideVideos' : 'youtube.showVideos') }}
      </button>
    </div>

    <div
      v-if="visible"
      id="program-episode-catalog"
    >
      <div
        v-if="loading"
        class="episodes-state"
        role="status"
      >
        {{ t('youtube.loading') }}
      </div>
      <div
        v-else-if="error === 'initial'"
        class="episodes-state"
        role="alert"
      >
        <p>{{ t('youtube.loadError') }}</p>
        <button
          type="button"
          class="episode-action retry-episodes"
          @click="reload()"
        >
          {{ t('youtube.retry') }}
        </button>
      </div>
      <div
        v-else-if="!videos.length"
        class="episodes-state"
        role="status"
      >
        <p>{{ t('youtube.emptyCategory') }}</p>
        <button
          type="button"
          class="episode-action"
          @click="reload()"
        >
          {{ t('youtube.refresh') }}
        </button>
      </div>
      <div
        v-else
        class="episodes-layout"
        :class="{ 'has-player': selectedVideo }"
      >
        <div
          v-if="selectedVideo"
          ref="playerRegion"
          class="episode-player"
        >
          <YouTubePlayer
            :key="selectedVideo.id"
            :video="selectedVideo"
            @close="closePlayer()"
          />
        </div>
        <div class="episode-menu">
          <p class="episode-menu-hint">
            {{ locale === 'ar' ? 'مرّر القائمة واختر حلقة لمعاينتها.' : 'Scroll through the list and choose an episode to preview.' }}
          </p>
          <ul
            class="episode-list"
            :aria-label="locale === 'ar' ? 'حلقات البرنامج على YouTube' : 'Program episodes on YouTube'"
            tabindex="0"
          >
            <li
              v-for="video in videos"
              :key="video.id"
              class="episode-item"
            >
              <div class="episode-row">
                <component
                  :is="canPreview(video) ? 'button' : 'a'"
                  :type="canPreview(video) ? 'button' : undefined"
                  :href="canPreview(video) ? undefined : youtubeWatchUrl(video.id)"
                  :target="canPreview(video) ? undefined : '_blank'"
                  :rel="canPreview(video) ? undefined : 'noopener noreferrer'"
                  :aria-pressed="canPreview(video) ? selectedVideo?.id === video.id : undefined"
                  :aria-label="t(canPreview(video) ? 'youtube.openVideo' : 'youtube.openExternalVideo', { title: video.title })"
                  :data-episode-id="video.id"
                  class="episode-option"
                  @click="canPreview(video) && openVideo(video, $event)"
                >
                  <img
                    v-if="video.thumbnailUrl && !brokenThumbnails.has(video.id)"
                    :src="video.thumbnailUrl"
                    alt=""
                    loading="lazy"
                    decoding="async"
                    referrerpolicy="no-referrer"
                    @error="brokenThumbnails.add(video.id)"
                  >
                  <span
                    v-else
                    class="episode-thumbnail"
                    aria-hidden="true"
                  >▶</span>
                  <span class="episode-copy">
                    <bdi>{{ video.title }}</bdi>
                    <span>{{ t(canPreview(video) ? 'youtube.previewLabel' : 'youtube.externalOnly') }}</span>
                  </span>
                </component>
                <SmartShare
                  :id="video.id"
                  class="episode-share"
                  type="episode"
                  :title="video.title"
                  :description="episodeShareDescription(video)"
                  :image="video.thumbnailUrl || SITE_PREVIEW_IMAGE"
                  :url="youtubeWatchUrl(video.id)"
                  variant="icon"
                />
              </div>
            </li>
          </ul>
          <p
            v-if="error === 'more'"
            class="episode-load-error"
            role="alert"
          >
            {{ t('youtube.loadMoreError') }}
          </p>
          <button
            v-if="nextCursor || refreshRequired"
            type="button"
            class="episode-action load-more-episodes"
            :disabled="loadingMore"
            @click="loadMore"
          >
            {{ t(loadingMore ? 'youtube.loadingMore' : error === 'more' ? 'youtube.retry' : 'youtube.loadMore') }}
          </button>
        </div>
      </div>
    </div>
  </section>
</template>

<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import { localizedPath, SITE_PREVIEW_IMAGE } from '../../../seo/site';
import { usePlayerStore } from '../../radio/stores/usePlayerStore';
import type { YouTubeVideo } from '../types/youtube';
import { fetchYouTubeVideos, YouTubeApiError, youtubeWatchUrl } from '../services/youtubeApi';
import YouTubePlayer from './YouTubePlayer.vue';
import SmartShare from '../../sharing/components/SmartShare.vue';

const props = defineProps<{ playlistId: string }>();
const { locale, t } = useI18n({ useScope: 'global' });
const radio = usePlayerStore();
const playlist = computed(() => /^[A-Za-z0-9_-]{1,150}$/.test(props.playlistId) ? props.playlistId : '');
const playlistUrl = computed(() => `https://www.youtube.com/playlist?list=${encodeURIComponent(playlist.value)}`);
const videos = ref<YouTubeVideo[]>([]);
const selectedVideo = ref<YouTubeVideo | null>(null);
const playerRegion = ref<HTMLElement | null>(null);
const nextCursor = ref<string | null>(null);
const loading = ref(false);
const loadingMore = ref(false);
const refreshRequired = ref(false);
const visible = ref(true);
const error = ref<'initial' | 'more' | null>(null);
const brokenThumbnails = ref(new Set<string>());
let requestVersion = 0;
let controller: AbortController | undefined;
let mounted = false;
let openingButton: HTMLElement | null = null;
const canPreview = (video: YouTubeVideo) => video.embeddable && video.liveBroadcastContent === 'none';
const episodeShareDescription = (video: YouTubeVideo) => video.description || t('share.episodeFallbackDescription');

function cancel() {
  requestVersion++;
  controller?.abort();
  loading.value = false;
  loadingMore.value = false;
}

async function reload() {
  cancel();
  videos.value = [];
  selectedVideo.value = null;
  nextCursor.value = null;
  refreshRequired.value = false;
  brokenThumbnails.value = new Set();
  error.value = null;
  if (!playlist.value || !visible.value) return;
  const version = requestVersion;
  controller = new AbortController();
  loading.value = true;
  try {
    const page = await fetchYouTubeVideos({ category: playlist.value, signal: controller.signal });
    if (version !== requestVersion) return;
    videos.value = [...new Map(page.videos.map(video => [video.id, video])).values()];
    nextCursor.value = page.nextCursor;
  } catch {
    if (version === requestVersion) error.value = 'initial';
  } finally {
    if (version === requestVersion) loading.value = false;
  }
}

async function loadMore() {
  if (loading.value || loadingMore.value || !nextCursor.value && !refreshRequired.value) return;
  const cursor = nextCursor.value;
  const version = ++requestVersion;
  controller?.abort();
  controller = new AbortController();
  loadingMore.value = true;
  error.value = null;
  try {
    let page;
    try {
      page = await fetchYouTubeVideos({ category: playlist.value, cursor: refreshRequired.value ? null : cursor,
        signal: controller.signal, ...(refreshRequired.value ? { cache: 'reload' as const } : {}) });
    } catch (cause) {
      if (version !== requestVersion) return;
      if (!(cause instanceof YouTubeApiError) || cause.code !== 'catalog_changed') throw cause;
      refreshRequired.value = true;
      nextCursor.value = null;
      page = await fetchYouTubeVideos({ category: playlist.value, signal: controller.signal, cache: 'reload' });
    }
    if (version !== requestVersion) return;
    const items = refreshRequired.value ? page.videos : [...videos.value, ...page.videos];
    videos.value = [...new Map(items.map(video => [video.id, video])).values()];
    if (refreshRequired.value) selectedVideo.value = null;
    nextCursor.value = page.nextCursor === cursor ? null : page.nextCursor;
    refreshRequired.value = false;
  } catch {
    if (version === requestVersion) error.value = 'more';
  } finally {
    if (version === requestVersion) loadingMore.value = false;
  }
}

async function openVideo(video: YouTubeVideo, event: Event) {
  openingButton = event.currentTarget as HTMLElement;
  radio.stop();
  selectedVideo.value = video;
  await nextTick();
  playerRegion.value?.scrollIntoView?.({ block: 'start', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
}

async function closePlayer(restoreFocus = true) {
  selectedVideo.value = null;
  if (restoreFocus) {
    await nextTick();
    if (openingButton?.isConnected) openingButton.focus({ preventScroll: true });
  }
}

function toggleEpisodes() {
  visible.value = !visible.value;
  if (visible.value) void reload();
  else { cancel(); void closePlayer(false); }
}

watch(() => props.playlistId, () => { if (mounted) void reload(); });
watch(() => radio.isPlaying, playing => { if (playing) void closePlayer(false); });
onMounted(() => { mounted = true; void reload(); });
onBeforeUnmount(() => { mounted = false; cancel(); });
</script>

<style scoped>
.program-episodes { margin-top: 48px; min-width: 0; }
.episodes-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 12px; margin-bottom: 18px; }
.episodes-heading h2 { margin: 0; color: #25397c; font-size: clamp(24px, 3vw, 30px); font-weight: 800; }
.playlist-link, .episodes-disclosure a { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; color: #25397c; font-size: 14px; text-underline-offset: 4px; }
.episodes-disclosure { padding: 20px 24px; margin-bottom: 22px; border: 1px solid #dee5f3; border-radius: 14px; background: #fff; }
.episodes-disclosure p { margin: 0 0 8px; color: #4a5d82; font-size: 14px; line-height: 1.9; }
.episodes-disclosure ul { display: flex; flex-wrap: wrap; gap: 4px 22px; margin: 0; padding: 0; list-style: none; }
.episodes-toggle { min-height: 44px; padding: 8px 0; border: 0; color: #25397c; background: transparent; font-size: 14px; text-decoration: underline; text-underline-offset: 4px; cursor: pointer; }
.episodes-state { display: grid; justify-items: center; gap: 16px; padding: 32px 24px; border: 1px solid #dee5f3; border-radius: 14px; background: #fff; color: #4a5d82; text-align: center; }
.episodes-state p { margin: 0; }
.episodes-layout { display: grid; grid-template-columns: minmax(0, 1fr); gap: 24px; }
.episodes-layout.has-player { grid-template-columns: minmax(0, 1.4fr) minmax(300px, 1fr); }
.episode-player { min-width: 0; scroll-margin-top: 120px; }
.episode-player :deep(.youtube-player) { margin: 0; }
.episode-menu { min-width: 0; padding: 18px; border: 1px solid #dee5f3; border-radius: 14px; background: #fff; }
.episode-menu-hint { margin: 0 0 14px; color: #4a5d82; font-size: 14px; line-height: 1.8; }
.episode-list { max-height: 480px; overflow-y: auto; overscroll-behavior: contain; scrollbar-gutter: stable; display: grid; gap: 8px; padding: 4px; margin: 0; list-style: none; }
.episode-item { min-width: 0; }
.episode-row { display: flex; align-items: center; gap: 8px; min-width: 0; }
.episode-row .episode-option { flex: 1; width: auto; min-width: 0; }
.episode-share { flex: none; }
.episode-option { display: flex; align-items: center; width: 100%; min-height: 76px; gap: 14px; padding: 10px; border: 1px solid #dee5f3; border-radius: 10px; background: #f5f7fc; color: #25397c; text-align: start; text-decoration: none; cursor: pointer; }
.episode-option:hover { border-color: #25397c; }
.episode-option[aria-pressed="true"] { border-color: #25397c; background: #eaf0fb; box-shadow: inset 3px 0 #f57e20; }
.episode-option img, .episode-thumbnail { display: block; width: 112px; aspect-ratio: 16 / 9; flex-shrink: 0; object-fit: cover; border-radius: 7px; background: #25397c; }
.episode-thumbnail { display: grid; place-items: center; color: #fff; }
.episode-copy { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
.episode-copy bdi { font-size: 15px; font-weight: 700; line-height: 1.7; overflow-wrap: anywhere; }
.episode-copy > span { color: #4a5d82; font-size: 12px; line-height: 1.6; }
.episode-action { min-height: 44px; padding: 10px 18px; border: 1px solid #25397c; border-radius: 9px; background: #25397c; color: #fff; font-size: 14px; cursor: pointer; }
.episode-action:disabled { opacity: .65; cursor: wait; }
.load-more-episodes { display: block; margin: 18px auto 0; }
.episode-load-error { color: #8f2a20; font-size: 14px; line-height: 1.8; }
.program-episodes :is(a, button, [tabindex]):focus-visible { outline: 2px solid #f57e20; outline-offset: 3px; }
@media (max-width: 900px) { .episodes-layout.has-player { grid-template-columns: minmax(0, 1fr); } }
@media (max-width: 560px) { .episode-menu, .episodes-disclosure { padding: 16px; } .episode-option { gap: 10px; padding: 8px; } .episode-option img, .episode-thumbnail { width: 80px; } }
</style>
