<template>
  <!-- Hero Section -->
  <section
    class="hero py-16 sm:py-20 lg:py-24 bg-cover bg-center bg-no-repeat relative flex flex-col items-center justify-center text-center"
    :style="{ backgroundImage: `url('${currentBackground}')` }"
  >
    <!-- Background overlay -->
    <div
      class="absolute inset-0 bg-gradient-to-b from-black/60 via-black/40 to-black/70"
    />
    <div
      class="hero-content text-center text-white relative z-10 flex flex-col items-center justify-center"
    >
      <div
        class="max-w-4xl mx-auto px-4 flex flex-col items-center justify-center text-center"
      >
        <!-- Privacy Icon with decorative lines -->
        <div class="inline-flex items-center justify-center mb-6">
          <div
            class="w-16 h-1 bg-gradient-to-r from-transparent via-rayan-orange to-transparent mr-4"
          />
          <div class="text-5xl sm:text-6xl">🔒</div>
          <div
            class="w-16 h-1 bg-gradient-to-r from-transparent via-rayan-orange to-transparent ml-4"
          />
        </div>

        <h1
          class="mb-6 sm:mb-8 text-4xl sm:text-6xl font-black leading-tight sm:leading-loose bg-gradient-to-r from-rayan-orange via-white to-rayan-blue bg-clip-text text-transparent arabic-title"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("privacy.title") }}
        </h1>

        <p
          class="mb-4 sm:mb-5 text-xl sm:text-2xl font-semibold text-transparent bg-gradient-to-r from-yellow-300 via-yellow-100 to-rayan-light bg-clip-text arabic-subtitle"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("privacy.subtitle") }}
        </p>

        <!-- Last Updated Badge -->
        <div
          class="inline-flex items-center bg-black/20 backdrop-blur-md rounded-full px-6 sm:px-8 py-3 sm:py-4 border border-white/30 shadow-lg hover:shadow-xl transition-all duration-300"
        >
          <svg
            class="w-4 h-4 sm:w-5 sm:h-5 mr-2 sm:mr-3 text-rayan-orange"
            fill="currentColor"
            viewBox="0 0 20 20"
          >
            <path
              fill-rule="evenodd"
              d="M6 2a1 1 0 00-1 1v1H4a2 2 0 00-2 2v10a2 2 0 002 2h12a2 2 0 002-2V6a2 2 0 00-2-2h-1V3a1 1 0 10-2 0v1H7V3a1 1 0 00-1-1zm0 5a1 1 0 000 2h8a1 1 0 100-2H6z"
              clip-rule="evenodd"
            />
          </svg>
          <span class="text-xs sm:text-sm font-semibold text-white/90">
            {{ $t("privacy.lastUpdated") }}: {{ $t("privacy.updateDate") }}
          </span>
        </div>
      </div>
    </div>
  </section>

  <!-- Privacy Policy Content -->
  <div
    class="min-h-screen bg-gradient-to-br from-base-100 via-primary/3 to-secondary/5 relative overflow-hidden"
  >
    <!-- Background decorative elements -->
    <div class="absolute inset-0 opacity-10">
      <div
        class="absolute top-20 left-20 w-40 h-40 bg-gradient-to-br from-rayan-orange to-rayan-blue rounded-full blur-3xl animate-pulse"
      />
      <div
        class="absolute bottom-20 right-20 w-32 h-32 bg-gradient-to-br from-secondary to-accent rounded-full blur-2xl animate-pulse animation-delay-2000"
      />
      <div
        class="absolute top-1/2 left-1/4 w-24 h-24 bg-gradient-to-br from-primary to-rayan-orange rounded-full blur-xl animate-pulse animation-delay-4000"
      />
    </div>

    <div class="container mx-auto px-4 py-12 sm:py-16 lg:py-20 relative z-10">
      <!-- Privacy Policy Content -->
      <div class="max-w-4xl mx-auto">
        <!-- Introduction Section -->
        <div
          class="bg-gradient-to-br from-white/95 via-white/90 to-rayan-orange/5 backdrop-blur-md rounded-3xl shadow-2xl border border-white/30 p-8 md:p-12 mb-8 hover:shadow-[0_20px_60px_rgba(245,126,32,0.3)] hover:scale-[1.02] transition-all duration-500"
        >
          <div class="flex items-start mb-6">
            <div
              class="w-14 h-14 bg-gradient-to-br from-rayan-orange to-rayan-blue rounded-2xl flex items-center justify-center text-white text-3xl mr-6 flex-shrink-0 shadow-lg"
            >
              📋
            </div>
            <div class="flex-1">
              <h2
                class="text-3xl md:text-4xl font-bold mb-6 bg-gradient-to-r from-rayan-orange to-rayan-blue bg-clip-text text-transparent"
              >
                {{ $t("privacy.introduction.title") }}
              </h2>
              <p class="text-lg leading-relaxed mb-4 text-gray-700">
                {{ $t("privacy.introduction.content1") }}
              </p>
              <p class="text-lg leading-relaxed text-gray-700">
                {{ $t("privacy.introduction.content2") }}
              </p>
            </div>
          </div>
        </div>

        <!-- Information Collection Section -->
        <div
          class="bg-gradient-to-br from-white/90 to-primary/5 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 p-8 md:p-12 mb-8 hover:shadow-3xl transition-all duration-500"
        >
          <div class="flex items-start mb-6">
            <div
              class="w-12 h-12 bg-gradient-to-br from-secondary to-accent rounded-2xl flex items-center justify-center text-white text-2xl mr-6 flex-shrink-0"
            >
              📊
            </div>
            <div class="flex-1">
              <h2 class="text-3xl font-bold mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.infoCollection.title") }}
              </h2>
              <p class="text-lg leading-relaxed mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.infoCollection.intro") }}
              </p>
              <div class="space-y-4">
                <div
                  class="bg-white/50 rounded-2xl p-6 border border-primary/10"
                >
                  <h3
                    class="text-xl font-semibold mb-3 flex items-center"
                    style="color: var(--rayan-blue)"
                  >
                    {{ $t("privacy.infoCollection.personal.title") }}
                  </h3>
                  <p style="color: var(--rayan-blue)">
                    {{ $t("privacy.infoCollection.personal.content") }}
                  </p>
                </div>
                <div
                  class="bg-white/50 rounded-2xl p-6 border border-primary/10"
                >
                  <h3
                    class="text-xl font-semibold mb-3 flex items-center"
                    style="color: var(--rayan-blue)"
                  >
                    {{ $t("privacy.infoCollection.technical.title") }}
                  </h3>
                  <p style="color: var(--rayan-blue)">
                    {{ $t("privacy.infoCollection.technical.content") }}
                  </p>
                </div>
                <div
                  class="bg-white/50 rounded-2xl p-6 border border-primary/10"
                >
                  <h3
                    class="text-xl font-semibold mb-3 flex items-center"
                    style="color: var(--rayan-blue)"
                  >
                    {{ $t("privacy.infoCollection.interaction.title") }}
                  </h3>
                  <p style="color: var(--rayan-blue)">
                    {{ $t("privacy.infoCollection.interaction.content") }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- How We Use Information Section -->
        <div
          class="bg-white/90 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 p-8 md:p-12 mb-8 hover:shadow-3xl transition-all duration-500"
        >
          <div class="flex items-start mb-6">
            <div
              class="w-12 h-12 bg-gradient-to-br from-primary to-rayan-blue rounded-2xl flex items-center justify-center text-white text-2xl mr-6 flex-shrink-0"
            >
              🎯
            </div>
            <div class="flex-1">
              <h2 class="text-3xl font-bold mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.usage.title") }}
              </h2>
              <p class="text-lg leading-relaxed mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.usage.intro") }}
              </p>
              <div class="grid md:grid-cols-2 gap-4">
                <div
                  class="bg-gradient-to-br from-rayan-orange/10 to-rayan-blue/10 rounded-2xl p-6 border border-rayan-orange/20"
                >
                  <div class="flex items-center mb-3">
                    <div class="text-2xl mr-3">📻</div>
                    <p class="font-medium" style="color: var(--rayan-blue)">
                      {{ $t("privacy.usage.point1") }}
                    </p>
                  </div>
                </div>
                <div
                  class="bg-gradient-to-br from-secondary/10 to-accent/10 rounded-2xl p-6 border border-secondary/20"
                >
                  <div class="flex items-center mb-3">
                    <div class="text-2xl mr-3">📬</div>
                    <p class="font-medium" style="color: var(--rayan-blue)">
                      {{ $t("privacy.usage.point2") }}
                    </p>
                  </div>
                </div>
                <div
                  class="bg-gradient-to-br from-primary/10 to-secondary/10 rounded-2xl p-6 border border-primary/20"
                >
                  <div class="flex items-center mb-3">
                    <div class="text-2xl mr-3">📈</div>
                    <p class="font-medium" style="color: var(--rayan-blue)">
                      {{ $t("privacy.usage.point3") }}
                    </p>
                  </div>
                </div>
                <div
                  class="bg-gradient-to-br from-accent/10 to-rayan-orange/10 rounded-2xl p-6 border border-accent/20"
                >
                  <div class="flex items-center mb-3">
                    <div class="text-2xl mr-3">⚖️</div>
                    <p class="font-medium" style="color: var(--rayan-blue)">
                      {{ $t("privacy.usage.point4") }}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Data Sharing Section -->
        <div
          class="bg-gradient-to-br from-white/90 to-red/5 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 p-8 md:p-12 mb-8 hover:shadow-3xl transition-all duration-500"
        >
          <div class="flex items-start mb-6">
            <div
              class="w-12 h-12 bg-gradient-to-br from-red-500 to-red-600 rounded-2xl flex items-center justify-center text-white text-2xl mr-6 flex-shrink-0"
            >
              🚫
            </div>
            <div class="flex-1">
              <h2 class="text-3xl font-bold mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.sharing.title") }}
              </h2>
              <div class="bg-red-50 border border-red-200 rounded-2xl p-6 mb-6">
                <p class="text-lg font-semibold text-red-800 mb-2">
                  {{ $t("privacy.sharing.guarantee") }}
                </p>
              </div>
              <p class="text-lg leading-relaxed mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.sharing.intro") }}
              </p>
              <div class="space-y-4">
                <div class="flex items-start">
                  <div
                    class="w-8 h-8 bg-gradient-to-br from-blue-500 to-blue-600 rounded-full flex items-center justify-center text-white text-sm mr-4 flex-shrink-0 mt-1"
                  >
                    🔧
                  </div>
                  <p style="color: var(--rayan-blue)">
                    {{ $t("privacy.sharing.providers") }}
                  </p>
                </div>
                <div class="flex items-start">
                  <div
                    class="w-8 h-8 bg-gradient-to-br from-gray-500 to-gray-600 rounded-full flex items-center justify-center text-white text-sm mr-4 flex-shrink-0 mt-1"
                  >
                    ⚖️
                  </div>
                  <p style="color: var(--rayan-blue)">
                    {{ $t("privacy.sharing.legal") }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Cookies Section -->
        <div
          class="bg-white/90 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 p-8 md:p-12 mb-8 hover:shadow-3xl transition-all duration-500"
        >
          <div class="flex items-start mb-6">
            <div
              class="w-12 h-12 bg-gradient-to-br from-yellow-500 to-orange-500 rounded-2xl flex items-center justify-center text-white text-2xl mr-6 flex-shrink-0"
            >
              🍪
            </div>
            <div class="flex-1">
              <h2 class="text-3xl font-bold mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.cookies.title") }}
              </h2>
              <p class="text-lg leading-relaxed mb-4" style="color: var(--rayan-blue)">
                {{ $t("privacy.cookies.content1") }}
              </p>
              <p class="text-lg leading-relaxed" style="color: var(--rayan-blue)">
                {{ $t("privacy.cookies.content2") }}
              </p>
            </div>
          </div>
        </div>

        <!-- Your Rights Section -->
        <div
          class="bg-gradient-to-br from-white/90 to-green/5 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 p-8 md:p-12 mb-8 hover:shadow-3xl transition-all duration-500"
        >
          <div class="flex items-start mb-6">
            <div
              class="w-12 h-12 bg-gradient-to-br from-green-500 to-green-600 rounded-2xl flex items-center justify-center text-white text-2xl mr-6 flex-shrink-0"
            >
              ✅
            </div>
            <div class="flex-1">
              <h2 class="text-3xl font-bold mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.rights.title") }}
              </h2>
              <p class="text-lg leading-relaxed mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.rights.intro") }}
              </p>
              <div class="grid md:grid-cols-1 gap-4">
                <div
                  class="flex items-center bg-green-50 rounded-2xl p-4 border border-green-200"
                >
                  <div class="text-2xl mr-4">🔍</div>
                  <p class="font-medium" style="color: var(--rayan-blue)">
                    {{ $t("privacy.rights.access") }}
                  </p>
                </div>
                <div
                  class="flex items-center bg-blue-50 rounded-2xl p-4 border border-blue-200"
                >
                  <div class="text-2xl mr-4">✏️</div>
                  <p class="font-medium" style="color: var(--rayan-blue)">
                    {{ $t("privacy.rights.correction") }}
                  </p>
                </div>
                <div
                  class="flex items-center bg-rayan-light rounded-2xl p-4 border border-rayan-gray"
                >
                  <div class="text-2xl mr-4">🚫</div>
                  <p class="font-medium" style="color: var(--rayan-blue)">
                    {{ $t("privacy.rights.withdraw") }}
                  </p>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Contact Section -->
        <div
          class="bg-gradient-to-br from-white/90 to-primary/10 backdrop-blur-sm rounded-3xl shadow-2xl border border-white/20 p-8 md:p-12 mb-8 hover:shadow-3xl transition-all duration-500"
        >
          <div class="flex items-start mb-6">
            <div
              class="w-12 h-12 bg-gradient-to-br from-rayan-orange to-rayan-blue rounded-2xl flex items-center justify-center text-white text-2xl mr-6 flex-shrink-0"
            >
              📞
            </div>
            <div class="flex-1">
              <h2 class="text-3xl font-bold mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.contact.title") }}
              </h2>
              <p class="text-lg leading-relaxed mb-6" style="color: var(--rayan-blue)">
                {{ $t("privacy.contact.intro") }}
              </p>
              <div class="grid md:grid-cols-1 gap-4">
                <div
                  class="flex items-center bg-gradient-to-r from-rayan-orange/10 to-rayan-blue/10 rounded-2xl p-6 border border-rayan-orange/20"
                >
                  <div class="text-3xl mr-4">📧</div>
                  <div>
                    <p class="text-sm font-medium mb-1" style="color: var(--rayan-blue)">
                      {{ $t("privacy.contact.email") }}
                    </p>
                    <a
                      href="mailto:info@rayanfm.net"
                      class="text-xl font-bold text-rayan-orange hover:text-rayan-blue transition-colors duration-300"
                    >
                      info@rayanfm.net
                    </a>
                  </div>
                </div>
                <div
                  class="flex items-center bg-gradient-to-r from-secondary/10 to-accent/10 rounded-2xl p-6 border border-secondary/20"
                >
                  <div class="text-3xl mr-4">📍</div>
                  <div>
                    <p class="text-sm font-medium mb-1" style="color: var(--rayan-blue)">
                      {{ $t("privacy.contact.address") }}
                    </p>
                    <p class="text-lg font-semibold" style="color: var(--rayan-blue)">
                      {{ $t("privacy.contact.location") }}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>

        <!-- Footer Note -->
        <div class="text-center mt-16 mb-8">
          <div
            class="inline-flex items-center bg-gradient-to-r from-white/90 to-white/80 backdrop-blur-md rounded-2xl p-6 shadow-2xl border border-white/30 hover:shadow-[0_20px_60px_rgba(245,126,32,0.2)] transition-all duration-300"
          >
            <div class="text-4xl mr-4">🔒</div>
            <div class="text-left">
              <p
                class="text-lg font-semibold mb-1 bg-gradient-to-r from-rayan-orange to-rayan-blue bg-clip-text text-transparent"
              >
                © 2025 {{ $t("hero.title") }} -
                {{ $t("footer.rights", { year: new Date().getFullYear() }) }}
              </p>
              <p class="text-gray-700">
                {{ $t("privacy.footer.commitment") }}
              </p>
            </div>
          </div>
        </div>

        <!-- Return to Home Button -->
        <div class="text-center mt-12 mb-8">
          <router-link
            to="/"
            class="group inline-flex items-center gap-3 bg-gradient-to-r from-rayan-orange to-rayan-blue hover:from-rayan-blue hover:to-rayan-orange text-white font-bold px-8 py-4 rounded-full shadow-2xl hover:shadow-[0_20px_60px_rgba(245,126,32,0.4)] transform hover:scale-110 transition-all duration-300"
          >
            <svg
              class="w-6 h-6 transform group-hover:-translate-x-1 transition-transform duration-300"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M10 19l-7-7m0 0l7-7m-7 7h18"
              />
            </svg>
            <span class="text-lg">{{
              $t("privacy.returnHome") || "العودة إلى الصفحة الرئيسية"
            }}</span>
            <svg class="w-6 h-6" fill="currentColor" viewBox="0 0 20 20">
              <path
                d="M10.707 2.293a1 1 0 00-1.414 0l-7 7a1 1 0 001.414 1.414L4 10.414V17a1 1 0 001 1h2a1 1 0 001-1v-2a1 1 0 011-1h2a1 1 0 011 1v2a1 1 0 001 1h2a1 1 0 001-1v-6.586l.293.293a1 1 0 001.414-1.414l-7-7z"
              />
            </svg>
          </router-link>
        </div>
      </div>
    </div>
  </div>
