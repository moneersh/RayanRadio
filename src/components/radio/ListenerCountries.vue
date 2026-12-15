<script setup lang="ts">
import { onUnmounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { radioConfig } from "../../config/radio";

interface ListenerCountry {
  country: string;
  listeners: number;
}

const emit = defineEmits<{ load: []; error: [] }>();
const { t } = useI18n();
const countries = ref<ListenerCountry[]>([]);
const loading = ref(true);
const failed = ref(false);
let controller: AbortController | null = null;
let active = true;

const load = async () => {
  controller?.abort();
  controller = new AbortController();
  const requestController = controller;
  const timeout = setTimeout(() => requestController.abort(), 10000);
  loading.value = true;
  failed.value = false;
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
    loading.value = false;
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
        v-for="(country, index) in countries"
        :key="country.country"
      >
        <span
          class="listener-countries-rank"
          dir="ltr"
        >{{ index + 1 }}</span>
        <span dir="auto">{{ country.country }}</span>
        <bdi dir="ltr">{{ country.listeners }}</bdi>
      </li>
    </ol>
  </section>
</template>

<style scoped>
.listener-countries { overflow: hidden; border: 1px solid #dce4f2; border-radius: 20px; background: #fff; box-shadow: 0 12px 34px rgb(37 57 124 / 7%); }
.listener-countries-list { display: grid; gap: 0; margin: 0; padding: 0; list-style: none; }
.listener-countries-list li { display: grid; grid-template-columns: 42px minmax(0, 1fr) auto; align-items: center; gap: 14px; min-height: 58px; padding: 10px 18px; border-top: 1px solid #edf1f8; color: #25397c; font-size: 14px; font-weight: 700; }
.listener-countries-list li:first-child { border-top: 0; }
.listener-countries-rank { display: grid; width: 34px; height: 34px; place-items: center; border-radius: 10px; color: #fff; background: #25397c; font-size: 12px; }
.listener-countries-list bdi { color: #a8480d; font-size: 13px; }
.listener-countries-message { display: grid; min-height: 220px; place-items: center; margin: 0; padding: 24px; color: #526485; font-size: 15px; font-weight: 700; text-align: center; }
</style>
