import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT_RECIPIENT, CONTACT_SENDER, GOOGLE_SCOPES, GoogleApiError, createGoogleClient } from '../../../server/contact/google.mjs';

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
const savedContact = person => ({
  metadata: { sources: [{ type: 'CONTACT', id: 'existing', etag: 'version-1' }] },
  biographies: [{ value: `Reference number: ${inquiry.reference}`, contentType: 'TEXT_PLAIN' }],
  ...person,
});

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

test('People exact email matching scans pages and appends reference to existing notes', async () => {
  const existing = savedContact({
    resourceName: 'people/existing', names: [{ givenName: 'Original name' }],
    emailAddresses: [{ value: 'CUSTOMER@example.com' }],
    biographies: [{ value: 'Keep this existing note.', contentType: 'TEXT_PLAIN' }],
  });
  const { client, requests } = fixture(async (url, init) => {
    const query = new URL(url).searchParams;
    assert.equal(query.get('personFields'), 'names,emailAddresses,metadata,biographies,birthdays');
    if (init.method === 'PATCH') {
      assert.equal(new URL(url).pathname, '/v1/people/existing:updateContact');
      assert.equal(query.get('updatePersonFields'), 'biographies');
      assert.equal(query.get('sources'), 'READ_SOURCE_TYPE_CONTACT');
      const update = JSON.parse(init.body);
      assert.deepEqual(update, {
        resourceName: existing.resourceName, metadata: existing.metadata,
        biographies: [{ value: `Keep this existing note.\n\nReference number: ${inquiry.reference}`, contentType: 'TEXT_PLAIN' }],
      });
      return response({ ...existing, ...update });
    }
    assert.equal(init.method, undefined);
    assert.equal(query.get('pageSize'), '1000');
    if (!query.has('pageToken')) return response({ connections: [{ resourceName: 'people/partial', emailAddresses: [{ value: 'prefix-customer@example.com' }] }], nextPageToken: 'next' });
    assert.equal(query.get('pageToken'), 'next');
    return response({ connections: [existing] });
  });
  assert.deepEqual(await client.ensureContact(inquiry), { resourceName: 'people/existing' });
  assert.equal(requests.length, 5);
});

test('creates a missing contact with name, email and optional phone', async () => {
  const { client } = fixture(async (url, init) => {
    if (url.includes('/connections')) return response({});
    assert.ok(url.startsWith('https://people.googleapis.com/v1/people:createContact?'));
    assert.equal(init.method, 'POST');
    assert.deepEqual(JSON.parse(init.body), {
      names: [{ givenName: inquiry.name }], emailAddresses: [{ value: inquiry.email }], phoneNumbers: [{ value: inquiry.phone }],
      biographies: [{ value: `Reference number: ${inquiry.reference}`, contentType: 'TEXT_PLAIN' }],
    });
    return response({ resourceName: 'people/created' });
  });
  assert.deepEqual(await client.ensureContact(inquiry), { resourceName: 'people/created' });
});

for (const birthday of [{ day: 29, month: 2 }, { day: 15, month: 6, year: 1990 }]) {
  test(`creates a contact with the optional birthday ${JSON.stringify(birthday)}`, async () => {
    const { client } = fixture(async (url, init) => {
      if (url.includes('/connections')) return response({});
      const body = JSON.parse(init.body);
      assert.deepEqual(body.birthdays, [{ date: { ...birthday, year: birthday.year ?? 0 } }]);
      assert.deepEqual(body.biographies, [{ value: `Reference number: ${inquiry.reference}`, contentType: 'TEXT_PLAIN' }]);
      assert.ok(!JSON.stringify(body).includes(inquiry.message));
      return response({ resourceName: 'people/birthday' });
    });
    await client.ensureContact({ ...inquiry, birthday });
  });

  test(`includes the supplied birthday ${JSON.stringify(birthday)} in staff email`, async () => {
    const { client } = fixture(async (_, init) => {
      assert.ok(decodeMail(init).body.includes(birthday.year ? 'Birthday: 1990-06-15' : 'Birthday: 02-29 (year not provided)'));
      return response({ id: 'birthday-mail' });
    });
    await client.notifyStaff({ ...inquiry, birthday });
  });
}

