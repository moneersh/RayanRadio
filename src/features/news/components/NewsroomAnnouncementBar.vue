<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import { watchNewsroomAnnouncement } from '../services/newsroomAnnouncementWatcher';
import { renderBreakingNewsText } from '../../../../shared/newsroom-announcement.mjs';
import type { NewsroomAnnouncement } from '../../../../shared/newsroom-announcement.mjs';

const props = defineProps<{ locale: 'ar' | 'en' }>();
const announcement = ref<NewsroomAnnouncement | null>(null);
const text = computed(() => announcement.value?.announcementEnabled
  ? announcement.value[props.locale === 'en' ? 'announcementEn' : 'announcementAr'] : '');
let stop: (() => void) | undefined;
onMounted(() => {
  // Public routes share the status endpoint, including private recruitment
  // documents whose policy permits requests only to their own site.
  const sameOrigin = ['rayanfm.net', 'www.rayanfm.net'].includes(window.location.hostname);
  stop = watchNewsroomAnnouncement(value => { announcement.value = value; }, null, sameOrigin);
});
onBeforeUnmount(() => { stop?.(); });
</script>

<template>
  <section
    v-if="text || announcement?.liveNow"
    class="newsroom-banner"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    :aria-label="locale === 'ar' ? 'الأخبار العاجلة' : 'Breaking News'"
  >
    <div class="newsroom-banner-inner">
      <a
        v-if="announcement?.liveNow"
        class="newsroom-banner-live"
        :href="locale === 'ar' ? '/live/' : '/en/live/'"
      >
        <span aria-hidden="true" />{{ locale === 'ar' ? 'مباشر الآن' : 'LIVE NOW' }}
      </a>
      <template v-if="text">
        <span class="newsroom-banner-label">{{ locale === 'ar' ? 'الأخبار العاجلة' : 'Breaking News' }}</span>
        <!-- eslint-disable vue/no-v-html -- The shared renderer escapes all text and permits only validated HTTP(S) links. -->
        <p
          class="newsroom-banner-copy"
          dir="auto"
          v-html="renderBreakingNewsText(text)"
        />
        <!-- eslint-enable vue/no-v-html -->
      </template>
    </div>
  </section>
</template>

<style src="../../../assets/styles/newsroom-announcement.css"></style>
