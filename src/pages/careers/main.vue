<script setup lang="ts">
import PageNavigation from "../../components/common/PageNavigation.vue";
import { computed, inject, onBeforeUnmount, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSeo } from '../../composables/useSeo';
import type { CareersDocument, EmploymentType, Opportunity, OpportunityType, WorkArrangement } from '../../features/careers/types/hr';
import { setPublishedOpportunities } from '../../seo/site';
import { fetchCareers, opportunityText } from '../../features/careers/services/careersApi';
import CareersLayout from '../../features/careers/components/CareersLayout.vue';
import OpportunityCard from '../../features/careers/components/OpportunityCard.vue';
import { careersCopy } from '../../features/careers/config/copy';

useSeo();
const { locale } = useI18n();
const copy = computed(() => careersCopy[locale.value === 'ar' ? 'ar' : 'en']);
const initial = inject<CareersDocument | null>('prerender-careers', null);
const opportunities = ref<Opportunity[]>(initial?.opportunities || []);
const loading = ref(!initial);
const failed = ref(false);
const search = ref('');
const type = ref<OpportunityType | ''>('');
const employment = ref<EmploymentType>('');
const arrangement = ref<WorkArrangement>('');
let controller: AbortController | undefined;
const filtered = computed(() => {
  const query = search.value.trim().toLocaleLowerCase();
  return opportunities.value.filter(item => (!type.value || item.opportunity_type === type.value)
    && (!employment.value || item.employment_type === employment.value) && (!arrangement.value || item.work_arrangement === arrangement.value)
    && (!query || [item.title, item.title_ar, item.department, item.location, item.location_ar].join(' ').toLocaleLowerCase().includes(query)));
});
async function load() {
  controller?.abort();
  const current = controller = new AbortController();
  loading.value = true;
  failed.value = false;
  try {
    const document = await fetchCareers(current.signal);
    if (current.signal.aborted) return;
    opportunities.value = document.opportunities;
    setPublishedOpportunities(document.opportunities);
  } catch {
    if (!current.signal.aborted) failed.value = true;
  } finally { if (!current.signal.aborted) loading.value = false; }
}
function reset() { search.value = ''; type.value = ''; employment.value = ''; arrangement.value = ''; }
onMounted(load);
onBeforeUnmount(() => controller?.abort());
</script>

<template>
  <CareersLayout class="careers-directory">
    <section class="careers-hero">
      <div class="careers-container">
        <span class="careers-eyebrow">{{ copy.eyebrow }}</span>
        <h1>{{ copy.heading }}</h1>
        <p class="careers-intro">
          {{ copy.introduction }}
        </p>
      </div>
    </section>
    <section
      class="careers-container careers-body"
      :aria-label="copy.careers"
    >
      <div
        v-if="loading"
        class="careers-state"
        role="status"
      >
        {{ copy.loading }}
      </div>
      <div
        v-else-if="failed"
        class="careers-state"
        role="alert"
      >
        <p>{{ copy.unavailable }}</p>
        <button
          class="careers-button"
          type="button"
          @click="load"
        >
          {{ copy.retry }}
        </button>
      </div>
      <div
        v-else-if="!opportunities.length"
        class="careers-state"
      >
        <h2>{{ copy.empty }}</h2><p>{{ copy.emptyDescription }}</p>
      </div>
      <template v-else>
        <form
          class="careers-toolbar"
          role="search"
          @submit.prevent
        >
          <div>
            <label for="careers-search">{{ copy.search }}</label>
            <input
              id="careers-search"
              v-model="search"
              type="search"
              :placeholder="copy.searchPlaceholder"
              maxlength="200"
            >
          </div>
          <div>
            <label for="careers-type">{{ copy.type }}</label>
            <select
              id="careers-type"
              v-model="type"
            >
              <option value="">
                {{ copy.all }}
              </option><option
                v-for="(label, value) in copy.opportunityTypes"
                :key="value"
                :value="value"
              >
                {{ label }}
              </option>
            </select>
          </div>
          <div>
            <label for="careers-employment">{{ copy.employment }}</label>
            <select
              id="careers-employment"
              v-model="employment"
            >
              <option value="">
                {{ copy.all }}
              </option><option
                v-for="(label, value) in copy.employmentTypes"
                :key="value"
                :value="value"
              >
                {{ label }}
              </option>
            </select>
          </div>
          <div>
            <label for="careers-arrangement">{{ copy.arrangement }}</label>
            <select
              id="careers-arrangement"
              v-model="arrangement"
            >
              <option value="">
                {{ copy.all }}
              </option><option
                v-for="(label, value) in copy.arrangements"
                :key="value"
                :value="value"
              >
                {{ label }}
              </option>
            </select>
          </div>
        </form>
        <p aria-live="polite">
          {{ filtered.length.toLocaleString(locale) }} {{ copy.count }}
        </p>
        <div
          v-if="filtered.length"
          class="careers-grid"
        >
          <OpportunityCard
            v-for="opportunity in filtered"
            :key="opportunity.id"
            :opportunity="opportunity"
            :aria-label="opportunityText(opportunity, 'title', locale)"
          />
        </div>
        <div
          v-else
          class="careers-state"
        >
          <p>{{ copy.noResults }}</p>
          <button
            class="careers-button"
            type="button"
            @click="reset"
          >
            {{ copy.reset }}
          </button>
        </div>
      </template>
    </section>
    <PageNavigation destination="policies" />
  </CareersLayout>
</template>

<style>
.hr-careers.careers-directory { padding-bottom: 0; }
.hr-careers.careers-directory > .page-navigation { margin-top: 56px; }
@media (max-width: 767px) { .hr-careers.careers-directory > .page-navigation { margin-top: 40px; } }
</style>
