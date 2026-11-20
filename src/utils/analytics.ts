interface AnalyticsPage {
  /** A new key for every page view, including a return through browser history. */
  key: string;
  location: string;
  title: string;
  language: string;
}

interface ContentScrollParameters {
  percent_scrolled: number;
  page_location: string;
  page_title: string;
  language: string;
}

type ScrollCommand = ['event', 'rayan_content_scroll', ContentScrollParameters];
type AnalyticsWindow = Window & {
  gtag?: (...command: ScrollCommand) => void;
  dataLayer?: unknown[];
};

interface ContentScrollOptions {
  getPage: () => AnalyticsPage;
  enabled?: boolean;
}

/** Measure the real content scroller without duplicating Google's scroll event. */
export function installContentScrollTracking(element: HTMLElement, options: ContentScrollOptions) {
  if (options.enabled === false || typeof window === 'undefined') return () => {};

  const browser = window as AnalyticsWindow;
  let currentKey = options.getPage().key;
  let sent = false;
  let frame: number | null = null;
  let stopped = false;

  const cancelFrame = () => {
    if (frame !== null) browser.cancelAnimationFrame(frame);
    frame = null;
  };

  const onScroll = () => {
    if (stopped) return;
    const page = options.getPage();
    if (page.key !== currentKey) {
      currentKey = page.key;
      sent = false;
      cancelFrame();
    }
    if (sent || frame !== null) return;

    frame = browser.requestAnimationFrame(() => {
      frame = null;
      if (stopped) return;
      const latest = options.getPage();
      // A route can change while its previous scroll callback is queued.
      if (latest.key !== currentKey) {
        currentKey = latest.key;
        sent = false;
        return;
      }
      const { scrollTop, scrollHeight, clientHeight } = element;
      if (sent || scrollTop <= 0 || scrollHeight <= clientHeight
        || (scrollTop + clientHeight) / scrollHeight < 0.9) return;

      sent = true;
      const parameters: ContentScrollParameters = {
        percent_scrolled: 90,
        page_location: latest.location.split(/[?#]/, 1)[0],
        page_title: latest.title,
        language: latest.language,
      };
      if (typeof browser.gtag === 'function') {
        browser.gtag('event', 'rayan_content_scroll', parameters);
      } else {
        const queue = browser.dataLayer ||= [];
        // Match the Arguments entries expected by the existing Google tag.
        function enqueue(..._command: ScrollCommand) {
          // eslint-disable-next-line prefer-rest-params
          queue.push(arguments);
        }
        enqueue('event', 'rayan_content_scroll', parameters);
      }
    });
  };

  element.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    stopped = true;
    element.removeEventListener('scroll', onScroll);
    cancelFrame();
  };
}
