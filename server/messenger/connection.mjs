import { APP_ID, GRAPH_VERSION, PAGE_ID } from './config.mjs';

const REQUIRED_FIELDS = ['messages', 'messaging_postbacks'];
const MAX_RESPONSE_BYTES = 64 * 1024;

function cancel(reader) {
  try {
    void reader?.cancel().catch(() => {});
  } catch {
    /* Already closed. */
  }
}

async function readJson(response, onReader) {
  if (Number(response.headers.get('Content-Length')) > MAX_RESPONSE_BYTES)
    throw new Error('messenger_connection_invalid_response');
  if (!response.body) throw new Error('messenger_connection_invalid_response');
  const reader = response.body.getReader();
  onReader(reader);
  const chunks = [];
  let length = 0;
  try {
    while (true) {
      const chunk = await reader.read();
      if (chunk.done) break;
      length += chunk.value.byteLength;
      if (length > MAX_RESPONSE_BYTES) {
        cancel(reader);
        throw new Error('messenger_connection_invalid_response');
      }
      chunks.push(chunk.value);
    }
    const bytes = new Uint8Array(length);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    try {
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch {
      throw new Error('messenger_connection_invalid_response');
    }
  } finally {
    reader.releaseLock();
  }
}

function providerError(response, body) {
  const code = Number(body?.error?.code);
  if (response.status === 401 || code === 190) return 'messenger_connection_reconnect_required';
  if (response.status === 403 || [10, 200].includes(code))
    return 'messenger_connection_permission_denied';
  if (response.status === 429 || [4, 17, 32, 613, 80004].includes(code))
    return 'messenger_connection_rate_limited';
  return 'messenger_connection_unavailable';
}

function providerHints(body) {
  const message = body?.error?.message;
  if (typeof message !== 'string') return {};
  const hints = {};
  const requirements = [
    ['pages_read_engagement', /\bpages_read_engagement\b/i],
    ['appsecret_proof', /\bappsecret_proof\b/i],
    ['business_verification', /\bbusiness(?:_|\s+)verification\b/i],
    ['app_review', /\bapp(?:_|\s+)review\b/i],
  ];
  const requirement = requirements.find(([, pattern]) => pattern.test(message));
  if (requirement) hints.requirement = requirement[0];
  if (/unsupported get request/i.test(message)) hints.providerReason = 'unsupported_get_request';
  return hints;
}

export function createMessengerConnectionCheck({
  fetchImpl = fetch,
  timeoutMs = 10000,
  now = Date.now,
} = {}) {
  return async (env) => {
    let diagnostic = { stage: 'page', reason: 'network' };
    const appId = env.MESSENGER_APP_ID === APP_ID ? APP_ID : null;
    const result = {
      pageVerified: false,
      appSubscribed: false,
      requiredFieldsSubscribed: false,
      graphVersion: GRAPH_VERSION,
      pageId: PAGE_ID,
      appId,
      checkedAt: new Date(now()).toISOString(),
    };
    if (
      env.MESSENGER_PAGE_ID !== PAGE_ID ||
      env.MESSENGER_GRAPH_VERSION !== GRAPH_VERSION ||
      !appId ||
      typeof env.MESSENGER_PAGE_ACCESS_TOKEN !== 'string' ||
      env.MESSENGER_PAGE_ACCESS_TOKEN.length < 16
    )
      return {
        ...result,
        error: 'messenger_connection_not_configured',
        diagnostic: { stage: 'page', reason: 'not_configured' },
      };

    const controller = new AbortController();
    let reader,
      timer,
      timedOut = false;
    const duration =
      Number.isFinite(timeoutMs) && timeoutMs > 0 ? Math.min(10000, Math.floor(timeoutMs)) : 10000;
    const deadline = new Promise((_, reject) => {
      timer = setTimeout(() => {
        timedOut = true;
        reject(new Error('messenger_connection_unavailable'));
        controller.abort();
        cancel(reader);
      }, duration);
    });
    async function request(path, stage) {
      diagnostic = { stage, reason: 'network' };
      const response = await fetchImpl(`https://graph.facebook.com/${GRAPH_VERSION}/${path}`, {
        method: 'GET',
        headers: { Authorization: `Bearer ${env.MESSENGER_PAGE_ACCESS_TOKEN}` },
        redirect: 'manual',
        signal: controller.signal,
      });
      if (Number.isInteger(response.status) && response.status >= 100 && response.status <= 599)
        diagnostic.providerStatus = response.status;
      if (controller.signal.aborted) {
        try {
          void response.body?.cancel().catch(() => {});
        } catch {
          /* Already closed. */
        }
        throw new Error('messenger_connection_unavailable');
      }
      if (
        response.status === 401 ||
        response.status === 403 ||
        (response.status >= 300 && response.status < 400)
      ) {
        diagnostic.reason =
          response.status >= 300 && response.status < 400 ? 'redirect' : 'provider_rejected';
        try {
          void response.body?.cancel().catch(() => {});
        } catch {
          /* Already closed. */
        }
        throw new Error(providerError(response));
      }
      diagnostic.reason = 'invalid_response';
      const body = await readJson(response, (value) => {
        reader = value;
      });
      if (controller.signal.aborted) throw new Error('messenger_connection_unavailable');
      if (!response.ok || body?.error) {
        diagnostic.reason = 'provider_rejected';
        const code = body?.error?.code;
        if (Number.isSafeInteger(code) && code >= 0 && code <= 1000000000)
          diagnostic.providerCode = code;
        Object.assign(diagnostic, providerHints(body));
        throw new Error(providerError(response, body));
      }
      return body;
    }
    async function checkSubscriptions() {
      const apps = await request(
        `${PAGE_ID}/subscribed_apps?fields=id,subscribed_fields&limit=100`,
        'subscriptions',
      );
      if (!Array.isArray(apps?.data) || apps.data.length > 100)
        throw new Error('messenger_connection_invalid_response');
      const ownApp = apps.data.find((app) => app?.id === appId);
      if (!ownApp) {
        diagnostic.reason = apps.paging?.next ? 'subscription_unverified' : 'app_missing';
        result.error = apps.paging?.next
          ? 'messenger_connection_subscription_unverified'
          : 'messenger_connection_app_not_subscribed';
        return;
      }
      result.appSubscribed = true;
      if (
        !Array.isArray(ownApp.subscribed_fields) ||
        ownApp.subscribed_fields.some((field) => typeof field !== 'string')
      )
        throw new Error('messenger_connection_invalid_response');
      result.requiredFieldsSubscribed = REQUIRED_FIELDS.every((field) =>
        ownApp.subscribed_fields.includes(field),
      );
      if (!result.requiredFieldsSubscribed) {
        diagnostic.reason = 'incomplete_subscriptions';
        result.error = 'messenger_connection_incomplete_subscriptions';
      }
    }
    try {
      await Promise.race([
        (async () => {
          let page;
          try {
            page = await request('me?fields=id', 'page');
          } catch (error) {
            if (
              diagnostic.reason !== 'provider_rejected' ||
              diagnostic.providerStatus !== 400 ||
              diagnostic.providerCode !== 100
            )
              throw error;
            // This fixed Page metadata read provides independent partial proof; it never
            // establishes token identity or turns on sending after a failed /me check.
            const pageDiagnostic = { ...diagnostic };
            try {
              await checkSubscriptions();
            } catch {
              /* Preserve the original Page failure. */
            }
            result.error = 'messenger_connection_unavailable';
            diagnostic = pageDiagnostic;
            return;
          }
          if (typeof page?.id !== 'string' || !/^\d{1,32}$/.test(page.id))
            throw new Error('messenger_connection_invalid_response');
          if (page?.id !== PAGE_ID) throw new Error('messenger_connection_page_mismatch');
          result.pageVerified = true;
          await checkSubscriptions();
        })(),
        deadline,
      ]);
    } catch (error) {
      controller.abort();
      cancel(reader);
      result.error = /^messenger_connection_[a-z_]+$/.test(error?.message || '')
        ? error.message
        : 'messenger_connection_unavailable';
      if (timedOut) diagnostic.reason = 'timeout';
      else if (result.error === 'messenger_connection_page_mismatch')
        diagnostic.reason = 'page_mismatch';
      else if (result.error === 'messenger_connection_invalid_response')
        diagnostic.reason = 'invalid_response';
    } finally {
      clearTimeout(timer);
    }
    return { ...result, ...(result.error ? { diagnostic: { ...diagnostic } } : {}) };
  };
}
