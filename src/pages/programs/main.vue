<template>
  <div
    class="programs-page"
    :dir="locale === 'ar' ? 'rtl' : 'ltr'"
  >
    <StationHero
      id="programs-hero"
      class="programs-hero"
      title-id="programs-hero-title"
      :title="t('programs.title')"
      :description="t('programs.subtitle')"
      :background="currentBackground"
    >
      <a
        href="#station-programs"
        class="station-hero-action"
      >{{ t('hero.explorePrograms') }}</a>
      <SmartShare
        id="programs"
        type="page"
        :title="t('share.programsTitle')"
        :description="t('share.programsDescription')"
        :image="SITE_PREVIEW_IMAGE"
        :url="SITE_URL + localizedPath('/programs', locale)"
      />
    </StationHero>

    <StationPrograms
      page-header
      has-page-hero
      hide-page-share
    />

    <PageNavigation destination="about" />
  </div>
</template>

<script setup lang="ts">
import StationHero from "../../components/common/StationHero.vue";
import SmartShare from "../../features/sharing/components/SmartShare.vue";
import { SITE_URL, SITE_PREVIEW_IMAGE, localizedPath } from "../../seo/site";
import PageNavigation from "../../components/common/PageNavigation.vue";
import { useI18n } from 'vue-i18n';
import StationPrograms from '../../features/programs/components/StationPrograms.vue';
import { useSeo } from '../../composables/useSeo';
import { useRandomBackground } from '../../composables/useRandomBackground';

const { locale, t } = useI18n({ useScope: 'global' });
const { currentBackground } = useRandomBackground();
useSeo();
</script>

<style scoped>
.programs-page { color: #25397C; background: #F5F7FC; }
.programs-page [id] { scroll-margin-top: 120px; }
.programs-page :is(a, button):focus-visible { outline: 2px solid #F57E20; outline-offset: 4px; border-radius: 12px; }
</style>
