import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import QRCode from 'qrcode';
import { installNewsShare } from '../../src/features/sharing/services/news-share';
import { NEWS_SHARE_COPY } from '../../shared/news-share-copy.mjs';

vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn(async () => {}) } }));

const toCanvas = vi.mocked(QRCode.toCanvas);
let cleanup: (() => void) | undefined;
let gtag: ReturnType<typeof vi.fn>;
let writeText: ReturnType<typeof vi.fn>;

function createDom(locale: 'ar' | 'en' = 'en') {
  const t = NEWS_SHARE_COPY[locale];
  document.documentElement.lang = locale;
  document.title = 'News';
  const platforms = ['facebook', 'whatsapp', 'telegram', 'x', 'linkedin', 'email']
    .map(platform => `<a class="news-share-social" data-news-share-platform="${platform}"><span>${platform}</span></a>`).join('');
  document.body.innerHTML = `
    <button id="page-share" type="button" data-news-share data-share-type="page" data-share-id="news"
      data-share-title="News &amp; Updates | Rayan FM 90.2" data-share-description="Station news"
      data-share-url="https://rayanfm.net/news/?lang=en" data-share-image="https://rayanfm.net/assets/logos/rayan-preview.png"
      data-share-content="Station news">${t.label}</button>
    <button id="article-share" type="button" data-news-share data-share-type="news" data-share-id="station-news"
      data-share-title="أخبار الريان &amp; المجتمع" data-share-description="ملخص الخبر"
      data-share-url="https://rayanfm.net/news/station-news/" data-share-image="https://admin.rayanfm.net/media/news.jpg"
      data-share-content="النص الكامل للخبر.&#10;&#10;الفقرة الثانية." data-share-full="true">${t.label}</button>
    <button id="radio-share" type="button" data-news-share data-share-type="live" data-share-id="live-radio"
      data-share-title="Rayan FM 90.2 — Live radio" data-share-url="https://rayanfm.net/en/"
      data-share-stream-url="https://rayanfm.net/stream">${t.label}</button>
    <div id="news-share-dialog" class="news-share-overlay" data-news-share-dialog hidden>
      <section class="news-share-dialog" role="dialog" aria-modal="true" tabindex="-1">
        <button type="button" data-news-share-close aria-label="${t.close}">Close</button>
        <div data-news-share-media></div>
        <span data-news-share-kind></span>
        <strong data-news-share-preview-title></strong>
        <p data-news-share-description></p>
        <button type="button" data-news-share-native hidden>Native</button>
        ${platforms}
        <button type="button" data-news-share-copy="link"><span>${t.copyLink}</span></button>
        <button type="button" data-news-share-copy="headline"><span>${t.copyHeadline}</span></button>
        <button type="button" data-news-share-copy="content"><span data-news-share-copy-label="content">${t.copyContent}</span></button>
        <button type="button" data-news-share-copy="stream" hidden><span>${t.copyStream}</span></button>
        <canvas data-news-share-qr width="126" height="126"></canvas>
        <span data-news-share-qr-title>${t.qrTitle}</span>
        <p data-news-share-qr-fallback hidden>${t.qrFallback}</p>
        <p data-news-share-status role="status" aria-live="polite"></p>
      </section>
    </div>`;
  cleanup = installNewsShare(document);
  return cleanup;
}

const dialog = () => document.querySelector<HTMLElement>('[data-news-share-dialog]')!;
const click = async (selector: string) => {
  document.querySelector<HTMLElement>(selector)!.click();
  await new Promise(resolve => setTimeout(resolve, 0));
};

beforeEach(() => {
  window.history.replaceState(null, '', '/news/station-news/?email=private#top');
  document.title = 'News';
  gtag = vi.fn();
  writeText = vi.fn(async () => undefined);
  toCanvas.mockClear();
  vi.stubGlobal('gtag', gtag);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
  vi.stubGlobal('navigator', { clipboard: { writeText } });
});

