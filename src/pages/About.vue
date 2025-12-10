<template>
  <!-- Hero Section -->
  <section
    class="hero py-16 sm:py-20 lg:py-24 bg-cover bg-center bg-no-repeat relative flex flex-col items-center justify-center text-center"
    :style="{ backgroundImage: `url('${currentBackground}')` }"
  >
    <!-- Background overlay -->
    <div class="absolute inset-0" />
    <div
      class="hero-content text-center text-white relative z-10 flex flex-col items-center justify-center"
    >
      <div
        class="max-w-4xl mx-auto px-4 flex flex-col items-center justify-center text-center"
      >
        <h1
          class="mb-6 sm:mb-8 text-4xl sm:text-6xl font-black leading-tight sm:leading-loose bg-gradient-to-r from-rayan-orange via-white to-rayan-purple bg-clip-text text-transparent arabic-title text-center"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("about.heroTitle") }}
        </h1>
        <p
          class="mb-4 sm:mb-5 text-xl sm:text-2xl font-semibold text-transparent bg-gradient-to-r from-yellow-300 via-yellow-100 to-rayan-light bg-clip-text arabic-subtitle text-center"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("about.heroDescription1") }}
        </p>
        <p
          class="mb-6 sm:mb-8 text-base sm:text-lg leading-relaxed text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10 text-center"
          :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
        >
          {{ $t("about.heroDescription2") }}
        </p>
      </div>
    </div>
  </section>

  <!-- Enhanced Statistics Section -->
  <div
    id="statistics"
    class="flex flex-col items-center justify-center text-center w-full"
  >
    <StatisticsSection />
  </div>

  <!-- Mechanisms Section -->
  <section
    id="mechanisms"
    class="py-12 lg:py-16 bg-gradient-to-br from-base-100 via-primary/3 to-secondary/5 relative overflow-hidden flex flex-col items-center justify-center text-center"
  >
    <!-- Background decorative elements -->
    <div class="absolute inset-0 opacity-10">
      <div
        class="absolute top-10 left-10 w-40 h-40 bg-gradient-to-br from-rayan-orange to-rayan-purple rounded-full blur-3xl animate-pulse"
      />
      <div
        class="absolute bottom-10 right-10 w-32 h-32 bg-gradient-to-br from-secondary to-accent rounded-full blur-2xl animate-pulse"
        style="animation-delay: 1s"
      />
      <div
        class="absolute top-1/2 left-1/4 w-24 h-24 bg-gradient-to-br from-primary to-rayan-orange rounded-full blur-xl animate-pulse"
        style="animation-delay: 2s"
      />
    </div>

    <div
      class="container mx-auto px-4 relative z-10 flex flex-col items-center justify-center text-center"
    >
      <div
        class="max-w-6xl mx-auto flex flex-col items-center justify-center text-center"
      >
        <!-- Enhanced Header -->
        <div
          class="text-center mb-8 lg:mb-10 flex flex-col items-center justify-center"
        >
          <h2
            class="text-3xl lg:text-4xl font-black mb-4 bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent arabic-section-title"
            :class="{ 'arabic-font': $i18n.locale === 'ar' }"
          >
            {{ $t("about.mechanisms.title") }}
          </h2>
          <div class="flex items-center justify-center mb-4 w-full">
            <div
              class="w-16 h-1 bg-gradient-to-r from-primary to-secondary rounded-full"
            />
            <div class="w-3 h-3 bg-accent rounded-full mx-2" />
            <div
              class="w-16 h-1 bg-gradient-to-r from-secondary to-accent rounded-full"
            />
          </div>
          <p
            class="text-lg lg:text-xl text-gray-600 max-w-2xl mx-auto arabic-section-subtitle text-center"
            :class="{ 'arabic-font': $i18n.locale === 'ar' }"
          >
            {{ $t("about.mechanisms.description") }}
          </p>
        </div>

        <!-- Mechanisms Grid -->
        <div
          class="max-w-6xl mx-auto flex flex-col items-center justify-center text-center"
        >
          <div
            class="bg-white/90 backdrop-blur-sm rounded-2xl shadow-xl border border-white/30 p-4 lg:p-6 flex flex-col items-center justify-center text-center"
          >
            <div
              class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 w-full justify-items-center text-center"
            >
              <!-- Mechanism 1 -->
              <div
                class="group bg-white/95 backdrop-blur-sm rounded-xl shadow-md border border-white/30 p-3 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 hover:bg-white/98 relative overflow-hidden"
              >
                <!-- Decorative gradient overlay -->
                <div
                  class="absolute inset-0 bg-gradient-to-br from-rayan-orange/5 to-rayan-purple/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                />
                <div
                  class="flex flex-col items-center justify-center text-center gap-3 relative z-10 w-full"
                >
                  <div
                    class="w-10 h-10 bg-gradient-to-br from-rayan-orange to-rayan-purple rounded-lg flex items-center justify-center text-white shadow-md group-hover:scale-105 transition-all duration-300 flex-shrink-0"
                  >
                    <span class="text-lg block text-center leading-none"
                      >💡</span
                    >
                  </div>
                  <div class="w-full">
                    <p
                      class="text-xs leading-snug text-gray-700 group-hover:text-gray-900 transition-colors duration-300 arabic-text"
                      :class="{
                        'arabic-font leading-relaxed': $i18n.locale === 'ar',
                      }"
                    >
                      {{ $t("about.mechanisms.item1") }}
                    </p>
                  </div>
                </div>
              </div>

              <!-- Mechanism 2 -->
              <div
                class="group bg-white/95 backdrop-blur-sm rounded-xl shadow-md border border-white/30 p-3 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 hover:bg-white/98 relative overflow-hidden"
              >
                <!-- Decorative gradient overlay -->
                <div
                  class="absolute inset-0 bg-gradient-to-br from-secondary/5 to-accent/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                />
                <div
                  class="flex flex-col items-center justify-center text-center gap-3 relative z-10 w-full"
                >
                  <div
                    class="w-10 h-10 bg-gradient-to-br from-secondary to-accent rounded-lg flex items-center justify-center text-white shadow-md group-hover:scale-105 transition-all duration-300 flex-shrink-0"
                  >
                    <span class="text-lg block text-center leading-none"
                      >📻</span
                    >
                  </div>
                  <div class="w-full">
                    <p
                      class="text-xs leading-snug text-gray-700 group-hover:text-gray-900 transition-colors duration-300 arabic-text"
                      :class="{
                        'arabic-font leading-relaxed': $i18n.locale === 'ar',
                      }"
                    >
                      {{ $t("about.mechanisms.item2") }}
                    </p>
                  </div>
                </div>
              </div>

              <!-- Mechanism 3 -->
              <div
                class="group bg-white/95 backdrop-blur-sm rounded-xl shadow-md border border-white/30 p-3 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 hover:bg-white/98 relative overflow-hidden"
              >
                <!-- Decorative gradient overlay -->
                <div
                  class="absolute inset-0 bg-gradient-to-br from-accent/5 to-primary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                />
                <div
                  class="flex flex-col items-center justify-center text-center gap-3 relative z-10 w-full"
                >
                  <div
                    class="w-10 h-10 bg-gradient-to-br from-accent to-primary rounded-lg flex items-center justify-center text-white shadow-md group-hover:scale-105 transition-all duration-300 flex-shrink-0"
                  >
                    <span class="text-lg block text-center leading-none"
                      >👥</span
                    >
                  </div>
                  <div class="w-full">
                    <p
                      class="text-xs leading-snug text-gray-700 group-hover:text-gray-900 transition-colors duration-300 arabic-text"
                      :class="{
                        'arabic-font leading-relaxed': $i18n.locale === 'ar',
                      }"
                    >
                      {{ $t("about.mechanisms.item3") }}
                    </p>
                  </div>
                </div>
              </div>

              <!-- Mechanism 4 -->
              <div
                class="group bg-white/95 backdrop-blur-sm rounded-xl shadow-md border border-white/30 p-3 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 hover:bg-white/98 relative overflow-hidden"
              >
                <!-- Decorative gradient overlay -->
                <div
                  class="absolute inset-0 bg-gradient-to-br from-primary/5 to-secondary/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                />
                <div
                  class="flex flex-col items-center justify-center text-center gap-3 relative z-10 w-full"
                >
                  <div
                    class="w-10 h-10 bg-gradient-to-br from-primary to-secondary rounded-lg flex items-center justify-center text-white shadow-md group-hover:scale-105 transition-all duration-300 flex-shrink-0"
                  >
                    <span class="text-lg block text-center leading-none"
                      >💻</span
                    >
                  </div>
                  <div class="w-full">
                    <p
                      class="text-xs leading-snug text-gray-700 group-hover:text-gray-900 transition-colors duration-300 arabic-text"
                      :class="{
                        'arabic-font leading-relaxed': $i18n.locale === 'ar',
                      }"
                    >
                      {{ $t("about.mechanisms.item4") }}
                    </p>
                  </div>
                </div>
              </div>

              <!-- Mechanism 5 -->
              <div
                class="group bg-white/95 backdrop-blur-sm rounded-xl shadow-md border border-white/30 p-3 hover:shadow-lg transition-all duration-300 hover:-translate-y-1 hover:bg-white/98 relative overflow-hidden"
              >
                <!-- Decorative gradient overlay -->
                <div
                  class="absolute inset-0 bg-gradient-to-br from-secondary/5 to-accent/5 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
                />
                <div
                  class="flex flex-col items-center justify-center text-center gap-3 relative z-10 w-full"
                >
                  <div
                    class="w-10 h-10 bg-gradient-to-br from-secondary to-accent rounded-lg flex items-center justify-center text-white shadow-md group-hover:scale-105 transition-all duration-300 flex-shrink-0"
                  >
                    <span class="text-lg block text-center leading-none"
                      >⚡</span
                    >
                  </div>
                  <div class="w-full">
                    <p
                      class="text-xs leading-snug text-gray-700 group-hover:text-gray-900 transition-colors duration-300 arabic-text"
                      :class="{
                        'arabic-font leading-relaxed': $i18n.locale === 'ar',
                      }"
                    >
                      {{ $t("about.mechanisms.item5") }}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- Goals Section -->
  <section
    id="goals"
    class="py-12 lg:py-16 bg-gradient-to-br from-base-100 via-primary/5 to-secondary/5 relative overflow-hidden"
  >
    <!-- Background Pattern -->
    <div class="absolute inset-0 opacity-5">
      <div
        class="absolute top-0 left-0 w-full h-full bg-[radial-gradient(circle_at_1px_1px,rgba(255,255,255,0.15)_1px,transparent_0)] bg-[size:40px_40px]"
      />
    </div>

    <!-- Floating Elements -->
    <div class="absolute inset-0 overflow-hidden pointer-events-none">
      <div
        class="absolute top-20 left-16 w-20 h-20 bg-primary/10 rounded-full blur-xl animate-pulse"
      />
      <div
        class="absolute bottom-32 right-20 w-32 h-32 bg-secondary/10 rounded-full blur-2xl animate-pulse delay-1000"
      />
      <div
        class="absolute top-1/2 left-8 w-16 h-16 bg-accent/10 rounded-full blur-lg animate-pulse delay-500"
      />
    </div>

    <div class="container mx-auto px-4 relative z-10">
      <div class="max-w-7xl mx-auto">
        <!-- Enhanced Header -->
        <div class="text-center mb-8 lg:mb-12">
          <div
            class="inline-flex items-center justify-center w-12 h-12 bg-gradient-to-br from-primary to-secondary rounded-xl shadow-lg mb-6 transform hover:rotate-3 transition-transform duration-300"
          >
            <svg
              class="w-6 h-6 text-white"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-width="2"
                d="M13 10V3L4 14h7v7l9-11h-7z"
              />
            </svg>
          </div>
          <h2
            class="text-3xl lg:text-4xl font-bold mb-4 bg-gradient-to-r from-primary via-secondary to-accent bg-clip-text text-transparent"
          >
            {{ $t("about.goals.title") }}
          </h2>
          <div class="flex items-center justify-center mb-4">
            <div
              class="w-16 h-1 bg-gradient-to-r from-primary to-secondary rounded-full"
            />
            <div
              class="w-16 h-1 bg-gradient-to-r from-secondary to-accent rounded-full"
            />
          </div>
        </div>

        <!-- Goals Grid -->
        <div
          class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 lg:gap-4"
        >
          <!-- Goal 1: Heritage -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-primary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-primary/5 to-primary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-secondary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div class="p-3 lg:p-4 relative z-10">
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-primary to-primary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">📚</span>
                  </div>
                  <div class="ml-2">
                    <div
                      class="w-6 h-0.5 bg-primary/50 group-hover:bg-primary transition-colors duration-300"
                    />
                  </div>
                </div>
                <p
                  class="text-xs lg:text-sm leading-relaxed text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.goals.item1") }}
                </p>
              </div>
            </div>
          </div>

          <!-- Goal 2: Service Issues -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-secondary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-secondary/5 to-secondary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-secondary to-accent transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div class="p-3 lg:p-4 relative z-10">
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-secondary to-secondary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">🛠️</span>
                  </div>
                  <div class="ml-2">
                    <div
                      class="w-6 h-0.5 bg-secondary/50 group-hover:bg-secondary transition-colors duration-300"
                    />
                  </div>
                </div>
                <p
                  class="text-xs lg:text-sm leading-relaxed text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.goals.item2") }}
                </p>
              </div>
            </div>
          </div>

          <!-- Goal 3: Dialogue Culture -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-accent/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-accent/5 to-accent/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-accent to-primary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div class="p-3 lg:p-4 relative z-10">
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-accent to-accent/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">💬</span>
                  </div>
                  <div class="ml-2">
                    <div
                      class="w-6 h-0.5 bg-accent/50 group-hover:bg-accent transition-colors duration-300"
                    />
                  </div>
                </div>
                <p
                  class="text-xs lg:text-sm leading-relaxed text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.goals.item3") }}
                </p>
              </div>
            </div>
          </div>

          <!-- Goal 4: Listener Focus -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-primary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-primary/5 to-primary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-secondary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div class="p-3 lg:p-4 relative z-10">
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-primary to-primary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">❤️</span>
                  </div>
                  <div class="ml-2">
                    <div
                      class="w-6 h-0.5 bg-primary/50 group-hover:bg-primary transition-colors duration-300"
                    />
                  </div>
                </div>
                <p
                  class="text-xs lg:text-sm leading-relaxed text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.goals.item4") }}
                </p>
              </div>
            </div>
          </div>

          <!-- Goal 5: Media Role -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-secondary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-secondary/5 to-secondary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-secondary to-accent transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div class="p-3 lg:p-4 relative z-10">
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-secondary to-secondary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">✏️</span>
                  </div>
                  <div class="ml-2">
                    <div
                      class="w-6 h-0.5 bg-secondary/50 group-hover:bg-secondary transition-colors duration-300"
                    />
                  </div>
                </div>
                <p
                  class="text-xs lg:text-sm leading-relaxed text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.goals.item5") }}
                </p>
              </div>
            </div>
          </div>

          <!-- Goal 6: Local Issues -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-accent/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-accent/5 to-accent/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-accent to-primary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div class="p-3 lg:p-4 relative z-10">
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-accent to-accent/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">🗺️</span>
                  </div>
                  <div class="ml-2">
                    <div
                      class="w-6 h-0.5 bg-accent/50 group-hover:bg-accent transition-colors duration-300"
                    />
                  </div>
                </div>
                <p
                  class="text-xs lg:text-sm leading-relaxed text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.goals.item6") }}
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- Editorial Standards Section -->
  <section
    id="editorial-standards"
    class="py-8 lg:py-12 bg-gradient-to-br from-base-200 via-base-100 to-base-200"
  >
    <div class="container mx-auto px-4">
      <div class="max-w-6xl mx-auto text-center">
        <div class="mb-8">
          <h2
            class="text-3xl lg:text-4xl font-bold mb-4 bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent"
          >
            {{ $t("about.editorialStandards.title") }}
          </h2>
          <div
            class="w-16 h-1 bg-gradient-to-r from-primary to-secondary mx-auto mb-4 rounded-full"
          />
          <p
            class="text-base lg:text-lg leading-relaxed text-base-content/80 max-w-2xl mx-auto"
          >
            {{ $t("about.editorialStandards.description") }}
          </p>
        </div>

        <div
          class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 gap-3 lg:gap-4"
        >
          <!-- Accuracy -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-primary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-primary/5 to-primary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-secondary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div
                class="p-3 lg:p-4 relative z-10 flex flex-col items-center justify-center text-center"
              >
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-primary to-primary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">✓</span>
                  </div>
                </div>
                <h3
                  class="text-xs lg:text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.editorialStandards.accuracy") }}
                </h3>
              </div>
            </div>
          </div>

          <!-- Neutrality -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-secondary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-secondary/5 to-secondary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-secondary to-accent transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div
                class="p-3 lg:p-4 relative z-10 flex flex-col items-center justify-center text-center"
              >
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-secondary to-secondary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">⚖️</span>
                  </div>
                </div>
                <h3
                  class="text-xs lg:text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.editorialStandards.neutrality") }}
                </h3>
              </div>
            </div>
          </div>

          <!-- Credibility -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-accent/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-accent/5 to-accent/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-accent to-primary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div
                class="p-3 lg:p-4 relative z-10 flex flex-col items-center justify-center text-center"
              >
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-accent to-accent/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">❤️</span>
                  </div>
                </div>
                <h3
                  class="text-xs lg:text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.editorialStandards.credibility") }}
                </h3>
              </div>
            </div>
          </div>

          <!-- Objectivity -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-primary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-primary/5 to-primary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-secondary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div
                class="p-3 lg:p-4 relative z-10 flex flex-col items-center justify-center text-center"
              >
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-primary to-primary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">👁️</span>
                  </div>
                </div>
                <h3
                  class="text-xs lg:text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.editorialStandards.objectivity") }}
                </h3>
              </div>
            </div>
          </div>

          <!-- Privacy -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-secondary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-secondary/5 to-secondary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-secondary to-accent transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div
                class="p-3 lg:p-4 relative z-10 flex flex-col items-center justify-center text-center"
              >
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-secondary to-secondary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">🔒</span>
                  </div>
                </div>
                <h3
                  class="text-xs lg:text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.editorialStandards.privacy") }}
                </h3>
              </div>
            </div>
          </div>

          <!-- Transparency -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-accent/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-accent/5 to-accent/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-accent to-primary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div
                class="p-3 lg:p-4 relative z-10 flex flex-col items-center justify-center text-center"
              >
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-accent to-accent/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">🔗</span>
                  </div>
                </div>
                <h3
                  class="text-xs lg:text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.editorialStandards.transparency") }}
                </h3>
              </div>
            </div>
          </div>

          <!-- Integrity -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-primary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-primary/5 to-primary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-secondary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div
                class="p-3 lg:p-4 relative z-10 flex flex-col items-center justify-center text-center"
              >
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-primary to-primary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">🛡️</span>
                  </div>
                </div>
                <h3
                  class="text-xs lg:text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.editorialStandards.integrity") }}
                </h3>
              </div>
            </div>
          </div>

          <!-- Responsibility -->
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-lg hover:shadow-xl border border-white/30 hover:border-secondary/40 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-secondary/5 to-secondary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-300"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-secondary to-accent transform scale-x-0 group-hover:scale-x-100 transition-transform duration-300"
              />
              <div
                class="p-3 lg:p-4 relative z-10 flex flex-col items-center justify-center text-center"
              >
                <div class="flex items-center mb-3">
                  <div
                    class="flex items-center justify-center w-8 h-8 bg-gradient-to-br from-secondary to-secondary/80 rounded-lg shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-sm text-center">👥</span>
                  </div>
                </div>
                <h3
                  class="text-xs lg:text-sm font-semibold text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                  :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
                >
                  {{ $t("about.editorialStandards.responsibility") }}
                </h3>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </section>

  <!-- Enhanced Staff Team Section -->
  <div id="team">
    <StaffTeam />
  </div>
