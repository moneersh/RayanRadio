<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { NormalizedSharePayload } from '../../utils/sharePlatforms';

const props = defineProps<{ payload: NormalizedSharePayload }>();
const { t } = useI18n();
const imageFailed = ref(false);
const shareTypes = ['news', 'team', 'program', 'episode', 'video', 'live', 'page'] as const;
const kind = computed(() => shareTypes.includes(props.payload.type as (typeof shareTypes)[number])
  ? props.payload.type
  : 'page');
const host = computed(() => {
  try { return new URL(props.payload.url).hostname.replace(/^www\./, ''); } catch { return 'rayanfm.net'; }
});
watch(() => props.payload.image, () => { imageFailed.value = false; });
</script>

<template>
  <section
    class="share-preview"
    :aria-label="t('share.previewLabel')"
  >
    <div
      v-if="payload.image && !imageFailed"
      class="share-preview-image"
    >
      <img
        :src="payload.image"
        alt=""
        loading="lazy"
        decoding="async"
        @error="imageFailed = true"
      >
    </div>
    <div class="share-preview-copy">
      <span class="share-preview-kind">{{ t(`share.types.${kind}`) }}</span>
      <strong
        class="share-preview-title"
        dir="auto"
      >{{ payload.title || host }}</strong>
      <p
        v-if="payload.description"
        class="share-preview-description"
        dir="auto"
      >
        {{ payload.description }}
      </p>
      <span
        class="share-preview-host"
        dir="ltr"
      >{{ host }}</span>
    </div>
  </section>
</template>

<style scoped>
.share-preview {
  display: grid;
  grid-template-columns: 116px minmax(0, 1fr);
  overflow: hidden;
  border: 1px solid #dce4f2;
  border-radius: 14px;
  background: #f8faff;
}
.share-preview-image { min-height: 104px; background: #edf1fa; }
.share-preview-image img { display: block; width: 100%; height: 100%; min-height: 104px; object-fit: cover; }
.share-preview-copy { display: flex; flex-direction: column; min-width: 0; padding: 14px 16px; }
.share-preview-kind { align-self: flex-start; margin-bottom: 6px; padding: 2px 7px; border-radius: 5px; color: #a8480d; background: #fff0e4; font-size: 10px; font-weight: 700; line-height: 1.7; }
.share-preview-title { color: #25397c; font-size: 14px; font-weight: 700; line-height: 1.65; overflow-wrap: anywhere; }
.share-preview-description {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  overflow: hidden;
  margin: 5px 0 0;
  color: #526485;
  font-size: 12px;
  line-height: 1.75;
  overflow-wrap: anywhere;
}
.share-preview-host { margin-top: auto; padding-top: 6px; color: #627492; font-size: 11px; line-height: 1.5; }
@media (max-width: 480px) {
  .share-preview { grid-template-columns: 88px minmax(0, 1fr); }
  .share-preview-image, .share-preview-image img { min-height: 94px; }
  .share-preview-copy { padding: 12px; }
  .share-preview-description { -webkit-line-clamp: 2; }
}
</style>
