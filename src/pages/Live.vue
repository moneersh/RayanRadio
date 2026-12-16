<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import { useEventListener } from "@vueuse/core";
import SmartShare from "../components/sharing/SmartShare.vue";
import RadioSchedule from "../components/radio/RadioSchedule.vue";
import ListenerCountries from "../components/radio/ListenerCountries.vue";
import ShoutstreamStatus from "../components/radio/ShoutstreamStatus.vue";
import { radioConfig } from "../config/radio";
import { usePlayerStore } from "../store/usePlayerStore";
import { useSiteStore } from "../store/useSiteStore";
import { useRadioToggle } from "../composables/useRadioToggle";
import { useRandomBackground } from "../composables/useRandomBackground";
import { useSeo } from "../composables/useSeo";
import { localizedPath } from "../seo/site";
import { trackRadioEvent } from "../utils/analytics";

type ScheduleTab = "today" | "week";

const route = useRoute();
const { t, locale } = useI18n();
const playerStore = usePlayerStore();
const siteStore = useSiteStore();
const { currentBackground } = useRandomBackground();
const { radioActive, radioActionLabel, radioIcon, toggleRadioPlayback } = useRadioToggle(() => t("share.liveTitle"));
const scheduleTab = ref<ScheduleTab>(route.query.schedule === "week" ? "week" : "today");
let statusViewed = false;
let statusErrored = false;
let scheduleViewed = false;
let countriesViewed = false;
let widgetErrorTracked = false;
let sharedAnchorUntouched = true;

useEventListener(["wheel", "pointerdown", "keydown"], () => {
  sharedAnchorUntouched = false;
}, { passive: true, once: true });

const stationName = computed(() => locale.value === "ar"
  ? siteStore.settings.siteName || "راديو الريان"
  : siteStore.settings.siteNameEn || "Rayan FM");
const scheduleShareUrl = computed(() => {
  const url = new URL(localizedPath("/live", locale.value), radioConfig.website);
  if (scheduleTab.value === "week") url.searchParams.set("schedule", "week");
  url.hash = "radio-schedule";
  return url.href;
});
const countriesShareUrl = computed(() => new URL(
  localizedPath("/live#radio-countries", locale.value), radioConfig.website,
).href);
const effectiveVolume = computed(() => playerStore.isMuted ? 0 : playerStore.volume);
const liveStatus = computed(() => {
  if (playerStore.isPlaying) return t("player.onAir");
  if (playerStore.isLoading) return t("player.connecting");
  if (playerStore.hasPlayIntent) return t("player.loading");
  return t("player.pressPlay");
});

useSeo();

const changeVolume = (event: Event) => {
  playerStore.setVolume(Number((event.target as HTMLInputElement).value));
};
const toggleMute = () => playerStore.setMuted(!playerStore.isMuted);
const handlePlay = () => { void toggleRadioPlayback(); };
const setScheduleTab = (tab: ScheduleTab) => {
  if (scheduleTab.value === tab) return;
  scheduleTab.value = tab;
  trackRadioEvent("radio_schedule_tab_change");
};
const onScheduleLoad = () => {
  if (scheduleViewed) return;
  scheduleViewed = true;
  // The schedule's first render changes the height above the shared listener section.
  if (route.hash === "#radio-countries" && sharedAnchorUntouched) {
    void nextTick(() => {
      if (sharedAnchorUntouched) {
        document.getElementById("radio-countries")?.scrollIntoView({ block: "start", behavior: "smooth" });
      }
    });
  }
  trackRadioEvent("radio_schedule_view");
};
const onScheduleError = () => {
  if (widgetErrorTracked) return;
  widgetErrorTracked = true;
  trackRadioEvent("radio_widget_error");
};
const onCountriesLoad = () => {
  if (countriesViewed) return;
  countriesViewed = true;
  trackRadioEvent("radio_country_stats_view");
};
const onCountriesError = () => {
  if (widgetErrorTracked) return;
  widgetErrorTracked = true;
  trackRadioEvent("radio_widget_error");
};
const onDirectStreamOpen = () => trackRadioEvent("radio_direct_stream_open");
const onProgramsClick = () => trackRadioEvent("radio_programs_click");
const onStatusLoad = () => {
  if (statusViewed) return;
  statusViewed = true;
  trackRadioEvent("radio_status_view");
};
const onStatusError = () => {
  if (statusErrored) return;
  statusErrored = true;
  trackRadioEvent("radio_status_error");
};

