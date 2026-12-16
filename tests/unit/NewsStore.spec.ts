import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPinia, setActivePinia } from 'pinia';
import { useNewsStore } from '../../src/features/news/stores/useNewsStore';
import { fetchNewsArchive, fetchNewsArticle, NewsApiError } from '../../src/features/news/services/newsApi';
import type { NewsArchive, NewsArticle } from '../../src/features/news/types/news';

vi.mock('../../src/features/news/services/newsApi', async () => ({
  ...await vi.importActual<typeof import('../../src/features/news/services/newsApi')>('../../src/features/news/services/newsApi'),
  fetchNewsArchive: vi.fn(),
  fetchNewsArticle: vi.fn(),
}));

const archiveRequest = vi.mocked(fetchNewsArchive);
const articleRequest = vi.mocked(fetchNewsArticle);
const stores: ReturnType<typeof useNewsStore>[] = [];
const article = (title = 'Station story', slug = 'station-story'): NewsArticle => ({
  id: slug, slug, title, summary: 'Community news.', body: 'Published article body.', author: 'Rayan FM',
  imageUrl: '', publishedAt: '2026-12-15T12:00:00.000Z', updatedAt: null,
  articleLanguage: 'en', originalLanguage: 'en', automaticTranslation: false,
  canonicalUrl: `https://rayanfm.net/news/${slug}/`, alternates: [],
});
const archive = (title = 'Station story'): NewsArchive => ({
  posts: [article(title)], page: 1, total: 1, nextPage: null,
});
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((finish, fail) => { resolve = finish; reject = fail; });
  return { promise, resolve, reject };
}
function store() {
  const result = useNewsStore();
  stores.push(result);
  return result;
}

beforeEach(() => {
  setActivePinia(createPinia());
  archiveRequest.mockReset();
  articleRequest.mockReset();
  archiveRequest.mockResolvedValue(archive());
  articleRequest.mockResolvedValue(article());
});
afterEach(() => {
  for (const news of stores.splice(0)) news.$dispose();
  vi.restoreAllMocks();
});

