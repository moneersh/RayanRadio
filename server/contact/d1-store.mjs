import { ContactError } from './errors.mjs';

const HOUR = 3600000;
const LEASE = 180000;
const activeLease = 'EXISTS (SELECT 1 FROM worker_lock WHERE id = 1 AND owner = ? AND expires_at > ?)';
const confirmationLimited = `(
  (SELECT COUNT(*) FROM rate_events WHERE bucket = 'confirmation' AND key = (SELECT email FROM inquiries WHERE reference = actions.reference) AND at > ? - 3600000) >= 10 OR
  (SELECT COUNT(*) FROM rate_events WHERE bucket = 'confirmation' AND key = (SELECT email FROM inquiries WHERE reference = actions.reference) AND at > ? - 86400000) >= 20
)`;

/** D1 writes use atomic statements/batches; never issue BEGIN on a D1 binding. */
export class D1ContactStore {
  constructor(db, { now = Date.now } = {}) { this.db = db; this.now = now; }

  statement(sql, ...values) { return this.db.prepare(sql).bind(...values); }

  async safe(operation) {
    try { return await operation(); }
    catch (error) {
      if (error instanceof ContactError) throw error;
      const detail = `${error?.message || ''} ${error?.cause?.message || ''}`;
      if (detail.includes('contact:challenge_used')) throw new ContactError(400, 'challenge_used');
      if (detail.includes('contact:rate_limited') || detail.includes('contact:confirmation_limited')) throw new ContactError(429, 'rate_limited');
      throw new ContactError(503, 'storage_unavailable');
    }
  }

  async replay(submissionId, payloadHash) {
    return this.safe(async () => {
      const existing = await this.statement('SELECT reference, payload_hash FROM inquiries WHERE submission_id = ?', submissionId).first();
      if (!existing) return null;
      if (existing.payload_hash !== payloadHash) throw new ContactError(409, 'submission_conflict');
      return { reference: existing.reference, duplicate: true };
    });
  }

  async accept(input, { submissionId, payloadHash, ipHash, challengeNonce }) {
    return this.safe(async () => {
      const now = this.now();
      const reference = `RFM-${new Date(now).toISOString().slice(0, 10).replaceAll('-', '')}-${crypto.randomUUID().replaceAll('-', '').slice(0, 16).toUpperCase()}`;
      const results = await this.db.batch([
        this.statement(`INSERT INTO inquiries(reference, submission_id, payload_hash, category, name, email, phone, message, created_at, ip_hash, challenge_nonce${input.birthday ? ', birthday' : ''})
          SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?${input.birthday ? ', ?' : ''}
          WHERE NOT EXISTS (SELECT 1 FROM inquiries WHERE submission_id = ?) RETURNING reference`,
        reference, submissionId, payloadHash, input.category, input.name, input.email, input.phone || '', input.message, now, ipHash, challengeNonce,
        ...(input.birthday ? [JSON.stringify(input.birthday)] : []), submissionId),
        this.statement('SELECT reference, payload_hash FROM inquiries WHERE submission_id = ?', submissionId),
      ]);
      const existing = results[1].results?.[0];
      if (!existing) throw new ContactError(503, 'storage_unavailable');
      if (existing.payload_hash !== payloadHash) throw new ContactError(409, 'submission_conflict');
      return { reference: existing.reference, duplicate: !results[0].results?.length };
    });
  }

  async consumeChallengeRate(ipHash) {
    return this.safe(() => this.db.batch([
      this.statement("INSERT INTO rate_events(bucket, key, at) VALUES ('challenge', ?, ?)", ipHash, this.now()),
      this.statement('DELETE FROM rate_events WHERE at < ?', this.now() - 48 * HOUR),
    ]));
  }

  async acquireWorker(owner) {
    if (!owner) return false;
    return this.safe(async () => {
      const now = this.now();
      const result = await this.statement(`UPDATE worker_lock SET owner = ?, expires_at = ?, acquired_at = ?
        WHERE id = 1 AND (owner IS NULL OR expires_at <= ?) AND (owner IS NULL OR owner != ?) RETURNING owner`,
      owner, now + LEASE, now, now, owner).all();
      return result.results.length === 1;
    });
  }

  async renewWorker(owner) {
    if (!owner) return false;
    return this.safe(async () => {
      const now = this.now();
      return (await this.statement('UPDATE worker_lock SET expires_at = ? WHERE id = 1 AND owner = ? AND expires_at > ?', now + LEASE, owner, now).run()).meta.changes === 1;
    });
  }

  async releaseWorker(owner) {
    if (!owner) return false;
    return this.safe(async () => (await this.statement('UPDATE worker_lock SET owner = NULL, expires_at = 0 WHERE id = 1 AND owner = ?', owner).run()).meta.changes === 1);
  }

  async ready() {
    return this.safe(async () => (await this.statement(`SELECT i.* FROM actions a JOIN inquiries i ON i.reference = a.reference
      WHERE a.status IN ('pending', 'failed') AND a.available_at <= ?
      ORDER BY i.created_at, i.reference LIMIT 1`, this.now()).all()).results
      .map(({ birthday, ...inquiry }) => ({ ...inquiry, ...(birthday ? { birthday: JSON.parse(birthday) } : {}) })));
  }

  async hasReady() {
    return this.safe(async () => Boolean(await this.statement(`SELECT 1 FROM actions
      WHERE status IN ('pending', 'failed') AND available_at <= ? LIMIT 1`, this.now()).first()));
  }

  async beginAction(reference, kind, owner) {
    if (!owner) return null;
    return this.safe(async () => {
      const now = this.now();
      const results = await this.db.batch([
        this.statement(`UPDATE actions SET available_at = ?, updated_at = ?
          WHERE reference = ? AND kind = ? AND kind = 'confirmation' AND status IN ('pending', 'failed') AND available_at <= ?
          AND ${activeLease} AND ${confirmationLimited}`,
        now + HOUR, now, reference, kind, now, owner, now, now, now),
        this.statement(`UPDATE actions SET status = 'processing', attempts = attempts + 1, updated_at = ?, worker_owner = ?
          WHERE reference = ? AND kind = ? AND status IN ('pending', 'failed') AND available_at <= ?
          AND ${activeLease} AND NOT EXISTS (SELECT 1 FROM actions WHERE status = 'processing') RETURNING *`,
        now, owner, reference, kind, now, owner, now),
      ]);
      return results[1].results?.[0] || null;
    });
  }

  async finishAction(reference, kind, { status, error = null, resultId = null, delay = 0 }, owner) {
    if (!owner) return false;
    return this.safe(async () => {
      const now = this.now();
      const result = await this.statement(`UPDATE actions SET status = ?, last_error = ?, result_id = ?, available_at = ?, updated_at = ?, worker_owner = NULL
        WHERE reference = ? AND kind = ? AND status = 'processing' AND worker_owner = ? AND ${activeLease}`,
      status, error, resultId, now + delay, now, reference, kind, owner, owner, now).run();
      return result.meta.changes === 1;
    });
  }

  async contactId(email) {
    return this.safe(async () => (await this.statement(`SELECT a.result_id FROM actions a JOIN inquiries i ON i.reference = a.reference
      WHERE a.kind = 'contact' AND a.status = 'done' AND a.result_id LIKE 'people/%' AND i.email = ?
      ORDER BY a.updated_at DESC LIMIT 1`, email).first())?.result_id || null);
  }

  async status() {
    return this.safe(async () => (await this.statement('SELECT status, kind, COUNT(*) AS total FROM actions GROUP BY status, kind ORDER BY status, kind').all()).results);
  }
}
