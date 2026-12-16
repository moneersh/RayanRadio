import { afterEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createHead } from '@unhead/vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import StaffProfile from '../../src/pages/team/StaffProfile.vue';
import { useStaffStore } from '../../src/features/staff/stores/useStaffStore';
import { parseStaffData } from '../../src/features/staff/services/staffApi';
import { setPublishedStaff } from '../../src/seo/site';
import type { StaffData } from '../../src/features/staff/types/staff';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

const feed = (): StaffData => ({
  teamInfo: { titleAr: 'الفريق', titleEn: 'Team', descriptionAr: '', descriptionEn: '' },
  members: [{ id: 'CMS-Editor-1', profileSlug: 'nadia_qadi', profileAliases: ['nadia_legacy'], nameAr: 'نادية القاضي', nameEn: 'Nadia Qadi',
    positionAr: 'محررة', positionEn: 'Editor', image: 'https://admin.rayanfm.net/media/editor.webp',
    bio: { ar: '## الخبرة\n\n**إعداد البرامج**', en: '## Experience\n\n**Program production** and [our station](https://rayanfm.net/).\n\n<script>alert(1)</script>' },
    speciality: 'technical-management', experience: '10+ years', programs: ['InternalLegacyProgramCode'],
    socialLinks: { facebook: '', instagram: 'https://www.instagram.com/nadia.qadi/', linkedin: '', github: '', youtube: 'https://www.youtube.com/playlist?list=PLrayanepisodes' },
    active: true,
  }], departments: [],
  metadata: { totalMembers: 1, departments: 0, lastUpdated: '2026-12-13T12:00:00Z', version: '2.0.0' },
});
const reply = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const wrappers: VueWrapper[] = [];
async function setup(locale = 'en', id = 'nadia_qadi', snapshot?: StaffData, suffix = '') {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/team/:id/', alias: '/en/team/:id/', name: 'staff-profile', component: StaffProfile },
    { path: '/:pathMatch(.*)*', component: { template: '<div>Other page</div>' } },
  ] });
  await router.push(`${locale === 'en' ? '/en' : ''}/team/${encodeURIComponent(id)}/${suffix}`);
  await router.isReady();
  const pinia = createPinia(), store = useStaffStore(pinia), head = createHead();
  if (snapshot) { store.staffData = snapshot; setPublishedStaff(snapshot.members); }
  const app = createI18n({ legacy: false, locale, messages: { ar, en } });
  const wrapper = mount(StaffProfile, { global: { plugins: [pinia, head, app, router] } });
  wrappers.push(wrapper);
  return { wrapper, store, head, router, pinia, app };
}
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.unstubAllGlobals(); setPublishedStaff([]); });

