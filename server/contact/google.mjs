import { createHash } from 'node:crypto';
import { normalizeStaffProfile } from '../../shared/newsroom-staff.mjs';

export const CONTACT_SENDER = 'rayanfm90.2@gmail.com';
export const CONTACT_RECIPIENT = 'inquiries@rayanfm.net';
export const GOOGLE_SCOPES = [
  'https://www.googleapis.com/auth/gmail.send',
  'https://www.googleapis.com/auth/contacts',
];

const categories = {
  general: 'General Inquiries',
  career: 'Career Opportunities',
  support: 'Technical Support',
};

const contactResource = /^people\/[A-Za-z0-9_-]+$/;
const contactPropagationMs = 30000;
const contactFields = 'names,emailAddresses,metadata,biographies,birthdays';
const applicantContactFields = 'names,emailAddresses,phoneNumbers,metadata';
const staffContactFields = 'names,emailAddresses,phoneNumbers,urls,metadata';
const staffPhoneType = 'Rayan FM Staff';
const staffUrlPrefix = 'Rayan FM Staff · ';
const staffNameExtras = ['honorificPrefix', 'middleName', 'honorificSuffix', 'phoneticFullName', 'phoneticGivenName', 'phoneticFamilyName',
  'phoneticMiddleName', 'phoneticHonorificPrefix', 'phoneticHonorificSuffix'];
const contactGroupResource = /^contactGroups\/[A-Za-z0-9_-]{1,100}$/;

function referenceNote(reference) {
  if (typeof reference !== 'string' || !reference || reference.length > 120 || /[\u0000-\u001f\u007f]/.test(reference)) {
    throw new GoogleApiError('invalid_inquiry_reference');
  }
  return `Reference number: ${reference}`;
}

// Google represents birthdays without a year using year: 0.
const contactBirthday = birthday => ({ date: { day: birthday.day, month: birthday.month, year: birthday.year ?? 0 } });

// Errors contain operational metadata only. Never surface Google response bodies,
// submitted contact information, or OAuth credentials in logs/API responses.
export class GoogleApiError extends Error {
  constructor(code, { status, retryable = false, ambiguous = false } = {}) {
    super(code);
    this.name = 'GoogleApiError';
    this.code = code;
    this.status = status;
    this.retryable = retryable;
    this.ambiguous = ambiguous;
  }
}

function emailAddress(value) {
  if (typeof value !== 'string' || value.length > 254 ||
      !/^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+$/.test(value)) {
    throw new GoogleApiError('invalid_email_header');
  }
  return value;
}

function encodedSubject(value) {
  if (typeof value !== 'string' || /[\r\n\0]/.test(value)) {
    throw new GoogleApiError('invalid_subject_header');
  }
  // Keep RFC 2047 encoded words below 75 characters without splitting UTF-8.
  const words = [];
  let chunk = '';
  for (const character of value) {
    if (Buffer.byteLength(chunk + character, 'utf8') > 42) {
      words.push(`=?UTF-8?B?${Buffer.from(chunk).toString('base64')}?=`);
      chunk = '';
    }
    chunk += character;
  }
  if (chunk) words.push(`=?UTF-8?B?${Buffer.from(chunk).toString('base64')}?=`);
  return words.join('\r\n ');
}

