import { createRemoteJWKSet, jwtVerify } from 'jose';
import { ADMIN_EMAIL } from './auth.mjs';
import { CmsError } from './errors.mjs';
import { ingestStaffIntake } from './newsroom-staff.mjs';

export const STAFF_INTAKE_PATH = '/api/integrations/staff-intake';
const responseHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer' };
const fail = (code, status) => { throw new CmsError(code, status); };
let googleKeys;

async function inputJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json' || request.headers.has('Content-Encoding')) fail('json_required', 415);
  const declared = request.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > 32768)) fail('request_too_large', 413);
  const reader = request.body?.getReader();
  if (!reader) fail('invalid_json', 400);
  let size = 0, raw = '';
  const decoder = new TextDecoder('utf-8', { fatal: true });
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 32768) fail('request_too_large', 413);
      raw += decoder.decode(value, { stream: true });
    }
    raw += decoder.decode();
  } catch (error) {
    if (error instanceof CmsError) throw error;
    fail('invalid_json', 400);
  } finally { await reader.cancel().catch(() => {}); }
  try { return JSON.parse(raw); } catch { fail('invalid_json', 400); }
}

/** Server-to-server Google identity only; cookies and CMS roles grant no hook access. */
export function createStaffIntakeWebhook({ now = Date.now, resolveKeys, ingest = ingestStaffIntake } = {}) {
  return { handle: async (request, env) => {
    const url = new URL(request.url);
    if (url.pathname !== STAFF_INTAKE_PATH) return null;
    if (request.method !== 'POST') fail('method_not_allowed', 405);
    if (url.origin !== 'https://admin.rayanfm.net' || request.headers.has('Origin')) fail('origin_not_allowed', 403);
    if (url.search) fail('invalid_query', 400);
    const audience = env.STAFF_INTAKE_GOOGLE_AUDIENCE, formId = env.STAFF_INTAKE_FORM_ID;
    if (typeof audience !== 'string' || !/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(audience)
      || typeof formId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(formId)) fail('staff_intake_setup_required', 503);
    const authorization = request.headers.get('Authorization') || '';
    if (authorization.length > 16384 || !/^Bearer [A-Za-z0-9_.-]+$/.test(authorization)) fail('staff_intake_unauthorized', 403);
    try {
      googleKeys ||= createRemoteJWKSet(new URL('https://www.googleapis.com/oauth2/v3/certs'), { timeoutDuration: 5000, cooldownDuration: 30000, cacheMaxAge: 3600000 });
      const { payload } = await jwtVerify(authorization.slice(7), resolveKeys || googleKeys, {
        issuer: ['https://accounts.google.com', 'accounts.google.com'], audience, algorithms: ['RS256'],
        currentDate: new Date(now()), clockTolerance: 30, maxTokenAge: '65m', requiredClaims: ['sub', 'email', 'email_verified', 'iat', 'exp'],
      });
      if (payload.email !== ADMIN_EMAIL || payload.email_verified !== true || typeof payload.sub !== 'string' || !payload.sub
        || payload.iat > Math.floor(now() / 1000) + 30 || payload.azp != null && payload.azp !== audience) throw Error('unauthorized');
    } catch { fail('staff_intake_unauthorized', 403); }
    const input = await inputJson(request);
    if (!input || typeof input !== 'object' || Array.isArray(input) || input.formId !== formId) fail('staff_intake_form_invalid', 400);
    const result = await ingest(env, input, { now });
    return Response.json(result, { headers: responseHeaders });
  } };
}
