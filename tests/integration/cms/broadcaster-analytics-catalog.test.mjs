import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync, readdirSync } from 'node:fs';
import { URL } from 'node:url';
import { DEFAULT_NEWSROOM_ROLES, NEWSROOM_CAPABILITIES, effectiveNewsroomPermissions, rolePermissions, validRolePermissions } from '../../../shared/newsroom-roles.mjs';
import { newsroomNotificationEmail } from '../../../shared/newsroom-notifications.mjs';
import { createNewsroomEmailHandler } from '../../../server/contact/newsroom-email.mjs';

const analyticsReads = ['newsroom.analytics.website.read', 'newsroom.analytics.radio.read'];
const migrationDirectory = new URL('../../../deployment/cms/migrations/', import.meta.url);
const grantSql = readFileSync(new URL('0031_broadcaster_analytics.sql', migrationDirectory), 'utf8');

function migrationFixture(t) {
  const sqlite = new DatabaseSync(':memory:'); t.after(() => sqlite.close());
  sqlite.exec('PRAGMA foreign_keys=ON');
  for (const name of readdirSync(migrationDirectory).filter(name => name.endsWith('.sql') && name < '0031').sort()) sqlite.exec(readFileSync(new URL(name, migrationDirectory), 'utf8'));
  const query = (sql, values = []) => ({ bind: (...args) => query(sql, args),
    async run() { return { meta: { changes: sqlite.prepare(sql).run(...values).changes } }; },
    async first() { return sqlite.prepare(sql).get(...values) || null; },
  });
  const apply = () => {
    sqlite.exec('BEGIN');
    try { sqlite.exec(grantSql); sqlite.exec('COMMIT'); }
    catch (error) { sqlite.exec('ROLLBACK'); throw error; }
  };
  const member = (email, { role = 'broadcaster', active = 1 } = {}) => sqlite.prepare(`INSERT INTO newsroom_memberships(email,role,active,category_ids_json,can_publish,can_publish_announcements,can_publish_breaking_news,display_name,revision,updated_at,updated_by,mutation_token)
    VALUES(?,?,?,'["general"]',0,1,0,'Saved staff name',7,123,'owner@example.test','saved-member-token')`).run(email, role, active);
  const all = (table, where = '') => sqlite.prepare(`SELECT * FROM ${table}${where} ORDER BY rowid`).all();
  return { sqlite, db: { prepare: sql => query(sql) }, apply, member, all };
}

test('Broadcaster preset grants the two analytics reports independently of publishing flags', () => {
  const broadcaster = DEFAULT_NEWSROOM_ROLES.find(role => role.id === 'broadcaster');
  assert.ok(validRolePermissions(broadcaster.permissions));
  for (const id of analyticsReads) {
    assert.ok(broadcaster.permissions.includes(id));
    assert.ok(effectiveNewsroomPermissions(broadcaster).has(id));
    const capability = NEWSROOM_CAPABILITIES.find(value => value.id === id);
    assert.ok(capability.nameEn.trim()); assert.ok(capability.nameAr.trim());
  }
  assert.ok(broadcaster.permissions.includes('newsroom.announcements.live'));
  assert.ok(!broadcaster.permissions.includes('newsroom.posts.publish'));
  assert.ok(!broadcaster.permissions.includes('newsroom.announcements.create'));
});

test('analytics report capabilities remain independently selectable and do not add website controls', () => {
  for (const id of analyticsReads) assert.ok(validRolePermissions(['newsroom.access', id]));
  assert.equal(validRolePermissions(analyticsReads), false);
  assert.deepEqual(rolePermissions(['newsroom.access', 'newsroom.analytics.radio.manage']), []);
  assert.deepEqual(rolePermissions(['newsroom.access', 'newsroom.analytics.radio.visibility']), []);
  for (const role of DEFAULT_NEWSROOM_ROLES.filter(value => value.id !== 'broadcaster')) {
    for (const id of analyticsReads) assert.ok(!role.permissions.includes(id), `${role.id} keeps its existing defaults`);
  }
});

