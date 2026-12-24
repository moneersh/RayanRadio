<template>
  <a
    :href="channel.url"
    :class="['social-link', 'social-link--' + priority]"
    :data-platform="channel.key"
    target="_blank"
    rel="noopener noreferrer"
    :aria-label="channel.name"
    :title="channel.name"
  >
    <svg
      class="social-icon"
      width="32"
      height="32"
      viewBox="0 0 24 24"
      :fill="channel.outline ? 'none' : 'currentColor'"
      :stroke="channel.outline ? 'currentColor' : undefined"
      :stroke-width="channel.outline ? 1.8 : undefined"
      aria-hidden="true"
    ><path :d="channel.path" /></svg>
    <span class="social-copy">
      <strong
        class="social-name"
        dir="ltr"
      >{{ channel.name }}</strong>
      <span class="social-action">{{ action }}</span>
    </span>
    <span
      class="social-arrow"
      aria-hidden="true"
    >↗</span>
  </a>
</template>

<script setup lang="ts">
import type { FooterChannel } from '../../../shared/footer-community.mjs';

defineProps<{
  channel: FooterChannel;
  priority: 'primary' | 'secondary' | 'tertiary';
  action: string;
}>();
</script>
