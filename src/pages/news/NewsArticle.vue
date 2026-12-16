<script setup lang="ts">
import { computed, onBeforeMount, onUnmounted, ref, watch } from 'vue';
import { storeToRefs } from 'pinia';
import { useRoute, useRouter } from 'vue-router';
import AdBanner from '../../features/monetization/AdBanner.vue';
import SmartShare from '../../features/sharing/components/SmartShare.vue';
import NewsWaveform from '../../features/news/components/NewsWaveform.vue';
import NewsWaveBackdrop from '../../features/news/components/NewsWaveBackdrop.vue';
import MarkdownContent from '../../components/common/MarkdownContent.vue';
import { useRadioToggle } from '../../features/radio/composables/useRadioToggle';
import { useNewsStore } from '../../features/news/stores/useNewsStore';
import { useNewsSeo } from '../../features/news/composables/useNewsSeo';
import { newsCopy } from '../../features/news/config/newsCopy';
import { newsArticlePath, newsPath } from '../../features/news/services/newsApi';
import { localizedPath } from '../../seo/site';
import { articleMarkdownPlainText } from '../../../shared/article-markdown.mjs';
import type { NewsLocale } from '../../features/news/types/news';

const route = useRoute();
const router = useRouter();
const language = computed<NewsLocale>(() => route.query.lang === 'en' ? 'en' : 'ar');
const copy = computed(() => newsCopy[language.value]);
const slug = computed(() => typeof route.params.slug === 'string' ? route.params.slug : '');
const requestKey = computed(() => `${language.value}:${slug.value}`);
const newsStore = useNewsStore();
const { article: post, articleLoading: loading, articleError: error } = storeToRefs(newsStore);
const retry = () => newsStore.loadArticle(slug.value, language.value);
let active = false;
onBeforeMount(() => { active = true; void retry(); });
watch(requestKey, () => { if (active) void retry(); }, { flush: 'sync' });
onUnmounted(() => { active = false; newsStore.cancelArticle(); });
const imageFailed = ref(false);
watch(post, () => { imageFailed.value = false; });
const { radioActive, radioActionLabel, toggleRadioPlayback } = useRadioToggle(() => copy.value.listen);
const date = (value: string | null) => value ? new Intl.DateTimeFormat(language.value === 'ar' ? 'ar-SY' : 'en-GB', { dateStyle: 'long', timeZone: 'Asia/Damascus' }).format(new Date(value)) : '';
const plainBody = computed(() => articleMarkdownPlainText(post.value?.body || ''));
const description = computed(() => post.value?.summary || plainBody.value.slice(0, 320) || copy.value.intro);
const stateTitle = computed(() => error.value === 410 ? copy.value.expired : error.value === 404 || error.value === 400 ? copy.value.missing : copy.value.unavailable);
const stateText = computed(() => error.value === 410 ? copy.value.expiredText : error.value === 404 || error.value === 400 ? copy.value.missingText : copy.value.unavailableText);
const canonicalUrl = computed(() => post.value?.canonicalUrl || `https://rayanfm.net${newsArticlePath(slug.value, language.value)}`);

// Markdown links to public Vue pages keep the app shell and its audio alive.
const followArticleLink = (event: MouseEvent) => {
  if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  if (!(event.target instanceof window.Element)) return;
  const link = event.target.closest('a[href]');
  if (!(link instanceof window.HTMLAnchorElement) || link.hasAttribute('download')) return;
  // The shared Markdown renderer adds _blank to all links. For its known
  // station routes, a normal click can use Vue; modified clicks still open tabs.
  if (link.target && link.target !== '_self' && !(link.target === '_blank' && link.classList.contains('article-link'))) return;
  try {
    const url = new URL(link.href);
    if (url.username || url.password) return;
    const station = ['https://rayanfm.net', 'https://www.rayanfm.net'].includes(url.origin);
    if (!station && url.origin !== window.location.origin) return;
    if (!/^\/(?:en\/)?(?:news(?:\/[a-z0-9-]+)?\/?|(?:live|about|programs|team|contact|careers|privacy-policy|terms-of-service)(?:\/[^.]*)?\/?|)$/.test(url.pathname)) return;
    event.preventDefault();
    void router.push(url.pathname + url.search + url.hash);
  } catch { /* The sanitized Markdown renderer also rejects invalid links. */ }
};

