import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installChannelClickTracking, installContentScrollTracking } from '../../src/services/analytics/analytics';

describe('content scroll analytics', () => {
  let element: HTMLElement;
  let page: { key: string; location: string; title: string; language: string };
  let callbacks: Map<number, FrameRequestCallback>;
  let sequence: number;
  let cleanup: (() => void) | undefined;
  const gtag = vi.fn();

  const flushFrame = () => {
    const pending = [...callbacks.values()];
    callbacks.clear();
    pending.forEach(callback => callback(0));
  };
  const scroll = (top: number) => {
    element.scrollTop = top;
    element.dispatchEvent(new Event('scroll'));
  };
  const install = () => {
    cleanup = installContentScrollTracking(element, { getPage: () => page });
  };

  beforeEach(() => {
    element = document.createElement('div');
    Object.defineProperties(element, {
      scrollHeight: { configurable: true, value: 2000 },
      clientHeight: { configurable: true, value: 500 },
    });
    page = { key: 'view-1', location: 'https://rayanfm.net/about/', title: 'About Radio', language: 'en' };
    callbacks = new Map();
    sequence = 0;
    gtag.mockReset();
    vi.stubGlobal('gtag', gtag);
    vi.stubGlobal('requestAnimationFrame', vi.fn((callback: FrameRequestCallback) => {
      callbacks.set(++sequence, callback);
      return sequence;
    }));
    vi.stubGlobal('cancelAnimationFrame', vi.fn((id: number) => callbacks.delete(id)));
    vi.stubGlobal('dataLayer', []);
  });
  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    vi.unstubAllGlobals();
  });

  it('sends the custom event at 90% visible depth, once per current view', () => {
    install();
    scroll(1299);
    flushFrame();
    expect(gtag).not.toHaveBeenCalled();

    scroll(1300);
    flushFrame();
    scroll(1500);
    flushFrame();
    expect(gtag).toHaveBeenCalledOnce();
    expect(gtag).toHaveBeenCalledWith('event', 'rayan_content_scroll', {
      percent_scrolled: 90, page_location: page.location, page_title: page.title, language: 'en',
    });
  });

  it('resets for new views, including a return to a previously visited URL', () => {
    install();
    scroll(1500);
    flushFrame();
    page = { key: 'view-2', location: 'https://rayanfm.net/', title: 'الرئيسية', language: 'ar' };
    scroll(0);
    flushFrame();
    scroll(1400);
    flushFrame();
    page = { key: 'view-3', location: 'https://rayanfm.net/about/', title: 'About Radio', language: 'en' };
    scroll(1500);
    flushFrame();
    expect(gtag).toHaveBeenCalledTimes(3);
    expect(gtag.mock.calls[1][2]).toMatchObject({ page_title: 'الرئيسية', language: 'ar' });
  });

  it('does not count initial visibility or a page without scrollable content', () => {
    element.scrollTop = 1500;
    install();
    flushFrame();
    expect(gtag).not.toHaveBeenCalled();
    scroll(0);
    flushFrame();
    Object.defineProperty(element, 'scrollHeight', { value: 500 });
    scroll(10);
    flushFrame();
    expect(gtag).not.toHaveBeenCalled();
  });

  it('coalesces scroll events and discards a queued event when the view changes', () => {
    install();
    scroll(1300);
    scroll(1400);
    expect(callbacks.size).toBe(1);
    page = { ...page, key: 'view-2' };
    flushFrame();
    expect(gtag).not.toHaveBeenCalled();
    scroll(1400);
    flushFrame();
    expect(gtag).toHaveBeenCalledOnce();
  });

  it('queues a standard Google tag Arguments entry without destinations or URL queries', () => {
    vi.stubGlobal('gtag', undefined);
    const existing = { event: 'gtm.js' };
    const layer: unknown[] = [existing];
    vi.stubGlobal('dataLayer', layer);
    page.location += '?email=private@example.com#phone=123';
    install();
    scroll(1300);
    flushFrame();
    expect(layer).toHaveLength(2);
    expect(layer[0]).toBe(existing);
    expect(Object.prototype.toString.call(layer[1])).toBe('[object Arguments]');
    expect(Array.from(layer[1] as IArguments)).toEqual(['event', 'rayan_content_scroll', {
      percent_scrolled: 90,
      page_location: 'https://rayanfm.net/about/',
      page_title: 'About Radio',
      language: 'en',
    }]);
    expect(JSON.stringify(layer)).not.toContain('private@example.com');
  });

  it('removes its listener and cancels pending work on cleanup', () => {
    const added = vi.spyOn(element, 'addEventListener');
    install();
    expect(added).toHaveBeenCalledWith('scroll', expect.any(Function), { passive: true });
    scroll(1400);
    cleanup?.();
    cleanup = undefined;
    expect(callbacks.size).toBe(0);
    expect(cancelAnimationFrame).toHaveBeenCalledOnce();
    scroll(1500);
    flushFrame();
    expect(gtag).not.toHaveBeenCalled();
  });

  it('does not install tracking when disabled', () => {
    const added = vi.spyOn(element, 'addEventListener');
    cleanup = installContentScrollTracking(element, { getPage: () => page, enabled: false });
    scroll(1500);
    flushFrame();
    expect(added).not.toHaveBeenCalled();
    expect(gtag).not.toHaveBeenCalled();
  });
});

