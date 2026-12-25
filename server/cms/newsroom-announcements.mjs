import { ADMIN_EMAIL } from './auth.mjs';
import { CmsError } from './errors.mjs';
import { isNewsroomOwner } from './newsroom-access.mjs';

const base = '/api/admin/newsroom/announcements';
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const responseHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' };
const respond = (body, status = 200) => Response.json(body, { status, headers: responseHeaders });
const fail = (code, status = 400) => { throw new CmsError(code, status); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = (input, allowed) => {
  if (!object(input) || Object.keys(input).some(key => !allowed.includes(key))) fail('newsroom_announcement_invalid');
};
const revision = value => {
  if (!Number.isSafeInteger(value) || value < 1) fail('revision_required');
  return value;
};
const cleanText = (value, maximum) => {
  if (typeof value !== 'string' || value.length > maximum || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)) fail('newsroom_announcement_invalid');
  return value.trim();
};
const draftFields = ['announcementAr', 'announcementEn', 'announcementEnabled', 'liveNow', 'liveRevision'];
const content = input => {
  const value = { announcementAr: cleanText(input.announcementAr, 500), announcementEn: cleanText(input.announcementEn, 500),
    announcementEnabled: input.announcementEnabled, liveNow: input.liveNow, liveRevision: revision(input.liveRevision) };
  if (typeof value.announcementEnabled !== 'boolean' || typeof value.liveNow !== 'boolean') fail('newsroom_announcement_invalid');
  return value;
};
const complete = row => {
  if (row.announcement_enabled === 1 && (!row.announcement_ar.trim() || !row.announcement_en.trim())) fail('newsroom_announcement_translation_required');
};
const announcement = row => ({ id: row.id, authorEmail: row.author_email, announcementAr: row.announcement_ar, announcementEn: row.announcement_en,
  announcementEnabled: row.announcement_enabled === 1, liveNow: row.live_now === 1, state: row.state, revision: row.revision,
  liveRevision: row.live_revision, feedback: row.feedback, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
  submittedAt: row.submitted_at === null ? null : new Date(row.submitted_at).toISOString(),
  publishedAt: row.published_at === null ? null : new Date(row.published_at).toISOString(), publishedBy: row.published_by });
const live = row => ({ announcementAr: row.announcement_ar, announcementEn: row.announcement_en, announcementEnabled: row.announcement_enabled === 1,
  liveNow: row.live_now === 1, revision: row.revision, updatedAt: new Date(row.updated_at).toISOString() });

async function inputJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase() !== 'application/json' || request.headers.has('Content-Encoding')) fail('json_required', 415);
  const declared = request.headers.get('Content-Length');
  if (declared && (!/^\d+$/.test(declared) || Number(declared) > 8192)) fail('request_too_large', 413);
  const reader = request.body?.getReader();
  if (!reader) fail('invalid_json');
  let size = 0;
  const chunks = [];
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 8192) fail('request_too_large', 413);
      chunks.push(value);
    }
  } finally { await reader.cancel().catch(() => {}); }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
  try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { fail('invalid_json'); }
}

