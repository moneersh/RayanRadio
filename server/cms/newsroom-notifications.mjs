import { newsroomNotificationEmail } from '../../shared/newsroom-notifications.mjs';

const missingTable = error => /no such table:\s*(?:main\.)?newsroom_notifications\b/i.test(String(error?.message || ''));

async function deliver(binding, input, signal) {
  const response = await binding.fetch(new Request('https://newsroom-email.internal/', { method: 'POST', redirect: 'manual', signal,
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }));
  const code = response.headers.get('X-HR-Error-Code') || '';
  if (response.status !== 200 || !/^application\/json\b/i.test(response.headers.get('Content-Type') || '')) {
    await response.body?.cancel();
    if (response.status === 409 || /ambiguous|uncertain/.test(code)) return { state: 'ambiguous', errorCode: 'newsroom_email_ambiguous' };
    if (response.status === 400) return { state: 'failed', errorCode: 'newsroom_email_invalid' };
    return { state: 'pending', errorCode: 'newsroom_email_unavailable' };
  }
  const reader = response.body?.getReader();
  const cancel = () => { void reader?.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  let size = 0, content = '';
  const decoder = new TextDecoder();
  try {
    while (reader) {
      const part = await reader.read();
      if (signal.aborted) throw Error('mail_timeout');
      if (part.done) break;
      size += part.value.byteLength;
      if (size > 1024) throw Error('invalid_mail_response');
      content += decoder.decode(part.value, { stream: true });
    }
    content += decoder.decode();
  } finally { signal.removeEventListener('abort', cancel); await reader?.cancel().catch(() => {}); }
  if (JSON.parse(content).success !== true) throw Error('invalid_mail_response');
  return { state: 'sent', errorCode: null };
}

/** Durable outbox delivery. Private mail service owns provider idempotency receipts. */
export function createNewsroomNotifications({ now = Date.now, timeoutMs = 20000, logger = console } = {}) {
  const drain = async (env, maximum = 10) => {
    if (!env.CMS_DB || typeof env.NEWSROOM_EMAIL?.fetch !== 'function') return { processed: 0, configured: false };
    const db = env.CMS_DB;
    const query = (sql, ...args) => db.prepare(sql).bind(...args);
    let processed = 0;
    try {
      // Retrying the same ID is safe: a lost response is reconciled against the
      // private sender's durable receipt instead of issuing another Gmail send.
      await query(`UPDATE newsroom_notifications SET status=CASE WHEN attempts>=8 THEN 'ambiguous' ELSE 'pending' END,
        last_error=CASE WHEN attempts>=8 THEN 'newsroom_email_reconciliation_required' ELSE last_error END,lease_until=NULL,lease_token=NULL
        WHERE status='sending' AND lease_until<=?`, now()).run();
      for (let i = 0; i < Math.min(20, Math.max(0, maximum)); i++) {
        const stamp = now(), token = crypto.randomUUID();
        const row = await query(`UPDATE newsroom_notifications SET status='sending',attempts=attempts+1,lease_until=?,lease_token=?,updated_at=?
          WHERE id=(SELECT id FROM newsroom_notifications WHERE status='pending' AND attempts<8 AND next_attempt_at<=? ORDER BY created_at,id LIMIT 1)
          AND status='pending' RETURNING *`, stamp + 120000, token, stamp, stamp).first();
        if (!row) break;
        processed++;
        let state = 'pending', errorCode = 'newsroom_email_unavailable';
        const controller = new AbortController();
        let timer;
        try {
          const input = newsroomNotificationEmail(row);
          const outcome = await Promise.race([
            deliver(env.NEWSROOM_EMAIL, input, controller.signal),
            new Promise((_, reject) => { timer = setTimeout(() => { controller.abort(); reject(Error('mail_timeout')); }, timeoutMs); }),
          ]);
          state = outcome.state; errorCode = outcome.errorCode;
        } catch { /* Retry the same event ID; provider receipt prevents duplicate mail. */ }
        finally { clearTimeout(timer); }
        if (state === 'pending' && row.attempts >= 8) { state = 'failed'; errorCode = 'newsroom_email_attempts_exhausted'; }
        await query(`UPDATE newsroom_notifications SET status=?,last_error=?,next_attempt_at=?,updated_at=?,lease_until=NULL,lease_token=NULL
          WHERE id=? AND status='sending' AND lease_token=?`, state, errorCode, now() + Math.min(3600000, 60000 * 2 ** Math.min(row.attempts - 1, 6)), now(), row.id, token).run();
      }
      return { processed, configured: true };
    } catch (error) {
      if (!missingTable(error)) logger.error(JSON.stringify({ event: 'cms_newsroom_notifications_failed' }));
      return { processed, configured: true, unavailable: true };
    }
  };
  return { drain };
}
