<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { Opportunity } from '../types/hr';
import { localizedPath } from '../../../seo/site';
import { opportunityHtml, opportunityText } from '../services/careersApi';
import { careersCopy, careersDate } from '../config/copy';

const props = defineProps<{ opportunity: Opportunity }>();
const { locale } = useI18n();
const copy = computed(() => careersCopy[locale.value === 'ar' ? 'ar' : 'en']);
const summary = computed(() => {
  const safe = opportunityHtml(opportunityText(props.opportunity, 'description', locale.value));
  const text = typeof DOMParser === 'undefined' ? safe.replace(/<[^>]+>/g, ' ') : new DOMParser().parseFromString(safe, 'text/html').body.textContent || '';
  return text.length > 220 ? text.slice(0, 217).trim() + '…' : text;
});
</script>

<template>
  <article class="careers-card">
    <div class="careers-pills">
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
    <h2>
      <RouterLink
        class="careers-card-link"
        :to="localizedPath(`/careers/${opportunity.slug}`, locale)"
      >
        {{ opportunityText(opportunity, 'title', locale) }}
      </RouterLink>
    </h2>
    <p v-if="opportunity.department || opportunityText(opportunity, 'location', locale)">
      {{ [opportunity.department, opportunityText(opportunity, 'location', locale)].filter(Boolean).join(' · ') }}
    </p>
    <p>{{ summary }}</p>
    <div class="careers-card-footer">
      <RouterLink
        class="careers-link"
        :to="localizedPath(`/careers/${opportunity.slug}`, locale)"
      >
        {{ copy.details }} <span aria-hidden="true">↗</span>
      </RouterLink>
      <time
        v-if="opportunity.application_deadline"
        :datetime="opportunity.application_deadline"
      >{{ copy.deadline }}: {{ careersDate(opportunity.application_deadline, locale) }}</time>
    </div>
  </article>
</template>
