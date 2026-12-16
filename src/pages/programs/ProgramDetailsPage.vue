<template>
  <div class="program-details-page">
    <ProgramDetails
      v-if="program"
      :program="program"
    />
    <div
      v-else
      class="program-state"
    >
      <div
        v-if="programsStore.loading"
        role="status"
      >
        <span
          class="loading loading-spinner text-primary"
          aria-hidden="true"
        />
        <p>{{ t('common.loading') }}</p>
      </div>
      <div
        v-else-if="programsStore.error"
        role="alert"
      >
        <h1>{{ t('common.error') }}</h1>
        <button
          type="button"
          @click="programsStore.fetchPrograms()"
        >
          {{ locale === 'ar' ? 'إعادة المحاولة' : 'Try Again' }}
        </button>
      </div>
      <div v-else>
        <h1>{{ locale === 'ar' ? 'البرنامج غير موجود' : 'Program Not Found' }}</h1>
        <p>{{ t('common.noData') }}</p>
      </div>
      <router-link :to="localizedPath('/programs', locale)">
        {{ locale === 'ar' ? 'العودة إلى البرامج' : 'Back to Programs' }}
      </router-link>
    </div>
  </div>
</template>

<script setup lang="ts">
import { localizedPath, programPath } from "../../seo/site";
import { computed, onMounted, watch } from "vue";
import { useSeo } from "../../composables/useSeo";
import { useRoute, useRouter } from "vue-router";
import { useI18n } from "vue-i18n";
import ProgramDetails from "../../features/programs/components/ProgramDetails.vue";
import { useProgramsStore } from "../../features/programs/stores/useProgramsStore";

const route = useRoute();
const router = useRouter();
useSeo();
const { locale, t } = useI18n();
const programsStore = useProgramsStore();
const program = computed(() => programsStore.featuredPrograms.find(p => String(p.id) === String(route.params.id) || p.slug === route.params.id) || null);
watch(program, value => {
  if (!value) return;
  const path = localizedPath(programPath(value), locale.value);
  if (path !== route.path) void router.replace({ path, query: route.query, hash: route.hash });
});

onMounted(async () => {
  if (!programsStore.loaded && !programsStore.loading) {
    await programsStore.fetchPrograms();
  }
});
</script>

<style scoped>
.program-details-page { min-height: 60vh; background: #F5F7FC; color: #25397C; }
.program-state { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 60vh; gap: 20px; padding: 48px 20px; text-align: center; }
.program-state h1 { font-size: 28px; font-weight: 700; margin-bottom: 12px; }
.program-state p { margin-block: 12px; color: #4a5d82; }
.program-state a, .program-state button { display: inline-flex; align-items: center; justify-content: center; min-height: 44px; padding: 10px 20px; border-radius: 10px; font-weight: 600; }
.program-state a { color: #25397C; text-underline-offset: 4px; }
.program-state button { background: #25397C; color: #fff; border: 0; cursor: pointer; }
</style>
