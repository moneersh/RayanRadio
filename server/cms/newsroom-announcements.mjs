import { ADMIN_EMAIL } from './auth.mjs';
import { CmsError } from './errors.mjs';
import { isNewsroomOwner } from './newsroom-access.mjs';
import { prepareAnnouncementTranslation } from './announcement-translation.mjs';
import { detectArticleLanguage } from '../../shared/article-language.mjs';
import { liveStreamAnnouncementText } from '../../shared/newsroom-announcement.mjs';
import { hasNewsroomCapability, roleCapabilitySql } from './newsroom-roles.mjs';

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
const draftFields = ['name', 'kind', 'streamUrl', 'text', 'announcementAr', 'announcementEn', 'announcementEnabled', 'liveNow', 'liveRevision', 'durationMinutes'];
const nameText = value => {
  const name = cleanText(value, 120);
  if (!name || /[\r\n\t]/.test(name)) fail('newsroom_announcement_name_required');
  return name;
};
const sourceText = value => {
  cleanText(value, 500);
  return value;
};
const translation = row => ({ sourceText: row.source_text, sourceLanguage: row.source_language,
  announcementAr: row.announcement_ar, announcementEn: row.announcement_en, translationStatus: row.translation_status });
const fallbackTranslation = text => {
  const language = detectArticleLanguage(text);
  return { sourceText: text, sourceLanguage: language,
    announcementAr: language === 'ar' ? text : '', announcementEn: language === 'en' ? text : '',
    translationStatus: !text.trim() ? 'empty' : language ? 'failed' : 'unknown' };
};
const preparedTranslation = (text, result) => {
  if (!object(result) || result.sourceText !== text || ![null, 'ar', 'en'].includes(result.sourceLanguage)
    || !['empty', 'unknown', 'current', 'failed'].includes(result.translationStatus)) throw Error('translation_invalid');
  sourceText(result.announcementAr); sourceText(result.announcementEn);
  if (result.sourceLanguage && result[result.sourceLanguage === 'ar' ? 'announcementAr' : 'announcementEn'] !== text
    || result.translationStatus === 'current' && (!result.sourceLanguage || !result.announcementAr.trim() || !result.announcementEn.trim())) throw Error('translation_invalid');
  return { sourceText: text, sourceLanguage: result.sourceLanguage, announcementAr: result.announcementAr,
    announcementEn: result.announcementEn, translationStatus: result.translationStatus };
};
const complete = row => {
  if (row.announcement_enabled === 1 && (row.translation_status !== 'current' || !row.announcement_ar.trim() || !row.announcement_en.trim())) fail('newsroom_announcement_translation_required');
};
const expired = (row, at) => row.expires_at != null && row.expires_at <= at;
const ownsLiveSettings = (row, settings, at) => row.state === 'published' && row.deleted_at === null && row.unpublished_at === null
  && !expired(row, at) && !expired(settings, at) && row.mutation_token === settings.mutation_token;
const announcement = (row, settings, at) => ({ id: row.id, authorEmail: row.author_email, name: row.name, kind: row.kind, streamUrl: row.stream_url, ...translation(row),
  ...(row.translation_status === 'failed' ? { translationError: 'announcement_translation_failed' } : {}),
  announcementEnabled: row.announcement_enabled === 1, liveNow: row.live_now === 1, durationMinutes: row.duration_minutes,
  expiresAt: row.expires_at === null ? null : new Date(row.expires_at).toISOString(),
  state: row.unpublished_at !== null ? 'unpublished' : row.state === 'published' && expired(row, at) ? 'expired' : row.state, revision: row.revision,
  isLive: ownsLiveSettings(row, settings, at), unpublishedAt: row.unpublished_at === null ? null : new Date(row.unpublished_at).toISOString(),
  liveRevision: row.live_revision, feedback: row.feedback, createdAt: new Date(row.created_at).toISOString(), updatedAt: new Date(row.updated_at).toISOString(),
  submittedAt: row.submitted_at === null ? null : new Date(row.submitted_at).toISOString(),
  publishedAt: row.published_at === null ? null : new Date(row.published_at).toISOString(), publishedBy: row.published_by });
