import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, ref, type Component } from 'vue';
import PublishingCenter from '../src/PublishingCenter.vue';
import ArticleVisualEditor from '../src/components/ArticleVisualEditor.vue';
import ArticleTranslationEditor from '../src/components/ArticleTranslationEditor.vue';
import App from '../src/App.vue';
import { ApiError } from '../src/api';
import { detectArticleLanguage } from '../../shared/article-language.mjs';
import type { AdminSession } from '../src/types';
import { publishingImage, publishingPublicLink, publishingCanReopen, publishingCanUnpublish, publishingDateInput, publishingLocalIso, publishingStateLabel, type PublishingPost, type PublishingStatus, type PublishingTranslation } from '../src/publishing';

const fixtures = vi.hoisted(() => ({ request: vi.fn(), prepareImage: vi.fn() }));
vi.mock('../src/publishing-media', () => ({ preparePublishingImage: fixtures.prepareImage }));
vi.mock('../src/api', async () => {
  const actual = await vi.importActual<typeof import('../src/api')>('../src/api');
  return { ...actual, request: fixtures.request };
});

const endpoint = '/api/admin/publishing';
const KeepAliveHost = defineComponent({ components: { PublishingCenter }, setup: () => ({ show: ref(true) }), template: '<button @click="show = !show">Switch view</button><KeepAlive><PublishingCenter v-if="show" /></KeepAlive>' });
const wrappers: VueWrapper[] = [];
let posts: PublishingPost[];
let status: PublishingStatus;
let tokens: number;
let mutationError: ApiError | null;
let translationResult: PublishingTranslation | null;

function post(overrides: Partial<PublishingPost> = {}): PublishingPost {
  return {
    id: 'post-1', revision: 1, title: 'أخبار إذاعة الريان', slug: 'station-news', summary: 'ملخص الخبر',
    body: 'نص الخبر الكامل من إذاعة الريان.', imageUrl: '', author: 'فريق الإذاعة',
    facebookCaption: '', instagramCaption: '', channels: ['website'], state: 'draft',
    scheduledAt: null, createdAt: '2026-12-11T10:00:00.000Z', updatedAt: '2026-12-11T10:00:00.000Z', deliveries: [],
    ...overrides,
  };
}

function button(wrapper: VueWrapper, text: string) {
  const result = wrapper.findAll('button').find(value => value.text() === text);
  if (!result) throw new Error(`Missing button: ${text}`);
  return result;
}

async function open(component: Component = PublishingCenter) {
  const wrapper = mount(component);
  wrappers.push(wrapper);
  await flushPromises();
  const sourceMode = wrapper.find('#publishing-mode-source');
  if (sourceMode.exists()) { await sourceMode.trigger('click'); await flushPromises(); }
  return wrapper;
}

async function select(wrapper: VueWrapper) {
  await wrapper.get('.publishing-post-list button').trigger('click');
  await flushPromises();
}

function writes() { return fixtures.request.mock.calls.filter(([, options]) => options?.method); }
function futureLocal(days = 2) { return publishingDateInput(new Date(Date.now() + days * 86400000).toISOString()); }
function delivered(channel: 'website' | 'facebook' | 'instagram' = 'website') {
  return { id: `delivery-${channel}`, channel, status: 'published' as const, attempts: 1, externalId: '123', publishedAt: '2026-12-11T10:00:00.000Z', publicUrl: channel === 'website' ? 'https://rayanfm.net/news/station-news/' : `https://www.${channel}.com/station/post/123`, error: null, containerId: null };
}
function cancelledDelivery() { return { ...delivered(), status: 'cancelled' as const, publicUrl: null, externalId: null, publishedAt: null }; }
function translation(overrides: Partial<PublishingTranslation> = {}): PublishingTranslation {
  return { language: 'en', title: 'News from Rayan FM', summary: 'An update from the station.', body: 'Read the station announcement. Call +963 940 780 144 or visit https://rayanfm.net/contact/.', author: 'فريق الإذاعة', status: 'current', ...overrides };
}
function generateTranslation(value: PublishingPost) {
  if (translationResult) { value.sourceLanguage = detectArticleLanguage(value); value.translation = structuredClone(translationResult); }
}

function newsroomAdmin(overrides: Partial<AdminSession> = {}) {
  const session: AdminSession = { email: 'admin@example.test', csrfToken: 'admin-draft-token', newsroomRole: 'manager',
    newsroomPermissions: ['newsroom.access', 'newsroom.posts.read', 'newsroom.posts.create', 'newsroom.posts.edit-own', 'newsroom.posts.breaking-direct'],
    newsroomCategories: ['breaking-news'], newsroomCanPublish: false, ...overrides };
  const fallback = fixtures.request.getMockImplementation()!;
  fixtures.request.mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/admin/session') return structuredClone(session);
    if (path === '/api/admin/newsroom/categories') return { categories: [{ id: 'breaking-news', nameEn: 'Breaking News', nameAr: 'أخبار عاجلة', ownerApproval: true, active: true, revision: 1 }] };
    if (path.startsWith('/api/admin/newsroom/reviewers?')) return { reviewers: [] };
    return fallback(path, options);
  });
  return session;
}

beforeEach(() => {
  posts = [post()];
  status = { enabled: true, channels: { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } }, expiry: { enabled: true, channels: { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } } } };
  tokens = 0;
  mutationError = null;
  translationResult = null;
  status.translation = { configured: true };
  fixtures.prepareImage.mockReset().mockResolvedValue(new File([new Uint8Array([255, 216, 255])], 'publication.jpg', { type: 'image/jpeg' }));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  window.history.replaceState(null, '', '/');
  fixtures.request.mockReset().mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: `token-${++tokens}` };
    if (path === `${endpoint}/status`) return structuredClone(status);
    if ((path === `${endpoint}/posts` || path.startsWith(`${endpoint}/posts?`)) && !options?.method) {
      const deleted = new URL(path, 'https://admin.rayanfm.net').searchParams.get('deleted') === '1';
      return { posts: structuredClone(posts.filter(value => Boolean(value.deletedAt) === deleted)) };
    }
    if (options?.method && mutationError) throw mutationError;
    if (path === '/api/admin/media' && options?.method === 'POST') return { image: '/media/prepared-photo.jpg' };
    const payload = options?.body ? JSON.parse(String(options.body)) : {};
    if (path === `${endpoint}/posts` && options?.method === 'POST') {
      const value = post({ ...payload, id: 'new-post', author: payload.author || '', revision: 1, state: 'draft' });
      generateTranslation(value);
      posts.unshift(value);
      return structuredClone(value);
    }
    const match = new RegExp(`^${endpoint}/posts/([^/]+)(?:/([^/]+))?$`).exec(path);
    if (!match) throw new Error(`Unexpected test request: ${path}`);
    const found = posts.find(value => value.id === decodeURIComponent(match[1]));
    if (!found) throw new ApiError(404, 'publishing_post_not_found');
    if (!options?.method) return structuredClone(found);
    if (payload.revision !== found.revision) throw new ApiError(409, 'publishing_revision_conflict');
    if (options.method === 'PUT') {
      const source = JSON.stringify([found.title, found.summary, found.body, found.author]);
      Object.assign(found, payload, { revision: found.revision + 1 });
      if (payload.translation) found.translation = { ...payload.translation, status: 'current' };
      else if (!found.translation || source !== JSON.stringify([found.title, found.summary, found.body, found.author])) generateTranslation(found);
    }
    else {
      const action = match[2];
      found.revision++;
      if (action === 'submit') found.state = 'review';
      if (action === 'return') { found.state = 'draft'; found.scheduledAt = null; found.deliveries = []; }
      if (action === 'delete') found.deletedAt = new Date().toISOString();
      if (action === 'restore') { found.deletedAt = null; found.state = 'cancelled'; }
      if (action === 'approve') found.state = 'approved';
      if (action === 'translate') { generateTranslation(found); if (['review', 'approved'].includes(found.state)) found.state = 'draft'; }
      if (action === 'schedule') {
        found.state = 'scheduled'; found.scheduledAt = payload.scheduledAt || new Date().toISOString();
        found.deliveries = found.channels.map(channel => ({ id: `${found.id}-${channel}`, channel, status: 'queued', attempts: 0, externalId: null, publicUrl: null, error: null, containerId: null }));
      }
      if (action === 'retry') found.deliveries.forEach(delivery => { if (delivery.status === 'failed') delivery.status = 'queued'; });
      if (action === 'expiry') {
        found.removeAt = payload.removeAt;
        found.deliveries.forEach(delivery => { if (delivery.status === 'published') { delivery.expiresAt = payload.removeAt; delivery.removalStatus = payload.removeAt ? 'pending' : 'cancelled'; } });
      }
      if (action === 'retry-removal') found.deliveries.forEach(delivery => { if (delivery.removalStatus === 'failed') delivery.removalStatus = 'pending'; });
      if (action === 'unpublish') {
        found.removeAt = new Date().toISOString();
        found.deliveries.forEach(delivery => {
          if (delivery.status === 'published' && delivery.removalStatus !== 'removed') { delivery.expiresAt = found.removeAt; delivery.removalStatus = 'pending'; }
          else if (['queued', 'waiting', 'failed'].includes(delivery.status)) delivery.status = 'cancelled';
        });
      }
      if (action === 'cancel') { found.state = 'cancelled'; found.deliveries.forEach(delivery => { if (delivery.status === 'queued') delivery.status = 'cancelled'; }); }
    }
    return structuredClone(found);
  });
});

afterEach(() => {
  wrappers.splice(0).forEach(wrapper => wrapper.unmount());
  vi.restoreAllMocks();
  window.history.replaceState(null, '', '/');
});

