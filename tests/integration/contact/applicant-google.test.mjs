import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT_SENDER, GOOGLE_SCOPES, createGoogleClient } from '../../../server/contact/google.mjs';

const env = { GOOGLE_CLIENT_ID: 'applicant-test-client', GOOGLE_CLIENT_SECRET: 'applicant-test-secret', GOOGLE_REFRESH_TOKEN: 'applicant-test-refresh', GOOGLE_AUTHORIZED_EMAIL: CONTACT_SENDER };
const applicant = { first_name: 'Example', last_name: 'Applicant', email: 'applicant@example.com', phone: '+1 202 555 0100' };
const groupName = 'contactGroups/33e3bb2b8ba084f5';
const group = { resourceName: groupName, name: 'Applicant', groupType: 'USER_CONTACT_GROUP' };
const json = (value, status = 200) => Response.json(value, { status });
const person = value => ({ resourceName: 'people/existing', emailAddresses: [{ value: applicant.email }], metadata: { sources: [{ type: 'CONTACT', id: 'existing', etag: 'contact-version' }] }, ...value });

function fixture(handler) {
  const calls = [];
  const client = createGoogleClient({ env, fetchImpl: async (input, init) => {
    const url = new URL(input);
    calls.push({ url: url.href, method: init.method, body: init.body });
    if (url.href === 'https://oauth2.googleapis.com/token') return json({ access_token: 'fake-applicant-token', expires_in: 3600, scope: GOOGLE_SCOPES.join(' ') });
    assert.equal(init.headers.Authorization, 'Bearer fake-applicant-token');
    if (url.href === 'https://openidconnect.googleapis.com/v1/userinfo') return json({ email: CONTACT_SENDER, email_verified: true });
    return handler(url, init);
  } });
  return { client, calls };
}

test('the Applicant label must be the exact existing user-owned contact group', async () => {
  for (const candidate of [group, { ...group, name: 'Applicants' }, { ...group, groupType: 'SYSTEM_CONTACT_GROUP' }, { ...group, resourceName: 'contactGroups/another' }]) {
    const { client, calls } = fixture((url, init) => {
      assert.equal(url.pathname, '/v1/' + groupName);
      assert.equal(url.searchParams.get('groupFields'), 'name,groupType');
      assert.equal(init.method, undefined);
      return json(candidate);
    });
    if (candidate === group) assert.deepEqual(await client.validateApplicantGroup(groupName), { resourceName: groupName });
    else await assert.rejects(client.validateApplicantGroup(groupName), { code: 'google_applicant_group_mismatch', ambiguous: false });
    assert.equal(calls.filter(call => call.method && call.method !== 'GET' && !call.url.includes('oauth2')).length, 0);
  }
});