describe('published staff profiles', () => {
  it.each(['CMS-Editor-1', 'nadia_legacy'])('resolves a legacy profile address after fetching the roster and replaces it with the name URL (%s)', async identifier => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(feed())));
    const { wrapper, router } = await setup('en', identifier, undefined, '?source=shared#biography');
    await flushPromises();
    expect(wrapper.get('h1').text()).toBe('Nadia Qadi');
    expect(router.currentRoute.value.fullPath).toBe('/en/team/nadia_qadi/?source=shared#biography');
  });

  it.each(['ar', 'en'])('renders a direct CMS profile with localized content, safe rich biography and only populated social links (%s)', async locale => {
    vi.stubGlobal('fetch', vi.fn(async () => reply(feed())));
    const { wrapper, head } = await setup(locale);
    await flushPromises();
    const member = feed().members[0];
    expect(wrapper.findAll('h1')).toHaveLength(1);
    expect(wrapper.get('h1').text()).toBe(locale === 'ar' ? member.nameAr : member.nameEn);
    expect(wrapper.get('.staff-profile-position').text()).toBe(locale === 'ar' ? member.positionAr : member.positionEn);
    expect(wrapper.get('.staff-profile-photo').attributes('src')).toBe(member.image);
    expect(wrapper.get('.staff-profile-bio h3').text()).toBe(locale === 'ar' ? 'الخبرة' : 'Experience');
    expect(wrapper.find('.staff-profile-bio script').exists()).toBe(false);
    expect(wrapper.get('.staff-profile-bio strong').text()).toBe(locale === 'ar' ? 'إعداد البرامج' : 'Program production');
    expect(wrapper.findAll('.staff-social-link').map(link => link.attributes('data-platform'))).toEqual(['instagram', 'youtube']);
    expect(wrapper.get('[data-platform="youtube"]').attributes('href')).toBe(member.socialLinks!.youtube);
    expect(wrapper.find('iframe').exists()).toBe(false);
    expect(wrapper.get('.staff-profile-back').attributes('href')).toBe(`${locale === 'en' ? '/en' : ''}/team/`);
    expect(wrapper.find('.staff-profile-facts').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('technical-management');
    expect(wrapper.text()).not.toContain('10+ years');
    expect(wrapper.text()).not.toContain('InternalLegacyProgramCode');
    const tags = await head.resolveTags();
    expect(tags.find(tag => tag.tag === 'link' && tag.props.rel === 'canonical')?.props.href).toBe(`https://rayanfm.net${locale === 'en' ? '/en' : ''}/team/nadia_qadi/`);
    expect(tags.find(tag => tag.tag === 'meta' && tag.props.name === 'robots')?.props.content).not.toContain('noindex');
  });

  it('does not invent a photo, biography or social area for a minimal published profile', async () => {
    const data = feed();
    data.members[0] = { ...data.members[0], image: '', bio: { ar: '', en: '' }, socialLinks: undefined, speciality: '', experience: '', programs: [] };
    vi.stubGlobal('fetch', vi.fn(async () => reply(data)));
    const { wrapper } = await setup();
    await flushPromises();
    expect(wrapper.find('.staff-profile-photo').exists()).toBe(false);
    expect(wrapper.get('.staff-profile-initials').text()).toBe('NQ');
    expect(wrapper.find('.staff-profile-biography').exists()).toBe(false);
    expect(wrapper.find('.staff-profile-social').exists()).toBe(false);
    expect(wrapper.find('.staff-profile-facts').exists()).toBe(false);
  });

  it.each(['missing', 'CMS-Editor-1'])('marks an unknown or inactive profile unavailable rather than displaying its published-looking fields (%s)', async id => {
    const data = feed(); data.members[0].active = false;
    vi.stubGlobal('fetch', vi.fn(async () => reply(data)));
    const { wrapper, head } = await setup('en', id);
    await flushPromises();
    expect(wrapper.find('.not-found-page').exists()).toBe(true);
    expect(wrapper.find('.staff-profile-name').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('Nadia Qadi');
    const tags = await head.resolveTags();
    expect(tags.find(tag => tag.tag === 'meta' && tag.props.name === 'robots')?.props.content).toContain('noindex');
  });

  it('shows loading, then a retryable feed failure, without presenting a false 404', async () => {
    let rejectFeed!: (reason: unknown) => void;
    vi.stubGlobal('fetch', vi.fn().mockImplementationOnce(() => new Promise((_resolve, reject) => { rejectFeed = reject; })).mockResolvedValueOnce(reply(feed())));
    const { wrapper } = await setup();
    expect(wrapper.get('[role="status"]').text()).toContain('Loading team information');
    expect(wrapper.find('.not-found-page').exists()).toBe(false);
    rejectFeed(new Error('offline'));
    await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('temporarily unavailable');
    expect(wrapper.find('.not-found-page').exists()).toBe(false);
    await wrapper.get('[role="alert"] button').trigger('click');
    await flushPromises();
    expect(wrapper.get('.staff-profile-name').text()).toBe('Nadia Qadi');
  });

  it('renders a supplied public prerender snapshot before the browser refresh begins', async () => {
    const snapshot = parseStaffData(feed());
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})));
    const { wrapper } = await setup('en', 'nadia_qadi', snapshot);
    expect(wrapper.get('.staff-profile-name').text()).toBe('Nadia Qadi');
    expect(wrapper.find('.staff-profile-state').exists()).toBe(false);
  });

  it('refreshes an edited profile and removes it immediately after a later deactivation', async () => {
    const edited = feed(); edited.members[0].positionEn = 'Senior editor';
    const inactive = feed(); inactive.members[0].active = false;
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply(feed())).mockResolvedValueOnce(reply(edited)).mockResolvedValueOnce(reply(inactive)));
    const { wrapper, store } = await setup();
    await flushPromises();
    await store.fetchStaffData(); await flushPromises();
    expect(wrapper.get('.staff-profile-position').text()).toBe('Senior editor');
    await store.fetchStaffData(); await flushPromises();
    expect(wrapper.find('.not-found-page').exists()).toBe(true);
    expect(wrapper.find('.staff-profile-name').exists()).toBe(false);
  });
});