test('updates only Notes and an explicitly supplied birthday, then avoids duplicate updates on retry', async () => {
  let person = savedContact({
    resourceName: 'people/existing', emailAddresses: [{ value: inquiry.email }],
    names: [{ givenName: 'Keep name' }], phoneNumbers: [{ value: '+12025550123' }],
    biographies: [{ value: 'Keep note.\n\nReference number: RFM-EARLIER', contentType: 'TEXT_PLAIN' }],
    birthdays: [{ date: { year: 1990, month: 1, day: 1 } }],
  });
  let patches = 0;
  const { client } = fixture(async (url, init) => {
    assert.ok(!url.includes('/connections'));
    if (init.method === 'PATCH') {
      patches++;
      assert.equal(new URL(url).searchParams.get('updatePersonFields'), 'biographies,birthdays');
      const body = JSON.parse(init.body);
      assert.deepEqual(Object.keys(body).sort(), ['biographies', 'birthdays', 'metadata', 'resourceName']);
      assert.deepEqual(body.birthdays, [{ date: { day: 29, month: 2, year: 0 } }]);
      assert.deepEqual(body.metadata, person.metadata);
      person = { ...person, ...body, metadata: { sources: [{ type: 'CONTACT', id: 'existing', etag: 'version-2' }] } };
    }
    return response(person);
  });
  const withBirthday = { ...inquiry, birthday: { day: 29, month: 2 } };
  await client.ensureContact(withBirthday, person.resourceName);
  await client.ensureContact(withBirthday, person.resourceName);
  assert.equal(patches, 1);
  assert.equal(person.biographies[0].value, `Keep note.\n\nReference number: RFM-EARLIER\n\nReference number: ${inquiry.reference}`);
  assert.equal(person.names[0].givenName, 'Keep name');
  assert.equal(person.phoneNumbers[0].value, '+12025550123');
});

test('an omitted birthday leaves the saved birthday intact when adding a reference', async () => {
  const person = savedContact({
    resourceName: 'people/existing', emailAddresses: [{ value: inquiry.email }],
    biographies: [], birthdays: [{ date: { day: 12, month: 4, year: 1980 } }],
  });
  const { client } = fixture(async (_, init) => {
    if (init.method !== 'PATCH') return response(person);
    const body = JSON.parse(init.body);
    assert.ok(!Object.hasOwn(body, 'birthdays'));
    return response({ ...person, ...body });
  });
  await client.ensureContact(inquiry, person.resourceName);
});

test('preserves HTML notes and recognizes the reference after a successful update', async () => {
  let person = savedContact({
    resourceName: 'people/html', emailAddresses: [{ value: inquiry.email }],
    biographies: [{ value: '<p>Keep <b>formatted</b> notes.</p>', contentType: 'TEXT_HTML' }],
  });
  let patches = 0;
  const { client } = fixture(async (_, init) => {
    if (init.method === 'PATCH') {
      patches++;
      person = { ...person, ...JSON.parse(init.body) };
    }
    return response(person);
  });
  await client.ensureContact(inquiry, person.resourceName);
  await client.ensureContact(inquiry, person.resourceName);
  assert.equal(patches, 1);
  assert.deepEqual(person.biographies, [{ value: `<p>Keep <b>formatted</b> notes.</p><br><br>Reference number: ${inquiry.reference}`, contentType: 'TEXT_HTML' }]);
});

test('a reference with a matching prefix does not suppress a new reference', async () => {
  const person = savedContact({
    resourceName: 'people/existing', emailAddresses: [{ value: inquiry.email }],
    biographies: [{ value: `Reference number: ${inquiry.reference}-OTHER`, contentType: 'TEXT_PLAIN' }],
  });
  let patches = 0;
  const { client } = fixture(async (_, init) => {
    if (init.method === 'PATCH') { patches++; return response({ ...person, ...JSON.parse(init.body) }); }
    return response(person);
  });
  await client.ensureContact(inquiry, person.resourceName);
  assert.equal(patches, 1);
});

