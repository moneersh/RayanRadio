<script setup lang="ts">
import PageNavigation from "../../components/common/PageNavigation.vue";
import { computed, onBeforeMount, onUnmounted, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useRoute } from 'vue-router';
import SmartShare from '../../features/sharing/components/SmartShare.vue';
import NewsWaveform from '../../features/news/components/NewsWaveform.vue';
import { useRadioToggle } from '../../features/radio/composables/useRadioToggle';
import { useNewsStore } from '../../features/news/stores/useNewsStore';
import { useNewsSeo } from '../../features/news/composables/useNewsSeo';
import { newsCopy } from '../../features/news/config/newsCopy';
import { newsArticlePath, newsPath } from '../../features/news/services/newsApi';
import { localizedPath } from '../../seo/site';
import type { NewsLocale } from '../../features/news/types/news';

const route = useRoute();
const language = computed<NewsLocale>(() => route.query.lang === 'en' ? 'en' : 'ar');
const copy = computed(() => newsCopy[language.value]);
const page = computed(() => {
  const value = route.query.page;
  if (value === undefined) return 1;
  return typeof value === 'string' && /^[1-9]\d{0,4}$/.test(value) && Number(value) <= 10001 ? Number(value) : 0;
});
const requestKey = computed(() => `${language.value}:${page.value}`);
const newsStore = useNewsStore();
const { archive: data, archiveLoading: loading, archiveError: error } = storeToRefs(newsStore);
const retry = () => newsStore.loadArchive(page.value, language.value);
let active = false;
onBeforeMount(() => { active = true; void retry(); });
watch(requestKey, () => { if (active) void retry(); }, { flush: 'sync' });
onUnmounted(() => { active = false; newsStore.cancelArchive(); });
const failedImages = ref(new Set<string>());
const imageFailed = (slug: string) => { failedImages.value = new Set(failedImages.value).add(slug); };
const canonicalUrl = computed(() => `https://rayanfm.net${newsPath(language.value, page.value || 1)}`);
const preview = computed(() => data.value?.posts.find(post => post.imageUrl)?.imageUrl || 'https://rayanfm.net/assets/logos/rayan-preview.png');
const { radioActive, radioActionLabel, toggleRadioPlayback } = useRadioToggle(() => copy.value.listen);
const date = (value: string | null) => value ? new Intl.DateTimeFormat(language.value === 'ar' ? 'ar-SY' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Damascus' }).format(new Date(value)) : '';
const number = (value: number) => new Intl.NumberFormat(language.value === 'ar' ? 'ar-u-nu-arab' : 'en').format(value);

useNewsSeo(computed(() => ({
  title: `${copy.value.title} | ${language.value === 'ar' ? 'راديو الريان' : 'Rayan FM'} 90.2`,
  description: copy.value.intro, url: canonicalUrl.value, locale: language.value,
  image: preview.value, noindex: Boolean(error.value),
  alternates: (['ar', 'en', 'x-default'] as const).map(locale => ({ language: locale, url: `https://rayanfm.net${newsPath(locale === 'en' ? 'en' : 'ar', page.value || 1)}` })),
  graph: [{ '@type': 'CollectionPage', name: copy.value.title, description: copy.value.intro,
    url: canonicalUrl.value, inLanguage: language.value,
    mainEntity: { '@type': 'ItemList', itemListOrder: 'https://schema.org/ItemListOrderDescending', numberOfItems: data.value?.posts.length || 0,
      itemListElement: (data.value?.posts || []).map((post, index) => ({ '@type': 'ListItem', position: ((page.value || 1) - 1) * 100 + index + 1, name: post.title, url: post.canonicalUrl })) } }],
})));
</script>

<template>
  <div
    class="news-page min-h-[65vh] bg-rayan-light text-rayan-blue [&_a:focus-visible]:outline [&_a:focus-visible]:outline-2 [&_a:focus-visible]:outline-offset-4 [&_a:focus-visible]:outline-rayan-orange [&_button:focus-visible]:outline [&_button:focus-visible]:outline-2 [&_button:focus-visible]:outline-offset-4 [&_button:focus-visible]:outline-rayan-orange"
    :lang="language"
    :dir="language === 'ar' ? 'rtl' : 'ltr'"
  >
    <section
      class="news-hero relative isolate overflow-hidden bg-rayan-blue text-white"
      aria-labelledby="news-title"
    >
      <img
        src="/assets/images/live-studio.webp"
        alt=""
        class="absolute inset-0 -z-20 h-full w-full object-cover object-center"
        decoding="async"
        aria-hidden="true"
      >
      <div
        class="absolute inset-0 -z-10 bg-gradient-to-r from-rayan-blue/95 to-rayan-royal/90"
        aria-hidden="true"
      />
      <div class="news-container news-hero-inner mx-auto grid w-full max-w-[1280px] items-center gap-10 px-5 py-12 sm:px-6 sm:py-16 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-16">
        <div class="news-hero-copy min-w-0 max-w-3xl">
          <p class="news-eyebrow mb-4 flex items-center gap-3 text-xs font-semibold leading-relaxed text-orange-200 before:h-[3px] before:w-7 before:shrink-0 before:rounded-full before:bg-rayan-orange before:content-['']">
            {{ copy.eyebrow }}
          </p>
          <h1
            id="news-title"
            class="m-0 max-w-[20ch] text-[36px] font-extrabold sm:text-[48px] lg:text-[56px]"
            :class="language === 'ar' ? 'leading-relaxed tracking-normal' : 'leading-tight tracking-tight'"
          >
            {{ copy.title }}
          </h1>
          <p class="news-intro mb-7 mt-5 max-w-[65ch] text-base leading-8 text-blue-100 sm:text-[18px]">
            {{ copy.intro }}
          </p>
          <SmartShare
            id="news"
            type="page"
            :title="`${copy.title} | Rayan FM 90.2`"
            :description="copy.intro"
            :url="canonicalUrl"
            :image="preview"
            class="[&_.smart-share-trigger]:!border-white/25 [&_.smart-share-trigger]:!bg-white/10 [&_.smart-share-trigger]:!text-white [&_.smart-share-trigger:hover]:!border-orange-200 [&_.smart-share-trigger:hover]:!bg-white/20"
          />
        </div>
        <div
          class="news-hero-signature hidden justify-items-center gap-3 rounded-2xl border border-white/20 bg-white/5 p-7 lg:grid"
          dir="ltr"
          aria-hidden="true"
        >
          <NewsWaveform /><strong class="text-2xl font-bold tracking-wider">RAYAN FM</strong><span class="text-xs tracking-[.15em] text-blue-100">90.2 FM</span>
        </div>
      </div>
    </section>
    <section
      class="news-container news-content mx-auto w-full max-w-[1280px] px-5 py-10 sm:px-6 sm:py-16"
      aria-labelledby="news-latest-title"
      :aria-busy="loading"
    >
      <div class="news-section-heading mb-8 flex flex-wrap items-center justify-between gap-4 border-b border-rayan-gray pb-6">
        <h2
          id="news-latest-title"
          class="m-0 flex items-center gap-3 text-xl font-bold leading-relaxed before:h-7 before:w-1 before:shrink-0 before:rounded-full before:bg-rayan-orange before:content-[''] sm:text-[24px]"
        >
          {{ copy.latest }}
        </h2>
        <a
          class="news-rss inline-flex min-h-[44px] items-center gap-2 text-xs font-semibold text-rayan-blue/75 no-underline transition-colors hover:text-rayan-royal motion-reduce:transition-none"
          :href="`/news/rss.xml${language === 'en' ? '?lang=en' : ''}`"
        >{{ copy.rss }} <span
          class="text-rayan-orange"
          aria-hidden="true"
        >↗</span></a>
      </div>
      <div
        v-if="loading"
        class="news-state flex min-h-[320px] flex-col items-center justify-center gap-5 rounded-2xl border border-rayan-gray bg-white px-5 py-12 text-center sm:px-8"
        role="status"
        aria-live="polite"
      >
        <span
          class="news-loading h-7 w-7 animate-spin rounded-full border-[3px] border-rayan-gray border-t-rayan-orange motion-reduce:animate-none"
          aria-hidden="true"
        /><p class="m-0 max-w-[65ch] text-base leading-8 text-rayan-blue/75">
          {{ copy.loading }}
        </p>
      </div>
      <div
        v-else-if="error"
        class="news-state flex min-h-[320px] flex-col items-center justify-center gap-5 rounded-2xl border border-rayan-gray bg-white px-5 py-12 text-center sm:px-8"
        role="alert"
      >
        <h2 class="m-0 max-w-[32ch] text-2xl font-bold leading-relaxed">
          {{ error === 404 || error === 400 ? copy.missing : copy.unavailable }}
        </h2>
        <p class="m-0 max-w-[65ch] text-base leading-8 text-rayan-blue/75">
          {{ error === 404 || error === 400 ? copy.missingText : copy.unavailableText }}
        </p>
        <button
          v-if="error !== 404 && error !== 400"
          class="news-button news-button-primary inline-flex min-h-[48px] items-center justify-center gap-3 rounded-xl border border-transparent bg-rayan-orange px-5 py-3 text-sm font-bold text-[#172656] transition-colors hover:bg-[#ffa356] motion-reduce:transition-none"
          type="button"
          @click="retry"
        >
          {{ copy.retry }}
        </button>
        <RouterLink
          v-else
          class="news-button news-button-primary inline-flex min-h-[48px] items-center justify-center gap-3 rounded-xl border border-transparent bg-rayan-orange px-5 py-3 text-sm font-bold text-[#172656] no-underline transition-colors hover:bg-[#ffa356] motion-reduce:transition-none"
          :to="newsPath(language)"
        >
          {{ copy.back }}
        </RouterLink>
      </div>
      <div
        v-else-if="!data?.posts.length"
        class="news-state flex min-h-[320px] flex-col items-center justify-center gap-5 rounded-2xl border border-rayan-gray bg-white px-5 py-12 text-center sm:px-8"
      >
        <NewsWaveform />
        <h2 class="m-0 max-w-[32ch] text-2xl font-bold leading-relaxed">
          {{ copy.emptyTitle }}
        </h2><p class="m-0 max-w-[65ch] text-base leading-8 text-rayan-blue/75">
          {{ copy.empty }}
        </p>
        <div class="news-actions flex flex-wrap justify-center gap-3">
          <button
            type="button"
            class="news-button news-button-primary inline-flex min-h-[48px] items-center justify-center gap-3 rounded-xl border border-transparent bg-rayan-orange px-5 py-3 text-sm font-bold text-[#172656] transition-colors hover:bg-[#ffa356] motion-reduce:transition-none"
            :aria-pressed="radioActive"
            @click="toggleRadioPlayback"
          >
            {{ radioActionLabel }}
          </button><RouterLink
            class="news-button news-button-secondary inline-flex min-h-[48px] items-center justify-center gap-3 rounded-xl border border-rayan-gray bg-rayan-light px-5 py-3 text-sm font-bold text-rayan-blue no-underline transition-colors hover:border-rayan-royal/40 hover:bg-white motion-reduce:transition-none"
            :to="localizedPath('/programs', language)"
          >
            {{ copy.explore }}
          </RouterLink>
        </div>
      </div>
      <div
        v-else
        class="news-grid grid grid-cols-1 gap-6 md:grid-cols-2 lg:gap-8"
      >
        <article
          v-for="(post, index) in data.posts"
          :key="post.slug"
          class="news-card flex min-w-0 flex-col overflow-hidden rounded-2xl border border-rayan-gray bg-white shadow-[0_8px_28px_rgb(37_57_124_/_0.04)] transition-shadow hover:shadow-[0_12px_32px_rgb(37_57_124_/_0.08)] motion-reduce:transition-none"
          :class="index === 0 ? 'news-card-featured md:col-span-2 lg:grid lg:grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)]' : ''"
          :lang="post.articleLanguage"
          :dir="post.articleLanguage === 'ar' ? 'rtl' : 'ltr'"
          :aria-labelledby="`news-card-${post.slug}`"
        >
          <RouterLink
            class="news-card-image block aspect-[4/3] min-h-0 min-w-0 overflow-hidden bg-rayan-light no-underline"
            :class="index === 0 ? 'lg:aspect-auto lg:h-full lg:min-h-[360px]' : ''"
            :to="newsArticlePath(post.slug, language)"
            tabindex="-1"
            aria-hidden="true"
          >
            <img
              v-if="post.imageUrl && !failedImages.has(post.slug)"
              :src="post.imageUrl"
              alt=""
              class="block h-full w-full object-contain"
              :loading="index === 0 ? 'eager' : 'lazy'"
              :fetchpriority="index === 0 ? 'high' : 'auto'"
              decoding="async"
              referrerpolicy="no-referrer"
              @error="imageFailed(post.slug)"
            >
            <span
              v-else
              class="news-card-placeholder flex h-full w-full flex-col items-center justify-center gap-5 bg-gradient-to-br from-rayan-blue/5 via-white to-rayan-orange/10 p-6 text-center"
            ><NewsWaveform /><strong
              class="text-2xl font-bold leading-relaxed tracking-wider"
              dir="ltr"
            >RAYAN FM<br>90.2</strong></span>
          </RouterLink>
          <div
            class="news-card-copy flex min-w-0 flex-1 flex-col items-start p-6 sm:p-7"
            :class="index === 0 ? 'lg:justify-center lg:p-9' : ''"
          >
            <p
              v-if="index === 0"
              class="news-eyebrow mb-4 flex items-center gap-3 text-xs font-semibold leading-relaxed text-[#a8480d] before:h-[3px] before:w-7 before:shrink-0 before:rounded-full before:bg-rayan-orange before:content-['']"
              :lang="language"
              :dir="language === 'ar' ? 'rtl' : 'ltr'"
            >
              {{ page > 1 ? copy.archive : copy.featured }}
            </p>
            <time
              v-if="post.publishedAt"
              class="news-meta block text-xs leading-relaxed text-rayan-blue/75"
              :datetime="post.publishedAt"
            >{{ date(post.publishedAt) }}</time>
            <h3
              :id="`news-card-${post.slug}`"
              class="my-4 break-words text-2xl font-extrabold"
              :class="[post.articleLanguage === 'ar' ? 'leading-[1.75]' : 'leading-snug', index === 0 ? 'lg:text-[36px]' : 'lg:text-[28px]']"
            >
              <RouterLink
                :to="newsArticlePath(post.slug, language)"
                class="min-h-0 min-w-0 text-rayan-blue no-underline hover:underline hover:decoration-rayan-orange hover:underline-offset-4"
              >
                {{ post.title }}
              </RouterLink>
            </h3>
            <p
              v-if="post.summary"
              class="news-card-summary mb-6 break-words text-[15px] leading-8 text-rayan-blue/75"
            >
              {{ post.summary }}
            </p>
            <div class="news-card-bottom mt-auto flex w-full flex-col gap-4 border-t border-rayan-gray/70 pt-5">
              <span class="news-author text-xs leading-relaxed text-rayan-blue/75">{{ post.author }}</span>
              <div
                class="news-card-actions flex w-full flex-wrap items-center gap-3"
                :lang="language"
                :dir="language === 'ar' ? 'rtl' : 'ltr'"
              >
                <SmartShare
                  :id="post.slug"
                  type="news"
                  :title="post.title"
                  :description="post.summary"
                  :content="post.summary || post.title"
                  :image="post.imageUrl"
                  :url="post.canonicalUrl"
                  variant="button"
                  class="w-full min-[380px]:w-auto [&_.smart-share-trigger]:!min-h-[48px] [&_.smart-share-trigger]:!w-full [&_.smart-share-trigger]:!rounded-xl [&_.smart-share-trigger]:!border-rayan-gray [&_.smart-share-trigger]:!px-5 [&_.smart-share-trigger]:!py-3 [&_.smart-share-trigger]:!text-sm [&_.smart-share-trigger:hover]:!border-rayan-royal/40 [&_.smart-share-trigger:hover]:!bg-rayan-light"
                />
                <RouterLink
                  class="news-read-link inline-flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-transparent bg-rayan-blue px-5 py-3 text-sm font-bold text-white no-underline transition-colors hover:bg-rayan-royal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange motion-reduce:transition-none min-[380px]:w-auto"
                  :to="newsArticlePath(post.slug, language)"
                >
                  {{ copy.read }}
                  <svg
                    class="h-5 w-5 shrink-0"
                    :class="language === 'ar' ? 'rotate-180' : ''"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.8"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                    aria-hidden="true"
                  ><path d="M4 12h16m-6-6 6 6-6 6" /></svg>
                </RouterLink>
              </div>
            </div>
          </div>
        </article>
      </div>
      <nav
        v-if="!loading && !error && data && (page > 1 || data.nextPage)"
        class="news-pagination mt-9 grid grid-cols-[1fr_auto_1fr] items-center gap-3 text-sm text-rayan-blue/75 sm:gap-4"
        :aria-label="copy.pagination"
      >
        <RouterLink
          v-if="page > 1"
          :to="newsPath(language, page - 1)"
          class="inline-flex min-h-[44px] items-center justify-center justify-self-start rounded-xl border border-rayan-gray bg-white px-4 py-2 text-center font-semibold text-rayan-blue no-underline transition-colors hover:border-rayan-royal/40 motion-reduce:transition-none"
        >
          {{ copy.newer }}
        </RouterLink><span v-else />
        <span>{{ copy.page }} {{ number(page) }}</span><RouterLink
          v-if="data.nextPage"
          :to="newsPath(language, data.nextPage)"
          class="inline-flex min-h-[44px] items-center justify-center justify-self-end rounded-xl border border-rayan-gray bg-white px-4 py-2 text-center font-semibold text-rayan-blue no-underline transition-colors hover:border-rayan-royal/40 motion-reduce:transition-none"
        >
          {{ copy.older }}
        </RouterLink><span v-else />
      </nav>
    </section>
    <PageNavigation
      destination="contact"
      :language="language"
    />
  </div>
</template>

