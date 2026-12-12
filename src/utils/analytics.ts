import { SOCIAL_CHANNELS } from '../seo/site';
import { isPrivateRecruitmentPath } from './recruitmentPrivacy';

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
interface ChannelClickParameters {
  channel: string;
  link_url: string;
  page_location: string;
  page_title: string;
  language: string;
}
type AnalyticsCommand = ScrollCommand | ['event', 'rayan_channel_click', ChannelClickParameters];
type AnalyticsWindow = Window & {
  gtag?: (...command: AnalyticsCommand) => void;
  dataLayer?: unknown[];
};

interface ContentScrollOptions {
  getPage: () => AnalyticsPage;
  enabled?: boolean;
}

/** Queue through the existing Google tag; never configure a second destination. */
function sendAnalyticsEvent(...command: AnalyticsCommand) {
  if (isPrivateRecruitmentPath(window.location.pathname)) return;
  const browser = window as AnalyticsWindow;
  if (typeof browser.gtag === 'function') {
    browser.gtag(...command);
    return;
  }
  const queue = browser.dataLayer ||= [];
  function enqueue(..._command: AnalyticsCommand) {
    // Match the Arguments entries expected by the existing Google tag.
    // eslint-disable-next-line prefer-rest-params
    queue.push(arguments);
  }
  enqueue(...command);
}

/** Identify only the station's published profiles, without transmitting URL input. */
export function installChannelClickTracking(element: HTMLElement, options: ContentScrollOptions) {
  if (options.enabled === false || typeof window === 'undefined') return () => {};

  const profileKey = (url: URL) => `${url.hostname.toLowerCase().replace(/^www\./, '')}${url.pathname.replace(/\/+$/, '')}`;
  const profiles = new Map(SOCIAL_CHANNELS.map(channel => [profileKey(new URL(channel.url)), channel]));
  const onClick = (event: MouseEvent) => {
    if (event.defaultPrevented || event.button !== 0 || !(event.target instanceof Element)) return;
    const anchor = event.target.closest<HTMLAnchorElement>('a[href]');
    if (!anchor || !element.contains(anchor)) return;
    let url: URL;
    try { url = new URL(anchor.href); } catch { return; }
    if (url.protocol !== 'https:' || url.username || url.password) return;
    const channel = profiles.get(profileKey(url));
    if (!channel) return;
    const page = options.getPage();
    sendAnalyticsEvent('event', 'rayan_channel_click', {
      channel: channel.id,
      link_url: channel.url,
      page_location: page.location.split(/[?#]/, 1)[0],
      page_title: page.title,
      language: page.language,
    });
  };

  element.addEventListener('click', onClick);
  return () => element.removeEventListener('click', onClick);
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
      sendAnalyticsEvent('event', 'rayan_content_scroll', parameters);
    });
  };

  element.addEventListener('scroll', onScroll, { passive: true });
  return () => {
    stopped = true;
    element.removeEventListener('scroll', onScroll);
    cancelFrame();
  };
}