describe('Publishing Center', () => {
  it('opens saved articles as formatted visual content and preserves the exact source when switching modes without editing', async () => {
    const body = '## Report heading\n\nAn **original bold** statement.\n\n@[Report clip](https://youtu.be/abcdefghijk)\n\n';
    posts = [post({ body })];
    const host = document.createElement('div'); document.body.append(host);
    const wrapper = mount(PublishingCenter, { attachTo: host }); wrappers.push(wrapper);
    try {
      await flushPromises(); await select(wrapper);
      const visual = wrapper.get('#publishing-visual-body');
      expect(visual.isVisible()).toBe(true);
      expect(visual.get('h2').text()).toBe('Report heading');
      expect(visual.get('strong').text()).toBe('original bold');
      expect(visual.get('.article-video iframe').attributes('src')).toBe('https://www.youtube-nocookie.com/embed/abcdefghijk');
      expect(wrapper.get('#publishing-body').isVisible()).toBe(false);
      expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Draft');
      await wrapper.get('#publishing-mode-source').trigger('click'); await flushPromises();
      expect(wrapper.get('#publishing-mode-source').attributes('aria-pressed')).toBe('true');
      expect(wrapper.get('#publishing-body').attributes('style') || '').not.toContain('display: none');
      expect(wrapper.get('#publishing-body').isVisible()).toBe(true);
      expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
      await wrapper.get('#publishing-mode-visual').trigger('click'); await flushPromises();
      expect(wrapper.get('#publishing-visual-body').get('strong').text()).toBe('original bold');
      expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
      expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Draft');
      expect(writes()).toHaveLength(0);
    } finally { host.remove(); }
  });

  it('applies and removes bold on the actual visual selection through the toolbar', async () => {
    const body = 'A report';
    posts = [post({ body })];
    const wrapper = mount(PublishingCenter); wrappers.push(wrapper); await flushPromises(); await select(wrapper);
    const visualEditor = wrapper.getComponent(ArticleVisualEditor);
    await visualEditor.vm.restoreSelection({ from: 3, to: 9 });
    await button(wrapper, 'Bold').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-visual-body strong').text()).toBe('report');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'A **report**');
    expect(button(wrapper, 'Bold').attributes('aria-pressed')).toBe('true');
    expect(wrapper.find('.publishing-validation-summary').exists()).toBe(false);
    await button(wrapper, 'Bold').trigger('click'); await flushPromises();
    expect(wrapper.find('#publishing-visual-body strong').exists()).toBe(false);
    expect(wrapper.get('#publishing-visual-body').text()).toBe(body);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
    expect(posts[0].body).toBe(body);
    expect(writes()).toHaveLength(0);
  });

  it('inserts a working video embed directly into the visual article at its bookmarked selection', async () => {
    const body = 'Before the video.';
    const imageUrl = 'https://admin.rayanfm.net/media/featured.jpg';
    posts = [post({ body, imageUrl })];
    const wrapper = mount(PublishingCenter); wrappers.push(wrapper); await flushPromises(); await select(wrapper);
    await wrapper.getComponent(ArticleVisualEditor).vm.restoreSelection({ from: body.length + 1, to: body.length + 1 });
    await button(wrapper, 'Add video').trigger('click');
    await wrapper.get('#publishing-link-label').setValue('Report clip');
    await wrapper.get('#publishing-link-url').setValue('https://youtu.be/abcdefghijk');
    await button(wrapper, 'Insert video').trigger('click'); await flushPromises();
    const frame = wrapper.get('#publishing-visual-body .article-video iframe');
    expect(frame.attributes('src')).toBe('https://www.youtube-nocookie.com/embed/abcdefghijk');
    expect(frame.attributes('title')).toBe('Report clip');
    expect(frame.attributes('autoplay')).toBeUndefined();
    expect((wrapper.get('#publishing-body').element as HTMLTextAreaElement).value).toContain('@[Report clip](https://youtu.be/abcdefghijk)');
    expect(wrapper.get('#publishing-visual-body').text()).toContain(body);
    expect(wrapper.get('#publishing-image').element).toHaveProperty('value', imageUrl);
    expect(writes()).toHaveLength(0);
  });

  it.each(['review', 'approved', 'scheduled'] as const)('keeps visual article content and formatting readonly for a saved %s version', async state => {
    posts = [post({ state, ...(state === 'scheduled' ? { deliveries: [delivered()] } : {}) })];
    const wrapper = mount(PublishingCenter); wrappers.push(wrapper); await flushPromises(); await select(wrapper);
    expect(wrapper.get('#publishing-visual-body').attributes('contenteditable')).toBe('false');
    expect(button(wrapper, 'Bold').attributes('disabled')).toBeDefined();
    expect(button(wrapper, 'Add video').attributes('disabled')).toBeDefined();
    await button(wrapper, 'Bold').trigger('click');
    await button(wrapper, 'Add video').trigger('click');
    expect(wrapper.find('#publishing-link-editor').exists()).toBe(false);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', posts[0].body);
    expect(writes()).toHaveLength(0);
  });

  it.each(['en', 'ar'] as const)('lets an admin save a Breaking News draft from the visible editor action before owner approval in %s', async locale => {
    posts = [];
    const session = newsroomAdmin();
    const wrapper = mount(PublishingCenter, { props: { session, locale } }); wrappers.push(wrapper); await flushPromises();
    expect(wrapper.get('#newsroom-post-category').element).toHaveProperty('value', 'breaking-news');
    const approval = wrapper.get('.newsroom-workflow-fields input[type="checkbox"]');
    expect(approval.element).toHaveProperty('checked', true); expect(approval.attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain(locale === 'ar' ? 'يمكنك حفظ مسودة قبل طلب الموافقة.' : 'You can save a draft before requesting approval.');
    await wrapper.get('#publishing-title').setValue('Breaking News draft');
    await wrapper.get('#publishing-slug').setValue('breaking-draft');
    await wrapper.get('#publishing-body').setValue('A report awaiting editorial review.');
    const save = wrapper.get('.publishing-editor-toolbar button');
    expect(save.text()).toBe(locale === 'ar' ? 'حفظ المسودة' : 'Save draft');
    expect(save.attributes('disabled')).toBeUndefined();
    await save.trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe(`${endpoint}/posts`);
    const payload = JSON.parse(String(writes()[0][1].body));
    expect(payload.categoryId).toBe('breaking-news'); expect(payload.channels).toEqual(['website']);
    expect(posts[0].state).toBe('draft'); expect(posts[0].deliveries).toEqual([]);
    expect(wrapper.text()).toContain(locale === 'ar' ? 'تم حفظ المسودة. لم يُنشر شيء.' : 'Draft saved. Nothing has been published.');
  });

  it('explains a missing automatic-removal date beside the top draft action and preserves the unsaved content', async () => {
    posts = []; const session = newsroomAdmin();
    const wrapper = mount(PublishingCenter, { props: { session } }); wrappers.push(wrapper); await flushPromises();
    await wrapper.get('#publishing-title').setValue('Breaking News draft'); await wrapper.get('#publishing-slug').setValue('breaking-draft');
    await wrapper.get('#publishing-body').setValue('Keep this draft while a date is missing.');
    await wrapper.get('#publishing-removal-enabled').setValue(true);
    await wrapper.get('.publishing-editor-toolbar button').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(0);
    expect(wrapper.get('.publishing-validation-summary[role="alert"]').text()).toContain('Choose an exact future removal date within 365 days, or turn off automatic removal.');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'Keep this draft while a date is missing.');
    await wrapper.get('#publishing-removal-enabled').setValue(false);
    await wrapper.get('.publishing-editor-toolbar button').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1); expect(JSON.parse(String(writes()[0][1].body)).removeAt).toBeNull();
    expect(wrapper.find('.publishing-validation-summary').exists()).toBe(false);
  });

  it('lets a specifically permitted admin choose owner review for a Breaking News article', async () => {
    posts = []; const session = newsroomAdmin({ newsroomCanPublish: true, newsroomCanPublishBreakingNews: true });
    const wrapper = mount(PublishingCenter, { props: { session } }); wrappers.push(wrapper); await flushPromises();
    const approval = wrapper.get('.newsroom-workflow-fields input[type="checkbox"]');
    expect(approval.element).toHaveProperty('checked', false); expect(approval.attributes('disabled')).toBeUndefined();
    expect(wrapper.text()).toContain('You can publish Breaking News without owner approval.');
    await approval.setValue(true);
    await wrapper.get('#publishing-title').setValue('Send this Breaking News to the owner'); await wrapper.get('#publishing-slug').setValue('owner-reviewed-breaking');
    await wrapper.get('#publishing-body').setValue('The administrator explicitly requests owner approval.');
    await wrapper.get('.publishing-editor-toolbar button').trigger('click'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ categoryId: 'breaking-news', requireOwnerApproval: true });
  });

  it.each([
    { newsroomRole: 'admin' as const, newsroomCanPublish: false, newsroomCanPublishBreakingNews: true },
    { newsroomRole: 'admin' as const, newsroomCanPublish: true, newsroomCanPublishBreakingNews: false },
    { newsroomRole: 'writer' as const, newsroomPermissions: ['newsroom.access', 'newsroom.posts.read', 'newsroom.posts.create'], newsroomCanPublish: true, newsroomCanPublishBreakingNews: true },
  ])('keeps Breaking News owner approval mandatory without the capability and both publishing grants: %j', async access => {
    const session = newsroomAdmin(access);
    const wrapper = mount(PublishingCenter, { props: { session } }); wrappers.push(wrapper); await flushPromises();
    const approval = wrapper.get('.newsroom-workflow-fields input[type="checkbox"]');
    expect(approval.element).toHaveProperty('checked', true); expect(approval.attributes('disabled')).toBeDefined();
    expect(wrapper.text()).not.toContain('You can publish Breaking News without owner approval.');
  });

  it('keeps another category owner-gated for an admin with the Breaking News publishing privilege', async () => {
    const session = newsroomAdmin({ newsroomCategories: null, newsroomCanPublish: true, newsroomCanPublishBreakingNews: true });
    const fallback = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path === '/api/admin/newsroom/categories'
      ? Promise.resolve({ categories: [{ id: 'investigations', nameEn: 'Investigations', nameAr: 'تحقيقات', ownerApproval: true, active: true, revision: 1 }] })
      : fallback(path, options));
    const wrapper = mount(PublishingCenter, { props: { session } }); wrappers.push(wrapper); await flushPromises();
    const approval = wrapper.get('.newsroom-workflow-fields input[type="checkbox"]');
    expect(approval.element).toHaveProperty('checked', true); expect(approval.attributes('disabled')).toBeDefined();
    expect(wrapper.text()).not.toContain('You can publish Breaking News without owner approval.');
  });

  it('opens the independent hash section through the existing authenticated shell', async () => {
    window.history.replaceState(null, '', '/#/publishing');
    const wrapper = await open(App);
    expect(wrapper.get('nav a[href="#/publishing"]').attributes('aria-current')).toBe('page');
    expect(wrapper.get('.publishing-heading h1').text()).toBe('Newsroom');
    expect(fixtures.request.mock.calls.some(([path]) => path === '/api/admin/staff')).toBe(false);
    expect(writes()).toHaveLength(0);
  });

  it('loads saved content and real channel readiness without publishing or claiming analytics is a posting grant', async () => {
    status.channels.facebook.configured = false;
    status.channels.instagram.configured = false;
    const wrapper = await open();
    expect(wrapper.findAll('.publishing-channel-card')).toHaveLength(3);
    expect(wrapper.findAll('.publishing-connection').map(value => value.text())).toEqual(['Ready', 'Setup required', 'Setup required']);
    expect(wrapper.text()).toContain('Analytics access alone does not enable posting.');
    expect(wrapper.get('.publishing-post-list strong').text()).toBe(posts[0].title);
    expect(writes()).toHaveLength(0);
  });

  it('saves, reviews, approves and publishes only after explicit confirmation, with fresh CSRF for every action', async () => {
    posts = [];
    const wrapper = await open();
    await wrapper.get('#publishing-title').setValue('خبر جديد');
    await wrapper.get('#publishing-slug').setValue('new-radio-news');
    await wrapper.get('#publishing-body').setValue('تفاصيل الخبر الجديد.');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(wrapper.text()).toContain('Draft saved. Nothing has been published.');
    await button(wrapper, 'Submit for review').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-body').attributes('disabled')).toBeUndefined();
    expect(wrapper.get('#publishing-body').element.matches(':disabled')).toBe(true);
    await button(wrapper, 'Approve saved version').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(3);
    expect(button(wrapper, 'Publish now').attributes('disabled')).toBeDefined();
    await wrapper.get('.publishing-review-check input').setValue(true);
    await button(wrapper, 'Publish now').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(4);
    const action = writes().at(-1)!;
    expect(action[0]).toBe(`${endpoint}/posts/new-post/schedule`);
    expect(JSON.parse(action[1].body)).toEqual({ revision: 3, scheduledAt: null });
    expect(wrapper.get('.publishing-deliveries').text()).toContain('queued');
    expect(wrapper.text()).toContain('Publication queued.');
    for (const [index, write] of writes().entries()) {
      const position = fixtures.request.mock.calls.indexOf(write);
      expect(fixtures.request.mock.calls[position - 1][0]).toBe('/api/admin/session');
      expect(write[1].headers['X-CSRF-Token']).toBe(`token-${index + 2}`);
    }
  });

  it('keeps scheduling locked when publishing is disabled or a selected channel needs setup', async () => {
    posts = [post({ state: 'approved', channels: ['website', 'facebook'] })];
    status.channels.facebook.configured = false;
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('.publishing-review-check input').setValue(true);
    expect(button(wrapper, 'Publish now').attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('Complete setup for every selected channel');
    status.channels.facebook.configured = true;
    status.enabled = false;
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    await wrapper.get('.publishing-review-check input').setValue(true);
    expect(button(wrapper, 'Publish now').attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('Publishing is currently disabled.');
    expect(writes()).toHaveLength(0);
  });

  it('converts a reviewed Damascus publication time to UTC and requires review again when the time changes', async () => {
    posts = [post({ state: 'approved' })];
    const wrapper = await open(); await select(wrapper);
    const local = `${futureLocal(1).slice(0, 10)}T15:30`;
    await wrapper.get('.publishing-review-check input').setValue(true);
    await wrapper.get('#publishing-time').setValue(local);
    expect(button(wrapper, 'Schedule publication').attributes('disabled')).toBeDefined();
    await wrapper.get('.publishing-review-check input').setValue(true);
    await button(wrapper, 'Schedule publication').trigger('click'); await flushPromises();
    expect(JSON.parse(writes()[0][1].body)).toEqual({ revision: 1, scheduledAt: `${local.slice(0, 10)}T12:30:00.000Z` });
    expect(wrapper.get('.publishing-calendar').text()).toContain(posts[0].title);
    const when = new Intl.DateTimeFormat('en', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Damascus' }).format(new Date(posts[0].scheduledAt!));
    expect(wrapper.get('.publishing-notice').text()).toContain(`Publication scheduled for ${when} · As-Suwayda.`);
  });

  it('distinguishes an approved future schedule from delivery confirmation once its time arrives', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-12-29T16:58:00.000Z'));
    posts = [post({ state: 'scheduled', scheduledAt: '2026-12-29T17:02:00.000Z', deliveries: [{ ...cancelledDelivery(), status: 'queued', attempts: 0 }] })];
    const wrapper = await open(); await select(wrapper);
    const summary = wrapper.get('.publishing-publication-status');
    expect(summary.get('h3').text()).toBe('Approval complete');
    expect(summary.text()).toContain('Dec 29, 2026, 8:02 PM');
    expect(summary.text()).toContain('As-Suwayda');
    expect(summary.text()).toContain('Waiting for the scheduled publication time.');
    expect(summary.get('time').attributes('datetime')).toBe('2026-12-29T17:02:00.000Z');
    expect(wrapper.get('.publishing-deliveries li').text()).toContain('Waiting until Dec 29, 2026, 8:02 PM · As-Suwayda.');
    expect(wrapper.get('.publishing-deliveries li').text()).toContain('Attempts: 0');
    expect(wrapper.get('.publishing-readonly').text()).toContain('Content is locked while this publication is scheduled.');
    expect(wrapper.get('.publishing-readonly').text()).not.toContain('unpublished');
    expect(writes()).toHaveLength(0);

    now.mockReturnValue(Date.parse('2026-12-29T17:03:00.000Z'));
    await summary.get('button').trigger('click'); await flushPromises();
    expect(wrapper.get('.publishing-publication-status').text()).toContain('The scheduled time has arrived. Waiting for publication confirmation');
    expect(wrapper.get('.publishing-deliveries li').text()).toContain('The scheduled time has arrived. Waiting for publication confirmation');
    expect(wrapper.get('.publishing-deliveries li').text()).not.toContain('Waiting until');
    expect(posts[0].deliveries[0].status).toBe('queued');
    expect(writes()).toHaveLength(0);
  });

  it.each(['published', 'failed', 'uncertain'] as const)('keeps %s channel results separate from the pending schedule summary', async deliveryStatus => {
    posts = [post({ state: 'scheduled', scheduledAt: '2026-12-29T17:02:00.000Z', deliveries: [deliveryStatus === 'published' ? delivered() : { ...cancelledDelivery(), status: deliveryStatus }] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.find('.publishing-publication-status').exists()).toBe(false);
    expect(wrapper.get('.publishing-delivery-status').text()).toBe(deliveryStatus);
    expect(writes()).toHaveLength(0);
  });

  it('preserves an unsaved draft when the saved list is reloaded and blocks an overwrite on revision conflict', async () => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-body').setValue('نص خاص لم يتم حفظه.');
    posts[0].body = 'A newer saved version.';
    posts[0].revision = 2;
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'نص خاص لم يتم حفظه.');
    expect(wrapper.text()).toContain('Your unsaved draft is still here.');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'نص خاص لم يتم حفظه.');
    expect(wrapper.get('[role="alert"]').text()).toContain('This saved post changed');
    expect(button(wrapper, 'Save draft').attributes('disabled')).toBeDefined();
    expect(writes()).toHaveLength(1);
    await button(wrapper, 'Discard unsaved changes').trigger('click');
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'A newer saved version.');
    expect(button(wrapper, 'Save draft').attributes('disabled')).toBeUndefined();
  });

  it('does not replay a failed mutation when the session token rotates', async () => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-title').setValue('An edited draft');
    mutationError = new ApiError(403, 'csrf_token_invalid');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(wrapper.get('[role="alert"]').text()).toContain('Nothing will be repeated automatically.');
    expect(wrapper.find('a[href="/api/admin/login"]').exists()).toBe(false);
    expect(wrapper.get('#publishing-title').element).toHaveProperty('value', 'An edited draft');
  });

  it('shows per-channel partial results and blocks retry for uncertain delivery outcomes', async () => {
    posts = [post({ state: 'scheduled', channels: ['website', 'facebook', 'instagram'], deliveries: [
      { id: 'web', channel: 'website', status: 'published', attempts: 1, externalId: 'web-1', publicUrl: 'https://rayanfm.net/news/station-news/', error: null, containerId: null },
      { id: 'fb', channel: 'facebook', status: 'failed', attempts: 1, externalId: null, publicUrl: null, error: 'PRIVATE_PROVIDER_ERROR', containerId: null },
      { id: 'ig', channel: 'instagram', status: 'uncertain', attempts: 1, externalId: null, publicUrl: 'javascript:alert(1)', error: 'PRIVATE_TOKEN', containerId: 'container-1' },
    ] })];
    const wrapper = await open(); await select(wrapper);
    const results = wrapper.get('.publishing-deliveries');
    expect(results.text()).toContain('published'); expect(results.text()).toContain('failed'); expect(results.text()).toContain('uncertain');
    expect(button(wrapper, 'Retry failed deliveries').attributes('disabled')).toBeDefined();
    expect(results.findAll('a')).toHaveLength(1);
    expect(results.find('a[href^="javascript:"]').exists()).toBe(false);
    expect(wrapper.text()).not.toContain('PRIVATE_PROVIDER_ERROR'); expect(wrapper.text()).not.toContain('PRIVATE_TOKEN');
    expect(writes()).toHaveLength(0);
  });

  it('requires an owned public JPEG for Instagram and does not save an invalid draft', async () => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('.publishing-destinations input[value="instagram"]').setValue(true);
    await wrapper.get('#publishing-image').setValue('https://admin.rayanfm.net/media/portrait.webp');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.get('.publishing-field-error').text()).toContain('Instagram requires a public JPEG');
    expect(writes()).toHaveLength(0);
    await wrapper.get('#publishing-image').setValue('https://admin.rayanfm.net/media/public-photo.jpg');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(JSON.parse(writes()[0][1].body).channels).toEqual(['website', 'instagram']);
  });

  it('renders Arabic and HTML-looking content as escaped text in the preview', async () => {
    const wrapper = await open();
    await wrapper.get('#publishing-title').setValue('خبر عربي <img src=x onerror=alert(1)>');
    await wrapper.get('#publishing-body').setValue('مرحبا\n<script>window.privateData</script>');
    expect(wrapper.get('.publishing-preview h4').text()).toContain('<img src=x onerror=alert(1)>');
    expect(wrapper.get('.publishing-preview-copy').text()).toContain('<script>window.privateData</script>');
    expect(wrapper.get('#publishing-body').attributes('dir')).toBe('auto');
    expect(wrapper.get('.publishing-preview-copy').attributes('dir')).toBe('auto');
    expect(wrapper.find('.publishing-preview script').exists()).toBe(false);
    expect(wrapper.find('.publishing-preview img').exists()).toBe(false);
    expect(writes()).toHaveLength(0);
  });

  it('previews pasted Markdown immediately without changing the source or publishing it', async () => {
    const wrapper = await open(); await select(wrapper);
    const body = '## المهام والمسؤوليات\n\n**إعداد البرامج** و*كتابة المحتوى*.\n\n- البحث\n- إعداد اللقاءات\n\n> صوت المجتمع\n\n[التقديم](https://rayanfm.net/careers/)';
    await wrapper.get('#publishing-body').setValue(body);
    await wrapper.get('#publishing-body').trigger('paste'); await flushPromises();
    const preview = wrapper.get('.publishing-markdown');
    expect(preview.get('h2').text()).toBe('المهام والمسؤوليات');
    expect(preview.get('strong').text()).toBe('إعداد البرامج');
    expect(preview.get('em').text()).toBe('كتابة المحتوى');
    expect(preview.findAll('li').map(item => item.text())).toEqual(['البحث', 'إعداد اللقاءات']);
    expect(preview.get('blockquote').text()).toBe('صوت المجتمع');
    expect(preview.get('a').attributes('href')).toBe('https://rayanfm.net/careers/');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
    expect(wrapper.get('#publishing-markdown-check').text()).toContain('Markdown check passed');
    await button(wrapper, 'Facebook').trigger('click');
    await button(wrapper, 'Preview article').trigger('click'); await flushPromises();
    expect(button(wrapper, 'Website').attributes('aria-pressed')).toBe('true');
    expect(wrapper.get('.publishing-markdown h2').text()).toBe('المهام والمسؤوليات');
    expect(wrapper.get('#publishing-preview-title').attributes('tabindex')).toBe('-1');
    expect(writes()).toHaveLength(0);
  });

  it('offers line-specific Markdown suggestions without blocking a draft or rewriting pasted text', async () => {
    const wrapper = await open(); await select(wrapper);
    const body = '##Heading without a space\n\n```text\nUnclosed code block';
    await wrapper.get('#publishing-body').setValue(body);
    await button(wrapper, 'Check formatting').trigger('click');
    expect(wrapper.get('#publishing-markdown-check').classes()).toContain('has-issues');
    expect(wrapper.get('#publishing-markdown-check li').text()).toContain('Line');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(writes()[0][1].body).body).toBe(body);
    await wrapper.get('#publishing-body').setValue('## Heading\n\nA complete paragraph.');
    expect(wrapper.get('#publishing-markdown-check').text()).toContain('Markdown check passed');
  });

  it('formats selected article text and complete lines while keeping the caret and saved version intact', async () => {
    const body = 'مقدمة\n\nالمهام\n\nإعداد البرامج';
    posts = [post({ body })];
    const wrapper = await open(); await select(wrapper);
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    let start = body.indexOf('المهام');
    editor.setSelectionRange(start, start + 'المهام'.length);
    await button(wrapper, 'Heading').trigger('click'); await flushPromises();
    expect(editor.value).toBe(body.replace('المهام', '## المهام'));
    expect(wrapper.get('.publishing-markdown h2').text()).toBe('المهام');
    start = editor.value.indexOf('إعداد البرامج');
    editor.setSelectionRange(start, start + 'إعداد البرامج'.length);
    await wrapper.get('#publishing-body').trigger('keydown', { key: 'b', ctrlKey: true }); await flushPromises();
    expect(editor.value).toContain('**إعداد البرامج**');
    expect(editor.value.slice(editor.selectionStart, editor.selectionEnd)).toBe('إعداد البرامج');
    expect(wrapper.get('.publishing-markdown strong').text()).toBe('إعداد البرامج');
    expect(posts[0].body).toBe(body);
    expect(writes()).toHaveLength(0);
  });

  it('previews the exact default social caption and validates its effective length', async () => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('.publishing-destinations input[value="facebook"]').setValue(true);
    await button(wrapper, 'Facebook').trigger('click');
    expect(wrapper.get('.publishing-preview-copy').text()).toBe(`${posts[0].title}\n\n${posts[0].summary}`);
    await wrapper.get('#publishing-summary').setValue('');
    expect(wrapper.get('.publishing-preview-copy').text()).toBe(`${posts[0].title}\n\n${posts[0].body}`);
    await wrapper.get('#publishing-body').setValue('x'.repeat(5001));
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.text()).toContain('including its title and summary fallback, must stay within 5,000 characters');
    expect(writes()).toHaveLength(0);
    await wrapper.get('#publishing-facebook').setValue('  A shorter explicit caption.  ');
    expect(wrapper.get('.publishing-preview-copy').text()).toBe('A shorter explicit caption.');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1);
  });

  it('labels completed publications correctly and removes them from the upcoming calendar', async () => {
    posts = [post({ state: 'scheduled', scheduledAt: new Date().toISOString(), deliveries: [
      { id: 'web', channel: 'website', status: 'published', attempts: 1, externalId: 'web-1', publicUrl: 'https://rayanfm.net/news/station-news/', error: null, containerId: null },
    ] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('.publishing-post-list .publishing-state').text()).toBe('Published');
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Published');
    expect(wrapper.get('.publishing-calendar').text()).toContain('No publications scheduled.');
    expect(wrapper.find('.publishing-calendar ol').exists()).toBe(false);
  });

  it('does not offer cancellation after any channel has already published', async () => {
    posts = [post({ state: 'scheduled', channels: ['website', 'facebook'], scheduledAt: new Date().toISOString(), deliveries: [
      { id: 'web', channel: 'website', status: 'published', attempts: 1, externalId: 'web-1', publicUrl: 'https://rayanfm.net/news/station-news/', error: null, containerId: null },
      { id: 'fb', channel: 'facebook', status: 'queued', attempts: 0, externalId: null, publicUrl: null, error: null, containerId: null },
    ] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.findAll('button').some(value => value.text() === 'Cancel remaining deliveries')).toBe(false);
    expect(wrapper.get('.publishing-calendar').text()).toContain(posts[0].title);
    expect(writes()).toHaveLength(0);
  });

  it('can cancel a safe failed publication without trying another provider write', async () => {
    posts = [post({ state: 'scheduled', deliveries: [
      { id: 'web', channel: 'website', status: 'failed', attempts: 1, externalId: null, publicUrl: null, error: 'publishing_unavailable', containerId: null },
    ] })];
    const wrapper = await open(); await select(wrapper);
    await button(wrapper, 'Cancel remaining deliveries').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0]).toBe(`${endpoint}/posts/post-1/cancel`);
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Cancelled');
  });

  it('prepares a JPEG and uploads it with a fresh session while keeping the article draft', async () => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-body').setValue('My unsaved article stays here.');
    const original = new File(['local-image'], 'photo.png', { type: 'image/png' });
    const input = wrapper.get('#publishing-upload');
    Object.defineProperty(input.element, 'files', { configurable: true, value: [original] });
    await input.trigger('change'); await flushPromises();
    expect(fixtures.prepareImage).toHaveBeenCalledWith(original);
    expect(writes()).toHaveLength(1);
    const upload = writes()[0];
    expect(upload[0]).toBe('/api/admin/media');
    expect(upload[1].body).toBeInstanceOf(FormData);
    expect(upload[1].body.get('file').type).toBe('image/jpeg');
    expect(upload[1].headers['X-CSRF-Token']).toBe('token-2');
    expect(wrapper.get('#publishing-image').element).toHaveProperty('value', 'https://admin.rayanfm.net/media/prepared-photo.jpg');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'My unsaved article stays here.');
    expect(wrapper.text()).toContain('Save the draft to include this image. Nothing has been published.');
  });

  it('uploads a dropped featured image through the JPEG upload flow while preserving unsaved article content', async () => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-title').setValue('An unsaved article title');
    await wrapper.get('#publishing-body').setValue('Keep this unsaved article while its featured image uploads.');
    const original = new File(['dropped-image'], 'featured.webp', { type: 'image/webp' });
    const dropzone = wrapper.get('.publishing-image-dropzone');
    await dropzone.trigger('dragover');
    expect(dropzone.classes()).toContain('is-dragging');
    await dropzone.trigger('drop', { dataTransfer: { files: [original] } }); await flushPromises();
    expect(fixtures.prepareImage).toHaveBeenCalledTimes(1);
    expect(fixtures.prepareImage).toHaveBeenCalledWith(original);
    expect(writes()).toHaveLength(1);
    const upload = writes()[0];
    expect(upload[0]).toBe('/api/admin/media');
    expect(upload[1].body).toBeInstanceOf(FormData);
    expect(upload[1].body.get('file').type).toBe('image/jpeg');
    expect(upload[1].headers['X-CSRF-Token']).toBe('token-2');
    expect(wrapper.get('#publishing-image').element).toHaveProperty('value', 'https://admin.rayanfm.net/media/prepared-photo.jpg');
    expect(wrapper.get('#publishing-title').element).toHaveProperty('value', 'An unsaved article title');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'Keep this unsaved article while its featured image uploads.');
    expect(dropzone.classes()).not.toContain('is-dragging');
    expect(wrapper.text()).toContain('Save the draft to include this image. Nothing has been published.');
  });

  it('ignores a dropped image while the editor is still loading', async () => {
    let finishSession!: (session: AdminSession) => void;
    fixtures.request.mockImplementationOnce(() => new Promise<AdminSession>(resolve => { finishSession = resolve; }));
    const wrapper = mount(PublishingCenter); wrappers.push(wrapper);
    expect(wrapper.get('#publishing-upload').attributes('disabled')).toBeDefined();
    await wrapper.get('.publishing-image-dropzone').trigger('drop', {
      dataTransfer: { files: [new File(['dropped-image'], 'featured.png', { type: 'image/png' })] },
    });
    expect(fixtures.prepareImage).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
    finishSession({ email: 'rayanfm90.2@gmail.com', csrfToken: 'loaded-session' }); await flushPromises();
    expect(fixtures.prepareImage).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
  });

  it('ignores a dropped image for a read-only saved review version', async () => {
    posts = [post({ state: 'review' })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('#publishing-upload').attributes('disabled')).toBeDefined();
    await wrapper.get('.publishing-image-dropzone').trigger('drop', {
      dataTransfer: { files: [new File(['dropped-image'], 'featured.png', { type: 'image/png' })] },
    }); await flushPromises();
    expect(fixtures.prepareImage).not.toHaveBeenCalled();
    expect(writes()).toHaveLength(0);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', posts[0].body);
    expect(wrapper.get('#publishing-image').element).toHaveProperty('value', '');
  });

  it('keeps draft content and sends no upload when local image preparation fails', async () => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-title').setValue('A draft to preserve');
    fixtures.prepareImage.mockRejectedValueOnce(new Error('Choose a square or landscape publication image.'));
    const input = wrapper.get('#publishing-upload');
    Object.defineProperty(input.element, 'files', { configurable: true, value: [new File(['small-image'], 'small.jpg', { type: 'image/jpeg' })] });
    await input.trigger('change'); await flushPromises();
    expect(writes()).toHaveLength(0);
    expect(wrapper.get('#publishing-title').element).toHaveProperty('value', 'A draft to preserve');
    expect(wrapper.text()).toContain('Choose a square or landscape publication image.');
  });

  it('retains an unsaved draft across KeepAlive navigation without publishing or replacing it', async () => {
    const wrapper = mount(KeepAliveHost); wrappers.push(wrapper); await flushPromises();
    await wrapper.get('#publishing-title').setValue('A private unsaved draft');
    await button(wrapper, 'Switch view').trigger('click');
    expect(wrapper.find('#publishing-title').exists()).toBe(false);
    await button(wrapper, 'Switch view').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-title').element).toHaveProperty('value', 'A private unsaved draft');
    expect(writes()).toHaveLength(0);
  });

  it('aborts a hung mutation after a bounded deadline and never automatically replays it', async () => {
    vi.useFakeTimers();
    try {
      const wrapper = await open(); await select(wrapper);
      const original = fixtures.request.getMockImplementation()!;
      fixtures.request.mockImplementation((path: string, options?: RequestInit) => {
        if (options?.method === 'PUT') return new Promise((_resolve, reject) => {
          options.signal?.addEventListener('abort', () => reject(new ApiError(0, 'connection_failed')), { once: true });
        });
        return original(path, options);
      });
      await wrapper.get('#publishing-title').setValue('An article to preserve');
      await wrapper.get('form').trigger('submit');
      await vi.advanceTimersByTimeAsync(20001);
      expect(writes()[0][1].signal.aborted).toBe(false);
      await vi.advanceTimersByTimeAsync(190000);
      expect(writes()).toHaveLength(1);
      expect(writes()[0][1].signal.aborted).toBe(true);
      expect(wrapper.get('[role="alert"]').text()).toContain('The request could not be confirmed.');
      expect(wrapper.get('#publishing-title').element).toHaveProperty('value', 'An article to preserve');
      expect(button(wrapper, 'Reload saved list').attributes('disabled')).toBeUndefined();
      await vi.advanceTimersByTimeAsync(60000);
      expect(writes()).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });

  it('aborts reads on deactivation and ignores an obsolete list that arrives after returning', async () => {
    const original = fixtures.request.getMockImplementation()!;
    let finish!: (value: { posts: PublishingPost[] }) => void;
    let firstSignal: AbortSignal | undefined;
    let reads = 0;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => {
      if (path === `${endpoint}/posts` && !options?.method && reads++ === 0) {
        firstSignal = options?.signal as AbortSignal;
        return new Promise(resolve => { finish = resolve; });
      }
      return original(path, options);
    });
    const wrapper = mount(KeepAliveHost); wrappers.push(wrapper); await flushPromises();
    await button(wrapper, 'Switch view').trigger('click');
    expect(firstSignal?.aborted).toBe(true);
    posts[0].title = 'The latest saved list';
    await button(wrapper, 'Switch view').trigger('click'); await flushPromises();
    finish({ posts: [post({ title: 'An obsolete delayed list' })] }); await flushPromises();
    expect(wrapper.get('.publishing-post-list strong').text()).toBe('The latest saved list');
    expect(wrapper.text()).not.toContain('An obsolete delayed list');
    expect(writes()).toHaveLength(0);
  });

  it('rejects unsafe image references and cross-platform result links', () => {
    for (const image of ['http://admin.rayanfm.net/media/a.jpg', 'https://evil.example/media/a.jpg', 'https://admin.rayanfm.net/media/a.jpg?token=private', 'https://admin.rayanfm.net/media/a.svg', 'https://admin.rayanfm.net/media/a.JPG', `https://admin.rayanfm.net/media/${'a'.repeat(101)}.jpg`]) expect(publishingImage(image)).toBe(false);
    expect(publishingImage('https://admin.rayanfm.net/media/a.jpg', true)).toBe(true);
    expect(publishingPublicLink('https://www.instagram.com/p/ABC/', 'facebook')).toBeNull();
    expect(publishingPublicLink('https://www.facebook.com/160133870515753_1', 'facebook')).toBe('https://www.facebook.com/160133870515753_1');
  });

  it('appends older pages without duplicates or changes to the selected unsaved draft', async () => {
    const older = post({ id: 'older-post', title: 'An older publication', slug: 'older-publication' });
    const original = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => {
      if (path === `${endpoint}/posts` && !options?.method) return Promise.resolve({ posts: structuredClone(posts), total: 2, nextOffset: 100 });
      if (path === `${endpoint}/posts?offset=100`) return Promise.resolve({ posts: [post({ title: 'Duplicate list item' }), older, older], total: 2, nextOffset: null });
      return original(path, options);
    });
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-body').setValue('My unsaved draft must stay here.');
    expect(wrapper.get('.publishing-library .publishing-section-title').text()).toContain('1 / 2');
    await button(wrapper, 'Load older posts').trigger('click'); await flushPromises();
    expect(wrapper.findAll('.publishing-post-list li')).toHaveLength(2);
    expect(wrapper.get('.publishing-library .publishing-section-title').text()).toContain('2 / 2');
    expect(wrapper.get('.publishing-post-list button[aria-current="true"] strong').text()).toBe(posts[0].title);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'My unsaved draft must stay here.');
    expect(wrapper.text()).not.toContain('Duplicate list item');
    expect(wrapper.text()).toContain('An older publication');
    expect(wrapper.text()).toContain('Search and filters apply to the loaded posts.');
    expect(wrapper.find('.publishing-load-older').exists()).toBe(false);
    expect(fixtures.request.mock.calls.some(([path]) => path === `${endpoint}/posts?offset=100`)).toBe(true);
    expect(writes()).toHaveLength(0);
  });

  it('retains channel readiness and the current draft when the saved list is unavailable', async () => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-title').setValue('Keep this unsaved article');
    const original = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path === `${endpoint}/posts` && !options?.method
      ? Promise.reject(new ApiError(503, 'publishing_storage_unavailable')) : original(path, options));
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-title').element).toHaveProperty('value', 'Keep this unsaved article');
    expect(wrapper.get('[role="alert"]').text()).toContain('Saved publications are temporarily unavailable');
    expect(wrapper.findAll('.publishing-connection').map(value => value.text())).toEqual(['Ready', 'Ready', 'Ready']);
    expect(wrapper.findAll('.publishing-post-list li')).toHaveLength(1);
    expect(writes()).toHaveLength(0);
  });

  it('explains incomplete database setup without dropping the draft or requesting unavailable posts', async () => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-body').setValue('Keep the full article during setup.');
    status.storage = { ready: false, reason: 'migration_required' };
    status.enabled = false;
    fixtures.request.mockClear();
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('apply the pending CMS migration');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'Keep the full article during setup.');
    expect(button(wrapper, 'Save draft').attributes('disabled')).toBeDefined();
    expect(fixtures.request.mock.calls.map(([path]) => path)).toEqual(['/api/admin/session', `${endpoint}/status`]);
    delete status.storage;
    status.enabled = true;
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.find('[role="alert"]').exists()).toBe(false);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'Keep the full article during setup.');
    expect(button(wrapper, 'Save draft').attributes('disabled')).toBeUndefined();
    expect(writes()).toHaveLength(0);
  });

  it('keeps the loaded first page and draft when an older-page request fails', async () => {
    const original = fixtures.request.getMockImplementation()!;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => {
      if (path === `${endpoint}/posts` && !options?.method) return Promise.resolve({ posts: structuredClone(posts), total: 2, nextOffset: 100 });
      if (path === `${endpoint}/posts?offset=100`) throw new ApiError(0, 'connection_failed');
      return original(path, options);
    });
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-title').setValue('A draft kept during pagination');
    await button(wrapper, 'Load older posts').trigger('click'); await flushPromises();
    expect(wrapper.findAll('.publishing-post-list li')).toHaveLength(1);
    expect(wrapper.get('.publishing-post-list strong').text()).toBe(posts[0].title);
    expect(wrapper.get('#publishing-title').element).toHaveProperty('value', 'A draft kept during pagination');
    expect(wrapper.get('[role="alert"]').text()).toContain('The request could not be confirmed.');
    expect(button(wrapper, 'Load older posts').attributes('disabled')).toBeUndefined();
    expect(writes()).toHaveLength(0);
  });

  it('keeps existing posts without a removal date and saves an explicit null by default', async () => {
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('#publishing-removal-enabled').element).toHaveProperty('checked', false);
    expect(wrapper.find('#publishing-remove-at').exists()).toBe(false);
    expect(wrapper.text()).toContain('Never expires. This post stays published');
    expect(writes()).toHaveLength(0);
    await wrapper.get('#publishing-title').setValue('Saved without a deadline');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(writes()[0][1].body).removeAt).toBeNull();
  });

  it('saves a fixed Damascus removal date as UTC and clears it explicitly without publishing', async () => {
    const wrapper = await open(); await select(wrapper);
    const local = futureLocal();
    await wrapper.get('#publishing-removal-enabled').setValue(true);
    expect(wrapper.get('#publishing-remove-at').element).toHaveProperty('value', '');
    await wrapper.get('#publishing-remove-at').setValue(local);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(writes()[0][1].body).removeAt).toBe(publishingLocalIso(local));
    expect(wrapper.text()).toContain('As-Suwayda');
    await wrapper.get('#publishing-removal-enabled').setValue(false);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(writes()[1][1].body).removeAt).toBeNull();
    expect(writes().every(([path]) => path === `${endpoint}/posts/post-1`)).toBe(true);
  });

  it('requires a real future date within 365 days and rejects normalized invalid calendar dates', async () => {
    expect(publishingLocalIso('2027-02-30T12:00')).toBeNull();
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-removal-enabled').setValue(true);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.text()).toContain('Choose an exact future removal date within 365 days');
    await wrapper.get('#publishing-remove-at').setValue(futureLocal(-1));
    await wrapper.get('form').trigger('submit'); await flushPromises();
    await wrapper.get('#publishing-remove-at').setValue(futureLocal(367));
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(0);
  });

  it('clears previous approval when a removal policy is edited through the draft workflow', async () => {
    posts = [post({ state: 'approved' })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('#publishing-body').element.matches(':disabled')).toBe(true);
    await button(wrapper, 'Return to draft').trigger('click'); await flushPromises();
    await wrapper.get('#publishing-removal-enabled').setValue(true);
    await wrapper.get('#publishing-remove-at').setValue(futureLocal());
    expect(button(wrapper, 'Submit for review').attributes('disabled')).toBeDefined();
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.find('.publishing-schedule').exists()).toBe(false);
    expect(button(wrapper, 'Submit for review').attributes('disabled')).toBeUndefined();
    expect(writes().map(([path]) => path)).toEqual([`${endpoint}/posts/post-1/return`, `${endpoint}/posts/post-1`]);
  });

  it('shows the fixed date in final review and prevents scheduling after that removal date', async () => {
    posts = [post({ state: 'approved', removeAt: publishingLocalIso(futureLocal(2)) })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('.publishing-removal-summary').text()).not.toContain('Never expires');
    await wrapper.get('#publishing-time').setValue(futureLocal(3));
    await wrapper.get('.publishing-review-check input').setValue(true);
    await button(wrapper, 'Schedule publication').trigger('click'); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('removal date must be after the publication time');
    expect(writes()).toHaveLength(0);
    await wrapper.get('#publishing-time').setValue(futureLocal(1));
    expect(button(wrapper, 'Schedule publication').attributes('disabled')).toBeDefined();
    await wrapper.get('.publishing-review-check input').setValue(true);
    await button(wrapper, 'Schedule publication').trigger('click'); await flushPromises();
    expect(writes()[0][0]).toBe(`${endpoint}/posts/post-1/schedule`);
  });

  it('allows saving an unavailable removal policy but requires verified channel readiness for approval and publication', async () => {
    status.expiry!.channels.facebook.configured = false;
    posts = [post({ channels: ['website', 'facebook'] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.findAll('.publishing-removal-readiness').map(value => value.text())).toEqual(['Automatic removal: Available', 'Automatic removal: Setup required', 'Automatic removal: Available']);
    await wrapper.get('#publishing-removal-enabled').setValue(true);
    await wrapper.get('#publishing-remove-at').setValue(futureLocal());
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1);
    await button(wrapper, 'Submit for review').trigger('click'); await flushPromises();
    expect(button(wrapper, 'Approve saved version').attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('Complete removal setup');
    posts[0].state = 'approved';
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    await wrapper.get('.publishing-schedule .publishing-review-check input').setValue(true);
    expect(button(wrapper, 'Publish now').attributes('disabled')).toBeDefined();
    expect(writes()).toHaveLength(2);
  });

  it('updates an existing published removal policy with revision and fresh CSRF without republishing', async () => {
    posts = [post({ state: 'scheduled', scheduledAt: new Date(Date.now() - 86400000).toISOString(), deliveries: [delivered()] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('#publishing-body').element.matches(':disabled')).toBe(true);
    expect(wrapper.get('.publishing-removal-policy fieldset').attributes('disabled')).toBeUndefined();
    await wrapper.get('#publishing-policy-enabled').setValue(true);
    const local = futureLocal();
    await wrapper.get('#publishing-policy-remove-at').setValue(local);
    await button(wrapper, 'Save removal date').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0]).toBe(`${endpoint}/posts/post-1/expiry`);
    expect(JSON.parse(writes()[0][1].body)).toEqual({ revision: 1, removeAt: publishingLocalIso(local) });
    expect(writes()[0][1].headers['X-CSRF-Token']).toBe('token-2');
    expect(wrapper.text()).toContain('Publication content and delivery are unchanged');
    expect(posts[0].deliveries[0].status).toBe('published');
    await wrapper.get('#publishing-policy-enabled').setValue(false);
    await button(wrapper, 'Save removal date').trigger('click'); await flushPromises();
    expect(JSON.parse(writes()[1][1].body)).toEqual({ revision: 2, removeAt: null });
  });

  it('keeps unsaved published-post removal changes across reload and revision conflicts', async () => {
    posts = [post({ state: 'scheduled', deliveries: [delivered()] })];
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-policy-enabled').setValue(true);
    const local = futureLocal();
    await wrapper.get('#publishing-policy-remove-at').setValue(local);
    posts[0].revision++;
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-policy-remove-at').element).toHaveProperty('value', local);
    await button(wrapper, 'New draft').trigger('click');
    expect(wrapper.find('#publishing-policy-remove-at').exists()).toBe(true);
    await button(wrapper, 'Save removal date').trigger('click'); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('This saved post changed');
    expect(wrapper.get('#publishing-policy-remove-at').element).toHaveProperty('value', local);
    expect(button(wrapper, 'Save removal date').attributes('disabled')).toBeDefined();
    expect(writes()).toHaveLength(1);
  });

  it('separates expiry from publication and hides expired website links and calendar entries', async () => {
    const past = new Date(Date.now() - 60000).toISOString();
    posts = [post({ state: 'scheduled', scheduledAt: past, removeAt: past, deliveries: [
      { ...delivered(), expiresAt: past, removalStatus: 'pending' },
      { ...delivered('facebook'), removalStatus: 'uncertain', removalError: 'PRIVATE_PROVIDER_TOKEN' },
      { ...delivered('instagram'), removalStatus: 'manual_required' },
      { ...delivered(), id: 'failed-delivery', status: 'failed', publicUrl: null },
    ] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Unpublishing');
    expect(wrapper.get('.publishing-calendar').text()).toContain('No publications scheduled');
    expect(wrapper.find('a[href="https://rayanfm.net/news/station-news/"]').exists()).toBe(false);
    expect(wrapper.text()).toContain('Remove this post on the platform manually');
    expect(wrapper.text()).toContain('automatic retry is blocked');
    expect(wrapper.text()).not.toContain('PRIVATE_PROVIDER_TOKEN');
    expect(wrapper.get('.publishing-removal-policy fieldset').attributes('disabled')).toBeDefined();
    expect(button(wrapper, 'Retry failed deliveries').attributes('disabled')).toBeDefined();
    expect(wrapper.findAll('button').some(value => value.text() === 'Retry failed removals')).toBe(false);
    expect(publishingStateLabel(post({ state: 'scheduled', removeAt: past, deliveries: [{ ...delivered(), removalStatus: 'removed', removedAt: past }] }))).toBe('Removed');
    expect(writes()).toHaveLength(0);
  });

  it('locks removal changes while a publication request is in progress', async () => {
    posts = [post({ state: 'scheduled', deliveries: [{ ...delivered(), status: 'processing' }] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('.publishing-removal-policy fieldset').attributes('disabled')).toBeDefined();
    expect(button(wrapper, 'Save removal date').attributes('disabled')).toBeDefined();
    expect(writes()).toHaveLength(0);
  });

  it('retries only known failed removals while leaving uncertain and manual channel results intact', async () => {
    const past = new Date(Date.now() - 60000).toISOString();
    posts = [post({ state: 'scheduled', removeAt: past, channels: ['website', 'facebook', 'instagram'], deliveries: [
      { ...delivered(), removalStatus: 'failed', removalAttempts: 1, removalError: 'PRIVATE_FAILURE' },
      { ...delivered('facebook'), removalStatus: 'uncertain' },
      { ...delivered('instagram'), removalStatus: 'manual_required' },
    ] })];
    const wrapper = await open(); await select(wrapper);
    await button(wrapper, 'Retry failed removals').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0]).toBe(`${endpoint}/posts/post-1/retry-removal`);
    expect(JSON.parse(writes()[0][1].body)).toEqual({ revision: 1 });
    expect(posts[0].deliveries.map(delivery => delivery.removalStatus)).toEqual(['pending', 'uncertain', 'manual_required']);
    expect(posts[0].deliveries.every(delivery => delivery.status === 'published')).toBe(true);
    expect(wrapper.text()).not.toContain('PRIVATE_FAILURE');
  });

  it('returns a cancelled version to the same draft and requires a fresh review before publishing again', async () => {
    const previousRemoval = new Date(Date.now() - 60000).toISOString();
    posts = [post({ state: 'cancelled', scheduledAt: previousRemoval, removeAt: previousRemoval, deliveries: [cancelledDelivery()] })];
    const wrapper = await open(); await select(wrapper);
    await button(wrapper, 'Return to draft').trigger('click'); await flushPromises();
    expect(posts[0].id).toBe('post-1');
    expect(posts[0].state).toBe('draft');
    expect(posts[0].scheduledAt).toBeNull();
    expect(posts[0].deliveries).toEqual([]);
    expect(posts[0].removeAt).toBe(previousRemoval);
    expect(wrapper.text()).toContain('previous removal date has passed');
    await wrapper.get('#publishing-title').setValue('Revised cancelled article');
    await wrapper.get('#publishing-removal-enabled').setValue(false);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(writes().map(([path]) => path)).toEqual([`${endpoint}/posts/post-1/return`, `${endpoint}/posts/post-1`]);
    await button(wrapper, 'Submit for review').trigger('click'); await flushPromises();
    await button(wrapper, 'Approve saved version').trigger('click'); await flushPromises();
    expect(button(wrapper, 'Publish now').attributes('disabled')).toBeDefined();
    await wrapper.get('.publishing-schedule .publishing-review-check input').setValue(true);
    await button(wrapper, 'Publish now').trigger('click'); await flushPromises();
    expect(writes().at(-1)![0]).toBe(`${endpoint}/posts/post-1/schedule`);
    expect(posts[0].deliveries[0].status).toBe('queued');
    expect(posts[0].title).toBe('Revised cancelled article');
    expect(posts[0].removeAt).toBeNull();
  });

  it('shows reopen only for strictly stopped unpublished deliveries', async () => {
    const stopped = post({ state: 'scheduled', deliveries: [cancelledDelivery()] });
    expect(publishingCanReopen(stopped)).toBe(true);
    expect(publishingCanReopen(post({ state: 'cancelled' }))).toBe(true);
    expect(publishingCanReopen(post({ state: 'scheduled' }))).toBe(false);
    for (const delivery of [delivered(), { ...cancelledDelivery(), status: 'uncertain' as const }, { ...cancelledDelivery(), externalId: 'already-sent' },
      { ...cancelledDelivery(), publishedAt: new Date().toISOString() }, { ...cancelledDelivery(), removalStatus: 'cancelled' as const }]) {
      expect(publishingCanReopen(post({ state: 'cancelled', deliveries: [delivery] }))).toBe(false);
    }
    posts = [stopped];
    const wrapper = await open(); await select(wrapper);
    expect(button(wrapper, 'Return to draft').attributes('disabled')).toBeUndefined();
    expect(button(wrapper, 'Delete cancelled post').attributes('disabled')).toBeUndefined();
    expect(writes()).toHaveLength(0);
  });

  it('moves a cancelled post to Deleted only after confirmation and restores without publishing', async () => {
    posts = [post({ state: 'cancelled', deliveries: [cancelledDelivery()] })];
    const wrapper = await open(); await select(wrapper);
    await button(wrapper, 'Delete cancelled post').trigger('click');
    expect(wrapper.get('.publishing-delete-confirm').text()).toContain('does not publish or permanently erase');
    expect(writes()).toHaveLength(0);
    await button(wrapper, 'Keep cancelled post').trigger('click');
    expect(wrapper.find('.publishing-delete-confirm').exists()).toBe(false);
    await button(wrapper, 'Delete cancelled post').trigger('click');
    await button(wrapper, 'Move to Deleted').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0]).toBe(`${endpoint}/posts/post-1/delete`);
    expect(JSON.parse(writes()[0][1].body)).toEqual({ revision: 1 });
    expect(wrapper.find('.publishing-post-list').exists()).toBe(false);
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Deleted');
    expect(wrapper.get('#publishing-body').element.matches(':disabled')).toBe(true);
    await button(wrapper, 'Deleted').trigger('click'); await flushPromises();
    expect(fixtures.request.mock.calls.some(([path]) => path === `${endpoint}/posts?deleted=1`)).toBe(true);
    expect(wrapper.get('.publishing-post-list strong').text()).toBe(posts[0].title);
    await button(wrapper, 'Restore cancelled post').trigger('click'); await flushPromises();
    expect(posts[0].deletedAt).toBeNull();
    expect(posts[0].state).toBe('cancelled');
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Cancelled');
    expect(wrapper.find('.publishing-post-list').exists()).toBe(false);
    expect(writes().map(([path]) => path)).toEqual([`${endpoint}/posts/post-1/delete`, `${endpoint}/posts/post-1/restore`]);
    expect(writes().every(([, options]) => options.method === 'POST' && options.headers['X-CSRF-Token'])).toBe(true);
  });

  it('preserves unsaved removal changes when switching library views and fails stale delete safely', async () => {
    posts = [post({ state: 'scheduled', deliveries: [delivered()] })];
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-policy-enabled').setValue(true);
    const local = futureLocal();
    await wrapper.get('#publishing-policy-remove-at').setValue(local);
    await button(wrapper, 'Deleted').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-policy-remove-at').element).toHaveProperty('value', local);
    expect(wrapper.get('[role="alert"]').text()).toContain('unsaved changes before switching');
    expect(fixtures.request.mock.calls.some(([path]) => path === `${endpoint}/posts?deleted=1`)).toBe(false);
    await button(wrapper, 'Discard unsaved changes').trigger('click');
    posts[0] = post({ state: 'cancelled', deliveries: [cancelledDelivery()] });
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    await button(wrapper, 'Delete cancelled post').trigger('click');
    posts[0].revision++;
    await button(wrapper, 'Move to Deleted').trigger('click'); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('This saved post changed');
    expect(posts[0].deletedAt).toBeUndefined();
    expect(wrapper.get('.publishing-post-list strong').text()).toBe(posts[0].title);
    expect(writes()).toHaveLength(1);
  });

  it('labels future pending removal as Scheduled and a passed deadline as Awaiting cleanup', async () => {
    const future = new Date(Date.now() + 86400000).toISOString();
    posts = [post({ state: 'scheduled', removeAt: future, deliveries: [{ ...delivered(), removalStatus: 'pending', expiresAt: future }] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('.publishing-removal-result').text()).toBe('RemovalScheduled');
    expect(wrapper.text()).toContain('removal time has not arrived yet');
    expect(wrapper.text()).toContain('Results last checked');
    const past = new Date(Date.now() - 60000).toISOString();
    posts[0].removeAt = past; posts[0].deliveries[0].expiresAt = past;
    await button(wrapper, 'Refresh results').trigger('click'); await flushPromises();
    expect(wrapper.get('.publishing-removal-result').text()).toBe('RemovalAwaiting cleanup');
    expect(wrapper.text()).toContain('Awaiting the next background cleanup');
    expect(posts[0].deliveries[0].removalStatus).toBe('pending');
    expect(writes()).toHaveLength(0);
  });

  it('polls pending results only while active and clean, preserving dirty policy edits', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const intervals = vi.spyOn(window, 'setInterval');
    const clears = vi.spyOn(window, 'clearInterval');
    const future = new Date(Date.now() + 86400000).toISOString();
    posts = [post({ state: 'scheduled', removeAt: future, deliveries: [{ ...delivered(), removalStatus: 'pending', expiresAt: future }] })];
    const wrapper = await open(KeepAliveHost); await select(wrapper);
    const tick = intervals.mock.calls.at(-1)![0] as () => void;
    const reads = fixtures.request.mock.calls.length;
    tick(); await flushPromises();
    expect(fixtures.request.mock.calls.length).toBeGreaterThan(reads);
    const local = futureLocal(3);
    await wrapper.get('#publishing-policy-remove-at').setValue(local);
    const dirtyReads = fixtures.request.mock.calls.length;
    tick(); await flushPromises();
    expect(fixtures.request.mock.calls).toHaveLength(dirtyReads);
    expect(wrapper.get('#publishing-policy-remove-at').element).toHaveProperty('value', local);
    await button(wrapper, 'Switch view').trigger('click'); await flushPromises();
    expect(clears).toHaveBeenCalled();
    tick(); await flushPromises();
    expect(fixtures.request.mock.calls).toHaveLength(dirtyReads);
    await button(wrapper, 'Switch view').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-policy-remove-at').element).toHaveProperty('value', local);
    expect(writes()).toHaveLength(0);
  });

  it('keeps the successful policy notice and selected post during quiet result polling', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const intervals = vi.spyOn(window, 'setInterval');
    const future = new Date(Date.now() + 86400000).toISOString();
    posts = [post({ state: 'scheduled', removeAt: future, deliveries: [{ ...delivered(), removalStatus: 'pending', expiresAt: future }] })];
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-policy-remove-at').setValue(futureLocal(3));
    await button(wrapper, 'Save removal date').trigger('click'); await flushPromises();
    const notice = wrapper.get('.publishing-notice').text();
    const reads = fixtures.request.mock.calls.length;
    const tick = intervals.mock.calls.at(-1)![0] as () => void;
    tick(); await flushPromises();
    expect(fixtures.request.mock.calls.length).toBeGreaterThan(reads);
    expect(wrapper.get('.publishing-notice').text()).toBe(notice);
    expect(wrapper.get('.publishing-post-list button[aria-current="true"] strong').text()).toBe(posts[0].title);
    expect(writes()).toHaveLength(1);
  });

  it('confirms unpublishing, hides the website, and waits for removal before allowing a fresh draft and review', async () => {
    const originalBody = 'Published article retained while removal is pending.';
    const future = new Date(Date.now() + 86400000).toISOString();
    posts = [post({ state: 'scheduled', body: originalBody, channels: ['website', 'facebook'], removeAt: future,
      deliveries: [{ ...delivered(), removalStatus: 'pending', expiresAt: future }, { ...cancelledDelivery(), id: 'fb-queued', channel: 'facebook', status: 'queued' }] })];
    status.expiry!.channels.facebook.configured = false;
    const wrapper = await open(); await select(wrapper);
    expect(button(wrapper, 'Unpublish').attributes('disabled')).toBeUndefined();
    expect(wrapper.findAll('button').some(value => value.text() === 'Return to draft' || value.text() === 'Delete post')).toBe(false);
    await button(wrapper, 'Unpublish').trigger('click');
    expect(wrapper.get('.publishing-unpublish-confirm').text()).toContain('Withdraw published channels: Website');
    expect(wrapper.get('.publishing-unpublish-confirm').text()).toContain('Unfinished deliveries will be cancelled');
    expect(writes()).toHaveLength(0);
    await button(wrapper, 'Keep published').trigger('click');
    expect(wrapper.find('.publishing-unpublish-confirm').exists()).toBe(false);
    await button(wrapper, 'Unpublish').trigger('click');
    await button(wrapper, 'Confirm unpublish').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0]).toBe(`${endpoint}/posts/post-1/unpublish`);
    expect(JSON.parse(writes()[0][1].body)).toEqual({ revision: 1 });
    expect(writes()[0][1].headers['X-CSRF-Token']).toBe('token-2');
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Unpublishing');
    expect(wrapper.find('a[href="https://rayanfm.net/news/station-news/"]').exists()).toBe(false);
    expect(posts[0].deliveries[0].externalId).toBe('123');
    expect(posts[0].deliveries[1].status).toBe('cancelled');
    expect(posts[0].body).toBe(originalBody);
    expect(wrapper.findAll('button').some(value => value.text() === 'Return to draft' || value.text() === 'Delete post')).toBe(false);
    posts[0].deliveries[0].removalStatus = 'removed';
    posts[0].deliveries[0].removedAt = new Date().toISOString();
    await button(wrapper, 'Refresh results').trigger('click'); await flushPromises();
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Removed');
    expect(button(wrapper, 'Delete post').attributes('disabled')).toBeUndefined();
    await button(wrapper, 'Return to draft').trigger('click'); await flushPromises();
    expect(posts[0].id).toBe('post-1');
    expect(posts[0].state).toBe('draft');
    expect(posts[0].deliveries).toEqual([]);
    expect(wrapper.text()).toContain('previous removal date has passed');
    await wrapper.get('#publishing-title').setValue('Edited after confirmed removal');
    await wrapper.get('#publishing-removal-enabled').setValue(false);
    await wrapper.get('.publishing-destinations input[value="facebook"]').setValue(false);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    await button(wrapper, 'Submit for review').trigger('click'); await flushPromises();
    await button(wrapper, 'Approve saved version').trigger('click'); await flushPromises();
    expect(button(wrapper, 'Publish now').attributes('disabled')).toBeDefined();
    await wrapper.get('.publishing-schedule .publishing-review-check input').setValue(true);
    await button(wrapper, 'Publish now').trigger('click'); await flushPromises();
    expect(writes().filter(([path]) => path.endsWith('/schedule'))).toHaveLength(1);
    expect(posts[0].deliveries[0].id).not.toBe('delivery-website');
    expect(posts[0].deliveries[0].status).toBe('queued');
  });

  it('permits recoverable deletion and restoration only after confirmed external removal', async () => {
    const past = new Date(Date.now() - 60000).toISOString();
    posts = [post({ state: 'scheduled', removeAt: past, deliveries: [{ ...delivered(), removalStatus: 'removed', removedAt: past, publishedAt: past }] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.text()).toContain('Removal is confirmed for every previously published channel');
    await button(wrapper, 'Delete post').trigger('click');
    expect(writes()).toHaveLength(0);
    await button(wrapper, 'Move to Deleted').trigger('click'); await flushPromises();
    expect(posts[0].deletedAt).toBeTruthy();
    expect(posts[0].deliveries[0].externalId).toBe('123');
    expect(posts[0].deliveries[0].removedAt).toBe(past);
    await button(wrapper, 'Restore cancelled post').trigger('click'); await flushPromises();
    expect(posts[0].state).toBe('cancelled');
    expect(posts[0].deliveries[0].status).toBe('published');
    expect(posts[0].deliveries[0].removalStatus).toBe('removed');
    expect(button(wrapper, 'Return to draft').attributes('disabled')).toBeUndefined();
    expect(writes().map(([path]) => path)).toEqual([`${endpoint}/posts/post-1/delete`, `${endpoint}/posts/post-1/restore`]);
  });

  it('blocks edit/delete until removedAt is confirmed and all other deliveries are safely cancelled', async () => {
    const past = new Date(Date.now() - 60000).toISOString();
    const removed = { ...delivered(), removalStatus: 'removed' as const, removedAt: past };
    expect(publishingCanReopen(post({ state: 'scheduled', deliveries: [removed, cancelledDelivery()] }))).toBe(true);
    expect(publishingCanReopen(post({ state: 'scheduled', deliveries: [{ ...removed, removedAt: null }] }))).toBe(false);
    for (const status of ['queued', 'waiting', 'processing', 'failed', 'uncertain'] as const) {
      expect(publishingCanReopen(post({ state: 'scheduled', deliveries: [removed, { ...cancelledDelivery(), status }] }))).toBe(false);
    }
    for (const removalStatus of ['pending', 'processing', 'failed', 'uncertain', 'manual_required'] as const) {
      expect(publishingCanReopen(post({ state: 'scheduled', deliveries: [{ ...removed, removalStatus }] }))).toBe(false);
    }
    posts = [post({ state: 'scheduled', deliveries: [{ ...removed, removedAt: null }] })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.findAll('button').some(value => value.text() === 'Return to draft' || value.text() === 'Delete post')).toBe(false);
    expect(writes()).toHaveLength(0);
  });

  it('requires verified removal for each published target and blocks in-progress or uncertain outcomes', async () => {
    posts = [post({ state: 'scheduled', channels: ['website', 'facebook'], deliveries: [delivered(), delivered('facebook')] })];
    status.expiry!.channels.facebook.configured = false;
    const wrapper = await open(); await select(wrapper);
    expect(button(wrapper, 'Unpublish').attributes('disabled')).toBeDefined();
    expect(wrapper.text()).toContain('Complete removal setup for Facebook');
    expect(writes()).toHaveLength(0);
    expect(publishingCanUnpublish(post({ state: 'scheduled', deliveries: [delivered()] }))).toBe(true);
    expect(publishingCanUnpublish(post({ state: 'scheduled', deliveries: [] }))).toBe(false);
    for (const delivery of [{ ...delivered(), status: 'processing' as const }, { ...delivered(), status: 'uncertain' as const },
      { ...delivered(), removalStatus: 'processing' as const }, { ...delivered(), removalStatus: 'uncertain' as const }]) {
      expect(publishingCanUnpublish(post({ state: 'scheduled', deliveries: [delivered(), delivery] }))).toBe(false);
    }
  });

  it('preserves policy changes and does not replay a stale unpublish request', async () => {
    posts = [post({ state: 'scheduled', deliveries: [delivered()] })];
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-policy-enabled').setValue(true);
    const local = futureLocal();
    await wrapper.get('#publishing-policy-remove-at').setValue(local);
    expect(button(wrapper, 'Unpublish').attributes('disabled')).toBeDefined();
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-policy-remove-at').element).toHaveProperty('value', local);
    await button(wrapper, 'Discard unsaved changes').trigger('click');
    await button(wrapper, 'Unpublish').trigger('click');
    mutationError = new ApiError(409, 'publishing_revision_conflict');
    await button(wrapper, 'Confirm unpublish').trigger('click'); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('This saved post changed');
    expect(button(wrapper, 'Confirm unpublish').attributes('disabled')).toBeDefined();
    expect(posts[0].removeAt).toBeUndefined();
    expect(posts[0].deliveries[0].status).toBe('published');
    expect(writes()).toHaveLength(1);
  });

  it('pauses automatic result polling while the unpublish confirmation is open', async () => {
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(false);
    const intervals = vi.spyOn(window, 'setInterval');
    const future = new Date(Date.now() + 86400000).toISOString();
    posts = [post({ state: 'scheduled', removeAt: future, deliveries: [{ ...delivered(), removalStatus: 'pending', expiresAt: future }] })];
    const wrapper = await open(); await select(wrapper);
    await button(wrapper, 'Unpublish').trigger('click');
    const calls = fixtures.request.mock.calls.length;
    const tick = intervals.mock.calls.at(-1)![0] as () => void;
    tick(); await flushPromises();
    expect(fixtures.request.mock.calls).toHaveLength(calls);
    expect(wrapper.find('.publishing-unpublish-confirm').exists()).toBe(true);
    await button(wrapper, 'Keep published').trigger('click');
    tick(); await flushPromises();
    expect(fixtures.request.mock.calls.length).toBeGreaterThan(calls);
    expect(posts[0].removeAt).toBe(future);
    expect(writes()).toHaveLength(0);
  });

  it('blocks withdrawal and reuse of any published row without its complete platform receipt', async () => {
    const past = new Date(Date.now() - 60000).toISOString();
    for (const missing of [{ publishedAt: null }, { externalId: null }, { publishedAt: '' }, { externalId: '' }]) {
      const malformed = { ...delivered(), ...missing };
      expect(publishingCanUnpublish(post({ state: 'scheduled', deliveries: [malformed] }))).toBe(false);
      expect(publishingCanUnpublish(post({ state: 'scheduled', deliveries: [delivered('facebook'), malformed] }))).toBe(false);
      expect(publishingCanReopen(post({ state: 'scheduled', deliveries: [{ ...malformed, removalStatus: 'removed', removedAt: past }] }))).toBe(false);
    }
    posts = [post({ state: 'scheduled', deliveries: [{ ...delivered(), externalId: null }] })];
    const wrapper = await open(); await select(wrapper);
    expect(button(wrapper, 'Unpublish').attributes('disabled')).toBeDefined();
    posts[0].deliveries[0].removalStatus = 'removed';
    posts[0].deliveries[0].removedAt = past;
    await button(wrapper, 'Refresh results').trigger('click'); await flushPromises();
    expect(wrapper.findAll('button').some(value => value.text() === 'Return to draft' || value.text() === 'Delete post')).toBe(false);
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).not.toBe('Removed');
    expect(writes()).toHaveLength(0);
  });

  it('inserts an article image at the selected text and previews it without replacing the featured image', async () => {
    const body = 'تمهيد\n\nصورة التقرير\n\nختام';
    const imageUrl = 'https://admin.rayanfm.net/media/featured.jpg';
    posts = [post({ body, imageUrl })];
    const wrapper = await open(); await select(wrapper);
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    const start = body.indexOf('صورة التقرير');
    editor.setSelectionRange(start, start + 'صورة التقرير'.length);
    await button(wrapper, 'Add image').trigger('click');
    expect(wrapper.get('#publishing-link-label').element).toHaveProperty('value', 'صورة التقرير');
    await wrapper.get('#publishing-link-url').setValue('https://images.example.test/report.jpg');
    expect(button(wrapper, 'Add image').attributes('type')).toBe('button');
    expect(button(wrapper, 'Insert image').attributes('type')).toBe('button');
    await button(wrapper, 'Insert image').trigger('click'); await flushPromises();
    const markup = '![صورة التقرير](https://images.example.test/report.jpg)';
    const expected = `تمهيد\n\n${markup}\n\nختام`;
    expect(editor.value).toBe(expected);
    expect(editor.selectionStart).toBeGreaterThanOrEqual(start + markup.length);
    expect(editor.selectionEnd).toBe(editor.selectionStart);
    const image = wrapper.get('.publishing-preview-copy img.article-image');
    expect(image.attributes('src')).toBe('https://images.example.test/report.jpg');
    expect(image.attributes('alt')).toBe('صورة التقرير');
    expect(wrapper.get('#publishing-image').element).toHaveProperty('value', imageUrl);
    expect(writes()).toHaveLength(0);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(String(writes()[0][1].body))).toMatchObject({ body: expected, imageUrl });
  });

  it.each([
    { title: 'Interview recording', url: 'https://www.youtube.com/watch?v=abcdefghijk', element: 'iframe' },
    { title: 'Field report', url: 'https://media.example.test/report.mp4', element: 'video' },
  ])('inserts and previews a $element video between article paragraphs', async ({ title, url, element }) => {
    const body = 'Before the video.\n\nAfter the video.';
    posts = [post({ body })];
    const wrapper = await open(); await select(wrapper);
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    const position = body.indexOf('After');
    editor.setSelectionRange(position, position);
    await button(wrapper, 'Add video').trigger('click');
    await wrapper.get('#publishing-link-label').setValue(title);
    await wrapper.get('#publishing-link-url').setValue(url);
    expect(button(wrapper, 'Add video').attributes('type')).toBe('button');
    expect(button(wrapper, 'Insert video').attributes('type')).toBe('button');
    await button(wrapper, 'Insert video').trigger('click'); await flushPromises();
    expect(editor.value).toContain(`@[${title}](`);
    expect(editor.value).toMatch(/^Before the video\.\n\n@\[[^\]]+\]\(https:\/\/[^\n]+\)\n\nAfter the video\.$/);
    const preview = wrapper.get(`.publishing-preview-copy .article-video ${element}`);
    if (element === 'iframe') {
      const source = preview.attributes('src');
      if (!source) throw new Error('The video iframe must have an embed source.');
      const embed = new URL(source);
      expect(['www.youtube-nocookie.com', 'www.youtube.com']).toContain(embed.hostname);
      expect(embed.pathname).toBe('/embed/abcdefghijk');
      expect(preview.attributes('title')).toBe(title);
    } else {
      expect(preview.html()).toContain(url);
      expect(preview.attributes('controls')).toBeDefined();
    }
    expect(preview.attributes('autoplay')).toBeUndefined();
    expect(writes()).toHaveLength(0);
  });

  it('opens the video controls beside the toolbar and focuses the required URL before its optional title', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const wrapper = mount(PublishingCenter, { attachTo: host }); wrappers.push(wrapper);
    try {
      await flushPromises(); await select(wrapper);
      await button(wrapper, 'Add video').trigger('click'); await flushPromises();
      const panel = wrapper.get('#publishing-link-editor');
      const editor = wrapper.get('#publishing-body');
      expect(panel.element.compareDocumentPosition(editor.element) & window.Node.DOCUMENT_POSITION_FOLLOWING).not.toBe(0);
      expect(document.activeElement).toBe(wrapper.get('#publishing-link-url').element);
      expect(wrapper.get('#publishing-link-label').element).toHaveProperty('value', '');
      expect(writes()).toHaveLength(0);
    } finally { host.remove(); }
  });

  it.each([
    { url: 'https://youtu.be/abcdefghijk', selector: 'iframe', source: 'https://www.youtube-nocookie.com/embed/abcdefghijk' },
    { url: 'https://media.example.test/report.webm', selector: 'video source', source: 'https://media.example.test/report.webm' },
  ])('previews a valid $selector in the video handler before insertion and removes it for an invalid URL', async ({ url, selector, source }) => {
    const wrapper = await open(); await select(wrapper);
    const original = posts[0].body;
    await button(wrapper, 'Add video').trigger('click');
    await wrapper.get('#publishing-link-label').setValue('Report recording');
    await wrapper.get('#publishing-link-url').setValue(url);
    const preview = wrapper.get(`#publishing-link-editor .publishing-insertion-preview ${selector}`);
    expect(preview.attributes('src')).toBe(source);
    expect(wrapper.find('#publishing-link-editor .publishing-insertion-preview [autoplay]').exists()).toBe(false);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', original);
    expect(writes()).toHaveLength(0);
    await wrapper.get('#publishing-link-url').setValue('https://youtube.com.evil.test/watch?v=abcdefghijk');
    expect(wrapper.find('#publishing-link-editor .publishing-insertion-preview iframe, #publishing-link-editor .publishing-insertion-preview video').exists()).toBe(false);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', original);
    expect(writes()).toHaveLength(0);
  });

  it.each(['Cancel', 'Escape'])('dismisses pending video controls with %s while preserving the article and selected text', async action => {
    const body = 'Before the selected report text. After the selected text.';
    posts = [post({ body })];
    const wrapper = await open(); await select(wrapper);
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    const start = body.indexOf('report'), end = start + 'report'.length;
    editor.setSelectionRange(start, end);
    await button(wrapper, 'Add video').trigger('click');
    await wrapper.get('#publishing-link-url').setValue('https://youtu.be/abcdefghijk');
    if (action === 'Cancel') await button(wrapper, 'Cancel').trigger('click');
    else await wrapper.get('#publishing-link-url').trigger('keydown', { key: 'Escape' });
    await flushPromises();
    expect(wrapper.find('#publishing-link-editor').exists()).toBe(false);
    expect(editor.value).toBe(body);
    expect(editor.selectionStart).toBe(start); expect(editor.selectionEnd).toBe(end);
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toBe('Draft');
    expect(writes()).toHaveLength(0);
  });

  it('keeps a media handler open when Escape is pressed during an image upload', async () => {
    const wrapper = await open(); await select(wrapper);
    const body = posts[0].body;
    await button(wrapper, 'Add image').trigger('click');
    let finishPreparation!: (file: File) => void;
    fixtures.prepareImage.mockImplementationOnce(() => new Promise<File>(resolve => { finishPreparation = resolve; }));
    const input = wrapper.get('#publishing-inline-upload');
    Object.defineProperty(input.element, 'files', { configurable: true, value: [new File(['image'], 'report.png', { type: 'image/png' })] });
    await input.trigger('change');
    expect(button(wrapper, 'Cancel').attributes('disabled')).toBeDefined();
    await wrapper.get('#publishing-link-editor').trigger('keydown', { key: 'Escape' });
    expect(wrapper.find('#publishing-link-editor').exists()).toBe(true);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
    expect(writes()).toHaveLength(0);
    finishPreparation(new File(['prepared'], 'report.jpg', { type: 'image/jpeg' })); await flushPromises();
    expect(wrapper.get('#publishing-link-url').element).toHaveProperty('value', 'https://admin.rayanfm.net/media/prepared-photo.jpg');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
    await wrapper.get('#publishing-link-url').trigger('keydown', { key: 'Escape' }); await flushPromises();
    expect(wrapper.find('#publishing-link-editor').exists()).toBe(false);
    expect(writes()).toHaveLength(1); expect(writes()[0][0]).toBe('/api/admin/media');
  });

  it('uploads an inline image without changing the article or featured image until explicit insertion', async () => {
    const imageUrl = 'https://admin.rayanfm.net/media/featured.jpg';
    posts = [post({ imageUrl })];
    const wrapper = await open(); await select(wrapper);
    const body = 'Keep my unsaved article while preparing its inline image.';
    await wrapper.get('#publishing-body').setValue(body);
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    editor.setSelectionRange(body.length, body.length);
    await button(wrapper, 'Add image').trigger('click');
    await wrapper.get('#publishing-link-label').setValue('Studio photo');
    const original = new File(['inline-image'], 'studio.png', { type: 'image/png' });
    const input = wrapper.get('#publishing-inline-upload');
    Object.defineProperty(input.element, 'files', { configurable: true, value: [original] });
    await input.trigger('change'); await flushPromises();
    expect(fixtures.prepareImage).toHaveBeenCalledWith(original);
    expect(writes()).toHaveLength(1);
    expect(writes()[0][0]).toBe('/api/admin/media');
    expect(writes()[0][1].body.get('file').type).toBe('image/jpeg');
    expect(wrapper.get('#publishing-link-url').element).toHaveProperty('value', 'https://admin.rayanfm.net/media/prepared-photo.jpg');
    expect(editor.value).toBe(body);
    expect(wrapper.get('#publishing-image').element).toHaveProperty('value', imageUrl);
    await button(wrapper, 'Insert image').trigger('click'); await flushPromises();
    expect(editor.value).toBe(`${body}\n\n![Studio photo](https://admin.rayanfm.net/media/prepared-photo.jpg)`);
    expect(wrapper.get('#publishing-image').element).toHaveProperty('value', imageUrl);
    expect(writes()).toHaveLength(1);
  });

  it('keeps an inline image insertion intact when its local upload preparation fails', async () => {
    const wrapper = await open(); await select(wrapper);
    const body = posts[0].body;
    await button(wrapper, 'Add image').trigger('click');
    await wrapper.get('#publishing-link-label').setValue('A saved description');
    fixtures.prepareImage.mockRejectedValueOnce(new Error('Choose an image at least 320 pixels wide.'));
    const input = wrapper.get('#publishing-inline-upload');
    Object.defineProperty(input.element, 'files', { configurable: true, value: [new File(['small'], 'small.jpg', { type: 'image/jpeg' })] });
    await input.trigger('change'); await flushPromises();
    expect(wrapper.get('#publishing-link-error').text()).toContain('Choose an image at least 320 pixels wide.');
    expect(wrapper.get('#publishing-link-label').element).toHaveProperty('value', 'A saved description');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
    expect(wrapper.get('#publishing-image').element).toHaveProperty('value', '');
    expect(writes()).toHaveLength(0);
  });

  it.each([
    { kind: 'image', urls: ['javascript:alert(1)', 'http://example.test/photo.jpg', 'https://example.test/payload.svg', 'https://user:secret@example.test/photo.jpg'] },
    { kind: 'video', urls: ['data:video/mp4,payload', 'http://example.test/movie.mp4', 'https://example.test/embed', 'https://youtube.com.evil.test/watch?v=abcdefghijk'] },
  ])('rejects unsafe or unsupported $kind URLs without changing article text', async ({ kind, urls }) => {
    const wrapper = await open(); await select(wrapper);
    const body = posts[0].body;
    await button(wrapper, `Add ${kind}`).trigger('click');
    for (const url of urls) {
      await wrapper.get('#publishing-link-url').setValue(url);
      await button(wrapper, `Insert ${kind}`).trigger('click'); await flushPromises();
      expect(wrapper.get('#publishing-link-error').text().length).toBeGreaterThan(0);
      expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
    }
    expect(writes()).toHaveLength(0);
  });

  it('preserves a pending media insertion during reload and blocks saving or inserting at an obsolete selection', async () => {
    const wrapper = await open(); await select(wrapper);
    const body = posts[0].body;
    await button(wrapper, 'Add image').trigger('click');
    await wrapper.get('#publishing-link-label').setValue('Unsaved image description');
    await wrapper.get('#publishing-link-url').setValue('https://images.example.test/story.jpg');
    posts[0].body = 'Newer saved version'; posts[0].revision++;
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-link-label').element).toHaveProperty('value', 'Unsaved image description');
    expect(wrapper.get('#publishing-link-url').element).toHaveProperty('value', 'https://images.example.test/story.jpg');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.get('#publishing-link-error').text()).toMatch(/insert or cancel/i);
    expect(writes()).toHaveLength(0);
    const newerBody = `${body} A new paragraph added while the image panel is open.`;
    await wrapper.get('#publishing-body').setValue(newerBody);
    await button(wrapper, 'Insert image').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-link-error').text()).toMatch(/article changed/i);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', newerBody);
    expect(wrapper.find('.publishing-preview-copy img').exists()).toBe(false);
    expect(writes()).toHaveLength(0);
  });

  it.each(['image', 'video'])('keeps the article limit when inserting a $kind', async kind => {
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-body').setValue('x'.repeat(20000));
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    editor.setSelectionRange(20000, 20000);
    await button(wrapper, `Add ${kind}`).trigger('click');
    await wrapper.get('#publishing-link-url').setValue(kind === 'image' ? 'https://images.example.test/photo.jpg' : 'https://media.example.test/report.mp4');
    await button(wrapper, `Insert ${kind}`).trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-link-error').text()).toContain('20,000');
    expect(editor.value).toHaveLength(20000);
    expect(writes()).toHaveLength(0);
  });

  it.each(['review', 'approved', 'scheduled'] as const)('keeps article media controls disabled for a saved %s version', async state => {
    posts = [post({ state, ...(state === 'scheduled' ? { deliveries: [delivered()] } : {}) })];
    const wrapper = await open(); await select(wrapper);
    for (const name of ['Add image', 'Add video']) {
      const action = button(wrapper, name);
      expect(action.attributes('disabled')).toBeDefined();
      expect(action.element.matches(':disabled')).toBe(true);
      await action.trigger('click');
      expect(wrapper.find('#publishing-link-editor').exists()).toBe(false);
    }
    expect(writes()).toHaveLength(0);
  });

  it('inserts a named link around selected Arabic text and preserves surrounding paragraphs and caret', async () => {
    const body = 'تمهيد\n\nاقرأ البيان\n\nختام';
    posts = [post({ body })];
    const wrapper = await open(); await select(wrapper);
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    const start = body.indexOf('البيان');
    editor.setSelectionRange(start, start + 'البيان'.length);
    await button(wrapper, 'Add link').trigger('click');
    expect(wrapper.get('#publishing-link-label').element).toHaveProperty('value', 'البيان');
    await wrapper.get('#publishing-link-url').setValue('https://example.com/news?lang=ar#details');
    expect(button(wrapper, 'Add link').attributes('type')).toBe('button');
    expect(button(wrapper, 'Insert link').attributes('type')).toBe('button');
    expect(button(wrapper, 'Cancel link').attributes('type')).toBe('button');
    await button(wrapper, 'Insert link').trigger('click'); await flushPromises();
    const markup = '[البيان](https://example.com/news?lang=ar#details)';
    expect(editor.value).toBe(body.slice(0, start) + markup + body.slice(start + 'البيان'.length));
    expect(editor.selectionStart).toBe(start + markup.length);
    expect(editor.selectionEnd).toBe(editor.selectionStart);
    const anchor = wrapper.get('.publishing-preview-copy a');
    expect(anchor.text()).toBe('البيان');
    expect(anchor.attributes('href')).toBe('https://example.com/news?lang=ar#details');
    expect(anchor.attributes('target')).toBe('_blank');
    expect(anchor.attributes('rel')).toBe('noopener noreferrer');
    expect(writes()).toHaveLength(0);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(writes()[0][1].body).body).toBe(body.slice(0, start) + markup + body.slice(start + 'البيان'.length));
  });

  it('inserts a URL without a label at the end and keeps blank paragraphs', async () => {
    const body = 'تفاصيل الخبر\n\n';
    posts = [post({ body })];
    const wrapper = await open(); await select(wrapper);
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    editor.setSelectionRange(body.length, body.length);
    await button(wrapper, 'Add link').trigger('click');
    await wrapper.get('#publishing-link-url').setValue('https://example.com/read');
    await button(wrapper, 'Insert link').trigger('click'); await flushPromises();
    expect(editor.value).toBe(`${body}https://example.com/read`);
    expect(wrapper.get('.publishing-preview-copy a').text()).toBe('https://example.com/read');
    expect(writes()).toHaveLength(0);
  });

  it('rejects unsafe targets, invalid labels, stale selections and links exceeding the article limit', async () => {
    const wrapper = await open(); await select(wrapper);
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    const body = editor.value;
    editor.setSelectionRange(body.length, body.length);
    await button(wrapper, 'Add link').trigger('click');
    for (const url of ['javascript:alert(1)', 'data:text/html,hello', 'https://user:secret@example.com/', 'https://example.com/bad path', 'https://example.com\\bad']) {
      await wrapper.get('#publishing-link-url').setValue(url);
      await button(wrapper, 'Insert link').trigger('click');
      expect(wrapper.get('#publishing-link-error').text()).toContain('full http:// or https:// URL');
      expect(editor.value).toBe(body);
    }
    await wrapper.get('#publishing-link-url').setValue('https://example.com/safe');
    await wrapper.get('#publishing-link-label').setValue('[invalid label]');
    await button(wrapper, 'Insert link').trigger('click');
    expect(wrapper.get('#publishing-link-error').text()).toContain('readable label on one line');
    await wrapper.get('#publishing-link-label').setValue('Safe label');
    await wrapper.get('#publishing-body').setValue(`${body} Updated while link form is open.`);
    await button(wrapper, 'Insert link').trigger('click');
    expect(wrapper.get('#publishing-link-error').text()).toContain('article changed');
    expect(editor.value).toBe(`${body} Updated while link form is open.`);
    await button(wrapper, 'Cancel link').trigger('click');
    await wrapper.get('#publishing-body').setValue('x'.repeat(20000));
    editor.setSelectionRange(20000, 20000);
    await button(wrapper, 'Add link').trigger('click');
    await wrapper.get('#publishing-link-url').setValue('https://example.com/safe');
    await button(wrapper, 'Insert link').trigger('click');
    expect(wrapper.get('#publishing-link-error').text()).toContain('20,000 character limit');
    expect(editor.value).toHaveLength(20000);
    expect(writes()).toHaveLength(0);
  });

  it('preserves a pending link form across reload and navigation and prevents saving it accidentally', async () => {
    const wrapper = await open(); await select(wrapper);
    await button(wrapper, 'Add link').trigger('click');
    await wrapper.get('#publishing-link-label').setValue('اقرأ المزيد');
    await wrapper.get('#publishing-link-url').setValue('https://example.com/unsaved');
    const body = posts[0].body;
    posts[0].body = 'Newer saved version'; posts[0].revision++;
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-link-label').element).toHaveProperty('value', 'اقرأ المزيد');
    expect(wrapper.get('#publishing-link-url').element).toHaveProperty('value', 'https://example.com/unsaved');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
    await button(wrapper, 'Deleted').trigger('click');
    expect(wrapper.get('[role="alert"]').text()).toContain('unsaved changes before switching');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.get('#publishing-link-error').text()).toContain('Insert or cancel this link before saving');
    expect(writes()).toHaveLength(0);
    await button(wrapper, 'Cancel link').trigger('click');
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', 'Newer saved version');
  });

  it('keeps approved and published article links readonly and previews unsafe syntax as text', async () => {
    const body = 'مرحبا [الموقع](https://example.com/read)\n\nhttps://example.org/path. [bad](javascript:alert(1)) <img src=x onerror=alert(1)>';
    posts = [post({ state: 'approved', body })];
    const wrapper = await open(); await select(wrapper);
    expect(button(wrapper, 'Add link').attributes('disabled')).toBeDefined();
    await button(wrapper, 'Add link').trigger('click');
    expect(wrapper.find('#publishing-link-editor').exists()).toBe(false);
    expect(wrapper.findAll('.publishing-preview-copy a').map(anchor => anchor.attributes('href'))).toEqual(['https://example.com/read', 'https://example.org/path']);
    expect(wrapper.get('.publishing-preview-copy').text()).toContain('[bad](javascript:alert(1))');
    expect(wrapper.get('.publishing-preview-copy').text()).toContain('<img src=x onerror=alert(1)>');
    expect(wrapper.find('.publishing-preview-copy img').exists()).toBe(false);
    posts[0].state = 'scheduled'; posts[0].deliveries = [delivered()];
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(button(wrapper, 'Add link').attributes('disabled')).toBeDefined();
    expect(writes()).toHaveLength(0);
  });

  it('uses readable link destinations in social fallback while explicit captions remain as authored', async () => {
    posts = [post({ summary: '', body: 'قبل [المزيد](https://example.com/read) وبعد https://example.com/plain', channels: ['website', 'facebook', 'instagram'] })];
    const wrapper = await open(); await select(wrapper);
    await button(wrapper, 'Facebook').trigger('click');
    expect(wrapper.get('.publishing-preview-copy').text()).toBe(`${posts[0].title}\n\nقبل المزيد (https://example.com/read) وبعد https://example.com/plain`);
    expect(wrapper.find('.publishing-preview-copy a').exists()).toBe(false);
    await wrapper.get('#publishing-facebook').setValue('[Literal caption](https://example.net/)');
    expect(wrapper.get('.publishing-preview-copy').text()).toBe('[Literal caption](https://example.net/)');
    await button(wrapper, 'Instagram').trigger('click');
    expect(wrapper.get('.publishing-preview-copy').text()).toContain('المزيد (https://example.com/read)');
    expect(wrapper.find('.publishing-preview-copy a').exists()).toBe(false);
    expect(writes()).toHaveLength(0);
  });

  it('preserves Markdown paragraph content and source whitespace around links while encoding URL-only parentheses consistently', async () => {
    const body = '  تمهيد [تفاصيل](https://example.com/a)  ثم https://example.org/b\n\nختام  ';
    posts = [post({ body })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.findAll('.publishing-markdown p').map(paragraph => paragraph.text())).toEqual(['تمهيد تفاصيل  ثم https://example.org/b', 'ختام']);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', body);
    const editor = wrapper.get('#publishing-body').element as HTMLTextAreaElement;
    editor.setSelectionRange(body.length, body.length);
    await button(wrapper, 'Add link').trigger('click');
    await wrapper.get('#publishing-link-url').setValue('https://example.com/a(b)');
    await button(wrapper, 'Insert link').trigger('click'); await flushPromises();
    expect(editor.value).toBe(`${body}https://example.com/a%28b%29`);
    expect(wrapper.findAll('.publishing-preview-copy a').at(-1)!.attributes('href')).toBe('https://example.com/a%28b%29');
    expect(writes()).toHaveLength(0);
  });

  it('counts normalized link destinations when validating effective social caption limits', async () => {
    posts = [post({ summary: '', body: `[تفاصيل](https://rayanfm.net/${'أ'.repeat(900)})`, channels: ['facebook'] })];
    const wrapper = await open(); await select(wrapper);
    const length = Number(wrapper.get('label[for="publishing-facebook"] span').text().split(' / ')[0]);
    expect(length).toBeGreaterThan(5000);
    expect(posts[0].body.length).toBeLessThan(20000);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.text()).toContain('Facebook caption, including its title and summary fallback, must stay within 5,000');
    expect(writes()).toHaveLength(0);
    await wrapper.get('#publishing-facebook').setValue('Short explicit caption');
    expect(wrapper.get('label[for="publishing-facebook"] span').text()).toBe('22 / 5,000');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(1);
  });

  it('detects English writing live and saves its original before showing the automatic Arabic website version', async () => {
    posts = [];
    translationResult = translation({ language: 'ar', title: 'أخبار إذاعة الريان', summary: 'ملخص مترجم', body: 'تفاصيل الخبر باللغة العربية. +963 940 780 144 https://rayanfm.net/contact/', author: '' });
    const wrapper = await open();
    await wrapper.get('#publishing-title').setValue('Community news');
    await wrapper.get('#publishing-slug').setValue('community-news');
    const original = 'The radio station is sharing a new community announcement. Contact +963 940 780 144 at https://rayanfm.net/contact/.';
    await wrapper.get('#publishing-body').setValue(original);
    expect(wrapper.get('.publishing-language-detected').text()).toContain('English');
    expect(wrapper.get('.publishing-language').text()).toContain('automatically prepares the Arabic website version');
    expect(writes()).toHaveLength(0);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(writes()[0][1].body).body).toBe(original);
    expect(posts[0].sourceLanguage).toBe('en');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', original);
    expect(wrapper.get('.publishing-preview-copy').text()).toBe(original);
    await button(wrapper, 'العربية').trigger('click');
    expect(wrapper.get('.publishing-preview-card').attributes('lang')).toBe('ar');
    expect(wrapper.get('.publishing-preview-card').attributes('dir')).toBe('rtl');
    expect(wrapper.get('.publishing-preview-card h4').text()).toBe('أخبار إذاعة الريان');
    expect(wrapper.get('.publishing-preview-copy').text()).toContain('+963 940 780 144');
    expect(wrapper.get('.publishing-preview-copy a').attributes('href')).toBe('https://rayanfm.net/contact/');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', original);
    expect(writes()).toHaveLength(1);
  });

  it('edits and saves the English version independently of the Arabic original and retains corrections on metadata saves', async () => {
    posts = [post({ sourceLanguage: 'ar', translation: translation(), channels: ['website', 'facebook'], facebookCaption: 'تعليق أصلي' })];
    status.translation!.configured = false;
    const original = posts[0].body;
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-edit-translation').trigger('click');
    expect(wrapper.get('#publishing-title').isVisible()).toBe(false);
    expect(wrapper.get('#publishing-translation-body').attributes('disabled')).toBeUndefined();
    expect(wrapper.get('#publishing-translation-body').attributes('dir')).toBe('ltr');
    await wrapper.get('#publishing-translation-title').setValue('Reviewed English title');
    await wrapper.get('#publishing-translation-summary').setValue('A corrected summary.');
    await wrapper.get('#publishing-translation-body').setValue('## Reviewed report\n\nCorrected **English** details.');
    await wrapper.get('#publishing-translation-author').setValue('Rayan newsroom');
    expect(wrapper.get('.publishing-preview-card h4').text()).toBe('Reviewed English title');
    expect(wrapper.get('.publishing-preview-copy strong').text()).toBe('English');
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toContain('Unsaved');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(writes()[0][1].body)).toMatchObject({ body: original, facebookCaption: 'تعليق أصلي', revision: 1,
      translation: { language: 'en', title: 'Reviewed English title', summary: 'A corrected summary.', body: '## Reviewed report\n\nCorrected **English** details.', author: 'Rayan newsroom' } });
    expect(JSON.parse(writes()[0][1].body).translation).not.toHaveProperty('status');
    expect(wrapper.get('.publishing-notice').text()).toContain('Translation saved');
    expect(wrapper.get('#publishing-translation-title').element).toHaveProperty('value', 'Reviewed English title');
    expect(wrapper.get('.publishing-language-detected').text()).toContain('Arabic');
    await wrapper.get('#publishing-slug').setValue('reviewed-news');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(writes()[1][1].body)).not.toHaveProperty('translation');
    expect(posts[0].translation?.title).toBe('Reviewed English title');
    expect(posts[0].body).toBe(original);
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-translation-title').element).toHaveProperty('value', 'Reviewed English title');
  });

  it('keeps unsaved translation edits on refresh and revision conflict without retrying', async () => {
    posts = [post({ sourceLanguage: 'ar', translation: translation() })];
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-edit-translation').trigger('click');
    await wrapper.get('#publishing-translation-body').setValue('English changes to keep.');
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(wrapper.get('#publishing-translation-body').element).toHaveProperty('value', 'English changes to keep.');
    mutationError = new ApiError(409, 'publishing_revision_conflict');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.get('#publishing-translation-body').element).toHaveProperty('value', 'English changes to keep.');
    expect(wrapper.get('.publishing-error').text()).toContain('This saved post changed');
    expect(writes()).toHaveLength(1);
    expect(button(wrapper, 'Save draft').attributes('disabled')).toBeDefined();
  });

  it('requires resolving mixed source and translation edits and discards only the translation on request', async () => {
    posts = [post({ sourceLanguage: 'ar', translation: translation() })];
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-edit-translation').trigger('click');
    await wrapper.get('#publishing-translation-title').setValue('A correction');
    await wrapper.get('#publishing-edit-original').trigger('click');
    const changedSource = 'تحديث جديد للنص الأصلي من إذاعة الريان.';
    await wrapper.get('#publishing-body').setValue(changedSource);
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(writes()).toHaveLength(0);
    expect(wrapper.get('.publishing-validation-summary').text()).toContain('discard the translation edits');
    expect(wrapper.get('#publishing-translation-title').element).toHaveProperty('value', 'A correction');
    await button(wrapper, 'Discard translation edits').trigger('click');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', changedSource);
    expect(wrapper.get('#publishing-translation-title').element).toHaveProperty('value', translation().title);
    translationResult = translation({ title: 'Regenerated for the new original' });
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(JSON.parse(writes()[0][1].body)).not.toHaveProperty('translation');
    expect(posts[0].body).toBe(changedSource);
    expect(posts[0].translation?.title).toBe('Regenerated for the new original');
  });

  it('preserves a newer translation edit even when it returns to its old baseline during a save', async () => {
    posts = [post({ sourceLanguage: 'ar', translation: translation() })];
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('#publishing-edit-translation').trigger('click');
    await wrapper.get('#publishing-translation-body').setValue('Correction sent to save.');
    const read = fixtures.request.getMockImplementation()!;
    let finish!: (value: PublishingPost) => void;
    fixtures.request.mockImplementation((path: string, options?: RequestInit) => path === `${endpoint}/posts/post-1` && options?.method === 'PUT'
      ? new Promise<PublishingPost>(resolve => { finish = resolve; }) : read(path, options));
    await wrapper.get('form').trigger('submit'); await flushPromises();
    const previous = translation();
    wrapper.getComponent(ArticleTranslationEditor).vm.$emit('update:modelValue', { language: 'en', title: previous.title, summary: previous.summary, body: previous.body, author: previous.author });
    await flushPromises();
    finish(post({ revision: 2, sourceLanguage: 'ar', translation: translation({ body: 'Correction sent to save.' }) }));
    await flushPromises();
    expect(wrapper.get('#publishing-translation-body').element).toHaveProperty('value', previous.body);
    expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toContain('Unsaved');
    expect(wrapper.get('.publishing-notice').text()).toContain('newer unsaved changes are still here');
    expect(writes()).toHaveLength(1);
  });

  it('previews Arabic originals and escaped English translations without changing authored social captions', async () => {
    const original = 'خبر من إذاعة الريان للمجتمع المحلي وتفاصيل الموعد الجديد.';
    posts = [post({ body: original, channels: ['website', 'facebook'], facebookCaption: 'تعليق أصلي https://rayanfm.net/contact/' })];
    translationResult = translation({ title: '<img src=x onerror=alert(1)>', body: 'English translated news. <script>alert(1)</script>\n\nhttps://rayanfm.net/contact/' });
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('.publishing-language-detected').text()).toContain('Arabic');
    await wrapper.get('form').trigger('submit'); await flushPromises();
    await button(wrapper, 'English').trigger('click');
    expect(wrapper.get('.publishing-preview-card').attributes('lang')).toBe('en');
    expect(wrapper.get('.publishing-preview-card').attributes('dir')).toBe('ltr');
    expect(wrapper.get('.publishing-preview-card h4').text()).toBe('<img src=x onerror=alert(1)>');
    expect(wrapper.get('.publishing-preview-copy').text()).toContain('<script>alert(1)</script>');
    expect(wrapper.find('.publishing-preview-card script,.publishing-preview-card [onerror]').exists()).toBe(false);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', original);
    await button(wrapper, 'Facebook').trigger('click');
    expect(wrapper.find('.publishing-preview-languages').exists()).toBe(false);
    expect(wrapper.get('.publishing-preview-copy').text()).toBe(posts[0].facebookCaption);
    expect(writes()).toHaveLength(1);
  });

  it('keeps the source saved after translation failure and retries with a fresh revision-bound request', async () => {
    translationResult = translation({ status: 'failed', title: '', summary: '', body: '', author: '' });
    const wrapper = await open(); await select(wrapper);
    const original = posts[0].body;
    await wrapper.get('form').trigger('submit'); await flushPromises();
    expect(wrapper.get('.publishing-notice').text()).toContain('Draft saved. Automatic translation failed');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', original);
    expect(button(wrapper, 'Submit for review').attributes('disabled')).toBeDefined();
    await button(wrapper, 'English').trigger('click');
    expect(wrapper.get('.publishing-translation-placeholder').text()).toContain('Translation failed');
    status.translation!.configured = false;
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    expect(button(wrapper, 'Retry translation').attributes('disabled')).toBeDefined();
    expect(wrapper.get('.publishing-language').text()).toContain('Translation setup is required');
    status.translation!.configured = true;
    translationResult = translation();
    await button(wrapper, 'Reload saved list').trigger('click'); await flushPromises();
    await button(wrapper, 'Retry translation').trigger('click'); await flushPromises();
    expect(writes()).toHaveLength(2);
    expect(writes()[1][0]).toBe(`${endpoint}/posts/post-1/translate`);
    expect(JSON.parse(writes()[1][1].body)).toEqual({ revision: 2 });
    const position = fixtures.request.mock.calls.indexOf(writes()[1]);
    expect(fixtures.request.mock.calls[position - 1][0]).toBe('/api/admin/session');
    expect(writes()[1][1].headers['X-CSRF-Token']).toMatch(/^token-/);
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', original);
    expect(button(wrapper, 'Submit for review').attributes('disabled')).toBeUndefined();
    expect(wrapper.get('.publishing-preview-copy').text()).toContain('Read the station announcement');
  });

  it('returns an approved version to draft when translation is regenerated and uses the normal review actions', async () => {
    posts = [post({ state: 'approved', sourceLanguage: 'ar', translation: translation({ status: 'failed', body: '' }) })];
    translationResult = translation();
    const wrapper = await open(); await select(wrapper);
    await wrapper.get('.publishing-review-check input').setValue(true);
    expect(button(wrapper, 'Publish now').attributes('disabled')).toBeDefined();
    expect(wrapper.get('.publishing-language').text()).toContain('returns this version to draft and clears its approval');
    const retryTranslation = button(wrapper, 'Retry translation');
    expect(retryTranslation.attributes('disabled')).toBeUndefined();
    expect(retryTranslation.element.closest('fieldset[disabled]')).toBeNull();
    expect(retryTranslation.element.matches(':disabled')).toBe(false);
    await retryTranslation.trigger('click'); await flushPromises();
    expect(posts[0].state).toBe('draft');
    expect(wrapper.find('.publishing-schedule').exists()).toBe(false);
    await button(wrapper, 'Submit for review').trigger('click'); await flushPromises();
    await button(wrapper, 'Approve saved version').trigger('click'); await flushPromises();
    expect(posts[0].state).toBe('approved');
    expect(writes().map(([path]) => path)).toEqual([`${endpoint}/posts/post-1/translate`, `${endpoint}/posts/post-1/submit`, `${endpoint}/posts/post-1/approve`]);
    expect(wrapper.get('.publishing-review-check').text()).toContain('Arabic and English');
  });

  it('backfills a published website translation without republishing or changing removal policy', async () => {
    const deadline = new Date(Date.now() + 86400000).toISOString();
    posts = [post({ state: 'scheduled', removeAt: deadline, deliveries: [delivered()] })];
    translationResult = translation();
    const wrapper = await open(); await select(wrapper);
    const original = posts[0].body;
    const receipt = structuredClone(posts[0].deliveries);
    expect(wrapper.get('#publishing-body').element.matches(':disabled')).toBe(true);
    await wrapper.get('#publishing-policy-remove-at').setValue(futureLocal(3));
    expect(button(wrapper, 'Generate translation').attributes('disabled')).toBeDefined();
    await button(wrapper, 'Discard unsaved changes').trigger('click');
    const generateTranslation = button(wrapper, 'Generate translation');
    expect(generateTranslation.attributes('disabled')).toBeUndefined();
    expect(generateTranslation.element.closest('fieldset[disabled]')).toBeNull();
    expect(generateTranslation.element.matches(':disabled')).toBe(false);
    await generateTranslation.trigger('click'); await flushPromises();
    expect(posts[0].state).toBe('scheduled');
    expect(posts[0].body).toBe(original);
    expect(posts[0].removeAt).toBe(deadline);
    expect(posts[0].deliveries).toEqual(receipt);
    expect(writes().map(([path]) => path)).toEqual([`${endpoint}/posts/post-1/translate`]);
    expect(wrapper.get('.publishing-notice').text()).toContain('Website translation updated');
    await button(wrapper, 'English').trigger('click');
    expect(wrapper.get('.publishing-preview-copy').text()).toContain('Read the station announcement');
  });

  it('waits for the full translation budget and preserves newer unsaved source text when its result arrives', async () => {
    vi.useFakeTimers();
    try {
      const wrapper = await open(); await select(wrapper);
      const originalRequest = fixtures.request.getMockImplementation()!;
      let finish!: (value: PublishingPost) => void;
      fixtures.request.mockImplementation((path: string, options?: RequestInit) => options?.method === 'PUT'
        ? new Promise(resolve => { finish = resolve; }) : originalRequest(path, options));
      const saved = 'هذا نص عربي محفوظ قبل انتهاء عملية الترجمة التلقائية.';
      await wrapper.get('#publishing-body').setValue(saved);
      await wrapper.get('form').trigger('submit'); await flushPromises();
      expect(wrapper.get('.publishing-translation-progress').text()).toContain('up to three minutes');
      await vi.advanceTimersByTimeAsync(180000);
      expect(writes()[0][1].signal.aborted).toBe(false);
      const newer = 'هذا نص أحدث لم يُحفظ بعد ويجب أن يظل في المحرر.';
      await wrapper.get('#publishing-body').setValue(newer);
      finish(post({ body: saved, revision: 2, sourceLanguage: 'ar', translation: translation() })); await flushPromises();
      expect(wrapper.get('#publishing-body').element).toHaveProperty('value', newer);
      expect(wrapper.get('.publishing-notice').text()).toContain('newer unsaved changes are still here');
      expect(wrapper.get('.publishing-editor-heading .publishing-state').text()).toContain('Unsaved');
      await button(wrapper, 'English').trigger('click');
      expect(wrapper.get('.publishing-translation-placeholder').text()).toContain('current source text');
      expect(wrapper.get('.publishing-preview-copy').text()).not.toContain('Read the station announcement');
      expect(writes()).toHaveLength(1);
    } finally { vi.useRealTimers(); }
  });

  it('never replays a conflicting translation action and retains the saved source for review', async () => {
    posts = [post({ sourceLanguage: 'ar', translation: translation({ status: 'failed', body: '' }) })];
    const wrapper = await open(); await select(wrapper);
    mutationError = new ApiError(409, 'publishing_revision_conflict');
    await button(wrapper, 'Retry translation').trigger('click'); await flushPromises();
    expect(wrapper.get('[role="alert"]').text()).toContain('This saved post changed');
    expect(wrapper.get('#publishing-body').element).toHaveProperty('value', posts[0].body);
    expect(button(wrapper, 'Retry translation').attributes('disabled')).toBeDefined();
    expect(writes()).toHaveLength(1);
  });

  it('keeps undetected originals readable while blocking unsupported translation and review', async () => {
    posts = [post({ title: '1234', summary: '', body: '+963 940 780 144', author: '', sourceLanguage: null, translation: translation({ language: null, status: 'none', title: '', summary: '', body: '', author: '' }) })];
    const wrapper = await open(); await select(wrapper);
    expect(wrapper.get('.publishing-language-detected').text()).toContain('Not detected yet');
    expect(wrapper.get('.publishing-preview-copy').text()).toBe('+963 940 780 144');
    expect(button(wrapper, 'Generate translation').attributes('disabled')).toBeDefined();
    expect(button(wrapper, 'Submit for review').attributes('disabled')).toBeDefined();
    expect(writes()).toHaveLength(0);
  });
});
