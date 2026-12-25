import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONTACT_SENDER, GOOGLE_SCOPES, createGoogleClient } from '../../../server/contact/google.mjs';
import { emptyStaffProfileSocialLinks } from '../../../shared/newsroom-staff.mjs';

const profile = { firstName: 'Staff', lastName: 'Member', email: 'staff@example.test', phone: '+1 555 010 0199',
  socialLinks: { ...emptyStaffProfileSocialLinks(), instagram: 'https://www.instagram.com/staff/' } };
const group = { resourceName: 'contactGroups/staff-group', name: 'Staff', groupType: 'USER_CONTACT_GROUP' };
const person = overrides => ({ resourceName: 'people/staff', names: [{ givenName: 'Staff', familyName: 'Member' }],
  emailAddresses: [{ value: profile.email }], phoneNumbers: [{ value: profile.phone, type: 'Rayan FM Staff' }],
  urls: [{ value: profile.socialLinks.instagram, type: 'Rayan FM Staff · instagram' }],
  metadata: { sources: [{ type: 'CONTACT', id: 'staff', etag: 'revision-1' }] }, ...overrides });
const response = (body, status = 200) => Response.json(body, { status });
function fixture(handler) {
  const calls = [];
  const client = createGoogleClient({ env: { GOOGLE_CLIENT_ID: 'fake-client', GOOGLE_CLIENT_SECRET: 'fake-secret', GOOGLE_REFRESH_TOKEN: 'fake-refresh', GOOGLE_AUTHORIZED_EMAIL: CONTACT_SENDER },
    fetchImpl: async (address, input) => {
      const url = new URL(address); calls.push({ url, ...input });
      if (url.hostname === 'oauth2.googleapis.com') return response({ access_token: 'fake-access', expires_in: 3600, scope: GOOGLE_SCOPES.join(' ') });
      assert.equal(input.headers.Authorization, 'Bearer fake-access');
      if (url.hostname === 'openidconnect.googleapis.com') return response({ email: CONTACT_SENDER, email_verified: true });
      assert.equal(url.hostname, 'people.googleapis.com');
      return handler(url, input);
    } });
  return { client, calls };
}

test('staff group lookup scans exact labels and creates Staff only when absent', async () => {
  const f = fixture((url, input) => {
    assert.equal(url.pathname, '/v1/contactGroups');
    if (input.method === 'POST') {
      assert.deepEqual(JSON.parse(input.body), { contactGroup: { name: 'Staff' }, readGroupFields: 'name,groupType' });
      return response(group);
    }
    assert.equal(url.searchParams.get('groupFields'), 'name,groupType');
    return response({ contactGroups: [{ ...group, name: 'Staff alumni' }] });
  });
  assert.deepEqual(await f.client.ensureStaffGroup(), { resourceName: group.resourceName });
  assert.equal(f.calls.filter(call => call.method === 'POST' && call.url.hostname === 'people.googleapis.com').length, 1);
});

test('existing and concurrently created Staff groups are reused without renaming another label', async () => {
  let lists = 0, creates = 0;
  const f = fixture((url, input) => {
    if (input.method === 'POST') { creates++; return response({}, 409); }
    if (url.pathname === '/v1/contactGroups/staff-group') return response(group);
    assert.equal(url.pathname, '/v1/contactGroups');
    return response({ contactGroups: ++lists === 1 ? [] : [group] });
  });
  assert.deepEqual(await f.client.ensureStaffGroup(), { resourceName: group.resourceName });
  assert.deepEqual(await f.client.ensureStaffGroup(group.resourceName), { resourceName: group.resourceName });
  assert.equal(lists, 2); assert.equal(creates, 1);
  const wrong = fixture(() => response({ ...group, name: 'Renamed by owner' }));
  await assert.rejects(wrong.client.ensureStaffGroup(group.resourceName), { code: 'google_staff_group_mismatch' });
  assert.equal(wrong.calls.filter(call => call.method === 'POST' && call.url.hostname === 'people.googleapis.com').length, 0);
});

test('staff contact creation uses structured names, email, managed phone and social URLs', async () => {
  const f = fixture((url, input) => {
    if (url.pathname === '/v1/people/me/connections') return response({ connections: [] });
    assert.equal(url.pathname, '/v1/people:createContact');
    assert.equal(input.method, 'POST');
    assert.deepEqual(JSON.parse(input.body), { names: [{ givenName: 'Staff', familyName: 'Member' }], emailAddresses: [{ value: profile.email }],
      phoneNumbers: [{ value: profile.phone, type: 'Rayan FM Staff' }], urls: [{ value: profile.socialLinks.instagram, type: 'Rayan FM Staff · instagram' }] });
    return response(person());
  });
  assert.deepEqual(await f.client.resolveStaffContact(profile), { resourceName: 'people/staff' });
});

