import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installContentScrollTracking } from '../../utils/analytics';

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
    vi.stubGlobal('dataLayer', [existing]);
    page.location += '?email=private@example.com#phone=123';
    install();
    scroll(1300);
    flushFrame();
    const layer = (window as Window & { dataLayer: unknown[] }).dataLayer;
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
