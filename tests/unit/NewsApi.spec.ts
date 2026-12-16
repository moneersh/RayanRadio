import { afterEach, describe, expect, it, vi } from 'vitest';
import { fetchNewsArchive, fetchNewsArticle, newsArticlePath, newsImageUrl, newsPath, parseNewsArchive, parseNewsArticle } from '../../src/features/news/services/newsApi';

const post = (overrides: Record<string, unknown> = {}) => ({
  id: 'post-1', slug: 'station-story', title: 'Station story', summary: 'Community news.', author: 'Rayan FM',
  imageUrl: 'https://admin.rayanfm.net/media/story.webp', publishedAt: '2026-12-15T12:00:00.000Z', updatedAt: null,
  articleLanguage: 'en', originalLanguage: 'ar', automaticTranslation: true,
  canonicalUrl: 'https://rayanfm.net/news/station-story/?lang=en',
  alternates: [{ language: 'ar', url: 'https://rayanfm.net/news/station-story/' }, { language: 'en', url: 'https://rayanfm.net/news/station-story/?lang=en' }, { language: 'x-default', url: 'https://rayanfm.net/news/station-story/' }],
  ...overrides,
});
const archive = (posts = [post()]) => ({ posts, page: 1, total: posts.length, nextPage: null });

afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

describe('public Vue News client', () => {
  it('keeps established query-language URLs and validates station image hosts', () => {
    expect(newsPath('en')).toBe('/news/?lang=en');
    expect(newsPath('en', 2)).toBe('/news/?page=2&lang=en');
    expect(newsPath('ar', 2)).toBe('/news/?page=2');
    expect(newsArticlePath('station-story', 'en')).toBe('/news/station-story/?lang=en');
    expect(newsImageUrl('https://admin.rayanfm.net/media/story.webp')).toBe('https://admin.rayanfm.net/media/story.webp');
    for (const value of ['https://evil.example/media/story.webp', 'https://admin.rayanfm.net/media/story.webp?secret=x', 'javascript:alert(1)', 'http://rayanfm.net/media/story.jpg']) expect(newsImageUrl(value)).toBe('');
  });

  it('copies only published presentation fields and rejects invalid lists, links or body sizes', () => {
    const publicPost = parseNewsArchive(archive([post({ draft: 'private', body: 'not needed in archive' })])).posts[0];
    expect(publicPost).not.toHaveProperty('draft'); expect(publicPost).not.toHaveProperty('body');
    expect(parseNewsArticle({ post: post({ body: '**Body**' }) }).body).toBe('**Body**');
    for (const invalid of [
      archive([post({ canonicalUrl: 'https://evil.example/news/station-story/' })]),
      archive([post({ canonicalUrl: 'https://secret@rayanfm.net/news/station-story/' })]),
      archive([post({ imageUrl: 'https://evil.example/media/story.jpg' })]),
      archive([post(), post()]), { ...archive(), page: 0 }, { ...archive(), nextPage: 8 },
      archive([post({ articleLanguage: 'unexpected' })]),
    ]) expect(() => parseNewsArchive(invalid)).toThrow();
    expect(() => parseNewsArticle({ post: post({ body: 'x'.repeat(80001) }) })).toThrow();
  });

  it('requests the credential-free public API and propagates unavailable/expired states', async () => {
    vi.stubEnv('VITE_NEWS_API_BASE_URL', 'https://admin.rayanfm.net');
    const fetcher = vi.fn().mockResolvedValueOnce(new Response(JSON.stringify(archive())))
      .mockResolvedValueOnce(new Response(JSON.stringify({ post: post({ body: 'Article body' }) })))
      .mockResolvedValueOnce(new Response('expired', { status: 410 }));
    vi.stubGlobal('fetch', fetcher);
    expect((await fetchNewsArchive(1, 'en')).posts[0].slug).toBe('station-story');
    expect(fetcher).toHaveBeenNthCalledWith(1, 'https://admin.rayanfm.net/api/news?page=1&lang=en', expect.objectContaining({ credentials: 'omit', cache: 'no-store', headers: { Accept: 'application/json' } }));
    expect((await fetchNewsArticle('station-story', 'en')).body).toBe('Article body');
    await expect(fetchNewsArticle('station-story', 'en')).rejects.toMatchObject({ status: 410 });
    await expect(fetchNewsArticle('../private', 'en')).rejects.toMatchObject({ status: 404 });
    expect(fetcher).toHaveBeenCalledTimes(3);
  });

  it('rejects oversized responses and aborts a pending read without accepting a late result', async () => {
    vi.useFakeTimers();
    const oversized = vi.fn().mockResolvedValue(new Response('{}', { headers: { 'Content-Length': '2097153' } }));
    vi.stubGlobal('fetch', oversized);
    await expect(fetchNewsArchive(1, 'ar')).rejects.toMatchObject({ status: 503 });
    let aborted = false;
    vi.stubGlobal('fetch', vi.fn((_url, init) => new Promise((_resolve, reject) => {
      init.signal.addEventListener('abort', () => { aborted = true; reject(new DOMException('Aborted', 'AbortError')); });
    })));
    const request = fetchNewsArchive(1, 'ar');
    const rejected = expect(request).rejects.toMatchObject({ name: 'AbortError' });
    await vi.advanceTimersByTimeAsync(10000);
    await rejected; expect(aborted).toBe(true); expect(vi.getTimerCount()).toBe(0);
  });
});
