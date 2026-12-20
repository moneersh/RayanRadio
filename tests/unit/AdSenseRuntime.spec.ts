import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { nextTick } from 'vue';
import type { AdSenseConfig } from '../../src/features/monetization/config';
import type { GoogleConsentState } from '../../src/features/monetization/google-consent';

type ConsentListener = (state: Readonly<GoogleConsentState>) => void;
let consent: GoogleConsentState;
const listeners = new Set<ConsentListener>();
vi.mock('../../src/features/monetization/google-consent', () => ({
  getGoogleConsentState: () => consent,
  subscribeGoogleConsent: (listener: ConsentListener) => {
    listeners.add(listener);
    listener(consent);
    return () => listeners.delete(listener);
  },
}));

interface TestQueue {
  pauseAdRequests?: number;
  push: ReturnType<typeof vi.fn>;
}
interface AdvertisingWindow {
  location: URL;
  adsbygoogle?: TestQueue;
  __RAYAN_HR_PRIVATE__?: boolean;
}

const publisher = 'ca-pub-9184248472994317';
const slot = '2603461968';
const article = { slug: 'heritage-story', body: 'A reviewed original article about local heritage.' };
let browser: AdvertisingWindow;
let queue: TestQueue;
let config: AdSenseConfig;
let advertising: typeof import('../../src/features/monetization/adsense');
let wrapper: VueWrapper | undefined;

function location(url: string) { browser.location = new URL(url); }
function decide(canRequestAds: boolean, kind: GoogleConsentState['privacySettingsKind'] = 'eu') {
  consent = { canRequestAds, privacySettingsKind: kind };
  for (const listener of [...listeners]) listener(consent);
}
function readyGoogle() {
  advertising.initializeAdvertisingPrivacy(config);
  document.getElementById('rayan-adsense-script')!.dispatchEvent(new Event('load'));
}
function manualSlot(tag = 'ins') {
  const element = document.createElement(tag);
  element.className = 'adsbygoogle';
  element.dataset.adClient = publisher;
  element.dataset.adSlot = slot;
  document.body.append(element);
  return element;
}
async function banner(language = 'en') {
  const { default: AdBanner } = await import('../../src/features/monetization/AdBanner.vue');
  wrapper = mount(AdBanner, { attachTo: document.body, props: { ...article, language } });
  return wrapper;
}

beforeEach(async () => {
  vi.resetModules();
  for (const [name, value] of Object.entries({
    VITE_ADSENSE_PUBLISHER_ID: publisher,
    VITE_ADSENSE_NEWS_SLOT_ID: slot,
    VITE_ADSENSE_ENABLED: 'true',
    VITE_ADSENSE_CMP_READY: 'true',
    VITE_ADSENSE_APPROVED_ARTICLES: 'heritage-story,community-interview',
  })) vi.stubEnv(name, value);
  consent = { canRequestAds: false, privacySettingsKind: null };
  listeners.clear();
  queue = { push: vi.fn(() => 1) };
  browser = { location: new URL('https://rayanfm.net/news/heritage-story/'), adsbygoogle: queue };
  vi.stubGlobal('window', browser);
  document.body.replaceChildren();
  document.getElementById('rayan-adsense-script')?.remove();
  advertising = await import('../../src/features/monetization/adsense');
  config = advertising.adSenseConfig;
});

