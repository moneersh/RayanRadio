<template>
  <div class="min-h-screen flex flex-col bg-base-100">
    <AppHeader />
    <main class="flex-1">
      <ProgramDetails v-if="program" :program="program" />
      <div
        v-else
        class="min-h-screen flex items-center justify-center bg-gradient-to-br from-base-100 via-primary/3 to-secondary/5"
      >
        <div class="text-center">
          <h1 class="text-3xl font-black text-rayan-purple mb-4">
            {{ locale === "ar" ? "جاري التحميل..." : "Loading..." }}
          </h1>
          <div
            class="animate-spin inline-block w-8 h-8 border-4 border-rayan-orange border-t-transparent rounded-full"
          ></div>
        </div>
      </div>
    </main>
    <AppFooter />
  </div>
</template>

<script setup lang="ts">
import { computed, onMounted } from "vue";
import { useRoute } from "vue-router";
import { useI18n } from "vue-i18n";
import AppHeader from "../components/layout/AppHeader.vue";
import AppFooter from "../components/layout/AppFooter.vue";
import ProgramDetails from "../components/programs/ProgramDetails.vue";
import { useProgramsStore } from "../store/useProgramsStore";
import type { Program } from "../types/content";

const route = useRoute();
const { locale } = useI18n();
const programsStore = useProgramsStore();

const program = computed(() => {
  const id = route.params.id as string;
  return programsStore.programs.find((p) => p.id === id) || null;
});

onMounted(async () => {
  if (programsStore.programs.length === 0) {
    await programsStore.fetchPrograms();
  }
});
</script>
