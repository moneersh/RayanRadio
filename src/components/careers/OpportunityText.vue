<script setup lang="ts">
import { computed } from 'vue';
import { opportunityHtml } from '../../utils/careersApi';
const props = defineProps<{ content: string }>();
const sanitized = computed(() => opportunityHtml(props.content));
</script>

<template>
  <!-- CMS rich text is reduced to the formatting/link allowlist before rendering. -->
  <!-- eslint-disable vue/no-v-html -->
  <div
    class="careers-editorial"
    v-html="sanitized"
  />
  <!-- eslint-enable vue/no-v-html -->
</template>
