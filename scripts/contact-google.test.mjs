import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT_RECIPIENT, CONTACT_SENDER, GOOGLE_SCOPES, GoogleApiError, createGoogleClient } from '../server/contact/google.mjs';

const env = { GOOGLE_CLIENT_ID: 'client-test', GOOGLE_CLIENT_SECRET: 'secret-test', GOOGLE_REFRESH_TOKEN: 'refresh-test', GOOGLE_AUTHORIZED_EMAIL: CONTACT_SENDER };
const inquiry = {
  reference: 'RFM-20261115-ABC123',
  category: 'general',
  name: 'ليلى Example',
  email: 'customer@example.com',
  phone: '+1 303 555 0100',
  message: 'Hello Rayan FM.\nA second line.',
  createdAt: '2026-11-15T17:00:00.000Z',
};
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

function fixture(handler, options = {}) {
  const requests = [];
  const fetchImpl = async (url, init) => {
    requests.push({ url: String(url), ...init });
    if (String(url) === 'https://oauth2.googleapis.com/token') {
      return response({ access_token: 'test-access', expires_in: 3600, scope: GOOGLE_SCOPES.join(' ') });
    }
    assert.equal(init.headers.Authorization, 'Bearer test-access');
    if (String(url) === 'https://openidconnect.googleapis.com/v1/userinfo') {
      return response({ email: CONTACT_SENDER, email_verified: true });
    }
    return handler(String(url), init);
  };
  return { client: createGoogleClient({ env, fetchImpl, ...options }), requests };
}

function decodeMail(init) {
  const mime = Buffer.from(JSON.parse(init.body).raw, 'base64url').toString('utf8');
  const [headers, body] = mime.split('\r\n\r\n');
  const unfolded = headers.replace(/\r\n /g, ' ');
  const subject = unfolded.match(/^Subject: (.+)$/m)[1].replace(/=\?UTF-8\?B\?([^?]+)\?=(?: )?/g, (_, encoded) => Buffer.from(encoded, 'base64').toString('utf8'));
  return { mime, headers: unfolded, subject, body: Buffer.from(body.replace(/\s/g, ''), 'base64').toString('utf8') };
}

for (const [category, label] of [['general', 'General Inquiries'], ['career', 'Career Opportunities'], ['support', 'Technical Support']]) {
  test(`staff mail contains ${label} and correct sender, recipient, Reply-To and details`, async () => {
    const { client, requests } = fixture(async (url, init) => {
      assert.equal(url, 'https://gmail.googleapis.com/gmail/v1/users/me/messages/send');
      assert.equal(init.method, 'POST');
      const mail = decodeMail(init);
      assert.match(mail.headers, new RegExp(`From: Rayan FM 90.2 <${CONTACT_SENDER}>`));
      assert.ok(mail.headers.includes(`To: ${CONTACT_RECIPIENT}`));
      assert.ok(mail.headers.includes(`Reply-To: ${inquiry.email}`));
      assert.equal(mail.subject, `[Rayan FM] ${label} — ${inquiry.reference}`);
      for (const expected of [label, inquiry.reference, inquiry.name, inquiry.email, inquiry.phone, 'Hello Rayan FM.', 'A second line.']) assert.ok(mail.body.includes(expected));
      assert.ok(!mail.headers.includes(inquiry.name));
      return response({ id: 'mail-123' });
    });
    assert.deepEqual(await client.notifyStaff({ ...inquiry, category }), { id: 'mail-123' });
    const tokenBody = new URLSearchParams(requests[0].body);
    assert.equal(tokenBody.get('grant_type'), 'refresh_token');
    assert.equal(tokenBody.get('refresh_token'), env.GOOGLE_REFRESH_TOKEN);
  });
}

test('confirmation has the exact requested message and staff Reply-To', async () => {
  const { client } = fixture(async (_, init) => {
    const mail = decodeMail(init);
    assert.equal(mail.subject, 'We received your message — Rayan FM');
    assert.equal(mail.body, `Thank you for contacting Rayan FM 90.2. We have received your message and will respond within five business days. Your reference number is ${inquiry.reference}.`);
    assert.ok(mail.headers.includes(`To: ${inquiry.email}`));
    assert.ok(mail.headers.includes(`Reply-To: ${CONTACT_RECIPIENT}`));
    return response({ id: 'confirmation-1' });
  });
  assert.deepEqual(await client.confirmCustomer(inquiry), { id: 'confirmation-1' });
});