useNewsSeo(computed(() => ({
  title: `${post.value?.title || (error.value ? stateTitle.value : copy.value.title)} | ${language.value === 'ar' ? 'راديو الريان' : 'Rayan FM'}`,
  description: description.value, url: canonicalUrl.value, locale: language.value,
  contentLanguage: post.value?.articleLanguage, image: post.value?.imageUrl,
  article: Boolean(post.value), noindex: Boolean(error.value || loading.value),
  publishedAt: post.value?.publishedAt, updatedAt: post.value?.updatedAt, alternates: post.value?.alternates,
  graph: post.value ? [{ '@type': 'Article', headline: post.value.title, description: description.value,
    inLanguage: post.value.articleLanguage, mainEntityOfPage: canonicalUrl.value, url: canonicalUrl.value,
    ...(post.value.publishedAt ? { datePublished: post.value.publishedAt } : {}),
    ...(post.value.updatedAt ? { dateModified: post.value.updatedAt } : {}),
    ...(post.value.imageUrl ? { image: [post.value.imageUrl] } : {}),
    ...(post.value.author ? { author: { '@type': 'Person', name: post.value.author } } : {}),
    publisher: { '@type': 'Organization', name: 'Rayan FM', url: 'https://rayanfm.net', logo: { '@type': 'ImageObject', url: 'https://rayanfm.net/assets/logos/rayan-logo.png' } },
  }] : [],
})));
</script>