test('a failed update is retried after reading the latest notes and etag', async () => {
  let reads = 0;
  let patches = 0;
  const { client } = fixture(async (_, init) => {
    if (init.method === 'PATCH') {
      if (++patches === 1) return response({}, 400);
      const body = JSON.parse(init.body);
      assert.equal(body.metadata.sources[0].etag, 'version-2');
      assert.equal(body.biographies[0].value, `Someone edited these notes.\n\nReference number: ${inquiry.reference}`);
      return response(body);
    }
    return response(savedContact({
      resourceName: 'people/existing', emailAddresses: [{ value: inquiry.email }],
      metadata: { sources: [{ type: 'CONTACT', id: 'existing', etag: `version-${++reads}` }] },
      biographies: [{ value: reads === 1 ? 'Old notes.' : 'Someone edited these notes.', contentType: 'TEXT_PLAIN' }],
    }));
  });
  await assert.rejects(client.ensureContact(inquiry, 'people/existing'), { code: 'google_http_400' });
  await client.ensureContact(inquiry, 'people/existing');
  assert.equal(reads, 2);
  assert.equal(patches, 2);
});

test('an ambiguous update is recovered without appending the same reference again', async () => {
  let person = savedContact({ resourceName: 'people/existing', emailAddresses: [{ value: inquiry.email }], biographies: [] });
  let patches = 0;
  const { client } = fixture(async (_, init) => {
    if (init.method === 'PATCH') {
      patches++;
      person = { ...person, ...JSON.parse(init.body) };
      throw new Error('Response lost after saving');
    }
    return response(person);
  });
  await assert.rejects(client.ensureContact(inquiry, person.resourceName), { code: 'google_network_error' });
  await client.ensureContact(inquiry, person.resourceName);
  assert.equal(patches, 1);
});

test('missing etag cannot overwrite notes or create another contact', async () => {
  let reads = 0;
  const { client } = fixture(async (_, init) => {
    assert.equal(init.method, undefined);
    reads++;
    return response({ resourceName: 'people/existing', emailAddresses: [{ value: inquiry.email }], biographies: [] });
  });
  await assert.rejects(client.ensureContact(inquiry, 'people/existing'), { code: 'google_missing_contact_etag', retryable: true });
  assert.equal(reads, 1);
});

test('serial contact calls share successful result and prevent propagation-delay duplicates', async () => {
  let creations = 0;
  const { client } = fixture(async url => {
    if (url.includes('/connections')) return response({ connections: [] });
    if (new URL(url).pathname === '/v1/people/created') {
      return response(savedContact({ resourceName: 'people/created', emailAddresses: [{ value: inquiry.email }] }));
    }
    creations += 1;
    await new Promise(resolve => setTimeout(resolve, 5));
    return response({ resourceName: 'people/created' });
  });
  const result = await Promise.all([client.ensureContact(inquiry), client.ensureContact({ ...inquiry, email: 'CUSTOMER@example.com', name: 'Changed name' })]);
  assert.deepEqual(result, [{ resourceName: 'people/created' }, { resourceName: 'people/created' }]);
  assert.equal(creations, 1);
});

test('a known contact with the reference already in Notes is reused without writes', async () => {
  const existing = savedContact({
    resourceName: 'people/existing', names: [{ givenName: 'Original name' }],
    emailAddresses: [{ value: 'CUSTOMER@example.com' }], phoneNumbers: [{ value: '+12025550111' }], metadata: {},
  });
  const { client, requests } = fixture(async (url, init) => {
    const parsed = new URL(url);
    assert.equal(parsed.pathname, '/v1/people/existing');
    assert.equal(parsed.searchParams.get('personFields'), 'names,emailAddresses,metadata,biographies,birthdays');
    assert.equal(parsed.searchParams.get('sources'), 'READ_SOURCE_TYPE_CONTACT');
    assert.equal(init.method, undefined);
    assert.equal(init.body, undefined);
    return response(existing);
  });
  assert.deepEqual(await client.ensureContact(inquiry, 'people/existing'), { resourceName: 'people/existing' });
  assert.equal(requests.length, 3);
  assert.equal(existing.names[0].givenName, 'Original name');
  assert.equal(existing.phoneNumbers[0].value, '+12025550111');
});

