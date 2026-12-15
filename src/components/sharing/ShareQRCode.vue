<script setup lang="ts">
import { ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import QRCode from 'qrcode';

const props = defineProps<{ url: string; title: string }>();
const { t } = useI18n();
const canvas = ref<HTMLCanvasElement | null>(null);
const failed = ref(false);
let version = 0;

async function draw() {
  const current = ++version;
  failed.value = false;
  if (!canvas.value || !props.url) return;
  try {
    await QRCode.toCanvas(canvas.value, props.url, {
      width: 126,
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#25397cff', light: '#ffffffff' },
    });
  } catch {
    if (current === version) failed.value = true;
  }
}

watch(() => [props.url, canvas.value], () => { if (canvas.value) void draw(); }, { immediate: true, flush: 'post' });
</script>

<template>
  <div class="share-qr">
    <canvas
      v-show="!failed"
      ref="canvas"
      class="share-qr-canvas"
      width="126"
      height="126"
      role="img"
      :aria-label="t('share.qrLabel', { title: title || 'Rayan FM 90.2' })"
    />
    <p
      v-if="failed"
      class="share-qr-fallback"
      role="status"
    >
      {{ t('share.qrFallback') }}
    </p>
    <span
      v-else
      class="share-qr-title"
    >{{ t('share.qrTitle') }}</span>
  </div>
</template>

<style scoped>
.share-qr { display: flex; flex-direction: column; align-items: center; gap: 7px; color: #526485; }
.share-qr-canvas { display: block; width: 126px; height: 126px; border: 1px solid #e1e8f3; border-radius: 10px; background: #fff; }
.share-qr-title { font-size: 11px; font-weight: 600; line-height: 1.6; text-align: center; }
.share-qr-fallback { max-width: 130px; margin: 0; font-size: 11px; line-height: 1.65; text-align: center; }
@media (max-width: 480px) {
  .share-qr-canvas { width: 106px; height: 106px; }
}
</style>
