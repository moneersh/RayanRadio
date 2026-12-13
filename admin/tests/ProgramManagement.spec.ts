import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import ProgramManagement from '../src/ProgramManagement.vue';
import MarkdownEditor from '../src/components/MarkdownEditor.vue';
import { emptyProgram, type ManagedProgram, type ProgramsPage } from '../src/programs';
import { optimizePhoto } from '../src/photo';

vi.mock('../src/photo', () => ({ optimizePhoto: vi.fn(async file => file) }));
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const makeProgram = (): ManagedProgram => ({ ...emptyProgram(), id: '4', revision: 3, title: 'نباهم', slug: 'nabahm', description: 'قصائد تربط الماضي بالحاضر', host: 'حازم النجم', schedule: 'كل أربعاء مساءً', isActive: true, category: 'heritage', categoryLabel: 'تراث', image: 'images/programs/Nabahm.webp', tags: ['تراث'] });
const makePage = (): ProgramsPage => ({ title: 'اكتشف برامج إذاعة الريان', titleEn: '', description: 'أصوات الإذاعة وبرامجها', descriptionEn: '', note: 'مواعيد بث البرامج', noteEn: '', revision: 2 });
const playlist = { id: 'PLabcdefghijklmno', title: 'نباهم — جميع الحلقات', videoCount: 34 };

