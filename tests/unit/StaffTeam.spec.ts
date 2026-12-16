import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp, nextTick } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import StaffTeam from '../../src/features/staff/components/StaffTeam.vue';
import { useStaffStore } from '../../src/features/staff/stores/useStaffStore';
import { parseStaffData, resolveStaffApiOrigin, staffImageUrl, STAFF_CMS_ORIGIN } from '../../src/features/staff/services/staffApi';
import seed from '../../deployment/cms/seed/staff.json';
import type { StaffData } from '../../src/features/staff/types/staff';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

const wrappers: VueWrapper[] = [];
const routerLink = { props: ['to'], template: '<a :href="to"><slot /></a>' };
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const languages = (locale = 'en') => createI18n({ legacy: false, locale, messages: { ar, en } });
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const updated = () => ({
  ...clone(seed),
  members: [{
    id: 'cms-staff-1', profileSlug: 'nadia_qadi', profileAliases: ['nadia_legacy'], nameAr: 'نادية القاضي', nameEn: 'Nadia Qadi',
    positionAr: 'محررة', positionEn: 'Editor',
    image: 'https://admin.rayanfm.net/media/12345678-abcd-1234-abcd-123456789abc.webp',
    bio: { ar: 'تنتج برامج عن المجتمع.', en: 'Produces community programs.' },
    sortOrder: 2, revision: 3,
  }],
  departments: [],
  metadata: { totalMembers: 1, departments: 0, lastUpdated: '2026-11-20T12:00:00Z', version: '2.0.0' },
});
const setup = (locale = 'en', cmsSnapshot?: StaffData) => {
  const pinia = createPinia();
  const store = useStaffStore(pinia);
  if (cmsSnapshot) store.staffData = cmsSnapshot;
  const i18n = languages(locale);
  const wrapper = mount(StaffTeam, { global: { plugins: [pinia, i18n], stubs: { RouterLink: routerLink } } });
  wrappers.push(wrapper);
  return { wrapper, store, i18n };
};