afterEach(() => {
  cleanup?.();
  cleanup = undefined;
  document.body.innerHTML = '';
  document.documentElement.lang = 'ar';
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('server-rendered news sharing', () => {
  it.each(['ar', 'en'] as const)('shares the live player and copies its direct stream in %s without leaking it into article shares', async locale => {
    createDom(locale);
    const streamButton = document.querySelector<HTMLButtonElement>('[data-news-share-copy="stream"]')!;
    await click('#radio-share');
    expect(document.querySelector('[data-news-share-kind]')?.textContent).toBe(NEWS_SHARE_COPY[locale].types.live);
    expect(streamButton.hidden).toBe(false);
    const facebook = new URL(document.querySelector<HTMLAnchorElement>('[data-news-share-platform="facebook"]')!.href);
    expect(facebook.searchParams.get('u')).toBe('https://rayanfm.net/en/');
    await click('[data-news-share-copy="stream"]');
    expect(writeText).toHaveBeenLastCalledWith('https://rayanfm.net/stream');
    expect(gtag).toHaveBeenLastCalledWith('event', 'rayan_content_share', expect.objectContaining({ content_type: 'live', share_method: 'copy_stream' }));
    await click('[data-news-share-close]');
    await click('#article-share');
    expect(streamButton.hidden).toBe(true);
    const count = writeText.mock.calls.length;
    streamButton.click();
    await Promise.resolve();
    expect(writeText).toHaveBeenCalledTimes(count);
  });
  it('enhances archive cards and page triggers with one shared accessible dialog', async () => {
    createDom('en');
    const trigger = document.querySelector<HTMLButtonElement>('#page-share')!;
    await click('#page-share');
    await Promise.resolve();

    expect(dialog().hidden).toBe(false);
    expect(document.body.classList.contains('news-share-open')).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');
    expect(document.querySelector('[data-news-share-preview-title]')?.textContent).toBe('News & Updates | Rayan FM 90.2');
    expect(document.querySelector('[data-news-share-kind]')?.textContent).toBe('Page');
    expect(document.querySelector('[data-news-share-description]')?.textContent).toBe('Station news');
    expect(document.querySelector('[data-news-share-media] img')?.getAttribute('src')).toBe('https://rayanfm.net/assets/logos/rayan-preview.png');
    expect(document.querySelector('[data-news-share-copy-label="content"]')?.textContent).toBe('Copy content');
    expect(document.querySelector<HTMLButtonElement>('[data-news-share-native]')?.hidden).toBe(true);
    expect(document.activeElement).toBe(document.querySelector('[data-news-share-close]'));

    const links = [...document.querySelectorAll<HTMLAnchorElement>('[data-news-share-platform]')];
    expect(links).toHaveLength(6);
    expect(links.every(link => Boolean(link.getAttribute('href')))).toBe(true);
    expect(links[0].getAttribute('aria-label')).toBe('Share on Facebook');
    expect(toCanvas).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), 'https://rayanfm.net/news/?lang=en', expect.objectContaining({ width: 126 }));

    await click('[data-news-share-close]');
    expect(dialog().hidden).toBe(true);
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(document.body.classList.contains('news-share-open')).toBe(false);
    expect(document.activeElement).toBe(trigger);
  });

  it('copies link, headline and complete article text from archive and article triggers', async () => {
    createDom('en');
    await click('#article-share');
    expect(document.querySelector('[data-news-share-kind]')?.textContent).toBe('News article');
    expect(document.querySelector('[data-news-share-copy-label="content"]')?.textContent).toBe('Copy full article');
    expect(document.querySelector('[data-news-share-media] img')?.getAttribute('src')).toBe('https://admin.rayanfm.net/media/news.jpg');

    await click('[data-news-share-copy="link"]');
    expect(writeText).toHaveBeenLastCalledWith('https://rayanfm.net/news/station-news/');
    expect(document.querySelector('[data-news-share-status]')?.textContent).toBe('Link copied.');

    await click('[data-news-share-copy="headline"]');
    expect(writeText).toHaveBeenLastCalledWith('أخبار الريان & المجتمع\nhttps://rayanfm.net/news/station-news/');

    await click('[data-news-share-copy="content"]');
    expect(writeText).toHaveBeenLastCalledWith('أخبار الريان & المجتمع\n\nالنص الكامل للخبر.\n\nالفقرة الثانية.\n\nRayan FM 90.2\n\nhttps://rayanfm.net/news/station-news/');
    expect(document.querySelector('[data-news-share-status]')?.textContent).toBe('Content copied.');
    expect(gtag.mock.calls.map(call => call[2].share_method)).toEqual(['copy_link', 'copy_headline', 'copy_content']);
    expect(gtag.mock.calls[0]).toEqual(['event', 'rayan_content_share', expect.objectContaining({
      content_type: 'news', content_id: 'station-news', share_method: 'copy_link', page_title: 'News', language: 'en',
      page_location: `${window.location.origin}/news/station-news/`,
    })]);
    expect(JSON.stringify(gtag.mock.calls)).not.toContain('private');
  });

  it('uses native sharing on phones when available and records it separately', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    vi.stubGlobal('navigator', { share, canShare: vi.fn(() => true), clipboard: { writeText } });
    createDom('en');
    await click('#article-share');
    await Promise.resolve();

    expect(share).toHaveBeenCalledWith({
      title: 'أخبار الريان & المجتمع', text: 'أخبار الريان & المجتمع', url: 'https://rayanfm.net/news/station-news/',
    });
    expect(dialog().hidden).toBe(true);
    expect(gtag).toHaveBeenCalledWith('event', 'rayan_content_share', expect.objectContaining({
      content_type: 'news', content_id: 'station-news', share_method: 'native',
    }));
  });

  it('keeps the dialog closed after cancellation and falls back after a failed native share', async () => {
    const share = vi.fn()
      .mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'))
      .mockRejectedValueOnce(new Error('Blocked'));
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    vi.stubGlobal('navigator', { share, clipboard: { writeText } });
    createDom('en');

    await click('#page-share');
    await Promise.resolve();
    expect(dialog().hidden).toBe(true);
    expect(gtag).not.toHaveBeenCalled();

    await click('#page-share');
    await Promise.resolve();
    await Promise.resolve();
    expect(dialog().hidden).toBe(false);
    expect(document.querySelector('[data-news-share-status]')?.textContent).toBe('Could not open sharing. Try a social link below.');
  });

  it('supports Arabic RTL, Escape close and removes all listeners on cleanup', async () => {
    const destroy = createDom('ar');
    const trigger = document.querySelector<HTMLButtonElement>('#page-share')!;
    await click('#page-share');
    expect(dialog().getAttribute('dir')).toBe('rtl');
    expect(document.querySelector('[data-news-share-kind]')?.textContent).toBe('صفحة');
    expect(document.querySelector('[data-news-share-copy-label="content"]')?.textContent).toBe('نسخ المحتوى');
    expect(document.querySelector('[data-news-share-close]')?.getAttribute('aria-label')).toBe('إغلاق نافذة المشاركة');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    expect(dialog().hidden).toBe(true);
    expect(document.activeElement).toBe(trigger);

    destroy();
    cleanup = undefined;
    await click('#page-share');
    expect(dialog().hidden).toBe(true);
  });

  it('shows an error status when copying is denied', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    createDom('en');
    await click('#page-share');
    await click('[data-news-share-copy="link"]');
    await Promise.resolve();
    expect(document.querySelector('[data-news-share-status]')?.textContent).toBe('Could not copy. Select the link and copy it manually.');
    expect(gtag).not.toHaveBeenCalled();
  });
});
