<script setup lang="ts">
import { computed, onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import FlagIcon, { getAllCountryCodes, getCountryName, isValidCountryCode, type CountryCode } from "vue3-flag-icons";
import "flag-icons/css/flag-icons.min.css";
import { radioConfig } from "../config/radio";
import { useRadioRefresh } from "../composables/useRadioRefresh";
import { formatListenerEstimate } from "../utils/radioListeners";
import { getAssetPath } from "../../../utils/assets";

interface ListenerCountry {
  country: string;
  listeners: number;
  countryCode?: string;
}

const emit = defineEmits<{ load: []; error: [] }>();
const { t, locale } = useI18n();
const countries = ref<ListenerCountry[]>([]);
const loading = ref(true);
const failed = ref(false);
const failedFlags = ref(new Set<string>());
let controller: AbortController | null = null;
let active = true;
const countryLabel = (country: string) => country.trim().toLowerCase() === "syria" ? "Suwayda" : country;
const countryNameKey = (name: string) => name.normalize("NFKD").toLowerCase().replace(/[^a-z0-9]/g, "");
// Older deployed country feeds contain names and counts without ISO codes.
const flagCodesByName = new Map(getAllCountryCodes()
  .filter(code => /^[a-z]{2}$/.test(code) && code !== "xx")
  .map(code => [countryNameKey(getCountryName(code)), code as CountryCode]));
flagCodesByName.set("turkey", "tr");
flagCodesByName.set("turkiye", "tr");
flagCodesByName.set("thenetherlands", "nl");
const displayCountries = computed(() => countries.value.map(country => {
  const code = typeof country.countryCode === "string" ? country.countryCode.trim().toLowerCase() : "";
  const golan = code === "il" || /^(?:israel|isreal|golan heights|إسرائيل|اسرائيل|هضبة الجولان)$/iu.test(country.country.trim());
  const label = golan ? "Golan Heights" : countryLabel(country.country);
  const suwayda = label.trim().toLowerCase() === "suwayda";
  const druzeFlag = suwayda || golan;
  const flagCode = /^[a-z]{2}$/.test(code) && isValidCountryCode(code)
    ? code as CountryCode : flagCodesByName.get(countryNameKey(country.country)) || null;
  return {
    ...country,
    label,
    flag: druzeFlag ? getAssetPath("assets/flags/suwayda.svg") : null,
    flagCode: druzeFlag ? null : flagCode,
  };
}));
const onFlagError = (flag: string | null) => {
  if (flag) failedFlags.value.add(flag);
};

const load = async (background = false) => {
  controller?.abort();
  controller = new AbortController();
  const requestController = controller;
  const timeout = setTimeout(() => requestController.abort(), 10000);
  if (!background) {
    loading.value = true;
    failed.value = false;
  }
  const read = async () => {
    const response = await fetch(radioConfig.countriesUrl, {
      method: "GET",
      credentials: "omit",
      cache: "no-store",
      headers: { Accept: "application/json" },
      signal: requestController.signal,
    });
    if (!response.ok) throw new Error("Country statistics unavailable");
    const value = await response.json() as { countries?: ListenerCountry[] };
    if (!value || !Array.isArray(value.countries)) throw new Error("Country statistics invalid");
    return value.countries.filter(item =>
      item && typeof item.country === "string" && item.country.trim()
      && Number.isSafeInteger(item.listeners) && item.listeners >= 0,
    ).slice(0, 10);
  };
  try {
    let parsed: ListenerCountry[];
    try {
      parsed = await read();
    } catch {
      await new Promise(resolve => setTimeout(resolve, 750));
      parsed = await read();
    }
    if (!active || requestController !== controller) return;
    countries.value = parsed;
    failedFlags.value.clear();
    loading.value = false;
    failed.value = false;
    emit("load");
  } catch {
    if (!active || requestController !== controller) return;
    countries.value = [];
    loading.value = false;
    failed.value = true;
    emit("error");
  } finally {
    clearTimeout(timeout);
  }
};

void load();
useRadioRefresh(() => load(true));

onUnmounted(() => {
  active = false;
  controller?.abort();
});
</script>

<template>
  <section class="listener-countries">
    <p
      v-if="loading"
      class="listener-countries-message"
      role="status"
    >
      {{ t("radio.loadingCountries") }}
    </p>
    <p
      v-else-if="failed"
      class="listener-countries-message"
      role="alert"
    >
      {{ t("radio.widgetUnavailable") }}
    </p>
    <p
      v-else-if="!countries.length"
      class="listener-countries-message"
      role="status"
    >
      {{ t("radio.countriesEmpty") }}
    </p>
    <ol
      v-else
      class="listener-countries-list"
    >
      <li
        v-for="country in displayCountries"
        :key="country.country"
      >
        <span
          class="listener-country-flag"
          aria-hidden="true"
        >
          <img
            v-if="country.flag && !failedFlags.has(country.flag)"
            :src="country.flag"
            alt=""
            width="42"
            height="28"
            loading="lazy"
            decoding="async"
            referrerpolicy="no-referrer"
            @error="onFlagError(country.flag)"
          >
          <FlagIcon
            v-else-if="country.flagCode"
            :code="country.flagCode"
            :size="28"
            :title="country.label"
          />
          <svg
            v-else
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.5"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
            />
            <path d="M3 12h18M12 3a17 17 0 0 1 0 18 17 17 0 0 1 0-18Z" />
          </svg>
        </span>
        <span dir="auto">{{ country.label }}</span>
        <bdi dir="ltr">{{ formatListenerEstimate(country.listeners, locale) }}</bdi>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.listener-countries { overflow: hidden; border: 1px solid #dce4f2; border-radius: 20px; background: #fff; box-shadow: 0 12px 34px rgb(37 57 124 / 7%); }
.listener-countries-list { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
.listener-countries-list li { display: grid; grid-template-columns: 42px minmax(0, 1fr) auto; align-items: center; gap: 14px; min-height: 58px; padding: 10px 18px; border-top: 1px solid #edf1f8; color: #25397c; font-size: 14px; font-weight: 700; }
.listener-countries-list li:first-child { border-top: 0; }
.listener-country-flag { display: grid; place-items: center; width: 42px; height: 32px; overflow: hidden; border: 1px solid #dce4f2; border-radius: 4px; color: #526485; background: #f5f7fc; }
.listener-country-flag img { display: block; width: 100%; height: 100%; object-fit: contain; }
.listener-country-flag svg { width: 22px; height: 22px; }
.listener-countries-list bdi { color: #a8480d; font-size: 13px; }
.listener-countries-message { display: grid; min-height: 220px; place-items: center; margin: 0; padding: 24px; color: #526485; font-size: 15px; font-weight: 700; text-align: center; }
</style>
