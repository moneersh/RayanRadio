import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createI18n } from 'vue-i18n';
import QRCode from 'qrcode';
import SmartShare from '../../src/features/sharing/components/SmartShare.vue';
import { trackContentShare } from '../../src/services/analytics/analytics';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

vi.mock('qrcode', () => ({ default: { toCanvas: vi.fn(async () => {}) } }));

const toCanvas = vi.mocked(QRCode.toCanvas);
const wrappers: VueWrapper[] = [];
let gtag: ReturnType<typeof vi.fn>;
let writeText: ReturnType<typeof vi.fn>;

const shareProps = {
  type: 'news' as const,
  id: 'article-1',
  title: 'News title',
  description: 'Summary',
  content: 'Full body',
  image: 'https://admin.rayanfm.net/media/news.webp',
  url: 'https://rayanfm.net/news/station-news/',
};

function setup(locale = 'en', props: Record<string, unknown> = {}) {
  const wrapper = mount(SmartShare, {
    props: { ...shareProps, ...props },
    attachTo: document.body,
    global: { plugins: [createI18n({ legacy: false, locale, messages: { ar, en } })] },
  });
  wrappers.push(wrapper);
  return wrapper;
}

async function openDialog(wrapper: VueWrapper) {
  await wrapper.get('.smart-share-trigger').trigger('click');
  await flushPromises();
  return document.querySelector<HTMLElement>('.smart-share-dialog')!;
}

