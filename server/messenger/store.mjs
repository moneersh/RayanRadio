import { PAGE_ID, TOPICS, WINDOW_MS, NOTICE_VERSION } from './config.mjs';
export const MESSENGER_TOPICS = Object.freeze(
  Object.entries(TOPICS).map(([id, labelAr]) => ({ id, labelAr })),
);
export const MESSENGER_WINDOW_MS = WINDOW_MS;
const topicIds = new Set(MESSENGER_TOPICS.map((topic) => topic.id));
const iso = (value) => (value == null ? null : new Date(value).toISOString());
const json = (value) => JSON.stringify(value);
const ERASURE_RETENTION_MS = 7 * MESSENGER_WINDOW_MS;
const markerGuard = `NOT EXISTS(SELECT 1 FROM messenger_erasure_markers WHERE marker_hmac=? AND erased_at>=? AND expires_at>?)`;
export class MessengerStoreError extends Error {
  constructor(code, status = 400) {
    super(code);
    this.code = code;
    this.status = status;
  }
}
const fail = (code, status) => {
  throw new MessengerStoreError(code, status);
};
function timestamp(value) {
  const parsed = typeof value === 'string' ? Date.parse(value) : value;
  if (!Number.isSafeInteger(parsed) || parsed < 0) fail('messenger_invalid_time');
  return parsed;
}
function identity(pageId, psid) {
  if (pageId !== PAGE_ID || !/^\d{1,64}$/.test(psid || '')) fail('messenger_invalid_contact');
}
function text(value, max, code = 'messenger_invalid_text') {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail(code);
  return value.trim();
}
function campaignInput(input, now) {
  if (!topicIds.has(input.topic)) fail('messenger_invalid_topic');
  const name = text(input.name, 120),
    body = text(input.text, 1800);
  let url = input.url || '';
  if (url) {
    let parsed;
    try {
      parsed = new URL(url);
    } catch {
      fail('messenger_invalid_url');
    }
    if (
      parsed.protocol !== 'https:' ||
      parsed.username ||
      parsed.password ||
      parsed.port ||
      !['rayanfm.net', 'www.rayanfm.net', 'youtu.be', 'youtube.com', 'www.youtube.com'].includes(
        parsed.hostname,
      ) ||
      url.length > 500
    )
      fail('messenger_invalid_url');
    url = parsed.href;
  }
  if (body.length + url.length + (url ? 2 : 0) > 2000) fail('messenger_invalid_text');
  return {
    name,
    topic: input.topic,
    text: body,
    url,
    scheduledAt: input.scheduledAt == null ? now : timestamp(input.scheduledAt),
  };
}
const campaign = (row, counts = {}) =>
  row && {
    id: row.id,
    name: row.name,
    topic: row.topic,
    status: row.status,
    text: row.text,
    url: row.url,
    scheduledAt: iso(row.scheduled_at),
    createdAt: iso(row.created_at),
    revision: row.revision,
    counts: { pending: 0, sent: 0, skipped: 0, failed: 0, reviewRequired: 0, ...counts },
  };

