import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import NewsroomAnnouncementBar from '../../src/features/news/components/NewsroomAnnouncementBar.vue';
import { parseNewsroomAnnouncement } from '../../src/features/news/services/newsroomAnnouncement';
import { liveStreamAnnouncementText, renderBreakingNewsText, renderNewsroomAnnouncement } from '../../shared/newsroom-announcement.mjs';
import { MAX_ANNOUNCEMENT_TIMER_DELAY, watchNewsroomAnnouncement } from '../../src/features/news/services/newsroomAnnouncementWatcher';
import { installBreakingNews } from '../../src/features/news/services/breaking-news-client';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import App from '../../src/app/App.vue';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

const value = { announcementAr: 'خبر عاجل من الريان', announcementEn: 'Breaking station news', announcementEnabled: true, liveNow: true };
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); vi.useRealTimers(); document.body.innerHTML = ''; });

function stubPageUrl(url: string) {
  vi.stubGlobal('location', new URL(url));
}

describe('public Newsroom announcements', () => {
  it('builds fixed bilingual livestream text from a safe bounded URL', () => {
    const stream = liveStreamAnnouncementText('HTTPS://EXAMPLE.TEST/live');
    expect(stream?.streamUrl).toBe('https://example.test/live');
    expect(stream?.announcementEn).toBe('Our live broadcast is available now at https://example.test/live');
    expect(stream?.announcementAr).toContain('https://example.test/live');
    for (const unsafe of [null, '', 'javascript:alert(1)', 'https://user:pass@example.test/', 'https://example.test/' + 'a'.repeat(400)]) expect(liveStreamAnnouncementText(unsafe)).toBeNull();
  });
  it('accepts only the bounded public projection and drops private metadata', () => {
    expect(parseNewsroomAnnouncement({ ...value, recipient: 'private@example.com' })).toEqual({ ...value, expiresAt: null });
    expect(parseNewsroomAnnouncement({ ...value, expiresAt: '2027-01-01T12:30:00.000Z' }).expiresAt).toBe('2027-01-01T12:30:00.000Z');
    for (const invalid of [null, [], { ...value, liveNow: 'true' }, { ...value, announcementAr: 'x'.repeat(1001) },
      { ...value, expiresAt: 'tomorrow' }, { ...value, expiresAt: 123 }]) expect(() => parseNewsroomAnnouncement(invalid)).toThrow();
  });
  it('renders localized live and breaking text without executing markup', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } })));
    const wrapper = mount(NewsroomAnnouncementBar, { props: { locale: 'ar' } });
    try {
      await flushPromises();
      expect(wrapper.text()).toContain(value.announcementAr);
      expect(wrapper.text()).toContain('مباشر الآن');
      expect(wrapper.attributes('dir')).toBe('rtl');
      expect(wrapper.attributes('aria-label')).toBe('الإعلانات');
      await wrapper.setProps({ locale: 'en' });
      expect(wrapper.text()).toContain(value.announcementEn);
      expect(wrapper.get('a').attributes('href')).toBe('/en/live/');
      expect(wrapper.attributes('aria-label')).toBe('Announcements');
      expect(renderNewsroomAnnouncement({ ...value, announcementEn: '<script>bad</script>' }, 'en')).toContain('&lt;script&gt;');
    } finally { wrapper.unmount(); }
  });
  it('hides disabled or unavailable announcements instead of showing a false live state', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('unavailable', { status: 503 })));
    const wrapper = mount(NewsroomAnnouncementBar, { props: { locale: 'en' } });
    try { await flushPromises(); expect(wrapper.find('.newsroom-banner').exists()).toBe(false); }
    finally { wrapper.unmount(); }
    expect(renderNewsroomAnnouncement({ ...value, announcementEnabled: false, liveNow: false })).toBe('');
  });
  it('aborts an outstanding public read on unmount', async () => {
    let signal: AbortSignal | undefined;
    vi.stubGlobal('fetch', vi.fn((_url, options) => { signal = options.signal; return new Promise(() => {}); }));
    const wrapper = mount(NewsroomAnnouncementBar, { props: { locale: 'en' } });
    wrapper.unmount();
    expect(signal?.aborted).toBe(true);
  });

  it.each(['rayanfm.net', 'www.rayanfm.net'])('reads recruitment banners from %s itself without sending applicant details', async hostname => {
    stubPageUrl(`https://${hostname}/careers/presenter/apply/?email=private%40example.com`);
    vi.stubEnv('VITE_NEWS_API_BASE_URL', 'https://admin.rayanfm.net');
    const fetcher = vi.fn(async () => Response.json(value));
    vi.stubGlobal('fetch', fetcher);
    const wrapper = mount(NewsroomAnnouncementBar, { props: { locale: 'ar' } });
    try {
      await flushPromises();
      expect(fetcher).toHaveBeenCalledWith('/api/public/newsroom', expect.objectContaining({
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      }));
      expect(wrapper.find('.newsroom-banner').exists()).toBe(true);
    } finally { wrapper.unmount(); }
  });

  it('keeps the configured public API origin for a preview website', async () => {
    stubPageUrl('https://preview.example.com/en/careers/success/?reference=private');
    vi.stubEnv('VITE_NEWS_API_BASE_URL', 'https://preview-cms.example.com');
    const fetcher = vi.fn(async () => Response.json(value));
    vi.stubGlobal('fetch', fetcher);
    const wrapper = mount(NewsroomAnnouncementBar, { props: { locale: 'en' } });
    try {
      await flushPromises();
      expect(fetcher).toHaveBeenCalledWith('https://preview-cms.example.com/api/public/newsroom', expect.objectContaining({
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      }));
      expect(wrapper.find('.newsroom-banner').exists()).toBe(true);
    } finally { wrapper.unmount(); }
  });

  it('turns only safe web links into isolated anchors and keeps author HTML inert', () => {
    const element = document.createElement('p');
    element.innerHTML = renderBreakingNewsText('Visit https://example.com/path?a=1&b=2, [المزيد <b>](https://example.org/) [bad](javascript:alert(1)) <img src=x onerror=attack()> [data](data:text/html,attack)');
    expect([...element.querySelectorAll('a')].map(link => link.href)).toEqual(['https://example.com/path?a=1&b=2', 'https://example.org/']);
    expect(element.querySelector('img,script,b')).toBeNull();
    expect(element.textContent).toContain('<img src=x onerror=attack()>');
    expect(element.textContent).toContain('[bad](javascript:alert(1))');
    for (const link of element.querySelectorAll('a')) {
      expect(link.target).toBe('_blank');
      expect(link.rel).toBe('noopener noreferrer');
      expect(link.querySelector('bdi')).not.toBeNull();
    }
    for (const unsafe of ['https://user:pass@example.com/', 'https://example.com/\\@evil.com', 'https://example.com/\u0000bad']) {
      element.innerHTML = renderBreakingNewsText(`[Unsafe](${unsafe})`);
      expect(element.querySelector('a')).toBeNull();
    }
  });

  it('expires the text and live button at the exact deadline without another successful read', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));
    const expiresAt = new Date(Date.now() + 1500).toISOString();
    const fetcher = vi.fn(async () => Response.json({ ...value, expiresAt }));
    vi.stubGlobal('fetch', fetcher);
    const wrapper = mount(NewsroomAnnouncementBar, { props: { locale: 'en' } });
    try {
      await flushPromises();
      expect(wrapper.find('.newsroom-banner-live').exists()).toBe(true);
      await vi.advanceTimersByTimeAsync(1499);
      expect(wrapper.find('.newsroom-banner').exists()).toBe(true);
      await vi.advanceTimersByTimeAsync(1);
      expect(wrapper.find('.newsroom-banner').exists()).toBe(false);
      expect(fetcher).toHaveBeenCalledOnce();
    } finally { wrapper.unmount(); }
    expect(renderNewsroomAnnouncement({ ...value, expiresAt }, 'en')).toBe('');
  });

  it('rechecks expired state immediately when a throttled page becomes visible', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));
    const visibility = vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    const publish = vi.fn();
    const expiresAt = new Date(Date.now() + 3000).toISOString();
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const stop = watchNewsroomAnnouncement(publish, { ...value, expiresAt });
    try {
      vi.setSystemTime(new Date(Date.now() + 5000));
      visibility.mockReturnValue('visible');
      document.dispatchEvent(new Event('visibilitychange'));
      expect(publish).toHaveBeenLastCalledWith(null);
    } finally { stop(); }
  });

  it('caps long deadlines at the browser timer limit and keeps the state until its actual deadline', () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));
    vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
    // Do not spy on an installed fake timer: a later suite-level mock restore
    // can otherwise reinstall that fake after useRealTimers has finished.
    const timers = vi.fn(setTimeout);
    vi.stubGlobal('setTimeout', timers);
    const publish = vi.fn();
    const deadline = Date.now() + MAX_ANNOUNCEMENT_TIMER_DELAY + 60000;
    const initial = { ...value, expiresAt: new Date(deadline).toISOString() };
    const stop = watchNewsroomAnnouncement(publish, initial);
    try {
      expect(timers.mock.calls.some(([, delay]) => delay === MAX_ANNOUNCEMENT_TIMER_DELAY)).toBe(true);
      vi.setSystemTime(new Date(deadline - 60000));
      window.dispatchEvent(new Event('pageshow'));
      expect(publish).toHaveBeenLastCalledWith(initial);
      expect(timers).toHaveBeenLastCalledWith(expect.any(Function), 60000);
      vi.setSystemTime(new Date(deadline));
      window.dispatchEvent(new Event('pageshow'));
      expect(publish).toHaveBeenLastCalledWith(null);
    } finally { stop(); }
  });

  it('refreshes server fallback HTML and retires its controller after Vue replaces it', async () => {
    vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-20T12:00:00.000Z'));
    const initial = { ...value, expiresAt: new Date(Date.now() + 500).toISOString() };
    const root = document.createElement('aside');
    root.dataset.breakingNewsRoot = '';
    root.dataset.breakingNewsLocale = 'en';
    root.dataset.breakingNewsInitial = JSON.stringify(initial);
    document.body.append(root);
    const fetcher = vi.fn(async () => Response.json(initial));
    vi.stubGlobal('fetch', fetcher);
    installBreakingNews(); installBreakingNews();
    await flushPromises();
    expect(root.querySelectorAll('.newsroom-banner')).toHaveLength(1);
    expect(fetcher).toHaveBeenCalledOnce();
    expect(fetcher.mock.calls[0]).toEqual(['/api/public/newsroom', expect.objectContaining({ credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer' })]);
    await vi.advanceTimersByTimeAsync(500);
    expect(root.querySelector('.newsroom-banner')).toBeNull();
    root.remove(); await flushPromises();
    await vi.advanceTimersByTimeAsync(60000);
    expect(fetcher).toHaveBeenCalledOnce();
  });

  it('keeps one localized banner across every public route, including recruitment forms', async () => {
    const fetcher = vi.fn(async () => Response.json(value));
    vi.stubGlobal('fetch', fetcher);
    const paths = ['/', '/en/about/', '/programs/', '/en/team/', '/careers/', '/careers/presenter/apply/',
      '/en/careers/success/', '/news/', '/live/', '/en/privacy-policy/'];
    const router = createRouter({ history: createMemoryHistory(), routes: paths.map(path => ({ path, component: { template: '<h1>Public page</h1>' } })) });
    await router.push('/'); await router.isReady();
    const wrapper = mount(App, { global: {
      plugins: [router, createPinia(), createI18n({ legacy: false, locale: 'ar', messages: { ar, en } })],
      stubs: { AppHeader: true, AppFooter: true, ShoutstreamPlayer: true },
    } });
    try {
      await flushPromises();
      for (const path of [...paths, '/news/?lang=en', '/news/?lang=ar']) {
        await router.push(path); await flushPromises();
        const english = path.startsWith('/en/') || path.endsWith('lang=en');
        expect(wrapper.findAll('.newsroom-banner')).toHaveLength(1);
        expect(wrapper.get('.newsroom-banner').attributes('dir')).toBe(english ? 'ltr' : 'rtl');
        expect(wrapper.get('.newsroom-banner-copy').text()).toBe(english ? value.announcementEn : value.announcementAr);
        expect(wrapper.get('.newsroom-banner-live').attributes('href')).toBe(english ? '/en/live/' : '/live/');
        expect(document.documentElement.lang).toBe(english ? 'en' : 'ar');
      }
      expect(fetcher).toHaveBeenCalledOnce();
      expect(fetcher.mock.calls[0]).toEqual([expect.stringMatching(/\/api\/public\/newsroom$/), expect.objectContaining({
        credentials: 'omit', cache: 'no-store', referrerPolicy: 'no-referrer',
      })]);
    } finally { wrapper.unmount(); }
  });
});
