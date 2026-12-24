<template>
  <div :class="['social-card', 'social-card--' + priority]">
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
    </a>
    <button
      class="footer-share-button"
      type="button"
      :data-footer-share="channel.key"
      :aria-label="shareCopy.shareChannel.replace('{channel}', channel.name)"
      :title="shareCopy.shareChannel.replace('{channel}', channel.name)"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
      >
        <path :d="FOOTER_SHARE_ICON_PATH" />
      </svg>
      <span data-footer-share-label>{{ shareCopy.share }}</span>
    </button>
  </div>
</template>

<script setup lang="ts">
import { FOOTER_SHARE_ICON_PATH, type FooterChannel, type FooterShareCopy } from '../../../shared/footer-community.mjs';

defineProps<{
  channel: FooterChannel;
  priority: 'primary' | 'secondary' | 'tertiary';
  action: string;
  shareCopy: FooterShareCopy;
}>();
</script>