describe('English program management with Arabic content', () => {
  let view: VueWrapper | undefined;
  let programs: ManagedProgram[];
  let page: ProgramsPage;
  let sessionStatus: number;
  let mutationStatus: number;
  let playlistStatus: number;
  let mutations: { path: string; method: string; body: Record<string, unknown>; headers: HeadersInit | undefined }[];
  beforeEach(() => {
    programs = [makeProgram(), { ...makeProgram(), id: '5', slug: 'dahab', title: 'ذهب عتيق', sortOrder: 1 }];
    page = makePage(); sessionStatus = 200; mutationStatus = 200; playlistStatus = 200; mutations = [];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.stubGlobal('fetch', vi.fn(async (path: string, options: RequestInit = {}) => {
      if (path === '/api/admin/session') return sessionStatus === 200 ? json({ email: 'rayanfm90.2@gmail.com', csrfToken: 'test-csrf' }) : json({ error: 'unauthorized' }, sessionStatus);
      if (path === '/api/admin/program-playlists') return playlistStatus === 200 ? json({ playlists: [playlist] }) : json({ error: 'unavailable' }, playlistStatus);
      if (path === '/api/admin/media') return json({ image: '/media/program-photo.webp' }, 201);
      if (!options.method) return json({ programs, page });
      const body = JSON.parse(String(options.body || '{}')) as Record<string, unknown>;
      mutations.push({ path, method: options.method, body, headers: options.headers });
      if (mutationStatus !== 200) return json({ error: mutationStatus === 409 ? 'revision_conflict' : 'unauthorized' }, mutationStatus);
      if (path === '/api/admin/programs-page') { page = { ...page, ...body, revision: page.revision + 1 } as ProgramsPage; return json({ page }); }
      if (options.method === 'DELETE') { programs = programs.filter(program => !path.endsWith(`/${program.id}`)); return json({ ok: true }); }
      const current = programs.find(program => path.endsWith(`/${program.id}`));
      const program = { ...emptyProgram(), ...body, id: current?.id || 'new-program', revision: (current?.revision || 0) + 1 } as ManagedProgram;
      programs = [...programs.filter(item => item.id !== program.id), program];
      return json({ program });
    }));
  });
  afterEach(() => { view?.unmount(); view = undefined; vi.unstubAllGlobals(); vi.restoreAllMocks(); });
  async function open() { view = mount(ProgramManagement); await flushPromises(); return view; }

  it.each([401, 403])('does not expose editing or request program content for a rejected session (%s)', async status => {
    sessionStatus = status;
    const wrapper = await open();
    expect(wrapper.find('#program-title').exists()).toBe(false);
    expect(wrapper.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('saves Arabic content, visibility, order and the selected YouTube playlist using the current revision and CSRF', async () => {
    const wrapper = await open();
    expect(wrapper.get('.program-manager').attributes()).toMatchObject({ dir: 'ltr', lang: 'en' });
    expect(wrapper.get('h1').text()).toBe('Program management');
    expect(wrapper.get('#program-title').attributes()).toMatchObject({ dir: 'rtl', lang: 'ar' });
    expect(wrapper.get('#program-description').attributes()).toMatchObject({ dir: 'rtl', lang: 'ar' });
    expect(wrapper.get('#program-playlist-select').text()).toContain(playlist.title);
    await wrapper.get('#program-title').setValue('نباهم — الاسم الجديد');
    await wrapper.get('#program-description').setValue('وصف عربي جديد للبرنامج');
    await wrapper.get('#program-schedule').setValue('كل جمعة الساعة السادسة');
    await wrapper.get('#program-category-label').setValue('شعر نبطي');
    await wrapper.get('#program-tags').setValue('#شعر نبطي، تراث، تراث');
    await wrapper.get('#program-playlist-select').setValue(playlist.id);
    await wrapper.get('#program-sort').setValue(7);
    await wrapper.get('#program-active').setValue(false);
    await wrapper.get('.program-editor').trigger('submit'); await flushPromises();
    expect(mutations).toHaveLength(1);
    expect(mutations[0]).toMatchObject({ path: '/api/admin/programs/4', method: 'PUT', headers: { 'X-CSRF-Token': 'test-csrf' }, body: { title: 'نباهم — الاسم الجديد', description: 'وصف عربي جديد للبرنامج', schedule: 'كل جمعة الساعة السادسة', categoryLabel: 'شعر نبطي', tags: ['شعر نبطي', 'تراث'], playlistId: playlist.id, sortOrder: 7, isActive: false, revision: 3 } });
    expect(mutations[0].body).not.toHaveProperty('id');
    expect(wrapper.text()).toContain('Program saved. It is hidden from the website.');
  });

  it('previews program Markdown and line-specific suggestions without changing the saved source', async () => {
    const wrapper = await open();
    const body = '## تفاصيل البرنامج\n\n**حوار ثقافي**\n\n- قصائد\n- لقاءات';
    await wrapper.get('#program-description').setValue(body);
    const editor = wrapper.findAllComponents(MarkdownEditor).find(component => component.props('id') === 'program-description')!;
    await editor.findAll('button').find(button => button.text() === 'Preview content')!.trigger('click');
    expect(editor.findAll('h3').some(heading => heading.text() === 'تفاصيل البرنامج')).toBe(true);
    expect(editor.findAll('strong').some(text => text.text() === 'حوار ثقافي')).toBe(true);
    expect(editor.findAll('li').map(item => item.text())).toContain('قصائد');
    expect(mutations).toHaveLength(0);
    await wrapper.get('#program-description').setValue('##Heading needs a space');
    await editor.findAll('button').find(button => button.text() === 'Check formatting')!.trigger('click');
    expect(editor.text()).toContain('Line 1');
    await wrapper.get('.program-editor').trigger('submit'); await flushPromises();
    expect(mutations[0].body.description).toBe('##Heading needs a space');
    expect(wrapper.get('#program-description').element).toHaveProperty('value', '##Heading needs a space');
  });

  it('creates a new program and normalizes a manually entered playlist URL even when playlist discovery is unavailable', async () => {
    playlistStatus = 503;
    const wrapper = await open();
    expect(wrapper.text()).toContain('You can paste a playlist URL below.');
    await wrapper.findAll('button').find(button => button.text() === 'Add program')!.trigger('click');
    await wrapper.get('#program-title').setValue('برنامج جديد');
    await wrapper.get('#program-slug').setValue('new-show');
    await wrapper.get('#program-playlist').setValue(`https://www.youtube.com/playlist?list=${playlist.id}`);
    await wrapper.get('.program-editor').trigger('submit'); await flushPromises();
    expect(mutations[0]).toMatchObject({ path: '/api/admin/programs', method: 'POST', body: { title: 'برنامج جديد', playlistId: playlist.id, isActive: false } });
    expect(mutations[0].body).not.toHaveProperty('revision');
  });

  it('shows the saved playlist selection and keeps it after saving or switching programs', async () => {
    programs[0].playlistId = playlist.id;
    const wrapper = await open();
    expect(wrapper.get('#program-playlist-select').element).toHaveProperty('value', playlist.id);
    await wrapper.get('#program-title').setValue('نباهم — عنوان معدل');
    await wrapper.get('.program-editor').trigger('submit'); await flushPromises();
    expect(wrapper.get('#program-playlist-select').element).toHaveProperty('value', playlist.id);
    await wrapper.findAll('.program-item')[1].trigger('click');
    expect(wrapper.get('#program-playlist-select').element).toHaveProperty('value', '');
    await wrapper.findAll('.program-item')[0].trigger('click');
    expect(wrapper.get('#program-playlist-select').element).toHaveProperty('value', playlist.id);
  });

  it('preserves a saved playlist outside the discovered catalog and syncs pasted links with the selector', async () => {
    programs[0].playlistId = 'PLsavedlistnotincatalog';
    const wrapper = await open();
    expect(wrapper.get('#program-playlist-select').element).toHaveProperty('value', 'PLsavedlistnotincatalog');
    expect(wrapper.get('#program-playlist-select').text()).toContain('Currently linked playlist');
    await wrapper.get('#program-playlist').setValue(`https://www.youtube.com/playlist?list=${playlist.id}`);
    expect(wrapper.get('#program-playlist-select').element).toHaveProperty('value', playlist.id);
    expect(wrapper.get('#program-playlist-select').text()).not.toContain('Currently linked playlist');
  });

  it('retains an unsaved draft when changing selection is cancelled', async () => {
    vi.mocked(window.confirm).mockReturnValue(false);
    const wrapper = await open();
    await wrapper.get('#program-title').setValue('عنوان لم يُحفظ');
    await wrapper.findAll('.program-item')[1].trigger('click');
    expect(wrapper.get('#program-title').element).toHaveProperty('value', 'عنوان لم يُحفظ');
    expect(wrapper.findAll('.program-item')[0].attributes('aria-pressed')).toBe('true');
    expect(mutations).toHaveLength(0);
  });

  it('preserves and locks a conflicting draft until the saved version is reloaded', async () => {
    mutationStatus = 409;
    const wrapper = await open();
    await wrapper.get('#program-description').setValue('تعديلات لم تحفظ بسبب التعارض');
    await wrapper.get('.program-editor').trigger('submit'); await flushPromises();
    expect(wrapper.text()).toContain('This content was updated in another session');
    expect(wrapper.get('.program-editor fieldset').attributes('disabled')).toBeDefined();
    expect(wrapper.get('#program-description').element).toHaveProperty('value', 'تعديلات لم تحفظ بسبب التعارض');
    await wrapper.get('.reload-button').trigger('click'); await flushPromises();
    expect(wrapper.get('.program-editor fieldset').attributes('disabled')).toBeUndefined();
    expect(wrapper.get('#program-description').element).toHaveProperty('value', 'قصائد تربط الماضي بالحاضر');
  });

  it('saves the page introduction without replacing an unsaved program draft', async () => {
    const wrapper = await open();
    await wrapper.get('#program-title').setValue('تعديل البرنامج لم يحفظ');
    await wrapper.get('#programs-page-title').setValue('برامج إذاعة الريان');
    await wrapper.get('#programs-page-note').setValue('يمكنك **مشاهدة حلقات البرامج** هنا');
    await wrapper.get('#programs-page-description-en').setValue('## Program guide\n\nMeet our **radio voices**.');
    await wrapper.get('.page-settings form').trigger('submit'); await flushPromises();
    expect(mutations[0]).toMatchObject({ path: '/api/admin/programs-page', method: 'PUT', body: { title: 'برامج إذاعة الريان', note: 'يمكنك **مشاهدة حلقات البرامج** هنا', descriptionEn: '## Program guide\n\nMeet our **radio voices**.', revision: 2 } });
    expect(wrapper.get('#program-title').element).toHaveProperty('value', 'تعديل البرنامج لم يحفظ');
  });

  it('rejects external playlist URLs and invalid slugs before writing content', async () => {
    const wrapper = await open();
    await wrapper.get('#program-playlist').setValue(`https://example.com/playlist?list=${playlist.id}`);
    await wrapper.get('#program-slug').setValue('../program');
    await wrapper.get('.program-editor').trigger('submit'); await flushPromises();
    expect(mutations).toHaveLength(0);
    expect(wrapper.text()).toContain('Enter a valid YouTube playlist URL or playlist ID.');
    expect(wrapper.text()).toContain('Use lowercase English letters');
  });

  it('removes a program only after confirmation and submits its current revision', async () => {
    const wrapper = await open();
    vi.mocked(window.confirm).mockReturnValueOnce(false);
    await wrapper.get('.button-danger').trigger('click'); await flushPromises();
    expect(mutations).toHaveLength(0);
    await wrapper.get('.button-danger').trigger('click'); await flushPromises();
    expect(mutations[0]).toMatchObject({ path: '/api/admin/programs/4', method: 'DELETE', body: { revision: 3 } });
    expect(wrapper.findAll('.program-item')).toHaveLength(1);
    expect(wrapper.get('#program-title').element).toHaveProperty('value', 'ذهب عتيق');
  });

  it('uploads artwork through the authenticated media API and requires saving before publication', async () => {
    const wrapper = await open();
    const file = new File(['photo'], 'show.webp', { type: 'image/webp' });
    Object.defineProperty(wrapper.get('#program-photo').element, 'files', { value: [file], configurable: true });
    await wrapper.get('#program-photo').trigger('change'); await flushPromises();
    expect(optimizePhoto).toHaveBeenCalledWith(file);
    expect(fetch).toHaveBeenCalledWith('/api/admin/media', expect.objectContaining({ method: 'POST', headers: { 'X-CSRF-Token': 'test-csrf' }, body: expect.any(FormData) }));
    expect(wrapper.get('.artwork-editor img').attributes('src')).toBe('/media/program-photo.webp');
    expect(wrapper.text()).toContain('Save the program to publish it.');
    expect(mutations).toHaveLength(0);
  });
});
