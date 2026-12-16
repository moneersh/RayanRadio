import { afterEach, describe, expect, it, vi } from 'vitest';
import { mount, flushPromises, type VueWrapper } from '@vue/test-utils';
import { createPinia } from 'pinia';
import { createHead } from '@unhead/vue';
import { createI18n } from 'vue-i18n';
import { createMemoryHistory, createRouter } from 'vue-router';
import Team from '../../src/pages/team/main.vue';
import { useStaffStore } from '../../src/features/staff/stores/useStaffStore';
import { setPublishedStaff } from '../../src/seo/site';
import type { StaffData } from '../../src/features/staff/types/staff';
import ar from '../../src/i18n/ar.json';
import en from '../../src/i18n/en.json';

const data = (): StaffData => ({
  teamInfo: { titleAr: 'عنوان سابق', titleEn: 'Legacy CMS heading', descriptionAr: 'وصف سابق', descriptionEn: 'Legacy CMS introduction' },
  members: [{ id: 'editor-1', profileSlug: 'nadia_qadi', nameAr: 'نادية القاضي', nameEn: 'Nadia Qadi', positionAr: 'محررة', positionEn: 'Editor', image: '',
    bio: { ar: '## الخبرة\n\n**إعداد البرامج**', en: '## Experience\n\n**Program production**' },
    socialLinks: { facebook: '', instagram: '', linkedin: '', github: '', youtube: 'https://www.youtube.com/playlist?list=PLpublicEpisodes' },
  }, { id: 'hidden-member', profileSlug: 'hidden_member', nameAr: 'عضو غير منشور', nameEn: 'Unpublished member', positionAr: 'مقدم', positionEn: 'Presenter', image: '', bio: { ar: '', en: '' }, active: false }],
  departments: [], metadata: { totalMembers: 2, departments: 0, lastUpdated: '2026-12-13T12:00:00Z', version: '2.0.0' },
});
const response = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } });
const wrappers: VueWrapper[] = [];
async function setup(locale = 'en') {
  const router = createRouter({ history: createMemoryHistory(), routes: [
    { path: '/about/', alias: '/en/about/', name: 'about', component: { template: '<div>About</div>' } },
    { path: '/team/', alias: '/en/team/', name: 'team', component: Team },
    { path: '/team/:id/', alias: '/en/team/:id/', name: 'staff-profile', component: { template: '<div>Profile</div>' } },
  ] });
  await router.push(`${locale === 'en' ? '/en' : ''}/team/`); await router.isReady();
  const pinia = createPinia(), head = createHead();
  const wrapper = mount(Team, { global: { plugins: [pinia, head, router, createI18n({ legacy: false, locale, messages: { ar, en } })] } });
  wrappers.push(wrapper);
  return { wrapper, head, store: useStaffStore(pinia) };
}
afterEach(() => { wrappers.splice(0).forEach(wrapper => wrapper.unmount()); vi.unstubAllGlobals(); setPublishedStaff([]); });

describe('dedicated team directory', () => {
  it.each(['ar', 'en'])('shows the requested heading and intro with all active CMS profiles and a correct heading outline (%s)', async locale => {
    vi.stubGlobal('fetch', vi.fn(async () => response(data())));
    const { wrapper, head } = await setup(locale); await flushPromises();
    const messages = locale === 'ar' ? ar : en;
    expect(wrapper.findAll('h1')).toHaveLength(1);
    expect(wrapper.get('h1').text()).toBe(messages.about.meetOurTeam);
    expect(wrapper.get('.staff-description').text()).toBe(messages.about.sections.teamPreview);
    expect(wrapper.findAll('.staff-card')).toHaveLength(1);
    expect(wrapper.get('.staff-page-back').attributes('href')).toBe(`${locale === 'en' ? '/en' : ''}/about/`);
    expect(wrapper.get('.staff-intro').find('.staff-page-back').exists()).toBe(false);
    expect(wrapper.get('.staff-name').element.tagName).toBe('H2');
    expect(wrapper.get('.staff-bio h3').text()).toBe(locale === 'ar' ? 'الخبرة' : 'Experience');
    expect(wrapper.get('.staff-name a').attributes('href')).toBe(`${locale === 'en' ? '/en' : ''}/team/nadia_qadi/`);
    expect(wrapper.get('[data-platform="youtube"]').attributes('href')).toContain('PLpublicEpisodes');
    expect(wrapper.text()).not.toContain('Unpublished member');
    expect(wrapper.text()).not.toContain('Legacy CMS heading');
    const tags = await head.resolveTags();
    expect(tags.find(tag => tag.tag === 'link' && tag.props.rel === 'canonical')?.props.href).toBe(`https://rayanfm.net${locale === 'en' ? '/en' : ''}/team/`);
  });

  it('keeps the directory heading while loading and shows a genuine empty published roster', async () => {
    let receive!: (value: Response) => void;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(resolve => { receive = resolve; })));
    const { wrapper } = await setup();
    expect(wrapper.get('h1').text()).toBe(en.about.meetOurTeam);
    expect(wrapper.get('[role="status"]').text()).toContain('Loading team information');
    const empty = data(); empty.members = []; empty.metadata.totalMembers = 0;
    receive(response(empty)); await flushPromises();
    expect(wrapper.findAll('.staff-card')).toHaveLength(0);
    expect(wrapper.get('.staff-empty').text()).toBe('No staff profiles are currently published.');
    expect(wrapper.findAll('h1')).toHaveLength(1);
  });

  it('allows retrying an unavailable CMS feed and updates the visible directory after a saved archive', async () => {
    const inactive = data(); inactive.members[0].active = false;
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(response(data())).mockResolvedValueOnce(response(inactive)));
    const { wrapper, store } = await setup(); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('temporarily unavailable');
    expect(wrapper.find('.staff-empty').exists()).toBe(false);
    await wrapper.get('[role="alert"] button').trigger('click'); await flushPromises();
    expect(wrapper.findAll('.staff-card')).toHaveLength(1);
    await store.fetchStaffData(); await flushPromises();
    expect(wrapper.findAll('.staff-card')).toHaveLength(0);
    expect(wrapper.find('.staff-empty').exists()).toBe(true);
  });
});
