<script setup lang="ts">
import { computed, onMounted, onBeforeUnmount, ref } from 'vue';
import { fetchNewsroomAnnouncement } from '../services/newsroomAnnouncement';
import type { NewsroomAnnouncement } from '../../../../shared/newsroom-announcement.mjs';

const props = defineProps<{ locale: 'ar' | 'en' }>();
const announcement = ref<NewsroomAnnouncement | null>(null);
const text = computed(() => announcement.value?.announcementEnabled
  ? announcement.value[props.locale === 'en' ? 'announcementEn' : 'announcementAr'] : '');
let active = false, generation = 0;
let request: AbortController | undefined;
let interval: number | undefined;
async function refresh() {
  if (!active || document.visibilityState === 'hidden') return;
  request?.abort();
  const current = ++generation;
  const controller = new AbortController();
  request = controller;
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const value = await fetchNewsroomAnnouncement(controller.signal);
    if (active && current === generation && !controller.signal.aborted) announcement.value = value;
  } catch { if (active && current === generation) announcement.value = null; }
  finally { clearTimeout(timer); }
}
onMounted(() => { active = true; void refresh(); interval = window.setInterval(() => void refresh(), 60000); document.addEventListener('visibilitychange', refresh); });
onBeforeUnmount(() => { active = false; generation++; request?.abort(); window.clearInterval(interval); document.removeEventListener('visibilitychange', refresh); });
</script>

<template>
  <section
    v-if="text || announcement?.liveNow"
    class="newsroom-banner"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    :aria-label="locale === 'ar' ? 'إعلانات غرفة الأخبار' : 'Newsroom announcements'"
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
        <span class="newsroom-banner-label">{{ locale === 'ar' ? 'عاجل' : 'BREAKING' }}</span>
        <p
          class="newsroom-banner-copy"
          dir="auto"
        >
          {{ text }}
        </p>
      </template>
    </div>
  </section>
</template>

<style src="../../../assets/styles/newsroom-announcement.css"></style>