</template>

<script setup lang="ts">
import { useSeo } from "@/composables/useSeo";
import { useRandomBackground } from "@/composables/useRandomBackground";
import { useI18n } from "vue-i18n";

const { t } = useI18n();

// Random background
const { currentBackground } = useRandomBackground();

// SEO with comprehensive metadata
useSeo({
  title: t("pages.privacyPolicy.metaTitle"),
  description: t("pages.privacyPolicy.metaDescription"),
  keywords: t("pages.privacyPolicy.keywords").split(", "),
  ogTitle: t("pages.privacyPolicy.ogTitle"),
  ogDescription: t("pages.privacyPolicy.ogDescription"),
  type: "article",
  breadcrumbs: [
    { name: t("nav.home"), url: "/" },
    { name: t("privacy.title"), url: "/privacy-policy" },
  ],
});
</script>

<style scoped>
@keyframes float {
  0%,
  100% {
    transform: translateY(0px);
  }
  50% {
    transform: translateY(-20px);
  }
}

.animation-delay-2000 {
  animation-delay: 2s;
}

.animation-delay-4000 {
  animation-delay: 4s;
}

/* Enhanced hover effects */
.group:hover svg {
  filter: drop-shadow(0 0 8px currentColor);
}

/* Smooth transitions for all interactive elements */
* {
  transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
}
</style>
