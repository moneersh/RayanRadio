<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue';
import { useI18n } from 'vue-i18n';
import type { ShareContentType, SharePayloadInput } from '../../utils/sharePlatforms';
import { useSmartShare } from '../../composables/useSmartShare';
import ShareDialog from './ShareDialog.vue';

let instanceCounter = 0;

const props = withDefaults(defineProps<{
  type?: ShareContentType;
  id?: string;
  title?: string;
  description?: string;
  content?: string;
  image?: string;
  url?: string;
  streamUrl?: string;
  attribution?: string;
  variant?: 'button' | 'inline' | 'floating' | 'icon';
  label?: string;
}>(), {
  type: 'page',
  id: '',
  title: '',
  description: '',
  content: '',
  image: '',
  url: '',
  streamUrl: '',
  attribution: '',
  variant: 'button',
  label: '',
});

const { t } = useI18n();
const instanceId = ++instanceCounter;
const dialogId = `smart-share-dialog-${instanceId}`;
const titleId = `smart-share-title-${instanceId}`;
const triggerRef = ref<HTMLElement | null>(null);
const shareUrl = computed(() => props.url || (typeof window !== 'undefined' ? window.location.href : ''));
const content = computed<SharePayloadInput>(() => ({
  url: shareUrl.value,
  title: props.title || (typeof document !== 'undefined' ? document.title : ''),
  description: props.description || '',
  content: props.content || '',
  image: props.image || '',
  streamUrl: props.streamUrl || '',
  type: props.type,
  id: props.id || '',
  attribution: props.attribution || t('share.attribution'),
}));
const {
  payload,
  links,
  isOpen,
  status,
  nativeAvailable,
  close,
  shareNative,
  handleTrigger,
  copy,
  selectPlatform,
} = useSmartShare(content);
const triggerText = computed(() => props.label || t('share.label'));
const ariaLabel = computed(() => content.value.title
  ? t('share.triggerLabel', { title: content.value.title })
  : triggerText.value);

const onClick = () => { void handleTrigger(true); };
const onNative = async () => {
  const result = await shareNative();
  if (result === 'shared') close();
};
const onPlatform = (platform: Parameters<typeof selectPlatform>[0]) => {
  selectPlatform(platform);
  close();
};

watch(isOpen, async open => {
  if (open) return;
  await nextTick();
  triggerRef.value?.focus({ preventScroll: true });
});
</script>

<template>
  <span
    class="smart-share"
    :class="`smart-share--${variant}`"
  >
    <button
      ref="triggerRef"
      type="button"
      class="smart-share-trigger"
      :aria-label="ariaLabel"
      :title="ariaLabel"
      aria-haspopup="dialog"
      :aria-expanded="isOpen"
      :aria-controls="dialogId"
      @click="onClick"
    >
      <svg
        class="smart-share-icon"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        aria-hidden="true"
      >
        <circle
          cx="18"
          cy="5"
          r="2.5"
        />
        <circle
          cx="6"
          cy="12"
          r="2.5"
        />
        <circle
          cx="18"
          cy="19"
          r="2.5"
        />
        <path d="m8.3 13.3 7.4 4.4M15.7 6.3 8.3 10.7" />
      </svg>
      <span
        v-if="variant !== 'icon'"
        class="smart-share-label"
      >{{ triggerText }}</span>
    </button>

    <Teleport to="body">
      <ShareDialog
        v-if="isOpen"
        :payload="payload"
        :links="links"
        :status="status"
        :native-available="nativeAvailable"
        :dialog-id="dialogId"
        :title-id="titleId"
        @close="close"
        @copy="copy"
        @native="onNative"
        @platform="onPlatform"
      />
    </Teleport>
  </span>
</template>

<style scoped>
.smart-share { display: inline-flex; max-width: 100%; vertical-align: middle; }
.smart-share-trigger {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 10px 16px;
  border: 1px solid #cfd9ec;
  border-radius: 10px;
  background: #fff;
  color: #25397c;
  font: inherit;
  font-size: 13px;
  font-weight: 700;
  line-height: 1.5;
  cursor: pointer;
  transition: border-color 160ms ease, background 160ms ease, color 160ms ease;
}
.smart-share-trigger:hover { border-color: #9db2d8; background: #f5f7fc; }
.smart-share-trigger:focus-visible { outline: 2px solid #f57e20; outline-offset: 3px; }
.smart-share-icon { flex: none; }
.smart-share-label { white-space: nowrap; }
.smart-share--inline .smart-share-trigger {
  min-height: 44px;
  padding: 0 2px;
  border-color: transparent;
  border-radius: 8px;
  background: transparent;
  color: #25397c;
  text-decoration: underline;
  text-underline-offset: 4px;
}
.smart-share--inline .smart-share-trigger:hover { color: #1a4d9f; background: transparent; }
.smart-share--floating .smart-share-trigger {
  min-height: 40px;
  padding: 8px 12px;
  border-color: rgb(207 217 236 / 92%);
  border-radius: 11px;
  background: rgb(255 255 255 / 94%);
  box-shadow: 0 4px 14px rgb(15 29 71 / 18%);
  font-size: 12px;
  backdrop-filter: blur(8px);
}
.smart-share--floating .smart-share-trigger:hover { background: #fff; border-color: #9db2d8; }
.smart-share--icon .smart-share-trigger {
  width: 44px;
  height: 44px;
  min-height: 44px;
  padding: 0;
  border-radius: 12px;
}
@media (max-width: 420px) {
  .smart-share--floating .smart-share-label { display: none; }
  .smart-share--floating .smart-share-trigger { width: 40px; padding: 0; }
}
@media (prefers-reduced-motion: reduce) {
  .smart-share-trigger { transition: none; }
}
</style>