describe('official channel click analytics', () => {
  let element: HTMLElement;
  let cleanup: (() => void) | undefined;
  const gtag = vi.fn();
  let page = { key: 'view-1', location: 'https://rayanfm.net/about/', title: 'About Radio', language: 'en' };

  beforeEach(() => {
    element = document.createElement('div');
    page = { key: 'view-1', location: 'https://rayanfm.net/about/', title: 'About Radio', language: 'en' };
    gtag.mockReset();
    vi.stubGlobal('gtag', gtag);
  });
  afterEach(() => {
    cleanup?.();
    cleanup = undefined;
    vi.unstubAllGlobals();
  });

  const click = (url: string) => {
    element.innerHTML = `<a href="${url}"><span>Channel</span></a>`;
    // Register after tracking so it sees an uncanceled click before jsdom's navigation is suppressed.
    element.addEventListener('click', event => event.preventDefault(), { once: true });
    element.querySelector('span')!.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  };

  it.each([
    ['facebook', 'https://www.facebook.com/RayanFMRadio'],
    ['youtube', 'https://www.youtube.com/@RayanFMRadio'],
    ['instagram', 'https://www.instagram.com/rayanfm.90.2/'],
    ['google', 'https://profile.google/@rayanfm.90.2'],
    ['x', 'https://x.com/RayanFMRadio'],
    ['tiktok', 'https://www.tiktok.com/@rayanfmradio'],
    ['linkedin', 'https://www.linkedin.com/company/rayanfm/posts/'],
    ['telegram', 'https://t.me/RayanFM902'],
    ['whatsapp', 'https://whatsapp.com/channel/0029Vb8MaOv9xVJWrdfgYd2l'],
  ])('measures an official %s profile visit using its canonical public URL', (channel, url) => {
    page.location += '?email=private@example.com#phone=123';
    cleanup = installChannelClickTracking(element, { getPage: () => page });
    click(`${url}?email=another@example.com#private`);
    expect(gtag).toHaveBeenCalledOnce();
    expect(gtag).toHaveBeenCalledWith('event', 'rayan_channel_click', {
      channel, link_url: url, page_location: 'https://rayanfm.net/about/', page_title: 'About Radio', language: 'en',
    });
    expect(JSON.stringify(gtag.mock.calls)).not.toContain('example.com');
  });

  it('uses the current page after client navigation and does not send manual page views', () => {
    cleanup = installChannelClickTracking(element, { getPage: () => page });
    page = { key: 'view-2', location: 'https://rayanfm.net/contact/', title: 'اتصل بنا', language: 'ar' };
    click('https://www.youtube.com/@RayanFMRadio');
    expect(gtag).toHaveBeenCalledWith('event', 'rayan_channel_click', expect.objectContaining({
      page_location: page.location, page_title: page.title, language: 'ar',
    }));
    expect(gtag.mock.calls.every(command => command[1] !== 'page_view')).toBe(true);
  });

  it('ignores unrelated accounts, private messaging, internal links and canceled clicks', () => {
    cleanup = installChannelClickTracking(element, { getPage: () => page });
    for (const url of [
      'https://www.youtube.com/@SomeoneElse', 'https://www.youtube.com/watch?v=abc',
      'https://wa.me/971555986871?text=private', 'https://rayanfm.net/contact/',
      'https://www.facebook.com.evil.test/RayanFMRadio', 'https://user:secret@www.facebook.com/RayanFMRadio',
    ]) click(url);
    element.innerHTML = '<a href="https://www.youtube.com/@RayanFMRadio">Channel</a>';
    const anchor = element.querySelector('a')!;
    const canceled = new MouseEvent('click', { bubbles: true, cancelable: true });
    canceled.preventDefault();
    anchor.dispatchEvent(canceled);
    element.addEventListener('click', event => event.preventDefault(), { once: true });
    anchor.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true, button: 2 }));
    expect(gtag).not.toHaveBeenCalled();
  });

  it('removes its delegated listener and stays disabled in development', () => {
    cleanup = installChannelClickTracking(element, { getPage: () => page });
    cleanup();
    click('https://www.youtube.com/@RayanFMRadio');
    cleanup = installChannelClickTracking(element, { getPage: () => page, enabled: false });
    click('https://www.youtube.com/@RayanFMRadio');
    expect(gtag).not.toHaveBeenCalled();
  });
});