</template>

<script setup lang="ts">
// Make sure the file exists at the specified path, or update the path below if needed
// Update the import paths below if the files are located elsewhere
import StatisticsSection from "../components/about/StatisticsSection.vue";
import StaffTeam from "../components/about/StaffTeam.vue";
import { useSeo } from "../composables/useSeo";
import { useI18n } from "vue-i18n";
import { useRandomBackground } from "../composables/useRandomBackground";

const { t } = useI18n();

// Random background
const { currentBackground } = useRandomBackground();

// SEO with comprehensive metadata
useSeo({
  title: t("pages.about.metaTitle"),
  description: t("pages.about.metaDescription"),
  keywords: t("pages.about.keywords").split(", "),
  ogTitle: t("pages.about.ogTitle"),
  ogDescription: t("pages.about.ogDescription"),
  type: "website",
  breadcrumbs: [
    { name: t("nav.home"), url: "/" },
    { name: t("nav.about"), url: "/about" },
  ],
});
</script>

<style scoped>
/* Hero Section Enhancements */
.hero {
  min-height: 60vh;
  display: flex;
  align-items: center;
  background-attachment: fixed;
  background-size: cover;
  background-position: center;
}

.hero-content {
  padding: 1.5rem 1rem;
  animation: fadeInUp 1s ease-out;
}

