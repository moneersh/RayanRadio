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
    <p
      v-if="canEmbed && !unavailable && !completed"
      class="preview-notice"
    >
      {{ t('youtube.previewNotice') }}
    </p>
    <p
      v-if="canEmbed && !unavailable && !completed && !ready"
      class="player-loading"
      role="status"
    >
      {{ t('youtube.loadingPreview') }}
    </p>
    <div
      v-if="canEmbed && apiLoaded && !unavailable && !completed"
      class="player-viewport"
    >
      <iframe
        ref="frame"
        :src="embedUrl"
        :title="t('youtube.playerTitle', { title: video.title })"
        allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
        allowfullscreen
        referrerpolicy="strict-origin-when-cross-origin"
        @load="initializePlayer"
        @error="markUnavailable"
      />
    </div>
    <p
      v-if="unavailable || !canEmbed"
      class="player-error"
      role="alert"
    >
      {{ t('youtube.embedUnavailable') }}
    </p>
    <p
      v-if="completed"
      class="preview-complete"
      role="status"
    >
      {{ t('youtube.previewEnded') }}
    </p>
    <div
      class="player-fallback"
      :class="{ 'preview-finished': completed }"
    >
      <p v-if="!completed">
        {{ t('youtube.playbackHelp') }}
      </p>
      <a
        ref="watchLink"
        :href="watchUrl"
        target="_blank"
        rel="noopener"
        class="watch-link"
      >
        {{ t(completed ? 'youtube.continueOnYouTube' : 'youtube.watchOnYouTube') }}
      </a>
    </div>
  </section>
</template>

<script lang="ts">
/* global HTMLIFrameElement, HTMLButtonElement, HTMLAnchorElement */
interface YouTubePlayerInstance {
  destroy: () => void;
  stopVideo: () => void;
  getCurrentTime: () => number;
  getDuration?: () => number;
}
interface YouTubePlayerEvent { target: YouTubePlayerInstance; }
interface YouTubeStateEvent extends YouTubePlayerEvent { data: number; }
interface YouTubeIframeApi {
  Player: new (element: HTMLIFrameElement, options: {
    host: string;
    playerVars: { origin: string; enablejsapi: number };
    events: {
    onReady: (event: YouTubePlayerEvent) => void;
    onStateChange: (event: YouTubeStateEvent) => void;
    onError: () => void;
  } }) => YouTubePlayerInstance;
}
type YouTubeWindow = typeof window & { YT?: YouTubeIframeApi; onYouTubeIframeAPIReady?: () => void };
const YOUTUBE_EMBED_HOST = 'https://www.youtube-nocookie.com';
let iframeApi: Promise<YouTubeIframeApi> | undefined;

/** Loaded only after a visitor selects a recorded-video preview. */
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
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import type { YouTubeVideo } from '../types/youtube';
import { isYouTubeVideoId, youtubeWatchUrl } from '../services/youtubeApi';

const props = defineProps<{ video: YouTubeVideo }>();
const emit = defineEmits<{ (event: 'close'): void }>();
const { t } = useI18n({ useScope: 'global' });
const frame = ref<HTMLIFrameElement | null>(null);
const closeButton = ref<HTMLButtonElement | null>(null);
const watchLink = ref<HTMLAnchorElement | null>(null);
const unavailable = ref(false);
const apiLoaded = ref(false);
const ready = ref(false);
const completed = ref(false);
const resumeAt = ref(0);
const PREVIEW_SECONDS = 60;
const canEmbed = computed(() => props.video.embeddable && props.video.liveBroadcastContent === 'none' && isYouTubeVideoId(props.video.id));
const watchUrl = computed(() => `${youtubeWatchUrl(props.video.id)}${resumeAt.value ? `&t=${resumeAt.value}s` : ''}`);
const embedUrl = computed(() => {
  if (!canEmbed.value) return undefined;
  const url = new URL(`${YOUTUBE_EMBED_HOST}/embed/${props.video.id}`);
  url.searchParams.set('autoplay', '0');
  url.searchParams.set('playsinline', '1');
  url.searchParams.set('controls', '1');
  url.searchParams.set('enablejsapi', '1');
  url.searchParams.set('end', String(PREVIEW_SECONDS));
  if (typeof window !== 'undefined') url.searchParams.set('origin', window.location.origin);
  return url.href;
});
let active = true;
let playerApi: YouTubeIframeApi | undefined;
let initialized = false;
let player: YouTubePlayerInstance | undefined;
const disposedPlayers = new WeakSet<YouTubePlayerInstance>();
let readyTimer: number | undefined;
let progressTimer: number | undefined;

function clearProgress() {
  window.clearInterval(progressTimer);
  progressTimer = undefined;
}

function destroyPlayer() {
  clearProgress();
  window.clearTimeout(readyTimer);
  readyTimer = undefined;
  const previous = player;
  player = undefined;
  if (previous) releasePlayer(previous);
}

function releasePlayer(previous: YouTubePlayerInstance) {
  if (disposedPlayers.has(previous)) return;
  disposedPlayers.add(previous);
  try { previous.stopVideo(); } catch { /* Removing the iframe also stops playback. */ }
  try { previous.destroy(); } catch { /* The iframe may already be gone. */ }
}

function markUnavailable() {
  if (!active || completed.value || unavailable.value) return;
  const restoreFocus = frame.value !== null && document.activeElement === frame.value;
  unavailable.value = true;
  ready.value = false;
  destroyPlayer();
  restorePlayerFocus(restoreFocus);
}

