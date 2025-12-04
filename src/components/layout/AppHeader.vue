<template>
  <header
    class="fixed top-0 left-0 right-0 z-50 bg-gradient-to-br from-rayan-dark/95 via-rayan-purple/95 to-rayan-dark/95 backdrop-blur-xl border-b border-rayan-orange/30 shadow-2xl overflow-hidden"
    :class="{ 'rtl-header': isArabic }"
  >
    <!-- Decorative Background Elements -->
    <div class="absolute inset-0 opacity-20">
      <div
        class="absolute top-0 left-0 w-32 h-32 bg-rayan-orange rounded-full mix-blend-multiply filter blur-xl animate-pulse"
      />
      <div
        class="absolute top-0 right-0 w-32 h-32 bg-rayan-purple rounded-full mix-blend-multiply filter blur-xl animate-pulse animation-delay-2000"
      />
    </div>
    <div class="relative container mx-auto px-3 sm:px-4 lg:px-6">
      <div class="flex items-center justify-between h-14 sm:h-16 lg:h-20">
        <!-- Logo Section -->
        <div class="flex-shrink-0 flex items-center">
          <router-link
            to="/"
            class="flex items-center space-x-2 sm:space-x-3 group"
            :class="{ 'space-x-reverse': isArabic }"
          >
            <!-- Rayan FM Logo -->
            <div
              class="relative w-10 h-10 sm:w-12 sm:h-12 lg:w-16 lg:h-16 group-hover:scale-105 transition-transform duration-300"
            >
              <!-- Logo Image with Brand Styling -->
              <div
                class="relative w-full h-full rounded-xl lg:rounded-2xl overflow-hidden shadow-xl bg-gradient-to-br from-white/20 to-white/5 backdrop-blur-md ring-1 sm:ring-2 ring-rayan-orange/50 group-hover:ring-rayan-orange/80 transition-all duration-500 group-hover:scale-110"
              >
                <img
                  v-if="!logoError"
                  :src="logoUrl"
                  alt="Rayan FM Logo"
                  class="w-full h-full object-cover"
                  @error="handleLogoError"
                />
                <!-- Fallback with same styling if logo fails to load -->
                <div
                  v-if="logoError"
                  class="absolute inset-0 rounded-xl lg:rounded-2xl bg-gradient-to-br from-rayan-orange to-rayan-purple shadow-xl flex items-center justify-center"
                >
                  <div
                    class="w-6 h-6 sm:w-7 sm:h-7 lg:w-8 lg:h-8 bg-white/20 backdrop-blur-sm rounded-lg flex items-center justify-center shadow-inner"
                  >
                    <span
                      class="text-white font-black text-sm sm:text-base lg:text-lg drop-shadow-lg"
                      >R</span
                    >
                  </div>
                </div>
                <!-- Glass overlay effect -->
                <div
                  class="absolute inset-0 bg-gradient-to-r from-rayan-orange/20 to-rayan-purple/20 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-xl lg:rounded-2xl"
                />
              </div>
              <!-- Enhanced sound waves animation - hidden on mobile -->
              <div
                class="hidden sm:block absolute inset-0 rounded-xl lg:rounded-2xl border-2 border-rayan-orange/40 animate-ping"
              />
              <div
                class="hidden sm:block absolute inset-0 rounded-xl lg:rounded-2xl border border-rayan-purple/30 animate-pulse animation-delay-1000"
              />
            </div>

            <!-- Brand Text -->
            <div class="flex flex-col">
              <h1
                class="text-base sm:text-xl lg:text-2xl font-black bg-gradient-to-r from-white via-rayan-orange to-white bg-clip-text text-transparent leading-tight drop-shadow-lg"
                :class="{ 'font-arabic': isArabic, 'font-display': !isArabic }"
              >
                {{ isArabic ? "راديو الريان" : "Rayan FM" }}
              </h1>
              <div
                class="flex items-center space-x-1 sm:space-x-2 -mt-0.5"
                :class="{ 'space-x-reverse': isArabic }"
              >
                <span
                  class="text-xs sm:text-sm lg:text-base font-bold text-white/90 drop-shadow-md tracking-wide"
                  >FM 90.2</span
                >
              </div>
            </div>
          </router-link>
        </div>

        <!-- Desktop Navigation -->
        <nav
          class="hidden lg:flex items-center space-x-4 xl:space-x-6"
          :class="{ 'space-x-reverse': isArabic }"
        >
          <router-link
            v-for="item in navItems"
            :key="item.path"
            :to="item.path"
            class="group relative px-4 py-2 bg-white/10 hover:bg-white/20 backdrop-blur-sm rounded-xl text-white/90 hover:text-white text-sm font-semibold transition-all duration-500 hover:scale-105 hover:shadow-lg border border-white/20 hover:border-rayan-orange/50"
            active-class="bg-gradient-to-r from-rayan-orange to-rayan-purple text-white border-rayan-orange/80 shadow-lg"
          >
            {{ t(item.key) }}
            <!-- Gradient overlay for hover state -->
            <div
              class="absolute inset-0 bg-gradient-to-r from-rayan-orange/20 to-rayan-purple/20 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-xl"
            />
          </router-link>
        </nav>

        <!-- Right Side Actions -->
        <div
          class="flex items-center space-x-2 sm:space-x-3"
          :class="{ 'space-x-reverse': isArabic }"
        >
          <!-- Language Toggle -->
          <button
            class="hidden sm:flex items-center justify-center w-9 h-9 lg:w-10 lg:h-10 rounded-xl bg-white/10 hover:bg-white/20 backdrop-blur-sm transition-all duration-500 hover:scale-110 hover:shadow-lg border border-white/20 hover:border-rayan-orange/50 group relative overflow-hidden"
            :title="isArabic ? 'English' : 'العربية'"
            @click="toggleLanguage"
          >
            <img
              :src="
                isArabic ? '/assets/USAFlag.webp' : '/assets/DruzeStar.webp'
              "
              :alt="isArabic ? 'English' : 'العربية'"
              class="w-6 h-5 lg:w-7 lg:h-5 object-cover rounded-md group-hover:scale-110 transition-transform duration-300 relative z-10 shadow-sm"
            />
            <!-- Gradient overlay for hover state -->
            <div
              class="absolute inset-0 bg-gradient-to-r from-rayan-orange/20 to-rayan-purple/20 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-xl"
            />
          </button>

          <!-- Mobile Menu Button -->
          <button
            class="lg:hidden flex items-center justify-center w-9 h-9 sm:w-10 sm:h-10 rounded-xl bg-white/10 hover:bg-white/20 backdrop-blur-sm transition-all duration-500 hover:scale-110 hover:shadow-lg border border-white/20 hover:border-rayan-orange/50 group relative"
            :class="{
              'bg-gradient-to-r from-rayan-orange to-rayan-purple text-white border-rayan-orange/80 shadow-lg':
                isMobileMenuOpen,
            }"
            @click="toggleMobileMenu"
          >
            <svg
              class="w-5 h-5 sm:w-6 sm:h-6 transition-transform duration-500 text-white/90 group-hover:text-rayan-orange drop-shadow-md relative z-10"
              :class="{ 'rotate-180': isMobileMenuOpen }"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                v-if="!isMobileMenuOpen"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M4 6h16M4 12h16M4 18h16"
              />
              <path
                v-else
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M6 18L18 6M6 6l12 12"
              />
            </svg>
            <!-- Gradient overlay for hover state -->
            <div
              class="absolute inset-0 bg-gradient-to-r from-rayan-orange/20 to-rayan-purple/20 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-xl"
            />
          </button>
        </div>
      </div>

      <!-- Mobile Navigation Menu -->
      <transition
        enter-active-class="transition-all duration-300 ease-out"
        enter-from-class="opacity-0 transform -translate-y-4"
        enter-to-class="opacity-100 transform translate-y-0"
        leave-active-class="transition-all duration-200 ease-in"
        leave-from-class="opacity-100 transform translate-y-0"
        leave-to-class="opacity-0 transform -translate-y-4"
      >
        <div
          v-if="isMobileMenuOpen"
          class="lg:hidden border-t border-rayan-orange/30 bg-gradient-to-br from-rayan-dark/95 via-rayan-purple/95 to-rayan-dark/95 backdrop-blur-xl"
        >
          <div class="px-3 py-4 space-y-3">
            <!-- Mobile Navigation Links -->
            <div class="space-y-2">
              <router-link
                v-for="item in navItems"
                :key="item.path"
                :to="item.path"
                class="group flex items-center justify-between w-full px-4 py-3 bg-white/5 hover:bg-white/15 backdrop-blur-sm rounded-xl text-white/90 hover:text-white transition-all duration-500 hover:scale-105 hover:shadow-lg border border-white/10 hover:border-rayan-orange/50"
                active-class="bg-gradient-to-r from-rayan-orange to-rayan-purple text-white border-rayan-orange/80 shadow-lg"
                @click="closeMobileMenu"
              >
                <span class="font-semibold text-base">{{ t(item.key) }}</span>
                <svg
                  class="w-4 h-4 text-white/60 group-hover:text-rayan-orange transition-colors duration-300"
                  :class="{ 'rotate-180': isArabic }"
                  fill="currentColor"
                  viewBox="0 0 20 20"
                >
                  <path
                    fill-rule="evenodd"
                    d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z"
                    clip-rule="evenodd"
                  />
                </svg>
                <!-- Gradient overlay for hover state -->
                <div
                  class="absolute inset-0 bg-gradient-to-r from-rayan-orange/20 to-rayan-purple/20 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-xl"
                />
              </router-link>
            </div>

            <!-- Mobile Actions -->
            <div class="pt-4 border-t border-white/20">
              <div class="flex items-center justify-center">
                <!-- Mobile Language Toggle -->
                <button
                  class="flex items-center justify-center space-x-2 px-6 py-3 rounded-xl bg-white/10 hover:bg-white/20 backdrop-blur-sm text-white font-semibold transition-all duration-500 hover:shadow-lg border border-white/20 hover:border-rayan-orange/50 group relative"
                  :class="{ 'space-x-reverse': isArabic }"
                  @click="toggleLanguage"
                >
                  <img
                    :src="
                      isArabic
                        ? '/assets/USAFlag.webp'
                        : '/assets/DruzeStar.webp'
                    "
                    :alt="isArabic ? 'English' : 'العربية'"
                    class="w-7 h-5 object-cover rounded-md group-hover:scale-110 transition-transform duration-300 shadow-sm"
                  />
                  <span class="relative z-10 text-base">{{
                    isArabic ? "English" : "العربية"
                  }}</span>
                  <!-- Gradient overlay for hover state -->
                  <div
                    class="absolute inset-0 bg-gradient-to-r from-rayan-orange/20 to-rayan-purple/20 opacity-0 group-hover:opacity-100 transition-opacity duration-500 rounded-xl"
                  />
                </button>
              </div>
            </div>
          </div>
        </div>
      </transition>
    </div>
  </header>

  <!-- Header Spacer -->
  <div class="h-14 sm:h-16 lg:h-20" />