@keyframes fadeInUp {
  from {
    opacity: 0;
    transform: translateY(30px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Typography Enhancements */
.arabic-title.arabic-font {
  font-family: "Amiri", "Cairo", "Tajawal", serif;
  font-weight: 900;
  line-height: 1.2;
  letter-spacing: 0.02em;
  text-shadow: 2px 2px 4px rgba(0, 0, 0, 0.3);
}

.arabic-subtitle.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  font-weight: 700;
  line-height: 1.4;
  text-shadow: 1px 1px 2px rgba(0, 0, 0, 0.2);
}

.arabic-description.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  font-weight: 500;
  line-height: 1.8;
  letter-spacing: 0.01em;
}

.arabic-section-title.arabic-font {
  font-family: "Amiri", "Cairo", serif;
  font-weight: 800;
  line-height: 1.3;
  letter-spacing: 0.01em;
}

.arabic-section-subtitle.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  font-weight: 500;
  line-height: 1.6;
}

.arabic-text.arabic-font {
  font-family: "Cairo", "Tajawal", sans-serif;
  font-weight: 500;
  line-height: 1.8;
  letter-spacing: 0.01em;
}

/* Card Enhancements */
.group:hover {
  transform: translateY(-8px);
}

.card-body {
  transition: all 0.3s cubic-bezier(0.4, 0, 0.2, 1);
}

