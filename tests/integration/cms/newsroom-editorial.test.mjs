import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { createNewsroomEditorial } from '../../../server/cms/newsroom-editorial.mjs';
import { newsroomIdentity } from '../../../server/cms/newsroom-access.mjs';
import { ADMIN_EMAIL } from '../../../server/cms/auth.mjs';

const DRAFT = { title: 'A local news story', slug: 'local-news', summary: 'News from the community.', body: 'The newsroom reports from the community.', author: 'Rayan FM', channels: ['website'] };
const CORRECTED_TRANSLATION = { language: 'ar', title: 'عنوان الخبر المصحح', summary: 'ملخص راجعه المحرر.', body: 'نص الخبر بعد التصحيح والمراجعة.', author: 'فريق التحرير' };
function fixture({ beforeCatalog } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  for (const name of ['0013_publishing.sql', '0014_publication_expiry.sql', '0015_publication_archive.sql', '0016_publication_translations.sql', '0024_newsroom.sql', '0025_newsroom_announcements.sql', '0027_newsroom_member_names.sql', '0029_newsroom_role_catalog.sql']) {
    if (name === '0029_newsroom_role_catalog.sql') beforeCatalog?.(sqlite);
    sqlite.exec(readFileSync(new globalThis.URL('../../../deployment/cms/migrations/' + name, import.meta.url), 'utf8'));
  }
  let at = Date.parse('2026-12-25T12:00:00Z'), failOutbox = false, beforeBatch = null, beforeStatement = null, translationCalls = 0;
  const queries = [], calls = [];
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    execute() {
      queries.push(sql);
      beforeStatement?.(sql, args);
      if (failOutbox && sql.includes('INSERT INTO newsroom_notifications')) throw new Error('outbox unavailable');
      return { results: sqlite.prepare(sql).all(...args).map(row => ({ ...row })) };
    },
    async first() { return this.execute().results[0] || null; },
    async all() { return this.execute(); },
    async run() { return { meta: { changes: sqlite.prepare(sql).run(...args).changes } }; },
  });
  const env = { CMS_PUBLISHING_ENABLED: 'true', CMS_EXPIRY_ENABLED: 'true', AI: { async run() {} }, CMS_DB: {
    prepare: sql => statement(sql), async batch(operations) {
      const hook = beforeBatch; beforeBatch = null; hook?.();
      sqlite.exec('BEGIN');
      try { const result = operations.map(operation => operation.execute()); sqlite.exec('COMMIT'); return result; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  } };
  const ready = { configured: true };
  const center = createPublishingCenter({ now: () => at++, enforceNewsroom: true,
    translate: async (_ai, source) => { translationCalls++; return { language: 'ar', title: 'عنوان الخبر', summary: source.summary ? 'ملخص الخبر.' : '', body: 'نص الخبر المترجم.', author: source.author ? 'فريق الريان' : '' }; },
    provider: { status: () => ({ enabled: true, channels: { website: ready, facebook: ready, instagram: ready } }),
      removalStatus: () => ({ website: ready, facebook: ready, instagram: ready }),
      deliver: async (_env, post, delivery) => { calls.push({ id: post.id, channel: delivery.channel }); return { status: 'published', externalId: 'website-' + post.id, publicUrl: 'https://rayanfm.net/news/' + post.slug + '/' }; },
    },
  });
  const newsroom = createNewsroomEditorial({ center, now: () => at++ });
  const customRole = (id, permissions) => sqlite.prepare(`INSERT INTO newsroom_roles(id,name_ar,name_en,profile,permissions_json,active,updated_at,updated_by,mutation_token)
      VALUES(?,?,?,'publisher',?,1,?,?,?)`).run(id, id, id, JSON.stringify(permissions), at, ADMIN_EMAIL, id);
  const member = async (email, role, categoryIds = ['general'], canPublish = false) => {
    sqlite.prepare(`INSERT INTO newsroom_memberships(email,role,category_ids_json,can_publish,updated_at,updated_by,mutation_token)
      VALUES(?,?,?,?,?,?,?)`).run(email, role, categoryIds === null ? null : JSON.stringify(categoryIds), canPublish ? 1 : 0, at, ADMIN_EMAIL, email);
    return newsroomIdentity({ email }, env);
  };
  return { sqlite, env, center, newsroom, queries, calls, member, customRole, get translationCalls() { return translationCalls; },
    beforeBatch: action => { beforeBatch = action; }, beforeStatement: action => { beforeStatement = action; },
    owner: () => newsroomIdentity({ email: ADMIN_EMAIL }, env),
    create: (identity, input = {}) => newsroom.create(env, { ...DRAFT, ...input }, identity),
    update: (post, identity, input = {}) => newsroom.update(env, post.id, { ...DRAFT, slug: post.slug, categoryId: post.newsroom.categoryId, revision: post.revision, ...input }, identity),
    command: (post, identity, action, input = {}) => newsroom.command(env, post.id, action, { revision: post.revision, ...input }, identity),
    notifications: () => sqlite.prepare('SELECT * FROM newsroom_notifications ORDER BY created_at,id').all().map(row => ({ ...row, payload: JSON.parse(row.payload_json) })),
    failOutbox: value => { failOutbox = value; }, close: () => sqlite.close(),
  };
}

const forbidden = error => error.status === 403;

test('category and author restrictions apply before private reads, writes and SQL pagination', async t => {
  const f = fixture(); t.after(f.close);
  const editor = await f.member('editor@example.test', 'writer');
  const other = await f.member('other@example.test', 'writer');
  const scoped = await f.member('breaking@example.test', 'manager', ['breaking-news'], true);
  const own = await f.create(editor);
  assert.equal(own.newsroom.authorEmail, editor.email);
  assert.equal(own.newsroom.categoryId, 'general');
  assert.ok(own.newsroom.availableActions.includes('update'));
  await assert.rejects(f.newsroom.get(f.env, own.id, other), forbidden);
  await assert.rejects(f.newsroom.get(f.env, own.id, scoped), forbidden);
  await assert.rejects(f.create(editor, { slug: 'not-authorized', categoryId: 'breaking-news' }), forbidden);
  assert.deepEqual(await f.newsroom.list(f.env, {}, other), { posts: [], total: 0, nextOffset: null });
  assert.deepEqual(await f.newsroom.list(f.env, {}, scoped), { posts: [], total: 0, nextOffset: null });
  const list = await f.newsroom.list(f.env, {}, editor);
  assert.equal(list.total, 1); assert.equal(list.posts[0].id, own.id);
  await assert.rejects(f.create(editor, { authorEmail: other.email }), { code: 'newsroom_invalid_input' });
});

test('feedback, assigned reviewer and resubmission notifications follow the revision workflow', async t => {
  const f = fixture(); t.after(f.close);
  const editor = await f.member('editor@example.test', 'writer');
  const admin = await f.member('admin@example.test', 'manager', ['general'], true);
  let post = await f.create(editor, { reviewerEmail: admin.email });
  post = await f.command(post, editor, 'submit');
  assert.equal(post.state, 'review');
  assert.equal(f.notifications().at(-1).recipient, admin.email);
  assert.equal(f.notifications().at(-1).event, 'article_submitted');
  await assert.rejects(f.command(post, admin, 'return'), { code: 'newsroom_feedback_required' });
  post = await f.command(post, admin, 'return', { feedback: 'Please confirm the location and include the source.' });
  assert.equal(post.state, 'draft'); assert.equal(post.newsroom.reviewerEmail, admin.email);
  assert.equal(f.notifications().at(-1).payload.feedback, 'Please confirm the location and include the source.');
  assert.equal(f.notifications().at(-1).recipient, editor.email);
  post = await f.update(post, editor, { body: 'The corrected report includes the location and source.' });
  post = await f.command(post, editor, 'submit');
  assert.equal(f.notifications().at(-1).event, 'revisions_submitted');
  assert.equal(f.notifications().at(-1).recipient, admin.email);
  assert.ok(post.newsroom.history.some(event => event.action === 'revisions_requested' && event.feedback.includes('confirm')));
  assert.equal(f.calls.length, 0, 'Review changes do not publish');
});

test('writers correct their own current translation without replacing the source or invoking AI', async t => {
  const f = fixture(); t.after(f.close);
  const writer = await f.member('writer@example.test', 'writer');
  const original = await f.create(writer);
  const sourceHash = f.sqlite.prepare('SELECT translation_source_hash FROM cms_publishing_posts WHERE id=?').get(original.id).translation_source_hash;
  assert.equal(f.translationCalls, 1);
  const saved = await f.update(original, writer, { translation: CORRECTED_TRANSLATION });
  assert.equal(saved.revision, original.revision + 1);
  assert.equal(saved.state, 'draft');
  assert.deepEqual(saved.translation, { ...CORRECTED_TRANSLATION, status: 'current' });
  for (const field of ['title', 'summary', 'body', 'author']) assert.equal(saved[field], original[field]);
  assert.equal(f.sqlite.prepare('SELECT translation_source_hash FROM cms_publishing_posts WHERE id=?').get(saved.id).translation_source_hash, sourceHash);
  assert.equal(f.translationCalls, 1, 'A manual correction must preserve the reviewed text without another model call');
  assert.deepEqual(saved.newsroom.history[0].summary, ['translation']);
  assert.equal(f.calls.length, 0);
});

test('Manager translation corrections return reviewed articles to draft and record only the changed field', async t => {
  for (const state of ['review', 'approved']) await t.test(state, async t => {
    const f = fixture(); t.after(f.close);
    const writer = await f.member('writer@example.test', 'writer');
    const manager = await f.member('manager@example.test', 'manager', ['general'], true);
    let post = await f.create(writer, { requireOwnerApproval: true });
    post = await f.command(post, writer, 'submit');
    if (state === 'approved') post = await f.command(post, manager, 'approve');
    const revision = post.revision;
    post = await f.update(post, manager, { translation: CORRECTED_TRANSLATION });
    assert.equal(post.state, 'draft'); assert.equal(post.revision, revision + 1);
    assert.equal(post.newsroom.authorEmail, writer.email);
    assert.equal(post.newsroom.ownerApprovalPending, true);
    assert.deepEqual(post.translation, { ...CORRECTED_TRANSLATION, status: 'current' });
    const approval = f.sqlite.prepare('SELECT approved_revision,approved_at,approved_by FROM cms_publishing_posts WHERE id=?').get(post.id);
    assert.deepEqual({ ...approval }, { approved_revision: null, approved_at: null, approved_by: null });
    assert.deepEqual(post.newsroom.history[0].summary, ['translation']);
    const mail = f.notifications().at(-1);
    assert.equal(mail.event, 'article_edited'); assert.equal(mail.recipient, writer.email);
    assert.deepEqual(mail.payload.changes, ['translation']);
    for (const value of Object.values(CORRECTED_TRANSLATION).slice(1)) {
      assert.equal(JSON.stringify(mail.payload).includes(value), false, 'Notification summaries do not contain private translation text');
      assert.equal(JSON.stringify(post.newsroom.history[0]).includes(value), false);
    }
    assert.equal(f.translationCalls, 1);
    assert.equal(f.calls.length, 0);
  });
});

test('translation corrections retain article author, revision and scheduled-state restrictions', async t => {
  const f = fixture(); t.after(f.close);
  const writer = await f.member('writer@example.test', 'writer');
  const other = await f.member('other@example.test', 'writer');
  const manager = await f.member('manager@example.test', 'manager', ['general'], true);
  let post = await f.create(writer);
  await assert.rejects(f.update(post, other, { translation: CORRECTED_TRANSLATION }), forbidden);
  await assert.rejects(f.create(writer, { slug: 'translation-on-create', translation: CORRECTED_TRANSLATION }), { code: 'newsroom_invalid_input' });
  await assert.rejects(f.command(post, writer, 'translate', { translation: CORRECTED_TRANSLATION }), { code: 'newsroom_invalid_input' });
  const stale = post;
  post = await f.update(post, writer, { translation: CORRECTED_TRANSLATION });
  await assert.rejects(f.update(stale, writer, { translation: { ...CORRECTED_TRANSLATION, title: 'تصحيح قديم' } }), { status: 409 });
  post = await f.command(post, writer, 'submit');
  post = await f.command(post, manager, 'publish');
  const before = f.sqlite.prepare('SELECT * FROM cms_publishing_posts WHERE id=?').get(post.id);
  const events = f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n;
  for (const identity of [writer, manager]) await assert.rejects(f.update(post, identity, { translation: CORRECTED_TRANSLATION }), forbidden);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_posts WHERE id=?').get(post.id), before);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n, events);
  assert.equal(f.translationCalls, 1);
});

test('revoking a writer during a translation correction leaves content and editorial effects unchanged', async t => {
  const f = fixture(); t.after(f.close);
  const writer = await f.member('writer@example.test', 'writer');
  const post = await f.create(writer);
  const before = f.sqlite.prepare('SELECT * FROM cms_publishing_posts WHERE id=?').get(post.id);
  const events = f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n;
  const notifications = f.notifications().length;
  f.beforeBatch(() => f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(writer.email));
  await assert.rejects(f.update(post, writer, { translation: CORRECTED_TRANSLATION }), { status: 409 });
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_posts WHERE id=?').get(post.id), before);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n, events);
  assert.equal(f.notifications().length, notifications);
  assert.equal(f.translationCalls, 1);
});

test('custom edit-request roles retain revision-bound author approval and consume it', async t => {
  const f = fixture(); t.after(f.close);
  const editor = await f.member('editor@example.test', 'writer');
  const permissions = JSON.parse(f.sqlite.prepare("SELECT permissions_json FROM newsroom_roles WHERE id='manager'").get().permissions_json).filter(key => key !== 'newsroom.posts.edit-direct');
  f.customRole('consent-reviewer', permissions);
  const admin = await f.member('admin@example.test', 'consent-reviewer', ['general'], true);
  const anotherAdmin = await f.member('another-admin@example.test', 'consent-reviewer', ['general'], true);
  let post = await f.create(editor);
  await assert.rejects(f.update(post, admin), { code: 'newsroom_action_not_allowed' });
  post = await f.command(post, admin, 'request-edit', { feedback: 'May I correct the headline and source details?' });
  assert.equal(post.newsroom.editRequestedBy, admin.email);
  assert.equal(f.notifications().at(-1).event, 'edit_approval_requested');
  post = await f.command(post, editor, 'approve-edit');
  assert.equal(post.newsroom.editApprovedRevision, post.revision);
  assert.equal(f.notifications().at(-1).recipient, admin.email);
  await assert.rejects(f.update(post, anotherAdmin), { code: 'newsroom_action_not_allowed' });
  const approvedRevision = post.revision;
  post = await f.update(post, admin, { title: 'Corrected local report' });
  assert.equal(post.title, 'Corrected local report');
  assert.equal(post.newsroom.authorEmail, editor.email);
  assert.equal(post.newsroom.editRequestedBy, null); assert.equal(post.newsroom.editApprovedRevision, null);
  const mail = f.notifications().at(-1);
  assert.equal(mail.event, 'article_edited'); assert.equal(mail.recipient, editor.email);
  assert.ok(mail.payload.changes.includes('title'));
  assert.equal(mail.payload.changes.includes('The newsroom reports'), false);
  await assert.rejects(f.update(post, admin), { code: 'newsroom_action_not_allowed' });
  await assert.rejects(f.newsroom.command(f.env, post.id, 'approve-edit', { revision: approvedRevision }, editor), { status: 409 });
});

test('a category or article owner gate cannot be bypassed and owner approval atomically queues publication', async t => {
  const f = fixture(); t.after(f.close);
  const owner = await f.owner();
  const editor = await f.member('editor@example.test', 'writer', ['breaking-news', 'general']);
  const admin = await f.member('admin@example.test', 'manager', ['breaking-news', 'general'], true);
  let post = await f.create(editor, { categoryId: 'breaking-news', reviewerEmail: admin.email });
  post = await f.command(post, editor, 'submit');
  post = await f.command(post, admin, 'approve');
  assert.equal(post.state, 'approved'); assert.equal(post.newsroom.ownerApprovalPending, true);
  assert.equal(f.notifications().at(-1).event, 'owner_approval_requested');
  assert.equal(f.notifications().at(-1).recipient, ADMIN_EMAIL);
  for (const action of ['schedule', 'publish', 'owner-approve']) await assert.rejects(f.command(post, admin, action), forbidden);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n, 0);
  post = await f.command(post, owner, 'owner-approve');
  assert.equal(post.state, 'scheduled'); assert.equal(post.newsroom.ownerApprovalPending, false);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n, 1);
  await f.center.tick(f.env);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM cms_publishing_deliveries WHERE status='published'").get().n, 1);
  assert.equal((await f.center.publicGet(f.env, post.slug)).title, post.title);
  let flagged = await f.create(editor, { slug: 'owner-flagged', requireOwnerApproval: true });
  await assert.rejects(f.update(flagged, editor, { requireOwnerApproval: false }), { code: 'newsroom_owner_approval_required' });
  flagged = await f.command(flagged, editor, 'submit');
  await assert.rejects(f.command(flagged, admin, 'publish'), forbidden);
  let moved = await f.create(editor, { slug: 'moving-category', categoryId: 'breaking-news' });
  moved = await f.update(moved, editor, { categoryId: 'general', requireOwnerApproval: false });
  assert.equal(moved.newsroom.requireOwnerApproval, true, 'Moving a draft cannot discard its category owner gate');
  moved = await f.command(moved, editor, 'submit');
  await assert.rejects(f.command(moved, admin, 'publish'), forbidden);
});

