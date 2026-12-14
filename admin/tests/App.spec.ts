import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import App from '../src/EmployeeProfiles.vue';
import MarkdownEditor from '../src/components/MarkdownEditor.vue';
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
          nameAr: String(body.nameAr), positionAr: String(body.positionAr), positionEn: 'Technical Manager',
          image: String(body.image || ''),
          bio: { ar: String(body.bioAr || ''), en: body.bioAr ? 'Translated description.' : '' },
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
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  async function open() {
    wrapper = mount(App);
    await flushPromises();
    return wrapper;
  }

  it('clears a stalled profile save without replaying it or losing the local Arabic draft', async () => {
    const view = await open();
    vi.useFakeTimers();
    const original = vi.mocked(fetch).getMockImplementation()!;
    let settle!: (response: Response) => void;
    let writes = 0;
    vi.mocked(fetch).mockImplementation((path, options = {}) => {
      if (options.method === 'PUT') { writes++; return new Promise<Response>(resolve => { settle = resolve; }); }
      return original(path, options);
    });
    await view.get('#bio-ar').setValue('## الخبرة\n\nنبذة محلية لا تستبدلها استجابة متأخرة.');
    await view.get('form').trigger('submit');
    await vi.advanceTimersByTimeAsync(60000); await flushPromises();
    expect(view.get('.notice-error').text()).toContain('operation could not be confirmed');
    expect(view.get('#bio-ar').element).toHaveProperty('value', '## الخبرة\n\nنبذة محلية لا تستبدلها استجابة متأخرة.');
    expect(view.text()).not.toContain('Translating and saving…');
    await view.get('form').trigger('submit'); expect(writes).toBe(1);
    settle(json({ member: { ...members[0], bio: { ar: 'Late source', en: 'Late translation' }, revision: 4 } })); await flushPromises();
    expect(view.get('#bio-ar').element).toHaveProperty('value', '## الخبرة\n\nنبذة محلية لا تستبدلها استجابة متأخرة.');
    await view.get('.notice-error button').trigger('click'); await flushPromises();
    expect(view.get('#bio-ar').element).toHaveProperty('value', members[0].bio.ar);
    expect(writes).toBe(1);
  });

  it('does not automatically retry an unconfirmed new-profile creation', async () => {
    const view = await open();
    await view.get('button[aria-label="Add staff member"]').trigger('click');
    await view.get('#name-en').setValue('New Presenter');
    await view.get('#name-ar').setValue('مقدم جديد');
    await view.get('#position-ar').setValue('مقدم برامج');
    vi.useFakeTimers();
    const original = vi.mocked(fetch).getMockImplementation()!;
    let creates = 0;
    vi.mocked(fetch).mockImplementation((path, options = {}) => {
      if (options.method === 'POST') { creates++; return new Promise<Response>(() => {}); }
      return original(path, options);
    });
    await view.get('form').trigger('submit');
    await vi.advanceTimersByTimeAsync(60000); await flushPromises();
    expect(view.get('#name-en').element).toHaveProperty('value', 'New Presenter');
    await view.get('form').trigger('submit');
    expect(creates).toBe(1);
    expect(view.get('.notice-error').text()).toContain('load the latest saved directory');
    await view.get('.notice-error button').trigger('click'); await flushPromises();
    expect(view.text()).toContain('Check the saved profiles before creating another profile');
    expect(creates).toBe(1);
  });

  it('shows bilingual name-based URLs for saved profiles and generates them after creating a profile', async () => {
    const view = await open();
    const urls = () => view.findAll('.public-profile-links a').map(link => link.attributes('href'));
    expect(urls()).toEqual(['https://rayanfm.net/team/rama_abdul_kareem/', 'https://rayanfm.net/en/team/rama_abdul_kareem/']);
    expect(view.findAll('.public-profile-links a').every(link => link.attributes('target') === '_blank' && link.attributes('rel')?.includes('noopener'))).toBe(true);
    await view.get('#name-en').setValue('Updated display name');
    expect(urls()).toEqual(['https://rayanfm.net/team/rama_abdul_kareem/', 'https://rayanfm.net/en/team/rama_abdul_kareem/']);
    expect(view.get('.public-profile-links-note').text()).toContain('last saved profile');
    await view.get('button[aria-label="Add staff member"]').trigger('click');
    expect(view.find('.public-profile-links').exists()).toBe(false);
    await view.get('#name-en').setValue('New Staff Member');
    await view.get('#name-ar').setValue('عضو جديد');
    await view.get('#position-ar').setValue('محرر');
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(urls()).toEqual(['https://rayanfm.net/team/new_staff_member/', 'https://rayanfm.net/en/team/new_staff_member/']);
    expect(view.find('.public-profile-links-note').exists()).toBe(false);
  });

  it('creates a title-only profile with manual bilingual names and no photo or description', async () => {
    const view = await open();
    await view.get('button[aria-label="Add staff member"]').trigger('click');
    await view.get('#name-en').setValue('New Staff Member');
    await view.get('#name-ar').setValue('عضو جديد');
    await view.get('#position-ar').setValue('مدير تقني');
    expect(view.get('#bio-ar').attributes('required')).toBeUndefined();
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(mutations).toHaveLength(1);
    expect(mutations[0].options.method).toBe('POST');
    expect(mutations[0].body).toMatchObject({ nameEn: 'New Staff Member', nameAr: 'عضو جديد', positionAr: 'مدير تقني', bioAr: '', image: '' });
    expect(mutations[0].body).not.toHaveProperty('positionEn');
    expect(view.get('.notice-success').text()).toContain('Profile saved');
    expect(view.get('.english-position').text()).toBe('Technical Manager');
    expect(view.findAll('.field-error')).toHaveLength(0);
  });

  it('loads saved Arabic source with right-to-left fields and a separate saved English preview', async () => {
    members[0].positionAr = 'م'.repeat(640);
    members[0].bio.ar = 'ب'.repeat(2400);
    const view = await open();
    expect(view.get('#position-ar').element).toHaveProperty('value', members[0].positionAr);
    expect(view.get('#bio-ar').element).toHaveProperty('value', members[0].bio.ar);
    expect(view.get('#position-ar').attributes()).toMatchObject({ dir: 'rtl', lang: 'ar', maxlength: '640' });
    expect(view.get('#bio-ar').attributes()).toMatchObject({ dir: 'rtl', lang: 'ar', maxlength: '2400' });
    expect(view.get('.english-profile').attributes()).toMatchObject({ dir: 'ltr', lang: 'en' });
    expect(view.get('.english-position').text()).toBe(members[0].positionEn);
    expect(view.get('.english-bio').text()).toBe(members[0].bio.en);
    expect(view.get('#name-ar').element).toHaveProperty('value', members[0].nameAr);
    expect(view.get('#name-en').element).toHaveProperty('value', members[0].nameEn);
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(view.findAll('.field-error')).toHaveLength(0);
    expect(mutations[0].body).toMatchObject({ positionAr: members[0].positionAr, bioAr: members[0].bio.ar });
  });

  it('previews Arabic biography Markdown and safely formats the readonly English version', async () => {
    members[0].bio.en = '## Our team\n\n**Program host** <script>private()</script>';
    const view = await open();
    expect(view.get('.english-bio h4').text()).toBe('Our team');
    expect(view.get('.english-bio strong').text()).toBe('Program host');
    expect(view.get('.english-bio').text()).toContain('<script>private()</script>');
    expect(view.find('.english-bio script').exists()).toBe(false);
    const body = '## نبذة عن المذيعة\n\n**تقدّم البرامج** والحوارات الثقافية.';
    await view.get('#bio-ar').setValue(body);
    const editor = view.findComponent(MarkdownEditor);
    await editor.findAll('button').find(button => button.text() === 'Preview content')!.trigger('click');
    expect(editor.findAll('h4').some(heading => heading.text() === 'نبذة عن المذيعة')).toBe(true);
    expect(editor.findAll('strong').some(text => text.text() === 'تقدّم البرامج')).toBe(true);
    expect(mutations).toHaveLength(0);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(mutations[0].body.bioAr).toBe(body);
    expect(view.get('#bio-ar').element).toHaveProperty('value', body);
  });

  it('submits Arabic edits and preserves manual bilingual names while showing generated English', async () => {
    const view = await open();
    await view.get('#bio-ar').setValue('تقدّم برامج تراثية ومجتمعية.');
    expect(view.get('.preview-note').text()).toContain('Arabic content has changed');
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(mutations[0].body).toMatchObject({ nameEn: members[0].nameEn, nameAr: members[0].nameAr, bioAr: 'تقدّم برامج تراثية ومجتمعية.' });
    expect(mutations[0].body).not.toHaveProperty('bioEn');
    expect(mutations[0].body).not.toHaveProperty('positionEn');
    expect(view.get('.english-bio').text()).toBe('Translated description.');
    expect(view.get('#bio-ar').element).toHaveProperty('value', 'تقدّم برامج تراثية ومجتمعية.');
  });

  it('retains an Arabic draft and saved English preview when AI translation fails', async () => {
    const view = await open();
    await view.get('#bio-ar').setValue('وصف عربي جديد يحتاج إلى ترجمة.');
    vi.mocked(fetch).mockResolvedValueOnce(json({ error: 'translation_unavailable' }, 503));
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(view.get('.notice-error').text()).toContain('English translation is unavailable');
    expect(view.get('#bio-ar').element).toHaveProperty('value', 'وصف عربي جديد يحتاج إلى ترجمة.');
    expect(view.get('.english-bio').text()).toBe(members[0].bio.en);
    expect(view.get('.draft-status').text()).toBe('Unsaved changes');
  });

  it('clears an existing photo and description in the saved profile without requiring replacements', async () => {
    const view = await open();
    await view.get('.remove-photo').trigger('click');
    await view.get('#bio-ar').setValue('');
    expect(view.find('.editor-photo img').exists()).toBe(false);
    await view.get('form').trigger('submit');
    await flushPromises();
    expect(mutations).toHaveLength(1);
    expect(mutations[0].options.method).toBe('PUT');
    expect(mutations[0].body).toMatchObject({ image: '', bioAr: '', revision: 3 });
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
    expect(mutations[0].body).toMatchObject({ socialLinks, bioAr: members[0].bio.ar, revision: 3 });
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
    expect(view.get('#bio-ar').element).toHaveProperty('value', members[0].bio.ar);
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
    await view.get('#position-ar').setValue('New English Title');
    await view.get('.button-danger').trigger('click');
    await flushPromises();
    expect(window.confirm).toHaveBeenCalledWith(expect.stringContaining('discards your unsaved changes'));
    expect(view.get('#position-ar').element).toHaveProperty('value', 'New English Title');
    expect(view.findAll('.roster-item')).toHaveLength(2);
    expect(view.get('.notice-error').text()).toContain('another session');
    expect(view.get('.button-danger').attributes('disabled')).toBeDefined();
    expect(view.get('.notice-error button').text()).toContain('Load saved profile');
  });

  it('keeps the draft visible and requires a fresh Google session after an expired-session deletion', async () => {
    const view = await open();
    deleteStatus = 401;
    await view.get('#position-ar').setValue('Unsaved Title');
    await view.get('.button-danger').trigger('click');
    await flushPromises();
    expect(view.get('#position-ar').element).toHaveProperty('value', 'Unsaved Title');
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
