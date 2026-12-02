import { MESSENGER_WINDOW_MS } from './store.mjs';
import { GRAPH_VERSION, PAGE_ID, dailyLimit } from './config.mjs';

const MAX_ATTEMPTS = 3;
const MAX_RESPONSE_BYTES = 64 * 1024;

function testRecipients(value) {
  const testMode = value !== undefined && value !== null && value !== '';
  if (!testMode) return { testMode: false, valid: true, recipients: new Set() };
  if (typeof value !== 'string') return { testMode: true, valid: false, recipients: new Set() };
  const values = value.split(',').map((id) => id.trim());
  const valid = values.length <= 100 && values.every((id) => /^\d{1,64}$/.test(id));
  return { testMode: true, valid, recipients: new Set(valid ? values : []) };
}

function cancelReader(reader) {
  try {
    void reader?.cancel().catch(() => {});
  } catch {
    /* The response may already be closed. */
  }
}

async function boundedResponseText(response, onReader) {
  const declared = Number(response.headers.get('Content-Length'));
  if (declared > MAX_RESPONSE_BYTES) throw new Error('response_too_large');
  if (!response.body) return '';
  const reader = response.body.getReader();
  onReader(reader);
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const result = await reader.read();
      if (result.done) break;
      length += result.value.byteLength;
      if (length > MAX_RESPONSE_BYTES) {
        cancelReader(reader);
        throw new Error('response_too_large');
      }
      chunks.push(result.value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder().decode(bytes);
  } finally {
    reader.releaseLock();
  }
}
export function messengerSendConfiguration(env) {
  const limit = dailyLimit(env);
  const recipients = testRecipients(env.MESSENGER_TEST_RECIPIENTS);
  return {
    enabled: env.MESSENGER_SEND_ENABLED === 'true',
    configured:
      env.MESSENGER_PAGE_ID === PAGE_ID &&
      env.MESSENGER_GRAPH_VERSION === GRAPH_VERSION &&
      typeof env.MESSENGER_PAGE_ACCESS_TOKEN === 'string' &&
      Boolean(env.MESSENGER_PAGE_ACCESS_TOKEN.trim()) &&
      recipients.valid,
    dailySendLimit: Number.isSafeInteger(limit) && limit > 0 && limit <= 2000 ? limit : 0,
    pageId: env.MESSENGER_PAGE_ID,
    graphVersion: env.MESSENGER_GRAPH_VERSION,
    testMode: recipients.testMode,
  };
}
function retryDelay(response, attempt, now) {
  const header = response.headers.get('Retry-After');
  let duration = Number(header) * 1000;
  if (header && Number.isNaN(duration)) duration = Date.parse(header) - now;
  return Math.min(
    3600000,
    Math.max(
      1000,
      Number.isFinite(duration) && duration > 0 ? duration : 30000 * 2 ** (attempt - 1),
    ),
  );
}
export function createMessengerDelivery({
  store,
  fetchImpl = fetch,
  now = Date.now,
  timeoutMs = 10000,
} = {}) {
  if (!store) throw new Error('Messenger delivery requires a store');
  async function deliverOutbox(id, env) {
    const config = messengerSendConfiguration(env);
    // Paused configuration leaves durable work untouched; cron can recover it after deliberate activation.
    if (!config.enabled) return { status: 'paused', code: 'sending_disabled' };
    if (!config.configured || !config.dailySendLimit)
      return { status: 'paused', code: 'sending_not_configured' };
    const row = await store.claimOutbox(id);
    if (!row) return { status: 'ignored', code: 'not_pending' };
    if (row.page_id !== config.pageId) {
      await store.finishOutbox(row, 'failed', 'page_mismatch');
      return { status: 'failed', code: 'page_mismatch' };
    }
    const recipients = testRecipients(env.MESSENGER_TEST_RECIPIENTS);
    if (recipients.testMode && !recipients.recipients.has(row.psid)) {
      await store.finishOutbox(row, 'skipped', 'test_recipient_only');
      return { status: 'skipped', code: 'test_recipient_only' };
    }
    let eligibility = await store.sendEligibility(row);
    if (!eligibility.eligible) {
      const status = eligibility.defer ? 'retry' : 'skipped';
      await store.finishOutbox(row, status, eligibility.code, { nextAttemptAt: now() + 60000 });
      return { status, code: eligibility.code };
    }
    if (row.attempt_count >= MAX_ATTEMPTS) {
      await store.finishOutbox(row, 'failed', 'attempt_limit');
      return { status: 'failed', code: 'attempt_limit' };
    }
    if (!(await store.reserveDailyBudget(config.dailySendLimit))) {
      const next = Date.parse(
        new Date(now() + MESSENGER_WINDOW_MS).toISOString().slice(0, 10) + 'T00:00:00Z',
      );
      await store.finishOutbox(row, 'retry', 'daily_limit', { nextAttemptAt: next });
      return { status: 'retry', code: 'daily_limit' };
    }
    // Repeat after the quota write. A STOP, deletion, or campaign pause must invalidate queued work.
    eligibility = await store.sendEligibility(row);
    if (!eligibility.eligible) {
      const status = eligibility.defer ? 'retry' : 'skipped';
      await store.finishOutbox(row, status, eligibility.code, { nextAttemptAt: now() + 60000 });
      return { status, code: eligibility.code };
    }
    const attempt = await store.startSendAttempt(row);
    if (!attempt) return { status: 'ignored', code: 'job_changed' };
    row.attempt_count = attempt;
    const controller = new AbortController();
    const deadlineMs =
      Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(10000, Math.floor(timeoutMs)) : 10000;
    let response, body, reader, timer;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('provider_deadline'));
        controller.abort();
        cancelReader(reader);
      }, deadlineMs);
    });
    try {
      const result = await Promise.race([
        (async () => {
          const providerResponse = await fetchImpl(
            `https://graph.facebook.com/${GRAPH_VERSION}/${config.pageId}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${env.MESSENGER_PAGE_ACCESS_TOKEN}`,
                'Content-Type': 'application/json',
              },
              redirect: 'manual',
              signal: controller.signal,
              body: JSON.stringify({
                recipient: { id: row.psid },
                messaging_type: row.kind === 'campaign' ? 'UPDATE' : 'RESPONSE',
                message: row.message,
              }),
            },
          );
          if (controller.signal.aborted) {
            try {
              void providerResponse.body?.cancel().catch(() => {});
            } catch {
              /* The provider may already be closed. */
            }
            throw new Error('provider_deadline');
          }
          const raw = await boundedResponseText(providerResponse, (value) => {
            reader = value;
          });
          let parsed;
          try {
            parsed = JSON.parse(raw);
          } catch {
            parsed = null;
          }
          return { response: providerResponse, body: parsed };
        })(),
        deadline,
      ]);
      response = result.response;
      body = result.body;
    } catch {
      controller.abort();
      cancelReader(reader);
      await store.finishOutbox(row, 'review_required', 'ambiguous_transport');
      return { status: 'review_required', code: 'ambiguous_transport' };
    } finally {
      clearTimeout(timer);
    }
    if (
      response.ok &&
      typeof body?.message_id === 'string' &&
      body.message_id.length <= 250 &&
      String(body.recipient_id) === row.psid
    ) {
      await store.finishOutbox(row, 'sent', 'accepted', { providerMessageId: body.message_id });
      return { status: 'sent', code: 'accepted' };
    }
    if (response.ok || !body?.error || response.status >= 500) {
      await store.finishOutbox(row, 'review_required', 'ambiguous_provider_result');
      return { status: 'review_required', code: 'ambiguous_provider_result' };
    }
    const code = Number(body.error.code),
      safeCode = Number.isInteger(code) ? `meta_${code}` : 'meta_rejected';
    // Retry only an explicit rejected throttling response; a server/transport failure may have accepted the send.
    const throttled = response.status === 429 || [4, 17, 32, 613, 80004].includes(code);
    if (throttled && row.attempt_count < MAX_ATTEMPTS) {
      const next = now() + retryDelay(response, row.attempt_count, now());
      if (next < row.expires_at) {
        await store.finishOutbox(row, 'retry', safeCode, { nextAttemptAt: next });
        return { status: 'retry', code: safeCode };
      }
    }
    await store.finishOutbox(row, 'failed', safeCode);
    return { status: 'failed', code: safeCode };
  }
  async function processDue(env, { limit = 10 } = {}) {
    await store.recoverStaleLeases();
    const config = messengerSendConfiguration(env);
    if (!config.enabled || !config.configured) return { processed: 0, paused: true };
    await store.prepareDueCampaigns();
    const ids = await store.pendingOutboxIds(Math.min(25, limit)),
      results = [];
    for (const id of ids) results.push(await deliverOutbox(id, env));
    return { processed: results.length, results };
  }
  return { deliverOutbox, processDue };
}