test('staff updates preserve unrelated phones, URLs, contact emails, notes and group memberships', async () => {
  let saved = person({ names: [{ givenName: 'Old', familyName: 'Name', honorificPrefix: 'Dr', middleName: 'Middle',
    phoneticGivenName: 'Pronunciation', phoneticFamilyName: 'Family pronunciation', unstructuredName: 'Old Name', displayName: 'Read-only display' }],
    phoneNumbers: [{ value: '555000', type: 'home' }, { value: 'old-staff-phone', type: 'Rayan FM Staff' }],
    urls: [{ value: 'https://personal.example.test/', type: 'home' }, { value: 'https://www.instagram.com/old/', type: 'Rayan FM Staff · instagram' }] });
  let patches = 0;
  const f = fixture((url, input) => {
    if (!input.method) { assert.equal(url.pathname, '/v1/people/staff'); return response(saved); }
    assert.equal(url.pathname, '/v1/people/staff:updateContact'); assert.equal(input.method, 'PATCH'); patches++;
    const body = JSON.parse(input.body);
    assert.equal(url.searchParams.get('updatePersonFields'), 'names,phoneNumbers,urls');
    assert.deepEqual(body.metadata, saved.metadata);
    assert.deepEqual(body.names, [{ honorificPrefix: 'Dr', middleName: 'Middle', phoneticGivenName: 'Pronunciation', phoneticFamilyName: 'Family pronunciation', givenName: 'Staff', familyName: 'Member' }]);
    assert.deepEqual(body.phoneNumbers, [{ value: '555000', type: 'home' }, { value: profile.phone, type: 'Rayan FM Staff' }]);
    assert.deepEqual(body.urls, [{ value: 'https://personal.example.test/', type: 'home' }, { value: profile.socialLinks.instagram, type: 'Rayan FM Staff · instagram' }]);
    for (const field of ['biographies','emailAddresses','memberships','birthdays']) assert.equal(Object.hasOwn(body, field), false);
    saved = { ...saved, ...body }; return response(saved);
  });
  await f.client.resolveStaffContact(profile, 'people/staff');
  await f.client.resolveStaffContact(profile, 'people/staff');
  assert.equal(patches, 1, 'Identical profile retries must not overwrite the contact again');
});

test('removing staff-managed optional fields preserves personal values and does not duplicate matching values', async () => {
  const original = person({ phoneNumbers: [{ value: profile.phone, type: 'home' }, { value: 'old', type: 'Rayan FM Staff' }],
    urls: [{ value: profile.socialLinks.instagram, type: 'profile' }, { value: 'https://old.example.test/', type: 'Rayan FM Staff · website' }] });
  const f = fixture((url, input) => {
    if (!input.method) return response(original);
    const body = JSON.parse(input.body);
    assert.deepEqual(body.phoneNumbers, [{ value: profile.phone, type: 'home' }]);
    assert.deepEqual(body.urls, [{ value: profile.socialLinks.instagram, type: 'profile' }]);
    return response({ ...original, ...body });
  });
  await f.client.resolveStaffContact({ ...profile, phone: '', socialLinks: emptyStaffProfileSocialLinks() }, 'people/staff');
});

test('duplicate exact-email contacts require reconciliation before any staff mutation', async () => {
  const f = fixture((url, input) => {
    assert.equal(input.method, undefined); assert.equal(url.pathname, '/v1/people/me/connections');
    return url.searchParams.has('pageToken') ? response({ connections: [person({ resourceName: 'people/duplicate' })] })
      : response({ connections: [person()], nextPageToken: 'next' });
  });
  await assert.rejects(f.client.resolveStaffContact(profile), { code: 'google_multiple_contact_matches', ambiguous: true });
  assert.equal(f.calls.filter(call => call.method === 'PATCH' || call.method === 'POST').length, 1, 'Only OAuth token POST is allowed');
});

test('known missing contacts and mismatched emails never create a replacement', async () => {
  for (const saved of [null, person({ emailAddresses: [{ value: 'someone-else@example.test' }] })]) {
    const f = fixture(() => saved === null ? response({}, 404) : response(saved));
    await assert.rejects(f.client.resolveStaffContact(profile, 'people/staff'), { code: saved === null ? 'google_contact_pending' : 'google_contact_email_mismatch' });
    assert.equal(f.calls.some(call => call.url.pathname === '/v1/people:createContact'), false);
  }
});

test('uncertain new-contact responses remain ambiguous and missing update etags fail closed', async () => {
  const f = fixture(url => url.pathname.endsWith('/connections') ? response({}) : response({ resourceName: 'people/staff' }));
  await assert.rejects(f.client.resolveStaffContact(profile), error => error.ambiguous === true);
  const missingEtag = fixture(() => response(person({ names: [{ givenName: 'Old' }], metadata: {} })));
  await assert.rejects(missingEtag.client.resolveStaffContact(profile, 'people/staff'), { code: 'google_missing_contact_etag' });
  assert.equal(missingEtag.calls.some(call => call.method === 'PATCH'), false);
});

test('Staff membership addition retains all existing labels and validates Google results', async () => {
  const f = fixture((url, input) => {
    assert.equal(url.pathname, '/v1/contactGroups/staff-group/members:modify');
    assert.deepEqual(JSON.parse(input.body), { resourceNamesToAdd: ['people/staff'] });
    return response({});
  });
  assert.deepEqual(await f.client.labelStaffContact('people/staff', group.resourceName), { resourceName: 'people/staff' });
  const missing = fixture(() => response({ notFoundResourceNames: ['people/staff'] }));
  await assert.rejects(missing.client.labelStaffContact('people/staff', group.resourceName), { code: 'google_contact_membership_failed' });
  const invalid = fixture(() => response({ unexpected: 'not a confirmed Google response' }));
  await assert.rejects(invalid.client.labelStaffContact('people/staff', group.resourceName), { code: 'google_contact_membership_failed' });
});