watch(() => route.query.schedule, value => {
  scheduleTab.value = value === "week" ? "week" : "today";
});

onMounted(() => {
  trackRadioEvent("radio_shared_visit");
  if (route.query.play !== "1") return;
  void nextTick(() => {
    void playerStore.playLiveStream();
  });
});
</script>

<template>
  <section
    class="live-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <div
      class="live-hero"
      :style="{ backgroundImage: `url('${currentBackground}')` }"
    >
      <div
        class="live-hero-shade"
        aria-hidden="true"
      />
      <div class="live-hero-inner container mx-auto">
        <div class="live-copy">
          <p class="live-eyebrow">
            RAYAN FM · 90.2
          </p>
          <h1>{{ t("share.liveTitle") }}</h1>
          <p class="live-description">
            {{ t("share.liveDescription") }}
          </p>
          <div class="live-actions">
            <button
              type="button"
              class="live-play-button"
              :aria-pressed="radioActive"
              @click="handlePlay"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="currentColor"
                aria-hidden="true"
              ><path :d="radioIcon" /></svg>
              {{ radioActionLabel }}
            </button>
            <SmartShare
              id="rayan-fm-live"
              type="live"
              :title="radioConfig.name"
              :description="radioConfig.description"
              :url="radioConfig.listenUrl"
              :stream-url="radioConfig.directUrl"
              :image="radioConfig.artwork"
              variant="button"
            />
            <SmartShare
              id="rayan-fm-direct-stream"
              type="live"
              :title="radioConfig.name"
              :description="radioConfig.description"
              :url="radioConfig.directUrl"
              :stream-url="radioConfig.directUrl"
              :image="radioConfig.artwork"
              :label="t('share.shareStream')"
              variant="button"
            />
          </div>
        </div>

        <div class="live-console">
          <div class="live-console-head">
            <div
              class="live-status"
              role="status"
              aria-live="polite"
            >
              <span
                class="live-status-dot"
                aria-hidden="true"
              />
              {{ liveStatus }}
            </div>
            <span
              class="live-frequency"
              dir="ltr"
            >FM 90.2</span>
          </div>
          <div class="live-now-playing">
            <ShoutstreamStatus
              :fallback-title="playerStore.currentTrackTitle"
              :fallback-station="stationName"
              @load="onStatusLoad"
              @error="onStatusError"
            />
          </div>
          <div class="live-volume">
            <button
              type="button"
              :aria-label="t(effectiveVolume === 0 ? 'player.unmute' : 'player.mute')"
              :aria-pressed="effectiveVolume === 0"
              @click="toggleMute"
            >
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.7"
                stroke-linecap="round"
                aria-hidden="true"
              >
                <path d="M11 5 6 9H3v6h3l5 4z" />
                <path
                  v-if="effectiveVolume === 0"
                  d="m16 9 5 6m0-6-5 6"
                />
                <path
                  v-else
                  d="M15 8a6 6 0 0 1 0 8m3-11a10 10 0 0 1 0 14"
                />
              </svg>
            </button>
            <input
              type="range"
              min="0"
              max="1"
              step="0.01"
              dir="ltr"
              :value="effectiveVolume"
              :style="{ '--volume': `${effectiveVolume * 100}%` }"
              :aria-label="t('player.volume')"
              @input="changeVolume"
            >
          </div>
          <a
            class="direct-stream-link"
            :href="radioConfig.directUrl"
            target="_blank"
            rel="noopener noreferrer"
            @click="onDirectStreamOpen"
          >
            {{ t("share.openStream") }}
          </a>
        </div>
      </div>
    </div>

    <section
      id="radio-schedule"
      class="live-schedule py-14 sm:py-16"
      aria-labelledby="radio-schedule-title"
    >
      <div class="container mx-auto px-5 sm:px-6">
        <div class="mb-8 flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p class="live-section-eyebrow">
              RAYAN FM · 90.2
            </p>
            <h2
              id="radio-schedule-title"
              class="text-3xl font-extrabold text-rayan-blue sm:text-4xl"
            >
              {{ t("radio.schedule") }}
            </h2>
            <p class="mt-3 text-sm font-semibold text-rayan-blue/65">
              {{ t("radio.timezone") }}
            </p>
          </div>
          <div class="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div
              class="inline-flex w-full rounded-xl border border-rayan-blue/10 bg-white p-1 shadow-sm sm:w-auto"
              role="tablist"
              :aria-label="t('radio.schedule')"
            >
              <button
                type="button"
                role="tab"
                class="schedule-tab"
                :class="{ 'is-active': scheduleTab === 'today' }"
                :aria-selected="scheduleTab === 'today'"
                aria-controls="radio-schedule-panel"
                @click="setScheduleTab('today')"
              >
                {{ t("radio.today") }}
              </button>
              <button
                type="button"
                role="tab"
                class="schedule-tab"
                :class="{ 'is-active': scheduleTab === 'week' }"
                :aria-selected="scheduleTab === 'week'"
                aria-controls="radio-schedule-panel"
                @click="setScheduleTab('week')"
              >
                {{ t("radio.week") }}
              </button>
            </div>
            <SmartShare
              id="rayan-fm-schedule"
              type="page"
              :title="`${t('radio.schedule')} | ${stationName}`"
              :description="t('radio.timezone')"
              :url="scheduleShareUrl"
              :image="radioConfig.artwork"
              variant="button"
            />
          </div>
        </div>

        <div
          id="radio-schedule-panel"
          role="tabpanel"
        >
          <RadioSchedule
            :range="scheduleTab"
            @load="onScheduleLoad"
            @error="onScheduleError"
          />
        </div>
      </div>
    </section>

    <section
      id="radio-countries"
      class="live-countries py-14 sm:py-16"
      aria-labelledby="radio-countries-title"
    >
      <div class="container mx-auto px-5 sm:px-6">
        <div class="mb-8 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div class="max-w-3xl">
            <p class="live-section-eyebrow">
              RAYAN FM · 90.2
            </p>
            <h2
              id="radio-countries-title"
              class="text-3xl font-extrabold text-rayan-blue sm:text-4xl"
            >
              {{ t("radio.countries") }}
            </h2>
            <p class="mt-3 text-base leading-8 text-rayan-blue/65">
              {{ t("radio.countriesDescription") }}
            </p>
          </div>
          <SmartShare
            id="rayan-fm-countries"
            type="page"
            :title="`${t('radio.countries')} | ${stationName}`"
            :description="t('radio.countriesDescription')"
            :url="countriesShareUrl"
            :image="radioConfig.artwork"
            variant="button"
          />
        </div>
        <ListenerCountries
          @load="onCountriesLoad"
          @error="onCountriesError"
        />
      </div>
    </section>

    <section class="live-programs-link py-10">
      <div class="container mx-auto flex flex-col items-start justify-between gap-5 px-5 sm:flex-row sm:items-center sm:px-6">
        <div>
          <h2 class="text-2xl font-extrabold text-rayan-blue">
            {{ t("radio.programsLink") }}
          </h2>
          <p class="mt-2 text-sm leading-7 text-rayan-blue/65">
            {{ t("radio.programsDescription") }}
          </p>
        </div>
        <router-link
          :to="localizedPath('/programs', locale)"
          class="live-program-link"
          @click="onProgramsClick"
        >
          {{ t("radio.programsLink") }}
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            aria-hidden="true"
          ><path d="m9 5 7 7-7 7" /></svg>
        </router-link>
      </div>
    </section>
  </section>