/* Enhanced responsive design */
@media (max-width: 768px) {
  .hero {
    min-height: 50vh;
    background-attachment: scroll;
  }

  .arabic-title {
    font-size: 2.5rem !important;
    line-height: 1.2 !important;
    margin-bottom: 1rem !important;
  }

  .arabic-subtitle {
    font-size: 1.25rem !important;
    margin-bottom: 0.75rem !important;
  }

  .arabic-description {
    font-size: 1rem !important;
    padding: 0.75rem !important;
    margin-bottom: 1.5rem !important;
  }
}
@media (max-width: 640px) {
  .hero-content {
    padding: 1rem;
  }

  .arabic-title {
    font-size: 2rem !important;
  }

  .arabic-subtitle {
    font-size: 1.125rem !important;
  }

  /* Ensure buttons have centered text on mobile */
  button {
    text-align: center;
  }
}

/* Background Elements Animation */
@keyframes float {
  0%,
  100% {
    transform: translateY(0px) rotate(0deg);
  }
  33% {
    transform: translateY(-10px) rotate(1deg);
  }
  66% {
    transform: translateY(-5px) rotate(-1deg);
  }
}

.animate-pulse {
  animation: float 6s ease-in-out infinite;
}

/* Gradient Text Enhancements */
.bg-gradient-to-r {
  background-size: 200% 200%;
  animation: gradientShift 4s ease infinite;
}