test('direct publish is one atomic guarded mutation and an outbox failure rolls back state and deliveries', async t => {
  const f = fixture(); t.after(f.close);
  const editor = await f.member('editor@example.test', 'writer');
  const admin = await f.member('admin@example.test', 'manager', ['general'], true);
  let post = await f.create(editor);
  post = await f.command(post, editor, 'submit');
  const events = f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n;
  f.failOutbox(true);
  await assert.rejects(f.command(post, admin, 'publish'), { status: 503 });
  assert.equal((await f.newsroom.get(f.env, post.id, admin)).state, 'review');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n, 0);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n, events);
  f.failOutbox(false);
  post = await f.command(post, admin, 'publish');
  assert.equal(post.state, 'scheduled');
  assert.equal(post.revision, 3, 'Submit then publish has no intermediate approval mutation');
  await assert.rejects(f.newsroom.command(f.env, post.id, 'publish', { revision: 2 }, admin), { status: 409 });
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n, 1);
});

test('changing category owner policy stops already queued work until owner approval without duplicating deliveries', async t => {
  const f = fixture(); t.after(f.close);
  const editor = await f.member('editor@example.test', 'writer');
  const admin = await f.member('admin@example.test', 'manager', ['general'], true);
  const owner = await f.owner();
  let post = await f.create(editor);
  post = await f.command(post, editor, 'submit');
  post = await f.command(post, admin, 'publish');
  f.sqlite.prepare("UPDATE newsroom_categories SET owner_approval=1 WHERE id='general'").run();
  assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
  post = await f.newsroom.get(f.env, post.id, owner);
  assert.equal(post.newsroom.ownerApprovalPending, true);
  post = await f.command(post, owner, 'owner-approve');
  assert.equal(post.newsroom.ownerApprovalPending, false);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n, 1);
  await f.center.tick(f.env);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM cms_publishing_deliveries WHERE status='published'").get().n, 1);
});