/** The Worker authenticates staff and checks CSRF before invoking mutations. */
export function createNewsroomAnnouncements({ now = Date.now } = {}) {
  const handle = async (request, env, identity) => {
    const url = new URL(request.url), endpoint = url.pathname.replace(/\/$/, '');
    if (endpoint !== base && !endpoint.startsWith(base + '/')) return null;
    try {
      if (url.search) fail('invalid_query');
      if (!['owner', 'admin'].includes(identity?.newsroomRole) || typeof identity.email !== 'string' || !emailPattern.test(identity.email)) fail('access_denied', 403);
      if (!env.CMS_DB?.prepare || !env.CMS_DB?.batch) fail('newsroom_setup_required', 503);
      const db = env.CMS_DB;
      const query = (sql, ...values) => db.prepare(sql).bind(...values);
      const isOwner = isNewsroomOwner(identity);
      if (identity.newsroomRole === 'owner' && !isOwner) fail('access_denied', 403);
      const primaryOwner = isOwner && identity.email === ADMIN_EMAIL;
      const current = primaryOwner ? null : await query('SELECT role,active,can_publish_announcements FROM newsroom_memberships WHERE email=?', identity.email).first();
      if (!primaryOwner && (!current || current.active !== 1 || current.role !== identity.newsroomRole)) fail('access_denied', 403);
      const canPublish = isOwner || identity.newsroomCanPublishAnnouncements === true && current?.can_publish_announcements === 1;
      const guard = publish => primaryOwner ? { sql: '1', args: [] } : {
        sql: `EXISTS(SELECT 1 FROM newsroom_memberships WHERE email=? AND active=1 AND role=?${publish && !isOwner ? ' AND can_publish_announcements=1' : ''})`,
        args: [identity.email, identity.newsroomRole],
      };
      const settings = async () => {
        const row = await query('SELECT * FROM newsroom_settings WHERE id=1').first();
        if (!row) fail('newsroom_setup_required', 503);
        return row;
      };
      const get = async id => {
        const row = await query('SELECT * FROM newsroom_announcements WHERE id=?', id).first();
        if (!row || !isOwner && row.author_email !== identity.email) fail('newsroom_announcement_not_found', 404);
        return row;
      };
      const audit = (id, token, action, at) => query(`INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at)
        SELECT ?,?,?,'announcement',id,revision,? FROM newsroom_announcements WHERE id=? AND mutation_token=?`,
      crypto.randomUUID(), identity.email, action, at, id, token);
      const owners = async () => [ADMIN_EMAIL];
      const notifications = (row, token, event, recipients, at, feedback = '') => [...new Set(recipients)].map(recipient => query(`INSERT INTO newsroom_notifications
        (id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at)
        SELECT ?,?,?,?,?,?,?,?,? FROM newsroom_announcements WHERE id=? AND mutation_token=? ON CONFLICT(dedupe_key) DO NOTHING`,
      crypto.randomUUID(), `announcement:${row.id}:${row.revision + 1}:${event}:${recipient}`, recipient, event,
      JSON.stringify({ announcementId: row.id, title: row.announcement_en || row.announcement_ar || 'Announcement',
        announcementAr: row.announcement_ar, announcementEn: row.announcement_en, announcementEnabled: row.announcement_enabled === 1,
        liveNow: row.live_now === 1, actor: identity.email, feedback, revision: row.revision + 1 }), 'ar', at, at, at, row.id, token));
      const save = async statements => {
        const results = await db.batch(statements);
        if (!results[0]?.results?.length) fail('revision_conflict', 409);
        return results;
      };
      if (endpoint === base) {
        if (request.method === 'GET') {
          const result = isOwner
            ? await query('SELECT * FROM newsroom_announcements ORDER BY updated_at DESC,id DESC LIMIT 100').all()
            : await query('SELECT * FROM newsroom_announcements WHERE author_email=? ORDER BY updated_at DESC,id DESC LIMIT 100', identity.email).all();
          return respond({ announcements: result.results.map(announcement), live: live(await settings()), canPublish });
        }
        if (request.method !== 'POST') fail('method_not_allowed', 405);
        const input = await inputJson(request); fields(input, draftFields);
        const value = content(input), id = crypto.randomUUID(), token = crypto.randomUUID(), at = now(), access = guard(false);
        await save([query(`INSERT INTO newsroom_announcements(id,author_email,announcement_ar,announcement_en,announcement_enabled,live_now,live_revision,created_at,updated_at,mutation_token)
          SELECT ?,?,?,?,?,?,?,?,?,? FROM newsroom_settings WHERE id=1 AND ${access.sql} RETURNING id`,
        id, identity.email, value.announcementAr, value.announcementEn, Number(value.announcementEnabled), Number(value.liveNow), value.liveRevision, at, at, token, ...access.args),
        audit(id, token, 'announcement_created', at)]);
        return respond({ announcement: announcement(await get(id)) }, 201);
      }
      const match = new RegExp(`^${base}/([a-f0-9-]{36})(?:/(submit|publish|return))?$`).exec(endpoint);
      if (!match) fail('not_found', 404);
      const [, id, action] = match;
      const row = await get(id);
      if (!action && request.method === 'GET') return respond({ announcement: announcement(row) });
      if (request.method !== (action ? 'POST' : 'PUT')) fail('method_not_allowed', 405);
      const input = await inputJson(request);
      fields(input, action === 'return' ? ['revision', 'feedback'] : action === 'publish' ? ['revision', 'liveRevision'] : action ? ['revision'] : [...draftFields, 'revision']);
      revision(input.revision);
      if (row.revision !== input.revision) fail('revision_conflict', 409);
      if (row.state === 'published') fail('newsroom_announcement_state_invalid', 409);
      const token = crypto.randomUUID(), at = now();
      if (!action) {
        if (row.author_email !== identity.email) fail('access_denied', 403);
        if (!['draft', 'changes_requested'].includes(row.state)) fail('newsroom_announcement_state_invalid', 409);
        const value = content(input), access = guard(false);
        await save([query(`UPDATE newsroom_announcements SET announcement_ar=?,announcement_en=?,announcement_enabled=?,live_now=?,live_revision=?,state='draft',revision=revision+1,updated_at=?,mutation_token=?
          WHERE id=? AND author_email=? AND revision=? AND state IN ('draft','changes_requested') AND EXISTS(SELECT 1 FROM newsroom_settings WHERE id=1) AND ${access.sql} RETURNING id`,
        value.announcementAr, value.announcementEn, Number(value.announcementEnabled), Number(value.liveNow), value.liveRevision, at, token, id, identity.email, input.revision, ...access.args),
        audit(id, token, 'announcement_saved', at)]);
      } else if (action === 'submit') {
        if (row.author_email !== identity.email) fail('access_denied', 403);
        if (!['draft', 'changes_requested'].includes(row.state)) fail('newsroom_announcement_state_invalid', 409);
        complete(row);
        const access = guard(false);
        await save([query(`UPDATE newsroom_announcements SET state='in_review',revision=revision+1,submitted_at=?,updated_at=?,mutation_token=?
          WHERE id=? AND author_email=? AND revision=? AND state IN ('draft','changes_requested') AND ${access.sql} RETURNING id`,
        at, at, token, id, identity.email, input.revision, ...access.args), audit(id, token, 'announcement_submitted', at),
        ...notifications(row, token, 'announcement_submitted', await owners(), at)]);
      } else if (action === 'return') {
        if (!isOwner) fail('access_denied', 403);
        if (row.state !== 'in_review') fail('newsroom_announcement_state_invalid', 409);
        const feedback = cleanText(input.feedback, 2000);
        if (!feedback) fail('newsroom_announcement_feedback_required');
        const access = guard(false);
        await save([query(`UPDATE newsroom_announcements SET state='changes_requested',feedback=?,revision=revision+1,updated_at=?,mutation_token=?
          WHERE id=? AND revision=? AND state='in_review' AND ${access.sql} RETURNING id`, feedback, at, token, id, input.revision, ...access.args),
        audit(id, token, 'announcement_changes_requested', at), ...notifications(row, token, 'announcement_changes_requested', [row.author_email], at, feedback)]);
      } else {
        if (!canPublish) fail('newsroom_announcement_publish_forbidden', 403);
        if (row.author_email !== identity.email && row.state !== 'in_review') fail('newsroom_announcement_state_invalid', 409);
        complete(row);
        const liveRevision = revision(input.liveRevision), access = guard(true);
        await save([query(`UPDATE newsroom_announcements SET state='published',revision=revision+1,published_at=?,published_by=?,updated_at=?,mutation_token=?
          WHERE id=? AND revision=? AND state IN ('draft','in_review','changes_requested') AND EXISTS(SELECT 1 FROM newsroom_settings WHERE id=1 AND revision=?) AND ${access.sql} RETURNING id`,
        at, identity.email, at, token, id, input.revision, liveRevision, ...access.args),
        query(`UPDATE newsroom_settings SET announcement_ar=?,announcement_en=?,announcement_enabled=?,live_now=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=?
          WHERE id=1 AND revision=? AND EXISTS(SELECT 1 FROM newsroom_announcements WHERE id=? AND mutation_token=?) RETURNING id`,
        row.announcement_ar, row.announcement_en, row.announcement_enabled, row.live_now, at, identity.email, token, liveRevision, id, token),
        audit(id, token, 'announcement_published', at), ...notifications(row, token, 'announcement_published', [row.author_email, ...await owners()], at)]);
        return respond({ announcement: announcement(await get(id)), live: live(await settings()) });
      }
      return respond({ announcement: announcement(await get(id)) });
    } catch (error) {
      if (error instanceof CmsError) throw error;
      if (/UNIQUE constraint failed/i.test(String(error?.message || ''))) fail('revision_conflict', 409);
      fail('newsroom_announcements_unavailable', 503);
    }
  };
  return { handle };
}

const announcements = createNewsroomAnnouncements();
export const handleNewsroomAnnouncements = (request, env, identity) => announcements.handle(request, env, identity);