</template>

<script setup lang="ts">
import { ref, watch, computed } from "vue";
import { useI18n } from "vue-i18n";
import { useSiteStore } from "../../store/useSiteStore";
import { getAssetPath } from "../../utils/assets";

// Logo URL using Vite's base configuration
const logoUrl = ref(getAssetPath("logo.webp"));

// Use i18n and site store - same approach as footer
const { t, locale } = useI18n();
const siteStore = useSiteStore();

// Unified reactive flag for Arabic state used across template
const isArabic = computed(() => locale.value === "ar");

// Language toggle function that matches footer approach
const toggleLanguage = () => {
  const newLocale = locale.value === "ar" ? "en" : "ar";
  locale.value = newLocale;
  siteStore.setLocale(newLocale);
};

// Watch for locale changes to keep store in sync
watch(
  locale,
  (newLocale) => {
    if (siteStore.currentLocale !== newLocale) {
      siteStore.setLocale(newLocale);
    }
  },
  { immediate: true }
);

// Mobile menu state
const isMobileMenuOpen = ref(false);
const logoError = ref(false);

// Logo error handling
const handleLogoError = () => {
  logoError.value = true;
};

// Navigation items
const navItems = [
  { path: "/", key: "nav.home" },
  { path: "/about", key: "nav.about" },
  { path: "/programs", key: "nav.programs" },
  { path: "/contact", key: "nav.contact" },
];

