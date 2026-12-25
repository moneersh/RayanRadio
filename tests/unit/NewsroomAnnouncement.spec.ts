import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount } from '@vue/test-utils';
import NewsroomAnnouncementBar from '../../src/features/news/components/NewsroomAnnouncementBar.vue';
import { parseNewsroomAnnouncement } from '../../src/features/news/services/newsroomAnnouncement';
import { renderNewsroomAnnouncement } from '../../shared/newsroom-announcement.mjs';

const value = { announcementAr: 'خبر عاجل من الريان', announcementEn: 'Breaking station news', announcementEnabled: true, liveNow: true };
afterEach(() => { vi.unstubAllGlobals(); });

describe('public Newsroom announcements', () => {
  it('accepts only the bounded public projection and drops private metadata', () => {
    expect(parseNewsroomAnnouncement({ ...value, recipient: 'private@example.com' })).toEqual(value);
    for (const invalid of [null, [], { ...value, liveNow: 'true' }, { ...value, announcementAr: 'x'.repeat(1001) }]) expect(() => parseNewsroomAnnouncement(invalid)).toThrow();
  });
  it('renders localized live and breaking text without executing markup', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } })));
    const wrapper = mount(NewsroomAnnouncementBar, { props: { locale: 'ar' } });
    try {
      await flushPromises();
      expect(wrapper.text()).toContain(value.announcementAr);
      expect(wrapper.text()).toContain('مباشر الآن');
      expect(wrapper.attributes('dir')).toBe('rtl');
      await wrapper.setProps({ locale: 'en' });
      expect(wrapper.text()).toContain(value.announcementEn);
      expect(wrapper.get('a').attributes('href')).toBe('/en/live/');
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
});
