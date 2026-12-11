import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createPublishingProvider } from '../../../server/cms/publishing-provider.mjs';

const pageId = '160133870515753';
const instagramId = '17841471030277687';
const containerId = '17999999999999999';
const mediaId = '18000000000000001';
const postId = `${pageId}_123456789012345`;
const env = {
  CMS_PUBLISHING_ENABLED: 'true', META_PAGE_ID: pageId, INSTAGRAM_ACCOUNT_ID: instagramId, META_GRAPH_VERSION: 'v27.0',
  META_PUBLISHING_PAGE_ACCESS_TOKEN: 'private-facebook-publishing-token', INSTAGRAM_PUBLISHING_ACCESS_TOKEN: 'private-instagram-publishing-token',
  META_PUBLISHING_APPROVED: 'true', INSTAGRAM_PUBLISHING_APPROVED: 'true',
};
const post = {
  id: 'publication-1', slug: 'station-news', title: 'أخبار إذاعة الريان', summary: 'تابعوا أحدث برامجنا.', body: 'تفاصيل الخبر',
  facebookCaption: 'Caption for Facebook', instagramCaption: 'وصف إنستغرام', channels: ['website', 'facebook', 'instagram'],
  imageUrl: 'https://admin.rayanfm.net/media/publication-photo.jpg',
};
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const failed = (code, ambiguous = false) => error => error.code === `publishing_${code}` && Boolean(error.ambiguous) === ambiguous;

function fixture(intercept) {
  const calls = [];
  const provider = createPublishingProvider({
    now: () => Date.parse('2026-12-11T12:00:00Z'),
    async fetchImpl(value, options) {
      const url = new URL(value);
      const call = { url, options, parameters: new URLSearchParams(options.body || '') };
      calls.push(call);
      const intercepted = await intercept?.(call, calls);
      if (intercepted !== undefined) return intercepted;
      if (url.pathname.endsWith('/me')) return json({ id: pageId, name: 'Rayan FM 90.2' });
      if (url.pathname.endsWith('/feed')) return json({ id: postId });
      if (url.pathname.endsWith('/photos')) return json({ id: '123456789012345', post_id: postId });
      if (url.pathname.endsWith(`/${pageId}`)) return json({ id: pageId, instagram_business_account: { id: instagramId } });
      if (url.pathname.endsWith(`/${instagramId}`)) return json({ id: instagramId, username: 'rayanfm.90.2' });
      if (url.pathname.endsWith('/media')) return json({ id: containerId });
      if (url.pathname.endsWith(`/${containerId}`)) return json({ id: containerId, status_code: 'FINISHED' });
      if (url.pathname.endsWith('/media_publish')) return json({ id: mediaId });
      if (url.pathname.endsWith(`/${mediaId}`)) return json({ id: mediaId, permalink: 'https://www.instagram.com/p/Example_123/?access_token=private-url-secret' });
      throw new Error('unexpected_fixture_request');
    },
  });
  return { provider, calls, deliver: (channel, changes = {}, selectedPost = post, settings = env) => provider.deliver(settings, selectedPost, { channel, attempts: 1, ...changes }) };
}

test('publishing status uses distinct credentials and explicit operator grants without reading or leaking analytics secrets', async () => {
  const context = fixture();
  assert.deepEqual(context.provider.status(env), { enabled: true, channels: { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } } });
  const analyticsOnly = { CMS_PUBLISHING_ENABLED: 'true', META_PAGE_ID: pageId, META_GRAPH_VERSION: 'v27.0', INSTAGRAM_ACCOUNT_ID: instagramId, META_PAGE_ACCESS_TOKEN: 'analytics-fb-token', INSTAGRAM_ACCESS_TOKEN: 'analytics-ig-token' };
  assert.deepEqual(context.provider.status(analyticsOnly), { enabled: true, channels: { website: { configured: true }, facebook: { configured: false }, instagram: { configured: false } } });
  assert.deepEqual(context.provider.status(), { enabled: false, channels: { website: { configured: true }, facebook: { configured: false }, instagram: { configured: false } } });
  for (const settings of [{ ...env, META_PAGE_ID: '111' }, { ...env, META_GRAPH_VERSION: 'v99.0' }, { ...env, META_PUBLISHING_APPROVED: 'false' }, { ...env, META_PUBLISHING_PAGE_ACCESS_TOKEN: 'unsafe\r\ntoken' }]) {
    assert.equal(context.provider.status(settings).channels.facebook.configured, false);
    await assert.rejects(context.deliver('facebook', {}, post, settings), failed('channel_not_configured'));
  }
  assert.equal(context.provider.status({ ...env, INSTAGRAM_ACCOUNT_ID: '111' }).channels.instagram.configured, false);
  assert.equal(JSON.stringify(context.provider.status(env)).includes('private-'), false);
  assert.equal(context.calls.length, 0);
});