test('applicant lookup scans exact emails across pages and leaves existing personal fields intact', async () => {
  const original = person({ emailAddresses: [{ value: 'APPLICANT@example.com' }, { value: 'other@example.com' }], names: [{ givenName: 'Keep original name' }], phoneNumbers: [{ value: '+44 20 5555 0101' }], biographies: [{ value: 'Keep private notes' }], memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/another' } }] });
  const before = structuredClone(original);
  const { client, calls } = fixture((url, init) => {
    assert.equal(url.pathname, '/v1/people/me/connections');
    assert.equal(url.searchParams.get('personFields'), 'names,emailAddresses,phoneNumbers,metadata');
    assert.equal(url.searchParams.get('sources'), 'READ_SOURCE_TYPE_CONTACT');
    assert.equal(init.method, undefined);
    if (!url.searchParams.has('pageToken')) return json({ connections: [person({ resourceName: 'people/partial', emailAddresses: [{ value: 'prefix-applicant@example.com' }] })], nextPageToken: 'second-page' });
    return json({ connections: [original] });
  });
  assert.deepEqual(await client.resolveApplicantContact(applicant), { resourceName: original.resourceName });
  assert.deepEqual(original, before);
  assert.equal(calls.filter(call => call.url.includes('/connections')).length, 2);
  assert.equal(calls.filter(call => ['PATCH', 'POST'].includes(call.method) && !call.url.includes('oauth2')).length, 0);
});

test('an existing applicant contact gets only a missing phone, with an etag and a narrow update mask', async () => {
  let saved = person({ names: [{ givenName: 'Preserved name' }], phoneNumbers: [], biographies: [{ value: 'Preserved note' }], memberships: [{ contactGroupMembership: { contactGroupResourceName: 'contactGroups/keep' } }] });
  let patches = 0;
  const { client } = fixture((url, init) => {
    if (init.method === 'PATCH') {
      patches++;
      assert.equal(url.pathname, '/v1/people/existing:updateContact');
      assert.equal(url.searchParams.get('updatePersonFields'), 'phoneNumbers');
      assert.deepEqual(JSON.parse(init.body), { resourceName: saved.resourceName, metadata: saved.metadata, phoneNumbers: [{ value: applicant.phone }] });
      saved = { ...saved, phoneNumbers: [{ value: applicant.phone }] };
    } else assert.equal(url.pathname, '/v1/people/existing');
    return json(saved);
  });
  await client.resolveApplicantContact(applicant, saved.resourceName);
  await client.resolveApplicantContact(applicant, saved.resourceName);
  assert.equal(patches, 1);
  assert.equal(saved.names[0].givenName, 'Preserved name');
  assert.equal(saved.biographies[0].value, 'Preserved note');
  assert.equal(saved.memberships[0].contactGroupMembership.contactGroupResourceName, 'contactGroups/keep');
});

test('a missing contact etag cannot overwrite a phone or trigger another person creation', async () => {
  const { client, calls } = fixture(() => json(person({ metadata: {}, phoneNumbers: [] })));
  await assert.rejects(client.resolveApplicantContact(applicant, 'people/existing'), { code: 'google_missing_contact_etag', retryable: true });
  assert.equal(calls.filter(call => call.url.includes('people:createContact') || call.method === 'PATCH').length, 0);
});

test('a durable contact ID missing from a replica or belonging to another email never triggers a replacement', async () => {
  for (const value of ['404', person({ metadata: { deleted: true } }), person({ emailAddresses: [{ value: 'someone-else@example.com' }] })]) {
    const { client, calls } = fixture((url, init) => {
      assert.equal(url.pathname, '/v1/people/existing');
      assert.equal(init.method, undefined);
      return value === '404' ? json({}, 404) : json(value);
    });
    await assert.rejects(client.resolveApplicantContact(applicant, 'people/existing'), { code: typeof value === 'string' || value.metadata?.deleted ? 'google_contact_pending' : 'google_contact_email_mismatch' });
    assert.equal(calls.filter(call => call.url.includes('/connections') || call.url.includes('people:createContact')).length, 0);
  }
});

test('a new applicant contact contains only name/email/phone and label membership only adds the requested person', async () => {
  let creates = 0;
  let memberships = 0;
  const { client } = fixture((url, init) => {
    if (url.pathname === '/v1/' + groupName) return json(group);
    if (url.pathname === '/v1/people/me/connections') return json({ connections: [] });
    if (url.pathname === '/v1/people:createContact') {
      creates++;
      assert.deepEqual(JSON.parse(init.body), { names: [{ givenName: applicant.first_name, familyName: applicant.last_name }], emailAddresses: [{ value: applicant.email }], phoneNumbers: [{ value: applicant.phone }] });
      return json(person({ resourceName: 'people/created', phoneNumbers: [{ value: applicant.phone }] }));
    }
    assert.equal(url.pathname, '/v1/' + groupName + '/members:modify');
    memberships++;
    assert.deepEqual(JSON.parse(init.body), { resourceNamesToAdd: ['people/created'] });
    return json({});
  });
  await client.validateApplicantGroup(groupName);
  const result = await client.resolveApplicantContact(applicant);
  await client.labelApplicantContact(result.resourceName, groupName);
  await client.labelApplicantContact(result.resourceName, groupName);
  assert.equal(creates, 1);
  assert.equal(memberships, 2);
});

test('serialized applicant resolves use the returned person ID instead of racing another create', async () => {
  let creates = 0;
  const { client } = fixture(async url => {
    if (url.pathname === '/v1/people/me/connections') return json({});
    if (url.pathname === '/v1/people/existing') return json(person({ phoneNumbers: [{ value: applicant.phone }] }));
    assert.equal(url.pathname, '/v1/people:createContact');
    creates++;
    await new Promise(resolve => setTimeout(resolve, 10));
    return json(person({ phoneNumbers: [{ value: applicant.phone }] }));
  });
  assert.deepEqual(await Promise.all([client.resolveApplicantContact(applicant), client.resolveApplicantContact({ ...applicant, email: applicant.email.toUpperCase() })]), [{ resourceName: 'people/existing' }, { resourceName: 'people/existing' }]);
  assert.equal(creates, 1);
});

for (const failure of ['network', 'invalid-json', 'missing-id', 408, 503]) {
  test(`uncertain applicant creation (${failure}) remains ambiguous and is never repeated internally`, async () => {
    let creates = 0;
    const { client } = fixture(url => {
      if (url.pathname === '/v1/people/me/connections') return json({});
      assert.equal(url.pathname, '/v1/people:createContact');
      creates++;
      if (failure === 'network') throw Error('Private network details');
      if (failure === 'invalid-json') return new Response('{broken', { status: 200 });
      if (failure === 'missing-id') return json({});
      return json({ error: 'Private provider details' }, failure);
    });
    await assert.rejects(client.resolveApplicantContact(applicant), error => {
      assert.equal(error.ambiguous, true);
      assert.doesNotMatch(JSON.stringify(error), /Private|applicant@example/);
      return true;
    });
    assert.equal(creates, 1);
  });
}

test('known rejected creates remain retryable without being reported as an uncertain success', async () => {
  const { client } = fixture(url => url.pathname === '/v1/people/me/connections' ? json({}) : json({}, 429));
  await assert.rejects(client.resolveApplicantContact(applicant), { code: 'google_http_429', retryable: true, ambiguous: false });
});

test('partial membership failures cannot be reported as a successful Applicant label', async () => {
  for (const value of [{ notFoundResourceNames: ['people/existing'] }, { notFoundResourceNames: 'invalid' }, { canNotRemoveLastContactGroupResourceNames: ['people/existing'] }, []]) {
    const { client } = fixture(() => json(value));
    await assert.rejects(client.labelApplicantContact('people/existing', groupName), { code: 'google_contact_membership_failed', retryable: true });
  }
});

test('invalid resource names and extra recruitment fields fail before any Google request', async () => {
  const { client, calls } = fixture(() => assert.fail('No provider call permitted'));
  await assert.rejects(client.validateApplicantGroup('contactGroups/../../other'), { code: 'google_invalid_contact_group' });
  await assert.rejects(client.resolveApplicantContact({ ...applicant, cover_letter: 'Private letter' }), { code: 'google_invalid_applicant_contact' });
  await assert.rejects(client.resolveApplicantContact(applicant, 'people/../../other'), { code: 'google_invalid_contact_id' });
  await assert.rejects(client.labelApplicantContact('people/../../other', groupName), { code: 'google_invalid_contact_id' });
  assert.equal(calls.length, 0);
});

test('a looping contact listing stops safely without creating a possible duplicate', async () => {
  const { client, calls } = fixture(() => json({ connections: [], nextPageToken: 'same-page' }));
  await assert.rejects(client.resolveApplicantContact(applicant), { code: 'google_contact_lookup_limit', retryable: true });
  assert.equal(calls.filter(call => call.url.includes('people:createContact')).length, 0);
});

test('OAuth rejections and missing scopes expose only a safe authorization marker with their existing codes', async () => {
  for (const [token, status, code] of [[{ error: 'invalid_grant', error_description: 'Private provider details' }, 400, 'google_http_400'], [{ access_token: 'fake-token', expires_in: 3600, scope: GOOGLE_SCOPES[0] }, 200, 'google_missing_scopes']]) {
    let calls = 0;
    const client = createGoogleClient({ env, fetchImpl: async input => {
      calls++;
      assert.equal(String(input), 'https://oauth2.googleapis.com/token');
      return json(token, status);
    } });
    await assert.rejects(client.validateApplicantGroup(groupName), error => {
      assert.equal(error.code, code);
      assert.equal(error.authorization, true);
      assert.doesNotMatch(JSON.stringify(error), /Private|invalid_grant|fake-token/);
      return true;
    });
    assert.equal(calls, 1);
  }
});

test('an OAuth network outage does not mislabel the credential as requiring authorization', async () => {
  const client = createGoogleClient({ env, fetchImpl: async () => { throw Error('Private network failure'); } });
  await assert.rejects(client.validateApplicantGroup(groupName), error => {
    assert.equal(error.code, 'google_network_error');
    assert.equal(error.authorization, undefined);
    assert.equal(error.retryable, true);
    return true;
  });
});
