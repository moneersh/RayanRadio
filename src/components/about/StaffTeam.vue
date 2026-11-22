<template>
  <div class="py-16 bg-base-100">
    <div class="container mx-auto px-4">
      <div class="text-center mb-12">
        <h2 class="text-3xl font-bold mb-6">
          {{ teamTitle || $t("about.meetOurTeam") }}
        </h2>
        <p class="text-lg max-w-4xl mx-auto leading-relaxed">
          {{ teamDescription || $t("about.teamIntro") }}
        </p>
      </div>

      <p
        v-if="staffStore.error"
        class="mb-6 text-center text-sm opacity-70"
        role="status"
      >
        {{ locale === 'ar' ? 'نعرض معلومات الفريق المحفوظة إلى أن تتاح التحديثات المباشرة.' : 'Showing saved team information while live updates are unavailable.' }}
      </p>
      <p
        v-if="staffStore.loading"
        class="sr-only"
        role="status"
      >
        {{ locale === 'ar' ? 'جارٍ تحديث معلومات الفريق' : 'Updating team information' }}
      </p>
      <p
        v-if="!staffStore.loading && teamMembers.length === 0"
        class="staff-empty py-12 text-center opacity-70"
        role="status"
      >
        {{ locale === 'ar' ? 'لا توجد معلومات منشورة عن أعضاء الفريق حالياً.' : 'No staff profiles are currently published.' }}
      </p>

      <!-- Team Members Grid -->
      <div
        class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-8 max-w-7xl mx-auto"
      >
        <div
          v-for="member in teamMembers"
          :key="member.id"
          class="group card bg-base-100 shadow-xl hover:shadow-2xl transition-all duration-500 hover:scale-105 overflow-hidden"
        >
          <!-- Large Image Section -->
          <figure class="relative h-72 sm:h-80 lg:h-96 overflow-hidden bg-blue-50">
            <img
              v-if="member.image && !brokenImages.has(member.image)"
              :src="member.image"
              :alt="member.name"
              class="w-full h-full object-cover object-center transition-all duration-500 group-hover:scale-110"
              loading="lazy"
              @error="brokenImages.add(member.image)"
            >
            <span
              v-else
              class="staff-photo-fallback"
              aria-hidden="true"
            >{{ initials(member.name) }}</span>
            <!-- Gradient overlay for better text readability -->
            <div
              class="absolute inset-0 bg-gradient-to-t from-black/70 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity duration-500"
            />
            <!-- Hover text overlay -->
            <div
              class="absolute bottom-0 left-0 right-0 p-4 sm:p-6 text-white transform translate-y-full group-hover:translate-y-0 transition-transform duration-500"
              aria-hidden="true"
            >
              <h3 class="text-lg sm:text-xl font-bold mb-1 drop-shadow-lg">
                {{ member.name }}
              </h3>
              <p class="text-sm opacity-90 drop-shadow-md">
                {{ member.position }}
              </p>
            </div>
          </figure>

          <!-- Card Content -->
          <div class="card-body p-6 text-center">
            <h3
              class="card-title text-lg justify-center mb-2 group-hover:text-primary transition-colors duration-300"
            >
              {{ member.name }}
            </h3>
            <p
              class="text-sm opacity-70 group-hover:opacity-90 transition-opacity duration-300"
            >
              {{ member.position }}
            </p>
            <p
              v-if="member.bio"
              class="staff-bio text-sm leading-relaxed mt-3 opacity-80"
            >
              {{ member.bio }}
            </p>

            <!-- Decorative elements -->
            <div class="flex justify-center mt-4">
              <div
                class="w-16 h-0.5 bg-gradient-to-r from-transparent via-primary to-transparent"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useStaffStore } from "../../store/useStaffStore";
import { staffImageUrl } from "../../utils/staffApi";

const { locale } = useI18n();
const staffStore = useStaffStore();
const brokenImages = ref(new Set<string>());
const controller = new AbortController();
const teamTitle = computed(() => locale.value === "ar" ? staffStore.staffData.teamInfo.titleAr : staffStore.staffData.teamInfo.titleEn);
const teamDescription = computed(() => locale.value === "ar" ? staffStore.staffData.teamInfo.descriptionAr : staffStore.staffData.teamInfo.descriptionEn);
const teamMembers = computed(() => staffStore.teamMembers.map(member => ({
  id: member.id,
  name: locale.value === "ar" ? member.nameAr : member.nameEn,
  position: locale.value === "ar" ? member.positionAr : member.positionEn,
  image: staffImageUrl(member.image),
  bio: locale.value === "ar" ? member.bio.ar : member.bio.en,
})));
const initials = (name: string) => name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0]).join("");

onMounted(() => { void staffStore.fetchStaffData(controller.signal); });
onBeforeUnmount(() => controller.abort());
</script>

<style scoped>
.staff-photo-fallback { display: flex; align-items: center; justify-content: center; width: 100%; height: 100%; color: #25397c; font-size: 4rem; font-weight: 700; }
.staff-bio { overflow-wrap: anywhere; }
</style>
