import { computed, onScopeDispose, ref, shallowRef } from 'vue';
import { defineStore } from 'pinia';
import { fetchNewsArchive, fetchNewsArticle, NewsApiError } from '../services/newsApi';
import type { NewsArchive, NewsArticle, NewsLocale } from '../types/news';

/** Request controllers stay private to each store, outside serializable state. */
function createNewsResource<T>() {
  const data = shallowRef<T | null>(null);
  const loading = ref(false);
  const error = ref<number | null>(null);
  const locale = ref<NewsLocale | null>(null);
  let generation = 0;
  let controller: AbortController | null = null;

  const cancel = () => {
    generation++;
    controller?.abort();
    controller = null;
    loading.value = false;
  };
  const clear = () => {
    cancel();
    data.value = null;
    error.value = null;
    locale.value = null;
  };
  const load = async (language: NewsLocale, request: (signal: AbortSignal) => Promise<T>) => {
    cancel();
    const current = generation;
    const active = new AbortController();
    controller = active;
    data.value = null;
    error.value = null;
    locale.value = language;
    loading.value = true;
    try {
      const result = await request(active.signal);
      if (current === generation && !active.signal.aborted) data.value = result;
    } catch (cause) {
      if (current === generation && !active.signal.aborted) {
        error.value = cause instanceof NewsApiError ? cause.status : 503;
      }
    } finally {
      if (current === generation && !active.signal.aborted) {
        loading.value = false;
        controller = null;
      }
    }
  };
  return { data, loading, error, locale, load, cancel, clear };
}

/** Shared published News state; every visit still fetches current CMS content. */
export const useNewsStore = defineStore('news', () => {
  const archive = createNewsResource<NewsArchive>();
  const article = createNewsResource<NewsArticle>();
  const archivePage = ref(1);
  const articleSlug = ref('');

  const loadArchive = (page: number, locale: NewsLocale) => {
    archivePage.value = page;
    return archive.load(locale, signal => {
      if (!Number.isSafeInteger(page) || page < 1 || page > 10001) throw new NewsApiError(404);
      if (locale !== 'ar' && locale !== 'en') throw new NewsApiError(400);
      return fetchNewsArchive(page, locale, signal);
    });
  };
  const loadArticle = (slug: string, locale: NewsLocale) => {
    articleSlug.value = slug;
    return article.load(locale, signal => {
      if (locale !== 'ar' && locale !== 'en') throw new NewsApiError(400);
      return fetchNewsArticle(slug, locale, signal);
    });
  };
  const clear = () => {
    archive.clear();
    article.clear();
    archivePage.value = 1;
    articleSlug.value = '';
  };
  onScopeDispose(clear);

  return {
    archive: archive.data,
    article: article.data,
    archiveLoading: archive.loading,
    articleLoading: article.loading,
    archiveError: archive.error,
    articleError: article.error,
    archiveLocale: archive.locale,
    articleLocale: article.locale,
    archivePage,
    articleSlug,
    posts: computed(() => archive.data.value?.posts ?? []),
    total: computed(() => archive.data.value?.total ?? 0),
    currentPage: computed(() => archivePage.value),
    nextPage: computed(() => archive.data.value?.nextPage ?? null),
    loadArchive,
    loadArticle,
    cancelArchive: archive.cancel,
    cancelArticle: article.cancel,
    clear,
  };
});
