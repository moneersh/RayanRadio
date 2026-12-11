import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { flushPromises, mount, type VueWrapper } from '@vue/test-utils';
import { defineComponent, ref } from 'vue';
import PublishingCenter from '../src/PublishingCenter.vue';
import App from '../src/App.vue';
import { ApiError } from '../src/api';
import { publishingImage, publishingPublicLink, type PublishingPost, type PublishingStatus } from '../src/publishing';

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

async function open(component = PublishingCenter) {
  const wrapper = mount(component);
  wrappers.push(wrapper);
  await flushPromises();
  return wrapper;
}

async function select(wrapper: VueWrapper) {
  await wrapper.get('.publishing-post-list button').trigger('click');
  await flushPromises();
}

function writes() { return fixtures.request.mock.calls.filter(([, options]) => options?.method); }

beforeEach(() => {
  posts = [post()];
  status = { enabled: true, channels: { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } } };
  tokens = 0;
  mutationError = null;
  fixtures.prepareImage.mockReset().mockResolvedValue(new File([new Uint8Array([255, 216, 255])], 'publication.jpg', { type: 'image/jpeg' }));
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  window.history.replaceState(null, '', '/');
  fixtures.request.mockReset().mockImplementation(async (path: string, options?: RequestInit) => {
    if (path === '/api/admin/session') return { email: 'rayanfm90.2@gmail.com', csrfToken: `token-${++tokens}` };
    if (path === `${endpoint}/status`) return structuredClone(status);
    if (path === `${endpoint}/posts` && !options?.method) return { posts: structuredClone(posts) };
    if (options?.method && mutationError) throw mutationError;
    if (path === '/api/admin/media' && options?.method === 'POST') return { image: '/media/prepared-photo.jpg' };
    const payload = options?.body ? JSON.parse(String(options.body)) : {};
    if (path === `${endpoint}/posts` && options?.method === 'POST') {
      const value = post({ ...payload, id: 'new-post', author: payload.author || '', revision: 1, state: 'draft' });
      posts.unshift(value);
      return structuredClone(value);
    }
    const match = new RegExp(`^${endpoint}/posts/([^/]+)(?:/([^/]+))?$`).exec(path);
    if (!match) throw new Error(`Unexpected test request: ${path}`);
    const found = posts.find(value => value.id === decodeURIComponent(match[1]));
    if (!found) throw new ApiError(404, 'publishing_post_not_found');
    if (!options?.method) return structuredClone(found);
    if (payload.revision !== found.revision) throw new ApiError(409, 'publishing_revision_conflict');
    if (options.method === 'PUT') Object.assign(found, payload, { revision: found.revision + 1 });
    else {
      const action = match[2];
      found.revision++;
      if (action === 'submit') found.state = 'review';
      if (action === 'return') found.state = 'draft';
      if (action === 'approve') found.state = 'approved';
      if (action === 'schedule') {
        found.state = 'scheduled'; found.scheduledAt = payload.scheduledAt || new Date().toISOString();
        found.deliveries = found.channels.map(channel => ({ id: `${found.id}-${channel}`, channel, status: 'queued', attempts: 0, externalId: null, publicUrl: null, error: null, containerId: null }));
      }
      if (action === 'retry') found.deliveries.forEach(delivery => { if (delivery.status === 'failed') delivery.status = 'queued'; });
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
  it('opens the independent hash section through the existing authenticated shell', async () => {
    window.history.replaceState(null, '', '/#/publishing');
    const wrapper = await open(App);
    expect(wrapper.get('nav a[href="#/publishing"]').attributes('aria-current')).toBe('page');
    expect(wrapper.get('.publishing-heading h1').text()).toBe('Publishing Center');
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
    expect(wrapper.get('form > fieldset').attributes('disabled')).toBeDefined();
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

  it('converts a reviewed local publication time to UTC and requires review again when the time changes', async () => {
    posts = [post({ state: 'approved' })];
    const wrapper = await open(); await select(wrapper);
    const future = new Date(Date.now() + 86400000);
    const local = `${future.getFullYear()}-${String(future.getMonth() + 1).padStart(2, '0')}-${String(future.getDate()).padStart(2, '0')}T15:30`;
    await wrapper.get('.publishing-review-check input').setValue(true);
    await wrapper.get('#publishing-time').setValue(local);
    expect(button(wrapper, 'Schedule publication').attributes('disabled')).toBeDefined();
    await wrapper.get('.publishing-review-check input').setValue(true);
    await button(wrapper, 'Schedule publication').trigger('click'); await flushPromises();
    expect(JSON.parse(writes()[0][1].body)).toEqual({ revision: 1, scheduledAt: new Date(local).toISOString() });
    expect(wrapper.get('.publishing-calendar').text()).toContain(posts[0].title);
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
});