test('scoped managers review but cannot publish, and inactive or out-of-scope reviewers are rejected', async t => {
  const f = fixture(); t.after(f.close);
  const editor = await f.member('editor@example.test', 'writer');
  const manager = await f.member('manager@example.test', 'manager');
  const outside = await f.member('outside@example.test', 'manager', ['breaking-news'], true);
  await assert.rejects(f.create(editor, { reviewerEmail: outside.email }), { code: 'newsroom_reviewer_invalid' });
  let post = await f.create(editor, { reviewerEmail: manager.email });
  post = await f.command(post, editor, 'submit');
  post = await f.command(post, manager, 'approve');
  assert.equal(post.state, 'approved');
  assert.ok(!post.newsroom.availableActions.includes('publish'));
  await assert.rejects(f.command(post, manager, 'publish'), forbidden);
});

test('a full private page has constant bounded query count and no outside-category totals or history', async t => {
  const f = fixture(); t.after(f.close);
  const owner = await f.owner();
  const admin = await f.member('admin@example.test', 'manager', ['general'], true);
  for (let index = 0; index < 101; index++) await f.create(owner, { slug: `item-${index}`, categoryId: index === 100 ? 'breaking-news' : 'general' });
  const before = f.queries.length;
  const page = await f.newsroom.list(f.env, {}, admin);
  assert.equal(page.posts.length, 100); assert.equal(page.total, 100); assert.equal(page.nextOffset, null);
  assert.ok(page.posts.every(post => post.newsroom.categoryId === 'general'));
  assert.ok(f.queries.length - before <= 5, 'Scopes, deliveries, metadata and history are read in bounded bulk queries');
});

