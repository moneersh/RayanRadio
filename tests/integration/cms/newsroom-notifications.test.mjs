import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createNewsroomNotifications } from '../../../server/cms/newsroom-notifications.mjs';
import { createNewsroomEmailHandler } from '../../../server/contact/newsroom-email.mjs';
import { NEWSROOM_NOTIFICATION_EVENTS, newsroomNotificationEmail } from '../../../shared/newsroom-notifications.mjs';

function fixture(mailer = async () => ({ id: 'gmail-confirmed' })) {
  const sqlite = new DatabaseSync(':memory:');
  for (const path of ['cms/migrations/0013_publishing.sql', 'cms/migrations/0024_newsroom.sql', 'cloudflare/migrations/0004_hr_notification_receipts.sql', 'cloudflare/migrations/0005_hr_contact_sync.sql']) {
    sqlite.exec(readFileSync(new URL('../../../deployment/' + path, import.meta.url), 'utf8'));
  }
  const statement = (sql, values = []) => ({ bind: (...args) => statement(sql, args),
    async run() { return { meta: { changes: sqlite.prepare(sql).run(...values).changes } }; },
    async first() { return sqlite.prepare(sql).get(...values) || null; },
  });
  const db = { prepare: sql => statement(sql) };
  let stamp = Date.now();
  const email = createNewsroomEmailHandler({ now: () => stamp, mailerFactory: () => ({ sendRecruitment: mailer }) });
  const env = { CMS_DB: db, CONTACT_DB: db, NEWSROOM_EMAIL: { fetch: request => email(request, { CONTACT_DB: db }) } };
  const queue = (event = 'revisions_requested', locale = 'ar', payload = { title: 'Station article', feedback: 'Please check the date.', actor: 'admin@example.com' }) => {
    const id = crypto.randomUUID();
    sqlite.prepare(`INSERT INTO newsroom_notifications(id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(id, id, 'editor@example.com', event, JSON.stringify(payload), locale, stamp, stamp, stamp);
    return id;
  };
  const jobs = createNewsroomNotifications({ now: () => stamp, timeoutMs: 100, logger: { error() {} } });
  return { sqlite, env, queue, jobs, advance(ms) { stamp += ms; } };
}

test('Newsroom templates cover every allowed event with bounded bilingual plain text', () => {
  for (const event of NEWSROOM_NOTIFICATION_EVENTS) for (const locale of ['ar', 'en']) {
    const mail = newsroomNotificationEmail({ id: crypto.randomUUID(), recipient: 'staff@example.com', event, locale,
      payload_json: JSON.stringify({ title: '<Article>\u0000', feedback: 'Review\nthis date', changes: ['title', 'body', 'translation'], role: 'editor', categoryIds: ['breaking-news'] }) });
    assert.equal(mail.event, event);
    assert.equal(mail.locale, locale);
    assert.ok(mail.subject.startsWith('Rayan FM | '));
    assert.ok(mail.text.endsWith(event.startsWith('announcement_') ? 'https://admin.rayanfm.net/#/newsroom/announcements' : 'https://admin.rayanfm.net/#/publishing'));
    assert.equal(mail.text.includes('\0'), false);
    assert.ok(mail.text.includes(locale === 'ar' ? 'ترجمة الخبر' : 'Article translation'));
    assert.ok(mail.text.length <= 12000);
  }
  assert.throws(() => newsroomNotificationEmail({ event: 'arbitrary' }));
});

test('announcement review, publication, stop and delete notices use the private sender with durable receipts', async () => {
  const sent = [];
  const f = fixture(async input => { sent.push(input); return { id: 'announcement-mail-' + sent.length }; });
  try {
    const events = ['announcement_submitted', 'announcement_changes_requested', 'announcement_published', 'announcement_unpublished', 'announcement_deleted'];
    const ids = events.map(event => f.queue(event, 'ar', { announcementAr: 'موجز الريان', announcementEn: 'Rayan update', announcementEnabled: true, liveNow: false, feedback: 'راجع التوقيت', actor: 'admin@example.com' }));
    assert.equal((await f.jobs.drain(f.env)).processed, 5);
    assert.equal((await f.jobs.drain(f.env)).processed, 0);
    assert.deepEqual(sent.map(input => input.event).sort(), [...events].sort());
    for (const input of sent) {
      assert.match(input.text, /موجز الريان/); assert.match(input.text, /Rayan update/);
      assert.ok(input.text.endsWith('https://admin.rayanfm.net/#/newsroom/announcements'));
    }
    for (const id of ids) {
      assert.equal(f.sqlite.prepare('SELECT status FROM newsroom_notifications WHERE id=?').get(id).status, 'sent');
      assert.equal(f.sqlite.prepare('SELECT status FROM hr_notification_receipts WHERE id=?').get(id).status, 'sent');
    }
  } finally { f.sqlite.close(); }
});

test('a saved event is delivered with one durable receipt and is never sent twice', async () => {
  let sends = 0;
  const f = fixture(async input => { sends++; assert.equal(input.to, 'editor@example.com'); assert.match(input.text, /Please check the date/); return { id: 'gmail-message' }; });
  try {
    const id = f.queue();
    assert.equal((await f.jobs.drain(f.env)).processed, 1);
    assert.equal((await f.jobs.drain(f.env)).processed, 0);
    assert.equal(f.sqlite.prepare('SELECT status FROM newsroom_notifications WHERE id=?').get(id).status, 'sent');
    assert.equal(sends, 1);
  } finally { f.sqlite.close(); }
});

test('lost delivery responses retry the same event ID and reuse the confirmed Gmail receipt', async () => {
  let sends = 0, lost = true;
  const f = fixture(async () => { sends++; return { id: 'gmail-one' }; });
  try {
    const sender = f.env.NEWSROOM_EMAIL;
    f.env.NEWSROOM_EMAIL = { async fetch(request) {
      const response = await sender.fetch(request);
      if (lost) { lost = false; throw Error('response lost after confirmed send'); }
      return response;
    } };
    const id = f.queue('role_assigned', 'en', { role: 'editor', assignedBy: 'owner@example.com' });
    await f.jobs.drain(f.env);
    assert.equal(f.sqlite.prepare('SELECT status FROM newsroom_notifications WHERE id=?').get(id).status, 'pending');
    f.advance(61000);
    await f.jobs.drain(f.env);
    assert.equal(f.sqlite.prepare('SELECT status FROM newsroom_notifications WHERE id=?').get(id).status, 'sent');
    assert.equal(sends, 1);
  } finally { f.sqlite.close(); }
});

test('ambiguous Gmail outcomes stop automatic sending and missing configuration leaves events queued', async () => {
  let sends = 0;
  const f = fixture(async () => { sends++; throw Object.assign(Error('unknown provider outcome'), { ambiguous: true }); });
  try {
    const id = f.queue();
    await f.jobs.drain({ CMS_DB: f.env.CMS_DB });
    assert.equal(f.sqlite.prepare('SELECT status FROM newsroom_notifications WHERE id=?').get(id).status, 'pending');
    await f.jobs.drain(f.env);
    assert.equal(f.sqlite.prepare('SELECT status FROM newsroom_notifications WHERE id=?').get(id).status, 'ambiguous');
    f.advance(3600000);
    await f.jobs.drain(f.env);
    assert.equal(sends, 1);
  } finally { f.sqlite.close(); }
});

test('the Newsroom sender does not accept recruitment events or header injection', async () => {
  let sends = 0;
  const f = fixture(async () => { sends++; return { id: 'must-not-send' }; });
  try {
    const mail = newsroomNotificationEmail({ id: crypto.randomUUID(), recipient: 'staff@example.com', event: 'role_assigned', locale: 'en', payload_json: '{}' });
    for (const changes of [{ event: 'application_received' }, { to: 'staff@example.com\r\nBcc:other@example.com' }, { subject: 'Header\nInjection' }]) {
      const response = await f.env.NEWSROOM_EMAIL.fetch(new Request('https://newsroom-email.internal/', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...mail, ...changes }) }));
      assert.equal(response.status, 400);
    }
    assert.equal(sends, 0);
  } finally { f.sqlite.close(); }
});

test('notification deadlines include response streaming and exhausted lost leases require reconciliation', async () => {
  const f = fixture();
  try {
    let cancelled = false;
    f.env.NEWSROOM_EMAIL = { async fetch() { return new Response(new ReadableStream({ cancel() { cancelled = true; } }), { headers: { 'Content-Type': 'application/json' } }); } };
    const id = f.queue();
    const jobs = createNewsroomNotifications({ timeoutMs: 5, logger: { error() {} } });
    await jobs.drain(f.env);
    assert.equal(cancelled, true);
    assert.equal(f.sqlite.prepare('SELECT status FROM newsroom_notifications WHERE id=?').get(id).status, 'pending');
    f.sqlite.prepare("UPDATE newsroom_notifications SET status='sending',attempts=8,lease_until=0 WHERE id=?").run(id);
    await jobs.drain(f.env);
    assert.equal(f.sqlite.prepare('SELECT status FROM newsroom_notifications WHERE id=?').get(id).status, 'ambiguous');
  } finally { f.sqlite.close(); }
});

test('role notices use the saved localized role name, including custom roles', () => {
  for (const locale of ['ar', 'en']) {
    const message = newsroomNotificationEmail({ id: 'custom-role-notice', recipient: 'staff@example.com', event: 'role_updated', locale,
      payload_json: JSON.stringify({ role: 'custom-station-reviewer', roleNameAr: 'مراجع المحطة', roleNameEn: 'Station reviewer' }) });
    assert.ok(message.text.includes(locale === 'ar' ? 'مراجع المحطة' : 'Station reviewer'));
    assert.equal(message.text.includes('custom-station-reviewer'), false);
  }
});

test('Announcement publication mail identifies its publication duration and exact UTC expiry without changing event identifiers', () => {
  const expiresAt = '2026-12-25T12:00:00.000Z';
  for (const locale of ['ar', 'en']) {
    const message = newsroomNotificationEmail({ id: 'breaking-timed-mail', recipient: 'staff@example.com', event: 'announcement_published', locale,
      payload_json: JSON.stringify({ title: 'Live links', durationMinutes: 120, expiresAt, announcementEn: 'Listen https://rayanfm.net/live/', announcementAr: 'استمع إلى البث' }) });
    assert.equal(message.event, 'announcement_published');
    assert.ok(message.text.includes('120')); assert.ok(message.text.includes(expiresAt));
    assert.ok(message.subject.includes(locale === 'en' ? 'announcement' : 'الإعلان'));
    assert.ok(message.text.endsWith('https://admin.rayanfm.net/#/newsroom/announcements'));
  }
  const message = newsroomNotificationEmail({ id: 'legacy-breaking-mail', recipient: 'staff@example.com', event: 'announcement_published', locale: 'en', payload_json: '{}' });
  assert.ok(!message.text.includes('Automatically ends'));
});
