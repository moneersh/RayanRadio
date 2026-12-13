<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { StaffSocialLinks } from '../../types/staff';
import { STAFF_SOCIAL_PLATFORMS, normalizeStaffSocialLink } from '../../utils/staffSocialLinks';
import { STAFF_SOCIAL_ICONS } from '../../../shared/staff-social-icons.mjs';

const props = defineProps<{ name: string; links?: Partial<StaffSocialLinks> }>();
const { locale } = useI18n();
const platforms = STAFF_SOCIAL_ICONS;
const visibleLinks = computed(() => STAFF_SOCIAL_PLATFORMS.flatMap(platform => {
  const href = normalizeStaffSocialLink(platform, props.links?.[platform] ?? '');
  if (!href) return [];
  const icon = platforms[platform];
  const label = locale.value === 'ar'
    ? `${icon.ar} — ${props.name} (يفتح في علامة تبويب جديدة)`
    : `${icon.en} — ${props.name} (opens in a new tab)`;
  return [{ platform, href, ...icon, label }];
}));
</script>

<template>
  <div
    v-if="visibleLinks.length"
    class="staff-social-links"
    role="group"
    :aria-label="locale === 'ar' ? `روابط ${name}` : `Links for ${name}`"
  >
    <a
      v-for="link in visibleLinks"
      :key="link.platform"
      class="staff-social-link"
      :href="link.href"
      :aria-label="link.label"
      :title="link.label"
      :data-platform="link.platform"
      target="_blank"
      rel="noopener noreferrer"
    >
      <svg
        width="22"
        height="22"
        viewBox="0 0 24 24"
        :fill="link.outline ? 'none' : 'currentColor'"
        :stroke="link.outline ? 'currentColor' : undefined"
        :stroke-width="link.outline ? 1.7 : undefined"
        stroke-linecap="round"
        stroke-linejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path :d="link.path" />
      </svg>
    </a>
  </div>
</template>

<style scoped>
.staff-social-links { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin-top: 20px; }
.staff-social-link { display: inline-flex; flex-shrink: 0; align-items: center; justify-content: center; width: 44px; height: 44px; border: 1px solid #dee5f3; border-radius: 13px; background: #f5f7fc; color: #25397c; text-decoration: none; transition: color 180ms ease, background 180ms ease, border-color 180ms ease; }
.staff-social-link:hover { color: #a8480d; background: #fff0e4; border-color: #f5b98a; }
.staff-social-link:focus-visible { outline: 2px solid #f57e20; outline-offset: 3px; }
@media (prefers-reduced-motion: reduce) {
  .staff-social-link { transition: none; }
}
</style>
