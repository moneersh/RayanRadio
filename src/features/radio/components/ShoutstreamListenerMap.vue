<script setup lang="ts">
import { computed, markRaw, nextTick, onMounted, onUnmounted, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";
import { LMap, LGeoJson, LCircleMarker, LTooltip, LControlZoom } from "@vue-leaflet/vue-leaflet";
import type { LatLngBoundsExpression, Map as LeafletMap, MapOptions, PathOptions } from "leaflet";
import type { FeatureCollection, Polygon } from "geojson";
import "leaflet/dist/leaflet.css";
import { publicAudience } from "../stores/publicAudience";
import { displayListenerCountry } from "../utils/listenerCountries";
import { listenerCountryAnchor } from "../utils/listenerMap";
import { loadListenerLand } from "../services/listener-map-geometry";
import { formatListenerEstimate } from "../utils/radioListeners";

const { t, locale } = useI18n();
const container = ref<HTMLElement | null>(null);
const map = shallowRef<LeafletMap | null>(null);
const clientReady = ref(false);
const failed = ref(false);
const selectedCode = ref("");
const land = shallowRef<FeatureCollection<Polygon>>();
const preparation = new AbortController();
const worldBounds: LatLngBoundsExpression = [[-60, -180], [85, 180]];
const options: MapOptions = {
  attributionControl: false, zoomControl: false, scrollWheelZoom: false,
  zoomSnap: 0.25, zoomDelta: 0.5, zoomAnimation: false, fadeAnimation: false,
};
const landStyle = (): PathOptions => ({ color: "#aebedc", weight: 0.7, fillColor: "#d7e2f4", fillOpacity: 1, interactive: false });
const countries = computed(() => (publicAudience.value?.countries || []).flatMap(row => {
  const country = displayListenerCountry(row);
  const code = country.resolvedCountryCode;
  const position = code ? listenerCountryAnchor(code) : null;
  return code && position && row.listeners > 0 ? [{ ...country, code, position }] : [];
}));
const selected = computed(() => countries.value.find(country => country.code === selectedCode.value));
const stale = computed(() => publicAudience.value?.stale === true);
const maximum = computed(() => Math.max(1, ...countries.value.map(country => country.listeners)));
const radius = (listeners: number) => stale.value ? 6 : 5 + 8 * Math.sqrt(listeners / maximum.value);
const count = (listeners: number) => formatListenerEstimate(stale.value ? null : listeners, locale.value);
let disposed = false;
let resizeObserver: InstanceType<typeof window.ResizeObserver> | undefined;

const resetView = () => {
  selectedCode.value = "";
  map.value?.fitBounds(worldBounds, { animate: false, padding: [10, 10] });
};
const selectCountry = (code: string) => {
  selectedCode.value = code;
  const country = countries.value.find(item => item.code === code);
  if (!country) { resetView(); return; }
  map.value?.setView(country.position, Math.max(3, map.value.getZoom()), { animate: false });
};
const onReady = async (instance: LeafletMap) => {
  map.value = instance;
  await nextTick();
  if (disposed || map.value !== instance) return;
  instance.invalidateSize();
  resetView();
  if (typeof window.ResizeObserver === "function" && container.value) {
    resizeObserver = new window.ResizeObserver(() => instance.invalidateSize({ animate: false, pan: false }));
    resizeObserver.observe(container.value);
  }
};

onMounted(async () => {
  try {
    // Preload before mounting the wrapper so navigation cannot leave a pending map initializer.
    const [, coastlines] = await Promise.all([
      import("leaflet/dist/leaflet-src.esm"),
      loadListenerLand(preparation.signal),
    ]);
    if (!disposed) {
      land.value = markRaw(coastlines);
      clientReady.value = true;
    }
  } catch {
    preparation.abort();
    if (!disposed) failed.value = true;
  }
});
onUnmounted(() => {
  disposed = true;
  preparation.abort();
  resizeObserver?.disconnect();
  map.value = null;
});
</script>

<template>
  <section
    class="listener-map-card"
    :aria-label="t('radio.listenerMap')"
  >
    <header class="listener-map-heading">
      <div>
        <h3>{{ t("radio.listenerMap") }}</h3>
        <p>{{ t("radio.listenerMapDescription") }}</p>
      </div>
      <button
        type="button"
        class="listener-map-reset"
        :disabled="!map"
        @click="resetView"
      >
        {{ t("radio.resetListenerMap") }}
      </button>
    </header>
    <div
      ref="container"
      class="listener-map-frame"
    >
      <LMap
        v-if="clientReady"
        class="listener-native-map"
        role="region"
        :aria-label="t('radio.listenerMap')"
        :use-global-leaflet="false"
        crs="EPSG4326"
        :bounds="worldBounds"
        :max-bounds="[[-90, -200], [90, 200]]"
        :min-zoom="-1"
        :max-zoom="6"
        :options="options"
        @ready="onReady"
      >
        <LGeoJson
          :geojson="land"
          :options-style="landStyle"
        />
        <LCircleMarker
          v-for="country in countries"
          :key="country.code"
          :lat-lng="country.position"
          :radius="radius(country.listeners)"
          :color="selectedCode === country.code ? '#ffffff' : '#25397c'"
          :fill-color="stale ? '#8b9bb8' : selectedCode === country.code ? '#25397c' : '#f57e20'"
          :fill-opacity="0.9"
          :weight="2"
          @click="selectCountry(country.code)"
        >
          <LTooltip direction="top">
            <span
              class="listener-map-tooltip"
              dir="auto"
            >
              <img
                v-if="country.flag"
                :src="country.flag"
                alt=""
                width="24"
                height="16"
              >
              <span>{{ country.label }}</span>
              <bdi>{{ count(country.listeners) }}</bdi>
            </span>
          </LTooltip>
        </LCircleMarker>
        <LControlZoom
          position="bottomright"
          :zoom-in-title="t('radio.mapZoomIn')"
          :zoom-out-title="t('radio.mapZoomOut')"
        />
      </LMap>
      <p
        v-if="failed || !countries.length"
        class="listener-map-empty"
        role="status"
      >
        {{ t(failed ? 'radio.widgetUnavailable' : 'radio.mapWaiting') }}
      </p>
    </div>
    <p
      v-if="stale"
      class="listener-map-delayed"
      role="status"
    >
      {{ t("radio.countriesDelayed") }}
    </p>
    <label class="listener-map-picker">
      <span>{{ t("radio.mapExplore") }}</span>
      <select
        class="listener-map-country"
        :value="selected?.code || ''"
        :disabled="!countries.length"
        @change="selectCountry(($event.target as HTMLSelectElement).value)"
      >
        <option value="">
          {{ t("radio.mapWorldView") }}
        </option>
        <option
          v-for="country in countries"
          :key="country.code"
          :value="country.code"
        >
          {{ country.label }} · {{ count(country.listeners) }}
        </option>
      </select>
    </label>
    <p
      v-if="selected"
      class="listener-map-selection"
      aria-live="polite"
    >
      <img
        v-if="selected.flag"
        :src="selected.flag"
        alt=""
        width="24"
        height="16"
      >
      <span dir="auto">{{ selected.label }}</span>
      <bdi>{{ count(selected.listeners) }}</bdi>
      <span>{{ t("radio.estimatedListeners") }}</span>
    </p>
    <footer class="listener-map-footer">
      <p>{{ t("radio.mapApproximate") }}</p>
      <span><a
        href="https://leafletjs.com/"
        target="_blank"
        rel="noopener noreferrer"
      >Leaflet</a> · <a
        href="https://www.naturalearthdata.com/about/terms-of-use/"
        target="_blank"
        rel="noopener noreferrer"
      >Natural Earth</a></span>
    </footer>
  </section>
</template>

<style scoped>
.listener-map-card { min-width: 0; padding: 18px; border: 1px solid #dce4f2; border-radius: 20px; color: #25397c; background: #fff; box-shadow: 0 12px 34px rgb(37 57 124 / 7%); }
.listener-map-heading { display: flex; align-items: start; justify-content: space-between; gap: 14px; margin-bottom: 14px; }
.listener-map-heading h3 { margin: 0; font-size: 16px; font-weight: 800; line-height: 1.6; }
.listener-map-heading p { max-width: 48ch; margin: 5px 0 0; color: #526485; font-size: 12px; line-height: 1.8; }
.listener-map-reset { flex: none; min-height: 36px; padding: 6px 10px; border: 1px solid #dce4f2; border-radius: 8px; color: #25397c; background: #f5f7fc; font: inherit; font-size: 11px; font-weight: 700; cursor: pointer; }
.listener-map-reset:hover { border-color: #f57e20; background: #fff5eb; }
.listener-map-reset:disabled { opacity: .5; cursor: default; }
.listener-map-frame { position: relative; height: 300px; overflow: hidden; isolation: isolate; border: 1px solid #dce4f2; border-radius: 12px; background: #edf3fc; }
.listener-native-map { height: 100%; width: 100%; }
.listener-map-frame :deep(.leaflet-container) { color: #25397c; background: #edf3fc; font-family: inherit; }
.listener-map-frame :deep(.leaflet-control-zoom) { overflow: hidden; border: 1px solid #c6d3eb; border-radius: 9px; box-shadow: 0 4px 12px rgb(37 57 124 / 12%); }
.listener-map-frame :deep(.leaflet-control-zoom a) { color: #25397c; background: #fff; border-color: #dce4f2; }
.listener-map-frame :deep(.leaflet-control-zoom a:hover) { color: #a8480d; background: #fff5eb; }
.listener-map-frame :deep(.leaflet-tooltip) { padding: 8px 10px; border-color: #c6d3eb; border-radius: 8px; color: #25397c; background: #fff; font: inherit; box-shadow: 0 4px 14px rgb(37 57 124 / 12%); }
.listener-map-tooltip,.listener-map-selection { display: flex; align-items: center; gap: 7px; font-size: 12px; line-height: 1.7; }
.listener-map-tooltip img,.listener-map-selection img { flex: none; object-fit: contain; border-radius: 2px; }
.listener-map-tooltip bdi,.listener-map-selection bdi { color: #a8480d; font-weight: 800; }
.listener-map-selection { margin: 10px 0 0; flex-wrap: wrap; color: #526485; }
.listener-map-empty { position: absolute; z-index: 500; inset-inline: 16px; top: 42%; margin: 0; padding: 10px 14px; border-radius: 10px; color: #526485; background: rgb(255 255 255 / 94%); font-size: 12px; line-height: 1.8; text-align: center; pointer-events: none; }
.listener-map-picker { display: flex; align-items: center; gap: 10px; margin-top: 12px; color: #526485; font-size: 12px; font-weight: 700; }
.listener-map-country { flex: 1; min-width: 0; min-height: 38px; padding: 7px 10px; border: 1px solid #dce4f2; border-radius: 8px; color: #25397c; background: #f5f7fc; font: inherit; }
.listener-map-delayed { margin: 10px 0 0; color: #526485; font-size: 12px; line-height: 1.8; }
.listener-map-footer { display: flex; justify-content: space-between; flex-wrap: wrap; gap: 4px 12px; margin-top: 10px; color: #60718d; font-size: 10px; line-height: 1.8; }
.listener-map-footer p { margin: 0; }
.listener-map-footer a { color: #526485; text-decoration: underline; text-underline-offset: 2px; }
.listener-map-card :is(button,select,a):focus-visible { outline: 2px solid #f57e20; outline-offset: 3px; border-radius: 4px; }
@media (max-width: 639px) { .listener-map-card { padding: 16px; border-radius: 16px; }.listener-map-heading h3 { font-size: 15px; } }
</style>
