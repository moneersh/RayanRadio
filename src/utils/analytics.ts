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
export interface ContentShareParameters {
  content_type: string;
  content_id: string;
  share_method: string;
  page_location: string;
  page_title: string;
  language: string;
}
export type RadioEventName = 'radio_share' | 'radio_copy_link' | 'radio_copy_stream' | 'radio_shared_visit' | 'radio_play' | 'radio_autoplay_blocked' | 'radio_reconnect' | 'radio_recovery_success' | 'radio_schedule_view' | 'radio_schedule_tab_change' | 'radio_country_stats_view' | 'radio_programs_click' | 'radio_widget_error' | 'radio_direct_stream_open' | 'radio_status_view' | 'radio_status_error';
export type ChairmanEventName = 'page_view' | 'chairman_message_open' | 'chairman_message_read' | 'share_menu_open' | 'share' | 'copy_link' | 'copy_message' | 'chairman_language_change';
interface RadioEventParameters {
  page_location: string;
  page_title: string;
  language: string;
}
type RadioEventCommand = ['event', RadioEventName, RadioEventParameters];
interface ChairmanEventParameters {
  page_location: string;
  page_title: string;
  language: string;
  method?: string;
  content_type?: string;
  item_id?: string;
}
type ChairmanEventCommand = ['event', ChairmanEventName, ChairmanEventParameters];
type AnalyticsCommand = ScrollCommand | ['event', 'rayan_channel_click', ChannelClickParameters] | ['event', 'rayan_content_share', ContentShareParameters] | RadioEventCommand | ChairmanEventCommand;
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

export function trackRadioEvent(eventName: RadioEventName): void {
  if (typeof window === 'undefined') return;
  sendAnalyticsEvent('event', eventName, {
    page_location: window.location.href.split(/[?#]/, 1)[0],
    page_title: document.title || '',
    language: document.documentElement.lang === 'en' ? 'en' : 'ar',
  });
}

export function trackChairmanEvent(eventName: ChairmanEventName, input: { method?: string; content_type?: string; item_id?: string } = {}): void {
  if (typeof window === 'undefined') return;
  sendAnalyticsEvent('event', eventName, {
    page_location: window.location.href.split(/[?#]/, 1)[0],
    page_title: document.title || '',
    language: document.documentElement.lang === 'en' ? 'en' : 'ar',
    ...(input.method ? { method: input.method.slice(0, 32) } : {}),
    ...(input.content_type ? { content_type: input.content_type.slice(0, 32) } : {}),
    ...(input.item_id ? { item_id: input.item_id.slice(0, 180) } : {}),
  });
}

/** Record content sharing without copying page queries, fragments, or message text. */
export function trackContentShare(input: Omit<ContentShareParameters, 'page_location' | 'page_title' | 'language'> & Partial<Pick<ContentShareParameters, 'page_title' | 'language'>>): void {
  if (typeof window === 'undefined') return;
  const language = input.language || (document.documentElement.lang === 'en' ? 'en' : 'ar');
  sendAnalyticsEvent('event', 'rayan_content_share', {
    content_type: String(input.content_type || 'page').slice(0, 32),
    content_id: String(input.content_id || '').slice(0, 180),
    share_method: String(input.share_method || '').slice(0, 32),
    page_location: window.location.href.split(/[?#]/, 1)[0],
    page_title: String(input.page_title || document.title || ''),
    language,
  });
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
