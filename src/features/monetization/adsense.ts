import { eligibleArticle, readAdSenseConfig } from './config';
import { getGoogleConsentState } from './google-consent';
import { isPrivateRecruitmentPath } from '../careers/utils/recruitmentPrivacy';

export const adSenseConfig = readAdSenseConfig(import.meta.env);

type AdQueue = { push: (request: Record<string, never>) => unknown; pauseAdRequests?: number };
type AdWindow = Window & { adsbygoogle?: AdQueue; __RAYAN_HR_PRIVATE__?: boolean };
const requestedSlots = new WeakSet<HTMLElement>();

export function isProductionAdvertisingOrigin(location: Location): boolean {
  return location.protocol === 'https:' && ['rayanfm.net', 'www.rayanfm.net'].includes(location.hostname);
}

export function isPrivacyMessagingPath(path: string): boolean {
  return !/^\/(?:en\/)?privacy-policy(?:\/|$)/i.test(path) && !isPrivateRecruitmentPath(path);
}

export function pauseAdRequests(): void {
  if (typeof window === 'undefined') return;
  const queue = (window as AdWindow).adsbygoogle;
  if (queue) queue.pauseAdRequests = 1;
}

/** Published Privacy & messaging messages bootstrap through the paused Google
 * tag. No slot is queued here. Auto ads must also remain OFF in AdSense.
 */
export function initializeAdvertisingPrivacy(config = adSenseConfig): void {
  if (!config.cmpReady || typeof window === 'undefined' || !isProductionAdvertisingOrigin(window.location)
    || (window as AdWindow).__RAYAN_HR_PRIVATE__ || !isPrivacyMessagingPath(window.location.pathname)) return;
  const adWindow = window as AdWindow;
  const id = 'rayan-adsense-script';
  if (document.getElementById(id)) return;
  const queue = adWindow.adsbygoogle ||= [] as unknown as AdQueue;
  // Must precede loading the tag. Unknown/missing consent never releases ads.
  queue.pauseAdRequests = 1;
  const script = document.createElement('script');
  script.id = id;
  script.async = true;
  script.crossOrigin = 'anonymous';
  script.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${config.publisherId}`;
  script.addEventListener('load', () => { script.dataset.adSenseReady = 'true'; });
  script.addEventListener('error', () => { script.dataset.adSenseReady = 'failed'; pauseAdRequests(); });
  document.head.append(script);
}

function waitForAdSenseScript(signal?: AbortSignal): Promise<boolean> {
  const script = document.getElementById('rayan-adsense-script');
  if (!script || signal?.aborted || script.dataset.adSenseReady === 'failed') return Promise.resolve(false);
  if (script.dataset.adSenseReady === 'true') return Promise.resolve(true);
  return new Promise(resolve => {
    const finish = (ready: boolean) => {
      clearTimeout(timer);
      script.removeEventListener('load', loaded);
      script.removeEventListener('error', failed);
      signal?.removeEventListener('abort', failed);
      resolve(ready);
    };
    const loaded = () => finish(true);
    const failed = () => finish(false);
    script.addEventListener('load', loaded, { once: true });
    script.addEventListener('error', failed, { once: true });
    signal?.addEventListener('abort', failed, { once: true });
    const timer = setTimeout(failed, 8000);
  });
}

/** One request for one connected manual slot in the matching reviewed article. */
export async function requestAd(element: HTMLElement, article: { slug: string; body: string }, config = adSenseConfig, signal?: AbortSignal): Promise<boolean> {
  const reviewed = { slug: article.slug, body: article.body };
  const valid = () => {
    if (typeof window === 'undefined' || signal?.aborted || (window as AdWindow).__RAYAN_HR_PRIVATE__
      || !config.cmpReady || !isProductionAdvertisingOrigin(window.location)
      || !eligibleArticle(config, reviewed.slug, reviewed.body) || !getGoogleConsentState().canRequestAds
      || !element.isConnected || requestedSlots.has(element)) return false;
    const routeSlug = /^\/(?:en\/)?news\/([a-z0-9]+(?:-[a-z0-9]+)*)\/?$/.exec(window.location.pathname)?.[1];
    return routeSlug === reviewed.slug && element.matches('ins.adsbygoogle')
      && element.dataset.adClient === config.publisherId && element.dataset.adSlot === config.slotId;
  };
  if (!valid()) return false;
  initializeAdvertisingPrivacy(config);
  // Never leave a generic {} in Google's pre-load queue. Its eventual handler
  // could otherwise apply an old article's request to a later page's slot.
  if (!await waitForAdSenseScript(signal) || !valid()) return false;
  const queue = (window as AdWindow).adsbygoogle;
  if (!queue) return false;
  queue.pauseAdRequests = 0;
  try {
    queue.push({});
    requestedSlots.add(element);
    return true;
  } catch {
    queue.pauseAdRequests = 1;
    return false;
  }
}