describe('shared Pinia News store', () => {
  it('exposes archive pagination and article state independently', async () => {
    const news = store();
    expect(news.archive).toBeNull();
    expect(news.article).toBeNull();
    expect(news.archiveLoading).toBe(false);
    expect(news.articleLoading).toBe(false);
    expect(news.archiveError).toBeNull();
    expect(news.articleError).toBeNull();
    archiveRequest.mockResolvedValue({ posts: archive().posts, page: 2, total: 201, nextPage: 3 });
    await news.loadArchive(2, 'en');
    await news.loadArticle('station-story', 'en');
    expect(news.posts.map(post => post.title)).toEqual(['Station story']);
    expect(news.currentPage).toBe(2);
    expect(news.total).toBe(201);
    expect(news.nextPage).toBe(3);
    expect(news.archiveLocale).toBe('en');
    expect(news.articleLocale).toBe('en');
    expect(news.article?.body).toBe('Published article body.');
    expect(archiveRequest).toHaveBeenCalledWith(2, 'en', expect.any(AbortSignal));
    expect(articleRequest).toHaveBeenCalledWith('station-story', 'en', expect.any(AbortSignal));
  });

  it('refreshes repeated archive reads and clears the old result while the server is loading', async () => {
    const news = store();
    await news.loadArchive(1, 'en');
    const next = deferred<NewsArchive>();
    archiveRequest.mockReturnValueOnce(next.promise);
    const refresh = news.loadArchive(1, 'en');
    expect(news.archiveLoading).toBe(true);
    expect(news.archive).toBeNull();
    expect(news.archiveError).toBeNull();
    next.resolve(archive('Fresh published title'));
    await refresh;
    expect(news.posts[0].title).toBe('Fresh published title');
    expect(archiveRequest).toHaveBeenCalledTimes(2);
    expect(news.archiveLoading).toBe(false);
  });

  it('does not reuse a previously visible article after the server reports expiry', async () => {
    const news = store();
    await news.loadArticle('station-story', 'en');
    articleRequest.mockRejectedValueOnce(new NewsApiError(410));
    await news.loadArticle('station-story', 'en');
    expect(articleRequest).toHaveBeenCalledTimes(2);
    expect(news.article).toBeNull();
    expect(news.articleError).toBe(410);
    expect(news.articleLoading).toBe(false);
  });

  it('aborts a superseded archive request and ignores an obsolete language response', async () => {
    const news = store();
    const english = deferred<NewsArchive>();
    const arabic = deferred<NewsArchive>();
    archiveRequest.mockReturnValueOnce(english.promise).mockReturnValueOnce(arabic.promise);
    const first = news.loadArchive(1, 'en');
    const englishSignal = archiveRequest.mock.calls[0][2]!;
    const second = news.loadArchive(1, 'ar');
    expect(englishSignal.aborted).toBe(true);
    arabic.resolve(archive('أخبار المجتمع'));
    await second;
    english.resolve(archive('Obsolete English title'));
    await first;
    expect(news.posts[0].title).toBe('أخبار المجتمع');
    expect(news.archiveLocale).toBe('ar');
    expect(news.archiveLoading).toBe(false);
    expect(news.archiveError).toBeNull();
  });

  it('keeps an in-flight archive independent from article navigation', async () => {
    const news = store();
    const pendingArchive = deferred<NewsArchive>();
    archiveRequest.mockReturnValueOnce(pendingArchive.promise);
    const listing = news.loadArchive(1, 'en');
    const signal = archiveRequest.mock.calls[0][2]!;
    await news.loadArticle('station-story', 'en');
    news.cancelArticle();
    expect(signal.aborted).toBe(false);
    expect(news.archiveLoading).toBe(true);
    expect(news.article?.slug).toBe('station-story');
    pendingArchive.resolve(archive());
    await listing;
    expect(news.posts).toHaveLength(1);
    expect(news.article?.slug).toBe('station-story');
  });

  it('cancels article requests when the slug changes without accepting a late failure', async () => {
    const news = store();
    const firstArticle = deferred<NewsArticle>();
    articleRequest.mockReturnValueOnce(firstArticle.promise).mockResolvedValueOnce(article('The next story', 'next-story'));
    const first = news.loadArticle('station-story', 'en');
    const signal = articleRequest.mock.calls[0][2]!;
    await news.loadArticle('next-story', 'en');
    expect(signal.aborted).toBe(true);
    firstArticle.reject(new NewsApiError(404));
    await first;
    expect(news.article?.slug).toBe('next-story');
    expect(news.articleError).toBeNull();
  });

  it('preserves published API errors, sanitizes unexpected failures, and rejects invalid pages before fetching', async () => {
    const news = store();
    articleRequest.mockRejectedValueOnce(new NewsApiError(404));
    await news.loadArticle('missing-story', 'en');
    expect(news.articleError).toBe(404);
    archiveRequest.mockRejectedValueOnce(new Error('Private provider detail'));
    await news.loadArchive(1, 'ar');
    expect(news.archiveError).toBe(503);
    await news.loadArchive(0, 'ar');
    expect(news.archiveError).toBe(404);
    expect(archiveRequest).toHaveBeenCalledOnce();
    expect(news.archiveLoading).toBe(false);
  });

  it('clear aborts both channels and removes their public state despite late responses', async () => {
    const news = store();
    const listing = deferred<NewsArchive>();
    const detail = deferred<NewsArticle>();
    archiveRequest.mockReturnValueOnce(listing.promise);
    articleRequest.mockReturnValueOnce(detail.promise);
    const requests = [news.loadArchive(1, 'en'), news.loadArticle('station-story', 'en')];
    const signals = [archiveRequest.mock.calls[0][2]!, articleRequest.mock.calls[0][2]!];
    news.clear();
    expect(signals.every(signal => signal.aborted)).toBe(true);
    listing.resolve(archive()); detail.resolve(article());
    await Promise.all(requests);
    expect(news.archive).toBeNull(); expect(news.article).toBeNull();
    expect(news.archiveError).toBeNull(); expect(news.articleError).toBeNull();
    expect(news.archiveLocale).toBeNull(); expect(news.articleLocale).toBeNull();
    expect(news.archiveLoading).toBe(false); expect(news.articleLoading).toBe(false);
  });

  it('keeps request cancellation scoped to each Pinia instance and aborts pending work on disposal', async () => {
    const first = store();
    const second = useNewsStore(createPinia()); stores.push(second);
    const left = deferred<NewsArchive>(), right = deferred<NewsArchive>();
    archiveRequest.mockReturnValueOnce(left.promise).mockReturnValueOnce(right.promise);
    const pending = [first.loadArchive(1, 'en'), second.loadArchive(1, 'ar')];
    const firstSignal = archiveRequest.mock.calls[0][2]!, secondSignal = archiveRequest.mock.calls[1][2]!;
    first.cancelArchive();
    expect(firstSignal.aborted).toBe(true); expect(secondSignal.aborted).toBe(false);
    second.$dispose();
    expect(secondSignal.aborted).toBe(true);
    left.resolve(archive('Canceled left')); right.resolve(archive('Disposed right'));
    await Promise.all(pending);
    expect(first.archive).toBeNull(); expect(second.archive).toBeNull();
  });
});
