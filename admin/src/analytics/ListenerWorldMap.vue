<script setup lang="ts">
import { computed, ref } from 'vue';
import { countryAnchors, landPaths } from './worldMapData';
import { formatCount } from './report';
import { countryDisplayName } from './countryPresentation';
import type { ListenerCountry } from './radioReport';

const props = defineProps<{ countries: ListenerCountry[]; totalListeners: number | null; unknownListeners: number | null; available: boolean }>();
const sort = ref('listeners');
const selected = ref<string | null>(null);
const displayCountries = computed(() => props.countries.map(country => ({ ...country, name: countryDisplayName(country.name, country.code) })));
const sorted = computed(() => [...displayCountries.value].sort((a, b) => sort.value === 'name' ? a.name.localeCompare(b.name) : b.listeners - a.listeners || a.name.localeCompare(b.name)));
const markers = computed(() => displayCountries.value.flatMap(country => {
  const point = countryAnchors[country.code];
  return point && country.listeners > 0 ? [{ ...country, x: (point.longitude + 180) * 960 / 360, y: (90 - point.latitude) * 480 / 180 }] : [];
}));
const selectedCountry = computed(() => displayCountries.value.find(country => country.code === selected.value));
const unplotted = computed(() => props.countries.filter(country => !countryAnchors[country.code]).length);
const maximum = computed(() => Math.max(1, ...markers.value.map(country => country.listeners)));
const radius = (listeners: number) => 5 + 13 * Math.sqrt(listeners / maximum.value);
const share = (listeners: number) => props.totalListeners ? `${Math.round(listeners / props.totalListeners * 100)}%` : '—';
const connections = (listeners: number) => `${formatCount(listeners)} ${listeners === 1 ? 'connection' : 'connections'}`;
</script>

<template>
  <div class="listener-geography">
    <div class="listener-map-frame">
      <svg
        class="listener-map"
        viewBox="0 0 960 480"
        role="group"
        aria-labelledby="listener-map-title listener-map-description"
      >
        <title id="listener-map-title">Current listener connections by country</title>
        <desc id="listener-map-description">Country markers show aggregate connections, not individual locations. Focus or select a marker to read its count. The country table below contains the same figures.</desc>
        <rect
          width="960"
          height="480"
          rx="12"
          class="map-ocean"
        />
        <g
          class="map-graticule"
          aria-hidden="true"
        ><path d="M0 120H960M0 240H960M0 360H960M240 0V480M480 0V480M720 0V480" /></g>
        <g
          class="map-land"
          fill-rule="evenodd"
          aria-hidden="true"
        ><path
          v-for="(path, index) in landPaths"
          :key="index"
          :d="path"
        /></g>
        <g
          v-for="country in markers"
          :key="country.code"
          class="country-marker"
          :class="{ selected: selected === country.code }"
          role="button"
          tabindex="0"
          :aria-label="`${country.name}: ${connections(country.listeners)}`"
          :aria-pressed="selected === country.code"
          @focus="selected = country.code"
          @click="selected = country.code"
          @keydown.enter.prevent="selected = country.code"
          @keydown.space.prevent="selected = country.code"
        >
          <title>{{ country.name }}: {{ connections(country.listeners) }}</title>
          <circle
            :cx="country.x"
            :cy="country.y"
            r="25"
            class="marker-target"
          />
          <circle
            :cx="country.x"
            :cy="country.y"
            :r="radius(country.listeners)"
            class="marker-dot"
          />
        </g>
      </svg>
      <p
        v-if="!available"
        class="map-empty"
      >
        Country map is waiting for listener data.
      </p>
      <p
        v-else-if="totalListeners === 0"
        class="map-empty"
      >
        No listener connections in this snapshot.
      </p>
      <p
        v-else-if="!markers.length"
        class="map-empty"
      >
        No country locations are available for this snapshot.
      </p>
    </div>
    <div class="map-legend">
      <span
        class="legend-circle"
        aria-hidden="true"
      /><span>Circle size shows listener connections in a country.</span>
      <span
        class="legend-circle legend-selected"
        aria-hidden="true"
      /><span>Selected country</span>
    </div>
    <p
      class="map-selection"
      aria-live="polite"
    >
      {{ selectedCountry ? `${selectedCountry.name}: ${connections(selectedCountry.listeners)} (${share(selectedCountry.listeners)} of this snapshot)` : 'Select a country marker or use the table below.' }}
    </p>
    <p
      v-if="unplotted"
      class="map-note"
    >
      {{ unplotted }} {{ unplotted === 1 ? 'country has' : 'countries have' }} no map anchor at this scale. All reported countries remain in the table.
    </p>
    <div class="country-table-heading">
      <h4>Countries</h4><label>Sort by<select v-model="sort"><option value="listeners">Connections</option><option value="name">Country name</option></select></label>
    </div>
    <div class="country-table-scroll">
      <table class="country-table">
        <caption class="visually-hidden">
          Listener connections by country
        </caption><thead>
          <tr>
            <th scope="col">
              Country
            </th><th scope="col">
              Connections
            </th><th scope="col">
              Share
            </th>
          </tr>
        </thead><tbody>
          <tr
            v-for="country in sorted"
            :key="country.code"
            :class="{ selected: selected === country.code }"
          >
            <th scope="row">
              <button
                type="button"
                @click="selected = country.code"
              >
                {{ country.name }} <span>{{ country.code }}</span>
              </button>
            </th><td>{{ formatCount(country.listeners) }}</td><td>{{ share(country.listeners) }}</td>
          </tr><tr v-if="available">
            <th scope="row">
              Unknown country
            </th><td>{{ formatCount(unknownListeners) }}</td><td>{{ unknownListeners === null ? '—' : share(unknownListeners) }}</td>
          </tr><tr v-if="!available">
            <td
              colspan="3"
              class="table-empty"
            >
              Country breakdown unavailable
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <p class="map-credit">
      Map: <a
        href="https://www.naturalearthdata.com/"
        target="_blank"
        rel="noopener noreferrer"
      >Natural Earth</a>, public domain. Markers represent countries, not listener addresses.
    </p>
  </div>