test('reopening cancelled or confirmed-removed publications needs no revision feedback and keeps core conflicts', async t => {
  const f = fixture(); t.after(f.close);
  const owner = await f.owner();
  let cancelled = await f.create(owner, { slug: 'cancel-and-reopen' });
  cancelled = await f.command(cancelled, owner, 'submit');
  cancelled = await f.command(cancelled, owner, 'approve');
  cancelled = await f.command(cancelled, owner, 'schedule', { scheduledAt: '2026-12-26T12:00:00Z' });
  cancelled = await f.command(cancelled, owner, 'cancel');
  cancelled = await f.command(cancelled, owner, 'return');
  assert.equal(cancelled.state, 'draft'); assert.deepEqual(cancelled.deliveries, []);
  await assert.rejects(f.command(cancelled, owner, 'schedule'), { code: 'publishing_invalid_transition', status: 409 });
  let live = await f.create(owner, { slug: 'unpublish-and-reopen' });
  live = await f.command(live, owner, 'submit');
  live = await f.command(live, owner, 'publish');
  await f.center.tick(f.env);
  live = await f.newsroom.get(f.env, live.id, owner);
  await assert.rejects(f.command(live, owner, 'return'), { status: 409 });
  live = await f.command(live, owner, 'unpublish');
  await assert.rejects(f.command(live, owner, 'return'), { status: 409 });
  await f.center.expire(f.env);
  live = await f.newsroom.get(f.env, live.id, owner);
  assert.equal(live.deliveries[0].removalStatus, 'removed');
  live = await f.command(live, owner, 'return');
  assert.equal(live.state, 'draft'); assert.deepEqual(live.deliveries, []);
  assert.equal(f.notifications().at(-1).event, 'article_restored');
});