for (const deleted of ['404', 'metadata']) {
  test(`a ${deleted} deleted cached contact is replaced once across serialized repeated calls`, async () => {
    const events = [];
    let creations = 0;
    const { client } = fixture(async (url, init) => {
      const { pathname } = new URL(url);
      events.push(pathname);
      if (pathname === '/v1/people/deleted') return deleted === '404' ? response({}, 404)
        : response({ resourceName: 'people/deleted', metadata: { deleted: true } });
      if (pathname === '/v1/people/me/connections') return response({ connections: [] });
      if (pathname === '/v1/people/replacement') {
        return response(savedContact({ resourceName: 'people/replacement', emailAddresses: [{ value: inquiry.email }] }));
      }
      assert.equal(pathname, '/v1/people:createContact');
      assert.equal(init.method, 'POST');
      creations++;
      await new Promise(resolve => setTimeout(resolve, 5));
      return response({ resourceName: 'people/replacement' });
    });
    const results = await Promise.all([
      client.ensureContact(inquiry, 'people/deleted'),
      client.ensureContact({ ...inquiry, name: 'Changed name' }, 'people/deleted'),
    ]);
    assert.deepEqual(results, [{ resourceName: 'people/replacement' }, { resourceName: 'people/replacement' }]);
    assert.equal(creations, 1);
    assert.deepEqual(events, ['/v1/people/deleted', '/v1/people/me/connections', '/v1/people:createContact', '/v1/people/replacement']);
  });
}

for (const found of [false, true]) {
  test(`a cached contact with a changed email is searched before ${found ? 'reusing another match' : 'creating a replacement'}`, async () => {
    const events = [];
    const { client } = fixture(async (url, init) => {
      const { pathname } = new URL(url);
      events.push(pathname);
      if (pathname === '/v1/people/changed') return response({ resourceName: 'people/changed', emailAddresses: [{ value: 'other@example.com' }] });
      if (pathname === '/v1/people/me/connections') return response({ connections: found
        ? [savedContact({ resourceName: 'people/matching', emailAddresses: [{ value: inquiry.email }] })] : [] });
      assert.equal(pathname, '/v1/people:createContact');
      assert.equal(init.method, 'POST');
      return response({ resourceName: 'people/replacement' });
    });
    assert.deepEqual(await client.ensureContact(inquiry, 'people/changed'), { resourceName: found ? 'people/matching' : 'people/replacement' });
    assert.deepEqual(events, ['/v1/people/changed', '/v1/people/me/connections', ...(found ? [] : ['/v1/people:createContact'])]);
  });
}

for (const status of [403, 429, 500, 503]) {
  test(`cached contact verification HTTP ${status} fails without searching or creating`, async () => {
    let reads = 0;
    const { client } = fixture(async (url, init) => {
      assert.equal(new URL(url).pathname, '/v1/people/existing');
      assert.equal(init.method, undefined);
      reads++;
      return response({ error: { message: 'private error response' } }, status);
    });
    await assert.rejects(client.ensureContact(inquiry, 'people/existing'), { code: `google_http_${status}`, status, ambiguous: false });
    assert.equal(reads, 1);
  });
}

test('cached contact verification network errors fail without searching or creating', async () => {
  let reads = 0;
  const { client } = fixture(async url => {
    assert.equal(new URL(url).pathname, '/v1/people/existing');
    reads++;
    throw new Error('private network detail');
  });
  await assert.rejects(client.ensureContact(inquiry, 'people/existing'), { code: 'google_network_error', retryable: true, ambiguous: false });
  assert.equal(reads, 1);
});

