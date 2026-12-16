<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { useSeo } from '../../composables/useSeo';
import { localizedPath } from '../../seo/site';
import { takeApplicationReceipt } from '../../features/careers/services/careersApi';
import CareersLayout from '../../features/careers/components/CareersLayout.vue';
import { careersCopy } from '../../features/careers/config/copy';
useSeo();
const { locale } = useI18n();
const copy = computed(() => careersCopy[locale.value === 'ar' ? 'ar' : 'en']);
const receipt = takeApplicationReceipt();
</script>

<template>
  <CareersLayout>
    <section class="careers-hero">
      <div class="careers-container">
        <span class="careers-eyebrow">{{ copy.eyebrow }}</span>
        <h1>{{ copy.success }}</h1>
      </div>
    </section>
    <div class="careers-container careers-body">
      <section class="careers-state">
        <div
          class="careers-success-icon"
          aria-hidden="true"
        >
          ✓
        </div>
        <template v-if="receipt">
          <h2>{{ copy.received }}</h2>
          <p>{{ copy.position }}: {{ receipt.position }}</p>
          <p>{{ copy.reference }}</p>
          <p
            class="careers-reference"
            dir="ltr"
            data-private="true"
            data-clarity-mask="true"
          >
            {{ receipt.application_reference }}
          </p>
          <p>{{ copy.receiptHint }}</p>
          <p>{{ copy.emailHint }}</p>
          <p>{{ copy.quarantine }}</p>
        </template>
        <p v-else>
          {{ copy.genericSuccess }}
        </p>
        <a
          class="careers-link careers-primary"
          :href="localizedPath('/careers', locale)"
        >{{ copy.browse }}</a>
      </section>
    </div>
  </CareersLayout>
</template>