beforeEach(() => {
  document.documentElement.lang = 'en';
  document.title = 'News';
  window.history.replaceState(null, '', '/news/station-news/?email=private#top');
  gtag = vi.fn();
  writeText = vi.fn(async () => undefined);
  toCanvas.mockClear();
  vi.stubGlobal('gtag', gtag);
  vi.stubGlobal('isSecureContext', true);
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: false })));
  vi.stubGlobal('navigator', { clipboard: { writeText } });
});

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  document.body.innerHTML = '';
  window.history.replaceState(null, '', '/');
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Rayan Smart Share dialog', () => {
  it('opens a responsive accessible dialog with preview, social links, copy choices and a QR code', async () => {
    const wrapper = setup();
    const trigger = wrapper.get('.smart-share-trigger');
    expect(trigger.attributes('aria-label')).toBe('Share News title');
    expect(trigger.attributes('aria-haspopup')).toBe('dialog');
    expect(trigger.attributes('aria-expanded')).toBe('false');

    const dialog = await openDialog(wrapper);
    expect(dialog.getAttribute('role')).toBe('dialog');
    expect(dialog.getAttribute('aria-modal')).toBe('true');
    expect(dialog.getAttribute('aria-labelledby')).toBeTruthy();
    expect(document.querySelector('.smart-share-overlay')?.getAttribute('dir')).toBe('ltr');
    expect(trigger.attributes('aria-expanded')).toBe('true');
    expect(document.querySelector('.share-preview-title')?.textContent).toBe('News title');
    expect(document.querySelector('.share-preview-description')?.textContent).toBe('Summary');
    expect(document.querySelector('.share-preview-image img')?.getAttribute('src')).toBe(shareProps.image);

    const links = [...document.querySelectorAll<HTMLAnchorElement>('.share-social-button')];
    expect(links.map(link => link.textContent?.trim())).toEqual(['Facebook', 'WhatsApp', 'Telegram', 'X', 'LinkedIn', 'Email']);
    const encodedUrl = encodeURIComponent(shareProps.url);
    expect(document.querySelector('.is-facebook')?.getAttribute('href')).toBe(`https://www.facebook.com/sharer/sharer.php?u=${encodedUrl}`);
    expect(document.querySelector('.is-whatsapp')?.getAttribute('href')).toContain(`https://wa.me/?text=${encodeURIComponent('News title\n' + shareProps.url)}`);
    expect(document.querySelector('.is-telegram')?.getAttribute('href')).toContain(`https://t.me/share/url?url=${encodedUrl}`);
    expect(document.querySelector('.is-x')?.getAttribute('href')).toContain(`https://x.com/intent/tweet?url=${encodedUrl}`);
    expect(document.querySelector('.is-linkedin')?.getAttribute('href')).toBe(`https://www.linkedin.com/sharing/share-offsite/?url=${encodedUrl}`);
    expect(document.querySelector('.is-email')?.getAttribute('href')).toContain('mailto:?subject=News%20title');
    expect(links.every(link => link.getAttribute('aria-label')?.startsWith('Share on '))).toBe(true);

    expect([...document.querySelectorAll('.share-copy-button')].map(button => button.textContent?.trim()))
      .toEqual(['Copy link', 'Copy headline & link', 'Copy full article']);
    expect(document.querySelector('.share-status')?.textContent).toBe('');
    expect(toCanvas).toHaveBeenCalledWith(expect.any(HTMLCanvasElement), shareProps.url, expect.objectContaining({ width: 126 }));
    expect(document.activeElement).toBe(dialog.querySelector('.share-dialog-close'));
  });

  it('copies link, headline and full article text with attribution, recording each method', async () => {
    const wrapper = setup();
    await openDialog(wrapper);
    const buttons = [...document.querySelectorAll<HTMLButtonElement>('.share-copy-button')];

    buttons[0].click();
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(shareProps.url);
    expect(document.querySelector('.share-status')?.textContent).toBe('Link copied.');

    buttons[1].click();
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(`${shareProps.title}\n${shareProps.url}`);
    expect(document.querySelector('.share-status')?.textContent).toBe('Headline and link copied.');

    buttons[2].click();
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith(`${shareProps.title}\n\n${shareProps.content}\n\nRayan FM 90.2\n\n${shareProps.url}`);
    expect(document.querySelector('.share-status')?.textContent).toBe('Content copied.');

    expect(gtag.mock.calls.map(call => call[2].share_method)).toEqual(['copy_link', 'copy_headline', 'copy_content']);
    expect(gtag.mock.calls[0]).toEqual(['event', 'rayan_content_share', expect.objectContaining({
      content_type: 'news', content_id: 'article-1', page_title: 'News', language: 'en',
    })]);
    expect(gtag.mock.calls[0][2].page_location).toBe(`${window.location.origin}/news/station-news/`);
  });

  it('copies the permanent direct stream URL for live radio', async () => {
    const wrapper = setup('en', {
      type: 'live',
      id: 'rayan-fm-live',
      title: 'Rayan FM 90.2 — Live radio',
      description: 'Listen live',
      streamUrl: 'https://rayanfm.net/stream',
      url: 'https://rayanfm.net/stream',
    });
    await openDialog(wrapper);
    const directButton = [...document.querySelectorAll<HTMLButtonElement>('.share-copy-button')]
      .find(button => button.textContent?.includes('Copy direct audio stream'))!;
    expect(directButton).toBeTruthy();
    expect(document.querySelector('.is-facebook')?.getAttribute('href'))
      .toBe(`https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent('https://rayanfm.net/stream')}`);
    directButton.click();
    await flushPromises();
    expect(writeText).toHaveBeenLastCalledWith('https://rayanfm.net/stream');
    expect(document.querySelector('.share-status')?.textContent).toBe('Direct audio stream copied.');
    expect(gtag.mock.calls.some(call => call[1] === 'radio_copy_stream')).toBe(true);
    expect(gtag.mock.calls.some(call => call[1] === 'rayan_content_share'
      && call[2].share_method === 'copy_stream')).toBe(true);
  });

  it('uses the selection fallback when the Clipboard API is denied and reports copy failure', async () => {
    writeText.mockRejectedValueOnce(new Error('denied'));
    const wrapper = setup();
    await openDialog(wrapper);
    const execCommand = vi.fn(() => true);
    Object.defineProperty(document, 'execCommand', { configurable: true, value: execCommand });
    try {
      [...document.querySelectorAll<HTMLButtonElement>('.share-copy-button')][0].click();
      await flushPromises();
      expect(execCommand).toHaveBeenCalledWith('copy');
      expect(document.querySelector('.share-status')?.textContent).toBe('Link copied.');
      expect(document.querySelector('.share-copy-fallback')).toBeNull();
    } finally {
      delete (document as unknown as { execCommand?: unknown }).execCommand;
    }

    writeText.mockRejectedValueOnce(new Error('denied'));
    Object.defineProperty(document, 'execCommand', { configurable: true, value: vi.fn(() => false) });
    try {
      [...document.querySelectorAll<HTMLButtonElement>('.share-copy-button')][0].click();
      await flushPromises();
      expect(document.querySelector('.share-status')?.textContent).toBe('Could not copy. Select the link and copy it manually.');
    } finally {
      delete (document as unknown as { execCommand?: unknown }).execCommand;
    }
  });

  it('prefers the native system share sheet on mobile and records native sharing separately', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    vi.stubGlobal('navigator', { share, canShare: vi.fn(() => true), clipboard: { writeText } });
    const wrapper = setup('en', { type: 'team', id: 'nadia_qadi', title: 'Nadia Qadi', description: 'Editor', content: '' });
    await wrapper.get('.smart-share-trigger').trigger('click');
    await flushPromises();

    expect(share).toHaveBeenCalledWith({ title: 'Nadia Qadi', text: 'Nadia Qadi', url: shareProps.url });
    expect(document.querySelector('.smart-share-overlay')).toBeNull();
    expect(gtag).toHaveBeenCalledWith('event', 'rayan_content_share', expect.objectContaining({
      content_type: 'team', content_id: 'nadia_qadi', share_method: 'native',
    }));
  });

  it('uses native sharing on touch phones in landscape width', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('matchMedia', vi.fn((query: string) => ({
      matches: query === '(pointer: coarse)' || query === '(hover: none)',
    })));
    vi.stubGlobal('navigator', { share, canShare: vi.fn(() => true), clipboard: { writeText } });
    const wrapper = setup();
    await wrapper.get('.smart-share-trigger').trigger('click');
    await flushPromises();

    expect(share).toHaveBeenCalledOnce();
    expect(document.querySelector('.smart-share-overlay')).toBeNull();
  });

  it('keeps the dialog closed after a cancelled system share and falls back after a failed one', async () => {
    const share = vi.fn()
      .mockRejectedValueOnce(new DOMException('Cancelled', 'AbortError'))
      .mockRejectedValueOnce(new Error('Blocked'));
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    vi.stubGlobal('navigator', { share, clipboard: { writeText } });
    const wrapper = setup();
    const trigger = wrapper.get('.smart-share-trigger');

    await trigger.trigger('click');
    await flushPromises();
    expect(document.querySelector('.smart-share-overlay')).toBeNull();
    expect(gtag).not.toHaveBeenCalled();

    await trigger.trigger('click');
    await flushPromises();
    expect(document.querySelector('.smart-share-overlay')).not.toBeNull();
    expect(document.querySelector('.share-status')?.textContent).toBe('Could not open sharing. Try a social link below.');
  });

  it('offers an optional native button on desktop when supported and closes after sharing', async () => {
    const share = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { share, clipboard: { writeText } });
    const wrapper = setup();
    await openDialog(wrapper);
    const nativeButton = document.querySelector<HTMLButtonElement>('.share-native-button')!;
    expect(nativeButton).not.toBeNull();
    nativeButton.click();
    await flushPromises();
    expect(share).toHaveBeenCalledOnce();
    expect(document.querySelector('.smart-share-overlay')).toBeNull();
    expect(gtag.mock.calls[0][2].share_method).toBe('native');
  });

  it('supports Arabic RTL, Escape close and returns focus to the trigger', async () => {
    const wrapper = setup('ar');
    const trigger = wrapper.get('.smart-share-trigger');
    expect(trigger.attributes('aria-label')).toBe('مشاركة News title');
    const dialog = await openDialog(wrapper);
    expect(document.querySelector('.smart-share-overlay')?.getAttribute('dir')).toBe('rtl');
    expect(dialog.querySelector('h2')?.textContent).toBe('مشاركة هذا المحتوى');
    expect([...dialog.querySelectorAll('.share-copy-button')].map(button => button.textContent?.trim()))
      .toEqual(['نسخ الرابط', 'نسخ العنوان والرابط', 'نسخ نص الخبر كاملاً']);

    dialog.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    await flushPromises();
    expect(document.querySelector('.smart-share-overlay')).toBeNull();
    expect(trigger.attributes('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(trigger.element);
  });
});

describe('content share analytics', () => {
  it('records share events without page queries, fragments or private values', () => {
    trackContentShare({ content_type: 'news', content_id: 'station-news', share_method: 'whatsapp' });
    expect(gtag).toHaveBeenCalledWith('event', 'rayan_content_share', {
      content_type: 'news', content_id: 'station-news', share_method: 'whatsapp',
      page_location: `${window.location.origin}/news/station-news/`, page_title: 'News', language: 'en',
    });
    expect(JSON.stringify(gtag.mock.calls)).not.toContain('private');
  });
});