// Mobile menu functions
const toggleMobileMenu = () => {
  isMobileMenuOpen.value = !isMobileMenuOpen.value;
};

const closeMobileMenu = () => {
  isMobileMenuOpen.value = false;
};
</script>

<style scoped>
.rtl-header {
  direction: rtl;
}

/* Typography improvements for English */
.font-display {
  font-family: "Inter", "Segoe UI", system-ui, sans-serif;
  letter-spacing: -0.02em;
}

.font-arabic {
  font-family: "Cairo", "Amiri", sans-serif;
}

/* Better tracking for English text */
.tracking-wide {
  letter-spacing: 0.05em;
}

/* Animation delays for decorative elements */
.animation-delay-1000 {
  animation-delay: 1s;
}

.animation-delay-2000 {
  animation-delay: 2s;
}

.animation-delay-4000 {
  animation-delay: 4s;
}

/* Custom hover effects */
.group:hover .backdrop-blur-sm {
  backdrop-filter: blur(12px);
}

/* Enhanced gradient text animation */
.bg-clip-text {
  background-clip: text;
  -webkit-background-clip: text;
}

/* Glass morphism enhancement */
.backdrop-blur-xl {
  backdrop-filter: blur(20px);
}

/* Ensure proper z-index stacking */
.fixed {
  position: fixed;
}

/* Enhanced shadow effects */
.drop-shadow-lg {
  filter: drop-shadow(0 10px 8px rgb(0 0 0 / 0.04))
    drop-shadow(0 4px 3px rgb(0 0 0 / 0.1));
}

.drop-shadow-md {
  filter: drop-shadow(0 4px 3px rgb(0 0 0 / 0.07))
    drop-shadow(0 2px 2px rgb(0 0 0 / 0.06));
}
</style>
