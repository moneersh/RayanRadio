import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createPageScroll } from '../../src/utils/pageScroll';

describe('page content scrolling', () => {
  let scroller: HTMLElement;
  let pageScroll: ReturnType<typeof createPageScroll>;

  beforeEach(() => {
    document.body.innerHTML = '<div data-page-scroll><section id="programs"></section></div>';
    window.history.replaceState({ position: 0 }, '', '/programs');
    scroller = document.querySelector<HTMLElement>('[data-page-scroll]')!;
    scroller.scrollTo = vi.fn((options: ScrollToOptions) => {
      scroller.scrollTop = options.top ?? scroller.scrollTop;
      scroller.scrollLeft = options.left ?? scroller.scrollLeft;
    }) as HTMLElement['scrollTo'];
    pageScroll = createPageScroll();
  });

  function navigate(position: number, path: string, isBackForward = false) {
    // Back/Forward changes the browser entry before route guards capture scroll.
    if (isBackForward) window.history.replaceState({ position }, '', path);
    pageScroll.save();
    if (!isBackForward) window.history.replaceState({ position }, '', path);
    pageScroll.activate();
    pageScroll.restore('', isBackForward);
  }

  it('restores each history entry independently across languages and repeated URLs', () => {
    scroller.scrollTop = 120;
    navigate(1, '/en/programs');
    expect(scroller.scrollTop).toBe(0);
    scroller.scrollTop = 360;
    navigate(2, '/programs');
    scroller.scrollTop = 540;

    navigate(1, '/en/programs', true);
    expect(scroller.scrollTop).toBe(360);
    navigate(0, '/programs', true);
    expect(scroller.scrollTop).toBe(120);
    navigate(1, '/en/programs', true);
    expect(scroller.scrollTop).toBe(360);
    navigate(2, '/programs', true);
    expect(scroller.scrollTop).toBe(540);
  });

  it('starts a new push at the top after Back replaces a forward entry', () => {
    navigate(1, '/about');
    scroller.scrollTop = 180;
    navigate(2, '/contact');
    scroller.scrollTop = 300;
    navigate(1, '/about', true);

    navigate(2, '/en/contact');
    expect(scroller.scrollTop).toBe(0);
    scroller.scrollTop = 80;
    navigate(1, '/about', true);
    expect(scroller.scrollTop).toBe(180);
    navigate(2, '/en/contact', true);
    expect(scroller.scrollTop).toBe(80);
  });

  it('scrolls anchors within the content region with clearance for the header', () => {
    scroller.scrollTop = 200;
    scroller.getBoundingClientRect = () => ({ top: 24 } as DOMRect);
    document.getElementById('programs')!.getBoundingClientRect = () => ({ top: 500 } as DOMRect);

    pageScroll.restore('#programs', false);

    expect(scroller.scrollTo).toHaveBeenLastCalledWith({ top: 564, left: 0, behavior: 'smooth' });
  });
});