test('published translation refresh requires current Manager authority and preserves delivery receipts', async t => {
  const f = fixture(); t.after(f.close);
  const owner = await f.owner();
  const editor = await f.member('editor@example.test', 'writer');
  const other = await f.member('other@example.test', 'writer');
  const admin = await f.member('admin@example.test', 'manager', ['general'], true);
  const publisher = await f.member('publisher@example.test', 'publisher', ['general'], true);
  let post = await f.create(editor, { requireOwnerApproval: true });
  post = await f.command(post, editor, 'submit');
  post = await f.command(post, owner, 'owner-approve');
  await f.center.tick(f.env);
  post = await f.newsroom.get(f.env, post.id, editor);
  const receipt = structuredClone(post.deliveries[0]);
  await assert.rejects(f.command(post, other, 'translate'), forbidden);
  await assert.rejects(f.command(post, editor, 'translate'), forbidden);
  await assert.rejects(f.command(post, publisher, 'translate'), forbidden);
  await assert.rejects(f.update(post, owner), { code: 'newsroom_action_not_allowed', status: 403 });
  assert.equal(post.newsroom.availableActions.includes('translate'), false);
  post = await f.command(post, admin, 'translate');
  assert.equal(post.state, 'scheduled'); assert.equal(post.newsroom.ownerApprovalPending, false, 'Identical regeneration does not discard an owner grant');
  assert.deepEqual(post.deliveries[0], receipt);
  f.sqlite.prepare("UPDATE cms_publishing_posts SET translation_language=NULL,translated_title='',translated_summary='',translated_body='',translated_author='',translation_status='none',translation_source_hash=NULL WHERE id=?").run(post.id);
  post = await f.command(post, admin, 'translate');
  assert.equal(post.translation.status, 'current'); assert.equal(post.newsroom.ownerApprovalPending, true, 'Changed public translation requires renewed owner approval for future jobs');
  assert.deepEqual(post.deliveries[0], receipt);
  assert.equal((await f.center.publicGet(f.env, post.slug)).translation.status, 'current', 'Published backfill remains visible without republishing');
  const count = f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n;
  await assert.rejects(f.command(post, admin, 'translate'), forbidden);
  post = await f.command(post, owner, 'owner-approve');
  post = await f.command(post, owner, 'translate');
  assert.equal(post.state, 'scheduled'); assert.equal(post.newsroom.editApprovedRevision, null);
  assert.deepEqual(post.deliveries[0], receipt);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n, count);
  assert.equal(f.notifications().at(-1).recipient, editor.email);
});

test('an explicitly permitted admin publishes Breaking News with a separate version-bound grant and no owner approval', async t => {
  const f = fixture(); t.after(f.close);
  await f.member('direct@example.test', 'manager', ['breaking-news'], true);
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_breaking_news=1 WHERE email=?').run('direct@example.test');
  const admin = await newsroomIdentity({ email: 'direct@example.test' }, f.env);
  let post = await f.create(admin, { categoryId: 'breaking-news' });
  post = await f.command(post, admin, 'submit');
  assert.ok(post.newsroom.availableActions.includes('publish'));
  post = await f.command(post, admin, 'approve');
  assert.equal(post.newsroom.ownerApprovalPending, false);
  assert.equal(f.notifications().some(row => row.event === 'owner_approval_requested'), false);
  post = await f.command(post, admin, 'publish');
  const grant = f.sqlite.prepare('SELECT owner_approved_revision,breaking_direct_revision,breaking_direct_by FROM newsroom_post_workflow WHERE post_id=?').get(post.id);
  assert.equal(grant.owner_approved_revision, null, 'Direct permission must not be recorded as owner approval');
  assert.equal(grant.breaking_direct_revision, post.revision);
  assert.equal(grant.breaking_direct_by, admin.email);
  await f.center.tick(f.env);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM cms_publishing_deliveries WHERE status='published'").get().n, 1);
});

test('direct Breaking News permission respects explicit owner review and owner gates on other categories', async t => {
  const f = fixture(); t.after(f.close);
  await f.member('direct@example.test', 'manager', null, true);
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_breaking_news=1 WHERE email=?').run('direct@example.test');
  const admin = await newsroomIdentity({ email: 'direct@example.test' }, f.env);
  let explicit = await f.create(admin, { categoryId: 'breaking-news', requireOwnerApproval: true });
  explicit = await f.command(explicit, admin, 'submit');
  await assert.rejects(f.command(explicit, admin, 'publish'), { code: 'newsroom_owner_approval_required' });
  explicit = await f.command(explicit, admin, 'request-owner-approval');
  assert.equal(explicit.newsroom.ownerApprovalPending, true);
  assert.equal(f.notifications().at(-1).event, 'owner_approval_requested');
  f.sqlite.prepare("UPDATE newsroom_categories SET owner_approval=1 WHERE id='general'").run();
  let other = await f.create(admin, { slug: 'other-category' });
  other = await f.command(other, admin, 'submit');
  await assert.rejects(f.command(other, admin, 'publish'), { code: 'newsroom_owner_approval_required' });
  assert.equal(f.calls.length, 0);
});

test('queued direct grants stop after permission, role activation, publishing or category scope revocation', async t => {
  for (const change of ['can_publish_breaking_news=0', 'active=0', 'can_publish_breaking_news=0,can_publish=0', `category_ids_json='["general"]'`]) {
    await t.test(change, async child => {
      const f = fixture(); child.after(f.close);
      await f.member('direct@example.test', 'manager', null, true);
      f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_breaking_news=1 WHERE email=?').run('direct@example.test');
      const admin = await newsroomIdentity({ email: 'direct@example.test' }, f.env);
      let post = await f.create(admin, { categoryId: 'breaking-news' });
      post = await f.command(post, admin, 'submit');
      post = await f.command(post, admin, 'publish');
      f.sqlite.exec(`UPDATE newsroom_memberships SET ${change} WHERE email='direct@example.test'`);
      assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
      assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM cms_publishing_deliveries WHERE status='published'").get().n, 0, 'A stale queued grant cannot outlive the admin permission');
      const owner = await f.owner();
      post = await f.newsroom.get(f.env, post.id, owner);
      assert.equal(post.newsroom.ownerApprovalPending, true);
      post = await f.command(post, owner, 'owner-approve');
      await f.center.tick(f.env);
      assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM cms_publishing_deliveries WHERE status='published'").get().n, 1, 'Owner approval can release the original queued delivery');
      assert.equal(post.deliveries.length, 1);
    });
  }
});

test('returning or editing a directly approved Breaking News version clears its direct grant', async t => {
  const f = fixture(); t.after(f.close);
  await f.member('direct@example.test', 'manager', null, true);
  f.sqlite.prepare('UPDATE newsroom_memberships SET can_publish_breaking_news=1 WHERE email=?').run('direct@example.test');
  const admin = await newsroomIdentity({ email: 'direct@example.test' }, f.env);
  let post = await f.create(admin, { categoryId: 'breaking-news' });
  post = await f.command(post, admin, 'submit');
  post = await f.command(post, admin, 'approve');
  post = await f.command(post, admin, 'return', { feedback: 'Update the facts before publication.' });
  post = await f.update(post, admin, { body: 'A corrected report from the community.' });
  const grant = f.sqlite.prepare('SELECT breaking_direct_revision,breaking_direct_by FROM newsroom_post_workflow WHERE post_id=?').get(post.id);
  assert.equal(grant.breaking_direct_revision, null); assert.equal(grant.breaking_direct_by, null);
  assert.equal(post.state, 'draft'); assert.equal(f.calls.length, 0);
});

