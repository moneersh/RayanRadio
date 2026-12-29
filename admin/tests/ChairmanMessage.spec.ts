import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import ChairmanMessage from '../src/ChairmanMessage.vue';
import { optimizePhoto } from '../src/photo';
import type { ChairmanMessage as Message } from '../src/types';

vi.mock('../src/photo', () => ({ optimizePhoto: vi.fn(async file => file) }));
const endpoint = '/api/admin/chairman-message';
const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } });
const makeMessage = (): Message => ({
  name_ar: 'طارق أبو صالح', name_en: 'Tarek Abu Saleh', message_ar: 'رسالة رئيس مجلس الإدارة إلى مستمعي ريان إف إم.',
  message_en: 'The chairman’s message to Rayan FM listeners.', photo_url: '/media/chairman.webp', status: 'draft',
  published_at: null, first_published_at: null, last_published_at: null, created_at: null,
  published_by: null, version: 0, updated_at: '2026-11-22T18:00:00.000Z',
  revision: 2, published_revision: null, translation_status: 'current',
});

describe('chairman message editing', () => {
  let wrapper: VueWrapper | undefined;
  let message: Message;
  let sessionStatus: number;
  let mutationStatus: number;
  let translationFails: boolean;
  let mutations: { path: string; options: RequestInit; body: Record<string, unknown> }[];

  beforeEach(() => {
    message = makeMessage(); sessionStatus = 200; mutationStatus = 200; translationFails = false; mutations = [];
    vi.spyOn(window, 'confirm').mockReturnValue(true);
    vi.stubGlobal('fetch', vi.fn(async (path: string, options: RequestInit = {}) => {
      if (path === '/api/admin/session') return sessionStatus === 200 ? json({ email: 'rayanfm90.2@gmail.com', csrfToken: 'test-csrf' }) : json({ error: 'unauthorized' }, sessionStatus);
      if (!options.method) return json({ message });
      if (path === '/api/admin/media') return json({ image: '/media/uploaded-chairman.webp' }, 201);
      const body = JSON.parse(String(options.body || '{}')) as Record<string, unknown>;
      mutations.push({ path, options, body });
      if (mutationStatus !== 200) return json({ error: mutationStatus === 409 ? 'revision_conflict' : 'unauthorized' }, mutationStatus);
      if (path.endsWith('/publish')) {
        const publishedAt = message.published_at || '2026-11-22T18:30:00.000Z';
        message = { ...message, status: 'published', revision: message.revision + 1, published_revision: message.revision + 1,
          published_at: publishedAt, first_published_at: message.first_published_at || publishedAt,
          last_published_at: publishedAt, published_by: 'rayanfm90.2@gmail.com', version: message.version + 1 };
      }
      else {
        const arabicChanged = body.message_ar !== message.message_ar;
        message = { ...message, ...(path.endsWith('/translate') ? {} : body), message_ar: String(body.message_ar), message_en: arabicChanged || path.endsWith('/translate') ? 'Automatically translated English statement.' : String(body.message_en), revision: message.revision + 1, status: 'draft', translation_status: translationFails && !body.english_reviewed ? 'unavailable' : 'current' } as Message;
      }
      return json({ message });
    }));
  });
  afterEach(() => { wrapper?.unmount(); wrapper = undefined; vi.useRealTimers(); vi.unstubAllGlobals(); vi.restoreAllMocks(); });

  async function open() { wrapper = mount(ChairmanMessage); await flushPromises(); return wrapper; }
  const publishButton = () => wrapper!.findAll('button').find(button => button.text() === 'Publish')!;

  it('shows saved timestamps in Damascus time', async () => {
    message.updated_at = '2026-11-22T22:15:00.000Z';
    const view = await open();
    expect(view.get('dl').text()).toContain('November 23, 2026 at 1:15 AM As-Suwayda');
  });

  it.each([401, 403])('keeps editors inaccessible when the session returns %s', async status => {
    sessionStatus = status;
    const view = await open();
    expect(view.find('#chairman-message-ar').exists()).toBe(false);
    expect(view.get('a[href="/api/admin/login"]').text()).toBe('Continue with Google');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('requires the missing portrait before publishing while keeping the seeded draft editable', async () => {
    message.photo_url = '';
    const view = await open();
    expect(view.text()).toContain('Photo required to publish');
    await view.get('input[type="checkbox"]').setValue(true);
    expect(publishButton().attributes('disabled')).toBeDefined();
    expect(view.get('#chairman-name-en').element).toHaveProperty('value', 'Tarek Abu Saleh');
  });

  it('saves Arabic edits, displays the generated English and requires review before publication', async () => {
    const view = await open();
    await view.get('#chairman-message-ar').setValue('نص عربي جديد لرسالة رئيس مجلس الإدارة.');
    expect(publishButton().attributes('disabled')).toBeDefined();
    await view.get('form').trigger('submit'); await flushPromises();
    expect(mutations).toHaveLength(1);
    expect(mutations[0].path).toBe(endpoint);
    expect(mutations[0].options.method).toBe('PUT');
    expect(mutations[0].options.headers).toMatchObject({ 'X-CSRF-Token': 'test-csrf' });
    expect(view.get('#chairman-message-en').element).toHaveProperty('value', 'Automatically translated English statement.');
    expect(publishButton().attributes('disabled')).toBeDefined();
    await view.get('input[type="checkbox"]').setValue(true);
    expect(publishButton().attributes('disabled')).toBeUndefined();
    await publishButton().trigger('click'); await flushPromises();
    expect(mutations[1]).toMatchObject({ path: `${endpoint}/publish`, body: { revision: 3 } });
    expect(view.text()).toContain('Message published.');
  });

  it('invalidates the previous English review when Arabic changes before saving', async () => {
    const view = await open();
    await view.get('input[type="checkbox"]').setValue(true);
    expect(publishButton().attributes('disabled')).toBeUndefined();
    await view.get('#chairman-message-ar').setValue('إذاعة الريان منذ انطلاقتها عام 2011، صوت جبل البازلت إلى العالم.');
    expect(view.get('input[type="checkbox"]').element).toHaveProperty('checked', false);
    expect(view.get('input[type="checkbox"]').attributes('disabled')).toBeDefined();
    await view.get('form').trigger('submit'); await flushPromises();
    expect(mutations[0].body.english_reviewed).toBe(false);
    expect(view.get('#chairman-message-en').element).toHaveProperty('value', 'Automatically translated English statement.');
    expect(publishButton().attributes('disabled')).toBeDefined();
  });

  it('accepts a 50,000-character Arabic draft and shows the expanded per-language capacity', async () => {
    const view = await open();
    expect(view.get('#chairman-message-ar').attributes('maxlength')).toBe('50000');
    expect(view.get('#chairman-message-en').attributes('maxlength')).toBe('50000');
    const longArabic = 'ر'.repeat(50000);
    await view.get('#chairman-message-ar').setValue(longArabic);
    expect(view.get('#chairman-ar-count').text()).toBe('50,000 / 50,000 characters');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(mutations[0].body.message_ar).toBe(longArabic);
    expect(view.get('#chairman-en-count').text()).toContain('/ 50,000 characters');
  });

  it.each(['ar', 'en'])('preserves and flags an oversized %s message without sending a request', async language => {
    const view = await open();
    await view.get(`#chairman-message-${language}`).setValue((language === 'ar' ? 'ر' : 'a').repeat(50001));
    await view.get('form').trigger('submit'); await flushPromises();
    expect(view.text()).toContain(`Keep the ${language === 'ar' ? 'Arabic' : 'English'} message within 50,000 characters.`);
    expect(mutations).toHaveLength(0);
  });

  it('previews both languages without persisting or publishing unsaved content', async () => {
    const view = await open();
    await view.get('#chairman-message-en').setValue('<script>Unsaved official draft</script>');
    await view.get('button[aria-controls="chairman-preview"]').trigger('click');
    expect(view.get('#chairman-preview article[lang="en"]').text()).toContain('<script>Unsaved official draft</script>');
    expect(view.get('#chairman-preview article[lang="ar"]').text()).toContain(message.message_ar);
    expect(view.find('#chairman-preview script').exists()).toBe(false);
    expect(mutations).toHaveLength(0);
  });

  it('renders unsaved Markdown in both message previews while preserving the review and publication gates', async () => {
    const view = await open();
    const arabic = '## رسالتنا\n\n**صوت المجتمع**\n\n- التراث\n- الثقافة';
    const english = '## Our message\n\n**Community voices** <img src=x onerror=alert(1)>';
    await view.get('#chairman-message-ar').setValue(arabic);
    await view.get('#chairman-message-en').setValue(english);
    await view.get('button[aria-controls="chairman-preview"]').trigger('click');
    expect(view.get('#chairman-preview article[lang="ar"] .preview-message h4').text()).toBe('رسالتنا');
    expect(view.get('#chairman-preview article[lang="ar"] strong').text()).toBe('صوت المجتمع');
    expect(view.get('#chairman-preview article[lang="en"] .preview-message h4').text()).toBe('Our message');
    expect(view.get('#chairman-preview article[lang="en"] strong').text()).toBe('Community voices');
    expect(view.find('#chairman-preview [onerror]').exists()).toBe(false);
    expect(view.get('#chairman-preview article[lang="en"]').text()).toContain('<img src=x onerror=alert(1)>');
    expect(publishButton().attributes('disabled')).toBeDefined();
    expect(mutations).toHaveLength(0);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(mutations[0].body).toMatchObject({ message_ar: arabic, message_en: english, english_reviewed: false });
  });

  it('preserves an unavailable-translation draft and accepts an explicit manual review save', async () => {
    translationFails = true;
    const view = await open();
    await view.get('#chairman-message-ar').setValue('نص عربي جديد يحفظ حتى عندما تتعذر الترجمة.');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(view.text()).toContain('Draft saved. Automatic translation is unavailable.');
    expect(publishButton().attributes('disabled')).toBeDefined();
    expect(view.get('input[type="checkbox"]').attributes('disabled')).toBeUndefined();
    expect(view.get('input[type="checkbox"]').element).toHaveProperty('checked', false);
    expect(view.text()).toContain('The English text may belong to an earlier Arabic draft.');
    await view.get('#chairman-message-en').setValue('A manually updated English translation of the new Arabic message.');
    await view.get('input[type="checkbox"]').setValue(true);
    expect(publishButton().attributes('disabled')).toBeDefined();
    await view.get('form').trigger('submit'); await flushPromises();
    expect(mutations[1].body.english_reviewed).toBe(true);
    await view.get('input[type="checkbox"]').setValue(true);
    expect(publishButton().attributes('disabled')).toBeUndefined();
  });

  it('allows an explicit review of unchanged saved English after automatic translation failed', async () => {
    message.translation_status = 'unavailable';
    const view = await open();
    expect(view.get('input[type="checkbox"]').attributes('disabled')).toBeUndefined();
    expect(publishButton().attributes('disabled')).toBeDefined();
    await view.get('input[type="checkbox"]').setValue(true);
    await view.get('form').trigger('submit'); await flushPromises();
    expect(mutations[0].body).toMatchObject({ message_ar: message.message_ar, message_en: message.message_en, english_reviewed: true });
    expect(mutations[0].body.english_reviewed_revision).toBe(2);
    expect(mutations).toHaveLength(1);
    expect(mutations[0].path).toBe(endpoint);
    expect(view.text()).not.toContain('The English text may belong to an earlier Arabic draft.');
    expect(view.get('input[type="checkbox"]').element).toHaveProperty('checked', true);
    expect(publishButton().attributes('disabled')).toBeUndefined();
  });

  it('does not mark saved Markdown indentation as an Arabic change or prevent English review', async () => {
    message.message_ar = '    const title = "نص";\n\n## رسالتنا\n\nخدمة المجتمع.';
    message.message_en = '    const title = "نص";\n\n## Our message\n\nServing the community.';
    const view = await open();
    expect(view.text()).not.toContain('The English translation will be regenerated when you save the Arabic changes.');
    expect(view.get('input[type="checkbox"]').attributes('disabled')).toBeUndefined();
    await view.get('input[type="checkbox"]').setValue(true);
    expect(publishButton().attributes('disabled')).toBeUndefined();
    expect(mutations).toHaveLength(0);
  });

  it('shows translation progress for an unavailable saved source even when Arabic has not changed', async () => {
    message.translation_status = 'unavailable';
    const view = await open();
    const original = vi.mocked(fetch).getMockImplementation()!;
    let settle!: (response: Response) => void;
    vi.mocked(fetch).mockImplementation((path, options = {}) => options.method === 'PUT'
      ? new Promise<Response>(resolve => { settle = resolve; }) : original(path, options));
    await view.get('form').trigger('submit');
    expect(view.text()).toContain('Saving and translating…');
    expect(view.text()).toContain('Longer statements may take up to three minutes');
    settle(json({ message })); await flushPromises();
    expect(view.text()).not.toContain('Saving and translating…');
    expect(publishButton().attributes('disabled')).toBeDefined();
  });

  it('bounds a stalled save, keeps the draft and rejects late results until saved state is explicitly reloaded', async () => {
    const view = await open();
    vi.useFakeTimers();
    const original = vi.mocked(fetch).getMockImplementation()!;
    let settle!: (response: Response) => void;
    let writes = 0;
    vi.mocked(fetch).mockImplementation((path, options = {}) => {
      if (options.method === 'PUT') { writes++; return new Promise<Response>(resolve => { settle = resolve; }); }
      return original(path, options);
    });
    const source = '## رسالة جديدة\n\nنص محفوظ محلياً أثناء انتظار الخادم.';
    await view.get('#chairman-message-ar').setValue(source);
    await view.get('form').trigger('submit');
    await vi.advanceTimersByTimeAsync(210000); await flushPromises();
    expect(view.text()).not.toContain('Saving and translating…');
    expect(view.get('.notice-error').text()).toContain('operation could not be confirmed');
    expect(view.get('#chairman-message-ar').element).toHaveProperty('value', source);
    expect(view.get('fieldset').attributes('disabled')).toBeDefined();
    expect(publishButton().attributes('disabled')).toBeDefined();
    await view.get('form').trigger('submit');
    expect(writes).toBe(1);
    settle(json({ message: { ...message, message_ar: 'Older delayed source', revision: 3 } })); await flushPromises();
    expect(view.get('#chairman-message-ar').element).toHaveProperty('value', source);
    message = { ...message, message_ar: source, message_en: 'Confirmed saved English.', revision: 3 };
    await view.get('.notice-error button').trigger('click'); await flushPromises();
    expect(view.get('#chairman-message-en').element).toHaveProperty('value', 'Confirmed saved English.');
    expect(view.get('fieldset').attributes('disabled')).toBeUndefined();
    expect(view.get('input[type="checkbox"]').element).toHaveProperty('checked', false);
    expect(writes).toBe(1);
  });

  it('locks conflicting drafts and never publishes changes that have not been saved', async () => {
    mutationStatus = 409;
    const view = await open();
    await view.get('#chairman-message-en').setValue('An unsaved reviewed statement.');
    await view.get('form').trigger('submit'); await flushPromises();
    expect(view.text()).toContain('updated in another session');
    expect(view.get('fieldset').attributes('disabled')).toBeDefined();
    expect(view.get('#chairman-message-en').element).toHaveProperty('value', 'An unsaved reviewed statement.');
    expect(publishButton().attributes('disabled')).toBeDefined();
  });

  it('optimizes and uploads the chosen portrait through the authenticated media API', async () => {
    message.photo_url = '';
    const view = await open();
    const file = new File(['photo'], 'tarek.webp', { type: 'image/webp' });
    Object.defineProperty(view.get('#chairman-photo').element, 'files', { value: [file], configurable: true });
    await view.get('#chairman-photo').trigger('change'); await flushPromises();
    expect(optimizePhoto).toHaveBeenCalledWith(file);
    expect(fetch).toHaveBeenCalledWith('/api/admin/media', expect.objectContaining({ method: 'POST', headers: { 'X-CSRF-Token': 'test-csrf' }, body: expect.any(FormData) }));
    expect(view.get('.chairman-portrait img').attributes('src')).toBe('/media/uploaded-chairman.webp');
    expect(view.text()).toContain('Unsaved draft');
    expect(publishButton().attributes('disabled')).toBeDefined();
  });
});
