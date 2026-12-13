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
const removalEnv = {
  ...env, CMS_PUBLISHING_ENABLED: 'false', CMS_EXPIRY_ENABLED: 'true', META_DELETION_APPROVED: 'true',
  INSTAGRAM_DELETION_APPROVED: 'true', INSTAGRAM_DELETION_ACCESS_TOKEN: 'private-instagram-deletion-user-token',
};
const post = {
  id: 'publication-1', slug: 'station-news', title: 'أخبار إذاعة الريان', summary: 'تابعوا أحدث برامجنا.', body: 'تفاصيل الخبر',
  facebookCaption: 'Caption for Facebook', instagramCaption: 'وصف إنستغرام', channels: ['website', 'facebook', 'instagram'],
  imageUrl: 'https://admin.rayanfm.net/media/publication-photo.jpg',
};
const json = (value, status = 200, headers = {}) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const failed = (code, ambiguous = false) => error => error.code === `publishing_${code}` && Boolean(error.ambiguous) === ambiguous;

function fixture(intercept, { now = () => Date.parse('2026-12-11T12:00:00Z') } = {}) {
  const calls = [];
  const provider = createPublishingProvider({
    now,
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

function removalFixture(intercept) {
  const context = fixture(async (call, calls) => {
    const response = await intercept?.(call, calls);
    if (response !== undefined) return response;
    if (call.options.method === 'DELETE') return json({ success: true, deleted_id: call.url.pathname.split('/').at(-1) });
    if (call.url.pathname.endsWith(`/${postId}`) || call.url.pathname.endsWith('/123456789012345')) {
      return json({ id: call.url.pathname.split('/').at(-1), from: { id: pageId } });
    }
    if (call.url.pathname.endsWith(`/${mediaId}`)) return json({ id: mediaId, owner: { id: instagramId }, media_product_type: 'FEED' });
  });
  return { ...context, remove: (channel, changes = {}, selectedPost = post, settings = removalEnv) => context.provider.remove(settings, selectedPost,
    { channel, status: 'published', externalId: channel === 'website' ? selectedPost.id : channel === 'facebook' ? postId : mediaId, ...changes }) };
}

test('automatic social body captions convert named article links into readable labels and destinations', async () => {
  const body = 'Read [the full interview](https://rayanfm.net/news/interview/) or [موقع الإذاعة](https://rayanfm.net/). Raw: https://rayanfm.net/programs/';
  const expected = 'Radio update\n\nRead the full interview (https://rayanfm.net/news/interview/) or موقع الإذاعة (https://rayanfm.net/). Raw: https://rayanfm.net/programs/';
  for (const channel of ['facebook', 'instagram']) {
    const context = fixture();
    await context.deliver(channel, {}, { ...post, title: 'Radio update', summary: '', body, facebookCaption: '', instagramCaption: '' });
    const write = context.calls.find(call => call.options.method === 'POST');
    assert.equal(write.parameters.get('caption'), expected);
    assert.equal(write.parameters.get('caption').includes('[the full interview]('), false);
  }
});

test('explicit social captions and summary fallbacks retain their existing plain strings', async () => {
  for (const channel of ['facebook', 'instagram']) for (const mode of ['explicit', 'summary']) {
    const context = fixture();
    const literal = '[Keep this exact caption](https://rayanfm.net/programs/)';
    await context.deliver(channel, {}, { ...post, title: 'Radio update', body: '[Article link](https://rayanfm.net/)',
      summary: mode === 'summary' ? literal : '', facebookCaption: mode === 'explicit' ? literal : '', instagramCaption: mode === 'explicit' ? literal : '' });
    assert.equal(context.calls.find(call => call.options.method === 'POST').parameters.get('caption'), mode === 'explicit' ? literal : `Radio update\n\n${literal}`);
  }
});

test('Markdown article fallback becomes readable social text without heading or emphasis markers', async () => {
  const body = '## Volunteering\n\nHelp with **radio content** and *interviews*.\n\n- Research\n- [Apply](https://rayanfm.net/careers/)';
  for (const channel of ['facebook', 'instagram']) {
    const context = fixture();
    await context.deliver(channel, {}, { ...post, title: 'Join our team', summary: '', body, facebookCaption: '', instagramCaption: '' });
    const caption = context.calls.find(call => call.options.method === 'POST').parameters.get('caption');
    assert.equal(caption, 'Join our team\n\nVolunteering\n\nHelp with radio content and interviews.\n\nResearch\n\nApply (https://rayanfm.net/careers/)');
    assert.doesNotMatch(caption, /##|\*\*|\[Apply\]/);
  }
});

test('social fallback limits count converted article links exactly and reject an extra character before provider reads', async () => {
  const markup = '[Read more](https://rayanfm.net/source/)';
  const plain = 'Read more (https://rayanfm.net/source/)';
  for (const [channel, maximum] of [['facebook', 5000], ['instagram', 2200]]) {
    const body = markup + 'x'.repeat(maximum - 3 - plain.length);
    const selected = { ...post, title: 'T', summary: '', body, facebookCaption: '', instagramCaption: '' };
    assert.equal(selected.title.length + 2 + body.length, maximum + 1, 'Raw named-link syntax is longer than its rendered caption');
    const context = fixture();
    await context.deliver(channel, {}, selected);
    const actual = context.calls.find(call => call.options.method === 'POST').parameters.get('caption');
    assert.equal(actual.length, maximum);
    assert.equal(actual, 'T\n\n' + plain + 'x'.repeat(maximum - 3 - plain.length));
    const overflow = fixture();
    await assert.rejects(overflow.deliver(channel, {}, { ...selected, body: body + 'x' }), failed('caption_invalid'));
    assert.equal(overflow.calls.length, 0);
  }
});

test('URL normalization cannot expand a short named-link body into an oversized social request', async () => {
  const body = `[تفاصيل](https://rayanfm.net/${'أ'.repeat(900)})`;
  assert.ok(body.length < 2200);
  for (const channel of ['facebook', 'instagram']) {
    const context = fixture();
    await assert.rejects(context.deliver(channel, {}, { ...post, title: 'T', summary: '', body, facebookCaption: '', instagramCaption: '' }), failed('caption_invalid'));
    assert.equal(context.calls.length, 0);
  }
});

test('an elapsed or malformed removal date fails closed before publication without affecting ordinary posts', async () => {
  const context = fixture();
  for (const removeAt of ['invalid', '', '2026-02-31T12:00:00Z', '2026-12-11T25:00:00Z', 1796980000000]) {
    await assert.rejects(context.deliver('facebook', {}, { ...post, removeAt }), failed('invalid_expiry'));
  }
  for (const channel of ['website', 'facebook', 'instagram']) {
    await assert.rejects(context.deliver(channel, {}, { ...post, removeAt: '2026-12-11T12:00:00.000Z' }), failed('expired_before_publish'));
  }
  assert.equal(context.calls.length, 0);
  for (const removeAt of [undefined, null]) assert.equal((await context.deliver('facebook', {}, { ...post, removeAt })).status, 'published');
});

test('Facebook does not start a publishing POST when the deadline passes during its identity read', async () => {
  let at = Date.parse('2026-12-11T12:00:00Z');
  const removeAt = new Date(at + 1000).toISOString();
  const context = fixture(call => { if (call.url.pathname.endsWith('/me')) at += 2000; }, { now: () => at });
  await assert.rejects(context.deliver('facebook', {}, { ...post, removeAt }), failed('expired_before_publish'));
  assert.equal(context.calls.length, 1);
  assert.equal(context.calls.some(call => call.options.method === 'POST'), false);
});

test('Instagram checks the removal deadline before both container creation and the later media_publish write', async () => {
  for (const stage of ['create', 'publish']) {
    let at = Date.parse('2026-12-11T12:00:00Z');
    const removeAt = new Date(at + 1000).toISOString();
    const context = fixture(call => {
      if (stage === 'create' && call.url.pathname.endsWith(`/${instagramId}`)
        || stage === 'publish' && call.url.pathname.endsWith(`/${containerId}`)) at += 2000;
    }, { now: () => at });
    await assert.rejects(context.deliver('instagram', stage === 'publish' ? { containerId, attempts: 2 } : {}, { ...post, removeAt }), failed('expired_before_publish'));
    assert.equal(context.calls.some(call => call.options.method === 'POST'), false);
  }
});

test('removal readiness is independent of the publishing master switch and requires separate deletion approval and Instagram credentials', async () => {
  const context = removalFixture();
  assert.deepEqual(context.provider.removalStatus(), { website: { configured: true }, facebook: { configured: false }, instagram: { configured: false } });
  assert.deepEqual(context.provider.removalStatus(env), { website: { configured: true }, facebook: { configured: false }, instagram: { configured: false } });
  assert.deepEqual(context.provider.removalStatus(removalEnv), { website: { configured: true }, facebook: { configured: true }, instagram: { configured: true } });
  assert.equal(context.provider.status(removalEnv).enabled, false);
  assert.equal(context.provider.removalStatus({ ...removalEnv, INSTAGRAM_PUBLISHING_APPROVED: 'false', INSTAGRAM_PUBLISHING_ACCESS_TOKEN: undefined }).instagram.configured, true);
  for (const changes of [{ META_DELETION_APPROVED: 'false' }, { META_PAGE_ID: '111' }, { META_GRAPH_VERSION: 'v26.0' }, { META_PUBLISHING_PAGE_ACCESS_TOKEN: undefined }]) {
    assert.equal(context.provider.removalStatus({ ...removalEnv, ...changes }).facebook.configured, false);
  }
  for (const changes of [{ INSTAGRAM_DELETION_APPROVED: true }, { INSTAGRAM_ACCOUNT_ID: '111' }, { META_PAGE_ID: '111' }, { INSTAGRAM_DELETION_ACCESS_TOKEN: undefined }, { INSTAGRAM_DELETION_ACCESS_TOKEN: 'invalid\r\nsecret' }]) {
    assert.equal(context.provider.removalStatus({ ...removalEnv, ...changes }).instagram.configured, false);
  }
  const analyticsOnly = { ...removalEnv, INSTAGRAM_DELETION_ACCESS_TOKEN: undefined, INSTAGRAM_ACCESS_TOKEN: 'private-analytics-token' };
  assert.equal(context.provider.removalStatus(analyticsOnly).instagram.configured, false);
  assert.equal(JSON.stringify(context.provider.removalStatus(removalEnv)).includes('private-'), false);
  assert.equal(context.calls.length, 0);
});

test('expiry must be explicitly enabled and only confirmed published receipts can be removed', async () => {
  const context = removalFixture();
  for (const flag of [undefined, false, true, 'false']) for (const channel of ['website', 'facebook', 'instagram']) {
    await assert.rejects(context.remove(channel, {}, post, { ...removalEnv, CMS_EXPIRY_ENABLED: flag }), failed('expiry_disabled'));
  }
  for (const status of ['queued', 'processing', 'waiting', 'failed', 'uncertain', 'cancelled', undefined]) {
    await assert.rejects(context.remove('facebook', { status }), failed('removal_target_invalid'));
  }
  for (const externalId of [null, '', '../private', '22222_123456789012345']) {
    await assert.rejects(context.remove('facebook', { externalId }), failed('removal_target_invalid'));
  }
  assert.equal(context.calls.length, 0);
});

test('website removal is a local receipt confirmation and does not require publishing to be enabled', async () => {
  const context = removalFixture();
  assert.deepEqual(await context.remove('website'), { removed: true });
  await assert.rejects(context.remove('website', { externalId: 'another-post' }), failed('removal_target_invalid'));
  assert.equal(context.calls.length, 0);
});

test('Facebook removal verifies the Page and stored post ownership before one fixed-target DELETE', async () => {
  const context = removalFixture();
  assert.deepEqual(await context.remove('facebook'), { removed: true });
  assert.deepEqual(context.calls.map(call => [call.url.pathname, call.options.method]), [
    ['/v27.0/me', 'GET'], [`/v27.0/${postId}`, 'GET'], [`/v27.0/${postId}`, 'DELETE'],
  ]);
  assert.equal(context.calls[1].url.searchParams.get('fields'), 'id,from');
  for (const { url, options } of context.calls) {
    assert.equal(url.origin, 'https://graph.facebook.com');
    assert.equal(options.headers.Authorization, `Bearer ${env.META_PUBLISHING_PAGE_ACCESS_TOKEN}`);
    assert.equal(options.credentials, 'omit'); assert.equal(options.redirect, 'manual');
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(url.searchParams.has('access_token'), false);
  }
  const removal = context.calls.at(-1);
  assert.equal(removal.url.search, '');
  assert.equal(removal.options.body, undefined);
});

test('Facebook numeric photo fallback is removed only when the publication used an image and the Page owns that photo', async () => {
  const context = removalFixture();
  assert.deepEqual(await context.remove('facebook', { externalId: '123456789012345' }), { removed: true });
  assert.equal(context.calls.at(-1).url.pathname, '/v27.0/123456789012345');
  const textOnly = removalFixture();
  await assert.rejects(textOnly.remove('facebook', { externalId: '123456789012345' }, { ...post, imageUrl: '' }), failed('removal_target_invalid'));
  assert.equal(textOnly.calls.length, 0);
});

test('Facebook mismatched token identity, target owner, or returned ID blocks deletion', async () => {
  for (const mode of ['identity', 'owner', 'missing-owner', 'target']) {
    const context = removalFixture(call => {
      if (mode === 'identity' && call.url.pathname.endsWith('/me')) return json({ id: '22222' });
      if (call.options.method !== 'GET' || !call.url.pathname.endsWith(`/${postId}`)) return;
      return json({ id: mode === 'target' ? `${pageId}_22222` : postId, ...(mode === 'missing-owner' ? {} : { from: { id: mode === 'owner' ? '22222' : pageId } }) });
    });
    await assert.rejects(context.remove('facebook'), failed(mode === 'identity' ? 'page_mismatch' : 'removal_identity_mismatch'));
    assert.equal(context.calls.some(call => call.options.method === 'DELETE'), false);
  }
});

test('Instagram removal uses the separate User credential and verifies the linked account plus media owner', async () => {
  const context = removalFixture();
  assert.deepEqual(await context.remove('instagram', { containerId }), { removed: true });
  assert.deepEqual(context.calls.map(call => [call.url.pathname, call.options.method]), [
    [`/v27.0/${pageId}`, 'GET'], [`/v27.0/${instagramId}`, 'GET'], [`/v27.0/${mediaId}`, 'GET'], [`/v27.0/${mediaId}`, 'DELETE'],
  ]);
  assert.equal(context.calls[2].url.searchParams.get('fields'), 'id,owner,media_product_type');
  assert.ok(context.calls.every(call => call.options.headers.Authorization === `Bearer ${removalEnv.INSTAGRAM_DELETION_ACCESS_TOKEN}`));
  assert.equal(context.calls.some(call => call.url.pathname.endsWith(`/${containerId}`)), false);
  assert.equal(context.calls.at(-1).url.search, '');
});

test('Instagram never deletes a container, another account media, an ad, or an unsupported media product', async () => {
  const container = removalFixture();
  await assert.rejects(container.remove('instagram', { externalId: containerId, containerId }), failed('removal_target_invalid'));
  assert.equal(container.calls.length, 0);
  for (const mode of ['page', 'account', 'target', 'owner', 'missing-owner', 'AD', 'UNKNOWN']) {
    const context = removalFixture(call => {
      if (mode === 'page' && call.url.pathname.endsWith(`/${pageId}`)) return json({ id: pageId, instagram_business_account: { id: '22222' } });
      if (mode === 'account' && call.url.pathname.endsWith(`/${instagramId}`)) return json({ id: '22222' });
      if (!call.url.pathname.endsWith(`/${mediaId}`)) return;
      return json({ id: mode === 'target' ? '22222' : mediaId, ...(mode === 'missing-owner' ? {} : { owner: { id: mode === 'owner' ? '22222' : instagramId } }), media_product_type: ['AD', 'UNKNOWN'].includes(mode) ? mode : 'FEED' });
    });
    await assert.rejects(context.remove('instagram'), failed(['page', 'account'].includes(mode) ? 'instagram_account_mismatch'
      : ['AD', 'UNKNOWN'].includes(mode) ? 'removal_media_unsupported' : 'removal_identity_mismatch'));
    assert.equal(context.calls.some(call => call.options.method === 'DELETE'), false);
  }
});

test('only explicit structured removal success is accepted and a returned deleted ID must match the stored receipt', async () => {
  for (const body of [{}, { success: false }, { success: 'true' }, { success: true, deleted_id: '22222' }, true]) {
    const context = removalFixture(call => call.options.method === 'DELETE' ? json(body) : undefined);
    await assert.rejects(context.remove('instagram'), failed('removal_uncertain', true));
    assert.equal(context.calls.filter(call => call.options.method === 'DELETE').length, 1);
  }
  const context = removalFixture(call => call.options.method === 'DELETE' ? json({ success: true }) : undefined);
  assert.deepEqual(await context.remove('facebook'), { removed: true });
});

test('a missing or inaccessible post is not falsely reported as successfully removed', async () => {
  for (const phase of ['GET', 'DELETE']) for (const [status, code] of [[404, 999], [400, 100]]) {
    const context = removalFixture(call => call.url.pathname.endsWith(`/${postId}`) && call.options.method === phase
      ? json({ error: { code, message: 'private-not-found-detail' } }, status) : undefined);
    await assert.rejects(context.remove('facebook'), failed('removal_not_confirmed'));
    assert.equal(context.calls.filter(call => call.options.method === 'DELETE').length, phase === 'DELETE' ? 1 : 0);
  }
});

test('known deletion rejections are sanitized and no failed or ambiguous DELETE is automatically retried', async () => {
  for (const [code, status, category] of [[190, 400, 'reconnect_required'], [10, 403, 'permission_denied'], [200, 400, 'permission_denied'], [613, 429, 'rate_limited']]) {
    const context = removalFixture(call => call.options.method === 'DELETE'
      ? json({ error: { code, message: `private-error ${removalEnv.INSTAGRAM_DELETION_ACCESS_TOKEN}` } }, status) : undefined);
    let thrown;
    try { await context.remove('instagram'); } catch (error) { thrown = error; }
    assert.ok(failed(category)(thrown));
    assert.equal(JSON.stringify(thrown).includes('private-'), false);
    assert.equal(context.calls.filter(call => call.options.method === 'DELETE').length, 1);
  }
});

test('unknown deletion transport or response outcomes are uncertain rather than erased or replayed', async () => {
  const cases = [
    () => { throw new Error(`private-network ${removalEnv.INSTAGRAM_DELETION_ACCESS_TOKEN}`); },
    () => json({ error: { code: 190, message: 'private-error' } }, 503),
    () => new Response(null, { status: 302, headers: { Location: 'https://evil.example/?token=secret' } }),
    () => json({ error: { code: 999, message: 'private-error' } }, 400),
    () => new Response('private-error', { status: 404, headers: { 'Content-Type': 'text/plain' } }),
    () => json({ success: true, data: 'x'.repeat(70000) }),
    () => new Response('{bad-json', { headers: { 'Content-Type': 'application/json' } }),
  ];
  for (const respond of cases) {
    const context = removalFixture(call => call.options.method === 'DELETE' ? respond() : undefined);
    await assert.rejects(context.remove('facebook'), failed('removal_uncertain', true));
    assert.equal(context.calls.filter(call => call.options.method === 'DELETE').length, 1);
  }
});

test('a stalled DELETE has a bounded deadline and an uncertain outcome without retry', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let signal, started;
  const ready = new Promise(resolve => { started = resolve; });
  const context = removalFixture(call => {
    if (call.options.method !== 'DELETE') return;
    signal = call.options.signal;
    started();
    return new Promise(() => {});
  });
  const rejection = assert.rejects(context.remove('instagram'), failed('removal_uncertain', true));
  await ready;
  t.mock.timers.tick(5000);
  await rejection;
  assert.equal(signal.aborted, true);
  assert.equal(context.calls.filter(call => call.options.method === 'DELETE').length, 1);
});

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