<template>
  <div
    class="news-page news-article-page min-h-[65vh] bg-rayan-light text-rayan-blue"
    :lang="language"
    :dir="language === 'ar' ? 'rtl' : 'ltr'"
  >
    <div class="news-container news-article-wrap mx-auto w-full max-w-[1280px] px-5 py-8 sm:px-6 sm:py-12">
      <NewsWaveBackdrop />
      <nav
        class="news-breadcrumb mb-6 flex flex-wrap items-center gap-3 text-sm leading-6 text-rayan-blue/75 sm:mb-8"
        :aria-label="language === 'ar' ? 'مسار الصفحة' : 'Breadcrumb'"
      >
        <RouterLink
          :to="localizedPath('/', language)"
          class="inline-flex min-h-[44px] items-center rounded-lg no-underline transition-colors hover:text-rayan-royal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange motion-reduce:transition-none"
        >
          {{ copy.home }}
        </RouterLink><span aria-hidden="true">/</span><RouterLink
          :to="newsPath(language)"
          class="inline-flex min-h-[44px] items-center rounded-lg no-underline transition-colors hover:text-rayan-royal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange motion-reduce:transition-none"
        >
          {{ copy.all }}
        </RouterLink>
      </nav>
      <div
        v-if="loading"
        class="news-state flex min-h-[320px] flex-col items-center justify-center gap-5 rounded-2xl border border-rayan-gray bg-white px-6 py-12 text-center"
        role="status"
        aria-live="polite"
      >
        <span
          class="news-loading h-7 w-7 animate-spin rounded-full border-[3px] border-rayan-gray border-t-rayan-orange motion-reduce:animate-none"
          aria-hidden="true"
        /><h1 class="m-0 max-w-[32ch] text-2xl font-bold leading-relaxed sm:text-[30px]">
          {{ copy.loadingArticle }}
        </h1>
      </div>
      <div
        v-else-if="error || !post"
        class="news-state flex min-h-[320px] flex-col items-center justify-center gap-5 rounded-2xl border border-rayan-gray bg-white px-6 py-12 text-center"
        role="alert"
      >
        <span
          class="news-error-code text-4xl font-extrabold text-rayan-orange"
          aria-hidden="true"
        >{{ error || 503 }}</span><h1 class="m-0 max-w-[32ch] text-2xl font-bold leading-relaxed sm:text-[30px]">
          {{ stateTitle }}
        </h1><p class="m-0 max-w-[65ch] text-base leading-8 text-rayan-blue/75">
          {{ stateText }}
        </p><div class="news-actions flex flex-wrap justify-center gap-3">
          <button
            v-if="error !== 404 && error !== 400 && error !== 410"
            class="news-button news-button-primary inline-flex min-h-[48px] items-center justify-center gap-3 rounded-xl border border-transparent bg-rayan-orange px-5 py-3 text-sm font-bold text-[#172656] no-underline transition-colors hover:bg-[#ffa356] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange motion-reduce:transition-none"
            type="button"
            @click="retry"
          >
            {{ copy.retry }}
          </button><RouterLink
            class="news-button news-button-secondary inline-flex min-h-[48px] items-center justify-center gap-3 rounded-xl border border-rayan-gray bg-rayan-light px-5 py-3 text-sm font-bold text-rayan-blue no-underline transition-colors hover:border-rayan-blue/30 hover:bg-white focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange motion-reduce:transition-none"
            :to="newsPath(language)"
          >
            {{ copy.back }}
          </RouterLink>
        </div>
      </div>
      <div
        v-else
        class="news-article-layout grid min-w-0 items-start gap-8 lg:grid-cols-[minmax(0,1fr)_285px]"
      >
        <article
          class="news-article min-w-0 overflow-hidden rounded-2xl border border-rayan-gray bg-white shadow-[0_8px_28px_rgb(37_57_124_/_0.04)]"
          :lang="post.articleLanguage"
          :dir="post.articleLanguage === 'ar' ? 'rtl' : 'ltr'"
        >
          <div class="news-article-head px-6 py-7 sm:px-8 sm:py-9 lg:px-10">
            <p
              class="news-eyebrow mb-4 flex items-center gap-3 text-xs font-bold leading-6 text-[#a8480d] before:h-[3px] before:w-7 before:shrink-0 before:rounded-full before:bg-rayan-orange before:content-['']"
              :lang="language"
            >
              {{ copy.title }} · RAYAN FM
            </p>
            <h1
              class="m-0 mb-6 break-words text-[28px] font-extrabold text-rayan-blue sm:text-[36px] lg:text-[44px]"
              :class="post.articleLanguage === 'ar' ? 'leading-[1.65] tracking-normal' : 'leading-tight tracking-tight'"
            >
              {{ post.title }}
            </h1>
            <p class="news-meta news-article-meta m-0 mb-6 flex flex-wrap gap-x-5 gap-y-2 text-xs leading-7 text-rayan-blue/70 sm:text-[14px]">
              <span
                v-if="post.author"
                dir="auto"
              >{{ post.author }}</span><time
                v-if="post.publishedAt"
                :datetime="post.publishedAt"
              >{{ date(post.publishedAt) }}</time>
            </p>
            <p
              v-if="post.automaticTranslation || post.articleLanguage !== language"
              class="news-translation-note my-6 rounded-lg border-s-[3px] border-rayan-orange bg-rayan-light px-4 py-3 text-sm leading-7 text-rayan-blue/75"
              :lang="language"
              :dir="language === 'ar' ? 'rtl' : 'ltr'"
            >
              {{ post.automaticTranslation ? copy.translated : copy.untranslated }} <RouterLink
                v-if="post.automaticTranslation"
                :to="newsArticlePath(post.slug, post.originalLanguage)"
                class="ms-1 min-h-0 min-w-0 rounded-sm font-medium text-rayan-blue underline underline-offset-4 hover:text-rayan-royal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange"
              >
                {{ copy.original }}
              </RouterLink>
            </p>
            <p
              v-if="post.summary"
              class="news-article-lead my-6 text-base font-medium leading-[1.85] text-rayan-blue/80 sm:text-[18px]"
              dir="auto"
            >
              {{ post.summary }}
            </p>
            <SmartShare
              :id="post.slug"
              type="news"
              :title="post.title"
              :description="description"
              :content="plainBody || post.summary"
              :image="post.imageUrl"
              :url="post.canonicalUrl"
            />
          </div>
          <figure
            v-if="post.imageUrl && !imageFailed"
            class="news-article-visual m-0 aspect-[4/3] border-y border-rayan-gray bg-rayan-light"
          >
            <img
              :src="post.imageUrl"
              class="block h-full w-full object-contain"
              alt=""
              decoding="async"
              fetchpriority="high"
              referrerpolicy="no-referrer"
              @error="imageFailed = true"
            >
          </figure>
          <MarkdownContent
            class="news-article-body mx-auto w-full max-w-[72ch] px-6 py-8 text-base leading-[1.9] text-rayan-blue/80 sm:px-8 sm:py-10 sm:text-[17px] lg:px-10"
            :content="post.body"
            :direction="post.articleLanguage === 'ar' ? 'rtl' : 'ltr'"
            @click="followArticleLink"
          />
          <AdBanner
            :key="requestKey"
            :slug="post.slug"
            :body="plainBody"
            :language="language"
          />
          <div
            class="news-article-end mx-6 flex flex-wrap items-center justify-center gap-5 border-t border-rayan-gray py-6 sm:mx-8 sm:justify-between lg:mx-10"
            :lang="language"
            :dir="language === 'ar' ? 'rtl' : 'ltr'"
          >
            <RouterLink
              class="news-read-link inline-flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-transparent bg-rayan-blue px-5 py-3 text-sm font-bold text-white no-underline transition-colors hover:bg-rayan-royal focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-rayan-orange motion-reduce:transition-none sm:w-auto"
              :to="newsPath(language)"
            >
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
              ><path d="M20 12H4m6-6-6 6 6 6" /></svg>
              {{ copy.back }}
            </RouterLink>
            <NewsWaveform />
          </div>
        </article>
        <aside
          class="news-radio-sidebar flex min-w-0 flex-col gap-5 rounded-2xl bg-gradient-to-br from-rayan-blue to-rayan-royal p-6 text-white lg:sticky lg:top-[120px]"
          aria-labelledby="news-sidebar-title"
          :lang="language"
          :dir="language === 'ar' ? 'rtl' : 'ltr'"
        >
          <NewsWaveform /><p
            class="news-eyebrow m-0 text-xs font-semibold tracking-[0.12em] text-orange-200"
            dir="ltr"
          >
            RAYAN FM 90.2
          </p><h2
            id="news-sidebar-title"
            class="m-0 text-2xl font-bold leading-relaxed"
          >
            {{ copy.radioTitle }}
          </h2><p class="m-0 text-sm leading-7 text-white/80">
            {{ copy.radioText }}
          </p><button
            type="button"
            class="news-button news-button-primary inline-flex min-h-[48px] items-center justify-center gap-3 rounded-xl border border-transparent bg-rayan-orange px-5 py-3 text-sm font-bold text-[#172656] transition-colors hover:bg-[#ffa356] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-orange-200 motion-reduce:transition-none"
            :aria-pressed="radioActive"
            @click="toggleRadioPlayback"
          >
            {{ radioActionLabel }}
          </button><RouterLink
            class="news-read-link inline-flex min-h-[48px] w-full items-center justify-center gap-3 rounded-xl border border-rayan-gray bg-white px-5 py-3 text-sm font-bold text-rayan-blue no-underline transition-colors hover:border-white hover:bg-rayan-light focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-orange-200 motion-reduce:transition-none"
            :to="localizedPath('/programs', language)"
          >
            {{ copy.explore }}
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
        </aside>
      </div>
    </div>
  </div>
</template>