test('0031 upgrades the saved built-in Broadcaster preset to the exact new defaults', t => {
  const f = migrationFixture(t);
  f.apply();
  const role = f.sqlite.prepare("SELECT * FROM newsroom_roles WHERE id='broadcaster'").get();
  assert.deepEqual(JSON.parse(role.permissions_json), [...DEFAULT_NEWSROOM_ROLES.find(value => value.id === 'broadcaster').permissions]);
  assert.equal(role.revision, 2); assert.equal(role.updated_by, 'system');
  assert.equal(f.all('newsroom_audit').length, 1);
  assert.equal(f.all('newsroom_audit')[0].entity_id, 'broadcaster');
  assert.equal(f.all('newsroom_audit')[0].revision, role.revision);
  assert.equal(f.all('newsroom_notifications').length, 0);
  assert.deepEqual(f.sqlite.prepare('PRAGMA foreign_key_check').all(), []);
});

test('0031 preserves custom role choices, every assignment and public listener visibility', t => {
  const f = migrationFixture(t);
  f.sqlite.exec(`UPDATE newsroom_roles SET name_ar='مذيع مخصص',name_en='Custom station broadcaster',revision=7,updated_at=333,updated_by='saved-owner',mutation_token='saved-role-token',permissions_json=json_insert(permissions_json,'$[#]','newsroom.posts.read-all') WHERE id='broadcaster';
    INSERT INTO newsroom_roles(id,name_ar,name_en,profile,permissions_json,active,built_in,revision,updated_at,updated_by,mutation_token)
      SELECT 'custom-broadcaster','دور مستقل','Independent role','broadcaster',permissions_json,1,0,4,222,'saved-owner','custom-token' FROM newsroom_roles WHERE id='broadcaster';
    UPDATE cms_radio_visibility SET listeners_visible=1,revision=4,updated_at=333,updated_by='saved-owner';
    INSERT INTO newsroom_staff_profiles(email,first_name,last_name,phone,social_links_json,revision,source,created_at,updated_at,updated_by,mutation_token)
      VALUES('active@example.test','Saved','Staff','+12345','{}',3,'owner',123,456,'saved-owner','saved-profile');
    INSERT INTO newsroom_notifications(id,dedupe_key,recipient,event,payload_json,locale,status,next_attempt_at,created_at,updated_at,provider_id)
      VALUES('00000000-0000-4000-8000-000000000001','existing-mail','existing@example.test','role_assigned','{}','ar','sent',123,123,456,'saved-provider');`);
  f.member('active@example.test'); f.member('revoked@example.test', { active: 0 }); f.member('custom@example.test', { role: 'custom-broadcaster' });
  const original = f.sqlite.prepare("SELECT * FROM newsroom_roles WHERE id='broadcaster'").get();
  const unchanged = {
    roles: f.all('newsroom_roles', " WHERE id!='broadcaster'"), members: f.all('newsroom_memberships'), visibility: f.all('cms_radio_visibility'),
    settings: f.all('newsroom_settings'), categories: f.all('newsroom_categories'), profiles: f.all('newsroom_staff_profiles'), posts: f.all('cms_publishing_posts'), announcements: f.all('newsroom_announcements'),
    oldMail: f.all('newsroom_notifications', " WHERE dedupe_key='existing-mail'"),
  };
  f.apply();
  const updated = f.sqlite.prepare("SELECT * FROM newsroom_roles WHERE id='broadcaster'").get();
  for (const key of ['id', 'name_ar', 'name_en', 'profile', 'active', 'built_in', 'deleted_at']) assert.equal(updated[key], original[key], key);
  const permissions = JSON.parse(updated.permissions_json);
  assert.deepEqual(permissions.filter(value => !analyticsReads.includes(value)), JSON.parse(original.permissions_json));
  for (const capability of analyticsReads) assert.equal(permissions.filter(value => value === capability).length, 1);
  assert.equal(updated.revision, original.revision + 1);
  assert.deepEqual({
    roles: f.all('newsroom_roles', " WHERE id!='broadcaster'"), members: f.all('newsroom_memberships'), visibility: f.all('cms_radio_visibility'),
    settings: f.all('newsroom_settings'), categories: f.all('newsroom_categories'), profiles: f.all('newsroom_staff_profiles'), posts: f.all('cms_publishing_posts'), announcements: f.all('newsroom_announcements'),
    oldMail: f.all('newsroom_notifications', " WHERE dedupe_key='existing-mail'"),
  }, unchanged);
  const notices = f.all('newsroom_notifications', " WHERE event='role_updated'");
  assert.deepEqual(notices.map(row => row.recipient), ['active@example.test']);
  const once = { roles: f.all('newsroom_roles'), audit: f.all('newsroom_audit'), mail: f.all('newsroom_notifications') };
  f.apply();
  assert.deepEqual({ roles: f.all('newsroom_roles'), audit: f.all('newsroom_audit'), mail: f.all('newsroom_notifications') }, once);
  f.sqlite.exec(`UPDATE newsroom_roles SET permissions_json='["newsroom.access"]',revision=revision+1,mutation_token='later-owner-choice' WHERE id='broadcaster'`);
  f.apply();
  assert.equal(f.sqlite.prepare("SELECT permissions_json FROM newsroom_roles WHERE id='broadcaster'").get().permissions_json, '["newsroom.access"]');
});

