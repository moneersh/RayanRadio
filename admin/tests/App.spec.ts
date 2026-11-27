import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/EmployeeProfiles.vue';
import type { StaffMember } from '../src/types';
import { emptyStaffSocialLinks } from '../../shared/staff-social-links.mjs';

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
          socialLinks: body.socialLinks as StaffMember['socialLinks'],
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

  it('loads saved optional links and starts older profiles with blank social fields', async () => {
    members[0].socialLinks = { ...emptyStaffSocialLinks(), facebook: 'https://www.facebook.com/rama', github: 'https://github.com/rama' };
    const view = await open();
    expect(view.get('#social-facebook').element).toHaveProperty('value', members[0].socialLinks.facebook);
    expect(view.get('#social-github').element).toHaveProperty('value', members[0].socialLinks.github);
    expect(view.get('#social-youtube').element).toHaveProperty('value', '');
    expect(view.get('#social-youtube').attributes('required')).toBeUndefined();
    await view.findAll('.roster-item')[1].trigger('click');
    expect(window.confirm).not.toHaveBeenCalled();
    for (const platform of ['facebook', 'instagram', 'linkedin', 'github', 'youtube']) {
      expect(view.get(`#social-${platform}`).element).toHaveProperty('value', '');
    }
  });

  it('saves all five optional links, including a future YouTube playlist, without altering the biography', async () => {
    const view = await open();
    const socialLinks = {
      facebook: 'https://www.facebook.com/rama', instagram: 'https://www.instagram.com/rama/',
      linkedin: 'https://www.linkedin.com/in/rama/', github: 'https://github.com/rama',
      youtube: 'https://www.youtube.com/playlist?list=PLrayanRadioStaffEpisodes1234567890',
    };
    for (const [platform, url] of Object.entries(socialLinks)) await view.get(`#social-${platform}`).setValue(` ${url} `);
    expect(view.get('.draft-status').text()).toBe('Unsaved changes');
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(mutations).toHaveLength(1);
    expect(mutations[0].body).toMatchObject({ socialLinks, bioEn: members[0].bio.en, revision: 3 });
    expect(view.get('#social-youtube').element).toHaveProperty('value', socialLinks.youtube);
    expect(view.get('.draft-status').text()).toBe('Saved profile');
    expect(view.findAll('.field-error')).toHaveLength(0);
  });

  it('clears a saved link while preserving the other profile links', async () => {
    members[0].socialLinks = { ...emptyStaffSocialLinks(), facebook: 'https://www.facebook.com/rama', youtube: 'https://youtu.be/abcdefghijk' };
    const view = await open();
    await view.get('#social-facebook').setValue('');
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(mutations).toHaveLength(1);
    expect(mutations[0].body.socialLinks).toEqual({ ...emptyStaffSocialLinks(), youtube: 'https://youtu.be/abcdefghijk' });
    expect(view.get('#social-facebook').element).toHaveProperty('value', '');
    expect(view.get('#social-youtube').element).toHaveProperty('value', 'https://youtu.be/abcdefghijk');
  });

  it('rejects unsafe and wrong-provider links before saving with accessible field errors', async () => {
    const view = await open();
    await view.get('#social-facebook').setValue('javascript:alert(1)');
    await view.get('#social-instagram').setValue('https://instagram.com.attacker.example/rama');
    await view.get('#social-youtube').setValue('https://example.com/video');
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(mutations).toHaveLength(0);
    for (const platform of ['facebook', 'instagram', 'youtube']) {
      expect(view.get(`#social-${platform}`).attributes('aria-invalid')).toBe('true');
      expect(view.get(`#social-${platform}`).attributes('aria-describedby')).toBe(`social-${platform}-error`);
      expect(view.get(`#social-${platform}-error`).text()).toContain('HTTPS');
    }
    expect(view.get('#bio-en').element).toHaveProperty('value', members[0].bio.en);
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