test('header injection and unknown categories cannot send mail', async () => {
  let calls = 0;
  const { client } = fixture(() => { calls += 1; return response({ id: 'unexpected' }); });
  await assert.rejects(client.notifyStaff({ ...inquiry, email: 'customer@example.com\r\nBcc: other@example.com' }), { code: 'invalid_email_header' });
  await assert.rejects(client.notifyStaff({ ...inquiry, reference: '123\r\nBcc: other@example.com' }), { code: 'invalid_subject_header' });
  await assert.rejects(client.notifyStaff({ ...inquiry, category: 'toString' }), { code: 'invalid_inquiry_category' });
  assert.equal(calls, 0);
});

test('People exact email matching scans pages and reuses contact without writes', async () => {
  const { client, requests } = fixture(async (url, init) => {
    assert.equal(init.method, undefined);
    const query = new URL(url).searchParams;
    assert.equal(query.get('personFields'), 'names,emailAddresses');
    assert.equal(query.get('pageSize'), '1000');
    if (!query.has('pageToken')) return response({ connections: [{ resourceName: 'people/partial', emailAddresses: [{ value: 'prefix-customer@example.com' }] }], nextPageToken: 'next' });
    assert.equal(query.get('pageToken'), 'next');
    return response({ connections: [{ resourceName: 'people/existing', names: [{ givenName: 'Original name' }], emailAddresses: [{ value: 'CUSTOMER@example.com' }] }] });
  });
  assert.deepEqual(await client.ensureContact(inquiry), { resourceName: 'people/existing' });
  assert.equal(requests.length, 4);
});

test('creates a missing contact with name, email and optional phone', async () => {
  const { client } = fixture(async (url, init) => {
    if (url.includes('/connections')) return response({});
    assert.ok(url.startsWith('https://people.googleapis.com/v1/people:createContact?'));
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), { names: [{ givenName: inquiry.name }], emailAddresses: [{ value: inquiry.email }], phoneNumbers: [{ value: inquiry.phone }] });
    return response({ resourceName: 'people/created' });
  });
  assert.deepEqual(await client.ensureContact(inquiry), { resourceName: 'people/created' });
});

test('serial contact calls share successful result and prevent propagation-delay duplicates', async () => {
  let creations = 0;
  const { client } = fixture(async url => {
    if (url.includes('/connections')) return response({ connections: [] });
    creations += 1;
    await new Promise(resolve => setTimeout(resolve, 5));
    return response({ resourceName: 'people/created' });
  });
  const result = await Promise.all([client.ensureContact(inquiry), client.ensureContact({ ...inquiry, email: 'CUSTOMER@example.com', name: 'Changed name' })]);
  assert.deepEqual(result, [{ resourceName: 'people/created' }, { resourceName: 'people/created' }]);
  assert.equal(creations, 1);
});

test('contact failure does not poison subsequent contact operations or Gmail sends', async () => {
  let attempts = 0;
  const { client } = fixture(async url => {
    if (url.includes('/connections')) return ++attempts === 1 ? response({}, 503) : response({ connections: [{ resourceName: 'people/recovered', emailAddresses: [{ value: inquiry.email }] }] });
    return response({ id: 'confirmation-1' });
  });
  await assert.rejects(client.ensureContact(inquiry), { status: 503, retryable: true, ambiguous: false });
  assert.deepEqual(await client.confirmCustomer(inquiry), { id: 'confirmation-1' });
  assert.deepEqual(await client.ensureContact(inquiry), { resourceName: 'people/recovered' });
});

test('a missing phone is omitted from a new contact', async () => {
  const { client } = fixture(async (url, init) => {
    if (url.includes('/connections')) return response({});
    assert.ok(!Object.hasOwn(JSON.parse(init.body), 'phoneNumbers'));
    return response({ resourceName: 'people/created' });
  });
  await client.ensureContact({ ...inquiry, phone: '' });
});

for (const [status, ambiguous, retryable] of [[400, false, false], [403, false, false], [429, false, true], [500, true, true], [503, true, true], [408, true, true]]) {
  test(`Gmail HTTP ${status} is classified without exposing the Google error response`, async () => {
    const { client } = fixture(async () => response({ error: { message: 'sensitive-response-content' } }, status));
    await assert.rejects(client.notifyStaff(inquiry), error => {
      assert.ok(error instanceof GoogleApiError);
      assert.equal(error.status, status);
      assert.equal(error.ambiguous, ambiguous);
      assert.equal(error.retryable, retryable);
      assert.equal(error.message, `google_http_${status}`);
      assert.ok(!JSON.stringify(error).includes('sensitive-response-content'));
      return true;
    });
  });
}

