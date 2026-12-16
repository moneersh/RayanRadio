import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { createPinia, setActivePinia } from 'pinia';
import { createI18n } from 'vue-i18n';
import { useProgramsStore } from '../../src/features/programs/stores/useProgramsStore';
import { activePrograms, pageSeo, setPublishedPrograms } from '../../src/seo/site';
import { parseProgramsDocument, programImageUrl } from '../../src/features/programs/services/programsApi';
import StationPrograms from '../../src/features/programs/components/StationPrograms.vue';
import en from '../../src/i18n/en.json';
import ar from '../../src/i18n/ar.json';

const program = (extra = {}) => ({ id: 'cms-program', slug: 'cms-program', title: 'برنامج من الإدارة', titleEn: 'CMS Program',
  description: 'وصف من لوحة الإدارة', descriptionEn: 'Description from the CMS', host: 'مقدم البرنامج', hostEn: 'CMS presenter',
  schedule: 'كل أربعاء مساءً', scheduleEn: 'Every Wednesday evening', category: 'heritage', image: '/media/program.webp',
  isActive: true, tags: ['ثقافة'], tagsEn: [], sortOrder: 0, ...extra });
const copy = { title: 'برامج الإذاعة', titleEn: 'Station programs', description: 'المقدمة المنشورة', descriptionEn: 'Published introduction', note: 'ملاحظة منشورة', noteEn: 'Published note', revision: 1 };
const document = (programs = [program()], page = copy) => ({ programs, page });
const reply = (data: unknown, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data }) as Response;
const wrappers: VueWrapper[] = [];