test('delivery master switch prevents all writes including website publication', async () => {
  const context = fixture();
  for (const channel of ['website', 'facebook', 'instagram']) {
    await assert.rejects(context.deliver(channel, {}, post, { ...env, CMS_PUBLISHING_ENABLED: 'false' }), failed('disabled'));
  }
  assert.equal(context.calls.length, 0);
});

test('website publication returns the permanent canonical address without provider requests', async () => {
  const context = fixture();
  assert.deepEqual(await context.deliver('website'), { status: 'published', externalId: post.id, publicUrl: 'https://rayanfm.net/news/station-news/', containerId: null });
  await assert.rejects(context.deliver('website', {}, { ...post, slug: '../private?token=secret' }), failed('slug_invalid'));
  assert.equal(context.calls.length, 0);
});

test('Facebook verifies Page-token identity before a single feed write and attaches the institutional URL', async () => {
  const context = fixture();
  const result = await context.deliver('facebook', {}, { ...post, imageUrl: '' });
  assert.deepEqual(result, { status: 'published', externalId: postId, publicUrl: `https://www.facebook.com/${postId}`, containerId: null });
  assert.equal(context.calls.length, 2);
  assert.equal(context.calls[0].url.href, 'https://graph.facebook.com/v27.0/me?fields=id%2Cname');
  assert.equal(context.calls[1].url.pathname, `/v27.0/${pageId}/feed`);
  assert.deepEqual(Object.fromEntries(context.calls[1].parameters), { message: post.facebookCaption, link: 'https://rayanfm.net/news/station-news/', published: 'true' });
  for (const { url, options } of context.calls) {
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(url.href.includes('token'), false);
    assert.equal(options.headers.Authorization, `Bearer ${env.META_PUBLISHING_PAGE_ACCESS_TOKEN}`);
    assert.equal(options.redirect, 'manual');
    assert.equal(options.credentials, 'omit');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.headers.Cookie, undefined);
  }
});

test('Facebook photo publication retains the external post ID and independent caption', async () => {
  const context = fixture();
  const result = await context.deliver('facebook');
  assert.equal(result.externalId, postId);
  assert.equal(context.calls.at(-1).url.pathname, `/v27.0/${pageId}/photos`);
  assert.deepEqual(Object.fromEntries(context.calls.at(-1).parameters), { url: post.imageUrl, caption: post.facebookCaption, published: 'true' });
  assert.equal(context.calls.filter(call => call.options.method === 'POST').length, 1);
});

test('a different Facebook Page fails closed before any write', async () => {
  const context = fixture(call => call.url.pathname.endsWith('/me') ? json({ id: '22222', name: 'private-other-Page' }) : undefined);
  await assert.rejects(context.deliver('facebook'), failed('page_mismatch'));
  assert.equal(context.calls.length, 1);
  assert.equal(context.calls[0].options.method, 'GET');
});

test('Instagram creates and returns a durable container before any publish request', async () => {
  const context = fixture();
  assert.deepEqual(await context.deliver('instagram'), { status: 'waiting', containerId, delaySeconds: 60 });
  assert.equal(context.calls.length, 3);
  assert.equal(context.calls[0].url.pathname, `/v27.0/${pageId}`);
  assert.equal(context.calls[1].url.pathname, `/v27.0/${instagramId}`);
  assert.equal(context.calls[2].url.pathname, `/v27.0/${instagramId}/media`);
  assert.deepEqual(Object.fromEntries(context.calls[2].parameters), { image_url: post.imageUrl, caption: post.instagramCaption });
  assert.equal(context.calls.some(call => call.url.pathname.endsWith('/media_publish')), false);
  assert.ok(context.calls.every(call => call.options.headers.Authorization === `Bearer ${env.INSTAGRAM_PUBLISHING_ACCESS_TOKEN}`));
});

