<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { pageNavigation, type PageNavigationDestination } from '../../../shared/page-navigation.mjs';

const props = defineProps<{ destination: PageNavigationDestination; language?: string; description?: string }>();
const emit = defineEmits<{ navigate: [] }>();
const { locale } = useI18n({ useScope: 'global' });
const language = computed(() => props.language || locale.value);
const copy = computed(() => pageNavigation(props.destination, language.value));
</script>

<template>
  <section
    class="page-navigation"
    :dir="language === 'en' ? 'ltr' : 'rtl'"
    :aria-label="copy.title"
  >
    <div class="page-navigation-inner">
      <div class="page-navigation-copy">
        <h2>{{ copy.title }}</h2>
        <p>{{ description || copy.description }}</p>
      </div>
      <div class="page-navigation-actions">
        <router-link
          v-for="link in copy.links"
          :key="link.href"
          :to="link.href"
          class="page-navigation-link"
          @click="emit('navigate')"
        >
          {{ link.label }}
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
    </div>
  </section>
</template>
<style src="../../assets/styles/page-navigation.css"></style>