beforeEach(() => {
  vi.stubEnv('VITE_STAFF_API_BASE_URL', 'https://admin.rayanfm.net');
  setActivePinia(createPinia());
  setPublishedPrograms([]);
});
afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  setPublishedPrograms([]);
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('CMS station programs', () => {
  it('renders rich page copy but keeps linked program summaries free of Markdown and nested links', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(reply(document([
      program({ descriptionEn: '## Stories\n\n**Heritage** and [the station](https://rayanfm.net/).' }),
    ], { ...copy, descriptionEn: '**Explore our programs**', noteEn: '[Station news](https://rayanfm.net/news/)' }))));
    const wrapper = mount(StationPrograms, { props: { pageHeader: true, hasPageHero: true }, global: {
      plugins: [createPinia(), createI18n({ legacy: false, locale: 'en', messages: { ar, en } })],
      stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } },
    } });
    wrappers.push(wrapper); await flushPromises();
    expect(wrapper.get('.station-programs-description strong').text()).toBe('Explore our programs');
    expect(wrapper.get('#station-programs-title').element.tagName).toBe('H2');
    expect(wrapper.find('h1').exists()).toBe(false);
    expect(wrapper.get('.station-programs-note a').attributes('href')).toBe('https://rayanfm.net/news/');
    const card = wrapper.get('.station-program-link');
    expect(card.get('.program-description').text()).toContain('Heritage and the station');
    expect(card.get('.program-description').text()).not.toMatch(/##|\*\*|\]\(/);
    expect(card.find('a').exists()).toBe(false);
  });

  it('starts without bundled programs and requests only the public CMS feed without credentials', async () => {
    const fetchMock = vi.fn().mockResolvedValue(reply(document()));
    vi.stubGlobal('fetch', fetchMock);
    const store = useProgramsStore();
    expect(store.programs).toEqual([]);
    expect(store.page).toBeNull();
    expect(activePrograms).toHaveLength(0);
    await store.fetchPrograms();
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0][0]).toBe('https://admin.rayanfm.net/api/station-programs');
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ credentials: 'omit', cache: 'no-store', method: 'GET' });
    expect(store.programs[0].title).toBe(program().title);
    expect(pageSeo('/programs/cms-program', 'ar').title).toContain(program().title);
  });

  it('filters hidden programs and replaces deleted programs with a successful empty feed including SEO state', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply(document([
      program(), program({ id: 'hidden', slug: 'hidden', isActive: false }),
    ]))).mockResolvedValueOnce(reply(document([]))));
    const store = useProgramsStore();
    await store.fetchPrograms();
    expect(store.programs.map(item => item.id)).toEqual(['cms-program']);
    expect(activePrograms.map(item => item.id)).toEqual(['cms-program']);
    await store.fetchPrograms();
    expect(store.programs).toEqual([]);
    expect(activePrograms).toHaveLength(0);
    expect(pageSeo('/programs/cms-program', 'ar').noindex).toBe(true);
  });

  it('keeps the last validated CMS result after a failed refresh and never restores deleted records', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValueOnce(reply(document()))
      .mockResolvedValueOnce(reply(document([]))).mockRejectedValueOnce(new Error('offline')));
    const store = useProgramsStore();
    await store.fetchPrograms();
    await store.fetchPrograms();
    await store.fetchPrograms();
    expect(store.programs).toEqual([]);
    expect(store.error).toBe('programs_unavailable');
    expect(activePrograms).toHaveLength(0);
  });

  it('rejects incomplete feeds without partially replacing published content and supports retry', async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(document()))
      .mockResolvedValueOnce(reply({ programs: [program({ title: 'لا ينبغي نشره' })] }))
      .mockResolvedValueOnce(reply(document([program({ title: 'النسخة الأحدث' })])));
    vi.stubGlobal('fetch', fetchMock);
    const store = useProgramsStore();
    await store.fetchPrograms();
    await store.fetchPrograms();
    expect(store.programs[0].title).toBe(program().title);
    expect(store.error).toBe('programs_unavailable');
    await store.fetchPrograms();
    expect(store.programs[0].title).toBe('النسخة الأحدث');
    expect(store.error).toBeNull();
  });

  it.each(['ar', 'en'])('reflects CMS names, headings, tags, ordering and link edits in the directory (%s)', async locale => {
    const fetchMock = vi.fn().mockResolvedValueOnce(reply(document())).mockResolvedValueOnce(reply(document([
      program({ title: 'اسم جديد', titleEn: 'New title', slug: 'new-program', image: '/media/updated-program.webp', tags: ['تراث جديد'], tagsEn: ['New heritage'], sortOrder: 2 }),
      program({ id: 'first', slug: 'first', title: 'أولاً', titleEn: 'First', sortOrder: 1 }),
    ], { ...copy, title: 'عنوان جديد', titleEn: 'New heading', description: 'مقدمة جديدة', descriptionEn: 'New introduction', note: '', noteEn: '', revision: 2 })));
    vi.stubGlobal('fetch', fetchMock);
    const wrapper = mount(StationPrograms, { global: {
      plugins: [createPinia(), createI18n({ legacy: false, locale, messages: { ar, en } })],
      stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } },
    } });
    wrappers.push(wrapper);
    await flushPromises();
    expect(wrapper.text()).toContain('#ثقافة');
    const card = wrapper.get('.station-program-link');
    expect(card.get('img').attributes('src')).toBe('https://admin.rayanfm.net/media/program.webp');
    expect(card.get('img').attributes('alt')).toBe(locale === 'ar' ? program().title : program().titleEn);
    expect(card.get('.program-description').text()).toBe(locale === 'ar' ? program().description : program().descriptionEn);
    expect(card.get('.program-host').text()).toContain(locale === 'ar' ? program().host : program().hostEn);
    expect(card.get('.program-schedule').text()).toContain(locale === 'ar' ? program().schedule : program().scheduleEn);
    await useProgramsStore().fetchPrograms();
    await flushPromises();
    expect(wrapper.get('h2').text()).toBe(locale === 'ar' ? 'عنوان جديد' : 'New heading');
    expect(wrapper.get('.station-programs-description').text()).toBe(locale === 'ar' ? 'مقدمة جديدة' : 'New introduction');
    expect(wrapper.findAll('h3').map(heading => heading.text())).toEqual(locale === 'ar' ? ['أولاً', 'اسم جديد'] : ['First', 'New title']);
    expect(wrapper.findAll('.station-program-link')[1].attributes('href')).toBe(`${locale === 'en' ? '/en' : ''}/programs/new-program/`);
    expect(wrapper.text()).toContain(locale === 'ar' ? '#تراث_جديد' : '#New_heritage');
    expect(wrapper.findAll('.station-program-link')[1].get('img').attributes('src')).toBe('https://admin.rayanfm.net/media/updated-program.webp');
    expect(wrapper.find('.station-programs-note').exists()).toBe(false);
    expect(wrapper.text()).not.toContain(locale === 'ar' ? program().title : program().titleEn);
  });

  it('shows a load failure with a working retry instead of fabricated content', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValueOnce(new Error('offline')).mockResolvedValueOnce(reply(document())));
    const wrapper = mount(StationPrograms, { global: {
      plugins: [createPinia(), createI18n({ legacy: false, locale: 'ar', messages: { ar, en } })],
      stubs: { RouterLink: { props: ['to'], template: '<a :href="to"><slot /></a>' } },
    } });
    wrappers.push(wrapper);
    await flushPromises();
    expect(wrapper.findAll('.station-program-link')).toHaveLength(0);
    expect(wrapper.get('[role="alert"]').text()).toContain('تعذر تحميل البرامج');
    await wrapper.get('[role="alert"] button').trigger('click');
    await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.get('h3').text()).toBe(program().title);
  });

  it('validates complete documents and preserves supported uploaded artwork origins', () => {
    expect(() => parseProgramsDocument(document([program(), program()]))).toThrow();
    expect(() => parseProgramsDocument(document([program({ slug: '../bad' })]))).toThrow();
    expect(programImageUrl('/media/program.webp')).toBe('https://admin.rayanfm.net/media/program.webp');
    expect(programImageUrl('https://rayanfm.net/images/programs/program.webp')).toBe('https://rayanfm.net/images/programs/program.webp');
    expect(programImageUrl('javascript:alert(1)')).toBe('');
  });
});
