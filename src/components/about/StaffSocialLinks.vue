<script setup lang="ts">
import { computed } from 'vue';
import { useI18n } from 'vue-i18n';
import type { StaffSocialLinks } from '../../types/staff';
import { STAFF_SOCIAL_PLATFORMS, normalizeStaffSocialLink } from '../../utils/staffSocialLinks';

const props = defineProps<{ name: string; links?: Partial<StaffSocialLinks> }>();
const { locale } = useI18n();
type Platform = keyof StaffSocialLinks;
const platforms: Record<Platform, { en: string; ar: string; path: string; outline?: boolean }> = {
  facebook: {
    en: 'Facebook', ar: 'فيسبوك',
    path: 'M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073Z',
  },
  instagram: {
    en: 'Instagram', ar: 'إنستغرام', outline: true,
    path: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm9 9a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm1.5-5.5h.01',
  },
  linkedin: {
    en: 'LinkedIn', ar: 'لينكدإن',
    path: 'M5.37 5.94a2.18 2.18 0 1 0 0-4.36 2.18 2.18 0 0 0 0 4.36ZM3.5 8h3.74v13H3.5V8Zm6.17 0h3.58v1.78h.05A3.94 3.94 0 0 1 16.84 7.8c3.78 0 4.48 2.49 4.48 5.73V21h-3.73v-6.62c0-1.58-.03-3.61-2.2-3.61-2.21 0-2.55 1.72-2.55 3.5V21H9.67V8Z',
  },
  github: {
    en: 'GitHub', ar: 'غيت هاب',
    path: 'M12 .75a11.25 11.25 0 0 0-3.56 21.92c.56.1.77-.24.77-.54v-2.09c-3.13.68-3.79-1.33-3.79-1.33-.51-1.3-1.25-1.65-1.25-1.65-1.02-.7.08-.69.08-.69 1.13.08 1.72 1.16 1.72 1.16 1 1.72 2.63 1.22 3.27.93.1-.73.39-1.22.71-1.5-2.5-.28-5.13-1.25-5.13-5.56 0-1.23.44-2.23 1.16-3.02-.12-.28-.5-1.43.11-2.98 0 0 .95-.3 3.1 1.15a10.76 10.76 0 0 1 5.63 0c2.15-1.45 3.1-1.15 3.1-1.15.61 1.55.23 2.7.11 2.98.72.79 1.16 1.79 1.16 3.02 0 4.32-2.63 5.28-5.14 5.56.4.35.76 1.04.76 2.1v3.07c0 .3.2.65.78.54A11.25 11.25 0 0 0 12 .75Z',
  },
  youtube: {
    en: 'YouTube episodes', ar: 'الحلقات على يوتيوب',
    path: 'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814ZM9.545 15.568V8.432L15.818 12l-6.273 3.568Z',
  },
};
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
