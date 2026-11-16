import { createHash } from 'node:crypto';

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
    })();
    try {
      return await tokenRequest;
    } finally {
      tokenRequest = undefined;
    }
  }

  async function api(url, options = {}, { mail = false } = {}) {
    const request = async () => fetchJson(url, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...options.headers,
        Authorization: `Bearer ${await accessToken()}`,
      },
    }, { mail });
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

  async function findOrCreateContact(inquiry) {
    const email = emailAddress(inquiry.email).toLowerCase();
    if (recentContacts.has(email)) return { resourceName: recentContacts.get(email) };
    let pageToken;
    const pages = new Set();
    do {
      const url = new URL('https://people.googleapis.com/v1/people/me/connections');
      url.searchParams.set('personFields', 'names,emailAddresses');
      url.searchParams.set('pageSize', '1000');
      url.searchParams.set('sources', 'READ_SOURCE_TYPE_CONTACT');
      if (pageToken) url.searchParams.set('pageToken', pageToken);
      const result = await api(url.toString());
      if (result.connections && !Array.isArray(result.connections)) throw new GoogleApiError('google_invalid_contacts_response');
      const match = (result.connections || []).find(person =>
        person.emailAddresses?.some(address => address.value?.toLowerCase() === email));
      if (match?.resourceName) return { resourceName: match.resourceName };
      pageToken = result.nextPageToken;
      if (pageToken && pages.has(pageToken)) throw new GoogleApiError('google_repeated_page_token');
      if (pageToken) pages.add(pageToken);
    } while (pageToken);
    const result = await api('https://people.googleapis.com/v1/people:createContact?personFields=names,emailAddresses,phoneNumbers', {
      method: 'POST',
      body: JSON.stringify({
        names: [{ givenName: inquiry.name }],
        emailAddresses: [{ value: inquiry.email }],
        ...(inquiry.phone ? { phoneNumbers: [{ value: inquiry.phone }] } : {}),
      }),
    });
    if (typeof result.resourceName !== 'string' || !result.resourceName) throw new GoogleApiError('google_missing_contact_id', { retryable: true });
    // Avoid creating duplicates while Google's contact read data propagates.
    // Bound memory. The durable outbox also stores IDs after successful writes.
    recentContacts.set(email, result.resourceName);
    if (recentContacts.size > 5000) recentContacts.delete(recentContacts.keys().next().value);
    return { resourceName: result.resourceName };
  }

  return {
    async notifyStaff(inquiry) {
      if (!Object.hasOwn(categories, inquiry.category)) throw new GoogleApiError('invalid_inquiry_category');
      const text = [
        `Category: ${categories[inquiry.category]}`,
        `Reference number: ${inquiry.reference}`,
        `Full name: ${inquiry.name}`,
        `Email: ${inquiry.email}`,
        `Phone: ${inquiry.phone || 'Not provided'}`,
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
    ensureContact(inquiry) {
      const task = contactQueue.then(() => findOrCreateContact(inquiry));
      contactQueue = task.catch(() => {});
      return task;
    },
  };
}
