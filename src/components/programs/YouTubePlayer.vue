<template>
  <section
    class="youtube-player"
    aria-labelledby="youtube-player-title"
    @keydown.esc.stop="emit('close')"
  >
    <div class="player-heading">
      <div>
        <span class="player-source">YouTube</span>
        <h3
          id="youtube-player-title"
          dir="auto"
        >
          {{ video.title }}
        </h3>
      </div>
      <button
        ref="closeButton"
        type="button"
        class="close-player"
        @click="emit('close')"
      >
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          aria-hidden="true"
        ><path d="m6 6 12 12M18 6 6 18" /></svg>
        {{ t('youtube.closePlayer') }}
      </button>
    </div>
    <div
      v-if="canEmbed"
      class="player-viewport"
    >
      <iframe
        ref="frame"
        :src="embedUrl"
        :title="t('youtube.playerTitle', { title: video.title })"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowfullscreen
        referrerpolicy="strict-origin-when-cross-origin"
        @error="unavailable = true"
      />
    </div>
    <p
      v-if="unavailable || !canEmbed"
      class="player-error"
      role="alert"
    >
      {{ t('youtube.embedUnavailable') }}
    </p>
    <div class="player-fallback">
      <p>{{ t('youtube.playbackHelp') }}</p>
      <a
        :href="youtubeWatchUrl(video.id)"
        target="_blank"
        rel="noopener"
        class="watch-link"
      >
        {{ t('youtube.watchOnYouTube') }}<span aria-hidden="true">↗</span>
      </a>
    </div>
  </section>
</template>

<script lang="ts">
/* global HTMLIFrameElement, HTMLButtonElement */
interface YouTubePlayerInstance { destroy: () => void; }
interface YouTubeIframeApi {
  Player: new (element: HTMLIFrameElement, options: { events: { onError: () => void } }) => YouTubePlayerInstance;
}
type YouTubeWindow = typeof window & { YT?: YouTubeIframeApi; onYouTubeIframeAPIReady?: () => void };
let iframeApi: Promise<YouTubeIframeApi> | undefined;

/** Loaded only when a visitor has accepted YouTube and selected a video. */
function loadIframeApi(): Promise<YouTubeIframeApi> {
  const browser = window as YouTubeWindow;
  if (browser.YT?.Player) return Promise.resolve(browser.YT);
  if (iframeApi) return iframeApi;
  iframeApi = new Promise((resolve, reject) => {
    const previous = browser.onYouTubeIframeAPIReady;
    const script = document.createElement('script');
    const cleanup = () => {
      window.clearTimeout(timeout);
      script.onerror = null;
      if (browser.onYouTubeIframeAPIReady === ready) browser.onYouTubeIframeAPIReady = previous;
    };
    const ready = () => {
      try { previous?.(); } catch { /* Another embed must not block this one. */ }
      cleanup();
      if (browser.YT?.Player) resolve(browser.YT);
      else { iframeApi = undefined; reject(new Error('youtube_player_unavailable')); }
    };
    const fail = () => {
      cleanup();
      script.remove();
      iframeApi = undefined;
      reject(new Error('youtube_player_unavailable'));
    };
    browser.onYouTubeIframeAPIReady = ready;
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.referrerPolicy = 'strict-origin-when-cross-origin';
    script.dataset.rayanYoutube = 'iframe-api';
    script.onerror = fail;
    const timeout = window.setTimeout(fail, 15000);
    document.head.appendChild(script);
  });
  return iframeApi;
}
</script>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { YouTubeVideo } from '../../types/youtube';
import { isYouTubeVideoId, youtubeWatchUrl } from '../../utils/youtubeApi';

const props = defineProps<{ video: YouTubeVideo }>();
const emit = defineEmits<{ (event: 'close'): void }>();
const { t } = useI18n({ useScope: 'global' });
const frame = ref<HTMLIFrameElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
const unavailable = ref(false);
const canEmbed = computed(() => props.video.embeddable && isYouTubeVideoId(props.video.id));
const embedUrl = computed(() => {
  if (!canEmbed.value) return undefined;
  const url = new window.URL(`https://www.youtube-nocookie.com/embed/${props.video.id}`);
  url.searchParams.set('autoplay', '0');
  url.searchParams.set('playsinline', '1');
  url.searchParams.set('controls', '1');
  url.searchParams.set('enablejsapi', '1');
  if (typeof window !== 'undefined') url.searchParams.set('origin', window.location.origin);
  return url.href;
});
let active = true;
let player: YouTubePlayerInstance | undefined;

onMounted(async () => {
  closeButton.value?.focus({ preventScroll: true });
  if (!canEmbed.value) return;
  try {
    const api = await loadIframeApi();
    if (active && frame.value) player = new api.Player(frame.value, { events: { onError: () => { if (active) unavailable.value = true; } } });
  } catch {
    // The iframe still has its own controls if the optional API script fails.
    // The direct YouTube link remains available in every playback state.
  }
});
onBeforeUnmount(() => {
  active = false;
  try { player?.destroy(); } catch { /* The iframe may already be gone. */ }
});
</script>

<style scoped>
.youtube-player { margin-block: 28px; padding: 24px; border: 1px solid #dee5f3; border-radius: 20px; background: #fff; box-shadow: 0 12px 32px rgb(37 57 124 / 6%); }
.player-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 24px; margin-bottom: 20px; }
.player-heading > div { min-width: 0; }
.player-source { display: inline-block; margin-bottom: 6px; color: #a8480c; font-size: 12px; font-weight: 700; }
.player-heading h3 { margin: 0; color: #25397c; font-size: clamp(18px, 2.2vw, 24px); font-weight: 700; line-height: 1.65; overflow-wrap: anywhere; }
.close-player { display: inline-flex; align-items: center; justify-content: center; gap: 8px; min-height: 44px; flex-shrink: 0; padding: 8px 12px; border: 1px solid #dee5f3; border-radius: 10px; color: #25397c; background: #f5f7fc; font-size: 13px; font-weight: 600; cursor: pointer; }
.close-player:hover { background: #eaf0fa; }
.player-viewport { width: 100%; min-width: 200px; min-height: 200px; aspect-ratio: 16 / 9; overflow: hidden; background: #111; border-radius: 12px; }
.player-viewport iframe { display: block; width: 100%; height: 100%; min-width: 200px; min-height: 200px; border: 0; }
.player-error { margin: 20px 0 0; padding: 16px; border-inline-start: 3px solid #f57e20; color: #25397c; background: #fff5ed; font-size: 14px; line-height: 1.8; }
.player-fallback { display: flex; align-items: center; justify-content: space-between; gap: 18px; margin-top: 18px; }
.player-fallback p { margin: 0; color: #4a5d82; font-size: 13px; line-height: 1.8; }
.watch-link { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; min-height: 44px; color: #25397c; font-size: 14px; font-weight: 700; text-underline-offset: 4px; }
.youtube-player :is(a, button):focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 8px; }
@media (max-width: 767px) {
  .youtube-player { padding: 20px; }
  .player-heading { flex-direction: column; gap: 12px; }
  .player-fallback { align-items: flex-start; flex-direction: column; gap: 8px; }
}
@media (max-width: 380px) { .youtube-player { padding: 12px; } }
</style>
