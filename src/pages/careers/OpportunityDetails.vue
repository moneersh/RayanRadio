<script setup lang="ts">
import { computed, inject, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute } from 'vue-router';
import { useI18n } from 'vue-i18n';
import { useSeo } from '../../composables/useSeo';
import { activeOpportunities, localizedPath, setPublishedOpportunities } from '../../seo/site';
import type { CareersDocument, OpportunityDocument } from '../../features/careers/types/hr';
import { CareersError, fetchOpportunity, isOpportunityOpen, opportunityText } from '../../features/careers/services/careersApi';
import CareersLayout from '../../features/careers/components/CareersLayout.vue';
import OpportunityText from '../../features/careers/components/OpportunityText.vue';
import { careersCopy, careersDate } from '../../features/careers/config/copy';

useSeo();
const route = useRoute();
const { locale } = useI18n();
const copy = computed(() => careersCopy[locale.value === 'ar' ? 'ar' : 'en']);
const initial = inject<CareersDocument | null>('prerender-careers', null);
const initialOpportunity = initial?.opportunities.find(item => item.slug === route.params.slug);
const document = ref<OpportunityDocument | null>(initial && initialOpportunity ? { opportunity: initialOpportunity, settings: initial.settings } : null);
const opportunity = computed(() => document.value?.opportunity);
const open = computed(() => !!document.value && isOpportunityOpen(document.value.opportunity, document.value.settings));
const loading = ref(!document.value);
const failed = ref(false);
const missing = ref(false);
let controller: AbortController | undefined;
let mounted = false;
async function load() {
  controller?.abort();
  const current = controller = new AbortController();
  loading.value = true; failed.value = false; missing.value = false; document.value = null;
  try {
    const value = await fetchOpportunity(String(route.params.slug), current.signal);
    if (current.signal.aborted) return;
    document.value = value;
    setPublishedOpportunities([...activeOpportunities.filter(item => item.id !== value.opportunity.id), value.opportunity]);
  } catch (error) {
    if (!current.signal.aborted) {
      if (error instanceof CareersError && error.status === 404) missing.value = true;
      else failed.value = true;
    }
  } finally { if (!current.signal.aborted) loading.value = false; }
}
onMounted(() => { mounted = true; void load(); });
watch(() => route.params.slug, () => { if (mounted) void load(); });
onBeforeUnmount(() => controller?.abort());
</script>

<template>
  <CareersLayout>
    <section class="careers-hero">
      <div class="careers-container">
        <RouterLink
          class="careers-back"
          :to="localizedPath('/careers', locale)"
        >
          {{ copy.back }}
        </RouterLink>
        <span class="careers-eyebrow">{{ copy.eyebrow }}</span>
        <h1>{{ opportunity ? opportunityText(opportunity, 'title', locale) : missing ? copy.missing : copy.careers }}</h1>
        <div
          v-if="opportunity"
          class="careers-pills"
        >
          <span class="careers-pill careers-pill-accent">{{ copy.opportunityTypes[opportunity.opportunity_type] }}</span>
          <span
            v-if="opportunity.employment_type"
            class="careers-pill"
          >{{ copy.employmentTypes[opportunity.employment_type] }}</span>
          <span
            v-if="opportunity.work_arrangement"
            class="careers-pill"
          >{{ copy.arrangements[opportunity.work_arrangement] }}</span>
        </div>
      </div>
    </section>
    <div class="careers-container careers-body">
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
        <p>{{ copy.unavailable }}</p><button
          class="careers-button"
          type="button"
          @click="load"
        >
          {{ copy.retry }}
        </button>
      </div>
      <div
        v-else-if="missing"
        class="careers-state"
      >
        <p>{{ copy.missingDescription }}</p><RouterLink
          class="careers-link"
          :to="localizedPath('/careers', locale)"
        >
          {{ copy.browse }}
        </RouterLink>
      </div>
      <div
        v-else-if="opportunity"
        class="careers-detail-grid"
      >
        <article>
          <section class="careers-panel careers-section">
            <h2>{{ copy.about }}</h2><OpportunityText :content="opportunityText(opportunity, 'description', locale)" />
          </section>
          <section
            v-if="opportunityText(opportunity, 'responsibilities', locale)"
            class="careers-panel careers-section"
          >
            <h2>{{ copy.responsibilities }}</h2><OpportunityText :content="opportunityText(opportunity, 'responsibilities', locale)" />
          </section>
          <section
            v-if="opportunityText(opportunity, 'qualifications', locale)"
            class="careers-panel careers-section"
          >
            <h2>{{ copy.qualifications }}</h2><OpportunityText :content="opportunityText(opportunity, 'qualifications', locale)" />
          </section>
        </article>
        <aside class="careers-panel">
          <dl class="careers-facts">
            <div v-if="opportunity.department">
              <dt>{{ copy.department }}</dt><dd>{{ opportunity.department }}</dd>
            </div>
            <div v-if="opportunityText(opportunity, 'location', locale)">
              <dt>{{ copy.location }}</dt><dd>{{ opportunityText(opportunity, 'location', locale) }}</dd>
            </div>
            <div><dt>{{ copy.vacancies }}</dt><dd>{{ opportunity.vacancies.toLocaleString(locale) }}</dd></div>
            <div v-if="opportunity.application_deadline">
              <dt>{{ copy.deadline }}</dt><dd><time :datetime="opportunity.application_deadline">{{ careersDate(opportunity.application_deadline, locale) }}</time></dd>
            </div>
          </dl>
          <!-- Start a fresh document so application pages never inherit loaded trackers. -->
          <a
            v-if="open"
            class="careers-link careers-primary"
            :href="localizedPath(`/careers/${opportunity.slug}/apply`, locale)"
            style="margin-top:24px"
          >{{ copy.apply }}</a>
          <div
            v-else
            class="careers-notice"
          >
            <strong>{{ copy.closed }}</strong><p>{{ copy.closedDescription }}</p>
          </div>
        </aside>
      </div>
    </div>
  </CareersLayout>
</template>