const scrollEnvironment = (touch = true, reducedMotion = false) => {
  const media = (initial: boolean) => {
    const listeners = new Set<() => void>();
    return {
      matches: initial,
      addEventListener: vi.fn((_type: string, listener: () => void) => { listeners.add(listener); }),
      removeEventListener: vi.fn((_type: string, listener: () => void) => { listeners.delete(listener); }),
      setMatches(matches: boolean) {
        this.matches = matches;
        listeners.forEach(listener => listener());
      },
    };
  };
  const touchMedia = media(touch);
  const motionMedia = media(reducedMotion);
  vi.stubGlobal('matchMedia', vi.fn((query: string) => query.includes('prefers-reduced-motion') ? motionMedia : touchMedia));
  const observers: MockIntersectionObserver[] = [];
  class MockIntersectionObserver implements IntersectionObserver {
    readonly root = null;
    readonly rootMargin: string;
    readonly thresholds: number[];
    readonly observe = vi.fn((_target: Element) => undefined);
    readonly unobserve = vi.fn((_target: Element) => undefined);
    readonly disconnect = vi.fn();
    readonly takeRecords = vi.fn(() => []);

    constructor(private callback: IntersectionObserverCallback, options: IntersectionObserverInit = {}) {
      this.rootMargin = options.rootMargin ?? '0px';
      this.thresholds = Array.isArray(options.threshold) ? options.threshold : [options.threshold ?? 0];
      observers.push(this);
    }

    emit(changes: [Element, boolean][]) {
      this.callback(changes.map(([target, isIntersecting]) => ({
        target, isIntersecting, time: 0, rootBounds: null,
        intersectionRatio: isIntersecting ? 1 : 0,
        boundingClientRect: target.getBoundingClientRect(),
        intersectionRect: target.getBoundingClientRect(),
      })), this);
    }
  }
  vi.stubGlobal('IntersectionObserver', MockIntersectionObserver);
  return { observers, touchMedia, motionMedia };
};

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('public CMS staff content', () => {
  it.each(['ar', 'en'])('links each published photo, name and action to its stable profile in %s', async locale => {
    vi.stubGlobal('fetch', vi.fn(async () => response(updated())));
    const { wrapper } = setup(locale);
    await flushPromises();
    const expected = `${locale === 'en' ? '/en' : ''}/team/nadia_qadi/`;
    expect(wrapper.get('a.staff-portrait').attributes('href')).toBe(expected);
    expect(wrapper.get('.staff-name a').attributes('href')).toBe(expected);
    expect(wrapper.get('.staff-profile-link').attributes('href')).toBe(expected);
  });

  it('renders safe Markdown biographies with headings below each staff name', async () => {
    const profile = updated();
    profile.members[0].bio = { ar: '## الخبرة\n\n**إعداد البرامج**', en: '## Experience\n\n**Program production** and [our station](https://rayanfm.net/).\n\n<img src=x onerror=alert(1)>' };
    vi.stubGlobal('fetch', vi.fn(async () => response(profile)));
    const { wrapper, i18n } = setup(); await flushPromises();
    expect(wrapper.get('.staff-name').element.tagName).toBe('H3');
    expect(wrapper.get('.staff-bio h4').text()).toBe('Experience');
    expect(wrapper.get('.staff-bio strong').text()).toBe('Program production');
    expect(wrapper.get('.staff-bio a').attributes('href')).toBe('https://rayanfm.net/');
    expect(wrapper.find('.staff-bio img').exists()).toBe(false);
    i18n.global.locale.value = 'ar'; await nextTick();
    expect(wrapper.get('.staff-bio h4').text()).toBe('الخبرة');
  });

  it('accepts expanded English translations and rejects text beyond the published limits', () => {
    const data = updated();
    data.members[0].positionEn = 'T'.repeat(2560);
    data.members[0].bio.en = 'B'.repeat(9600);
    expect(parseStaffData(data).members[0].bio.en).toHaveLength(9600);
    expect(parseStaffData(data).members[0].positionEn).toHaveLength(2560);
    expect(() => parseStaffData({ ...data, members: [{ ...data.members[0], positionEn: 'T'.repeat(2561) }] })).toThrow('invalid_staff_response');
    expect(() => parseStaffData({ ...data, members: [{ ...data.members[0], bio: { ...data.members[0].bio, en: 'B'.repeat(9601) } }] })).toThrow('invalid_staff_response');
  });

  it('publishes saved social links after the biography and removes icons after a CMS clear', async () => {
    const profile = {
      ...updated(),
      members: updated().members.map(member => ({ ...member, socialLinks: {
        facebook: '', instagram: 'https://www.instagram.com/nadia.qadi/',
        linkedin: '', github: '', youtube: 'https://www.youtube.com/playlist?list=PLrayanepisodes',
      } })),
    };
    const cleared = {
      ...profile,
      members: profile.members.map(member => ({ ...member, socialLinks: {
        facebook: '', instagram: '', linkedin: '', github: '', youtube: '',
      } })),
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(profile)).mockResolvedValueOnce(response(cleared)));
    const { wrapper, store } = setup();
    await flushPromises();
    const bio = wrapper.get('.staff-bio');
    const links = wrapper.get('.staff-social-links');
    expect(bio.element.nextElementSibling).toBe(links.element);
    expect(links.findAll('a').map(link => link.attributes('data-platform'))).toEqual(['instagram', 'youtube']);
    await store.fetchStaffData();
    await flushPromises();
    expect(wrapper.find('.staff-social-links').exists()).toBe(false);
    expect(wrapper.get('.staff-bio').text()).toBe(profile.members[0].bio.en);
  });

  it('allows social icons below the title when a member has no optional biography', async () => {
    const profile = {
      ...updated(),
      members: updated().members.map(member => ({ ...member, bio: { ar: '', en: '' }, socialLinks: {
        facebook: '', instagram: '', linkedin: '', github: 'https://github.com/nadia-qadi', youtube: '',
      } })),
    };
    vi.stubGlobal('fetch', vi.fn(async () => response(profile)));
    const { wrapper } = setup();
    await flushPromises();
    expect(wrapper.find('.staff-bio').exists()).toBe(false);
    expect(wrapper.get('.staff-position').element.nextElementSibling).toBe(wrapper.get('.staff-social-links').element);
    expect(wrapper.get('.staff-social-link').attributes('href')).toBe('https://github.com/nadia-qadi');
  });

  it.each(['ar', 'en'])('renders staff in %s only when a CMS snapshot is provided', async locale => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const pinia = createPinia();
    const app = createSSRApp(StaffTeam).component('RouterLink', routerLink).use(pinia).use(languages(locale));
    const emptyHtml = await renderToString(app);
    expect(emptyHtml).not.toContain('staff-card-slot');
    expect(emptyHtml).not.toContain(locale === 'ar' ? seed.teamInfo.descriptionAr : seed.teamInfo.descriptionEn);
    useStaffStore(pinia).staffData = parseStaffData(updated());
    const publishedApp = createSSRApp(StaffTeam).component('RouterLink', routerLink).use(pinia).use(languages(locale));
    const html = await renderToString(publishedApp);
    const document = globalThis.document.createElement('div');
    document.innerHTML = html;
    const member = updated().members[0];
    expect(document.textContent).toContain(locale === 'ar' ? member.nameAr : member.nameEn);
    expect(document.textContent).toContain(locale === 'ar' ? member.bio.ar : member.bio.en);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refreshes from the public feed and switches all staff content without changing portrait URLs', async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response(updated()));
    vi.stubGlobal('fetch', fetch);
    vi.stubEnv('VITE_STAFF_API_BASE_URL', 'https://admin.rayanfm.net');
    const { wrapper, i18n } = setup();
    expect(wrapper.find('.staff-card').exists()).toBe(false);
    await nextTick();
    expect(wrapper.get('[role="status"]').text()).toBe('Loading team information');
    await flushPromises();
    expect(fetch).toHaveBeenCalledOnce();
    expect(fetch.mock.calls[0][0]).toBe('https://admin.rayanfm.net/api/staff');
    expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'GET', credentials: 'omit' });
    expect(wrapper.text()).toContain('Nadia Qadi');
    expect(wrapper.text()).toContain('Produces community programs.');
    expect(wrapper.find('img[alt="Nadia Qadi"]').attributes('src')).toBe(updated().members[0].image);
    expect(wrapper.text()).not.toContain(seed.members[0].nameEn);
    i18n.global.locale.value = 'ar';
    await nextTick();
    expect(wrapper.text()).toContain('نادية القاضي');
    expect(wrapper.text()).toContain('تنتج برامج عن المجتمع.');
    expect(wrapper.find('img[alt="نادية القاضي"]').attributes('src')).toBe(updated().members[0].image);
  });

  it.each(['network', 'invalid'])('shows no fabricated roster when the initial %s request fails', async failure => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (failure === 'network') throw new Error('offline');
      return response({ ...updated(), members: [{ id: 'incomplete' }] });
    }));
    const { wrapper, store } = setup();
    await flushPromises();
    expect(store.error).toBe('staff_unavailable');
    expect(store.staffData).toBeNull();
    expect(store.teamMembers).toEqual([]);
    expect(wrapper.find('.staff-card').exists()).toBe(false);
    expect(wrapper.find('.staff-description').exists()).toBe(false);
    expect(wrapper.find('.staff-empty').exists()).toBe(false);
    expect(wrapper.get('[role="status"]').text()).toBe('Team information is temporarily unavailable.');
  });

  it('keeps the last successful CMS roster if a later request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(updated())).mockRejectedValueOnce(new Error('offline')));
    const { store, wrapper } = setup();
    await flushPromises();
    await store.fetchStaffData();
    expect(store.error).toBe('staff_unavailable');
    expect(wrapper.text()).toContain('Nadia Qadi');
    expect(store.teamMembers).toHaveLength(1);
    expect(wrapper.get('[role="status"]').text()).toBe('Unable to refresh team information temporarily.');
  });

  it('aborts a slow feed after ten seconds without substituting a frontend roster', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
      signal = init?.signal;
      signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })));
    const { wrapper, store } = setup();
    expect(store.loading).toBe(true);
    expect(wrapper.find('.staff-card').exists()).toBe(false);
    await nextTick();
    expect(wrapper.get('[role="status"]').text()).toBe('Loading team information');
    await vi.advanceTimersByTimeAsync(10000);
    expect(signal?.aborted).toBe(true);
    expect(store.loading).toBe(false);
    expect(store.error).toBe('staff_unavailable');
    expect(store.staffData).toBeNull();
    expect(wrapper.find('.staff-card').exists()).toBe(false);
    expect(wrapper.get('[role="status"]').text()).toBe('Team information is temporarily unavailable.');
  });

  it('shows recognizable initials when a saved portrait cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(updated())));
    const { wrapper } = setup();
    await flushPromises();
    await wrapper.get('img[alt="Nadia Qadi"]').trigger('error');
    expect(wrapper.find('img[alt="Nadia Qadi"]').exists()).toBe(false);
    expect(wrapper.get('.staff-photo-fallback').text()).toBe('NQ');
    expect(wrapper.text()).toContain('Nadia Qadi');
  });

  it('publishes bilingual names and titles without requiring a photo or description', async () => {
    const profile = updated();
    profile.members[0].image = '';
    profile.members[0].bio = { en: '', ar: '' };
    expect(parseStaffData(profile).members[0]).toMatchObject({ image: '', bio: { en: '', ar: '' } });
    vi.stubGlobal('fetch', vi.fn(async () => response(profile)));
    const { wrapper, store, i18n } = setup();
    await flushPromises();
    expect(store.error).toBeNull();
    expect(wrapper.find('img').exists()).toBe(false);
    expect(wrapper.find('.staff-bio').exists()).toBe(false);
    expect(wrapper.get('.staff-photo-fallback').text()).toBe('NQ');
    expect(wrapper.text()).toContain('Nadia Qadi');
    expect(wrapper.text()).toContain('Editor');
    i18n.global.locale.value = 'ar';
    await nextTick();
    expect(wrapper.text()).toContain('نادية القاضي');
    expect(wrapper.text()).toContain('محررة');
    expect(wrapper.get('.staff-photo-fallback').text()).toBe('نا');
    expect(wrapper.find('.staff-bio').exists()).toBe(false);
  });

  it('accepts an empty published roster and renders its empty state in both languages', async () => {
    const empty = { ...updated(), members: [], metadata: { ...updated().metadata, totalMembers: 0 } };
    expect(parseStaffData(empty).members).toEqual([]);
    vi.stubGlobal('fetch', vi.fn(async () => response(empty)));
    const { wrapper, store, i18n } = setup();
    await flushPromises();
    expect(store.error).toBeNull();
    expect(store.teamMembers).toEqual([]);
    expect(wrapper.findAll('.card')).toHaveLength(0);
    expect(wrapper.get('.staff-empty').text()).toBe('No staff profiles are currently published.');
    for (const member of seed.members) expect(wrapper.text()).not.toContain(member.nameEn);
    i18n.global.locale.value = 'ar';
    await nextTick();
    expect(wrapper.get('.staff-empty').text()).toBe('لا توجد معلومات منشورة عن أعضاء الفريق حالياً.');
    for (const member of seed.members) expect(wrapper.text()).not.toContain(member.nameAr);
  });

  it('replaces deleted profiles on refresh and keeps the empty roster if a later request fails', async () => {
    const empty = { ...updated(), members: [], metadata: { ...updated().metadata, totalMembers: 0 } };
    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(response(updated()))
      .mockResolvedValueOnce(response(empty))
      .mockRejectedValueOnce(new Error('offline')));
    const { wrapper, store } = setup();
    await flushPromises();
    expect(wrapper.text()).toContain('Nadia Qadi');
    await store.fetchStaffData();
    expect(store.getMemberById('cms-staff-1')).toBeUndefined();
    expect(store.teamMembers).toEqual([]);
    await nextTick();
    expect(wrapper.text()).not.toContain('Nadia Qadi');
    await store.fetchStaffData();
    await nextTick();
    expect(store.error).toBe('staff_unavailable');
    expect(store.teamMembers).toEqual([]);
    expect(wrapper.findAll('.card')).toHaveLength(0);
    expect(wrapper.find('.staff-empty').exists()).toBe(false);
    expect(wrapper.get('[role="status"]').text()).toBe('Unable to refresh team information temporarily.');
    for (const member of seed.members) expect(wrapper.text()).not.toContain(member.nameEn);
  });

  it('validates public origins and leaves production credentials off the browser path', () => {
    expect(resolveStaffApiOrigin(undefined, false)).toBe(STAFF_CMS_ORIGIN);
    expect(resolveStaffApiOrigin('', true)).toBe('');
    expect(resolveStaffApiOrigin('https://cms.example.com/', false)).toBe('https://cms.example.com');
    expect(resolveStaffApiOrigin('http://127.0.0.1:8789/', true)).toBe('http://127.0.0.1:8789');
    for (const value of ['javascript:alert(1)', 'http://cms.example.com', 'https://user:secret@cms.example.com', 'https://cms.example.com/api/staff', 'https://cms.example.com?token=private']) {
      expect(resolveStaffApiOrigin(value, false)).toBeNull();
    }
    expect(staffImageUrl('https://admin.rayanfm.net/media/person.webp')).toBe('https://admin.rayanfm.net/media/person.webp');
    expect(staffImageUrl('images/staff/rama1.webp')).toBe('/images/staff/rama1.webp');
    expect(staffImageUrl('javascript:alert(1)')).toBe('');
  });

  it('rejects malformed or duplicate records before replacing the public roster', () => {
    const duplicate = updated();
    duplicate.members.push({ ...duplicate.members[0] });
    duplicate.metadata.totalMembers = 2;
    expect(() => parseStaffData(duplicate)).toThrow('invalid_staff_response');
    const unsafe = updated();
    unsafe.members[0].image = 'https://unexpected.example/track.png';
    expect(() => parseStaffData(unsafe)).toThrow('invalid_staff_response');
    expect(parseStaffData(seed).members).toHaveLength(5);
  });
});

