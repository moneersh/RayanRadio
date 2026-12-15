<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import { SHARE_PLATFORM_ICONS, SHARE_PLATFORM_LABELS, type SharePlatformId } from '../../utils/sharePlatforms';

const props = defineProps<{ platform: SharePlatformId; href: string }>();
defineEmits<{ select: [platform: SharePlatformId] }>();
const { t } = useI18n();
const label = computed(() => SHARE_PLATFORM_LABELS[props.platform]);
const icon = computed(() => SHARE_PLATFORM_ICONS[props.platform]);
</script>

<template>
  <a
    v-if="href"
    class="share-social-button"
    :class="`is-${platform}`"
    :href="href"
    :target="platform === 'email' ? undefined : '_blank'"
    :rel="platform === 'email' ? undefined : 'noopener noreferrer'"
    :aria-label="t('share.shareOn', { platform: label })"
    @click="$emit('select', platform)"
  >
    <span
      class="share-social-icon"
      aria-hidden="true"
    >
      <svg
        width="16"
        height="16"
        viewBox="0 0 24 24"
        :fill="icon.fill ? 'currentColor' : 'none'"
        :stroke="icon.fill ? 'none' : 'currentColor'"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path
          v-for="path in icon.paths"
          :key="path"
          :d="path"
        />
      </svg>
    </span>
    <span class="share-social-label">{{ label }}</span>
  </a>
</template>

<style scoped>
.share-social-button {
  display: flex;
  align-items: center;
  gap: 9px;
  min-width: 0;
  min-height: 46px;
  padding: 8px 10px;
  border: 1px solid #dce4f2;
  border-radius: 10px;
  background: #f8faff;
  color: #25397c;
  font-size: 13px;
  font-weight: 650;
  line-height: 1.5;
  text-decoration: none;
  transition: border-color 160ms ease, background 160ms ease;
}
.share-social-button:hover { border-color: #b7c6e3; background: #fff; }
.share-social-button:focus-visible { outline: 2px solid #f57e20; outline-offset: 2px; }
.share-social-icon {
  display: grid;
  place-items: center;
  width: 28px;
  height: 28px;
  flex: none;
  border-radius: 8px;
  color: #fff;
  background: #25397c;
}
.share-social-label { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.is-facebook .share-social-icon { background: #1877f2; }
.is-whatsapp .share-social-icon { background: #1d9d55; }
.is-telegram .share-social-icon { background: #229ed9; }
.is-x .share-social-icon { background: #111; }
.is-linkedin .share-social-icon { background: #0a66c2; }
.is-email .share-social-icon { background: #627492; }
@media (prefers-reduced-motion: reduce) {
  .share-social-button { transition: none; }
}
</style>