@keyframes gradientShift {
  0%,
  100% {
    background-position: 0% 50%;
  }
  50% {
    background-position: 100% 50%;
  }
}

/* Enhanced Shadow System */
.shadow-lg {
  box-shadow: 0 10px 25px rgba(0, 0, 0, 0.1);
}

.shadow-xl {
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.1);
}

.shadow-2xl {
  box-shadow: 0 25px 50px rgba(0, 0, 0, 0.15);
}

.hover\:shadow-2xl:hover {
  box-shadow: 0 25px 50px rgba(0, 0, 0, 0.2);
}

/* Card Hover Effects */
.group {
  transition: all 0.4s cubic-bezier(0.4, 0, 0.2, 1);
}

.group:hover {
  box-shadow: 0 20px 40px rgba(0, 0, 0, 0.12);
}

/* Better Arabic text rendering */
.arabic-font {
  text-rendering: optimizeLegibility;
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* RTL adjustments */
[dir="rtl"] .flex-shrink-0 {
  margin-left: auto;
  margin-right: 0;
}

[dir="rtl"] .gap-4 > * + * {
  margin-left: 0;
  margin-right: 1rem;
}

[dir="rtl"] .gap-6 > * + * {
  margin-left: 0;
  margin-right: 1.5rem;
}

/* Enhanced blur effects */
.backdrop-blur-sm {
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
}

/* Section transitions */
section {
  animation: sectionFadeIn 0.8s ease-out;
}

@keyframes sectionFadeIn {
  from {
    opacity: 0;
    transform: translateY(20px);
  }
  to {
    opacity: 1;
    transform: translateY(0);
  }
}

/* Enhanced button and interactive elements */
.transition-all {
  transition-property: all;
  transition-timing-function: cubic-bezier(0.4, 0, 0.2, 1);
  transition-duration: 300ms;
}

.duration-500 {
  transition-duration: 500ms;
}

/* Improved spacing for Arabic text */
.leading-loose {
  line-height: 2;
}

.arabic-text.text-right {
  text-align: right;
  direction: rtl;
}

/* Enhanced visual hierarchy */
.text-gray-700 {
  color: rgb(55, 65, 81);
}

.text-gray-900 {
  color: rgb(17, 24, 39);
}

.group-hover\:text-gray-900:hover {
  color: rgb(17, 24, 39);
}

/* Refined border radius system */
.rounded-2xl {
  border-radius: 1rem;
}

.rounded-3xl {
  border-radius: 1.5rem;
}

/* Enhanced grid system */
.grid {
  display: grid;
}

.gap-6 {
  gap: 1.5rem;
}

.md\:col-span-2 {
  grid-column: span 2 / span 2;
}

.lg\:col-span-3 {
  grid-column: span 3 / span 3;
}

@media (min-width: 768px) {
  .md\:grid-cols-2 {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}

@media (min-width: 1024px) {
  .lg\:grid-cols-3 {
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .lg\:p-8 {
    padding: 2rem;
  }

  .lg\:text-lg {
    font-size: 1.125rem;
    line-height: 1.75rem;
  }

  .lg\:text-xl {
    font-size: 1.25rem;
    line-height: 1.75rem;
  }

  .lg\:w-16 {
    width: 4rem;
  }

  .lg\:h-16 {
    height: 4rem;
  }
}

/* Performance optimizations */
.transform {
  transform: translateZ(0);
}

/* Enhanced accessibility */
@media (prefers-reduced-motion: reduce) {
  * {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}

/* Focus states for better accessibility */
.group:focus-within {
  outline: 2px solid rgba(59, 130, 246, 0.5);
  outline-offset: 2px;
}

/* Enhanced color palette support */
.bg-white\/90 {
  background-color: rgba(255, 255, 255, 0.9);
}

.bg-white\/95 {
  background-color: rgba(255, 255, 255, 0.95);
}

.bg-white\/98 {
  background-color: rgba(255, 255, 255, 0.98);
}

.text-white\/90 {
  color: rgba(255, 255, 255, 0.9);
}

.border-white\/10 {
  border-color: rgba(255, 255, 255, 0.1);
}

.border-white\/30 {
  border-color: rgba(255, 255, 255, 0.3);
}

/* Icon and emoji enhancements */
.flex-shrink-0 {
  flex-shrink: 0;
}

.text-2xl {
  font-size: 1.5rem;
}

.text-3xl {
  font-size: 1.875rem;
}

/* Enhanced container and layout */
.container {
  max-width: 100%;
  margin-left: auto;
  margin-right: auto;
  padding-left: 1rem;
  padding-right: 1rem;
}

@media (min-width: 640px) {
  .container {
    max-width: 640px;
  }
}

@media (min-width: 768px) {
  .container {
    max-width: 768px;
  }
}

@media (min-width: 1024px) {
  .container {
    max-width: 1024px;
  }
}

@media (min-width: 1280px) {
  .container {
    max-width: 1280px;
  }
}

@media (min-width: 1536px) {
  .container {
    max-width: 1536px;
  }
}
</style>