afterEach(() => {
  wrapper?.unmount();
  wrapper = undefined;
  document.body.replaceChildren();
  document.getElementById('rayan-adsense-script')?.remove();
  listeners.clear();
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe('production advertising runtime', () => {
  it('pauses Google before loading the consent bootstrap without queuing an advertisement', async () => {
    const append = document.head.append.bind(document.head);
    const pauseAtInsertion: (number | undefined)[] = [];
    vi.spyOn(document.head, 'append').mockImplementation((...nodes: (string | Node)[]) => {
      pauseAtInsertion.push(queue.pauseAdRequests);
      append(...nodes);
    });
    advertising.initializeAdvertisingPrivacy({ ...config, enabled: false });
    advertising.initializeAdvertisingPrivacy(config);
    const script = document.getElementById('rayan-adsense-script') as HTMLScriptElement;
    expect(script.src).toBe(`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${publisher}`);
    expect(script.async).toBe(true);
    expect(script.crossOrigin).toBe('anonymous');
    expect(pauseAtInsertion).toEqual([1]);
    expect(queue.push).not.toHaveBeenCalled();
  });

  it('does not load a Google tag before consent messages have been verified', async () => {
    advertising.initializeAdvertisingPrivacy({ ...config, cmpReady: false });
    expect(document.getElementById('rayan-adsense-script')).toBeNull();
    expect(queue.push).not.toHaveBeenCalled();
  });

  it('keeps private recruitment documents protected even if their URL changes', async () => {
    browser.__RAYAN_HR_PRIVATE__ = true;
    decide(true);
    advertising.initializeAdvertisingPrivacy(config);
    expect(await advertising.requestAd(manualSlot(), article, config)).toBe(false);
    expect(document.getElementById('rayan-adsense-script')).toBeNull();
    expect(queue.push).not.toHaveBeenCalled();
  });

  it('does not bootstrap on local, untrusted, private recruitment, or privacy-policy pages', async () => {
    for (const url of [
      'http://localhost:3000/news/heritage-story/', 'http://rayanfm.net/news/heritage-story/',
      'https://admin.rayanfm.net/', 'https://preview.example.org/news/heritage-story/',
      'https://rayanfm.net/privacy-policy/', 'https://rayanfm.net/en/privacy-policy/',
      'https://rayanfm.net/careers/presenter/apply/', 'https://rayanfm.net/en/careers/presenter/apply/',
      'https://rayanfm.net/careers/success/',
    ]) {
      location(url);
      advertising.initializeAdvertisingPrivacy(config);
      expect(document.getElementById('rayan-adsense-script'), url).toBeNull();
    }
    expect(queue.push).not.toHaveBeenCalled();
  });

  it('blocks unknown and denied decisions even when an approved connected slot exists', async () => {
    const element = manualSlot();
    for (const kind of [null, 'eu'] as const) {
      decide(false, kind);
      expect(await advertising.requestAd(element, article, config)).toBe(false);
    }
    expect(queue.push).not.toHaveBeenCalled();
    expect(document.getElementById('rayan-adsense-script')).toBeNull();
  });

  it('releases one approved article slot only after consent, with no duplicate request', async () => {
    readyGoogle();
    decide(true);
    const element = manualSlot();
    queue.push.mockImplementation(() => {
      expect(queue.pauseAdRequests).toBe(0);
      return 1;
    });
    expect(await advertising.requestAd(element, article, config)).toBe(true);
    expect(await advertising.requestAd(element, article, config)).toBe(false);
    expect(queue.push).toHaveBeenCalledTimes(1);
    expect(queue.push).toHaveBeenCalledWith({});
    expect(document.querySelectorAll('#rayan-adsense-script')).toHaveLength(1);
  });

  it('never requests a slot on excluded routes despite a granted decision', async () => {
    decide(true);
    const element = manualSlot();
    for (const path of ['/', '/en/', '/live/', '/en/live/', '/programs/', '/contact/', '/radio/',
      '/about/', '/news/', '/privacy-policy/', '/careers/presenter/apply/', '/news/heritage-story/extra/']) {
      location(`https://rayanfm.net${path}`);
      expect(await advertising.requestAd(element, article, config), path).toBe(false);
    }
    expect(queue.push).not.toHaveBeenCalled();
  });

  it('requires the allowlisted article to match the current route and contain content', async () => {
    decide(true);
    const element = manualSlot();
    for (const candidate of [
      { slug: 'community-interview', body: article.body },
      { slug: 'unreviewed-story', body: article.body },
      { slug: article.slug, body: ' \n ' },
    ]) expect(await advertising.requestAd(element, candidate, config)).toBe(false);
    expect(await advertising.requestAd(element, article, { ...config, enabled: false })).toBe(false);
    expect(await advertising.requestAd(element, article, { ...config, cmpReady: false })).toBe(false);
    expect(queue.push).not.toHaveBeenCalled();
  });

  it('keeps localhost and other origins blocked even when consent and the article are valid', async () => {
    decide(true);
    const element = manualSlot();
    for (const url of ['http://localhost:3000/news/heritage-story/', 'https://admin.rayanfm.net/news/heritage-story/',
      'https://preview.example.org/news/heritage-story/', 'http://rayanfm.net/news/heritage-story/']) {
      location(url);
      expect(await advertising.requestAd(element, article, config), url).toBe(false);
    }
    expect(queue.push).not.toHaveBeenCalled();
  });

  it('requires a connected manual unit belonging to the configured publisher and slot', async () => {
    decide(true);
    const detached = manualSlot();
    detached.remove();
    const wrongPublisher = manualSlot();
    wrongPublisher.dataset.adClient = 'ca-pub-1234567890123456';
    const wrongSlot = manualSlot();
    wrongSlot.dataset.adSlot = '1234567890';
    const wrongTag = manualSlot('div');
    const wrongClass = manualSlot();
    wrongClass.className = 'article-body';
    for (const element of [detached, wrongPublisher, wrongSlot, wrongTag, wrongClass]) {
      expect(await advertising.requestAd(element, article, config)).toBe(false);
    }
    expect(queue.push).not.toHaveBeenCalled();
  });

  it('accepts the www domain and English article language without creating an extra tag', async () => {
    readyGoogle();
    decide(true);
    location('https://www.rayanfm.net/news/heritage-story/?lang=en');
    expect(await advertising.requestAd(manualSlot(), article, config)).toBe(true);
    location('https://www.rayanfm.net/news/community-interview/?lang=en');
    expect(await advertising.requestAd(manualSlot(), { ...article, slug: 'community-interview' }, config)).toBe(true);
    expect(queue.push).toHaveBeenCalledTimes(2);
    expect(document.querySelectorAll('#rayan-adsense-script')).toHaveLength(1);
  });

  it('restores the paused state when Google rejects a request or its tag fails', async () => {
    readyGoogle();
    decide(true);
    queue.push.mockImplementationOnce(() => { throw new Error('Ad blocker'); });
    expect(await advertising.requestAd(manualSlot(), article, config)).toBe(false);
    expect(queue.pauseAdRequests).toBe(1);
    queue.pauseAdRequests = 0;
    document.getElementById('rayan-adsense-script')!.dispatchEvent(new Event('error'));
    expect(queue.pauseAdRequests).toBe(1);
  });

  it('waits for Google script readiness and deduplicates concurrent requests for one slot', async () => {
    decide(true);
    const element = manualSlot();
    const first = advertising.requestAd(element, article, config);
    const second = advertising.requestAd(element, article, config);
    expect(queue.pauseAdRequests).toBe(1);
    expect(queue.push).not.toHaveBeenCalled();
    document.getElementById('rayan-adsense-script')!.dispatchEvent(new Event('load'));
    expect(await Promise.all([first, second])).toEqual([true, false]);
    expect(queue.push).toHaveBeenCalledTimes(1);
  });

  it.each(['navigation', 'detachment', 'withdrawal'] as const)(
    'rejects a slow script startup after article %s instead of retaining a stale queue entry',
    async change => {
      decide(true);
      const element = manualSlot();
      const pending = advertising.requestAd(element, article, config);
      expect(queue.push).not.toHaveBeenCalled();
      if (change === 'navigation') location('https://rayanfm.net/live/');
      if (change === 'detachment') element.remove();
      if (change === 'withdrawal') decide(false);
      document.getElementById('rayan-adsense-script')!.dispatchEvent(new Event('load'));
      expect(await pending).toBe(false);
      expect(queue.push).not.toHaveBeenCalled();
      expect(queue.pauseAdRequests).toBe(1);
    },
  );

  it('cancels pending startup immediately when its article aborts', async () => {
    decide(true);
    const cancel = new AbortController();
    const pending = advertising.requestAd(manualSlot(), article, config, cancel.signal);
    cancel.abort();
    expect(await pending).toBe(false);
    document.getElementById('rayan-adsense-script')!.dispatchEvent(new Event('load'));
    await Promise.resolve();
    expect(queue.push).not.toHaveBeenCalled();
    expect(queue.pauseAdRequests).toBe(1);
  });

  it('fails closed when Google script loading errors or exceeds its deadline', async () => {
    vi.useFakeTimers();
    decide(true);
    const pending = advertising.requestAd(manualSlot(), article, config);
    await vi.advanceTimersByTimeAsync(8000);
    expect(await pending).toBe(false);
    expect(queue.push).not.toHaveBeenCalled();
    expect(queue.pauseAdRequests).toBe(1);
    const retried = advertising.requestAd(manualSlot(), article, config);
    document.getElementById('rayan-adsense-script')!.dispatchEvent(new Event('error'));
    expect(await retried).toBe(false);
    expect(queue.push).not.toHaveBeenCalled();
  });
});

describe('article consent lifecycle', () => {
  it('waits for consent, removes the slot on withdrawal, and never controls native audio', async () => {
    const play = vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
    const pause = vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
    const load = vi.spyOn(HTMLMediaElement.prototype, 'load').mockImplementation(() => {});
    const page = await banner();
    await flushPromises();
    expect(page.find('ins.adsbygoogle').exists()).toBe(false);
    expect(queue.pauseAdRequests).toBe(1);
    expect(queue.push).not.toHaveBeenCalled();
    readyGoogle();
    decide(true);
    await flushPromises();
    expect(page.get('aside').attributes('aria-label')).toBe('Advertisement');
    expect(page.get('ins').attributes('data-full-width-responsive')).toBe('true');
    expect(queue.push).toHaveBeenCalledTimes(1);
    decide(false);
    await flushPromises();
    expect(page.find('ins.adsbygoogle').exists()).toBe(false);
    expect(queue.pauseAdRequests).toBe(1);
    expect(queue.push).toHaveBeenCalledTimes(1);
    page.unmount();
    wrapper = undefined;
    expect(listeners.size).toBe(0);
    expect(play).not.toHaveBeenCalled();
    expect(pause).not.toHaveBeenCalled();
    expect(load).not.toHaveBeenCalled();
  });

  it('ignores a late consent callback after the article has unmounted', async () => {
    const page = await banner();
    const [lateDecision] = listeners;
    page.unmount();
    wrapper = undefined;
    consent = { canRequestAds: true, privacySettingsKind: 'eu' };
    lateDecision(consent);
    await flushPromises();
    expect(document.querySelector('ins.adsbygoogle')).toBeNull();
    expect(queue.push).not.toHaveBeenCalled();
    expect(queue.pauseAdRequests).toBe(1);
    expect(listeners.size).toBe(0);
  });

  it('does not request an advertisement if consent is withdrawn before the deferred request', async () => {
    const page = await banner();
    decide(true);
    await nextTick();
    expect(page.find('ins.adsbygoogle').exists()).toBe(true);
    decide(false);
    await flushPromises();
    expect(queue.push).not.toHaveBeenCalled();
    expect(page.find('ins.adsbygoogle').exists()).toBe(false);
    expect(queue.pauseAdRequests).toBe(1);
  });

  it('cancels a deferred request if navigation leaves the eligible article', async () => {
    await banner('ar');
    decide(true);
    await nextTick();
    location('https://rayanfm.net/live/');
    await flushPromises();
    expect(queue.push).not.toHaveBeenCalled();
    expect(queue.pauseAdRequests).toBe(1);
    expect(document.querySelector('ins.adsbygoogle')).toBeNull();
  });
});