const live = (row, at) => ({ announcementAr: row.announcement_ar, announcementEn: row.announcement_en, announcementEnabled: row.announcement_enabled === 1 && !expired(row, at),
  liveNow: row.live_now === 1 && !expired(row, at), expiresAt: row.expires_at === null ? null : new Date(row.expires_at).toISOString(),
  revision: row.revision, updatedAt: new Date(row.updated_at).toISOString() });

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
export function createNewsroomAnnouncements({ now = Date.now, translate = prepareAnnouncementTranslation, logger = console } = {}) {
  const content = async (input, env, current) => {
    const durationMinutes = Object.hasOwn(input, 'durationMinutes') ? input.durationMinutes : current?.duration_minutes ?? null;
    if (durationMinutes !== null && (!Number.isSafeInteger(durationMinutes) || durationMinutes < 1 || durationMinutes > 525600)) fail('newsroom_announcement_invalid');
    const kind = input.kind ?? current?.kind ?? 'general';
    if (!['general', 'livestream'].includes(kind)) fail('newsroom_announcement_invalid');
    const value = { kind, streamUrl: '', announcementEnabled: input.announcementEnabled, liveNow: input.liveNow, liveRevision: revision(input.liveRevision), durationMinutes };
    if (kind === 'livestream') {
      if (['text','announcementAr','announcementEn','announcementEnabled','liveNow'].some(key => Object.hasOwn(input, key))) fail('newsroom_announcement_stream_only');
      const prepared = liveStreamAnnouncementText(input.streamUrl);
      if (!prepared) fail('newsroom_announcement_stream_url_invalid');
      return { ...value, ...prepared, name: nameText(input.name), announcementEnabled: true, liveNow: true,
        sourceText: prepared.announcementEn, sourceLanguage: 'en', translationStatus: 'current' };
    }
    if (Object.hasOwn(input, 'streamUrl')) fail('newsroom_announcement_invalid');
    if (typeof value.announcementEnabled !== 'boolean' || typeof value.liveNow !== 'boolean') fail('newsroom_announcement_invalid');
    if (Object.hasOwn(input, 'text')) {
      if (Object.hasOwn(input, 'announcementAr') || Object.hasOwn(input, 'announcementEn')) fail('newsroom_announcement_invalid');
      const name = nameText(input.name), text = sourceText(input.text);
      let prepared;
      try { prepared = preparedTranslation(text, await translate(env.AI, text, { current: current ? translation(current) : null, logger })); }
      catch { prepared = fallbackTranslation(text); }
      return { ...value, ...prepared, name };
    }
    const announcementAr = cleanText(input.announcementAr, 500), announcementEn = cleanText(input.announcementEn, 500);
    const text = announcementEn || announcementAr;
    return { ...value, announcementAr, announcementEn,
      name: input.name === undefined ? current?.name || text.slice(0, 120).replace(/[\r\n\t]/g, ' ') || 'Announcement' : nameText(input.name),
      sourceText: text, sourceLanguage: announcementEn ? 'en' : announcementAr ? 'ar' : null,
      translationStatus: announcementAr && announcementEn ? 'current' : text ? 'unknown' : 'empty' };
  };
  const handle = async (request, env, identity) => {
    const url = new URL(request.url), endpoint = url.pathname.replace(/\/$/, '');
    if (endpoint !== base && !endpoint.startsWith(base + '/')) return null;
    try {
      if (url.search) fail('invalid_query');
      if (typeof identity?.email !== 'string' || !emailPattern.test(identity.email)) fail('access_denied', 403);
      if (!env.CMS_DB?.prepare || !env.CMS_DB?.batch) fail('newsroom_setup_required', 503);
      const db = env.CMS_DB;
      const query = (sql, ...values) => db.prepare(sql).bind(...values);
      const isOwner = isNewsroomOwner(identity);
      if (identity.newsroomRole === 'owner' && !isOwner) fail('access_denied', 403);
      const capable = suffix => hasNewsroomCapability(identity, 'newsroom.announcements.' + suffix);
      const combine = (parts, operator = 'AND') => ({ sql: parts.map(part => '(' + part.sql + ')').join(' ' + operator + ' '), args: parts.flatMap(part => part.args) });
      const capabilityGuard = (suffix, publish = false) => roleCapabilitySql(identity, 'newsroom.announcements.' + suffix, { publishFlag: publish ? 'announcements' : false });
      const manage = capable('manage') && Boolean(await query('SELECT 1 AS allowed WHERE ' + capabilityGuard('manage').sql, ...capabilityGuard('manage').args).first());
      const readGuard = combine(['read','live','manage'].map(suffix => capabilityGuard(suffix)), 'OR');
      if (!['read','live','manage'].some(capable) || !await query('SELECT 1 AS allowed WHERE ' + readGuard.sql, ...readGuard.args).first()) fail('access_denied', 403);
      const currentGrant = isOwner || (await query('SELECT can_publish_announcements FROM newsroom_memberships WHERE email=?', identity.email).first())?.can_publish_announcements === 1;
      const canPublish = isOwner || identity.newsroomCanPublishAnnouncements === true && currentGrant && (capable('publish') || capable('live'));
      const guard = (kind, publish = false, other = false, editing = false) => combine([
        capabilityGuard(!publish && editing && manage ? 'manage' : kind === 'livestream' && !capable(publish ? 'publish' : 'create') ? 'live' : publish ? 'publish' : 'create', publish),
        ...(other ? [capabilityGuard('manage')] : []),
      ]);
      const creatableKind = kind => isOwner || capable('create') || kind === 'livestream' && capable('live');
      const editableKind = kind => manage || creatableKind(kind);
      const publishableKind = kind => canPublish && (isOwner || capable('publish') || kind === 'livestream' && capable('live'));
      const authorize = async access => { if (!await query('SELECT 1 AS allowed WHERE ' + access.sql, ...access.args).first()) fail('access_denied', 403); };
      const settings = async () => {
        const row = await query('SELECT * FROM newsroom_settings WHERE id=1').first();
        if (!row) fail('newsroom_setup_required', 503);
        return row;
      };
      const get = async id => {
        const visibility = capabilityGuard('manage');
        const row = await query(`SELECT * FROM newsroom_announcements WHERE id=? AND deleted_at IS NULL AND (${readGuard.sql}) AND (author_email=? OR ${visibility.sql})`, id, ...readGuard.args, identity.email, ...visibility.args).first();
        if (!row || !manage && row.author_email !== identity.email || !editableKind(row.kind) && !capable('read')) fail('newsroom_announcement_not_found', 404);
        return row;
      };
      const view = (row, savedLive, at) => {
        const own = row.author_email === identity.email, mutable = editableKind(row.kind) && (own || manage);
        const isLive = ownsLiveSettings(row, savedLive, at);
        const active = row.state === 'published' && row.unpublished_at === null && !expired(row, at);
        const draft = ['draft','changes_requested'].includes(row.state) || row.state === 'published' && !active;
        const actions = [];
        if (mutable && !active && (draft || manage && row.state === 'in_review')) actions.push('update');
        if (mutable && own && !isOwner && draft) actions.push('submit');
        if (mutable && !active && publishableKind(row.kind) && (own || manage)) actions.push('publish');
        if (manage && row.state === 'in_review') actions.push('return');
        if (mutable && isLive && publishableKind(row.kind)) actions.push('unpublish');
        if (mutable && !isLive) actions.push('delete');
        return { ...announcement(row, savedLive, at), availableActions: actions };
      };
      const audit = (id, token, action, at) => query(`INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at)
        SELECT ?,?,?,'announcement',id,revision,? FROM newsroom_announcements WHERE id=? AND mutation_token=?`,
      crypto.randomUUID(), identity.email, action, at, id, token);
      const owners = async () => [ADMIN_EMAIL];
      const notifications = (row, token, event, recipients, at, feedback = '', expiresAt = row.expires_at) => [...new Set(recipients)].map(recipient => query(`INSERT INTO newsroom_notifications
        (id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at)
        SELECT ?,?,?,?,?,?,?,?,? FROM newsroom_announcements WHERE id=? AND mutation_token=? ON CONFLICT(dedupe_key) DO NOTHING`,
      crypto.randomUUID(), `announcement:${row.id}:${row.revision + 1}:${event}:${recipient}`, recipient, event,
      JSON.stringify({ announcementId: row.id, title: row.name || row.announcement_en || row.announcement_ar || 'Announcement',
        announcementAr: row.announcement_ar, announcementEn: row.announcement_en, announcementEnabled: row.announcement_enabled === 1,
        liveNow: row.live_now === 1, durationMinutes: row.duration_minutes, expiresAt: expiresAt === null ? null : new Date(expiresAt).toISOString(),
        actor: identity.email, feedback, revision: row.revision + 1 }), 'ar', at, at, at, row.id, token));
      const save = async statements => {
        const results = await db.batch(statements);
        if (!results[0]?.results?.length) fail('revision_conflict', 409);
        return results;
      };
      if (endpoint === base) {
        if (request.method === 'GET') {
          const visibility = capabilityGuard('manage');
          const result = await query(`SELECT * FROM newsroom_announcements WHERE deleted_at IS NULL AND (${readGuard.sql}) AND (author_email=? OR ${visibility.sql}) ORDER BY updated_at DESC,id DESC LIMIT 100`, ...readGuard.args, identity.email, ...visibility.args).all();
          const savedLive = await settings();
          const at = now();
          return respond({ announcements: result.results.map(row => view(row, savedLive, at)), live: live(savedLive, at), canPublish });
        }
        if (request.method !== 'POST') fail('method_not_allowed', 405);
        const input = await inputJson(request); fields(input, draftFields);
        const kind = input.kind ?? 'general';
        if (!creatableKind(kind)) fail('access_denied', 403);
        const access = guard(kind); await authorize(access);
        const value = await content(input, env), id = crypto.randomUUID(), token = crypto.randomUUID(), at = now();
        await save([query(`INSERT INTO newsroom_announcements(id,author_email,name,kind,stream_url,source_text,source_language,translation_status,announcement_ar,announcement_en,announcement_enabled,live_now,live_revision,duration_minutes,created_at,updated_at,mutation_token)
          SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? FROM newsroom_settings WHERE id=1 AND ${access.sql} RETURNING id`,
        id, identity.email, value.name, value.kind, value.streamUrl, value.sourceText, value.sourceLanguage, value.translationStatus, value.announcementAr, value.announcementEn, Number(value.announcementEnabled), Number(value.liveNow), value.liveRevision, value.durationMinutes, at, at, token, ...access.args),
        audit(id, token, 'announcement_created', at)]);
        return respond({ announcement: view(await get(id), await settings(), now()) }, 201);
      }
      const match = new RegExp(`^${base}/([a-f0-9-]{36})(?:/(submit|publish|return|unpublish))?$`).exec(endpoint);
      if (!match) fail('not_found', 404);
      const [, id, action] = match;
      const row = await get(id);
      if (!action && request.method === 'GET') return respond({ announcement: view(row, await settings(), now()) });
      const deleting = !action && request.method === 'DELETE';
      if (!deleting && request.method !== (action ? 'POST' : 'PUT')) fail('method_not_allowed', 405);
      if (action === 'submit' && isOwner) fail('newsroom_announcement_owner_submit_forbidden', 403);
      const other = row.author_email !== identity.email;
      if (action !== 'return' && !editableKind(row.kind) || other && !manage) fail('access_denied', 403);
      const input = await inputJson(request);
      fields(input, deleting ? ['revision'] : action === 'return' ? ['revision', 'feedback'] : ['publish', 'unpublish'].includes(action) ? ['revision', 'liveRevision'] : action ? ['revision'] : [...draftFields, 'revision']);
      revision(input.revision);
      if (row.revision !== input.revision) fail('revision_conflict', 409);
      const token = crypto.randomUUID(), at = now();
      if (row.state === 'published' && row.unpublished_at === null && !expired(row, at) && !deleting && action !== 'unpublish') fail('newsroom_announcement_state_invalid', 409);
      if (deleting) {
        const savedLive = await settings();
        if (ownsLiveSettings(row, savedLive, at)) fail('newsroom_announcement_unpublish_first', 409);
        const access = guard(row.kind, false, other, true);
        await save([query(`UPDATE newsroom_announcements SET deleted_at=?,revision=revision+1,updated_at=?,mutation_token=?
          WHERE id=? AND revision=? AND deleted_at IS NULL
            AND NOT (state='published' AND unpublished_at IS NULL AND (expires_at IS NULL OR expires_at>?)
              AND EXISTS(SELECT 1 FROM newsroom_settings WHERE id=1 AND mutation_token=? AND (expires_at IS NULL OR expires_at>?)))
            AND ${access.sql} RETURNING id`, at, at, token, id, input.revision, at, row.mutation_token, at, ...access.args),
        audit(id, token, 'announcement_deleted', at), ...notifications(row, token, 'announcement_deleted', [row.author_email, ...await owners()], at)]);
        return respond({ deleted: true, id });
      }
      if (!action) {
        if (!['draft', 'changes_requested'].includes(row.state) && !(manage && row.state === 'in_review') && row.unpublished_at === null && !expired(row, at)) fail('newsroom_announcement_state_invalid', 409);
        const kind = input.kind ?? row.kind;
        if (!editableKind(kind)) fail('access_denied', 403);
        const access = combine([guard(row.kind, false, other, true), guard(kind, false, other, true)]); await authorize(access);
        const value = await content(input, env, row);
        await save([query(`UPDATE newsroom_announcements SET name=?,kind=?,stream_url=?,source_text=?,source_language=?,translation_status=?,announcement_ar=?,announcement_en=?,announcement_enabled=?,live_now=?,live_revision=?,duration_minutes=?,state='draft',unpublished_at=NULL,expires_at=NULL,revision=revision+1,updated_at=?,mutation_token=?
          WHERE id=? AND revision=? AND (state IN ('draft','changes_requested'${manage ? ",'in_review'" : ''}) OR (state='published' AND (unpublished_at IS NOT NULL OR expires_at<=?))) AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM newsroom_settings WHERE id=1) AND ${access.sql} RETURNING id`,
        value.name, value.kind, value.streamUrl, value.sourceText, value.sourceLanguage, value.translationStatus, value.announcementAr, value.announcementEn, Number(value.announcementEnabled), Number(value.liveNow), value.liveRevision, value.durationMinutes, at, token, id, input.revision, at, ...access.args),
        audit(id, token, 'announcement_saved', at)]);
      } else if (action === 'submit') {
        if (row.author_email !== identity.email) fail('access_denied', 403);
        if (!['draft', 'changes_requested'].includes(row.state) && row.unpublished_at === null && !expired(row, at)) fail('newsroom_announcement_state_invalid', 409);
        complete(row);
        const access = guard(row.kind, false, false, true);
        await save([query(`UPDATE newsroom_announcements SET state='in_review',unpublished_at=NULL,expires_at=NULL,revision=revision+1,submitted_at=?,updated_at=?,mutation_token=?
          WHERE id=? AND author_email=? AND revision=? AND (state IN ('draft','changes_requested') OR (state='published' AND (unpublished_at IS NOT NULL OR expires_at<=?))) AND deleted_at IS NULL AND ${access.sql} RETURNING id`,
        at, at, token, id, identity.email, input.revision, at, ...access.args), audit(id, token, 'announcement_submitted', at),
        ...notifications(row, token, 'announcement_submitted', await owners(), at, '', null)]);
      } else if (action === 'return') {
        if (!manage) fail('access_denied', 403);
        if (row.state !== 'in_review') fail('newsroom_announcement_state_invalid', 409);
        const feedback = cleanText(input.feedback, 2000);
        if (!feedback) fail('newsroom_announcement_feedback_required');
        const access = capabilityGuard('manage');
        await save([query(`UPDATE newsroom_announcements SET state='changes_requested',expires_at=NULL,feedback=?,revision=revision+1,updated_at=?,mutation_token=?
          WHERE id=? AND revision=? AND state='in_review' AND deleted_at IS NULL AND ${access.sql} RETURNING id`, feedback, at, token, id, input.revision, ...access.args),
        audit(id, token, 'announcement_changes_requested', at), ...notifications(row, token, 'announcement_changes_requested', [row.author_email], at, feedback)]);
      } else if (action === 'unpublish') {
        if (!publishableKind(row.kind)) fail('newsroom_announcement_publish_forbidden', 403);
        const savedLive = await settings();
        if (!ownsLiveSettings(row, savedLive, at)) fail('newsroom_announcement_not_live', 409);
        const liveRevision = revision(input.liveRevision), access = guard(row.kind, true, other);
        await save([query(`UPDATE newsroom_announcements SET unpublished_at=?,revision=revision+1,updated_at=?,mutation_token=?
          WHERE id=? AND revision=? AND state='published' AND unpublished_at IS NULL AND deleted_at IS NULL AND (expires_at IS NULL OR expires_at>?)
            AND EXISTS(SELECT 1 FROM newsroom_settings WHERE id=1 AND revision=? AND mutation_token=? AND (expires_at IS NULL OR expires_at>?)) AND ${access.sql} RETURNING id`,
        at, at, token, id, input.revision, at, liveRevision, row.mutation_token, at, ...access.args),
        query(`UPDATE newsroom_settings SET announcement_enabled=0,live_now=0,expires_at=NULL,revision=revision+1,updated_at=?,updated_by=?,mutation_token=?
          WHERE id=1 AND revision=? AND mutation_token=? AND EXISTS(SELECT 1 FROM newsroom_announcements WHERE id=? AND mutation_token=?) RETURNING id`,
        at, identity.email, token, liveRevision, row.mutation_token, id, token),
        audit(id, token, 'announcement_unpublished', at), ...notifications(row, token, 'announcement_unpublished', [row.author_email, ...await owners()], at)]);
        const latest = await settings();
        return respond({ announcement: view(await get(id), latest, now()), live: live(latest, now()) });
      } else {
        if (!publishableKind(row.kind)) fail('newsroom_announcement_publish_forbidden', 403);
        complete(row);
        const liveRevision = revision(input.liveRevision), access = guard(row.kind, true, other);
        // A livestream-only publisher cannot replace another person's alert, or a general banner.
        const slot = capable('publish') ? { sql: '1', args: [] } : {
          sql: `(announcement_enabled=0 AND live_now=0 OR expires_at IS NOT NULL AND expires_at<=? OR EXISTS(SELECT 1 FROM newsroom_announcements live_source WHERE live_source.mutation_token=newsroom_settings.mutation_token AND live_source.kind='livestream' AND live_source.author_email=? AND live_source.deleted_at IS NULL AND live_source.unpublished_at IS NULL))`,
          args: [at, identity.email],
        };
        if (!await query(`SELECT 1 AS allowed FROM newsroom_settings WHERE id=1 AND ${slot.sql}`, ...slot.args).first()) fail('newsroom_announcement_live_slot_restricted', 409);
        const expiresAt = row.duration_minutes === null ? null : at + row.duration_minutes * 60000;
        await save([query(`UPDATE newsroom_announcements SET state='published',unpublished_at=NULL,expires_at=?,revision=revision+1,published_at=?,published_by=?,updated_at=?,mutation_token=?
          WHERE id=? AND revision=? AND (state IN ('draft','in_review','changes_requested') OR (state='published' AND (unpublished_at IS NOT NULL OR expires_at<=?))) AND deleted_at IS NULL AND EXISTS(SELECT 1 FROM newsroom_settings WHERE id=1 AND revision=? AND ${slot.sql}) AND ${access.sql} RETURNING id`,
        expiresAt, at, identity.email, at, token, id, input.revision, at, liveRevision, ...slot.args, ...access.args),
        query(`UPDATE newsroom_settings SET announcement_ar=?,announcement_en=?,announcement_enabled=?,live_now=?,expires_at=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=?
          WHERE id=1 AND revision=? AND EXISTS(SELECT 1 FROM newsroom_announcements WHERE id=? AND mutation_token=?) RETURNING id`,
        row.announcement_ar, row.announcement_en, row.announcement_enabled, row.live_now, expiresAt, at, identity.email, token, liveRevision, id, token),
        audit(id, token, 'announcement_published', at), ...notifications(row, token, 'announcement_published', [row.author_email, ...await owners()], at, '', expiresAt)]);
        const latest = await settings();
        return respond({ announcement: view(await get(id), latest, now()), live: live(latest, now()) });
      }
      return respond({ announcement: view(await get(id), await settings(), now()) });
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
