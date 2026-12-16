<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { newsRssOptions } from '../../../../shared/news-rss.mjs';
import { writeClipboardText } from '../../../utils/clipboard';
import type { NewsLocale } from '../types/news';

const props = defineProps<{ language: NewsLocale }>();
const copy = computed(() => newsRssOptions(props.language));
const feedback = ref('');
watch(() => props.language, () => { feedback.value = ''; });

async function copyFeed(event: MouseEvent, url: string) {
  const input = (event.currentTarget as HTMLElement).closest('.news-rss-row')?.querySelector('input');
  const copied = await writeClipboardText(url);
  feedback.value = copied ? copy.value.copied : copy.value.manual;
  if (!copied) { input?.focus(); input?.select(); }
}
</script>

<template>
  <details class="news-rss-subscribe">
    <summary class="news-rss news-rss-button">
      <svg
        class="news-rss-icon"
        width="22"
        height="22"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <path d="M5 11a8 8 0 0 1 8 8M5 4a15 15 0 0 1 15 15" />
        <circle
          cx="5"
          cy="19"
          r="1"
          fill="currentColor"
        />
      </svg>
      <span>{{ copy.title }}</span>
    </summary>
    <div class="news-rss-panel">
      <p>{{ copy.hint }}</p>
      <div
        v-for="feed in copy.feeds"
        :key="feed.code"
        class="news-rss-row"
        role="group"
        :aria-label="feed.label"
      >
        <label :lang="feed.code">
          <span>{{ feed.label }}</span>
          <input
            dir="ltr"
            type="text"
            readonly
            :value="feed.url"
          >
        </label>
        <div class="news-rss-actions">
          <button
            type="button"
            class="news-rss-copy"
            @click="copyFeed($event, feed.url)"
          >
            {{ copy.copy }}
          </button>
          <a
            class="news-rss-open"
            :href="feed.path"
            target="_blank"
            rel="noopener noreferrer"
          >{{ copy.open }}</a>
        </div>
      </div>
      <p
        class="news-rss-feedback"
        role="status"
      >
        {{ feedback }}
      </p>
    </div>
  </details>
</template>
