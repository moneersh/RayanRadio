import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/EmployeeProfiles.vue';
import type { StaffMember } from '../src/types';

const makeMember = (id: string, nameEn: string): StaffMember => ({
  id, nameEn, nameAr: id === '1' ? 'راما عبد الكريم' : 'مازن أبو حمدان',
  positionEn: 'Program Host', positionAr: 'مقدمة برامج',
  image: 'https://rayanfm.net/images/staff/rama1.webp',
  bio: { en: 'A short staff introduction.', ar: 'نبذة عن فريق العمل.' },
  sortOrder: Number(id), revision: 3,
});

const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), {
  status, headers: { 'Content-Type': 'application/json' },
});

describe('staff management editing', () => {
  let wrapper: VueWrapper | undefined;
  let members: StaffMember[];
  let mutations: { path: string; options: RequestInit; body: Record<string, unknown> }[];
  let deleteStatus: number;
  let pendingDeletion: ((response: Response) => void) | undefined;
  let holdDeletion: boolean;

  beforeEach(() => {
    members = [makeMember('1', 'Rama Abdul Kareem'), makeMember('2', 'Mazen Abu Hamdan')];
    mutations = [];
    deleteStatus = 200;
    holdDeletion = false;
    pendingDeletion = undefined;
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.stubGlobal('fetch', vi.fn(async (path: string, options: RequestInit = {}) => {
      if (path === '/api/admin/session') return json({ email: 'rayanfm90.2@gmail.com', csrfToken: 'test-csrf' });
      if (path === '/api/admin/staff' && !options.method) return json({ members });
      const body = JSON.parse(String(options.body || '{}')) as Record<string, unknown>;
      mutations.push({ path, options, body });
      if (options.method === 'DELETE') {
        if (holdDeletion) return new Promise<Response>(resolve => { pendingDeletion = resolve; });
        return deleteStatus === 200 ? json({ success: true }) : json({ error: deleteStatus === 409 ? 'revision_conflict' : 'unauthorized' }, deleteStatus);
      }
      if (options.method === 'POST' || options.method === 'PUT') {
        const previous = options.method === 'PUT' ? members.find(member => path.endsWith(`/${member.id}`)) : undefined;
        const member = {
          ...makeMember(previous?.id || 'new-staff', String(body.nameEn)),
          nameAr: String(body.nameAr), positionEn: String(body.positionEn), positionAr: 'مدير تقني',
          image: String(body.image || ''),
          bio: { en: String(body.bioEn || ''), ar: body.bioEn ? 'وصف مترجم' : '' },
          sortOrder: Number(body.sortOrder),
          revision: (previous?.revision || 0) + 1,
        };
        return json({ member });
      }
      throw new Error(`Unexpected request: ${path}`);
    }));
  });

  afterEach(() => {
    wrapper?.unmount();
    wrapper = undefined;
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function open() {
    wrapper = mount(App);
    await flushPromises();
    return wrapper;
  }

  it('creates a title-only profile with manual bilingual names and no photo or description', async () => {
    const view = await open();
    await view.get('button[aria-label="Add staff member"]').trigger('click');
    await view.get('#name-en').setValue('New Staff Member');
    await view.get('#name-ar').setValue('عضو جديد');
    await view.get('#position-en').setValue('Technical Manager');
    expect(view.get('#bio-en').attributes('required')).toBeUndefined();
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(mutations).toHaveLength(1);
    expect(mutations[0].options.method).toBe('POST');
    expect(mutations[0].body).toMatchObject({ nameEn: 'New Staff Member', nameAr: 'عضو جديد', positionEn: 'Technical Manager', bioEn: '', image: '' });
    expect(mutations[0].body).not.toHaveProperty('positionAr');
    expect(view.get('.notice-success').text()).toContain('Profile saved');
    expect(view.get('.arabic-position').text()).toBe('مدير تقني');
    expect(view.findAll('.field-error')).toHaveLength(0);
  });

  it('clears an existing photo and description in the saved profile without requiring replacements', async () => {
    const view = await open();
    await view.get('.remove-photo').trigger('click');
    await view.get('#bio-en').setValue('');
    expect(view.find('.editor-photo img').exists()).toBe(false);
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(mutations).toHaveLength(1);
    expect(mutations[0].options.method).toBe('PUT');
    expect(mutations[0].body).toMatchObject({ image: '', bioEn: '', revision: 3 });
    expect(view.get('.notice-success').text()).toContain('Profile saved');
    expect(view.find('.remove-photo').exists()).toBe(false);
  });

  it('requires a confirmation before deleting and makes no request when cancelled', async () => {
    const view = await open();
    vi.mocked(window.confirm).mockReturnValue(false);
    await view.get('.button-danger').trigger('click');
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('This removes it from the website'));
    expect(mutations).toHaveLength(0);
    expect(view.get('#name-en').element).toHaveProperty('value', 'Rama Abdul Kareem');
  });

  it('deletes only the selected revision with CSRF protection and selects the next staff member', async () => {
    const view = await open();
    await view.get('.button-danger').trigger('click');
    await flushPromises();
    expect(mutations).toHaveLength(1);
    expect(mutations[0].path).toBe('/api/admin/staff/1');
    expect(mutations[0].body).toEqual({ revision: 3 });
    expect(mutations[0].options.method).toBe('DELETE');
    expect(mutations[0].options.headers).toEqual({ 'Content-Type': 'application/json', 'X-CSRF-Token': 'test-csrf' });
    expect(mutations[0].options.credentials).toBe('same-origin');
    expect(view.findAll('.roster-item')).toHaveLength(1);
    expect(view.get('#name-en').element).toHaveProperty('value', 'Mazen Abu Hamdan');
    expect(view.get('.notice-success').text()).toContain('Rama Abdul Kareem');
  });

  it('disables editing and duplicate deletions while the request is pending', async () => {
    const view = await open();
    holdDeletion = true;
    await view.get('.button-danger').trigger('click');
    await flushPromises();
    expect(view.get('.button-danger').text()).toContain('Deleting');
    expect(view.get('.button-danger').attributes('disabled')).toBeDefined();
    expect(view.get('#name-en').attributes('disabled')).toBeDefined();
    expect(mutations).toHaveLength(1);
    pendingDeletion?.(json({ success: true }));
    await flushPromises();
    expect(view.get('#name-en').attributes('disabled')).toBeUndefined();
    expect(view.findAll('.roster-item')).toHaveLength(1);
  });

  it('preserves an unsaved draft and roster after a stale-revision deletion failure', async () => {
    const view = await open();
    deleteStatus = 409;
    await view.get('#position-en').setValue('New English Title');
    await view.get('.button-danger').trigger('click');
    await flushPromises();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('discards your unsaved changes'));
    expect(view.get('#position-en').element).toHaveProperty('value', 'New English Title');
    expect(view.findAll('.roster-item')).toHaveLength(2);
    expect(view.get('.notice-error').text()).toContain('another session');
    expect(view.get('.button-danger').attributes('disabled')).toBeDefined();
    expect(view.get('.notice-error button').text()).toContain('Load saved profile');
  });

  it('keeps the draft visible and requires a fresh Google session after an expired-session deletion', async () => {
    const view = await open();
    deleteStatus = 401;
    await view.get('#position-en').setValue('Unsaved Title');
    await view.get('.button-danger').trigger('click');
    await flushPromises();
    expect(view.get('#position-en').element).toHaveProperty('value', 'Unsaved Title');
    expect(view.findAll('.roster-item')).toHaveLength(2);
    expect(view.find('a[href="/api/admin/login"]').exists()).toBe(true);
    expect(view.get('.save-button').attributes('disabled')).toBeDefined();
    expect(view.get('.button-danger').attributes('disabled')).toBeDefined();
  });

  it('returns to a new blank draft after deleting the last profile', async () => {
    members = [makeMember('1', 'Rama Abdul Kareem')];
    const view = await open();
    await view.get('.button-danger').trigger('click');
    await flushPromises();
    expect(view.findAll('.roster-item')).toHaveLength(0);
    expect(view.find('.button-danger').exists()).toBe(false);
    expect(view.get('#name-en').element).toHaveProperty('value', '');
    expect(view.get('.directory-empty').text()).toContain('No staff profiles yet');
  });
});