function restorePlayerFocus(restore: boolean) {
  if (restore) void nextTick(() => { if (active) watchLink.value?.focus({ preventScroll: true }); });
}

function finishPreview(at: number, ended = false, duration = props.video.durationSeconds) {
  if (!active || completed.value || unavailable.value) return;
  const restoreFocus = frame.value !== null && document.activeElement === frame.value;
  const shortVideo = duration !== null && duration < PREVIEW_SECONDS;
  // Native ENDED can arrive just before the exact boundary on a decoded frame.
  const reachedBoundary = at >= PREVIEW_SECONDS || ended && duration !== null && duration >= PREVIEW_SECONDS && at >= PREVIEW_SECONDS - 0.5;
  resumeAt.value = !shortVideo && reachedBoundary ? PREVIEW_SECONDS : 0;
  completed.value = true;
  ready.value = false;
  destroyPlayer();
  restorePlayerFocus(restoreFocus);
}

function progress() {
  if (!active || !ready.value || completed.value || unavailable.value) return;
  try {
    const time = player?.getCurrentTime();
    if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) throw new Error('youtube_player_unavailable');
    if (time >= PREVIEW_SECONDS) finishPreview(time);
  } catch { markUnavailable(); }
}

function onReady(event: YouTubePlayerEvent) {
  if (!active || unavailable.value || completed.value) return;
  player = event.target;
  window.clearTimeout(readyTimer);
  readyTimer = undefined;
  ready.value = true;
  progress();
}

function onStateChange(event: YouTubeStateEvent) {
  if (!active || unavailable.value || completed.value || !ready.value) return;
  clearProgress();
  if (event.data === 0) {
    try {
      const time = event.target.getCurrentTime();
      if (typeof time !== 'number' || !Number.isFinite(time) || time < 0) throw new Error('youtube_player_unavailable');
      const duration = props.video.durationSeconds ?? event.target.getDuration?.() ?? null;
      finishPreview(time, true, typeof duration === 'number' && Number.isFinite(duration) && duration >= 0 ? duration : null);
    } catch { markUnavailable(); }
  } else if (event.data === 1) {
    progress();
    if (!completed.value && !unavailable.value) progressTimer = window.setInterval(progress, 250);
  }
}

function initializePlayer(event: Event) {
  if (!active || unavailable.value || completed.value || initialized || !playerApi || !frame.value || event.currentTarget !== frame.value) return;
  // Until navigation finishes, the iframe's initial about:blank document has
  // the station origin. Attaching the API earlier sends messages to that origin.
  const frameWindow = frame.value.contentWindow;
  if (!frameWindow) return;
  try {
    if (frameWindow.location.origin !== YOUTUBE_EMBED_HOST) return;
  } catch { /* A loaded YouTube document is cross-origin and cannot be read. */ }
  initialized = true;
  try {
    const created = new playerApi.Player(frame.value, {
      host: YOUTUBE_EMBED_HOST,
      playerVars: { origin: window.location.origin, enablejsapi: 1 },
      events: { onReady, onStateChange, onError: markUnavailable },
    });
    if (!active || unavailable.value || completed.value) releasePlayer(created);
    else player = created;
  } catch { markUnavailable(); }
}

onMounted(async () => {
  closeButton.value?.focus({ preventScroll: true });
  if (!canEmbed.value) return;
  try {
    const api = await loadIframeApi();
    if (!active) return;
    playerApi = api;
    // Cover stalled frame navigation as well as an API that never becomes ready.
    readyTimer = window.setTimeout(markUnavailable, 15000);
    apiLoaded.value = true;
  } catch {
    // A preview requires its time guard; API failures leave only the direct link.
    markUnavailable();
  }
});
onBeforeUnmount(() => {
  active = false;
  destroyPlayer();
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
.preview-notice { margin: 0 0 16px; color: #4a5d82; font-size: 15px; line-height: 1.8; }
.player-loading { margin: 0 0 16px; color: #4a5d82; font-size: 14px; line-height: 1.8; }
.preview-complete { margin: 0; padding: 20px; border: 1px solid #dee5f3; border-radius: 12px; color: #25397c; background: #f5f7fc; font-size: 17px; line-height: 1.8; }
.player-error { margin: 20px 0 0; padding: 16px; border-inline-start: 3px solid #f57e20; color: #25397c; background: #fff5ed; font-size: 14px; line-height: 1.8; }
.player-fallback { display: flex; align-items: center; justify-content: space-between; gap: 18px; margin-top: 18px; }
.player-fallback p { margin: 0; color: #4a5d82; font-size: 13px; line-height: 1.8; }
.watch-link { display: inline-flex; align-items: center; gap: 8px; flex-shrink: 0; min-height: 44px; color: #25397c; font-size: 14px; font-weight: 700; text-underline-offset: 4px; }
.preview-finished .watch-link { justify-content: center; padding: 12px 20px; border-radius: 10px; color: #fff; background: #25397c; text-decoration: none; }
.youtube-player :is(a, button):focus-visible { outline: 2px solid #f57e20; outline-offset: 4px; border-radius: 8px; }
@media (max-width: 767px) {
  .youtube-player { padding: 20px; }
  .player-heading { flex-direction: column; gap: 12px; }
  .player-fallback { align-items: flex-start; flex-direction: column; gap: 8px; }
}
@media (max-width: 380px) { .youtube-player { padding: 12px; } }
</style>
