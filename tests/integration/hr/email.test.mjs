import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createHrEmailHandler } from '../../../server/contact/hr-email.mjs';

function fixture(mailer, { failReceiptOnce = false } = {}) {
  const sqlite = new DatabaseSync(':memory:');
  sqlite.exec(readFileSync(new URL('../../../deployment/cloudflare/migrations/0004_hr_notification_receipts.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../../deployment/cloudflare/migrations/0005_hr_contact_sync.sql', import.meta.url), 'utf8'));
  const statement = (sql, args = []) => ({ bind: (...values) => statement(sql, values), async run() { if (failReceiptOnce && sql.includes("SET status='sent'")) { failReceiptOnce = false; throw Error('receipt write failed'); } return sqlite.prepare(sql).run(...args); }, async first() { return sqlite.prepare(sql).get(...args) || null; } });
  const env = { CONTACT_DB: { prepare: sql => statement(sql) } };
  let now = Date.now();
  const handle = createHrEmailHandler({ now: () => now, mailerFactory: () => ({ sendRecruitment: mailer }) });
  const notification = { notification_id: crypto.randomUUID(), event: 'application_received', to: 'applicant@example.com', locale: 'ar', subject: 'تم استلام الطلب', text: 'وصل طلبك. رقم الطلب RFM-TEST.' };
  const call = (input = notification, path = '/') => handle(new Request('https://hr-email.internal' + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }), env);
  return { sqlite, call, notification, advance: milliseconds => { now += milliseconds; } };
}

test('an accepted notification has a durable idempotent receipt without retaining recipient or message text', async () => {
  let sends = 0;
  const f = fixture(async value => { sends++; assert.equal(value.to, 'applicant@example.com'); return { id: 'gmail-message-id' }; });
  try {
    assert.equal((await f.call()).status, 200);
    assert.equal((await f.call(Object.fromEntries(Object.entries(f.notification).reverse()))).status, 200);
    assert.equal((await f.call()).status, 200);
    assert.equal(sends, 1);
    const row = f.sqlite.prepare('SELECT * FROM hr_notification_receipts').get();
    assert.equal(row.status, 'sent');
    assert.doesNotMatch(JSON.stringify(row), /applicant@example|وصل طلبك/);
    assert.equal((await f.call({ ...f.notification, to: 'other@example.com' })).status, 409);
    assert.equal(sends, 1);
  } finally { f.sqlite.close(); }
});

test('a failed receipt write after Gmail confirms delivery never requeues the message for sending', async () => {
  let sends = 0;
  const f = fixture(async () => { sends++; return { id: 'provider-confirmed' }; }, { failReceiptOnce: true });
  try {
    assert.equal((await f.call()).status, 503);
    f.advance(120_000);
    assert.equal((await f.call()).status, 503);
    assert.equal(sends, 1);
    assert.equal(f.sqlite.prepare('SELECT status FROM hr_notification_receipts').get().status, 'ambiguous');
  } finally { f.sqlite.close(); }
});

test('known failures retry after backoff, while uncertain Gmail delivery cannot send duplicates', async () => {
  let attempts = 0;
  const f = fixture(async () => { if (++attempts === 1) throw Error('private provider failure'); return { id: 'delivered' }; });
  try {
    assert.equal((await f.call()).status, 503);
    assert.equal((await f.call()).status, 503);
    assert.equal(attempts, 1);
    f.advance(61_000);
    assert.equal((await f.call()).status, 200);
    assert.equal(attempts, 2);
  } finally { f.sqlite.close(); }
  let sends = 0;
  const uncertain = fixture(async () => { sends++; throw Object.assign(Error('private uncertain response'), { ambiguous: true }); });
  try {
    assert.equal((await uncertain.call()).status, 503);
    uncertain.advance(120_000);
    const response = await uncertain.call();
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'hr_notification_unavailable' });
    assert.equal(sends, 1);
    assert.equal(uncertain.sqlite.prepare('SELECT status FROM hr_notification_receipts').get().status, 'ambiguous');
  } finally { uncertain.sqlite.close(); }
});

test('private mail entrypoint rejects query strings, attachments, arbitrary events and header injection', async () => {
  let sends = 0;
  const f = fixture(async () => { sends++; return { id: 'must-not-send' }; });
  try {
    for (const input of [{ ...f.notification, attachments: ['CV'] }, { ...f.notification, event: 'arbitrary' }, { ...f.notification, to: 'victim@example.com\r\nBcc:other@example.com' }, { ...f.notification, subject: 'Hello\nInjected' }, { ...f.notification, text: '\0private' }]) assert.equal((await f.call(input)).status, 400);
    assert.equal((await f.call(f.notification, '/?recipient=other@example.com')).status, 400);
    assert.equal(sends, 0);
  } finally { f.sqlite.close(); }
});

test('safe authorization diagnostics do not retain provider messages or submitted data', async () => {
  const f = fixture(async () => { throw Object.assign(Error('private-applicant@example.com secret-token'), { code: 'google_http_400', authorization: true }); });
  try {
    const response = await f.call();
    assert.equal(response.status, 503);
    assert.equal(response.headers.get('X-HR-Error-Code'), 'google_authorization_required');
    assert.deepEqual(await response.json(), { error: 'hr_notification_unavailable' });
    const row = f.sqlite.prepare('SELECT * FROM hr_notification_receipts').get();
    assert.equal(row.last_error, 'google_authorization_required');
    assert.doesNotMatch(JSON.stringify(row), /private-applicant|secret-token/);
  } finally { f.sqlite.close(); }
  const untrusted = fixture(async () => { throw Object.assign(Error('private'), { code: 'private-applicant@example.com' }); });
  try {
    const response = await untrusted.call();
    assert.equal(response.headers.get('X-HR-Error-Code'), 'delivery_unavailable');
    assert.equal(untrusted.sqlite.prepare('SELECT last_error FROM hr_notification_receipts').get().last_error, 'delivery_unavailable');
  } finally { untrusted.sqlite.close(); }
});