test('network errors on Gmail send are ambiguous and not retried automatically', async () => {
  let sends = 0;
  const { client } = fixture(async () => { sends += 1; throw new Error('token=private-data'); });
  await assert.rejects(client.confirmCustomer(inquiry), { code: 'google_network_error', retryable: true, ambiguous: true });
  assert.equal(sends, 1);
});

test('a successful Gmail response missing its id is ambiguous', async () => {
  const { client } = fixture(async () => response({}));
  await assert.rejects(client.confirmCustomer(inquiry), { code: 'google_missing_message_id', ambiguous: true });
});

test('401 refreshes an expired token once and concurrent sends share token acquisition', async () => {
  let tokens = 0;
  let sends = 0;
  const client = createGoogleClient({ env, fetchImpl: async (url, init) => {
    if (String(url).includes('oauth2.googleapis.com')) {
      tokens += 1;
      return response({ access_token: `test-${tokens}`, expires_in: 3600 });
    }
    if (String(url) === 'https://openidconnect.googleapis.com/v1/userinfo') {
      return response({ email: CONTACT_SENDER, email_verified: true });
    }
    sends += 1;
    return init.headers.Authorization === 'Bearer test-1' ? response({}, 401) : response({ id: `mail-${sends}` });
  } });
  await client.notifyStaff(inquiry);
  assert.equal(tokens, 2);
  assert.equal(sends, 2);
  await Promise.all([client.notifyStaff(inquiry), client.confirmCustomer(inquiry)]);
  assert.equal(tokens, 2);
});

test('Gmail-only old authorization fails explicitly when token scope metadata is present', async () => {
  const client = createGoogleClient({ env, fetchImpl: async () => response({ access_token: 'access', expires_in: 3600, scope: GOOGLE_SCOPES[0] }) });
  await assert.rejects(client.ensureContact(inquiry), { code: 'google_missing_scopes' });
});

test('missing configuration fails before making network calls', async () => {
  const client = createGoogleClient({ env: {}, fetchImpl: async () => { assert.fail('unexpected fetch'); } });
  await assert.rejects(client.ensureContact(inquiry), { code: 'google_not_configured' });
});

test('a missing or conflicting owner assertion fails before making network calls', async () => {
  for (const GOOGLE_AUTHORIZED_EMAIL of [undefined, 'other@gmail.com']) {
    const client = createGoogleClient({ env: { ...env, GOOGLE_AUTHORIZED_EMAIL }, fetchImpl: async () => assert.fail('unexpected fetch') });
    await assert.rejects(client.ensureContact(inquiry), { code: 'google_owner_not_configured', ambiguous: false });
  }
});

for (const profile of [
  { email: 'other@gmail.com', email_verified: true },
  { email: CONTACT_SENDER, email_verified: false },
  { email: CONTACT_SENDER },
]) {
  test(`runtime rejects a token whose Google identity is not the verified station owner: ${JSON.stringify(profile)}`, async () => {
    let mutations = 0;
    const client = createGoogleClient({ env, fetchImpl: async (url, init) => {
      if (String(url) === 'https://oauth2.googleapis.com/token') return response({ access_token: 'wrong-account-token', expires_in: 3600 });
      if (String(url) === 'https://openidconnect.googleapis.com/v1/userinfo') {
        assert.equal(init.headers.Authorization, 'Bearer wrong-account-token');
        return response(profile);
      }
      mutations += 1;
      return response({ id: 'not-allowed' });
    } });
    await assert.rejects(client.notifyStaff(inquiry), { code: 'google_owner_mismatch', ambiguous: false });
    assert.equal(mutations, 0);
  });
}

test('Google identity is reverified whenever an expired token is refreshed', async () => {
  let time = 0;
  let identityChecks = 0;
  const { client } = fixture(async () => response({ id: 'mail-id' }), { now: () => time, fetchImpl: async (url, init) => {
    if (String(url) === 'https://oauth2.googleapis.com/token') return response({ access_token: 'access', expires_in: 3600 });
    if (String(url) === 'https://openidconnect.googleapis.com/v1/userinfo') {
      identityChecks += 1;
      return response({ email: identityChecks === 1 ? CONTACT_SENDER : 'different@gmail.com', email_verified: true });
    }
    return response({ id: 'mail-id' });
  } });
  await client.notifyStaff(inquiry);
  await client.confirmCustomer(inquiry);
  assert.equal(identityChecks, 1);
  time += 3600000;
  await assert.rejects(client.notifyStaff(inquiry), { code: 'google_owner_mismatch' });
  assert.equal(identityChecks, 2);
});