test('Instagram publishes only the persisted, ready container and sanitizes its public permalink', async () => {
  const context = fixture();
  assert.deepEqual(await context.deliver('instagram', { containerId, attempts: 2 }), { status: 'published', containerId, externalId: mediaId, publicUrl: 'https://www.instagram.com/p/Example_123/' });
  assert.equal(context.calls.filter(call => call.options.method === 'POST').length, 1);
  const publish = context.calls.find(call => call.options.method === 'POST');
  assert.equal(publish.url.pathname, `/v27.0/${instagramId}/media_publish`);
  assert.deepEqual(Object.fromEntries(publish.parameters), { creation_id: containerId });
  assert.equal(context.calls.some(call => call.url.pathname.endsWith('/media')), false);
});

test('Instagram Page/account mismatch and invalid persisted container never send a mutation', async () => {
  for (const mismatch of ['page', 'account']) {
    const context = fixture(call => mismatch === 'page' && call.url.pathname.endsWith(`/${pageId}`) ? json({ id: pageId, instagram_business_account: { id: '22222' } })
      : mismatch === 'account' && call.url.pathname.endsWith(`/${instagramId}`) ? json({ id: '22222' }) : undefined);
    await assert.rejects(context.deliver('instagram'), failed('instagram_account_mismatch'));
    assert.equal(context.calls.some(call => call.options.method === 'POST'), false);
  }
  const context = fixture();
  await assert.rejects(context.deliver('instagram', { containerId: '../private' }), failed('container_invalid'));
  assert.equal(context.calls.some(call => call.options.method === 'POST'), false);
});

test('Instagram waits for processing only within a bounded attempt budget', async () => {
  const context = fixture(call => call.url.pathname.endsWith(`/${containerId}`) ? json({ id: containerId, status_code: 'IN_PROGRESS' }) : undefined);
  assert.deepEqual(await context.deliver('instagram', { containerId, attempts: 2 }), { status: 'waiting', containerId, delaySeconds: 60 });
  await assert.rejects(context.deliver('instagram', { containerId, attempts: 8 }), failed('container_not_ready'));
  assert.equal(context.calls.some(call => call.options.method === 'POST'), false);
});

test('failed or expired Instagram containers are definitive failures and an already published container is never replayed', async () => {
  for (const code of ['ERROR', 'EXPIRED', 'PUBLISHED', 'UNKNOWN']) {
    const context = fixture(call => call.url.pathname.endsWith(`/${containerId}`) ? json({ id: containerId, status_code: code, status: 'private-provider-details' }) : undefined);
    await assert.rejects(context.deliver('instagram', { containerId, attempts: 3 }), failed(code === 'PUBLISHED' ? 'delivery_uncertain' : code === 'UNKNOWN' ? 'container_invalid' : 'container_rejected', code === 'PUBLISHED'));
    assert.equal(context.calls.some(call => call.options.method === 'POST'), false);
  }
});

test('a confirmed Instagram media ID is retained when permalink lookup fails or returns an unsafe URL', async () => {
  for (const mode of ['network', 'other-id', 'unsafe-url', 'partial-success']) {
    const context = fixture(call => {
      if (mode === 'partial-success' && call.url.pathname.endsWith('/media_publish')) return json({ id: mediaId, config_issue: 'CAPTION_NOT_ATTACHED' });
      if (!call.url.pathname.endsWith(`/${mediaId}`)) return;
      if (mode === 'network') throw new Error('private-network-detail');
      return json({ id: mode === 'other-id' ? '22222' : mediaId, permalink: 'https://evil.example/private?token=secret' });
    });
    const result = await context.deliver('instagram', { containerId, attempts: 2 });
    assert.equal(result.status, 'published');
    assert.equal(result.externalId, mediaId);
    assert.equal(result.publicUrl, null);
    assert.equal(context.calls.filter(call => call.options.method === 'POST').length, 1);
  }
});