test('Writers and Broadcasters have only their own draft and submission controls', async t => {
  for (const role of ['writer', 'broadcaster']) await t.test(role, async t => {
    const f = fixture(); t.after(f.close);
    const writer = await f.member('writer@example.test', role);
    const other = await f.member('other@example.test', 'writer');
    let post = await f.create(writer);
    const outside = await f.create(other, { slug: 'another-writer' });
    assert.deepEqual(new Set(post.newsroom.availableActions), new Set(['submit', 'update', 'translate']));
    await assert.rejects(f.newsroom.get(f.env, outside.id, writer), forbidden);
    await assert.rejects(f.update(outside, writer), forbidden);
    post = await f.command(post, writer, 'submit');
    assert.deepEqual(post.newsroom.availableActions, []);
    await assert.rejects(f.update(post, writer), forbidden);
    for (const action of ['return', 'approve', 'publish', 'schedule', 'cancel', 'expiry', 'retry', 'delete', 'translate']) {
      await assert.rejects(f.command(post, writer, action, { feedback: 'A valid request body.' }), forbidden);
    }
  });
});

test('Publishers immediately edit reviewed articles atomically and notify the original writer without consent mail', async t => {
  const f = fixture(); t.after(f.close);
  const writer = await f.member('writer@example.test', 'writer');
  const publisher = await f.member('publisher@example.test', 'publisher', ['general'], true);
  const owner = await f.owner();
  let post = await f.create(writer, { requireOwnerApproval: true });
  post = await f.command(post, writer, 'submit');
  assert.ok((await f.newsroom.get(f.env, post.id, publisher)).newsroom.availableActions.includes('update'));
  const revision = post.revision;
  post = await f.update(post, publisher, { title: 'A corrected headline' });
  assert.equal(post.state, 'draft'); assert.equal(post.revision, revision + 1);
  assert.equal(post.newsroom.authorEmail, writer.email);
  assert.equal(post.newsroom.editRequestedBy, null);
  const notification = f.notifications().at(-1);
  assert.equal(notification.event, 'article_edited'); assert.equal(notification.recipient, writer.email);
  assert.deepEqual(notification.payload.changes, ['title']);
  assert.equal(f.notifications().some(row => row.event === 'edit_approval_requested'), false);
  post = await f.command(post, writer, 'submit');
  post = await f.command(post, publisher, 'approve');
  assert.ok((await f.newsroom.get(f.env, post.id, publisher)).newsroom.availableActions.includes('update'));
  post = await f.update(post, owner, { title: 'The owner correction' });
  assert.equal(post.state, 'draft'); assert.equal(post.newsroom.ownerApprovalPending, true);
  assert.equal(f.sqlite.prepare('SELECT approved_revision FROM cms_publishing_posts WHERE id=?').get(post.id).approved_revision, null);
  assert.equal(f.notifications().at(-1).recipient, writer.email);
});

test('a failed direct-edit notification rolls back the content, state, approval and history together', async t => {
  const f = fixture(); t.after(f.close);
  const writer = await f.member('writer@example.test', 'writer');
  const publisher = await f.member('publisher@example.test', 'publisher', ['general'], true);
  let post = await f.create(writer);
  post = await f.command(post, writer, 'submit');
  const events = f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n;
  f.failOutbox(true);
  await assert.rejects(f.update(post, publisher, { title: 'A corrected headline' }), { status: 503 });
  f.failOutbox(false);
  const saved = await f.newsroom.get(f.env, post.id, writer);
  assert.equal(saved.title, post.title); assert.equal(saved.state, 'review'); assert.equal(saved.revision, post.revision);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n, events);
});

test('Publishers cannot publish, schedule, stop or delete restricted publications even after Owner approval', async t => {
  const f = fixture(); t.after(f.close);
  const writer = await f.member('writer@example.test', 'writer', ['general', 'breaking-news']);
  const publisher = await f.member('publisher@example.test', 'publisher', ['general', 'breaking-news'], true);
  const manager = await f.member('manager@example.test', 'manager', ['general', 'breaking-news'], true);
  const owner = await f.owner();
  let post = await f.create(writer, { categoryId: 'breaking-news' });
  post = await f.command(post, writer, 'submit');
  post = await f.command(post, publisher, 'approve');
  assert.equal(post.newsroom.ownerApprovalPending, true);
  await assert.rejects(f.command(post, publisher, 'publish'), forbidden);
  post = await f.command(post, owner, 'owner-approve');
  assert.equal(post.newsroom.ownerApprovalPending, false);
  const actions = (await f.newsroom.get(f.env, post.id, publisher)).newsroom.availableActions;
  for (const action of ['publish', 'schedule', 'cancel', 'retry', 'expiry', 'retry-removal', 'unpublish', 'delete']) {
    assert.equal(actions.includes(action), false);
    await assert.rejects(f.command(post, publisher, action), forbidden);
  }
  post = await f.command(post, manager, 'cancel');
  assert.equal(post.state, 'cancelled');
});

test('custom catalog roles control review and publication without depending on their names', async t => {
  const f = fixture(); t.after(f.close);
  const permissions = JSON.parse(f.sqlite.prepare("SELECT permissions_json FROM newsroom_roles WHERE id='manager'").get().permissions_json);
  f.customRole('desk-chief', permissions);
  const reviewer = await f.member('chief@example.test', 'desk-chief', ['general'], true);
  const writer = await f.member('writer@example.test', 'writer');
  let post = await f.create(writer, { reviewerEmail: reviewer.email });
  post = await f.command(post, writer, 'submit');
  post = await f.update(post, reviewer, { summary: 'A desk-reviewed report.' });
  post = await f.command(post, reviewer, 'submit');
  post = await f.command(post, reviewer, 'publish');
  await f.center.tick(f.env);
  assert.equal(post.newsroom.reviewerEmail, reviewer.email);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM cms_publishing_deliveries WHERE status='published'").get().n, 1);
});