test('0031 adds only a missing report permission and leaves an already configured role untouched', t => {
  const f = migrationFixture(t);
  f.sqlite.exec("UPDATE newsroom_roles SET permissions_json=json_insert(permissions_json,'$[#]','newsroom.analytics.radio.read') WHERE id='broadcaster'");
  f.apply();
  const permissions = JSON.parse(f.sqlite.prepare("SELECT permissions_json FROM newsroom_roles WHERE id='broadcaster'").get().permissions_json);
  for (const capability of analyticsReads) assert.equal(permissions.filter(value => value === capability).length, 1);
  const g = migrationFixture(t);
  g.sqlite.prepare("UPDATE newsroom_roles SET permissions_json=?,revision=4,mutation_token='owner-configured' WHERE id='broadcaster'").run(JSON.stringify(DEFAULT_NEWSROOM_ROLES.find(value => value.id === 'broadcaster').permissions));
  const original = g.all('newsroom_roles'); g.apply();
  assert.deepEqual(g.all('newsroom_roles'), original); assert.deepEqual(g.all('newsroom_audit'), []); assert.deepEqual(g.all('newsroom_notifications'), []);
});

test('0031 never reactivates a disabled or retired Broadcaster role or grants a custom replacement', t => {
  for (const [active, deletedAt, builtIn] of [[0, null, 1], [0, 123, 1], [1, null, 0]]) {
    const f = migrationFixture(t); f.member('assigned@example.test');
    f.sqlite.prepare("UPDATE newsroom_roles SET active=?,deleted_at=?,built_in=? WHERE id='broadcaster'").run(active, deletedAt, builtIn);
    const original = f.sqlite.prepare("SELECT * FROM newsroom_roles WHERE id='broadcaster'").get();
    f.apply();
    const updated = f.sqlite.prepare("SELECT * FROM newsroom_roles WHERE id='broadcaster'").get();
    assert.equal(updated.active, active); assert.equal(updated.deleted_at, deletedAt); assert.equal(updated.built_in, builtIn);
    if (!builtIn) assert.deepEqual(updated, original);
    assert.equal(f.all('newsroom_notifications').length, 0);
    assert.equal(f.all('newsroom_memberships')[0].revision, 7);
  }
});

test('migration role notices use distinct valid private receipts and tolerate retries without duplicate mail', async t => {
  const f = migrationFixture(t); f.member('one@example.test'); f.member('two@example.test'); f.apply();
  for (const name of ['0004_hr_notification_receipts.sql', '0005_hr_contact_sync.sql']) f.sqlite.exec(readFileSync(new URL('../../../deployment/cloudflare/migrations/' + name, import.meta.url), 'utf8'));
  const sent = [];
  const handler = createNewsroomEmailHandler({ mailerFactory: () => ({ async sendRecruitment(input) { sent.push(input); return { id: 'mock-mail-' + sent.length }; } }) });
  const rows = f.all('newsroom_notifications');
  assert.equal(rows.length, 2); assert.equal(new Set(rows.map(row => row.id)).size, 2);
  for (const row of rows) {
    assert.match(row.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    const envelope = newsroomNotificationEmail(row);
    assert.match(envelope.text, /system/);
    for (let attempt = 0; attempt < 2; attempt++) {
      const response = await handler(new globalThis.Request('https://newsroom-email.internal/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(envelope) }), { CONTACT_DB: f.db });
      assert.equal(response.status, 200);
    }
  }
  assert.equal(sent.length, 2); assert.equal(f.all('hr_notification_receipts').length, 2);
  assert.deepEqual(sent.map(row => row.to).sort(), ['one@example.test', 'two@example.test']);
});
