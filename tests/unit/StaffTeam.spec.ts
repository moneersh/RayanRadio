import { afterEach, describe, expect, it, vi } from 'vitest';
import { createSSRApp, nextTick } from 'vue';
import { renderToString } from '@vue/server-renderer';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import StaffTeam from '../../src/components/about/StaffTeam.vue';
import { useStaffStore } from '../../src/store/useStaffStore';
import { parseStaffData, resolveStaffApiOrigin, staffImageUrl, STAFF_CMS_ORIGIN } from '../../src/utils/staffApi';
import seed from '../../src/data/staff.json';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

const wrappers: VueWrapper[] = [];
const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value));
const languages = (locale = 'en') => createI18n({ legacy: false, locale, messages: { ar, en } });
const response = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const updated = () => ({
  ...clone(seed),
  members: [{
    id: 'cms-staff-1', nameAr: 'نادية القاضي', nameEn: 'Nadia Qadi',
    positionAr: 'محررة', positionEn: 'Editor',
    image: 'https://admin.rayanfm.net/media/12345678-abcd-1234-abcd-123456789abc.webp',
    bio: { ar: 'تنتج برامج عن المجتمع.', en: 'Produces community programs.' },
    sortOrder: 2, revision: 3,
  }],
  departments: [],
  metadata: { totalMembers: 1, departments: 0, lastUpdated: '2026-11-20T12:00:00Z', version: '2.0.0' },
});
const setup = (locale = 'en') => {
  const pinia = createPinia();
  const i18n = languages(locale);
  const wrapper = mount(StaffTeam, { global: { plugins: [pinia, i18n] } });
  wrappers.push(wrapper);
  return { wrapper, store: useStaffStore(pinia), i18n };
};

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

describe('public CMS staff content', () => {
  it.each(['ar', 'en'])('renders the existing roster in %s without JavaScript or a CMS request', async locale => {
    const fetch = vi.fn();
    vi.stubGlobal('fetch', fetch);
    const app = createSSRApp(StaffTeam).use(createPinia()).use(languages(locale));
    const html = await renderToString(app);
    const document = globalThis.document.createElement('div');
    document.innerHTML = html;
    for (const member of seed.members) {
      expect(document.textContent).toContain(locale === 'ar' ? member.nameAr : member.nameEn);
      expect(document.textContent).toContain(locale === 'ar' ? member.bio.ar : member.bio.en);
    }
    expect(fetch).not.toHaveBeenCalled();
  });

  it('refreshes from the public feed and switches all staff content without changing portrait URLs', async () => {
    const fetch = vi.fn(async (_input: RequestInfo | URL, _init?: RequestInit) => response(updated()));
    vi.stubGlobal('fetch', fetch);
    vi.stubEnv('VITE_STAFF_API_BASE_URL', 'https://admin.rayanfm.net');
    const { wrapper, i18n } = setup();
    expect(wrapper.text()).toContain(seed.members[0].nameEn);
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

  it.each(['network', 'invalid'])('keeps the saved roster when a %s refresh fails', async failure => {
    vi.stubGlobal('fetch', vi.fn(async () => {
      if (failure === 'network') throw new Error('offline');
      return response({ ...updated(), members: [{ id: 'incomplete' }] });
    }));
    const { wrapper, store } = setup();
    await flushPromises();
    expect(store.error).toBe('staff_unavailable');
    expect(store.teamMembers).toHaveLength(seed.members.length);
    expect(wrapper.text()).toContain(seed.members[0].nameEn);
    expect(wrapper.get('[role="status"]').text()).toContain('Showing saved team information');
  });

  it('keeps the last successful CMS roster if a later request fails', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(response(updated())).mockRejectedValueOnce(new Error('offline')));
    const { store, wrapper } = setup();
    await flushPromises();
    await store.fetchStaffData();
    expect(store.error).toBe('staff_unavailable');
    expect(wrapper.text()).toContain('Nadia Qadi');
    expect(store.teamMembers).toHaveLength(1);
  });

  it('aborts a slow feed after ten seconds and continues showing the saved team', async () => {
    vi.useFakeTimers();
    let signal: AbortSignal | null | undefined;
    vi.stubGlobal('fetch', vi.fn((_input: RequestInfo | URL, init?: RequestInit) => new Promise((_resolve, reject) => {
      signal = init?.signal;
      signal?.addEventListener('abort', () => reject(new Error('aborted')), { once: true });
    })));
    const { wrapper, store } = setup();
    expect(store.loading).toBe(true);
    await vi.advanceTimersByTimeAsync(10000);
    expect(signal?.aborted).toBe(true);
    expect(store.loading).toBe(false);
    expect(store.error).toBe('staff_unavailable');
    expect(wrapper.text()).toContain(seed.members[0].nameEn);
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
    expect(wrapper.find('.staff-empty').exists()).toBe(true);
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