</template>

<style scoped>
.listener-geography { min-width: 0; }
.listener-map-frame { position: relative; min-width: 0; margin-top: 20px; }
.listener-map { display: block; width: 100%; height: auto; border: 1px solid #dde6f0; border-radius: 12px; }
.map-ocean { fill: #f3f7fc; }.map-graticule path { fill: none; stroke: #e3eaf4; stroke-width: 1; }.map-land { fill: #d5e0ed; stroke: #bdccdf; stroke-width: .55; }
.country-marker { cursor: pointer; outline: none; }.marker-target { fill: transparent; }.marker-dot { fill: #25397c; fill-opacity: .75; stroke: #fff; stroke-width: 2; }.country-marker:hover .marker-dot,.country-marker:focus .marker-dot,.country-marker.selected .marker-dot { fill: #e16b13; fill-opacity: 1; stroke: #8b3e09; stroke-width: 2.5; }.country-marker:focus .marker-target { fill: #f57e2022; stroke: #f57e20; stroke-width: 2; }
.map-empty { position: absolute; inset: 50% 16px auto; transform: translateY(-50%); max-width: 38ch; margin: auto; padding: 12px 16px; border: 1px solid #dbe3ef; border-radius: 8px; background: #fffffff2; color: #536680; text-align: center; font-size: .875rem; line-height: 1.7; }
.map-legend { display: flex; align-items: center; flex-wrap: wrap; gap: 10px; margin-top: 14px; color: #60738f; font-size: .875rem; line-height: 1.7; }.legend-circle { width: 12px; height: 12px; flex-shrink: 0; border-radius: 50%; background: #25397c; }.legend-selected { background: #e16b13; margin-left: 8px; }.map-selection,.map-note,.map-credit { margin: 10px 0 0; color: #60738f; font-size: .875rem; line-height: 1.8; }.map-selection { min-height: 3.6em; }.map-credit { margin-top: 18px; font-size: .75rem; }.map-credit a { text-underline-offset: 3px; }
.country-table-heading { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 14px; margin-top: 20px; }.country-table-heading h4 { margin: 0; color: #34496d; font-size: 1rem; }.country-table-heading label { display: flex; align-items: center; gap: 10px; color: #60738f; font-size: .875rem; }.country-table-heading select { min-height: 44px; max-width: 160px; padding: 9px 28px 9px 10px; border: 1px solid #ccd8e8; border-radius: 7px; color: #34496d; background: white; font: inherit; }
.country-table-scroll { max-height: 360px; overflow: auto; margin-top: 12px; }.country-table { width: 100%; border-collapse: collapse; color: #465d80; font-size: .875rem; line-height: 1.7; }.country-table th,.country-table td { border-bottom: 1px solid #e4eaf3; padding: 10px 12px; text-align: end; font-variant-numeric: tabular-nums; }.country-table th:first-child { text-align: start; }.country-table thead th { position: sticky; top: 0; z-index: 1; color: #60738f; background: #f5f8fc; font-weight: 600; }.country-table tbody th { font-weight: 500; }.country-table tbody th button { display: block; min-height: 44px; width: 100%; border: 0; padding: 5px 0; color: inherit; background: none; font: inherit; text-align: start; }.country-table tbody th span { color: #7d8da5; margin-left: 7px; font-size: .75rem; }.country-table tr.selected { background: #fff4e9; }.country-table .table-empty { padding: 25px 12px; color: #75859e; text-align: center; }
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; padding: 0; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
@media (max-width: 500px) { .map-empty { font-size: .8125rem; padding: 8px 10px; }.country-table th,.country-table td { padding-inline: 8px; }.map-selection { min-height: 0; } }
</style>