test('a custom stop-only role can stop unrestricted publications while its member flag remains current', async t => {
  const f = fixture(); t.after(f.close);
  f.customRole('stop-desk', ['newsroom.access', 'newsroom.posts.read', 'newsroom.posts.read-all', 'newsroom.posts.stop']);
  const stopper = await f.member('stopper@example.test', 'stop-desk', ['general'], true);
  const owner = await f.owner();
  let post = await f.create(owner);
  post = await f.command(post, owner, 'submit');
  post = await f.command(post, owner, 'publish');
  assert.equal(stopper.newsroomCanPublish, false);
  assert.ok((await f.newsroom.get(f.env, post.id, stopper)).newsroom.availableActions.includes('cancel'));
  post = await f.command(post, stopper, 'cancel');
  assert.equal(post.state, 'cancelled');
});

test('final mutation guards recheck current member, role, scope, category and reviewer authority', async t => {
  for (const operation of ['create', 'edit', 'publish', 'stop', 'category', 'reviewer', 'request-edit']) await t.test(operation, async t => {
    const f = fixture(); t.after(f.close);
    const writer = await f.member('writer@example.test', 'writer');
    let role = 'manager';
    if (operation === 'request-edit') {
      role = 'consent-reviewer';
      f.customRole(role, JSON.parse(f.sqlite.prepare("SELECT permissions_json FROM newsroom_roles WHERE id='manager'").get().permissions_json)
        .filter(key => key !== 'newsroom.posts.edit-direct'));
    }
    const manager = await f.member('manager@example.test', role, ['general'], true);
    let post = await f.create(writer, { reviewerEmail: manager.email });
    if (['edit', 'publish', 'stop', 'category', 'request-edit'].includes(operation)) post = await f.command(post, writer, 'submit');
    if (operation === 'stop') post = await f.command(post, manager, 'publish');
    const before = f.sqlite.prepare('SELECT * FROM cms_publishing_posts WHERE id=?').get(post.id);
    const events = f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n;
    const notifications = f.notifications().length;
    const mutate = operation === 'create'
      ? () => f.create(writer, { slug: 'revoked-create' })
      : operation === 'edit' ? () => f.update(post, manager, { title: 'Revoked correction' })
        : operation === 'reviewer' ? () => f.command(post, writer, 'submit')
          : operation === 'request-edit' ? () => f.command(post, manager, 'request-edit', { feedback: 'May I edit?' })
            : () => f.command(post, manager, operation === 'stop' ? 'cancel' : 'publish');
    f.beforeBatch(() => {
      if (operation === 'category') f.sqlite.prepare("UPDATE newsroom_categories SET owner_approval=1,revision=revision+1 WHERE id='general'").run();
      else if (operation === 'reviewer') f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(manager.email);
      else if (operation === 'edit') f.sqlite.prepare('UPDATE newsroom_memberships SET category_ids_json=? WHERE email=?').run('["breaking-news"]', manager.email);
      else if (operation === 'publish') f.sqlite.prepare("UPDATE newsroom_roles SET permissions_json=json_remove(permissions_json,(SELECT '$['||key||']' FROM json_each(permissions_json) WHERE value='newsroom.posts.publish')) WHERE id='manager'").run();
      else f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(operation === 'create' ? writer.email : manager.email);
    });
    await assert.rejects(mutate(), { status: 409 });
    assert.deepEqual(f.sqlite.prepare('SELECT * FROM cms_publishing_posts WHERE id=?').get(post.id), before);
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM newsroom_editorial_events').get().n, events);
    assert.equal(f.notifications().length, notifications);
    if (operation === 'create') assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_posts').get().n, 1);
  });
});

test('ordinary queued publication authority is rechecked during selection and atomic claim', async t => {
  for (const atClaim of [false, true]) for (const change of ['member', 'role', 'scope', 'publish-flag']) await t.test(`${change}:${atClaim ? 'claim' : 'selection'}`, async t => {
    const f = fixture(); t.after(f.close);
    const writer = await f.member('writer@example.test', 'writer');
    const publisher = await f.member('publisher@example.test', 'publisher', ['general'], true);
    let post = await f.create(writer);
    post = await f.command(post, writer, 'submit');
    post = await f.command(post, publisher, 'publish');
    const revoke = () => {
      if (change === 'role') f.sqlite.prepare("UPDATE newsroom_roles SET active=0 WHERE id='publisher'").run();
      else if (change === 'scope') f.sqlite.prepare('UPDATE newsroom_memberships SET category_ids_json=? WHERE email=?').run('["breaking-news"]', publisher.email);
      else f.sqlite.prepare(`UPDATE newsroom_memberships SET ${change === 'member' ? 'active=0' : 'can_publish=0'} WHERE email=?`).run(publisher.email);
    };
    if (atClaim) f.beforeStatement(sql => {
      if (/UPDATE cms_publishing_deliveries SET status='processing'/.test(sql)) { f.beforeStatement(null); revoke(); }
    });
    else revoke();
    assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
    assert.equal(f.sqlite.prepare("SELECT COUNT(*) n FROM cms_publishing_deliveries WHERE status='published'").get().n, 0);
    assert.equal(f.sqlite.prepare('SELECT publication_requested_by FROM newsroom_post_workflow WHERE post_id=?').get(post.id).publication_requested_by, publisher.email);
  });
});

test('an Owner publication request remains valid after the original Writer is revoked', async t => {
  const f = fixture(); t.after(f.close);
  const writer = await f.member('writer@example.test', 'writer');
  const owner = await f.owner();
  let post = await f.create(writer, { requireOwnerApproval: true });
  post = await f.command(post, writer, 'submit');
  post = await f.command(post, owner, 'owner-approve');
  f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(writer.email);
  assert.deepEqual(await f.center.tick(f.env), { processed: 1 });
  assert.equal(f.sqlite.prepare('SELECT publication_requested_by FROM newsroom_post_workflow WHERE post_id=?').get(post.id).publication_requested_by, ADMIN_EMAIL);
});

