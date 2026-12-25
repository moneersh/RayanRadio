import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createPublishingCenter } from '../../../server/cms/publishing.mjs';
import { createNewsroomEditorial } from '../../../server/cms/newsroom-editorial.mjs';
import { newsroomIdentity } from '../../../server/cms/newsroom-access.mjs';
import { ADMIN_EMAIL } from '../../../server/cms/auth.mjs';

const DRAFT = { title: 'A local news story', slug: 'local-news', summary: 'News from the community.', body: 'The newsroom reports from the community.', author: 'Rayan FM', channels: ['website'] };
function fixture() {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec('PRAGMA foreign_keys=ON');
  for (const name of ['0013_publishing.sql', '0014_publication_expiry.sql', '0015_publication_archive.sql', '0016_publication_translations.sql', '0024_newsroom.sql', '0025_newsroom_announcements.sql']) {
    sqlite.exec(readFileSync(new globalThis.URL('../../../deployment/cms/migrations/' + name, import.meta.url), 'utf8'));
  }
  let at = Date.parse('2026-12-25T12:00:00Z'), failOutbox = false;
  const queries = [], calls = [];
  const statement = (sql, args = []) => ({
    bind: (...values) => statement(sql, values),
    execute() {
      queries.push(sql);
      if (failOutbox && sql.includes('INSERT INTO newsroom_notifications')) throw new Error('outbox unavailable');
      return { results: sqlite.prepare(sql).all(...args).map(row => ({ ...row })) };
    },
    async first() { return this.execute().results[0] || null; },
    async all() { return this.execute(); },
    async run() { return { meta: { changes: sqlite.prepare(sql).run(...args).changes } }; },
  });
  const env = { CMS_PUBLISHING_ENABLED: 'true', CMS_EXPIRY_ENABLED: 'true', AI: { async run() {} }, CMS_DB: {
    prepare: sql => statement(sql), async batch(operations) {
      sqlite.exec('BEGIN');
      try { const result = operations.map(operation => operation.execute()); sqlite.exec('COMMIT'); return result; }
      catch (error) { sqlite.exec('ROLLBACK'); throw error; }
    },
  } };
  const ready = { configured: true };
  const center = createPublishingCenter({ now: () => at++, enforceNewsroom: true,
    translate: async (_ai, source) => ({ language: 'ar', title: 'عنوان الخبر', summary: source.summary ? 'ملخص الخبر.' : '', body: 'نص الخبر المترجم.', author: source.author ? 'فريق الريان' : '' }),
    provider: { status: () => ({ enabled: true, channels: { website: ready, facebook: ready, instagram: ready } }),
      removalStatus: () => ({ website: ready, facebook: ready, instagram: ready }),
      deliver: async (_env, post, delivery) => { calls.push({ id: post.id, channel: delivery.channel }); return { status: 'published', externalId: 'website-' + post.id, publicUrl: 'https://rayanfm.net/news/' + post.slug + '/' }; },
    },
  });
  const newsroom = createNewsroomEditorial({ center, now: () => at++ });
  const member = async (email, role, categoryIds = ['general'], canPublish = false) => {
    sqlite.prepare(`INSERT INTO newsroom_memberships(email,role,category_ids_json,can_publish,updated_at,updated_by,mutation_token)
      VALUES(?,?,?,?,?,?,?)`).run(email, role, categoryIds === null ? null : JSON.stringify(categoryIds), canPublish ? 1 : 0, at, ADMIN_EMAIL, email);
    return newsroomIdentity({ email }, env);
  };
  return { sqlite, env, center, newsroom, queries, calls, member,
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
  const editor = await f.member('editor@example.test', 'editor');
  const other = await f.member('other@example.test', 'editor');
  const scoped = await f.member('breaking@example.test', 'admin', ['breaking-news'], true);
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
  const editor = await f.member('editor@example.test', 'editor');
  const admin = await f.member('admin@example.test', 'admin', ['general'], true);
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

test('admin edits require revision-bound author approval for that administrator and consume it', async t => {
  const f = fixture(); t.after(f.close);
  const editor = await f.member('editor@example.test', 'editor');
  const admin = await f.member('admin@example.test', 'admin', ['general'], true);
  const anotherAdmin = await f.member('another-admin@example.test', 'admin', ['general'], true);
  let post = await f.create(editor);
  await assert.rejects(f.update(post, admin), { code: 'newsroom_editor_approval_required' });
  post = await f.command(post, admin, 'request-edit', { feedback: 'May I correct the headline and source details?' });
  assert.equal(post.newsroom.editRequestedBy, admin.email);
  assert.equal(f.notifications().at(-1).event, 'edit_approval_requested');
  post = await f.command(post, editor, 'approve-edit');
  assert.equal(post.newsroom.editApprovedRevision, post.revision);
  assert.equal(f.notifications().at(-1).recipient, admin.email);
  await assert.rejects(f.update(post, anotherAdmin), { code: 'newsroom_editor_approval_required' });
  const approvedRevision = post.revision;
  post = await f.update(post, admin, { title: 'Corrected local report' });
  assert.equal(post.title, 'Corrected local report');
  assert.equal(post.newsroom.authorEmail, editor.email);
  assert.equal(post.newsroom.editRequestedBy, null); assert.equal(post.newsroom.editApprovedRevision, null);
  const mail = f.notifications().at(-1);
  assert.equal(mail.event, 'article_edited'); assert.equal(mail.recipient, editor.email);
  assert.ok(mail.payload.changes.includes('title'));
  assert.equal(mail.payload.changes.includes('The newsroom reports'), false);
  await assert.rejects(f.update(post, admin), { code: 'newsroom_editor_approval_required' });
  await assert.rejects(f.newsroom.command(f.env, post.id, 'approve-edit', { revision: approvedRevision }, editor), { status: 409 });
});

test('a category or article owner gate cannot be bypassed and owner approval atomically queues publication', async t => {
  const f = fixture(); t.after(f.close);
  const owner = await f.owner();
  const editor = await f.member('editor@example.test', 'editor', ['breaking-news', 'general']);
  const admin = await f.member('admin@example.test', 'admin', ['breaking-news', 'general'], true);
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
  const editor = await f.member('editor@example.test', 'editor');
  const admin = await f.member('admin@example.test', 'admin', ['general'], true);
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
  const editor = await f.member('editor@example.test', 'editor');
  const admin = await f.member('admin@example.test', 'admin', ['general'], true);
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
  const editor = await f.member('editor@example.test', 'editor');
  const manager = await f.member('manager@example.test', 'manager');
  const outside = await f.member('outside@example.test', 'admin', ['breaking-news'], true);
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
  const admin = await f.member('admin@example.test', 'admin', ['general'], true);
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

test('published translation refresh preserves receipts, requires authorship or consent, and invalidates owner approval only for changed text', async t => {
  const f = fixture(); t.after(f.close);
  const owner = await f.owner();
  const editor = await f.member('editor@example.test', 'editor');
  const other = await f.member('other@example.test', 'editor');
  const admin = await f.member('admin@example.test', 'admin', ['general'], true);
  let post = await f.create(editor, { requireOwnerApproval: true });
  post = await f.command(post, editor, 'submit');
  post = await f.command(post, owner, 'owner-approve');
  await f.center.tick(f.env);
  post = await f.newsroom.get(f.env, post.id, editor);
  const receipt = structuredClone(post.deliveries[0]);
  await assert.rejects(f.command(post, other, 'translate'), forbidden);
  await assert.rejects(f.command(post, admin, 'translate'), forbidden);
  await assert.rejects(f.update(post, owner), { code: 'newsroom_editor_approval_required', status: 403 });
  assert.ok(post.newsroom.availableActions.includes('translate'));
  post = await f.command(post, editor, 'translate');
  assert.equal(post.state, 'scheduled'); assert.equal(post.newsroom.ownerApprovalPending, false, 'Identical regeneration does not discard an owner grant');
  assert.deepEqual(post.deliveries[0], receipt);
  f.sqlite.prepare("UPDATE cms_publishing_posts SET translation_language=NULL,translated_title='',translated_summary='',translated_body='',translated_author='',translation_status='none',translation_source_hash=NULL WHERE id=?").run(post.id);
  post = await f.command(post, editor, 'translate');
  assert.equal(post.translation.status, 'current'); assert.equal(post.newsroom.ownerApprovalPending, true, 'Changed public translation requires renewed owner approval for future jobs');
  assert.deepEqual(post.deliveries[0], receipt);
  assert.equal((await f.center.publicGet(f.env, post.slug)).translation.status, 'current', 'Published backfill remains visible without republishing');
  const count = f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n;
  post = await f.command(post, admin, 'request-edit', { feedback: 'Please approve refreshing the translated version.' });
  assert.equal(post.state, 'scheduled');
  post = await f.command(post, editor, 'approve-edit');
  assert.ok(post.newsroom.availableActions.includes('translate'));
  post = await f.command(post, admin, 'translate');
  assert.equal(post.state, 'scheduled'); assert.equal(post.newsroom.editApprovedRevision, null);
  assert.deepEqual(post.deliveries[0], receipt);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM cms_publishing_deliveries').get().n, count);
  await assert.rejects(f.command(post, admin, 'translate'), forbidden);
  assert.equal(f.notifications().at(-1).recipient, editor.email);
});

test('an explicitly permitted admin publishes Breaking News with a separate version-bound grant and no owner approval', async t => {
  const f = fixture(); t.after(f.close);
  await f.member('direct@example.test', 'admin', ['breaking-news'], true);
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
  await f.member('direct@example.test', 'admin', null, true);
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
      await f.member('direct@example.test', 'admin', null, true);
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
  await f.member('direct@example.test', 'admin', null, true);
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
