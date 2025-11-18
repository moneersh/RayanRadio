<template>
  <!-- Hero Section -->
  <section
    class="hero py-16 sm:py-20 lg:py-24 bg-cover bg-center bg-no-repeat relative"
    :style="{ backgroundImage: `url('${currentBackground}')` }"
  >
    <!-- Background overlay -->
    <div class="absolute inset-0" />
    <div class="hero-content text-center text-white relative z-10">
      <div class="max-w-4xl mx-auto px-4">
        <h1
          class="mb-6 sm:mb-8 text-4xl sm:text-6xl font-black leading-tight sm:leading-loose bg-gradient-to-r from-rayan-orange via-white to-rayan-purple bg-clip-text text-transparent arabic-title"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("about.heroTitle") }}
        </h1>
        <p
          class="mb-4 sm:mb-5 text-xl sm:text-2xl font-semibold text-transparent bg-gradient-to-r from-yellow-300 via-yellow-100 to-rayan-light bg-clip-text arabic-subtitle"
          :class="{ 'arabic-font': $i18n.locale === 'ar' }"
        >
          {{ $t("about.heroDescription1") }}
        </p>
        <p
          class="mb-6 sm:mb-8 text-base sm:text-lg leading-relaxed text-white/90 arabic-description backdrop-blur-sm bg-black/20 rounded-2xl px-6 py-4 border border-white/10"
          :class="{ 'arabic-font text-right': $i18n.locale === 'ar' }"
        >
          {{ $t("about.heroDescription2") }}
        </p>
      </div>
    </div>
  </section>

  <!-- Enhanced Statistics Section -->
  <div id="statistics">
    <StatisticsSection />
  </div>

  <!-- Mechanisms Section -->
  <section
    id="mechanisms"
    class="py-12 lg:py-16 bg-gradient-to-br from-base-100 via-primary/3 to-secondary/5 relative overflow-hidden"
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

    <div class="container mx-auto px-4 relative z-10">
      <div class="max-w-6xl mx-auto">
        <!-- Enhanced Header -->
        <div class="text-center mb-8 lg:mb-10">
          <h2
            class="text-3xl lg:text-4xl font-black mb-4 bg-gradient-to-r from-primary to-secondary bg-clip-text text-transparent arabic-section-title"
            :class="{ 'arabic-font': $i18n.locale === 'ar' }"
          >
            {{ $t("about.mechanisms.title") }}
          </h2>
          <div class="flex items-center justify-center mb-4">
            <div
              class="w-16 h-1 bg-gradient-to-r from-primary to-secondary rounded-full"
            />
            <div class="w-3 h-3 bg-accent rounded-full mx-2" />
            <div
              class="w-16 h-1 bg-gradient-to-r from-secondary to-accent rounded-full"
            />
          </div>
          <p
            class="text-lg lg:text-xl text-gray-600 max-w-2xl mx-auto arabic-section-subtitle"
            :class="{ 'arabic-font': $i18n.locale === 'ar' }"
          >
            {{ $t("about.mechanisms.description") }}
          </p>
        </div>

        <!-- Mechanisms Grid -->
        <div class="max-w-6xl mx-auto">
          <div
            class="bg-white/90 backdrop-blur-sm rounded-2xl shadow-xl border border-white/30 p-4 lg:p-6"
          >
            <div
              class="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3"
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
          class="grid grid-cols-1 lg:grid-cols-2 xl:grid-cols-3 gap-4 lg:gap-6"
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
              <div class="p-4 lg:p-6 relative z-10">
                <div class="flex items-center mb-4">
                  <div
                    class="flex items-center justify-center w-10 h-10 bg-gradient-to-br from-primary to-primary/80 rounded-xl shadow-md group-hover:rotate-6 transition-all duration-300"
                  >
                    <span class="text-lg text-center">📚</span>
                  </div>
                  <div class="ml-3">
                    <div
                      class="w-8 h-0.5 bg-primary/50 group-hover:bg-primary transition-colors duration-300"
                    />
                  </div>
                </div>
                <p
                  class="text-sm lg:text-base leading-relaxed text-gray-700 group-hover:text-gray-900 transition-colors duration-300"
                >
                  {{ $t("about.goals.item1") }}
                </p>
              </div>
            </div>
          </div>

          <!-- Goal 2: Service Issues -->
          <div
            class="group transform transition-all duration-700 hover:scale-105 hover:-translate-y-2"
          >
            <div
              class="card bg-gradient-to-br from-base-100 to-base-100/90 backdrop-blur-sm shadow-2xl hover:shadow-3xl border border-secondary/30 hover:border-secondary/60 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-secondary/5 via-transparent to-secondary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-700"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-secondary to-accent transform scale-x-0 group-hover:scale-x-100 transition-transform duration-700"
              />
              <div class="card-body p-8 relative z-10">
                <div class="flex items-center mb-6">
                  <div
                    class="flex items-center justify-center w-16 h-16 bg-gradient-to-br from-secondary to-secondary/80 rounded-2xl shadow-xl group-hover:rotate-12 transition-all duration-500"
                  >
                    <svg
                      class="w-8 h-8 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M10.325 4.317c.426-1.756 2.924-1.756 3.35 0a1.724 1.724 0 002.573 1.066c1.543-.94 3.31.826 2.37 2.37a1.724 1.724 0 001.065 2.572c1.756.426 1.756 2.924 0 3.35a1.724 1.724 0 00-1.066 2.573c.94 1.543-.826 3.31-2.37 2.37a1.724 1.724 0 00-2.572 1.065c-.426 1.756-2.924 1.756-3.35 0a1.724 1.724 0 00-2.573-1.066c-1.543.94-3.31-.826-2.37-2.37a1.724 1.724 0 00-1.065-2.572c-1.756-.426-1.756-2.924 0-3.35a1.724 1.724 0 001.066-2.573c-.94-1.543.826-3.31 2.37-2.37.996.608 2.296.07 2.572-1.065z"
                      />
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                      />
                    </svg>
                  </div>
                  <div class="ml-4">
                    <div
                      class="w-12 h-0.5 bg-secondary/50 group-hover:bg-secondary transition-colors duration-500"
                    />
                  </div>
                </div>
                <p
                  class="text-base leading-relaxed text-base-content/90 group-hover:text-base-content transition-colors duration-500"
                >
                  {{ $t("about.goals.item2") }}
                </p>
              </div>
            </div>
          </div>

          <!-- Goal 3: Dialogue Culture -->
          <div
            class="group transform transition-all duration-700 hover:scale-105 hover:-translate-y-2"
          >
            <div
              class="card bg-gradient-to-br from-base-100 to-base-100/90 backdrop-blur-sm shadow-2xl hover:shadow-3xl border border-accent/30 hover:border-accent/60 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-accent/5 via-transparent to-accent/10 opacity-0 group-hover:opacity-100 transition-opacity duration-700"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-accent to-primary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-700"
              />
              <div class="card-body p-8 relative z-10">
                <div class="flex items-center mb-6">
                  <div
                    class="flex items-center justify-center w-16 h-16 bg-gradient-to-br from-accent to-accent/80 rounded-2xl shadow-xl group-hover:rotate-12 transition-all duration-500"
                  >
                    <svg
                      class="w-8 h-8 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M17 8h2a2 2 0 012 2v6a2 2 0 01-2 2h-2v4l-4-4H9a1.994 1.994 0 01-1.414-.586m0 0L11 14h4a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2v4l.586-.586z"
                      />
                    </svg>
                  </div>
                  <div class="ml-4">
                    <div
                      class="w-12 h-0.5 bg-accent/50 group-hover:bg-accent transition-colors duration-500"
                    />
                  </div>
                </div>
                <p
                  class="text-base leading-relaxed text-base-content/90 group-hover:text-base-content transition-colors duration-500"
                >
                  {{ $t("about.goals.item3") }}
                </p>
              </div>
            </div>
          </div>

          <!-- Goal 4: Listener Focus -->
          <div
            class="group transform transition-all duration-700 hover:scale-105 hover:-translate-y-2"
          >
            <div
              class="card bg-gradient-to-br from-base-100 to-base-100/90 backdrop-blur-sm shadow-2xl hover:shadow-3xl border border-primary/30 hover:border-primary/60 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-primary/5 via-transparent to-primary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-700"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-primary to-secondary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-700"
              />
              <div class="card-body p-8 relative z-10">
                <div class="flex items-center mb-6">
                  <div
                    class="flex items-center justify-center w-16 h-16 bg-gradient-to-br from-primary to-primary/80 rounded-2xl shadow-xl group-hover:rotate-12 transition-all duration-500"
                  >
                    <svg
                      class="w-8 h-8 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                      />
                    </svg>
                  </div>
                  <div class="ml-4">
                    <div
                      class="w-12 h-0.5 bg-primary/50 group-hover:bg-primary transition-colors duration-500"
                    />
                  </div>
                </div>
                <p
                  class="text-base leading-relaxed text-base-content/90 group-hover:text-base-content transition-colors duration-500"
                >
                  {{ $t("about.goals.item4") }}
                </p>
              </div>
            </div>
          </div>

          <!-- Goal 5: Media Role - Spanning 2 columns -->
          <div
            class="group transform transition-all duration-700 hover:scale-105 hover:-translate-y-2 lg:col-span-2"
          >
            <div
              class="card bg-gradient-to-br from-base-100 to-base-100/90 backdrop-blur-sm shadow-2xl hover:shadow-3xl border border-secondary/30 hover:border-secondary/60 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-secondary/5 via-transparent to-secondary/10 opacity-0 group-hover:opacity-100 transition-opacity duration-700"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-secondary to-accent transform scale-x-0 group-hover:scale-x-100 transition-transform duration-700"
              />
              <div class="card-body p-8 relative z-10">
                <div class="flex flex-col md:flex-row items-start gap-6">
                  <div
                    class="flex items-center justify-center w-16 h-16 bg-gradient-to-br from-secondary to-secondary/80 rounded-2xl shadow-xl group-hover:rotate-12 transition-all duration-500 flex-shrink-0"
                  >
                    <svg
                      class="w-8 h-8 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M15.232 5.232l3.536 3.536m-2.036-5.036a2.5 2.5 0 113.536 3.536L6.5 21.036H3v-3.572L16.732 3.732z"
                      />
                    </svg>
                  </div>
                  <div class="flex-1">
                    <div
                      class="w-16 h-0.5 bg-secondary/50 group-hover:bg-secondary transition-colors duration-500 mb-4"
                    />
                    <p
                      class="text-base leading-relaxed text-base-content/90 group-hover:text-base-content transition-colors duration-500"
                    >
                      {{ $t("about.goals.item5") }}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <!-- Goal 6: Local Issues - Single column to balance the layout -->
          <div
            class="group transform transition-all duration-700 hover:scale-105 hover:-translate-y-2"
          >
            <div
              class="card bg-gradient-to-br from-base-100 to-base-100/90 backdrop-blur-sm shadow-2xl hover:shadow-3xl border border-accent/30 hover:border-accent/60 h-full relative overflow-hidden"
            >
              <div
                class="absolute inset-0 bg-gradient-to-br from-accent/5 via-transparent to-accent/10 opacity-0 group-hover:opacity-100 transition-opacity duration-700"
              />
              <div
                class="absolute top-0 left-0 w-full h-1 bg-gradient-to-r from-accent to-primary transform scale-x-0 group-hover:scale-x-100 transition-transform duration-700"
              />
              <div class="card-body p-8 relative z-10">
                <div class="flex items-center mb-6">
                  <div
                    class="flex items-center justify-center w-16 h-16 bg-gradient-to-br from-accent to-accent/80 rounded-2xl shadow-xl group-hover:rotate-12 transition-all duration-500"
                  >
                    <svg
                      class="w-8 h-8 text-white"
                      fill="none"
                      stroke="currentColor"
                      viewBox="0 0 24 24"
                    >
                      <path
                        stroke-linecap="round"
                        stroke-linejoin="round"
                        stroke-width="2"
                        d="M9 20l-5.447-2.724A1 1 0 013 16.382V5.618a1 1 0 011.447-.894L9 7m0 13l6-3m-6 3V7m6 10l4.553 2.276A1 1 0 0021 18.382V7.618a1 1 0 00-.553-.894L15 4m0 13V4m0 0L9 7"
                      />
                    </svg>
                  </div>
                  <div class="ml-4">
                    <div
                      class="w-12 h-0.5 bg-accent/50 group-hover:bg-accent transition-colors duration-500"
                    />
                  </div>
                </div>
                <p
                  class="text-base leading-relaxed text-base-content/90 group-hover:text-base-content transition-colors duration-500"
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

        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
          <div class="group transition-all duration-300 hover:-translate-y-1">
            <div
              class="bg-white/95 backdrop-blur-sm rounded-xl shadow-md hover:shadow-lg border border-white/30 hover:border-primary/40 h-full"
            >
              <div
                class="p-4 flex flex-col items-center justify-center text-center"
              >
                <div
                  class="w-10 h-10 bg-gradient-to-br from-primary to-primary/70 rounded-full flex items-center justify-center mb-3 group-hover:rotate-6 transition-transform duration-300"
                >
                  <svg
                    class="w-5 h-5 text-white"
                    fill="none"
                    stroke="currentColor"
                    viewBox="0 0 24 24"
                  >
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z"
                    />
                  </svg>
                </div>
                <h3
                  class="font-semibold text-base lg:text-lg group-hover:text-primary transition-colors duration-300"
                >
                  {{ $t("about.editorialStandards.accuracy") }}
                </h3>
              </div>
            </div>
          </div>

          <div
            class="group transform transition-all duration-300 hover:scale-105"
          >
            <div
              class="card bg-base-100 shadow-lg hover:shadow-xl border border-secondary/20 hover:border-secondary/40 h-full"
            >
              <div
                class="card-body p-6 flex flex-col items-center justify-center text-center"
              >
                <div
                  class="w-12 h-12 bg-gradient-to-br from-secondary to-secondary/70 rounded-full flex items-center justify-center mb-4 group-hover:rotate-12 transition-transform duration-300"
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
                      d="M3 6l3 1m0 0l-3 9a5.002 5.002 0 006.001 0M6 7l3 9M6 7l6-2m6 2l3-1m-3 1l-3 9a5.002 5.002 0 006.001 0M18 7l3 9m-3-9l-6-2m0-2v2m0 16V5m0 16H9m3 0h3"
                    />
                  </svg>
                </div>
                <h3
                  class="font-semibold text-lg group-hover:text-secondary transition-colors duration-300"
                >
                  {{ $t("about.editorialStandards.neutrality") }}
                </h3>
              </div>
            </div>
          </div>

          <div
            class="group transform transition-all duration-300 hover:scale-105"
          >
            <div
              class="card bg-base-100 shadow-lg hover:shadow-xl border border-accent/20 hover:border-accent/40 h-full"
            >
              <div
                class="card-body p-6 flex flex-col items-center justify-center text-center"
              >
                <div
                  class="w-12 h-12 bg-gradient-to-br from-accent to-accent/70 rounded-full flex items-center justify-center mb-4 group-hover:rotate-12 transition-transform duration-300"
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
                      d="M4.318 6.318a4.5 4.5 0 000 6.364L12 20.364l7.682-7.682a4.5 4.5 0 00-6.364-6.364L12 7.636l-1.318-1.318a4.5 4.5 0 00-6.364 0z"
                    />
                  </svg>
                </div>
                <h3
                  class="font-semibold text-lg group-hover:text-accent transition-colors duration-300"
                >
                  {{ $t("about.editorialStandards.credibility") }}
                </h3>
              </div>
            </div>
          </div>

          <div
            class="group transform transition-all duration-300 hover:scale-105"
          >
            <div
              class="card bg-base-100 shadow-lg hover:shadow-xl border border-primary/20 hover:border-primary/40 h-full"
            >
              <div
                class="card-body p-6 flex flex-col items-center justify-center text-center"
              >
                <div
                  class="w-12 h-12 bg-gradient-to-br from-primary to-primary/70 rounded-full flex items-center justify-center mb-4 group-hover:rotate-12 transition-transform duration-300"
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
                      d="M15 12a3 3 0 11-6 0 3 3 0 016 0z"
                    />
                    <path
                      stroke-linecap="round"
                      stroke-linejoin="round"
                      stroke-width="2"
                      d="M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"
                    />
                  </svg>
                </div>
                <h3
                  class="font-semibold text-lg group-hover:text-primary transition-colors duration-300"
                >
                  {{ $t("about.editorialStandards.objectivity") }}
                </h3>
              </div>
            </div>
          </div>

          <div
            class="group transform transition-all duration-300 hover:scale-105"
          >
            <div
              class="card bg-base-100 shadow-lg hover:shadow-xl border border-secondary/20 hover:border-secondary/40 h-full"
            >
              <div
                class="card-body p-6 flex flex-col items-center justify-center text-center"
              >
                <div
                  class="w-12 h-12 bg-gradient-to-br from-secondary to-secondary/70 rounded-full flex items-center justify-center mb-4 group-hover:rotate-12 transition-transform duration-300"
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
                      d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z"
                    />
                  </svg>
                </div>
                <h3
                  class="font-semibold text-lg group-hover:text-secondary transition-colors duration-300"
                >
                  {{ $t("about.editorialStandards.privacy") }}
                </h3>
              </div>
            </div>
          </div>

          <div
            class="group transform transition-all duration-300 hover:scale-105"
          >
            <div
              class="card bg-base-100 shadow-lg hover:shadow-xl border border-accent/20 hover:border-accent/40 h-full"
            >
              <div
                class="card-body p-6 flex flex-col items-center justify-center text-center"
              >
                <div
                  class="w-12 h-12 bg-gradient-to-br from-accent to-accent/70 rounded-full flex items-center justify-center mb-4 group-hover:rotate-12 transition-transform duration-300"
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
                      d="M13.828 10.172a4 4 0 00-5.656 0l-4 4a4 4 0 105.656 5.656l1.102-1.101m-.758-4.899a4 4 0 005.656 0l4-4a4 4 0 00-5.656-5.656l-1.1 1.1"
                    />
                  </svg>
                </div>
                <h3
                  class="font-semibold text-lg group-hover:text-accent transition-colors duration-300"
                >
                  {{ $t("about.editorialStandards.transparency") }}
                </h3>
              </div>
            </div>
          </div>

          <div
            class="group transform transition-all duration-300 hover:scale-105"
          >
            <div
              class="card bg-base-100 shadow-lg hover:shadow-xl border border-primary/20 hover:border-primary/40 h-full"
            >
              <div
                class="card-body p-6 flex flex-col items-center justify-center text-center"
              >
                <div
                  class="w-12 h-12 bg-gradient-to-br from-primary to-primary/70 rounded-full flex items-center justify-center mb-4 group-hover:rotate-12 transition-transform duration-300"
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
                      d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
                    />
                  </svg>
                </div>
                <h3
                  class="font-semibold text-lg group-hover:text-primary transition-colors duration-300"
                >
                  {{ $t("about.editorialStandards.integrity") }}
                </h3>
              </div>
            </div>
          </div>

          <div
            class="group transform transition-all duration-300 hover:scale-105"
          >
            <div
              class="card bg-base-100 shadow-lg hover:shadow-xl border border-secondary/20 hover:border-secondary/40 h-full"
            >
              <div
                class="card-body p-6 flex flex-col items-center justify-center text-center"
              >
                <div
                  class="w-12 h-12 bg-gradient-to-br from-secondary to-secondary/70 rounded-full flex items-center justify-center mb-4 group-hover:rotate-12 transition-transform duration-300"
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
                      d="M17 20h5v-2a3 3 0 00-5.356-1.857M17 20H7m10 0v-2c0-.656-.126-1.283-.356-1.857M7 20H2v-2a3 3 0 015.356-1.857M7 20v-2c0-.656.126-1.283.356-1.857m0 0a5.002 5.002 0 019.288 0M15 7a3 3 0 11-6 0 3 3 0 016 0zm6 3a2 2 0 11-4 0 2 2 0 014 0zM7 10a2 2 0 11-4 0 2 2 0 014 0z"
                    />
                  </svg>
                </div>
                <h3
                  class="font-semibold text-lg group-hover:text-secondary transition-colors duration-300"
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

useSeo({
  title: t("about.title"),
  description: t("about.heroDescription1"),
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