test('an authorization profile 404 is not treated as a missing cached contact', async () => {
  let profileReads = 0;
  let contactRequests = 0;
  const client = createGoogleClient({ env, fetchImpl: async url => {
    if (String(url) === 'https://oauth2.googleapis.com/token') return response({ access_token: 'test-access', expires_in: 3600 });
    if (String(url) === 'https://openidconnect.googleapis.com/v1/userinfo') {
      profileReads++;
      return profileReads === 1 ? response({}, 404) : response({ email: CONTACT_SENDER, email_verified: true });
    }
    contactRequests++;
    return response({ resourceName: 'people/unexpected' });
  } });
  await assert.rejects(client.ensureContact(inquiry, 'people/existing'), { code: 'google_http_404' });
  assert.equal(profileReads, 1);
  assert.equal(contactRequests, 0);
});

test('a cached contact GET with invalid JSON fails without searching or creating', async () => {
  let reads = 0;
  const { client } = fixture(async url => {
    assert.equal(new URL(url).pathname, '/v1/people/existing');
    reads++;
    return new Response('{invalid json', { status: 200 });
  });
  await assert.rejects(client.ensureContact(inquiry, 'people/existing'), { code: 'google_invalid_response', retryable: true });
  assert.equal(reads, 1);
});

test('cached contact verification refreshes an expired token once before reuse', async () => {
  let reads = 0;
  const { client, requests } = fixture(async url => {
    assert.equal(new URL(url).pathname, '/v1/people/existing');
    return ++reads === 1 ? response({}, 401) : response(savedContact({ resourceName: 'people/existing', emailAddresses: [{ value: inquiry.email }] }));
  });
  assert.deepEqual(await client.ensureContact(inquiry, 'people/existing'), { resourceName: 'people/existing' });
  assert.equal(reads, 2);
  assert.equal(requests.filter(request => request.url === 'https://oauth2.googleapis.com/token').length, 2);
});

for (const malformed of [null, [], {}, { resourceName: 'people/unexpected' },
  { resourceName: 'people/existing', emailAddresses: 'invalid' },
  { resourceName: 'people/existing', emailAddresses: [null] },
  { resourceName: 'people/existing', metadata: 'invalid' },
  { resourceName: 'people/existing', metadata: { deleted: 'true' } }]) {
  test(`malformed cached contact response ${JSON.stringify(malformed)} fails without creating`, async () => {
    let reads = 0;
    const { client } = fixture(async url => {
      assert.equal(new URL(url).pathname, '/v1/people/existing');
      reads++;
      return response(malformed);
    });
    await assert.rejects(client.ensureContact(inquiry, 'people/existing'), { code: 'google_invalid_contact_response', retryable: true });
    assert.equal(reads, 1);
  });
}

test('invalid cached resource paths are rejected before any Google request', async () => {
  const { client, requests } = fixture(async () => assert.fail('Unexpected request'));
  for (const value of ['https://other.example/people/id', 'people/../me', 'people/id?query=1', 'people/', '', {}]) {
    await assert.rejects(client.ensureContact(inquiry, value), { code: 'google_invalid_contact_id' });
  }
  assert.equal(requests.length, 0);
});

test('a newly created contact returning temporary 404 is retried without another creation for a bounded interval', async () => {
  let time = 0;
  let creations = 0;
  const { client } = fixture(async url => {
    const { pathname } = new URL(url);
    if (pathname === '/v1/people/me/connections') return response({ connections: [] });
    if (pathname.startsWith('/v1/people/created')) return response({}, 404);
    assert.equal(pathname, '/v1/people:createContact');
    return response({ resourceName: `people/created${++creations}` });
  }, { now: () => time });
  assert.deepEqual(await client.ensureContact(inquiry), { resourceName: 'people/created1' });
  await assert.rejects(client.ensureContact(inquiry), { code: 'google_contact_pending', retryable: true });
  assert.equal(creations, 1);
  time = 30001;
  assert.deepEqual(await client.ensureContact(inquiry), { resourceName: 'people/created2' });
  assert.equal(creations, 2);
});

test('contact failure does not poison subsequent contact operations or Gmail sends', async () => {
  let attempts = 0;
  const { client } = fixture(async url => {
    if (url.includes('/connections')) return ++attempts === 1 ? response({}, 503) : response({ connections: [savedContact({ resourceName: 'people/recovered', emailAddresses: [{ value: inquiry.email }] })] });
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
