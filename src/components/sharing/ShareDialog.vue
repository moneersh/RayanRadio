<script setup lang="ts">
import { computed, nextTick, onMounted, ref } from 'vue';
import { useI18n } from 'vue-i18n';
import {
  SHARE_PLATFORMS,
  SHARE_PLATFORM_LABELS,
  type NormalizedSharePayload,
  type ShareCopyKind,
  type SharePlatformId,
} from '../../utils/sharePlatforms';
import type { ShareStatus } from '../../composables/useSmartShare';
import SharePreview from './SharePreview.vue';
import SocialShareButton from './SocialShareButton.vue';
import CopyLinkButton from './CopyLinkButton.vue';
import ShareQRCode from './ShareQRCode.vue';

const props = defineProps<{
  payload: NormalizedSharePayload;
  links: Record<SharePlatformId, string>;
  status: ShareStatus;
  nativeAvailable: boolean;
  dialogId: string;
  titleId: string;
}>();
const emit = defineEmits<{
  close: [];
  copy: [kind: ShareCopyKind];
  native: [];
  platform: [platform: SharePlatformId];
}>();
const { t, locale } = useI18n();
const dialogRef = ref<HTMLElement | null>(null);
const closeRef = ref<HTMLElement | null>(null);
const platforms = computed(() => SHARE_PLATFORMS
  .map(platform => ({ platform, label: SHARE_PLATFORM_LABELS[platform], href: props.links[platform] }))
  .filter(item => item.href));
const contentLabel = computed(() => props.payload.type === 'news' && props.payload.content
  ? 'share.copyFullContent'
  : props.payload.type === 'chairman-message'
    ? 'share.copyMessage'
    : 'share.copyContent');

function focusableItems(): HTMLElement[] {
  if (!dialogRef.value) return [];
  return [...dialogRef.value.querySelectorAll<HTMLElement>('a[href], button:not([disabled])')]
    .filter(item => !item.closest('[hidden]'));
}

