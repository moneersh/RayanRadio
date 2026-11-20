import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, chmodSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { ContactError } from './errors.mjs';
export { ContactError } from './errors.mjs';

// A persistent volume is required. SQLite transactions coordinate acceptance,
// rate limits and the worker lease, including after a process restart.
export class ContactStore {
  constructor(directory, { now = Date.now } = {}) {
    this.now = now;
    mkdirSync(directory, { recursive: true, mode: 0o700 });
    chmodSync(directory, 0o700);
    const filename = path.join(directory, 'contacts.sqlite');
    this.db = new DatabaseSync(filename);
    chmodSync(filename, 0o600);
    this.db.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS inquiries (
        reference TEXT PRIMARY KEY, submission_id TEXT UNIQUE NOT NULL,
        payload_hash TEXT NOT NULL, category TEXT NOT NULL, name TEXT NOT NULL,
        email TEXT NOT NULL, phone TEXT NOT NULL, message TEXT NOT NULL,
        created_at INTEGER NOT NULL, ip_hash TEXT NOT NULL, challenge_nonce TEXT UNIQUE NOT NULL,
        birthday TEXT
      );
      CREATE TABLE IF NOT EXISTS actions (
        reference TEXT NOT NULL REFERENCES inquiries(reference), kind TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending', attempts INTEGER NOT NULL DEFAULT 0,
        available_at INTEGER NOT NULL, updated_at INTEGER NOT NULL,
        last_error TEXT, result_id TEXT, PRIMARY KEY(reference, kind)
      );
      CREATE TABLE IF NOT EXISTS rate_events (bucket TEXT NOT NULL, key TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS rate_lookup ON rate_events(bucket, key, at);
      CREATE TABLE IF NOT EXISTS worker_lock (id INTEGER PRIMARY KEY CHECK(id=1), owner TEXT, expires_at INTEGER NOT NULL);
      INSERT OR IGNORE INTO worker_lock VALUES (1, NULL, 0);`);
    if (!this.db.prepare('PRAGMA table_info(inquiries)').all().some(column => column.name === 'birthday')) {
      this.db.exec('ALTER TABLE inquiries ADD COLUMN birthday TEXT');
    }
  }

  transaction(fn) {
    this.db.exec('BEGIN IMMEDIATE');
    try { const result = fn(); this.db.exec('COMMIT'); return result; }
    catch (error) { this.db.exec('ROLLBACK'); throw error; }
  }

  replay(submissionId, payloadHash) {
    const existing = this.db.prepare('SELECT reference, payload_hash FROM inquiries WHERE submission_id = ?').get(submissionId);
    if (!existing) return null;
    if (existing.payload_hash !== payloadHash) throw new ContactError(409, 'submission_conflict');
    return { reference: existing.reference, duplicate: true };
  }

  checkRate(bucket, key, window, limit) {
    const { total } = this.db.prepare('SELECT COUNT(*) AS total FROM rate_events WHERE bucket = ? AND key = ? AND at > ?').get(bucket, key, this.now() - window);
    if (total >= limit) throw new ContactError(429, 'rate_limited');
  }

  accept(input, { submissionId, payloadHash, ipHash, challengeNonce }) {
    return this.transaction(() => {
      const replay = this.replay(submissionId, payloadHash);
      if (replay) return replay;
      if (this.db.prepare('SELECT 1 FROM inquiries WHERE challenge_nonce = ?').get(challengeNonce)) throw new ContactError(400, 'challenge_used');
      const hour = 3600000;
      this.checkRate('ip', ipHash, hour, 10);
      this.checkRate('ip', ipHash, 24 * hour, 20);
      this.checkRate('email', input.email, hour, 10);
      this.checkRate('email', input.email, 24 * hour, 20);
      this.checkRate('global', 'all', 24 * hour, 200);
      const now = this.now();
      const reference = `RFM-${new Date(now).toISOString().slice(0, 10).replaceAll('-', '')}-${randomUUID().slice(0, 12).replaceAll('-', '').toUpperCase()}`;
      this.db.prepare(`INSERT INTO inquiries(reference, submission_id, payload_hash, category, name, email, phone, message, created_at, ip_hash, challenge_nonce, birthday)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(reference, submissionId, payloadHash, input.category, input.name, input.email, input.phone, input.message, now, ipHash, challengeNonce, input.birthday ? JSON.stringify(input.birthday) : null);
      for (const kind of ['staff', 'confirmation', 'contact']) {
        this.db.prepare('INSERT INTO actions(reference, kind, available_at, updated_at) VALUES (?, ?, ?, ?)').run(reference, kind, now, now);
      }
      for (const [bucket, key] of [['ip', ipHash], ['email', input.email], ['global', 'all']]) {
        this.db.prepare('INSERT INTO rate_events VALUES (?, ?, ?)').run(bucket, key, now);
      }
      this.db.prepare('DELETE FROM rate_events WHERE at < ?').run(now - 48 * hour);
      return { reference, duplicate: false };
    });
  }

  acquireWorker(owner) {
    return this.transaction(() => {
      const now = this.now();
      const lock = this.db.prepare('SELECT * FROM worker_lock WHERE id=1').get();
      if (lock.owner && lock.owner !== owner && lock.expires_at > now) return false;
      // An interrupted mail request may already have reached Gmail. Do not
      // resend automatically; reconcile it with the sender's Sent folder.
      this.db.prepare(`UPDATE actions SET status = CASE WHEN kind='contact' THEN 'failed' ELSE 'review' END,
        last_error='worker_interrupted', available_at=?, updated_at=? WHERE status='processing'`).run(now, now);
      this.db.prepare('UPDATE worker_lock SET owner=?, expires_at=? WHERE id=1').run(owner, now + 120000);
      return true;
    });
  }

  renewWorker(owner) {
    return this.db.prepare('UPDATE worker_lock SET expires_at=? WHERE id=1 AND owner=?').run(this.now() + 120000, owner).changes === 1;
  }
  releaseWorker(owner) { this.db.prepare('UPDATE worker_lock SET owner=NULL, expires_at=0 WHERE id=1 AND owner=?').run(owner); }

  ready() {
    return this.db.prepare(`SELECT DISTINCT i.* FROM inquiries i JOIN actions a ON a.reference=i.reference
      WHERE a.status IN ('pending','failed') AND a.available_at<=? ORDER BY i.created_at LIMIT 50`).all(this.now())
      .map(({ birthday, ...inquiry }) => ({ ...inquiry, ...(birthday ? { birthday: JSON.parse(birthday) } : {}) }));
  }

  beginAction(reference, kind) {
    return this.transaction(() => {
      const action = this.db.prepare('SELECT * FROM actions WHERE reference=? AND kind=?').get(reference, kind);
      if (!action || !['pending', 'failed'].includes(action.status) || action.available_at > this.now()) return null;
      if (kind === 'confirmation') {
        const { email } = this.db.prepare('SELECT email FROM inquiries WHERE reference=?').get(reference);
        try {
          this.checkRate('confirmation', email, 3600000, 10);
          this.checkRate('confirmation', email, 86400000, 20);
        } catch (error) {
          if (error.status !== 429) throw error;
          this.db.prepare('UPDATE actions SET available_at=? WHERE reference=? AND kind=?').run(this.now() + 3600000, reference, kind);
          return null;
        }
        this.db.prepare('INSERT INTO rate_events VALUES (?, ?, ?)').run('confirmation', email, this.now());
      }
      this.db.prepare("UPDATE actions SET status='processing', attempts=attempts+1, updated_at=? WHERE reference=? AND kind=?").run(this.now(), reference, kind);
      return { ...action, attempts: action.attempts + 1 };
    });
  }

  finishAction(reference, kind, { status, error = null, resultId = null, delay = 0 }) {
    this.db.prepare('UPDATE actions SET status=?, last_error=?, result_id=?, available_at=?, updated_at=? WHERE reference=? AND kind=?').run(status, error, resultId, this.now() + delay, this.now(), reference, kind);
  }

  status() {
    return this.db.prepare('SELECT status, kind, COUNT(*) AS total FROM actions GROUP BY status, kind ORDER BY status, kind').all();
  }

  contactId(email) {
    return this.db.prepare(`SELECT a.result_id FROM actions a JOIN inquiries i ON i.reference=a.reference
      WHERE a.kind='contact' AND a.status='done' AND a.result_id LIKE 'people/%' AND i.email=?
      ORDER BY a.updated_at DESC LIMIT 1`).get(email)?.result_id || null;
  }

  retry(reference, kind, resolution) {
    return this.transaction(() => {
      const action = this.db.prepare('SELECT * FROM actions WHERE reference=? AND kind=?').get(reference, kind);
      if (!action) throw new Error('Action not found');
      if (kind === 'contact' && resolution) throw new Error('Delivery resolution only applies to email steps');
      if (action.status === 'done') throw new Error('Successful actions cannot be retried');
      if (action.status === 'processing') throw new Error('Action is currently processing');
      if (action.status === 'review' && !['sent', 'not-sent'].includes(resolution)) throw new Error('Verify delivery, then use --resolve sent or --resolve not-sent');
      this.finishAction(reference, kind, { status: resolution === 'sent' ? 'done' : 'pending', resultId: resolution === 'sent' ? 'operator-verified' : null });
    });
  }
  close() { this.db.close(); }
}