test('catalog migration preserves a legacy direct Breaking News grant and its queued publication authority', async t => {
  const f = fixture({ beforeCatalog(sqlite) {
    sqlite.prepare(`INSERT INTO newsroom_memberships(email,role,category_ids_json,can_publish,can_publish_breaking_news,updated_at,updated_by,mutation_token)
      VALUES(?,'admin','["breaking-news"]',1,1,0,?,'legacy-member')`).run('legacy@example.test', ADMIN_EMAIL);
    sqlite.prepare(`INSERT INTO cms_publishing_posts(id,revision,title,slug,body,channels_json,state,scheduled_at,approved_revision,approved_at,approved_by,created_at,updated_at,updated_by,mutation_token)
      VALUES('legacy-post',4,'Legacy breaking story','legacy-breaking','An approved legacy article.','["website"]','scheduled',0,4,0,?,0,0,?,'legacy-post-token')`).run('legacy@example.test', 'legacy@example.test');
    sqlite.prepare(`INSERT INTO newsroom_post_workflow(post_id,category_id,author_email,breaking_direct_revision,breaking_direct_by,mutation_token)
      VALUES('legacy-post','breaking-news',?,4,?,'legacy-workflow-token')`).run('legacy@example.test', 'legacy@example.test');
    sqlite.prepare(`INSERT INTO cms_publishing_audit(id,post_id,revision,actor,action,at) VALUES('legacy-audit','legacy-post',4,?,'publish',0)`).run('legacy@example.test');
    sqlite.exec(`INSERT INTO cms_publishing_deliveries(id,post_id,channel,next_attempt_at,created_at,updated_at,mutation_token)
      VALUES('legacy-delivery','legacy-post','website',0,0,0,'legacy-delivery-token')`);
  } }); t.after(f.close);
  assert.equal(f.sqlite.prepare('SELECT role FROM newsroom_memberships WHERE email=?').get('legacy@example.test').role, 'manager');
  const workflow = f.sqlite.prepare("SELECT * FROM newsroom_post_workflow WHERE post_id='legacy-post'").get();
  assert.equal(workflow.breaking_direct_revision, 4); assert.equal(workflow.breaking_direct_by, 'legacy@example.test');
  assert.equal(workflow.publication_requested_by, 'legacy@example.test');
  assert.deepEqual(await f.center.tick(f.env), { processed: 1 });
  assert.equal(f.sqlite.prepare("SELECT status FROM cms_publishing_deliveries WHERE id='legacy-delivery'").get().status, 'published');
});

test('explicit retry adopts the current authorized publisher after the original requester is revoked', async t => {
  const f = fixture(); t.after(f.close);
  const writer = await f.member('writer@example.test', 'writer');
  const original = await f.member('original@example.test', 'manager', ['general'], true);
  const current = await f.member('current@example.test', 'manager', ['general'], true);
  let post = await f.create(writer);
  post = await f.command(post, writer, 'submit');
  post = await f.command(post, original, 'publish');
  f.sqlite.prepare("UPDATE cms_publishing_deliveries SET status='failed',error_code='publishing_provider_failed' WHERE post_id=?").run(post.id);
  f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(original.email);
  assert.deepEqual(await f.center.tick(f.env), { processed: 0 });
  post = await f.command(post, current, 'retry');
  assert.equal(f.sqlite.prepare('SELECT publication_requested_by FROM newsroom_post_workflow WHERE post_id=?').get(post.id).publication_requested_by, current.email);
  assert.deepEqual(await f.center.tick(f.env), { processed: 1 });
});

test('private article get and paginated lists use current SQL capabilities and category scopes', async t => {
  for (const revoke of ['active', 'role', 'capability', 'scope']) await t.test(revoke, async t => {
    const f = fixture(); t.after(f.close);
    const writer = await f.member('writer@example.test', 'writer');
    const publisher = await f.member('publisher@example.test', 'publisher', ['general'], true);
    const post = await f.create(writer);
    if (revoke === 'active') f.sqlite.prepare('UPDATE newsroom_memberships SET active=0 WHERE email=?').run(publisher.email);
    else if (revoke === 'role') f.sqlite.prepare("UPDATE newsroom_memberships SET role='writer' WHERE email=?").run(publisher.email);
    else if (revoke === 'capability') f.sqlite.prepare("UPDATE newsroom_roles SET permissions_json=json_remove(permissions_json,(SELECT '$['||key||']' FROM json_each(permissions_json) WHERE value='newsroom.posts.read-all')) WHERE id='publisher'").run();
    else f.sqlite.prepare('UPDATE newsroom_memberships SET category_ids_json=? WHERE email=?').run('["breaking-news"]', publisher.email);
    await assert.rejects(f.newsroom.get(f.env, post.id, publisher), forbidden);
    assert.deepEqual(await f.newsroom.list(f.env, {}, publisher), { posts: [], total: 0, nextOffset: null });
  });
});

test('revocation during private article reads cannot return already loaded content or editorial history', async t => {
  for (const operation of ['get', 'list']) await t.test(operation, async t => {
    const f = fixture(); t.after(f.close);
    const writer = await f.member('writer@example.test', 'writer');
    const publisher = await f.member('publisher@example.test', 'publisher', ['general'], true);
    const post = await f.create(writer);
    f.beforeStatement(sql => {
      const lastRead = operation === 'get' ? sql.includes('WHERE w.post_id=? AND (') : sql.includes('ROW_NUMBER() OVER(PARTITION BY post_id');
      if (!lastRead) return;
      f.beforeStatement(null);
      f.sqlite.prepare('UPDATE newsroom_memberships SET category_ids_json=? WHERE email=?').run('["breaking-news"]', publisher.email);
    });
    await assert.rejects(operation === 'get' ? f.newsroom.get(f.env, post.id, publisher) : f.newsroom.list(f.env, {}, publisher), forbidden);
  });
});