function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape') {
    event.preventDefault();
    emit('close');
    return;
  }
  if (event.key !== 'Tab') return;
  const items = focusableItems();
  if (!items.length) {
    event.preventDefault();
    return;
  }
  const first = items[0];
  const last = items[items.length - 1];
  if (event.shiftKey && (document.activeElement === first || !dialogRef.value?.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

onMounted(async () => {
  await nextTick();
  closeRef.value?.focus();
});
</script>

<template>
  <div
    class="smart-share-overlay"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
    @click.self="$emit('close')"
  >
    <section
      :id="dialogId"
      ref="dialogRef"
      class="smart-share-dialog"
      role="dialog"
      aria-modal="true"
      :aria-labelledby="titleId"
      tabindex="-1"
      @keydown="onKeydown"
    >
      <header class="share-dialog-head">
        <div>
          <p
            class="share-dialog-eyebrow"
            dir="ltr"
          >
            RAYAN FM · 90.2
          </p>
          <h2 :id="titleId">
            {{ t('share.dialogTitle') }}
          </h2>
        </div>
        <button
          ref="closeRef"
          type="button"
          class="share-dialog-close"
          :aria-label="t('share.close')"
          @click="$emit('close')"
        >
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.9"
            stroke-linecap="round"
            aria-hidden="true"
          ><path d="m6 6 12 12M6 18 18 6" /></svg>
        </button>
      </header>

      <SharePreview :payload="payload" />

      <button
        v-if="nativeAvailable"
        type="button"
        class="share-native-button"
        @click="$emit('native')"
      >
        <svg
          width="19"
          height="19"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          aria-hidden="true"
        ><circle
          cx="18"
          cy="5"
          r="2.5"
        /><circle
          cx="6"
          cy="12"
          r="2.5"
        /><circle
          cx="18"
          cy="19"
          r="2.5"
        /><path d="m8.3 13.3 7.4 4.4M15.7 6.3 8.3 10.7" /></svg>
        <span>{{ t('share.native') }}</span>
      </button>

      <section class="share-dialog-section">
        <h3>{{ t('share.socialHeading') }}</h3>
        <div class="share-social-grid">
          <SocialShareButton
            v-for="item in platforms"
            :key="item.platform"
            :platform="item.platform"
            :href="item.href"
            @select="$emit('platform', item.platform)"
          />
        </div>
      </section>

      <div class="share-dialog-bottom">
        <section class="share-dialog-section share-copy-section">
          <h3>{{ t('share.copyHeading') }}</h3>
          <div class="share-copy-grid">
            <CopyLinkButton
              :label="t('share.copyLink')"
              icon="link"
              @copy="$emit('copy', 'link')"
            />
            <CopyLinkButton
              v-if="payload.title"
              :label="t('share.copyHeadline')"
              icon="headline"
              @copy="$emit('copy', 'headline')"
            />
            <CopyLinkButton
              v-if="payload.streamUrl"
              :label="t('share.copyStream')"
              icon="link"
              @copy="$emit('copy', 'stream')"
            />
            <CopyLinkButton
              :label="t(contentLabel)"
              icon="content"
              @copy="$emit('copy', 'content')"
            />
          </div>
        </section>
        <ShareQRCode
          :url="payload.url"
          :title="payload.title"
        />
      </div>

      <p
        class="share-status"
        :class="status?.tone"
        role="status"
        aria-live="polite"
      >
        {{ status?.message || '' }}
      </p>
    </section>
  </div>
</template>

<style scoped>
.smart-share-overlay {
  position: fixed;
  z-index: 200;
  inset: 0;
  display: grid;
  place-items: center;
  padding: 20px;
  overflow-y: auto;
  background: rgb(12 24 54 / 62%);
  backdrop-filter: blur(4px);
}
.smart-share-dialog {
  width: min(100%, 640px);
  max-height: min(90dvh, 800px);
  overflow-y: auto;
  padding: 24px;
  border: 1px solid #dce4f2;
  border-radius: 22px;
  background: #fff;
  color: #25397c;
  box-shadow: 0 24px 64px rgb(8 18 44 / 28%);
  font-family: inherit;
  line-height: 1.7;
  text-align: start;
  outline: none;
}
.share-dialog-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; margin-bottom: 18px; }
.share-dialog-eyebrow { margin: 0 0 4px; color: #a8480d; font: 700 10px/1.5 "Inter", "Segoe UI", sans-serif; letter-spacing: .12em; }
.share-dialog-head h2 { margin: 0; font-size: 22px; font-weight: 800; line-height: 1.5; }
.share-dialog-close {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 1px solid #dce4f2;
  border-radius: 12px;
  background: #f8faff;
  color: #25397c;
  cursor: pointer;
}
.share-dialog-close:hover { border-color: #9db2d8; background: #fff; }
.share-native-button {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 9px;
  width: 100%;
  min-height: 48px;
  margin-top: 16px;
  padding: 10px 16px;
  border: 0;
  border-radius: 12px;
  background: #25397c;
  color: #fff;
  font: inherit;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  transition: background 160ms ease;
}
.share-native-button:hover { background: #1a4d9f; }
.share-dialog-section { margin-top: 20px; }
.share-dialog-section h3 { margin: 0 0 10px; color: #526485; font-size: 12px; font-weight: 700; line-height: 1.7; }
.share-social-grid { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 9px; }
.share-dialog-bottom { display: grid; grid-template-columns: minmax(0, 1fr) auto; align-items: end; gap: 18px; margin-top: 4px; }
.share-copy-section { min-width: 0; }
.share-copy-grid { display: grid; gap: 8px; }
.share-status { min-height: 22px; margin: 16px 0 0; font-size: 13px; font-weight: 600; line-height: 1.7; }
.share-status.success { color: #166534; }
.share-status.error { color: #a02c23; }
.smart-share-dialog :is(button, a):focus-visible { outline: 2px solid #f57e20; outline-offset: 2px; }
@media (max-width: 639px) {
  .smart-share-overlay { align-items: end; padding: 0; }
  .smart-share-dialog { width: 100%; max-height: 92dvh; padding: 20px 18px calc(20px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; }
  .share-social-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  .share-dialog-bottom { grid-template-columns: minmax(0, 1fr); }
  .share-qr { margin-top: 6px; }
}
@media (prefers-reduced-motion: reduce) {
  .share-native-button { transition: none; }
}
</style>