function rawMessage({ to, replyTo, subject, text, reference, kind, createdAt }) {
  const date = new Date(createdAt);
  if (!Number.isFinite(date.getTime())) throw new GoogleApiError('invalid_inquiry_date');
  const messageId = createHash('sha256').update(`${reference}:${kind}`).digest('hex');
  const body = Buffer.from(text.replace(/\r?\n/g, '\r\n'), 'utf8').toString('base64');
  const mime = [
    `From: Rayan FM 90.2 <${CONTACT_SENDER}>`,
    `To: ${emailAddress(to)}`,
    `Reply-To: ${emailAddress(replyTo)}`,
    `Subject: ${encodedSubject(subject)}`,
    `Date: ${date.toUTCString()}`,
    `Message-ID: <${messageId}@rayanfm.net>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=UTF-8',
    'Content-Transfer-Encoding: base64',
    '',
    body.match(/.{1,76}/g)?.join('\r\n') || '',
    '',
  ].join('\r\n');
  return Buffer.from(mime, 'utf8').toString('base64url');
}

/**
 * Server-only Gmail/People client. All retries are owned by the durable outbox.
 * Message-ID is stable for diagnosis; Gmail does not guarantee deduplication.
 */
export function createGoogleClient({ env = process.env, fetchImpl = globalThis.fetch, now = Date.now, timeoutMs = 15000 } = {}) {
  let cachedToken;
  let tokenExpiresAt = 0;
  let tokenRequest;
  let contactQueue = Promise.resolve();
  const recentContacts = new Map();

  async function fetchJson(url, options, { mail = false } = {}) {
    let response;
    try {
      response = await fetchImpl(url, { ...options, signal: AbortSignal.timeout(timeoutMs) });
    } catch {
      throw new GoogleApiError('google_network_error', { retryable: true, ambiguous: mail });
    }
    if (!response.ok) {
      throw new GoogleApiError(`google_http_${response.status}`, {
        status: response.status,
        retryable: response.status === 408 || response.status === 429 || response.status >= 500,
        ambiguous: mail && (response.status === 408 || response.status >= 500),
      });
    }
    try {
      return await response.json();
    } catch {
      throw new GoogleApiError('google_invalid_response', { retryable: true, ambiguous: mail });
    }
  }

  async function accessToken() {
    if (cachedToken && tokenExpiresAt > now() + 60000) return cachedToken;
    if (tokenRequest) return tokenRequest;
    tokenRequest = (async () => {
      for (const key of ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN']) {
        if (!env[key]?.trim()) throw new GoogleApiError('google_not_configured');
      }
      if (env.GOOGLE_AUTHORIZED_EMAIL?.toLowerCase() !== CONTACT_SENDER) {
        throw new GoogleApiError('google_owner_not_configured');
      }
      const token = await fetchJson('https://oauth2.googleapis.com/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({
          client_id: env.GOOGLE_CLIENT_ID,
          client_secret: env.GOOGLE_CLIENT_SECRET,
          refresh_token: env.GOOGLE_REFRESH_TOKEN,
          grant_type: 'refresh_token',
        }).toString(),
      });
      if (typeof token.access_token !== 'string' || !Number.isFinite(token.expires_in) || token.expires_in <= 0) {
        throw new GoogleApiError('google_invalid_token_response');
      }
      // A scope field is optional in refresh responses. When provided, fail
      // explicitly rather than silently accepting an old Gmail-only grant.
      if (token.scope && !GOOGLE_SCOPES.every(scope => token.scope.split(' ').includes(scope))) {
        throw new GoogleApiError('google_missing_scopes');
      }
      // Verify each fresh token rather than trusting a copied environment
      // assertion. Owner setup grants openid/email solely for this check.
      const profile = await fetchJson('https://openidconnect.googleapis.com/v1/userinfo', {
        headers: { Authorization: `Bearer ${token.access_token}` },
      });
      if (profile.email_verified !== true || profile.email?.toLowerCase() !== CONTACT_SENDER) {
        throw new GoogleApiError('google_owner_mismatch');
      }
      cachedToken = token.access_token;
      tokenExpiresAt = now() + token.expires_in * 1000;
      return cachedToken;
    })().catch(error => {
      // Only the credential/profile phase can request reauthorization. Keep
      // provider response bodies out of diagnostics and preserve stable codes.
      if (error instanceof GoogleApiError && (['google_not_configured', 'google_owner_not_configured', 'google_owner_mismatch', 'google_missing_scopes'].includes(error.code)
        || error.status >= 400 && error.status < 500 && ![408, 429].includes(error.status))) error.authorization = true;
      throw error;
    });
    try {
      return await tokenRequest;
    } finally {
      tokenRequest = undefined;
    }
  }

  async function api(url, options = {}, { mail = false, allowNotFound = false } = {}) {
    const request = async () => {
      // Authorization errors, including an OAuth/profile 404, must not be
      // mistaken for a missing contact and permit a replacement creation.
      const token = await accessToken();
      try {
        return await fetchJson(url, {
          ...options,
          headers: {
            'Content-Type': 'application/json',
            ...options.headers,
            Authorization: `Bearer ${token}`,
          },
        }, { mail });
      } catch (error) {
        if (allowNotFound && error.status === 404) return undefined;
        throw error;
      }
    };
    try {
      return await request();
    } catch (error) {
      // A rejected access token means the mutation was not performed. Refresh
      // once, but never automatically repeat a send after an uncertain result.
      if (error.status !== 401) throw error;
      cachedToken = undefined;
      tokenExpiresAt = 0;
      return request();
    }
  }

  async function send(message) {
    const result = await api('https://gmail.googleapis.com/gmail/v1/users/me/messages/send', {
      method: 'POST',
      body: JSON.stringify({ raw: rawMessage(message) }),
    }, { mail: true });
    if (typeof result.id !== 'string' || !result.id) {
      throw new GoogleApiError('google_missing_message_id', { ambiguous: true });
    }
    return { id: result.id };
  }

  function readContact(value, expectedResourceName = null) {
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || typeof value.resourceName !== 'string' || !contactResource.test(value.resourceName)
      || (expectedResourceName && value.resourceName !== expectedResourceName)
      || (value.emailAddresses !== undefined && (!Array.isArray(value.emailAddresses)
        || value.emailAddresses.some(address => !address || typeof address !== 'object' || typeof address.value !== 'string')))
      || (value.biographies !== undefined && (!Array.isArray(value.biographies) || value.biographies.length > 1
        || value.biographies.some(note => !note || typeof note.value !== 'string'
          || (note.contentType !== undefined && !['CONTENT_TYPE_UNSPECIFIED', 'TEXT_PLAIN', 'TEXT_HTML'].includes(note.contentType)))))
      || (value.birthdays !== undefined && (!Array.isArray(value.birthdays) || value.birthdays.length > 1
        || value.birthdays.some(birthday => !birthday || typeof birthday !== 'object' || Array.isArray(birthday))))
      || (value.metadata !== undefined && (!value.metadata || typeof value.metadata !== 'object' || Array.isArray(value.metadata)
        || (value.metadata.deleted !== undefined && typeof value.metadata.deleted !== 'boolean')))) {
      throw new GoogleApiError('google_invalid_contact_response', { retryable: true });
    }
    return value;
  }

  const matchesEmail = (person, email) => person.metadata?.deleted !== true
    && person.emailAddresses?.some(address => address.value.toLowerCase() === email);

  function rememberContact(email, resourceName, createdAt = null) {
    recentContacts.set(email, { resourceName, createdAt });
    if (recentContacts.size > 5000) recentContacts.delete(recentContacts.keys().next().value);
    return { resourceName };
  }

  async function updateContact(person, inquiry, createdAt = null) {
    const line = referenceNote(inquiry.reference);
    const note = person.biographies?.[0];
    const value = note?.value || '';
    const html = note?.contentType === 'TEXT_HTML';
    const escapedLine = html ? line.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;').replaceAll("'", '&#39;') : line;
    const lines = html ? value.replace(/<br\s*\/?\s*>|<\/(?:p|div)>/gi, '\n').replace(/<[^>]*>/g, '').split(/\r?\n/) : value.split(/\r?\n/);
    const changes = {};
    if (!lines.some(existing => existing.trim() === escapedLine)) {
      changes.biographies = [{
        value: value ? `${value}${html ? '<br><br>' : '\n\n'}${escapedLine}` : escapedLine,
        contentType: html ? 'TEXT_HTML' : 'TEXT_PLAIN',
      }];
    }
    if (inquiry.birthday) {
      const birthday = contactBirthday(inquiry.birthday);
      const saved = person.birthdays?.[0]?.date;
      if (!saved || saved.day !== birthday.date.day || saved.month !== birthday.date.month || (saved.year || 0) !== birthday.date.year) {
        changes.birthdays = [birthday];
      }
    }
    const fields = Object.keys(changes);
    if (fields.length) {
      // The source etag prevents a concurrent edit from losing existing notes.
      // A conflict is retried by the durable outbox after a fresh contact read.
      const sources = person.metadata?.sources;
      if (!Array.isArray(sources) || !sources.some(source => source?.type === 'CONTACT'
        && typeof source.id === 'string' && source.id && typeof source.etag === 'string' && source.etag)) {
        throw new GoogleApiError('google_missing_contact_etag', { retryable: true });
      }
      const url = new URL(`https://people.googleapis.com/v1/${person.resourceName}:updateContact`);
      url.searchParams.set('updatePersonFields', fields.join(','));
      url.searchParams.set('personFields', contactFields);
      url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
      const result = await api(url.toString(), {
        method: 'PATCH',
        body: JSON.stringify({ resourceName: person.resourceName, metadata: { sources }, ...changes }),
      });
      readContact(result, person.resourceName);
    }
    return rememberContact(inquiry.email.toLowerCase(), person.resourceName, createdAt);
  }

  async function findOrCreateContact(inquiry, knownResourceName) {
    const email = emailAddress(inquiry.email).toLowerCase();
    const note = referenceNote(inquiry.reference);
    if (knownResourceName !== null && (typeof knownResourceName !== 'string' || !contactResource.test(knownResourceName))) {
      throw new GoogleApiError('google_invalid_contact_id');
    }
    // A preceding serialized operation may have replaced the supplied stale ID.
    // Verify that newer ID instead of returning an unverified cached success.
    const recent = recentContacts.get(email);
    const cachedResourceName = recent?.resourceName || knownResourceName;
    if (cachedResourceName) {
      const url = new URL(`https://people.googleapis.com/v1/${cachedResourceName}`);
      url.searchParams.set('personFields', contactFields);
      url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
      const result = await api(url.toString(), {}, { allowNotFound: true });
      const person = result === undefined ? null : readContact(result, cachedResourceName);
      if (!person) {
        // A just-created contact can briefly be absent from read replicas.
        // Retry verification instead of either duplicating it or claiming it
        // exists. Historical deleted IDs have no such propagation allowance.
        if (recent?.createdAt !== null && recent?.createdAt !== undefined
          && now() - recent.createdAt < contactPropagationMs) {
          throw new GoogleApiError('google_contact_pending', { retryable: true });
        }
      }
      if (person && matchesEmail(person, email)) {
        return updateContact(person, inquiry, recent?.createdAt ?? null);
      }
      recentContacts.delete(email);
    }
    let pageToken;
    const pages = new Set();
    do {
      const url = new URL('https://people.googleapis.com/v1/people/me/connections');
      url.searchParams.set('personFields', contactFields);
      url.searchParams.set('pageSize', '1000');
      url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const result = await api(url.toString());
      if (!result || typeof result !== 'object' || Array.isArray(result)
        || (result.connections !== undefined && !Array.isArray(result.connections))
        || (result.nextPageToken !== undefined && typeof result.nextPageToken !== 'string')) {
        throw new GoogleApiError('google_invalid_contacts_response', { retryable: true });
      }
      const contacts = (result.connections || []).map(person => readContact(person));
      const match = contacts.find(person => matchesEmail(person, email));
      if (match) return updateContact(match, inquiry);
      pageToken = result.nextPageToken;
      if (pageToken && pages.has(pageToken)) throw new GoogleApiError('google_repeated_page_token');
      if (pageToken) pages.add(pageToken);
    } while (pageToken);
    const result = await api(`https://people.googleapis.com/v1/people:createContact?personFields=${contactFields}`, {
      method: 'POST',
      body: JSON.stringify({
        names: [{ givenName: inquiry.name }],
        emailAddresses: [{ value: inquiry.email }],
        ...(inquiry.phone ? { phoneNumbers: [{ value: inquiry.phone }] } : {}),
        biographies: [{ value: note, contentType: 'TEXT_PLAIN' }],
        ...(inquiry.birthday ? { birthdays: [contactBirthday(inquiry.birthday)] } : {}),
      }),
    });
    if (!result || typeof result.resourceName !== 'string' || !contactResource.test(result.resourceName)) {
      throw new GoogleApiError('google_missing_contact_id', { retryable: true });
    }
    return rememberContact(email, result.resourceName, now());
  }

  function applicantInput(value) {
    const controls = text => Array.from(text).some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127);
    if (!value || typeof value !== 'object' || Array.isArray(value)
      || Object.keys(value).some(key => !['first_name', 'last_name', 'email', 'phone'].includes(key))
      || typeof value.first_name !== 'string' || !value.first_name.trim() || value.first_name.length > 120
      || typeof value.last_name !== 'string' || value.last_name.length > 120
      || [value.first_name, value.last_name].some(controls)
      || value.phone !== undefined && (typeof value.phone !== 'string' || value.phone.length > 80 || controls(value.phone))) {
      throw new GoogleApiError('google_invalid_applicant_contact');
    }
    return { first_name: value.first_name.trim(), last_name: value.last_name.trim(), email: emailAddress(value.email).toLowerCase(), phone: value.phone?.trim() || '' };
  }

  function applicantPerson(value, expectedResourceName = null) {
    const person = readContact(value, expectedResourceName);
    if (person.phoneNumbers !== undefined && (!Array.isArray(person.phoneNumbers)
      || person.phoneNumbers.some(phone => !phone || typeof phone !== 'object' || typeof phone.value !== 'string'))) {
      throw new GoogleApiError('google_invalid_contact_response', { retryable: true });
    }
    return person;
  }

  async function fillApplicantPhone(person, applicant) {
    // Only fill an empty field. A narrow update mask preserves existing names,
    // notes, labels and every unrelated field on an existing Google contact.
    if (applicant.phone && !person.phoneNumbers?.length) {
      const sources = person.metadata?.sources;
      if (!Array.isArray(sources) || !sources.some(source => source?.type === 'CONTACT'
        && typeof source.id === 'string' && source.id && typeof source.etag === 'string' && source.etag)) {
        throw new GoogleApiError('google_missing_contact_etag', { retryable: true });
      }
      const url = new URL(`https://people.googleapis.com/v1/${person.resourceName}:updateContact`);
      url.searchParams.set('updatePersonFields', 'phoneNumbers');
      url.searchParams.set('personFields', applicantContactFields);
      url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
      const saved = applicantPerson(await api(url.toString(), {
        method: 'PATCH', body: JSON.stringify({ resourceName: person.resourceName, metadata: { sources }, phoneNumbers: [{ value: applicant.phone }] }),
      }), person.resourceName);
      if (!matchesEmail(saved, applicant.email)) throw new GoogleApiError('google_contact_email_mismatch');
    }
    return rememberContact(applicant.email, person.resourceName);
  }

  async function resolveApplicantContact(value, knownResourceName) {
    const applicant = applicantInput(value);
    if (knownResourceName !== null && (typeof knownResourceName !== 'string' || !contactResource.test(knownResourceName))) {
      throw new GoogleApiError('google_invalid_contact_id');
    }
    const known = knownResourceName || recentContacts.get(applicant.email)?.resourceName;
    if (known) {
      const url = new URL(`https://people.googleapis.com/v1/${known}`);
      url.searchParams.set('personFields', applicantContactFields);
      url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
      const result = await api(url.toString(), {}, { allowNotFound: true });
      // A saved ID can be temporarily absent from a read replica. Never create
      // another person while a durable receipt already identifies this contact.
      if (result === undefined || result?.metadata?.deleted === true) throw new GoogleApiError('google_contact_pending', { retryable: true });
      const person = applicantPerson(result, known);
      if (!matchesEmail(person, applicant.email)) throw new GoogleApiError('google_contact_email_mismatch');
      return fillApplicantPhone(person, applicant);
    }
    const pages = new Set();
    let pageToken;
    do {
      const url = new URL('https://people.googleapis.com/v1/people/me/connections');
      url.searchParams.set('personFields', applicantContactFields);
      url.searchParams.set('pageSize', '1000');
      url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const result = await api(url.toString());
      if (!result || typeof result !== 'object' || Array.isArray(result)
        || result.connections !== undefined && !Array.isArray(result.connections)
        || result.nextPageToken !== undefined && typeof result.nextPageToken !== 'string') {
        throw new GoogleApiError('google_invalid_contacts_response', { retryable: true });
      }
      const match = (result.connections || []).map(person => applicantPerson(person)).find(person => matchesEmail(person, applicant.email));
      if (match) return fillApplicantPhone(match, applicant);
      pageToken = result.nextPageToken;
      if (pageToken && (pages.has(pageToken) || pages.size >= 49)) throw new GoogleApiError('google_contact_lookup_limit', { retryable: true });
      if (pageToken) pages.add(pageToken);
    } while (pageToken);
    // Like Gmail send, creating a person is non-idempotent. A lost/uncertain
    // response must stop in the durable receipt instead of blindly recreating.
    const result = await api(`https://people.googleapis.com/v1/people:createContact?personFields=${applicantContactFields}`, {
      method: 'POST', body: JSON.stringify({
        names: [{ givenName: applicant.first_name, ...(applicant.last_name ? { familyName: applicant.last_name } : {}) }],
        emailAddresses: [{ value: applicant.email }], ...(applicant.phone ? { phoneNumbers: [{ value: applicant.phone }] } : {}),
      }),
    }, { mail: true });
    if (!result || typeof result.resourceName !== 'string' || !contactResource.test(result.resourceName)) {
      throw new GoogleApiError('google_missing_contact_id', { retryable: true, ambiguous: true });
    }
    const saved = rememberContact(applicant.email, result.resourceName, now());
    try {
      if (!matchesEmail(applicantPerson(result), applicant.email)) throw new GoogleApiError('google_contact_email_mismatch');
    } catch (error) {
      error.ambiguous = true;
      throw error;
    }
    return saved;
  }

  function staffPerson(value, expectedResourceName = null) {
    const person = applicantPerson(value, expectedResourceName);
    if (person.urls !== undefined && (!Array.isArray(person.urls) || person.urls.some(url => !url || typeof url !== 'object' || typeof url.value !== 'string'))
      || person.names !== undefined && (!Array.isArray(person.names) || person.names.some(name => !name || typeof name !== 'object' || Array.isArray(name)))) {
      throw new GoogleApiError('google_invalid_contact_response', { retryable: true });
    }
    return person;
  }

  const staffGroup = group => {
    if (!group || typeof group !== 'object' || !contactGroupResource.test(group.resourceName || '')
      || group.name !== 'Staff' || group.groupType !== 'USER_CONTACT_GROUP') throw new GoogleApiError('google_staff_group_mismatch');
    return { resourceName: group.resourceName };
  };
  async function findStaffGroup() {
    const matches = new Map(), pages = new Set();
    let pageToken;
    do {
      const url = new URL('https://people.googleapis.com/v1/contactGroups');
      url.searchParams.set('pageSize', '1000'); url.searchParams.set('groupFields', 'name,groupType');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const response = await api(url.toString());
      if (!response || typeof response !== 'object' || Array.isArray(response)
        || response.contactGroups !== undefined && !Array.isArray(response.contactGroups)
        || response.nextPageToken !== undefined && typeof response.nextPageToken !== 'string') throw new GoogleApiError('google_invalid_contact_response', { retryable: true });
      for (const group of response.contactGroups || []) if (group?.name === 'Staff') {
        const valid = staffGroup(group); matches.set(valid.resourceName, valid);
      }
      pageToken = response.nextPageToken;
      if (pageToken && (pages.has(pageToken) || pages.size >= 49)) throw new GoogleApiError('google_contact_lookup_limit', { retryable: true });
      if (pageToken) pages.add(pageToken);
    } while (pageToken);
    if (matches.size > 1) throw new GoogleApiError('google_staff_group_mismatch');
    return [...matches.values()][0] || null;
  }
  async function ensureStaffGroup(knownResourceName = null) {
    if (knownResourceName !== null) {
      if (!contactGroupResource.test(knownResourceName)) throw new GoogleApiError('google_invalid_contact_group');
      const known = await api(`https://people.googleapis.com/v1/${knownResourceName}?groupFields=name,groupType`, {}, { allowNotFound: true });
      if (known !== undefined) return staffGroup(known);
    }
    const found = await findStaffGroup();
    if (found) return found;
    try {
      return staffGroup(await api('https://people.googleapis.com/v1/contactGroups', {
        method: 'POST', body: JSON.stringify({ contactGroup: { name: 'Staff' }, readGroupFields: 'name,groupType' }),
      }));
    } catch (error) {
      // Google enforces unique group names. A concurrent creator or lost
      // create response is reconciled through a fresh exact-name lookup.
      if (error.status !== 409) throw error;
      const raced = await findStaffGroup();
      if (!raced) throw new GoogleApiError('google_contact_pending', { retryable: true });
      return raced;
    }
  }
  function staffValues(profile, person = null) {
    const oldName = person?.names?.[0] || {};
    // Retain unrelated writable name details. A stale unstructuredName is an
    // alternative full-name representation, so the saved structured name wins.
    const retainedName = Object.fromEntries(staffNameExtras.filter(key => typeof oldName[key] === 'string').map(key => [key, oldName[key]]));
    const names = [{ ...retainedName, givenName: profile.firstName, familyName: profile.lastName }];
    const phoneNumbers = (person?.phoneNumbers || []).filter(phone => phone.type !== staffPhoneType)
      .map(phone => ({ value: phone.value, ...(typeof phone.type === 'string' ? { type: phone.type } : {}) }));
    if (profile.phone && !phoneNumbers.some(phone => phone.value.trim() === profile.phone)) phoneNumbers.push({ value: profile.phone, type: staffPhoneType });
    const urls = (person?.urls || []).filter(url => typeof url.type !== 'string' || !url.type.startsWith(staffUrlPrefix))
      .map(url => ({ value: url.value, ...(typeof url.type === 'string' ? { type: url.type } : {}) }));
    for (const [platform, value] of Object.entries(profile.socialLinks)) if (value && !urls.some(url => url.value === value)) urls.push({ value, type: staffUrlPrefix + platform });
    return { names, phoneNumbers, urls };
  }
  async function saveStaffPerson(person, profile) {
    const values = staffValues(profile, person);
    const strip = (items, fields) => (items || []).map(item => Object.fromEntries(fields.filter(key => typeof item[key] === 'string').map(key => [key, item[key]])));
    const previous = { names: strip(person.names, [...staffNameExtras, 'givenName', 'familyName']),
      phoneNumbers: strip(person.phoneNumbers, ['value', 'type']), urls: strip(person.urls, ['value', 'type']) };
    const fields = Object.keys(values).filter(key => JSON.stringify(values[key]) !== JSON.stringify(previous[key]));
    if (fields.length) {
      const sources = person.metadata?.sources;
      if (!Array.isArray(sources) || !sources.some(source => source?.type === 'CONTACT' && typeof source.id === 'string' && source.id
        && typeof source.etag === 'string' && source.etag)) throw new GoogleApiError('google_missing_contact_etag', { retryable: true });
      const url = new URL(`https://people.googleapis.com/v1/${person.resourceName}:updateContact`);
      url.searchParams.set('updatePersonFields', fields.join(',')); url.searchParams.set('personFields', staffContactFields); url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
      const updated = staffPerson(await api(url.toString(), { method: 'PATCH', body: JSON.stringify({ resourceName: person.resourceName,
        metadata: { sources }, ...Object.fromEntries(fields.map(key => [key, values[key]])) }) }), person.resourceName);
      if (!matchesEmail(updated, profile.email)) throw new GoogleApiError('google_contact_email_mismatch');
    }
    return rememberContact(profile.email, person.resourceName);
  }
  async function resolveStaffContact(value, knownResourceName = null) {
    const profile = normalizeStaffProfile(value);
    if (!profile) throw new GoogleApiError('google_invalid_staff_contact');
    if (knownResourceName !== null && !contactResource.test(knownResourceName)) throw new GoogleApiError('google_invalid_contact_id');
    const known = knownResourceName || recentContacts.get(profile.email)?.resourceName;
    if (known) {
      const result = await api(`https://people.googleapis.com/v1/${known}?personFields=${staffContactFields}&sources=READ_SOURCE_TYPE_CONTACT`, {}, { allowNotFound: true });
      if (result === undefined || result?.metadata?.deleted === true) throw new GoogleApiError('google_contact_pending', { retryable: true });
      const person = staffPerson(result, known);
      if (!matchesEmail(person, profile.email)) throw new GoogleApiError('google_contact_email_mismatch');
      return saveStaffPerson(person, profile);
    }
    const matches = new Map(), pages = new Set();
    let pageToken;
    do {
      const url = new URL('https://people.googleapis.com/v1/people/me/connections');
      url.searchParams.set('personFields', staffContactFields); url.searchParams.set('pageSize', '1000'); url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const result = await api(url.toString());
      if (!result || typeof result !== 'object' || Array.isArray(result) || result.connections !== undefined && !Array.isArray(result.connections)
        || result.nextPageToken !== undefined && typeof result.nextPageToken !== 'string') throw new GoogleApiError('google_invalid_contacts_response', { retryable: true });
      for (const raw of result.connections || []) { const person = staffPerson(raw); if (matchesEmail(person, profile.email)) matches.set(person.resourceName, person); }
      if (matches.size > 1) throw new GoogleApiError('google_multiple_contact_matches', { ambiguous: true });
      pageToken = result.nextPageToken;
      if (pageToken && (pages.has(pageToken) || pages.size >= 49)) throw new GoogleApiError('google_contact_lookup_limit', { retryable: true });
      if (pageToken) pages.add(pageToken);
    } while (pageToken);
    const found = [...matches.values()][0];
    if (found) return saveStaffPerson(found, profile);
    const result = await api(`https://people.googleapis.com/v1/people:createContact?personFields=${staffContactFields}`, {
      method: 'POST', body: JSON.stringify({ ...staffValues(profile), emailAddresses: [{ value: profile.email }] }),
    }, { mail: true });
    try {
      const person = staffPerson(result);
      if (!matchesEmail(person, profile.email)) throw new GoogleApiError('google_contact_email_mismatch');
      return rememberContact(profile.email, person.resourceName, now());
    } catch (error) { error.ambiguous = true; throw error; }
  }
  const serializedContact = operation => {
    const task = contactQueue.then(operation); contactQueue = task.catch(() => {}); return task;
  };

  return {
    ensureStaffGroup(resourceName = null) { return serializedContact(() => ensureStaffGroup(resourceName)); },
    resolveStaffContact(profile, resourceName = null) { return serializedContact(() => resolveStaffContact(profile, resourceName)); },
    labelStaffContact(resourceName, groupResourceName) {
      return serializedContact(async () => {
        if (!contactResource.test(resourceName || '') || !contactGroupResource.test(groupResourceName || '')) throw new GoogleApiError('google_invalid_contact_id');
        const result = await api(`https://people.googleapis.com/v1/${groupResourceName}/members:modify`, { method: 'POST', body: JSON.stringify({ resourceNamesToAdd: [resourceName] }) });
        if (!result || typeof result !== 'object' || Array.isArray(result)
          || Object.keys(result).some(key => !['notFoundResourceNames', 'canNotRemoveLastContactGroupResourceNames'].includes(key))
          || ['notFoundResourceNames', 'canNotRemoveLastContactGroupResourceNames'].some(key => result[key] !== undefined && (!Array.isArray(result[key]) || result[key].length))) {
          throw new GoogleApiError('google_contact_membership_failed', { retryable: true });
        }
        return { resourceName };
      });
    },
    async validateApplicantGroup(resourceName) {
      if (typeof resourceName !== 'string' || !contactGroupResource.test(resourceName)) throw new GoogleApiError('google_invalid_contact_group');
      const group = await api(`https://people.googleapis.com/v1/${resourceName}?groupFields=name,groupType`);
      if (!group || group.resourceName !== resourceName || group.name !== 'Applicant' || group.groupType !== 'USER_CONTACT_GROUP') {
        throw new GoogleApiError('google_applicant_group_mismatch');
      }
      return { resourceName };
    },
    resolveApplicantContact(input, knownResourceName = null) {
      const task = contactQueue.then(() => resolveApplicantContact(input, knownResourceName));
      contactQueue = task.catch(() => {});
      return task;
    },
    labelApplicantContact(resourceName, groupResourceName) {
      const task = contactQueue.then(async () => {
        if (typeof resourceName !== 'string' || !contactResource.test(resourceName)) throw new GoogleApiError('google_invalid_contact_id');
        if (typeof groupResourceName !== 'string' || !contactGroupResource.test(groupResourceName)) throw new GoogleApiError('google_invalid_contact_group');
        const result = await api(`https://people.googleapis.com/v1/${groupResourceName}/members:modify`, {
          method: 'POST', body: JSON.stringify({ resourceNamesToAdd: [resourceName] }),
        });
        if (!result || typeof result !== 'object' || Array.isArray(result)
          || Object.keys(result).some(key => !['notFoundResourceNames', 'canNotRemoveLastContactGroupResourceNames'].includes(key))
          || ['notFoundResourceNames', 'canNotRemoveLastContactGroupResourceNames'].some(key => result[key] !== undefined && (!Array.isArray(result[key]) || result[key].length))) {
          throw new GoogleApiError('google_contact_membership_failed', { retryable: true });
        }
        return { resourceName };
      });
      contactQueue = task.catch(() => {});
      return task;
    },
    async sendRecruitment(notification) {
      return send({ to: notification.to, replyTo: CONTACT_SENDER, subject: notification.subject,
        text: notification.text, reference: notification.notification_id, kind: 'recruitment', createdAt: notification.created_at });
    },
    async notifyStaff(inquiry) {
      if (!Object.hasOwn(categories, inquiry.category)) throw new GoogleApiError('invalid_inquiry_category');
      const text = [
        `Category: ${categories[inquiry.category]}`,
        `Reference number: ${inquiry.reference}`,
        `Full name: ${inquiry.name}`,
        `Email: ${inquiry.email}`,
        `Phone: ${inquiry.phone || 'Not provided'}`,
        ...(inquiry.birthday ? [`Birthday: ${inquiry.birthday.year ? `${String(inquiry.birthday.year).padStart(4, '0')}-` : ''}${String(inquiry.birthday.month).padStart(2, '0')}-${String(inquiry.birthday.day).padStart(2, '0')}${inquiry.birthday.year ? '' : ' (year not provided)'}`] : []),
        `Submitted: ${inquiry.createdAt}`,
        '',
        'Message:',
        inquiry.message,
      ].join('\n');
      return send({
        to: CONTACT_RECIPIENT,
        replyTo: inquiry.email,
        subject: `[Rayan FM] ${categories[inquiry.category]} — ${inquiry.reference}`,
        text,
        reference: inquiry.reference,
        kind: 'staff',
        createdAt: inquiry.createdAt,
      });
    },
    async confirmCustomer(inquiry) {
      return send({
        to: inquiry.email,
        replyTo: CONTACT_RECIPIENT,
        subject: 'We received your message — Rayan FM',
        text: `Thank you for contacting Rayan FM 90.2. We have received your message and will respond within five business days. Your reference number is ${inquiry.reference}.`,
        reference: inquiry.reference,
        kind: 'confirmation',
        createdAt: inquiry.createdAt,
      });
    },
    ensureContact(inquiry, knownResourceName = null) {
      const task = contactQueue.then(() => findOrCreateContact(inquiry, knownResourceName));
      contactQueue = task.catch(() => {});
      return task;
    },
  };
}