</template>

<style scoped>
.live-page { color: #25397c; background: #f5f7fc; }
.live-hero { position: relative; background-size: cover; background-position: center; background-color: #25397c; color: #fff; isolation: isolate; }
.live-hero-shade { position: absolute; inset: 0; z-index: -1; background: linear-gradient(100deg, rgb(15 29 71 / 96%), rgb(37 57 124 / 84%) 58%, rgb(26 77 159 / 68%)); }
[dir="rtl"] .live-hero-shade { background: linear-gradient(260deg, rgb(15 29 71 / 96%), rgb(37 57 124 / 84%) 58%, rgb(26 77 159 / 68%)); }
.live-hero-inner { display: grid; grid-template-columns: minmax(0, 1.35fr) minmax(320px, .65fr); align-items: center; gap: clamp(32px, 7vw, 96px); min-height: 620px; padding-block: 72px; padding-inline: 24px; }
.live-copy { max-width: 690px; }
.live-eyebrow, .live-section-eyebrow { margin: 0 0 18px; color: #ffb47b; font: 800 12px/1.5 "Inter", "Segoe UI", sans-serif; letter-spacing: .14em; }
.live-copy h1 { margin: 0; font-size: clamp(40px, 6vw, 72px); font-weight: 800; line-height: 1.2; letter-spacing: -.03em; }
[dir="rtl"] .live-copy h1 { letter-spacing: 0; }
.live-description { max-width: 58ch; margin: 22px 0 0; color: #e1e8f7; font-size: clamp(16px, 2vw, 19px); line-height: 1.9; }
.live-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; margin-top: 32px; }
.live-play-button { display: inline-flex; align-items: center; justify-content: center; gap: 9px; min-height: 48px; padding: 11px 22px; border: 0; border-radius: 12px; background: #f57e20; color: #172656; font: inherit; font-size: 14px; font-weight: 800; cursor: pointer; box-shadow: 0 8px 24px rgb(0 0 0 / 14%); }
.live-play-button:hover { background: #ffa356; }
.live-actions :deep(.smart-share-trigger) { min-height: 48px; color: #fff; border-color: rgb(255 255 255 / 32%); background: rgb(255 255 255 / 7%); }
.live-actions :deep(.smart-share-trigger:hover) { border-color: #fff; background: rgb(255 255 255 / 13%); }
.live-console { padding: clamp(22px, 4vw, 32px); border: 1px solid rgb(255 255 255 / 24%); border-radius: 24px; background: linear-gradient(145deg, rgb(255 255 255 / 14%), rgb(255 255 255 / 5%)); box-shadow: 0 18px 44px rgb(0 0 0 / 16%); backdrop-filter: blur(14px); }
.live-console-head { display: flex; align-items: center; justify-content: space-between; gap: 16px; margin-bottom: 22px; }
.live-status { display: inline-flex; align-items: center; gap: 8px; color: #e1e8f7; font-size: 12px; font-weight: 700; }
.live-status-dot { width: 8px; height: 8px; border-radius: 50%; background: #f57e20; box-shadow: 0 0 0 5px rgb(245 126 32 / 16%); }
.live-frequency { color: #ffb47b; font: 700 12px/1.5 "Inter", "Segoe UI", sans-serif; letter-spacing: .08em; }
.live-now-playing { text-align: center; }
.live-now-playing p { margin: 0 0 6px; color: #dce5f7; font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; }
.live-now-playing h2 { margin: 0; color: #fff; font-size: 20px; line-height: 1.5; }
.live-now-playing span { display: block; margin-top: 4px; color: #dce5f7; font-size: 13px; }
.live-volume { display: grid; grid-template-columns: 44px minmax(0, 1fr); align-items: center; gap: 12px; margin-top: 22px; }
.live-volume button { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 1px solid rgb(255 255 255 / 24%); border-radius: 12px; background: rgb(255 255 255 / 7%); color: #fff; cursor: pointer; }
.live-volume input { width: 100%; height: 44px; appearance: none; border: 0; background: transparent; cursor: pointer; }
.live-volume input::-webkit-slider-runnable-track { height: 4px; border-radius: 4px; background: linear-gradient(to right, #ffb47b var(--volume, 80%), rgb(255 255 255 / 24%) var(--volume, 80%)); }
.live-volume input::-moz-range-track { height: 4px; border-radius: 4px; background: linear-gradient(to right, #ffb47b var(--volume, 80%), rgb(255 255 255 / 24%) var(--volume, 80%)); }
.live-volume input::-webkit-slider-thumb { width: 15px; height: 15px; margin-top: -5px; appearance: none; border: 3px solid #fff; border-radius: 50%; background: #f57e20; }
.live-volume input::-moz-range-thumb { width: 15px; height: 15px; border: 3px solid #fff; border-radius: 50%; background: #f57e20; }
.direct-stream-link { display: flex; align-items: center; justify-content: center; min-height: 44px; margin-top: 14px; padding: 10px 14px; border: 1px solid rgb(255 255 255 / 24%); border-radius: 12px; color: #fff; font-size: 13px; font-weight: 700; text-decoration: none; }
.direct-stream-link:hover { border-color: #ffb47b; background: rgb(255 255 255 / 8%); }
.live-schedule { background: #fff; border-top: 1px solid #dee5f3; }
.live-countries { scroll-margin-top: 112px; background: #f5f7fc; border-top: 1px solid #dee5f3; }
.live-section-eyebrow { margin-bottom: 12px; color: #a8480d; }
.schedule-tab { flex: 1; min-height: 44px; padding: 8px 16px; border: 0; border-radius: 9px; color: #526485; background: transparent; font: inherit; font-size: 13px; font-weight: 700; cursor: pointer; }
.schedule-tab.is-active { color: #fff; background: #25397c; }
.widget-error { display: grid; min-height: 260px; place-items: center; padding: 24px; border: 1px solid #dce4f2; border-radius: 16px; background: #fff; color: #526485; text-align: center; }
.widget-error p { margin: 0; font-size: 15px; font-weight: 700; }
.live-programs-link { background: #fff; border-top: 1px solid #dee5f3; }
.live-program-link { display: inline-flex; align-items: center; gap: 8px; min-height: 46px; padding: 10px 18px; border: 1px solid #cfd9ec; border-radius: 12px; color: #25397c; background: #f5f7fc; font-size: 14px; font-weight: 800; text-decoration: none; }
.live-program-link:hover { border-color: #f57e20; background: #fff0e4; }
[dir="rtl"] .live-program-link svg { transform: rotate(180deg); }
.live-page :is(button, a, input):focus-visible { outline: 2px solid #f57e20; outline-offset: 3px; }
@media (max-width: 900px) {
  .live-hero-inner { grid-template-columns: minmax(0, 1fr); min-height: auto; padding-block: 56px; }
  .live-copy { max-width: 760px; }
  .live-console { width: min(100%, 560px); margin-inline: auto; }
}
@media (max-width: 639px) {
  .live-hero-inner { padding: 42px 20px 48px; }
  .live-copy h1 { font-size: clamp(34px, 10vw, 48px); }
  .live-description { font-size: 15px; }
  .live-actions { align-items: stretch; flex-direction: column; }
  .live-play-button, .live-actions :deep(.smart-share-trigger) { width: 100%; }
  .live-console { padding: 20px; border-radius: 18px; }
}
@media (prefers-reduced-motion: reduce) {
  .live-page * { transition: none !important; }
}
</style>
