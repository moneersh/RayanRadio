import { computed, ref } from 'vue';
import { defineStore } from 'pinia';
import type { YouTubeCatalog, YouTubeVideo } from '../types/youtube';
import { fetchYouTubeCatalog, fetchYouTubeVideos, YouTubeApiError } from '../services/youtubeApi';

/** Public catalog requested automatically when the Programs page mounts. */
export const useYouTubeCatalog = defineStore('youtubeCatalog', () => {
  const catalog = ref<YouTubeCatalog | null>(null);
  const videos = ref<YouTubeVideo[]>([]);
  const selectedCategory = ref('');
  const nextCursor = ref<string | null>(null);
  const catalogLoading = ref(false);
  const videosLoading = ref(false);
  const loadingMore = ref(false);
  const refreshRequired = ref(false);
  const catalogRefreshed = ref(false);
  const error = ref<'catalog' | 'videos' | 'loadMore' | 'configuration' | null>(null);
  const loading = computed(() => catalogLoading.value || videosLoading.value);
  let catalogRequest = 0;
  let videoRequest = 0;
  let catalogController: AbortController | undefined;
  let videoController: AbortController | undefined;

  function cancelRequests() {
    catalogRequest++;
    videoRequest++;
    catalogController?.abort();
    videoController?.abort();
    catalogLoading.value = false;
    videosLoading.value = false;
    loadingMore.value = false;
    refreshRequired.value = false;
    catalogRefreshed.value = false;
  }

  async function selectCategory(category = '') {
    if (category && !catalog.value?.categories.some(value => value.id === category)) return;
    const request = ++videoRequest;
    videoController?.abort();
    videoController = new AbortController();
    selectedCategory.value = category;
    videos.value = [];
    nextCursor.value = null;
    error.value = null;
    videosLoading.value = true;
    loadingMore.value = false;
    refreshRequired.value = false;
    catalogRefreshed.value = false;
    try {
      const page = await fetchYouTubeVideos({ category, signal: videoController.signal });
      if (request !== videoRequest) return;
      videos.value = [...new Map(page.videos.map(video => [video.id, video])).values()];
      nextCursor.value = page.nextCursor;
    } catch (cause) {
      if (request === videoRequest) error.value = cause instanceof YouTubeApiError && cause.code === 'configuration' ? 'configuration' : 'videos';
    } finally {
      if (request === videoRequest) videosLoading.value = false;
    }
  }

  async function initialize() {
    cancelRequests();
    const request = ++catalogRequest;
    catalogController = new AbortController();
    catalogLoading.value = true;
    error.value = null;
    catalog.value = null;
    videos.value = [];
    selectedCategory.value = '';
    nextCursor.value = null;
    try {
      const result = await fetchYouTubeCatalog(catalogController.signal);
      if (request !== catalogRequest) return;
      catalog.value = result;
      catalogLoading.value = false;
      if (result.totalVideos > 0) await selectCategory();
    } catch (cause) {
      if (request === catalogRequest) error.value = cause instanceof YouTubeApiError && cause.code === 'configuration' ? 'configuration' : 'catalog';
    } finally {
      if (request === catalogRequest) catalogLoading.value = false;
    }
  }

  async function refreshCatalog(request: number, category: string, signal: AbortSignal) {
    // HTTP responses normally stay fresh for five minutes. A version conflict
    // must bypass that lookup and replace both cached URLs with the new data.
    const refreshed = await fetchYouTubeCatalog(signal, 'reload');
    if (request !== videoRequest) return;
    const selected = refreshed.categories.some(value => value.id === category) ? category : '';
    const page = refreshed.totalVideos > 0
      ? await fetchYouTubeVideos({ category: selected, signal, cache: 'reload' })
      : { videos: [], nextCursor: null };
    if (request !== videoRequest) return;
    // Replace the old snapshot atomically after both requests succeed. A
    // temporary network failure leaves the already displayed videos available.
    catalog.value = refreshed;
    selectedCategory.value = selected;
    videos.value = [...new Map(page.videos.map(video => [video.id, video])).values()];
    nextCursor.value = page.nextCursor;
    refreshRequired.value = false;
    catalogRefreshed.value = true;
    error.value = null;
  }

  async function loadMore() {
    const cursor = nextCursor.value;
    if (loading.value || loadingMore.value || (!cursor && !refreshRequired.value)) return;
    const request = ++videoRequest;
    videoController?.abort();
    videoController = new AbortController();
    loadingMore.value = true;
    error.value = null;
    catalogRefreshed.value = false;
    try {
      if (refreshRequired.value) {
        await refreshCatalog(request, selectedCategory.value, videoController.signal);
        return;
      }
      const page = await fetchYouTubeVideos({ category: selectedCategory.value, cursor, signal: videoController.signal });
      if (request !== videoRequest) return;
      const seen = new Set(videos.value.map(video => video.id));
      videos.value = [...videos.value, ...page.videos.filter(video => {
        if (seen.has(video.id)) return false;
        seen.add(video.id);
        return true;
      })];
      nextCursor.value = page.nextCursor === cursor ? null : page.nextCursor;
    } catch (cause) {
      if (request !== videoRequest) return;
      if (cause instanceof YouTubeApiError && cause.code === 'catalog_changed') {
        // A cursor belongs to one catalog version. Discard it before retrying,
        // so a failed refresh can never repeatedly submit that expired cursor.
        refreshRequired.value = true;
        nextCursor.value = null;
        try { await refreshCatalog(request, selectedCategory.value, videoController.signal); }
        catch { if (request === videoRequest) error.value = 'loadMore'; }
      } else error.value = 'loadMore';
    } finally {
      if (request === videoRequest) loadingMore.value = false;
    }
  }

  return { catalog, videos, selectedCategory, nextCursor, loading, loadingMore, refreshRequired, catalogRefreshed, error, initialize, selectCategory, loadMore, cancelRequests };
});