test('unsafe image URLs and non-JPEG Instagram images fail before any provider request', async () => {
  for (const url of ['https://evil.example/media/image.jpg', 'https://admin.rayanfm.net/media/image.jpg?token=secret', 'https://user:secret@rayanfm.net/media/image.jpg', 'https://admin.rayanfm.net:444/media/image.jpg', 'https://admin.rayanfm.net/media/../private.jpg', 'http://rayanfm.net/media/image.jpg']) {
    const context = fixture();
    await assert.rejects(context.deliver('facebook', {}, { ...post, imageUrl: url }), failed('image_invalid'));
    assert.equal(context.calls.length, 0);
  }
  for (const imageUrl of ['', 'https://admin.rayanfm.net/media/image.png', 'https://admin.rayanfm.net/media/image.webp']) {
    const context = fixture();
    await assert.rejects(context.deliver('instagram', {}, { ...post, imageUrl }), failed('image_invalid'));
    assert.equal(context.calls.length, 0);
  }
});

test('known Meta rejections fail safely with a sanitized category and no automatic POST retry', async () => {
  for (const [code, category, status] of [[190, 'reconnect_required', 400], [10, 'permission_denied', 403], [200, 'permission_denied', 400], [613, 'rate_limited', 429], [100, 'content_rejected', 400]]) {
    const context = fixture(call => call.options.method === 'POST' ? json({ error: { code, message: `private-detail ${env.META_PUBLISHING_PAGE_ACCESS_TOKEN}`, fbtrace_id: 'private-trace' } }, status) : undefined);
    let thrown;
    try { await context.deliver('facebook'); } catch (error) { thrown = error; }
    assert.ok(failed(category)(thrown));
    assert.equal(context.calls.filter(call => call.options.method === 'POST').length, 1);
    assert.equal(JSON.stringify(thrown).includes('private-'), false);
    assert.equal(thrown.message.includes('private-'), false);
  }
});

test('network, 5xx, redirects, unknown and malformed write outcomes require review instead of duplicate delivery', async () => {
  const cases = [
    () => { throw new Error(`private-network ${env.META_PUBLISHING_PAGE_ACCESS_TOKEN}`); },
    () => json({ error: { code: 100, message: 'private-error' } }, 503),
    () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/?token=secret' } }),
    () => json({ error: { code: 24, message: 'private-error' } }, 400),
    () => new Response('private-error', { status: 400, headers: { 'Content-Type': 'text/plain' } }),
    () => json({ id: 'private-invalid-id' }),
    () => json({ id: `${pageId}_123`, data: 'x'.repeat(70000) }),
    () => new Response('{bad-json', { status: 200, headers: { 'Content-Type': 'application/json' } }),
  ];
  for (const respond of cases) {
    const context = fixture(call => call.options.method === 'POST' ? respond() : undefined);
    await assert.rejects(context.deliver('facebook'), failed('delivery_uncertain', true));
    assert.equal(context.calls.filter(call => call.options.method === 'POST').length, 1);
    assert.equal(context.calls.length, 2);
  }
});

test('a failed read-only identity check never turns into a write or leaks provider diagnostics', async () => {
  for (const mode of ['network', 'redirect', 'malformed', 'permission']) {
    const context = fixture(call => {
      if (call.options.method !== 'GET') return;
      if (mode === 'network') throw new Error('private-network');
      if (mode === 'redirect') return new Response(null, { status: 302, headers: { Location: 'https://evil.example/' } });
      if (mode === 'permission') return json({ error: { code: 10, message: 'private-message' } }, 403);
      return json({ data: 'x'.repeat(70000) });
    });
    await assert.rejects(context.deliver('facebook'), failed(mode === 'permission' ? 'permission_denied' : 'provider_unavailable'));
    assert.equal(context.calls.length, 1);
    assert.equal(context.calls[0].options.method, 'GET');
  }
});