export class MessengerStore {
  constructor(
    db,
    { now = Date.now, idFactory = () => crypto.randomUUID(), pageId, erasureSecret } = {},
  ) {
    if (!db?.prepare || !db?.batch) fail('messenger_storage_not_configured', 503);
    this.db = db;
    this.now = now;
    this.idFactory = idFactory;
    this.pageId = pageId || PAGE_ID;
    this.erasureSecret = erasureSecret;
    if (this.pageId !== PAGE_ID) fail('messenger_page_mismatch', 409);
  }
  statement(sql, ...values) {
    return this.db.prepare(sql).bind(...values);
  }
  async rows(sql, ...values) {
    return (await this.statement(sql, ...values).all()).results || [];
  }
  async erasureMarker(pageId, psid) {
    identity(pageId, psid);
    if (typeof this.erasureSecret !== 'string' || this.erasureSecret.length < 32)
      fail('messenger_erasure_key_not_configured', 503);
    this.erasureKey ||= crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(this.erasureSecret),
      { name: 'HMAC', hash: 'SHA-256' },
      false,
      ['sign'],
    );
    const signature = await crypto.subtle.sign(
      'HMAC',
      await this.erasureKey,
      new TextEncoder().encode(`${pageId}\n${psid}`),
    );
    return Array.from(new Uint8Array(signature), (byte) => byte.toString(16).padStart(2, '0')).join(
      '',
    );
  }
  async audit(actor, action, resourceId = null) {
    await this.statement(
      'INSERT INTO messenger_audit_logs VALUES(?,?,?,?,?)',
      this.idFactory(),
      String(actor || 'system').slice(0, 200),
      action,
      resourceId,
      this.now(),
    ).run();
  }
  contactStatement(pageId, psid, eventAt, erasureMarker) {
    const now = this.now();
    return this.statement(
      `INSERT INTO messenger_contacts(id,page_id,psid,last_interaction_at,created_at,updated_at)
      SELECT ?,?,?,?,?,? WHERE ${markerGuard} ON CONFLICT(page_id,psid) DO UPDATE SET
      last_interaction_at=MAX(last_interaction_at,excluded.last_interaction_at), updated_at=excluded.updated_at`,
      this.idFactory(),
      pageId,
      psid,
      eventAt,
      now,
      now,
      erasureMarker,
      eventAt,
      now,
    );
  }
  async touchContact({ pageId, psid, eventAt }) {
    identity(pageId, psid);
    const at = timestamp(eventAt);
    // Reject future input; received processing time must never manufacture a messaging window.
    if (at > this.now()) fail('messenger_future_event');
    if (at <= this.now() - MESSENGER_WINDOW_MS) return false;
    await this.contactStatement(pageId, psid, at, await this.erasureMarker(pageId, psid)).run();
    return this.getContact(pageId, psid);
  }
  async getContact(pageId, psid) {
    if (typeof pageId === 'object') ({ pageId, psid } = pageId);
    const row = await this.statement(
      `SELECT c.*,COALESCE((SELECT group_concat(topic) FROM messenger_contact_topics t WHERE t.page_id=c.page_id AND t.psid=c.psid),'') AS topics_csv FROM messenger_contacts c WHERE page_id=? AND psid=?`,
      pageId,
      psid,
    ).first();
    if (!row) return null;
    return {
      id: row.id,
      displayName: null,
      pageId,
      psid,
      status: row.status,
      topics: row.topics_csv ? row.topics_csv.split(',').sort() : [],
      lastInteractionAt: iso(row.last_interaction_at),
      confirmedAt: iso(row.confirmed_at),
      optedOutAt: iso(row.opted_out_at),
      revision: row.revision,
    };
  }
  async listContacts({ limit = 100, offset = 0 } = {}) {
    const rows = await this.rows(
      `SELECT c.*,COALESCE((SELECT group_concat(topic) FROM messenger_contact_topics t WHERE t.page_id=c.page_id AND t.psid=c.psid),'') AS topics_csv FROM messenger_contacts c WHERE page_id=? ORDER BY updated_at DESC,id LIMIT ? OFFSET ?`,
      this.pageId,
      Math.min(200, Math.max(1, Number(limit) || 100)),
      Math.max(0, Number(offset) || 0),
    );
    return rows.map((row) => ({
      id: row.id,
      displayName: null,
      status: row.status,
      topics: row.topics_csv ? row.topics_csv.split(',').sort() : [],
      lastInteractionAt: iso(row.last_interaction_at),
      confirmedAt: iso(row.confirmed_at),
      optedOutAt: iso(row.opted_out_at),
      revision: row.revision,
    }));
  }
  async confirmTopic({
    pageId,
    psid,
    topic,
    noticeVersion = NOTICE_VERSION,
    source = 'messenger',
    eventAt,
    eventId,
  }) {
    identity(pageId, psid);
    if (!topicIds.has(topic)) fail('messenger_invalid_topic');
    const at = timestamp(eventAt),
      now = this.now();
    if (at > now || at <= now - MESSENGER_WINDOW_MS) return false;
    const erasureMarker = await this.erasureMarker(pageId, psid);
    const eventKey = eventId ? `confirm:${eventId}:${topic}` : this.idFactory();
    await this.db.batch([
      this.contactStatement(pageId, psid, at, erasureMarker),
      this.statement(
        `UPDATE messenger_contacts SET status='subscribed',confirmed_at=MAX(COALESCE(confirmed_at,0),?),status_changed_at=?,revision=revision+1,updated_at=?
        WHERE page_id=? AND psid=? AND (opted_out_at IS NULL OR opted_out_at<?) AND status_changed_at<=? AND ${markerGuard}`,
        at,
        at,
        now,
        pageId,
        psid,
        at,
        at,
        erasureMarker,
        at,
        now,
      ),
      this.statement(
        `INSERT INTO messenger_contact_topics(page_id,psid,topic,confirmed_at,notice_version,source)
        SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM messenger_contacts WHERE page_id=? AND psid=? AND status='subscribed' AND (opted_out_at IS NULL OR opted_out_at<?) AND status_changed_at=?)
        AND NOT EXISTS(SELECT 1 FROM messenger_consent_events WHERE page_id=? AND psid=? AND topic=? AND (occurred_at>? OR (action='remove' AND occurred_at>=?)))
        ON CONFLICT(page_id,psid,topic) DO UPDATE SET confirmed_at=MAX(confirmed_at,excluded.confirmed_at),notice_version=excluded.notice_version,source=excluded.source`,
        pageId,
        psid,
        topic,
        at,
        text(noticeVersion, 120),
        text(source, 120),
        pageId,
        psid,
        at,
        at,
        pageId,
        psid,
        topic,
        at,
        at,
      ),
      this.statement(
        `INSERT OR IGNORE INTO messenger_consent_events(id,page_id,psid,action,topic,notice_version,source,occurred_at)
        SELECT ?,?,?,'confirm',?,?,?,? WHERE EXISTS(SELECT 1 FROM messenger_contact_topics WHERE page_id=? AND psid=? AND topic=? AND confirmed_at=?)`,
        eventKey,
        pageId,
        psid,
        topic,
        noticeVersion,
        source,
        at,
        pageId,
        psid,
        topic,
        at,
      ),
    ]);
    const contact = await this.getContact(pageId, psid);
    return contact?.status === 'subscribed' &&
      contact.topics.includes(topic) &&
      Date.parse(contact.confirmedAt) === at
      ? contact
      : false;
  }
  unsubscribeStatements({ pageId, psid, eventAt, eventId, source = 'messenger' }, erasureMarker) {
    const now = this.now(),
      at = timestamp(eventAt);
    return [
      this.statement(
        `UPDATE messenger_contacts SET status='unsubscribed',opted_out_at=MAX(COALESCE(opted_out_at,0),?),status_changed_at=?,revision=revision+1,updated_at=? WHERE page_id=? AND psid=? AND status_changed_at<=? AND ${markerGuard}`,
        at,
        at,
        now,
        pageId,
        psid,
        at,
        erasureMarker,
        at,
        now,
      ),
      this.statement(
        "DELETE FROM messenger_contact_topics WHERE page_id=? AND psid=? AND EXISTS(SELECT 1 FROM messenger_contacts WHERE page_id=? AND psid=? AND status='unsubscribed' AND status_changed_at=?)",
        pageId,
        psid,
        pageId,
        psid,
        at,
      ),
      this.statement(
        `UPDATE messenger_outbox SET status='skipped',last_code='contact_unsubscribed',lease_token=NULL,lease_until=NULL
        WHERE page_id=? AND psid=? AND status IN ('pending','retry') AND reason!='optout_ack' AND EXISTS(SELECT 1 FROM messenger_contacts WHERE page_id=? AND psid=? AND status='unsubscribed' AND status_changed_at=?)`,
        pageId,
        psid,
        pageId,
        psid,
        at,
      ),
      this.statement(
        `INSERT OR IGNORE INTO messenger_consent_events(id,page_id,psid,action,notice_version,source,occurred_at) SELECT ?,?,?,'unsubscribe',?,?,? WHERE EXISTS(SELECT 1 FROM messenger_contacts WHERE page_id=? AND psid=?) AND ${markerGuard}`,
        eventId ? `unsubscribe:${eventId}` : this.idFactory(),
        pageId,
        psid,
        NOTICE_VERSION,
        source,
        at,
        pageId,
        psid,
        erasureMarker,
        at,
        now,
      ),
    ];
  }
  async unsubscribeContact(input) {
    identity(input.pageId, input.psid);
    if (timestamp(input.eventAt) > this.now()) return false;
    const erasureMarker = await this.erasureMarker(input.pageId, input.psid);
    const existing = await this.getContact(input.pageId, input.psid);
    if (!existing && timestamp(input.eventAt) <= this.now() - MESSENGER_WINDOW_MS) return false;
    await this.db.batch([
      this.contactStatement(
        input.pageId,
        input.psid,
        Math.min(timestamp(input.eventAt), this.now()),
        erasureMarker,
      ),
      ...this.unsubscribeStatements(input, erasureMarker),
    ]);
    return this.getContact(input.pageId, input.psid);
  }
  async subscribeContact({ pageId, psid, eventAt, eventId, source = 'messenger' }) {
    identity(pageId, psid);
    const at = timestamp(eventAt),
      now = this.now();
    if (at > now || at <= now - MESSENGER_WINDOW_MS) return false;
    const erasureMarker = await this.erasureMarker(pageId, psid);
    await this.db.batch([
      this.contactStatement(pageId, psid, at, erasureMarker),
      this.statement(
        `UPDATE messenger_contacts SET status='subscribed',status_changed_at=?,revision=revision+1,updated_at=? WHERE page_id=? AND psid=? AND (opted_out_at IS NULL OR opted_out_at<?) AND status_changed_at<=? AND ${markerGuard}`,
        at,
        now,
        pageId,
        psid,
        at,
        at,
        erasureMarker,
        at,
        now,
      ),
      this.statement(
        `INSERT OR IGNORE INTO messenger_consent_events(id,page_id,psid,action,notice_version,source,occurred_at) SELECT ?,?,?,'subscribe',?,?,? WHERE EXISTS(SELECT 1 FROM messenger_contacts WHERE page_id=? AND psid=?) AND ${markerGuard}`,
        eventId ? `subscribe:${eventId}` : this.idFactory(),
        pageId,
        psid,
        NOTICE_VERSION,
        source,
        at,
        pageId,
        psid,
        erasureMarker,
        at,
        now,
      ),
    ]);
    const contact = await this.getContact(pageId, psid);
    return contact?.status === 'subscribed' ? contact : false;
  }
  async removeTopic({
    pageId,
    psid,
    topic,
    eventAt,
    noticeVersion = NOTICE_VERSION,
    source = 'messenger',
    eventId,
  }) {
    identity(pageId, psid);
    if (!topicIds.has(topic)) fail('messenger_invalid_topic');
    const at = timestamp(eventAt);
    if (at > this.now() || at <= this.now() - MESSENGER_WINDOW_MS) return false;
    const erasureMarker = await this.erasureMarker(pageId, psid);
    const contact = await this.getContact(pageId, psid);
    if (
      !contact ||
      contact.status === 'unsubscribed' ||
      (contact.optedOutAt && at <= Date.parse(contact.optedOutAt))
    )
      return false;
    const eventKey = eventId ? `remove:${eventId}:${topic}` : this.idFactory();
    await this.db.batch([
      this.statement(
        `INSERT OR IGNORE INTO messenger_consent_events(id,page_id,psid,action,topic,notice_version,source,occurred_at)
        SELECT ?,?,?,'remove',?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM messenger_consent_events WHERE page_id=? AND psid=? AND topic=? AND occurred_at>?) AND ${markerGuard} AND EXISTS(SELECT 1 FROM messenger_contacts WHERE page_id=? AND psid=?)`,
        eventKey,
        pageId,
        psid,
        topic,
        noticeVersion,
        source,
        at,
        pageId,
        psid,
        topic,
        at,
        erasureMarker,
        at,
        this.now(),
        pageId,
        psid,
      ),
      this.statement(
        'DELETE FROM messenger_contact_topics WHERE page_id=? AND psid=? AND topic=? AND confirmed_at<=? AND EXISTS(SELECT 1 FROM messenger_consent_events WHERE id=?)',
        pageId,
        psid,
        topic,
        at,
        eventKey,
      ),
      this.statement(
        "UPDATE messenger_outbox SET status='skipped',last_code='topic_removed' WHERE page_id=? AND psid=? AND topic=? AND status IN ('pending','retry') AND EXISTS(SELECT 1 FROM messenger_consent_events WHERE id=?)",
        pageId,
        psid,
        topic,
        eventKey,
      ),
    ]);
    const recorded = await this.statement(
      'SELECT id FROM messenger_consent_events WHERE id=?',
      eventKey,
    ).first();
    return recorded ? this.getContact(pageId, psid) : false;
  }
  async deleteContact(id, actor) {
    const row = await this.statement(
      'SELECT page_id,psid FROM messenger_contacts WHERE id=? AND page_id=?',
      id,
      this.pageId,
    ).first();
    if (!row) fail('messenger_contact_not_found', 404);
    const erasureMarker = await this.erasureMarker(row.page_id, row.psid),
      erasedAt = this.now();
    await this.db.batch([
      this.statement(
        `INSERT INTO messenger_erasure_markers(marker_hmac,erased_at,expires_at) VALUES(?,?,?) ON CONFLICT(marker_hmac) DO UPDATE SET erased_at=MAX(erased_at,excluded.erased_at),expires_at=MAX(expires_at,excluded.expires_at)`,
        erasureMarker,
        erasedAt,
        erasedAt + ERASURE_RETENTION_MS,
      ),
      this.statement('DELETE FROM messenger_contacts WHERE id=? AND page_id=?', id, this.pageId),
      this.statement(
        'INSERT INTO messenger_audit_logs VALUES(?,?,?,?,?)',
        this.idFactory(),
        String(actor || 'system').slice(0, 200),
        'contact_deleted',
        null,
        this.now(),
      ),
    ]);
    return { deleted: true };
  }
  async createInboxEvent(input) {
    const result = await this.createInboxEvents([input]);
    return { created: result.createdIds.includes(input.id) };
  }
  async createInboxEvents(inputs) {
    if (!Array.isArray(inputs) || inputs.length > 100) fail('messenger_invalid_events');
    if (!inputs.length) return { createdIds: [] };
    const now = this.now(),
      intakeToken = this.idFactory();
    const seen = new Set(),
      events = [];
    for (const input of inputs) {
      const { id, pageId, psid, kind } = input;
      identity(pageId, psid);
      const at = timestamp(input.eventAt);
      if (
        !id ||
        id.length > 200 ||
        !['message', 'postback', 'quick_reply'].includes(kind) ||
        at > now
      )
        fail('messenger_invalid_event');
      const controls = json({ text: input.text || '', payload: input.payload || '' });
      if (controls.length > 2500) fail('messenger_invalid_event');
      if (seen.has(id)) continue;
      seen.add(id);
      events.push({
        id,
        pageId,
        psid,
        eventAt: at,
        kind,
        controls,
        unsubscribe: input.unsubscribe ? 1 : 0,
        contactId: this.idFactory(),
      });
    }
    await Promise.all(
      events.map(async (event) => {
        event.erasureMarker = await this.erasureMarker(event.pageId, event.psid);
      }),
    );
    const data = json(events);
    const fresh = `SELECT value FROM json_each(?) j
      WHERE NOT EXISTS(SELECT 1 FROM messenger_webhook_events e WHERE e.id=json_extract(j.value,'$.id'))
      AND NOT EXISTS(SELECT 1 FROM messenger_erasure_markers m WHERE m.marker_hmac=json_extract(j.value,'$.erasureMarker') AND m.erased_at>=json_extract(j.value,'$.eventAt') AND m.expires_at>?)
      AND (json_extract(j.value,'$.eventAt')>? OR (json_extract(j.value,'$.unsubscribe')=1 AND EXISTS(SELECT 1 FROM messenger_contacts c WHERE c.page_id=json_extract(j.value,'$.pageId') AND c.psid=json_extract(j.value,'$.psid'))))`;
    const accepted = `SELECT page_id,psid,MAX(event_at) AS stopped_at FROM messenger_webhook_events WHERE intake_token=? AND unsubscribe=1 GROUP BY page_id,psid`;
    const operations = [
      this.statement(
        `INSERT INTO messenger_contacts(id,page_id,psid,last_interaction_at,created_at,updated_at)
        SELECT MIN(json_extract(value,'$.contactId')),json_extract(value,'$.pageId'),json_extract(value,'$.psid'),MAX(json_extract(value,'$.eventAt')),?,? FROM (${fresh}) GROUP BY json_extract(value,'$.pageId'),json_extract(value,'$.psid')
        ON CONFLICT(page_id,psid) DO UPDATE SET last_interaction_at=MAX(last_interaction_at,excluded.last_interaction_at),updated_at=excluded.updated_at`,
        now,
        now,
        data,
        now,
        now - MESSENGER_WINDOW_MS,
      ),
      this.statement(
        `INSERT OR IGNORE INTO messenger_webhook_events(id,page_id,psid,event_at,kind,command_json,created_at,intake_token,unsubscribe)
        SELECT json_extract(value,'$.id'),json_extract(value,'$.pageId'),json_extract(value,'$.psid'),json_extract(value,'$.eventAt'),json_extract(value,'$.kind'),json_extract(value,'$.controls'),?,?,json_extract(value,'$.unsubscribe') FROM (${fresh})`,
        now,
        intakeToken,
        data,
        now,
        now - MESSENGER_WINDOW_MS,
      ),
      this.statement(
        `UPDATE messenger_contacts AS c SET status='unsubscribed',opted_out_at=MAX(COALESCE(opted_out_at,0),(SELECT stopped_at FROM (${accepted}) s WHERE s.page_id=c.page_id AND s.psid=c.psid)),status_changed_at=(SELECT stopped_at FROM (${accepted}) s WHERE s.page_id=c.page_id AND s.psid=c.psid),revision=revision+1,updated_at=?
        WHERE EXISTS(SELECT 1 FROM (${accepted}) s WHERE s.page_id=c.page_id AND s.psid=c.psid AND s.stopped_at>=c.status_changed_at)`,
        intakeToken,
        intakeToken,
        now,
        intakeToken,
      ),
      this.statement(
        `DELETE FROM messenger_contact_topics AS t WHERE EXISTS(SELECT 1 FROM messenger_contacts c JOIN (${accepted}) s ON s.page_id=c.page_id AND s.psid=c.psid WHERE c.page_id=t.page_id AND c.psid=t.psid AND c.status='unsubscribed' AND c.status_changed_at=s.stopped_at)`,
        intakeToken,
      ),
      this.statement(
        `UPDATE messenger_outbox AS o SET status='skipped',last_code='contact_unsubscribed' WHERE status IN ('pending','retry') AND reason!='optout_ack' AND EXISTS(SELECT 1 FROM messenger_contacts c JOIN (${accepted}) s ON s.page_id=c.page_id AND s.psid=c.psid WHERE c.page_id=o.page_id AND c.psid=o.psid AND c.status='unsubscribed' AND c.status_changed_at=s.stopped_at)`,
        intakeToken,
      ),
      this.statement(
        `INSERT OR IGNORE INTO messenger_consent_events(id,page_id,psid,action,notice_version,source,occurred_at) SELECT 'unsubscribe:'||id,page_id,psid,'unsubscribe',?,'messenger',event_at FROM messenger_webhook_events WHERE intake_token=? AND unsubscribe=1`,
        NOTICE_VERSION,
        intakeToken,
      ),
      this.statement(
        'SELECT id FROM messenger_webhook_events WHERE intake_token=? ORDER BY event_at,id',
        intakeToken,
      ),
    ];
    const result = await this.db.batch(operations);
    return { createdIds: (result.at(-1)?.results || []).map((row) => row.id) };
  }
  async claimInboxEvent(id) {
    const now = this.now();
    const row = await this.statement(
      `UPDATE messenger_webhook_events SET status='processing',lease_until=?,attempt_count=attempt_count+1 WHERE id=? AND attempt_count<3 AND (status='pending' OR (status='processing' AND lease_until<?)) RETURNING *`,
      now + 60000,
      id,
      now,
    ).first();
    return row
      ? {
          id: row.id,
          pageId: row.page_id,
          psid: row.psid,
          eventAt: row.event_at,
          kind: row.kind,
          ...JSON.parse(row.command_json),
        }
      : null;
  }
  async completeInboxEvent(id) {
    await this.statement(
      "UPDATE messenger_webhook_events SET status='processed',command_json='{}',processed_at=?,lease_until=NULL,error_code=NULL WHERE id=?",
      this.now(),
      id,
    ).run();
  }
  async failInboxEvent(id, code = 'processing_failed') {
    await this.statement(
      "UPDATE messenger_webhook_events SET status='failed',command_json='{}',processed_at=?,lease_until=NULL,error_code=? WHERE id=?",
      this.now(),
      String(code).slice(0, 80),
      id,
    ).run();
  }
  async pendingInboxIds(limit = 20) {
    return (
      await this.rows(
        "SELECT id FROM messenger_webhook_events WHERE attempt_count<3 AND (status='pending' OR (status='processing' AND lease_until<?)) ORDER BY created_at LIMIT ?",
        this.now(),
        Math.min(100, limit),
      )
    ).map((row) => row.id);
  }
  async dueInboxIds(limit = 5) {
    return this.pendingInboxIds(limit);
  }

  async enqueueResponse({
    id = this.idFactory(),
    dedupeKey,
    pageId,
    psid,
    message,
    reason = 'reply',
    eventAt,
  }) {
    identity(pageId, psid);
    const at = timestamp(eventAt),
      now = this.now();
    const erasureMarker = await this.erasureMarker(pageId, psid);
    if (reason === 'response') reason = 'reply';
    if (!dedupeKey || dedupeKey.length > 300 || !['reply', 'optout_ack'].includes(reason))
      fail('messenger_invalid_message');
    const serialized = json(message);
    if (!message || serialized.length > 15000) fail('messenger_invalid_message');
    await this.statement(
      `INSERT OR IGNORE INTO messenger_outbox(id,dedupe_key,page_id,psid,kind,reason,message_json,event_at,expires_at,next_attempt_at,created_at)
      SELECT ?,?,?,?,'response',?,?,?,?,?,? WHERE ${markerGuard} AND EXISTS(SELECT 1 FROM messenger_contacts WHERE page_id=? AND psid=?)`,
      id,
      dedupeKey,
      pageId,
      psid,
      reason,
      serialized,
      at,
      at + MESSENGER_WINDOW_MS,
      now,
      now,
      erasureMarker,
      at,
      now,
      pageId,
      psid,
    ).run();
    return this.statement(
      'SELECT id,status FROM messenger_outbox WHERE dedupe_key=?',
      dedupeKey,
    ).first();
  }
  async draftCampaign(input, actor) {
    const now = this.now(),
      values = campaignInput(input, now),
      id = this.idFactory();
    await this.db.batch([
      this.statement(
        `INSERT INTO messenger_campaigns(id,page_id,name,topic,text,url,scheduled_at,created_at,updated_at,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)`,
        id,
        this.pageId,
        values.name,
        values.topic,
        values.text,
        values.url,
        values.scheduledAt,
        now,
        now,
        actor,
      ),
      this.statement(
        'INSERT INTO messenger_audit_logs VALUES(?,?,?,?,?)',
        this.idFactory(),
        actor,
        'campaign_created',
        id,
        now,
      ),
    ]);
    return this.getCampaign(id);
  }
  async getCampaign(id) {
    const row = await this.statement(
      'SELECT * FROM messenger_campaigns WHERE id=? AND page_id=?',
      id,
      this.pageId,
    ).first();
    if (!row) return null;
    const groups = await this.rows(
      'SELECT status,COUNT(*) AS n FROM messenger_outbox WHERE campaign_id=? GROUP BY status',
      id,
    );
    const counts = { pending: 0, sent: 0, skipped: 0, failed: 0, reviewRequired: 0 };
    for (const group of groups) {
      const key = ['pending', 'retry', 'sending'].includes(group.status)
        ? 'pending'
        : group.status === 'review_required'
          ? 'reviewRequired'
          : group.status;
      counts[key] = (counts[key] || 0) + group.n;
    }
    return campaign(row, counts);
  }
  async listCampaigns() {
    const rows = await this.rows(
      `SELECT c.*,SUM(CASE WHEN o.status IN ('pending','retry','sending') THEN 1 ELSE 0 END) AS pending_count,
      SUM(CASE WHEN o.status='sent' THEN 1 ELSE 0 END) AS sent_count,SUM(CASE WHEN o.status='skipped' THEN 1 ELSE 0 END) AS skipped_count,
      SUM(CASE WHEN o.status='failed' THEN 1 ELSE 0 END) AS failed_count,SUM(CASE WHEN o.status='review_required' THEN 1 ELSE 0 END) AS review_count
      FROM messenger_campaigns c LEFT JOIN messenger_outbox o ON o.campaign_id=c.id WHERE c.page_id=? GROUP BY c.id ORDER BY c.created_at DESC,c.id LIMIT 100`,
      this.pageId,
    );
    return rows.map((row) =>
      campaign(row, {
        pending: Number(row.pending_count || 0),
        sent: Number(row.sent_count || 0),
        skipped: Number(row.skipped_count || 0),
        failed: Number(row.failed_count || 0),
        reviewRequired: Number(row.review_count || 0),
      }),
    );
  }
  async previewCampaign(id) {
    const row = await this.statement(
      'SELECT * FROM messenger_campaigns WHERE id=? AND page_id=?',
      id,
      this.pageId,
    ).first();
    if (!row) fail('messenger_campaign_not_found', 404);
    const at = Math.max(this.now(), row.scheduled_at);
    const counts = await this.statement(
      `SELECT COUNT(*) AS selected,
      SUM(CASE WHEN c.status='subscribed' AND c.last_interaction_at>? THEN 1 ELSE 0 END) AS eligible
      FROM messenger_contact_topics t JOIN messenger_contacts c ON c.page_id=t.page_id AND c.psid=t.psid WHERE t.page_id=? AND t.topic=?`,
      at - MESSENGER_WINDOW_MS,
      this.pageId,
      row.topic,
    ).first();
    return {
      campaign: await this.getCampaign(id),
      eligible: Number(counts.eligible || 0),
      excluded: Number(counts.selected || 0) - Number(counts.eligible || 0),
      message: { text: row.text + (row.url ? '\n\n' + row.url : '') },
      evaluatedAt: iso(this.now()),
      eligibilityAt: iso(at),
      requiresSendTimeRecheck: true,
    };
  }
  async approveCampaign(id, { expectedRevision }, actor) {
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1)
      fail('messenger_revision_required');
    const now = this.now();
    const row = await this.statement(
      `UPDATE messenger_campaigns SET status='scheduled',revision=revision+1,approved_at=?,approved_by=?,updated_at=? WHERE id=? AND page_id=? AND status='draft' AND revision=? RETURNING id`,
      now,
      actor,
      now,
      id,
      this.pageId,
      expectedRevision,
    ).first();
    if (!row) fail('messenger_revision_conflict', 409);
    await this.audit(actor, 'campaign_approved', id);
    return this.getCampaign(id);
  }
  async updateCampaignStatus(id, action, actor) {
    const current = await this.getCampaign(id);
    if (!current) fail('messenger_campaign_not_found', 404);
    const target =
      action === 'pause'
        ? 'paused'
        : action === 'resume'
          ? 'scheduled'
          : action === 'cancel'
            ? 'cancelled'
            : null;
    const allowed =
      action === 'pause'
        ? ['scheduled', 'running']
        : action === 'resume'
          ? ['paused']
          : action === 'cancel'
            ? ['draft', 'scheduled', 'running', 'paused']
            : [];
    if (!target || !allowed.includes(current.status)) fail('messenger_invalid_transition', 409);
    const now = this.now();
    const operations = [
      this.statement(
        `UPDATE messenger_campaigns SET status=?,revision=revision+1,updated_at=? WHERE id=? AND page_id=? AND revision=?`,
        target,
        now,
        id,
        this.pageId,
        current.revision,
      ),
      this.statement(
        'INSERT INTO messenger_audit_logs VALUES(?,?,?,?,?)',
        this.idFactory(),
        actor,
        `campaign_${action}`,
        id,
        now,
      ),
    ];
    if (action === 'cancel')
      operations.push(
        this.statement(
          "UPDATE messenger_outbox SET status='skipped',last_code='campaign_cancelled' WHERE campaign_id=? AND status IN ('pending','retry')",
          id,
        ),
      );
    await this.db.batch(operations);
    return this.getCampaign(id);
  }
  async prepareDueCampaigns({ limit = 1, batchSize = 20 } = {}) {
    const now = this.now(),
      size = Math.min(20, Math.max(1, Number(batchSize) || 20));
    const campaigns = await this.rows(
      "SELECT * FROM messenger_campaigns WHERE page_id=? AND status IN ('scheduled','running') AND scheduled_at<=? AND (audience_prepared=0 OR status='scheduled') ORDER BY scheduled_at,id LIMIT ?",
      this.pageId,
      now,
      Math.min(3, limit),
    );
    for (const row of campaigns) {
      // One bounded fanout chunk per recovery cycle; only queue consumers contact Meta.
      if (!row.audience_prepared) {
        const audience = await this.rows(
          `SELECT c.page_id,c.psid,c.last_interaction_at FROM messenger_contacts c JOIN messenger_contact_topics t ON t.page_id=c.page_id AND t.psid=c.psid WHERE c.page_id=? AND c.status='subscribed' AND c.last_interaction_at>? AND t.topic=? AND NOT EXISTS(SELECT 1 FROM messenger_campaign_recipients r WHERE r.campaign_id=? AND r.page_id=c.page_id AND r.psid=c.psid) ORDER BY c.id LIMIT ?`,
          this.pageId,
          now - MESSENGER_WINDOW_MS,
          row.topic,
          row.id,
          size,
        );
        const recipients = json(
          audience.map((recipient) => ({
            id: this.idFactory(),
            dedupeKey: `campaign:${row.id}:${recipient.psid}`,
            pageId: recipient.page_id,
            psid: recipient.psid,
            eventAt: recipient.last_interaction_at,
            expiresAt: recipient.last_interaction_at + MESSENGER_WINDOW_MS,
          })),
        );
        const message = json({ text: row.text + (row.url ? '\n\n' + row.url : '') });
        await this.db.batch([
          this.statement(
            `INSERT OR IGNORE INTO messenger_outbox(id,dedupe_key,page_id,psid,kind,reason,message_json,campaign_id,topic,event_at,expires_at,next_attempt_at,created_at)
            SELECT json_extract(value,'$.id'),json_extract(value,'$.dedupeKey'),json_extract(value,'$.pageId'),json_extract(value,'$.psid'),'campaign','campaign',?,?,?,json_extract(value,'$.eventAt'),json_extract(value,'$.expiresAt'),?,? FROM json_each(?) WHERE EXISTS(SELECT 1 FROM messenger_campaigns WHERE id=? AND status IN ('scheduled','running'))`,
            message,
            row.id,
            row.topic,
            now,
            now,
            recipients,
            row.id,
          ),
          this.statement(
            `INSERT OR IGNORE INTO messenger_campaign_recipients(campaign_id,page_id,psid,outbox_id) SELECT ?,json_extract(value,'$.pageId'),json_extract(value,'$.psid'),(SELECT id FROM messenger_outbox WHERE dedupe_key=json_extract(value,'$.dedupeKey')) FROM json_each(?) WHERE EXISTS(SELECT 1 FROM messenger_outbox WHERE dedupe_key=json_extract(value,'$.dedupeKey'))`,
            row.id,
            recipients,
          ),
          this.statement(
            "UPDATE messenger_campaigns SET audience_prepared=?,status='running',updated_at=? WHERE id=? AND status IN ('scheduled','running')",
            audience.length < size ? 1 : 0,
            now,
            row.id,
          ),
        ]);
      } else
        await this.statement(
          "UPDATE messenger_campaigns SET status='running',updated_at=? WHERE id=? AND status='scheduled'",
          now,
          row.id,
        ).run();
      await this.refreshCampaignCompletion(row.id);
    }
    return campaigns.length;
  }
  async pendingOutboxIds(limit = 20) {
    return (
      await this.rows(
        `SELECT o.id FROM messenger_outbox o LEFT JOIN messenger_campaigns c ON c.id=o.campaign_id WHERE o.status IN ('pending','retry') AND o.next_attempt_at<=? AND (o.kind='response' OR c.status='running') ORDER BY CASE o.kind WHEN 'response' THEN 0 ELSE 1 END,o.created_at LIMIT ?`,
        this.now(),
        Math.min(100, limit),
      )
    ).map((row) => row.id);
  }
  async dueOutboxIds(limit = 5) {
    return this.pendingOutboxIds(limit);
  }
  async claimOutbox(id) {
    const now = this.now(),
      token = this.idFactory();
    const row = await this.statement(
      `UPDATE messenger_outbox SET status='sending',lease_token=?,lease_until=? WHERE id=? AND status IN ('pending','retry') AND next_attempt_at<=? RETURNING *`,
      token,
      now + 60000,
      id,
      now,
    ).first();
    return row ? { ...row, message: JSON.parse(row.message_json) } : null;
  }
  async startSendAttempt(row) {
    const result = await this.statement(
      "UPDATE messenger_outbox SET attempt_count=attempt_count+1 WHERE id=? AND status='sending' AND lease_token=? AND attempt_count<3 RETURNING attempt_count",
      row.id,
      row.lease_token,
    ).first();
    return result?.attempt_count || 0;
  }
  async sendEligibility(row) {
    const erasureMarker = await this.erasureMarker(row.page_id, row.psid);
    const current = await this.statement(
      `SELECT o.status,o.lease_token,o.expires_at,o.event_at,o.kind,o.reason,o.topic,c.status AS contact_status,c.last_interaction_at,c.opted_out_at,
      k.status AS campaign_status,t.topic AS confirmed_topic,m.erased_at,m.expires_at AS marker_expires_at FROM messenger_outbox o
      JOIN messenger_contacts c ON c.page_id=o.page_id AND c.psid=o.psid
      LEFT JOIN messenger_campaigns k ON k.id=o.campaign_id
      LEFT JOIN messenger_contact_topics t ON t.page_id=o.page_id AND t.psid=o.psid AND t.topic=o.topic
      LEFT JOIN messenger_erasure_markers m ON m.marker_hmac=? WHERE o.id=?`,
      erasureMarker,
      row.id,
    ).first();
    if (!current || current.status !== 'sending' || current.lease_token !== row.lease_token)
      return { eligible: false, code: 'job_changed' };
    const now = this.now();
    if (current.erased_at >= current.event_at && current.marker_expires_at > now)
      return { eligible: false, code: 'erased_interaction' };
    if (
      current.expires_at <= now ||
      current.last_interaction_at <= now - MESSENGER_WINDOW_MS ||
      current.event_at > now
    )
      return { eligible: false, code: 'window_closed' };
    if (
      current.kind === 'response' &&
      current.reason === 'optout_ack' &&
      current.event_at !== current.opted_out_at
    )
      return { eligible: false, code: 'stale_optout_ack' };
    if (
      current.reason !== 'optout_ack' &&
      current.opted_out_at != null &&
      current.event_at <= current.opted_out_at
    )
      return { eligible: false, code: 'superseded_by_optout' };
    if (
      current.contact_status !== 'subscribed' &&
      !(current.kind === 'response' && current.reason === 'optout_ack')
    )
      return { eligible: false, code: 'contact_unsubscribed' };
    if (current.kind === 'campaign') {
      if (['paused', 'scheduled'].includes(current.campaign_status))
        return { eligible: false, code: 'campaign_paused', defer: true };
      if (current.campaign_status !== 'running')
        return { eligible: false, code: 'campaign_inactive' };
      if (!current.confirmed_topic) return { eligible: false, code: 'topic_removed' };
    }
    return { eligible: true };
  }
  async reserveDailyBudget(limit) {
    const now = this.now(),
      day = new Date(now).toISOString().slice(0, 10);
    await this.statement(
      'INSERT OR IGNORE INTO messenger_daily_budget(day,reserved) VALUES(?,0)',
      day,
    ).run();
    const row = await this.statement(
      'UPDATE messenger_daily_budget SET reserved=reserved+1 WHERE day=? AND reserved<? RETURNING reserved',
      day,
      limit,
    ).first();
    return Boolean(row);
  }
  async finishOutbox(row, status, code, { providerMessageId = null, nextAttemptAt = null } = {}) {
    const now = this.now();
    await this.db.batch([
      this.statement(
        `UPDATE messenger_outbox SET status=?,last_code=?,provider_message_id=?,sent_at=?,next_attempt_at=COALESCE(?,next_attempt_at),lease_token=NULL,lease_until=NULL WHERE id=? AND status='sending' AND lease_token=?`,
        status,
        code,
        providerMessageId,
        status === 'sent' ? now : null,
        nextAttemptAt,
        row.id,
        row.lease_token,
      ),
      this.statement(
        'INSERT INTO messenger_delivery_logs(id,outbox_id,outcome,code,created_at) SELECT ?,?,?,?,? WHERE EXISTS(SELECT 1 FROM messenger_outbox WHERE id=?)',
        this.idFactory(),
        row.id,
        status,
        String(code).slice(0, 80),
        now,
        row.id,
      ),
    ]);
    if (row.campaign_id) await this.refreshCampaignCompletion(row.campaign_id);
  }
  async refreshCampaignCompletion(id) {
    await this.statement(
      `UPDATE messenger_campaigns SET status='completed',updated_at=? WHERE id=? AND status='running' AND audience_prepared=1 AND NOT EXISTS(SELECT 1 FROM messenger_outbox WHERE campaign_id=? AND status IN ('pending','retry','sending'))`,
      this.now(),
      id,
      id,
    ).run();
  }
  async recoverStaleLeases() {
    await this.statement(
      "UPDATE messenger_webhook_events SET status='failed',command_json='{}',error_code='attempt_limit',processed_at=?,lease_until=NULL WHERE status='processing' AND lease_until<? AND attempt_count>=3",
      this.now(),
      this.now(),
    ).run();
    const stale = await this.rows(
      "SELECT * FROM messenger_outbox WHERE status='sending' AND lease_until<? LIMIT 5",
      this.now(),
    );
    for (const row of stale) await this.finishOutbox(row, 'review_required', 'interrupted_send');
    return stale.length;
  }
  async listTemplates() {
    return (await this.rows('SELECT * FROM messenger_templates ORDER BY id')).map((row) => ({
      id: row.id,
      name: row.name,
      text: row.text,
      revision: row.revision,
      updatedAt: iso(row.updated_at),
    }));
  }
  async updateTemplate(id, { text: body, expectedRevision }, actor) {
    body = text(body, 1800);
    if (!Number.isSafeInteger(expectedRevision)) fail('messenger_revision_required');
    const row = await this.statement(
      'UPDATE messenger_templates SET text=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND revision=? RETURNING id',
      body,
      this.now(),
      actor,
      id,
      expectedRevision,
    ).first();
    if (!row) fail('messenger_revision_conflict', 409);
    await this.audit(actor, 'template_updated', id);
    return (await this.listTemplates()).find((item) => item.id === id);
  }
  async listAudit() {
    return (
      await this.rows('SELECT * FROM messenger_audit_logs ORDER BY created_at DESC,id LIMIT 100')
    ).map((row) => ({
      id: row.id,
      actor: row.actor,
      action: row.action,
      resourceId: row.resource_id,
      createdAt: iso(row.created_at),
    }));
  }
  async overview() {
    const now = this.now(),
      start = Date.parse(new Date(now).toISOString().slice(0, 10) + 'T00:00:00Z');
    const [contacts, jobs, topics] = await Promise.all([
      this.statement(
        `SELECT COUNT(*) AS contacts,SUM(CASE WHEN status='subscribed' THEN 1 ELSE 0 END) AS subscribed,SUM(CASE WHEN status='subscribed' AND last_interaction_at>? THEN 1 ELSE 0 END) AS eligible FROM messenger_contacts WHERE page_id=?`,
        now - MESSENGER_WINDOW_MS,
        this.pageId,
      ).first(),
      this.statement(
        `SELECT SUM(CASE WHEN status='sent' AND sent_at>=? THEN 1 ELSE 0 END) AS sent_today,SUM(CASE WHEN status='review_required' THEN 1 ELSE 0 END) AS review_required FROM messenger_outbox WHERE page_id=?`,
        start,
        this.pageId,
      ).first(),
      this.rows(
        'SELECT topic,COUNT(*) AS n FROM messenger_contact_topics WHERE page_id=? GROUP BY topic',
        this.pageId,
      ),
    ]);
    return {
      contacts: Number(contacts.contacts || 0),
      subscribed: Number(contacts.subscribed || 0),
      eligible: Number(contacts.eligible || 0),
      sentToday: Number(jobs.sent_today || 0),
      reviewRequired: Number(jobs.review_required || 0),
      topics: MESSENGER_TOPICS.map((topic) => ({
        ...topic,
        count: Number(topics.find((row) => row.topic === topic.id)?.n || 0),
      })),
    };
  }
  async purge({
    eventRetentionMs = 7 * MESSENGER_WINDOW_MS,
    logRetentionMs = 30 * MESSENGER_WINDOW_MS,
  } = {}) {
    const now = this.now();
    await this.db.batch([
      this.statement(
        "DELETE FROM messenger_webhook_events WHERE status IN ('processed','failed') AND created_at<?",
        now - eventRetentionMs,
      ),
      this.statement(
        'DELETE FROM messenger_delivery_logs WHERE created_at<?',
        now - logRetentionMs,
      ),
      this.statement(
        'DELETE FROM messenger_daily_budget WHERE day<?',
        new Date(now - 7 * MESSENGER_WINDOW_MS).toISOString().slice(0, 10),
      ),
      this.statement('DELETE FROM messenger_erasure_markers WHERE expires_at<=?', now),
    ]);
  }
}
export const createMessengerStore = (db, options) => new MessengerStore(db, options);