describe('team emphasis while scrolling on touch screens', () => {
  it('moves emphasis between visible cards and keeps their full biographies readable', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(seed)));
    const { observers } = scrollEnvironment();
    const { wrapper } = setup();
    await flushPromises();
    const observer = observers.at(-1)!;
    const slots = wrapper.findAll('.staff-card-slot[data-member-id]');
    expect(observer.observe.mock.calls.map(([target]) => target)).toEqual(slots.map(slot => slot.element));

    observer.emit([[slots[0].element, true]]);
    await nextTick();
    expect(slots[0].get('.staff-card').classes()).toContain('is-scroll-active');
    expect(wrapper.findAll('.staff-card.is-scroll-active')).toHaveLength(1);

    observer.emit([[slots[1].element, true], [slots[0].element, false]]);
    await nextTick();
    expect(slots[0].get('.staff-card').classes()).not.toContain('is-scroll-active');
    expect(slots[1].get('.staff-card').classes()).toContain('is-scroll-active');
    expect(wrapper.findAll('.staff-card.is-scroll-active')).toHaveLength(1);
    expect(wrapper.findAll('.staff-bio').map(bio => bio.text())).toEqual(seed.members.map(member => member.bio.en));

    observer.emit([[slots[1].element, false]]);
    await nextTick();
    expect(wrapper.findAll('.staff-card.is-scroll-active')).toHaveLength(0);
  });

  it.each([
    { label: 'mouse input', touch: false, reducedMotion: false },
    { label: 'reduced motion', touch: true, reducedMotion: true },
  ])('leaves cards static for $label', async ({ touch, reducedMotion }) => {
    vi.stubGlobal('fetch', vi.fn(async () => response(seed)));
    const { observers } = scrollEnvironment(touch, reducedMotion);
    const { wrapper } = setup();
    await flushPromises();
    expect(observers).toHaveLength(0);
    expect(wrapper.findAll('.staff-card.is-scroll-active')).toHaveLength(0);
    expect(wrapper.findAll('.staff-card')).toHaveLength(seed.members.length);
  });

  it('clears emphasis when input or motion preferences change', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => response(seed)));
    const { observers, touchMedia, motionMedia } = scrollEnvironment();
    const { wrapper } = setup('en', parseStaffData(seed));
    await flushPromises();
    const firstObserver = observers.at(-1)!;
    firstObserver.emit([[wrapper.get('.staff-card-slot').element, true]]);
    await nextTick();
    expect(wrapper.findAll('.staff-card.is-scroll-active')).toHaveLength(1);

    touchMedia.setMatches(false);
    await nextTick();
    expect(firstObserver.disconnect).toHaveBeenCalled();
    expect(wrapper.findAll('.staff-card.is-scroll-active')).toHaveLength(0);

    touchMedia.setMatches(true);
    await nextTick();
    const nextObserver = observers.at(-1)!;
    expect(nextObserver).not.toBe(firstObserver);
    nextObserver.emit([[wrapper.get('.staff-card-slot').element, true]]);
    await nextTick();
    motionMedia.setMatches(true);
    await nextTick();
    expect(nextObserver.disconnect).toHaveBeenCalled();
    expect(wrapper.findAll('.staff-card.is-scroll-active')).toHaveLength(0);
  });

  it('observes replacement CMS profiles and releases observers and listeners on unmount', async () => {
    let deliver: ((value: Response) => void) | undefined;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { deliver = resolve; })));
    const { observers, touchMedia, motionMedia } = scrollEnvironment();
    const { wrapper } = setup('en', parseStaffData(seed));
    await flushPromises();
    const savedObserver = observers.at(-1)!;
    savedObserver.emit([[wrapper.get('.staff-card-slot').element, true]]);
    await nextTick();

    deliver!(response(updated()));
    await flushPromises();
    const cmsObserver = observers.at(-1)!;
    expect(savedObserver.disconnect).toHaveBeenCalled();
    expect(cmsObserver).not.toBe(savedObserver);
    expect(cmsObserver.observe.mock.calls.map(([target]) => target)).toEqual([
      wrapper.get('.staff-card-slot[data-member-id="cms-staff-1"]').element,
    ]);
    expect(wrapper.findAll('.staff-card.is-scroll-active')).toHaveLength(0);
    cmsObserver.emit([[wrapper.get('.staff-card-slot').element, true]]);
    await nextTick();
    expect(wrapper.get('.staff-card.is-scroll-active').text()).toContain('Nadia Qadi');

    wrappers.splice(wrappers.indexOf(wrapper), 1);
    wrapper.unmount();
    expect(cmsObserver.disconnect).toHaveBeenCalled();
    expect(touchMedia.removeEventListener).toHaveBeenCalledWith('change', touchMedia.addEventListener.mock.calls[0][1]);
    expect(motionMedia.removeEventListener).toHaveBeenCalledWith('change', motionMedia.addEventListener.mock.calls[0][1]);
  });
});
