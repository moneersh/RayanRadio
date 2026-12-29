import { CmsError } from './errors.mjs';
import { directBreakingApprovalSql } from './newsroom-publishing-policy.mjs';
import { scheduledPublicationAuthoritySql } from './newsroom-roles.mjs';
import { articleMarkdownPlainText } from '../../shared/article-markdown.mjs';
import { detectArticleLanguage } from '../../shared/article-language.mjs';
import { translateArticle } from './publishing-translation.mjs';

const CHANNELS = ['website', 'facebook', 'instagram'];
const FIELDS = ['title', 'slug', 'summary', 'body', 'imageUrl', 'author', 'facebookCaption', 'instagramCaption', 'channels', 'removeAt'];
const DAY = 86400000;
const LEASE_MS = 120000;
// Tick and cleanup share a minute invocation: three jobs each fit the 50-query
// D1 request budget, including bounded stale-lease and cancellation batches.
const JOBS_PER_RUN = 3;
const SCHEMA_PROBE_MS = 3000;
// WHERE 0 validates the required schema without reading any publication or audit data.
const SCHEMA_PROBE = `SELECT p.id,p.revision,p.title,p.slug,p.summary,p.body,p.image_url,p.author,p.facebook_caption,p.instagram_caption,
  p.source_language,p.translation_language,p.translated_title,p.translated_summary,p.translated_body,p.translated_author,p.translation_status,p.translation_source_hash,
  p.channels_json,p.state,p.scheduled_at,p.remove_at,p.deleted_at,p.approved_revision,p.approved_at,p.approved_by,p.created_at,p.updated_at,p.updated_by,p.mutation_token,
  d.id,d.post_id,d.channel,d.status,d.attempts,d.next_attempt_at,d.lease_token,d.lease_until,d.external_id,d.public_url,d.container_id,
  d.error_code,d.published_at,d.created_at,d.updated_at,d.mutation_token,a.id,a.post_id,a.delivery_id,a.revision,a.actor,a.action,a.code,a.at,
  r.delivery_id,r.due_at,r.status,r.attempts,r.next_attempt_at,r.lease_token,r.lease_until,r.error_code,r.removed_at,r.created_at,r.updated_at,r.mutation_token,
  h.id,h.post_id,h.revision,h.actor,h.archived_at,h.snapshot_json
  FROM cms_publishing_posts p LEFT JOIN cms_publishing_deliveries d ON d.post_id=p.id
  LEFT JOIN cms_publishing_audit a ON a.post_id=p.id LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id
  LEFT JOIN cms_publishing_delivery_history h ON h.post_id=p.id WHERE 0`;
const REMOVAL_SELECT = `r.due_at AS expires_at,r.status AS removal_status,r.removed_at,r.attempts AS removal_attempts,r.error_code AS removal_error`;
const VISIBLE_WEBSITE = `p.deleted_at IS NULL AND (p.remove_at IS NULL OR p.remove_at>?) AND (r.delivery_id IS NULL OR r.status='cancelled' OR (r.due_at>? AND r.status NOT IN ('removed','processing','uncertain')))`;
const REUSABLE_CANCELLED = `(state='cancelled' OR (state='scheduled' AND EXISTS(SELECT 1 FROM cms_publishing_deliveries d WHERE d.post_id=cms_publishing_posts.id)))
  AND NOT EXISTS(SELECT 1 FROM cms_publishing_deliveries d LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id
    WHERE d.post_id=cms_publishing_posts.id AND NOT (
      (d.status='cancelled' AND d.published_at IS NULL AND d.external_id IS NULL AND r.delivery_id IS NULL)
      OR (d.status='published' AND d.published_at IS NOT NULL AND d.external_id IS NOT NULL AND r.status='removed' AND r.removed_at IS NOT NULL)))`;
const UNPUBLISHABLE = ` AND EXISTS(SELECT 1 FROM cms_publishing_deliveries d WHERE d.post_id=cms_publishing_posts.id
    AND d.status='published' AND d.published_at IS NOT NULL AND d.external_id IS NOT NULL)
  AND NOT EXISTS(SELECT 1 FROM cms_publishing_deliveries d WHERE d.post_id=cms_publishing_posts.id
    AND (d.status IN ('processing','uncertain') OR (d.status='published' AND (d.published_at IS NULL OR d.external_id IS NULL))))
  AND NOT EXISTS(SELECT 1 FROM cms_publishing_removals r JOIN cms_publishing_deliveries d ON d.id=r.delivery_id
    WHERE d.post_id=cms_publishing_posts.id AND r.status IN ('processing','uncertain'))`;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (code, status = 400) => { throw new CmsError(`publishing_${code}`, status); };
const iso = value => value === null || value === undefined ? null : new Date(value).toISOString();
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const validSlug = value => typeof value === 'string' && value.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);
const opposite = language => language === 'ar' ? 'en' : language === 'en' ? 'ar' : null;
const sourceText = value => ({ title: value.title, summary: value.summary || '', body: value.body, author: value.author || '' });
const sourceHash = async (value, language) => [...new Uint8Array(await crypto.subtle.digest('SHA-256',
  new TextEncoder().encode(JSON.stringify({ language, ...sourceText(value) }))))].map(byte => byte.toString(16).padStart(2, '0')).join('');
const emptyTranslation = (language = null, status = 'none') => ({ language, title: '', summary: '', body: '', author: '', status });
const validTranslation = value => object(value) && ['ar', 'en'].includes(value.language)
  && Object.entries({ title: 720, summary: 1280, body: 80000, author: 480 }).every(([field, maximum]) =>
    typeof value[field] === 'string' && value[field].length <= maximum && (['summary', 'author'].includes(field) || value[field].trim())
      && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value[field])
      && (field === 'body' || !/[\r\n\t]/u.test(value[field])));
const storedTranslation = row => ({ language: row.translation_language, title: row.translated_title, summary: row.translated_summary,
  body: row.translated_body, author: row.translated_author, status: row.translation_status });
const currentTranslation = async row => {
  const value = storedTranslation(row);
  return value.status === 'current' && value.language === opposite(row.source_language) && validTranslation(value)
    && row.translation_source_hash === await sourceHash(row, row.source_language) ? value : null;
};
const TRANSLATION_COLUMNS = 'source_language=?,translation_language=?,translated_title=?,translated_summary=?,translated_body=?,translated_author=?,translation_status=?,translation_source_hash=?';
const translationValues = value => [value.sourceLanguage, value.language, value.title, value.summary, value.body, value.author, value.status, value.hash];
const translationContent = value => value?.status === 'current'
  ? [value.language, value.title, value.summary, value.body, value.author] : null;
const PUBLIC_CONTENT_UPDATED = `(SELECT MAX(public_change.at) FROM cms_publishing_audit public_change
  WHERE public_change.post_id=p.id AND public_change.action='public_content_updated') AS public_content_updated_at`;
const publicModifiedAt = row => iso(row.public_content_updated_at > (row.published_at || 0)
  ? row.public_content_updated_at : row.published_at);

function missingPublishingSchema(cause, schemaProbe = false) {
  // D1 can wrap the SQLite diagnostic in Error.cause. Never return that diagnostic to callers.
  for (let depth = 0; cause && depth < 4; depth++, cause = cause.cause) {
    const message = String(cause.message || '');
    if (/\bno such table:\s*(?:main\.)?(?:["`]|\[)?cms_publishing_(?:posts|deliveries|audit|removals|delivery_history)\b/i.test(message)
      || /\btable\s+(?:["`]|\[)?cms_publishing_(?:posts|deliveries|audit|removals|delivery_history)["`\]]?\s+has no column named\b/i.test(message)
      || /\bno such table:\s*(?:main\.)?newsroom_(?:post_workflow|categories)\b/i.test(message)
      || schemaProbe && /\bno such column:/i.test(message)) return true;
  }
  return false;
}

function only(input, fields) {
  if (!object(input) || Object.keys(input).some(key => !fields.includes(key))) fail('invalid_input');
}

function revision(input) {
  if (!Number.isSafeInteger(input) || input < 1) fail('revision_required');
  return input;
}

function text(value, max, required = false, singleLine = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
    || singleLine && /[\r\n\t]/.test(value)) fail('invalid_content');
  const result = value.trim();
  if (required && !result) fail('invalid_content');
  return result;
}

function content(input, updating) {
  only(input, [...FIELDS, ...(updating ? ['revision', 'translation'] : [])]);
  if (updating) revision(input.revision);
  if (!validSlug(input.slug)) fail('invalid_slug');
  if (!Array.isArray(input.channels) || !input.channels.length || input.channels.length > CHANNELS.length
    || input.channels.some(channel => !CHANNELS.includes(channel)) || new Set(input.channels).size !== input.channels.length) fail('invalid_channels');
  const channels = CHANNELS.filter(channel => input.channels.includes(channel));
  const imageUrl = text(input.imageUrl, 300);
  if (imageUrl) {
    let url;
    try { url = new URL(imageUrl); } catch { fail('invalid_image'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash
      || imageUrl.includes('?') || imageUrl.includes('#')
      || !['rayanfm.net', 'www.rayanfm.net', 'admin.rayanfm.net'].includes(url.hostname)
      || !/^\/media\/[A-Za-z0-9_-]{1,100}\.(?:jpe?g|png|webp)$/.test(url.pathname)) fail('invalid_image');
    if (channels.includes('instagram') && !/\.jpe?g$/.test(url.pathname)) fail('instagram_jpeg_required');
  } else if (channels.includes('instagram')) fail('instagram_image_required');
  return {
    title: text(input.title, 180, true, true), slug: input.slug,
    summary: text(input.summary, 320, false, true), body: text(input.body, 20000, true), imageUrl,
    author: text(input.author, 120, false, true), facebookCaption: text(input.facebookCaption, 5000),
    instagramCaption: text(input.instagramCaption, 2200), channels,
  };
}

function effectiveCaptions(row) {
  const channels = JSON.parse(row.channels_json);
  for (const [channel, maximum, explicit] of [['facebook', 5000, row.facebook_caption], ['instagram', 2200, row.instagram_caption]]) {
    if (channels.includes(channel) && (explicit || [row.title, row.summary || articleMarkdownPlainText(row.body)].join('\n\n')).length > maximum) {
      fail(`${channel}_caption_too_long`);
    }
  }
}

function scheduleTime(value, now, maxDays = 180) {
  if (value === null || value === undefined) return now;
  if (typeof value !== 'string' || value.length > 40
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) fail('invalid_schedule');
  const time = Date.parse(value);
  const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(time) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)
    || Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59
    || time < now - 60000 || time > now + maxDays * DAY) fail('invalid_schedule');
  return Math.max(time, now);
}

function removalTime(value, now) {
  if (value === null || value === undefined) return null;
  let at;
  try { at = scheduleTime(value, now, 365); } catch { fail('invalid_expiry'); }
  if (at <= now || at > now + 365 * DAY) fail('invalid_expiry');
  return at;
}

const delivery = row => ({
  id: row.id, channel: row.channel, status: row.status, attempts: row.attempts,
  externalId: row.external_id, publicUrl: row.public_url, error: row.error_code, containerId: row.container_id,
  publishedAt: iso(row.published_at), expiresAt: row.removal_status === 'cancelled' ? null : iso(row.expires_at),
  removalStatus: row.removal_status || 'none', removedAt: iso(row.removed_at),
  removalAttempts: row.removal_attempts || 0, removalError: row.removal_error || null,
});

const post = async (row, deliveries) => ({
  id: row.id, revision: row.revision, title: row.title, slug: row.slug, summary: row.summary,
  body: row.body, imageUrl: row.image_url, author: row.author, facebookCaption: row.facebook_caption,
  instagramCaption: row.instagram_caption, channels: JSON.parse(row.channels_json), state: row.state,
  sourceLanguage: row.source_language, translation: await currentTranslation(row) || emptyTranslation(opposite(row.source_language), row.translation_status === 'none' ? 'none' : 'failed'),
  scheduledAt: iso(row.scheduled_at), removeAt: iso(row.remove_at), deletedAt: iso(row.deleted_at), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), deliveries,
});

const publicPost = async row => ({
  id: row.id, title: row.title, slug: row.slug, summary: row.summary, body: row.body,
  imageUrl: row.image_url, author: row.author, publishedAt: iso(row.published_at),
  updatedAt: publicModifiedAt(row), publicUrl: `https://rayanfm.net/news/${row.slug}/`,
  sourceLanguage: row.source_language, translation: await currentTranslation(row),
});

/** Revision-bound editorial approval and durable, independently tracked deliveries. */
export function createPublishingCenter({ now = Date.now, provider, translate = translateArticle, enforceNewsroom = false } = {}) {
  // The worker enables this once Newsroom is installed. Tests and maintenance
  // clients can still use the standalone delivery center without its UI layer.
  const newsroomGate = enforceNewsroom ? ` AND EXISTS(SELECT 1 FROM newsroom_post_workflow nw
    JOIN newsroom_categories nc ON nc.id=nw.category_id WHERE nw.post_id=p.id AND nc.active=1
    AND ${scheduledPublicationAuthoritySql('nw', 'p')}
    AND ((nw.owner_required=0 AND nc.owner_approval=0)
      OR (p.approved_revision IS NOT NULL AND nw.owner_approved_revision=p.approved_revision)
      OR ${directBreakingApprovalSql('nw', 'p')}))` : '';
  const schemaProbe = enforceNewsroom ? SCHEMA_PROBE.replace('SELECT p.id,', 'SELECT nw.post_id,nw.owner_required,nw.owner_approved_revision,nw.breaking_direct_revision,nw.breaking_direct_by,nw.publication_requested_by,nc.owner_approval,nc.active,p.id,')
    .replace(' WHERE 0', ' LEFT JOIN newsroom_post_workflow nw ON nw.post_id=p.id LEFT JOIN newsroom_categories nc ON nc.id=nw.category_id WHERE 0') : SCHEMA_PROBE;
  const mutationEffects = async (options, context) => {
    if (!options?.effects) return [];
    const result = await options.effects(context);
    if (!Array.isArray(result)) throw new Error('invalid_editorial_effects');
    return result;
  };
  const authorization = options => options?.authorization || { sql: '1', args: [] };
  const database = env => {
    if (typeof env?.CMS_DB?.prepare !== 'function' || typeof env.CMS_DB.batch !== 'function') fail('not_configured', 503);
    return env.CMS_DB;
  };
  const safe = async action => {
    try { return await action(); } catch (cause) {
      if (cause instanceof CmsError) throw cause;
      if (missingPublishingSchema(cause)) fail('setup_required', 503);
      if (String(cause?.message || '').includes('cms_publishing_posts.slug')) fail('slug_conflict', 409);
      fail('storage_unavailable', 503);
    }
  };
  const storageStatus = async env => {
    if (typeof env?.CMS_DB?.prepare !== 'function' || typeof env.CMS_DB.batch !== 'function') {
      return { ready: false, reason: 'not_configured' };
    }
    let timer;
    try {
      const operation = Promise.resolve().then(() => database(env).prepare(schemaProbe).first());
      const deadline = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('publishing_schema_probe_timeout')), SCHEMA_PROBE_MS);
      });
      await Promise.race([operation, deadline]);
      return { ready: true, reason: null };
    } catch (cause) {
      return { ready: false, reason: missingPublishingSchema(cause, true) ? 'migration_required' : 'unavailable' };
    } finally { clearTimeout(timer); }
  };
  const statement = (env, sql, ...args) => database(env).prepare(sql).bind(...args);
  const rows = async (env, sql, ...args) => (await statement(env, sql, ...args).all()).results || [];
  const raw = async (env, id) => {
    if (!identifier(id)) fail('not_found', 404);
    const row = await statement(env, 'SELECT * FROM cms_publishing_posts WHERE id=?', id).first();
    if (!row) fail('not_found', 404);
    return row;
  };
  const get = (env, id) => safe(async () => {
    const row = await raw(env, id);
    return post(row, (await rows(env, `SELECT d.*,${REMOVAL_SELECT} FROM cms_publishing_deliveries d
      LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id WHERE d.post_id=?
      ORDER BY CASE d.channel WHEN 'website' THEN 0 WHEN 'facebook' THEN 1 ELSE 2 END`, id)).map(delivery));
  });
  const audit = (env, token, actor, action, at) => statement(env,
    `INSERT INTO cms_publishing_audit(id,post_id,revision,actor,action,at)
      SELECT ?,id,revision,?,?,? FROM cms_publishing_posts WHERE mutation_token=?`,
    crypto.randomUUID(), actor, action, at, token);
  const mutate = async (env, statements) => {
    const results = await database(env).batch(statements);
    if (!results[0]?.results?.length) fail('revision_conflict', 409);
  };
  const status = async env => {
    const storage = await storageStatus(env);
    let current;
    try { current = provider?.status ? await provider.status(env) : null; } catch { current = null; }
    let removal;
    try { removal = provider?.removalStatus ? await provider.removalStatus(env) : null; } catch { removal = null; }
    return {
      storage,
      translation: { configured: storage.ready && typeof env?.AI?.run === 'function' },
      enabled: storage.ready && env?.CMS_PUBLISHING_ENABLED === 'true' && current?.enabled === true,
      expiry: { enabled: storage.ready && env?.CMS_EXPIRY_ENABLED === 'true',
        channels: Object.fromEntries(CHANNELS.map(channel => [channel, { configured: Boolean(storage.ready && (channel === 'website' || removal?.[channel]?.configured)) }])) },
      channels: Object.fromEntries(CHANNELS.map(channel => [channel, {
        configured: Boolean(storage.ready && current?.channels?.[channel]?.configured),
      }])),
    };
  };
  const prepareTranslation = async (env, value, current = null, force = false) => {
    const source = sourceText(value), sourceLanguage = detectArticleLanguage(source);
    if (!sourceLanguage) return { ...emptyTranslation(), sourceLanguage: null, hash: null };
    const hash = await sourceHash(source, sourceLanguage);
    if (!force && current?.source_language === sourceLanguage && current.translation_source_hash === hash) {
      const translated = await currentTranslation(current);
      return { ...(translated || emptyTranslation(opposite(sourceLanguage), current.translation_status === 'none' ? 'none' : 'failed')), sourceLanguage, hash };
    }
    try {
      if (typeof env?.AI?.run !== 'function') throw new Error('translation_not_configured');
      const translated = await translate(env?.AI, source, sourceLanguage);
      if (!validTranslation(translated) || translated.language !== opposite(sourceLanguage)) throw new Error('invalid_translation');
      return { ...translated, status: 'current', sourceLanguage, hash };
    } catch { return { ...emptyTranslation(opposite(sourceLanguage), 'failed'), sourceLanguage, hash }; }
  };
  const prepareManualTranslation = async (value, translation, current) => {
    const fields = ['language', 'title', 'summary', 'body', 'author'];
    if (!object(translation) || Object.keys(translation).some(key => !fields.includes(key)) || !validTranslation(translation)) fail('invalid_translation');
    if (!await currentTranslation(current)) fail('translation_required', 409);
    const sourceLanguage = detectArticleLanguage(sourceText(value));
    const hash = await sourceHash(value, sourceLanguage);
    if (sourceLanguage !== current.source_language || hash !== current.translation_source_hash) fail('translation_source_changed', 409);
    if (translation.language !== opposite(sourceLanguage)) fail('invalid_translation');
    return { ...translation, status: 'current', sourceLanguage, hash };
  };
  const requireTranslation = async row => {
    if (!opposite(row.source_language)) fail('language_required', 409);
    if (!await currentTranslation(row)) fail('translation_required', 409);
  };
  const requireRemovalReady = async (env, channels) => {
    let readiness;
    try { readiness = await provider?.removalStatus?.(env); } catch { readiness = null; }
    // Storage is checked by the surrounding operation. Rechecking credentials
    // immediately before a send must not add another D1 schema query per job.
    if (env?.CMS_EXPIRY_ENABLED !== 'true' || channels.some(channel => channel !== 'website' && !readiness?.[channel]?.configured)) fail('expiry_channel_not_configured', 409);
  };
  const queueRemovals = (env, condition, values, token, at, preserveAttempts = false) => statement(env, `INSERT INTO cms_publishing_removals
    (delivery_id,due_at,status,next_attempt_at,created_at,updated_at,mutation_token)
    SELECT d.id,p.remove_at,'pending',p.remove_at,?,?,? FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id
    WHERE d.status='published' AND p.remove_at IS NOT NULL AND ${condition}
    ON CONFLICT(delivery_id) DO UPDATE SET due_at=excluded.due_at,status='pending',attempts=${preserveAttempts ? 'cms_publishing_removals.attempts' : '0'},next_attempt_at=excluded.next_attempt_at,
      lease_token=NULL,lease_until=NULL,error_code=NULL,removed_at=NULL,updated_at=excluded.updated_at,mutation_token=excluded.mutation_token
    WHERE cms_publishing_removals.status IN ('pending','failed','manual_required','cancelled')`, at, at, token, ...values);
  const create = (env, input, actor, options) => safe(async () => {
    const value = content(input, false), id = crypto.randomUUID(), token = crypto.randomUUID(), at = now();
    const removeAt = removalTime(input.removeAt, at);
    const translated = await prepareTranslation(env, value);
    const access = authorization(options);
    await mutate(env, [statement(env, `INSERT INTO cms_publishing_posts
      (id,title,slug,summary,body,image_url,author,facebook_caption,instagram_caption,channels_json,created_at,updated_at,updated_by,mutation_token,remove_at,
       source_language,translation_language,translated_title,translated_summary,translated_body,translated_author,translation_status,translation_source_hash)
      SELECT ?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,? WHERE ${access.sql} RETURNING id`, id, value.title, value.slug, value.summary, value.body, value.imageUrl,
    value.author, value.facebookCaption, value.instagramCaption, JSON.stringify(value.channels), at, at, actor, token, removeAt, ...translationValues(translated), ...access.args), audit(env, token, actor, 'create', at),
    ...await mutationEffects(options, { id, token, at, revision: 1, current: null, action: 'create', value })]);
    return get(env, id);
  });
  const update = (env, id, input, actor, options) => safe(async () => {
    const value = content(input, true), token = crypto.randomUUID(), at = now();
    const current = await raw(env, id);
    if (current.revision !== input.revision) fail('revision_conflict', 409);
    if (current.deleted_at !== null) fail('deleted', 409);
    if (current.state !== 'draft' && !(options?.allowReviewEdit === true && ['review', 'approved'].includes(current.state))) fail('draft_required', 409);
    const removeAt = Object.hasOwn(input, 'removeAt') ? removalTime(input.removeAt, at) : current.remove_at;
    const translated = Object.hasOwn(input, 'translation')
      ? await prepareManualTranslation(value, input.translation, current) : await prepareTranslation(env, value, current);
    const access = authorization(options);
    await mutate(env, [statement(env, `UPDATE cms_publishing_posts SET title=?,slug=?,summary=?,body=?,image_url=?,author=?,
      facebook_caption=?,instagram_caption=?,channels_json=?,state='draft',approved_revision=NULL,approved_at=NULL,approved_by=NULL,
      revision=revision+1,updated_at=?,updated_by=?,mutation_token=?,remove_at=?,${TRANSLATION_COLUMNS}
      WHERE id=? AND revision=? AND state=? AND deleted_at IS NULL AND (${access.sql}) RETURNING id`, value.title, value.slug, value.summary, value.body, value.imageUrl,
    value.author, value.facebookCaption, value.instagramCaption, JSON.stringify(value.channels), at, actor, token, removeAt, ...translationValues(translated), id, input.revision, current.state, ...access.args), audit(env, token, actor, 'update', at),
    ...await mutationEffects(options, { id, token, at, revision: input.revision + 1, current, action: 'update', value })]);
    return get(env, id);
  });
  const command = (env, id, action, input, actor, options) => safe(async () => {
    if (!['submit', 'return', 'approve', 'publish', 'schedule', 'cancel', 'retry', 'expiry', 'retry-removal', 'delete', 'restore', 'unpublish', 'translate'].includes(action)) fail('invalid_action');
    only(input, action === 'schedule' ? ['revision', 'scheduledAt'] : action === 'expiry' ? ['revision', 'removeAt'] : ['revision']);
    const expected = revision(input.revision), current = await raw(env, id), token = crypto.randomUUID(), at = now();
    if (current.revision !== expected) fail('revision_conflict', 409);
    if (current.deleted_at !== null && action !== 'restore') fail('deleted', 409);
    let next, extra = '', args = [], guard = '', guardArgs = [], translationChanged;
    const after = [];
    if (action === 'translate') {
      const translated = await prepareTranslation(env, current, null, true);
      translationChanged = JSON.stringify(translationContent(await currentTranslation(current))) !== JSON.stringify(translationContent(translated));
      if (translationChanged) {
        // Only a real change to an already-visible translation changes search
        // freshness. Internal approvals, retries and identical translations do not.
        after.push(statement(env, `INSERT INTO cms_publishing_audit(id,post_id,revision,actor,action,at)
          SELECT ?,p.id,p.revision,?,'public_content_updated',? FROM cms_publishing_posts p
          JOIN cms_publishing_deliveries d ON d.post_id=p.id AND d.channel='website' AND d.status='published'
          LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id
          WHERE p.mutation_token=? AND ${VISIBLE_WEBSITE}`, crypto.randomUUID(), actor, at, token, at, at));
      }
      next = ['review', 'approved'].includes(current.state) ? 'draft' : current.state;
      extra = `,${TRANSLATION_COLUMNS}${['review', 'approved'].includes(current.state) ? ',approved_revision=NULL,approved_at=NULL,approved_by=NULL' : ''}`;
      args = translationValues(translated);
    } else if (action === 'submit' && current.state === 'draft') { effectiveCaptions(current); await requireTranslation(current); next = 'review'; }
    else if (action === 'return' && ['review', 'approved'].includes(current.state)) {
      next = 'draft'; extra = ',approved_revision=NULL,approved_at=NULL,approved_by=NULL';
    } else if (action === 'return' && ['cancelled', 'scheduled'].includes(current.state)) {
      next = 'draft'; guard = ` AND ${REUSABLE_CANCELLED}`;
      extra = ',approved_revision=NULL,approved_at=NULL,approved_by=NULL,scheduled_at=NULL';
      after.push(statement(env, `INSERT INTO cms_publishing_delivery_history(id,post_id,revision,actor,archived_at,snapshot_json)
        SELECT d.id,d.post_id,p.revision,?,?,json_object('id',d.id,'post_id',d.post_id,'channel',d.channel,'status',d.status,
          'attempts',d.attempts,'next_attempt_at',d.next_attempt_at,'lease_token',d.lease_token,'lease_until',d.lease_until,
          'external_id',d.external_id,'public_url',d.public_url,'container_id',d.container_id,'error_code',d.error_code,
          'published_at',d.published_at,'created_at',d.created_at,'updated_at',d.updated_at,'mutation_token',d.mutation_token,
          'removal',CASE WHEN r.delivery_id IS NULL THEN NULL ELSE json_object('delivery_id',r.delivery_id,'due_at',r.due_at,'status',r.status,
            'attempts',r.attempts,'next_attempt_at',r.next_attempt_at,'lease_token',r.lease_token,'lease_until',r.lease_until,
            'error_code',r.error_code,'removed_at',r.removed_at,'created_at',r.created_at,'updated_at',r.updated_at,'mutation_token',r.mutation_token) END)
        FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id
        LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id WHERE p.mutation_token=?`, actor, at, token));
      after.push(statement(env, `DELETE FROM cms_publishing_removals WHERE delivery_id IN(SELECT id FROM cms_publishing_deliveries WHERE post_id=?)
        AND status='removed' AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`, id, id, token));
      after.push(statement(env, `DELETE FROM cms_publishing_deliveries WHERE post_id=?
        AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`, id, id, token));
    } else if (action === 'delete' && ['cancelled', 'scheduled'].includes(current.state)) {
      next = 'cancelled'; guard = ` AND ${REUSABLE_CANCELLED}`; extra = ',deleted_at=?'; args = [at];
    } else if (action === 'restore' && current.deleted_at !== null) {
      next = 'cancelled'; guard = ` AND ${REUSABLE_CANCELLED}`; extra = ',deleted_at=NULL';
    } else if (action === 'approve' && current.state === 'review') {
      await requireTranslation(current);
      next = 'approved'; extra = ',approved_revision=revision+1,approved_at=?,approved_by=?'; args = [at, actor];
    } else if (action === 'schedule' && current.state === 'approved'
      || action === 'publish' && ['review', 'approved'].includes(current.state)) {
      if (action === 'schedule' && current.approved_revision !== current.revision) fail('approval_required', 409);
      effectiveCaptions(current);
      await requireTranslation(current);
      const scheduledAt = action === 'publish' ? at : scheduleTime(input.scheduledAt, at), readiness = await status(env);
      if (!readiness.enabled) fail('disabled', 409);
      const channels = JSON.parse(current.channels_json);
      if (channels.some(channel => !readiness.channels[channel].configured)) fail('channel_not_configured', 409);
      if (current.remove_at !== null) {
        if (current.remove_at <= scheduledAt) fail('invalid_expiry');
        await requireRemovalReady(env, channels);
      }
      next = 'scheduled'; extra = ',scheduled_at=?'; args = [scheduledAt];
      if (action === 'publish') {
        extra += ',approved_revision=revision+1,approved_at=?,approved_by=?'; args.push(at, actor);
      } else guard = ' AND approved_revision=revision';
      for (const channel of channels) after.push(statement(env, `INSERT INTO cms_publishing_deliveries
        (id,post_id,channel,next_attempt_at,created_at,updated_at,mutation_token)
        SELECT ?,id,?,?,?,?,? FROM cms_publishing_posts WHERE mutation_token=?`,
      crypto.randomUUID(), channel, scheduledAt, at, at, token, token));
    } else if (action === 'cancel' && current.state === 'scheduled') {
      next = 'cancelled';
      guard = ` AND NOT EXISTS(SELECT 1 FROM cms_publishing_deliveries WHERE post_id=cms_publishing_posts.id AND status IN ('processing','published','uncertain'))`;
      after.push(statement(env, `UPDATE cms_publishing_deliveries SET status='cancelled',updated_at=?,mutation_token=?
        WHERE post_id=? AND status IN ('queued','waiting','failed') AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`, at, token, id, id, token));
    } else if (action === 'unpublish' && current.state === 'scheduled') {
      const jobs = await rows(env, `SELECT d.*,r.status AS removal_status,r.due_at FROM cms_publishing_deliveries d
        LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id WHERE d.post_id=?`, id);
      if (!jobs.some(row => row.status === 'published' && row.published_at !== null && row.external_id !== null)
        || jobs.some(row => ['processing', 'uncertain'].includes(row.status) || ['processing', 'uncertain'].includes(row.removal_status)
          || row.status === 'published' && (row.published_at === null || row.external_id === null))) fail('revision_conflict', 409);
      const pending = jobs.filter(row => row.status === 'published' && row.removal_status !== 'removed');
      if (pending.length) await requireRemovalReady(env, pending.map(row => row.channel));
      // Repeated clicks must not restart cleanup, reset attempts or extend the
      // deadline. A confirmed removed delivery is never issued another delete.
      if (current.remove_at !== null && current.remove_at <= at && jobs.every(row => row.status === 'cancelled'
        || row.status === 'published' && (row.removal_status === 'removed' || row.removal_status === 'pending' && row.due_at === current.remove_at))) {
        const unchanged = await get(env, id);
        if (unchanged.revision !== expected) fail('revision_conflict', 409);
        return unchanged;
      }
      next = 'scheduled'; guard = `${UNPUBLISHABLE}
        AND (SELECT COUNT(*) FROM cms_publishing_deliveries d WHERE d.post_id=cms_publishing_posts.id AND d.status='published')=?`;
      // A publisher may finish during the asynchronous capability check. Force
      // a reload so every newly confirmed target gets its own readiness check.
      guardArgs = [jobs.filter(row => row.status === 'published').length];
      extra = ',remove_at=?'; args = [current.remove_at !== null && current.remove_at <= at ? current.remove_at : at];
      after.push(statement(env, `UPDATE cms_publishing_deliveries SET status='cancelled',updated_at=?,mutation_token=?
        WHERE post_id=? AND status IN ('queued','waiting','failed')
        AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`, at, token, id, id, token));
      after.push(queueRemovals(env, 'p.mutation_token=?', [token], token, at, true));
    } else if (action === 'retry' && current.state === 'scheduled') {
      next = 'scheduled';
      guard = ` AND EXISTS(SELECT 1 FROM cms_publishing_deliveries WHERE post_id=cms_publishing_posts.id AND status='failed')`;
      after.push(statement(env, `UPDATE cms_publishing_deliveries SET
        container_id=CASE WHEN channel='instagram' AND error_code IN ('publishing_container_rejected','publishing_container_not_ready') THEN NULL ELSE container_id END,
        attempts=CASE WHEN channel='instagram' AND error_code IN ('publishing_container_rejected','publishing_container_not_ready') THEN 0 ELSE attempts END,
        status='queued',error_code=NULL,next_attempt_at=?,updated_at=?,mutation_token=?
        WHERE post_id=? AND status='failed' AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`, at, at, token, id, id, token));
    } else if (action === 'expiry' && current.state === 'scheduled') {
      if (!Object.hasOwn(input, 'removeAt')) fail('invalid_expiry');
      const removeAt = removalTime(input.removeAt, at);
      if (removeAt !== null) {
        if (current.scheduled_at >= removeAt) fail('invalid_expiry');
        await requireRemovalReady(env, JSON.parse(current.channels_json));
      }
      next = 'scheduled'; extra = ',remove_at=?'; args = [removeAt];
      guard = ` AND (remove_at IS NULL OR remove_at>?)
        AND NOT EXISTS(SELECT 1 FROM cms_publishing_deliveries d WHERE d.post_id=cms_publishing_posts.id AND d.status='processing') AND NOT EXISTS(
        SELECT 1 FROM cms_publishing_removals r JOIN cms_publishing_deliveries d ON d.id=r.delivery_id
        WHERE d.post_id=cms_publishing_posts.id AND (r.status IN ('processing','removed','uncertain') OR (r.status<>'cancelled' AND r.due_at<=?)))`;
      guardArgs = [at, at];
      after.push(statement(env, `UPDATE cms_publishing_removals SET status='cancelled',lease_token=NULL,lease_until=NULL,error_code=NULL,updated_at=?,mutation_token=?
        WHERE delivery_id IN (SELECT id FROM cms_publishing_deliveries WHERE post_id=?)
        AND status IN ('pending','failed','manual_required') AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`, at, token, id, id, token));
      after.push(queueRemovals(env, 'p.mutation_token=?', [token], token, at));
    } else if (action === 'retry-removal' && current.state === 'scheduled') {
      const failed = await rows(env, `SELECT d.channel FROM cms_publishing_removals r JOIN cms_publishing_deliveries d ON d.id=r.delivery_id
        WHERE d.post_id=? AND r.status='failed'`, id);
      if (!failed.length) fail('revision_conflict', 409);
      await requireRemovalReady(env, failed.map(row => row.channel));
      next = 'scheduled';
      guard = ` AND EXISTS(SELECT 1 FROM cms_publishing_removals r JOIN cms_publishing_deliveries d ON d.id=r.delivery_id
        WHERE d.post_id=cms_publishing_posts.id AND r.status='failed')`;
      after.push(statement(env, `UPDATE cms_publishing_removals SET status='pending',error_code=NULL,next_attempt_at=?,updated_at=?,mutation_token=?
        WHERE delivery_id IN (SELECT id FROM cms_publishing_deliveries WHERE post_id=?) AND status='failed'
        AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`, at, at, token, id, id, token));
    } else fail('invalid_transition', 409);
    const access = authorization(options);
    await mutate(env, [statement(env, `UPDATE cms_publishing_posts SET state=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=?${extra}
      WHERE id=? AND revision=? AND state=? AND deleted_at IS ${action === 'restore' ? 'NOT ' : ''}NULL${guard} AND (${access.sql}) RETURNING id`, next, at, actor, token, ...args, id, expected, current.state, ...guardArgs, ...access.args),
    audit(env, token, actor, action, at), ...after,
    ...await mutationEffects(options, { id, token, at, revision: expected + 1, current, action, value: null, translationChanged })]);
    return get(env, id);
  });
  const finish = async (env, row, values) => {
    const token = crypto.randomUUID(), at = now();
    await database(env).batch([
      statement(env, `UPDATE cms_publishing_deliveries SET status=?,external_id=COALESCE(?,external_id),public_url=COALESCE(?,public_url),
        container_id=COALESCE(?,container_id),error_code=?,published_at=?,next_attempt_at=?,lease_token=NULL,lease_until=NULL,updated_at=?,mutation_token=?
        WHERE id=? AND status='processing' AND lease_token=? RETURNING id`, values.status, values.externalId || null, values.publicUrl || null,
      values.containerId || null, values.error || null, values.status === 'published' ? at : null, values.nextAttemptAt || at, at, token, row.id, row.lease_token),
      statement(env, `INSERT INTO cms_publishing_audit(id,post_id,delivery_id,revision,actor,action,code,at)
        SELECT ?,d.post_id,d.id,p.revision,'system',?,?,? FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id WHERE d.mutation_token=?`,
      crypto.randomUUID(), values.status, values.error || null, at, token),
      ...(values.status === 'published' ? [queueRemovals(env, 'd.mutation_token=?', [token], token, at)] : []),
    ]);
  };
  const cancelExpiredPublications = async env => {
    const expiredToken = crypto.randomUUID(), expiredAt = now();
    await database(env).batch([
      statement(env, `UPDATE cms_publishing_deliveries SET status='cancelled',error_code='publishing_expired_before_publish',updated_at=?,mutation_token=?
        WHERE id IN(SELECT d.id FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id
          WHERE d.status IN ('queued','waiting') AND p.deleted_at IS NULL AND p.remove_at IS NOT NULL AND p.remove_at<=? LIMIT 20)`, expiredAt, expiredToken, expiredAt),
      statement(env, `INSERT INTO cms_publishing_audit(id,post_id,delivery_id,revision,actor,action,code,at)
        SELECT lower(hex(randomblob(16))),d.post_id,d.id,p.revision,'system','expiry_before_publish','publishing_expired_before_publish',?
        FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id WHERE d.mutation_token=?`, expiredAt, expiredToken),
    ]);
  };
  const tick = env => safe(async () => {
    if (!(await status(env)).enabled) return { processed: 0 };
    const recoveredToken = crypto.randomUUID(), recoveredAt = now();
    await database(env).batch([
      statement(env, `UPDATE cms_publishing_deliveries SET status='uncertain',error_code='publishing_interrupted_delivery',lease_token=NULL,lease_until=NULL,updated_at=?,mutation_token=?
        WHERE id IN(SELECT d.id FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id
          WHERE d.status='processing' AND d.lease_until<=? AND p.deleted_at IS NULL LIMIT 2)`, recoveredAt, recoveredToken, recoveredAt),
      statement(env, `INSERT INTO cms_publishing_audit(id,post_id,delivery_id,revision,actor,action,code,at)
        SELECT lower(hex(randomblob(16))),d.post_id,d.id,p.revision,'system','uncertain','publishing_interrupted_delivery',?
        FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id WHERE d.mutation_token=?`, recoveredAt, recoveredToken),
    ]);
    await cancelExpiredPublications(env);
    let processed = 0;
    for (let iteration = 0; iteration < JOBS_PER_RUN; iteration++) {
      const item = await statement(env, `SELECT d.id FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id
        WHERE p.state='scheduled' AND p.deleted_at IS NULL AND p.scheduled_at<=? AND d.status IN ('queued','waiting') AND d.next_attempt_at<=?
        AND (p.remove_at IS NULL OR p.remove_at>?)${newsroomGate}
        AND (d.channel<>'facebook' OR NOT EXISTS(SELECT 1 FROM json_each(p.channels_json) WHERE value='website')
          OR EXISTS(SELECT 1 FROM cms_publishing_deliveries w WHERE w.post_id=p.id AND w.channel='website' AND w.status='published'))
        ORDER BY CASE d.channel WHEN 'website' THEN 0 WHEN 'facebook' THEN 1 ELSE 2 END,p.scheduled_at,d.id LIMIT 1`, now(), now(), now()).first();
      if (!item) break;
      const token = crypto.randomUUID(), at = now();
      const row = await statement(env, `UPDATE cms_publishing_deliveries SET status='processing',attempts=attempts+1,lease_token=?,lease_until=?,updated_at=?
        WHERE id=? AND status IN ('queued','waiting') AND next_attempt_at<=?
        AND EXISTS(SELECT 1 FROM cms_publishing_posts p WHERE p.id=post_id AND p.state='scheduled' AND p.deleted_at IS NULL AND p.scheduled_at<=? AND (p.remove_at IS NULL OR p.remove_at>?)${newsroomGate}
          AND (channel<>'facebook' OR NOT EXISTS(SELECT 1 FROM json_each(p.channels_json) WHERE value='website')
            OR EXISTS(SELECT 1 FROM cms_publishing_deliveries w WHERE w.post_id=p.id AND w.channel='website' AND w.status='published'))) RETURNING *`,
      token, at + LEASE_MS, at, item.id, at, at, at).first();
      if (!row) continue;
      processed++;
      try {
        const current = await get(env, row.post_id);
        if (current.deletedAt !== null) {
          await finish(env, row, { status: 'cancelled', error: 'publishing_deleted' }); continue;
        }
        if (current.removeAt !== null && Date.parse(current.removeAt) <= now()) {
          await finish(env, row, { status: 'cancelled', error: 'publishing_expired_before_publish' }); continue;
        }
        if (current.removeAt !== null) await requireRemovalReady(env, [row.channel]);
        const result = row.channel === 'website'
          ? { status: 'published', externalId: current.id, publicUrl: `https://rayanfm.net/news/${current.slug}/` }
          : await provider.deliver(env, current, delivery(row));
        if (!object(result) || !['published', 'waiting'].includes(result.status)
          || result.status === 'waiting' && (typeof result.containerId !== 'string' || !result.containerId || result.containerId.length > 250)
          || result.status === 'published' && row.channel !== 'website' && (typeof result.externalId !== 'string' || !result.externalId || result.externalId.length > 250)
          || result.publicUrl != null && (typeof result.publicUrl !== 'string' || result.publicUrl.length > 2048 || !result.publicUrl.startsWith('https://'))
          || result.delaySeconds != null && (!Number.isSafeInteger(result.delaySeconds) || result.delaySeconds < 1 || result.delaySeconds > 3600)) {
          const error = new CmsError('publishing_invalid_provider_result', 502); error.ambiguous = true; throw error;
        }
        await finish(env, row, { ...result, nextAttemptAt: now() + (result.delaySeconds || 30) * 1000 });
      } catch (cause) {
        const uncertain = !(cause instanceof CmsError) || cause.ambiguous === true;
        const error = cause instanceof CmsError && /^publishing_[a-z0-9_]{1,100}$/.test(cause.code) ? cause.code : 'publishing_provider_failed';
        await finish(env, row, { status: uncertain ? 'uncertain' : 'failed', error });
      }
    }
    return { processed };
  });
  const finishRemoval = async (env, row, next, code = null) => {
    const token = crypto.randomUUID(), at = now();
    await database(env).batch([
      statement(env, `UPDATE cms_publishing_removals SET status=?,error_code=?,removed_at=?,lease_token=NULL,lease_until=NULL,updated_at=?,mutation_token=?
        WHERE delivery_id=? AND status='processing' AND lease_token=? RETURNING delivery_id`, next, code, next === 'removed' ? at : null, at, token, row.delivery_id, row.lease_token),
      statement(env, `INSERT INTO cms_publishing_audit(id,post_id,delivery_id,revision,actor,action,code,at)
        SELECT ?,d.post_id,d.id,p.revision,'system',?,?,? FROM cms_publishing_removals r JOIN cms_publishing_deliveries d ON d.id=r.delivery_id
        JOIN cms_publishing_posts p ON p.id=d.post_id WHERE r.mutation_token=?`, crypto.randomUUID(), `removal_${next}`, code, at, token),
    ]);
  };
  const expire = env => safe(async () => {
    if (env?.CMS_EXPIRY_ENABLED !== 'true') return { processed: 0 };
    const storage = await storageStatus(env);
    if (!storage.ready) fail(storage.reason === 'migration_required' ? 'setup_required' : 'storage_unavailable', 503);
    await cancelExpiredPublications(env);
    const recoveredToken = crypto.randomUUID(), recoveredAt = now();
    const website = "delivery_id IN(SELECT id FROM cms_publishing_deliveries WHERE channel='website')";
    await database(env).batch([
      statement(env, `UPDATE cms_publishing_removals SET status=CASE WHEN ${website} THEN 'removed' ELSE 'uncertain' END,
        error_code=CASE WHEN ${website} THEN NULL ELSE 'publishing_interrupted_removal' END,
        removed_at=CASE WHEN ${website} THEN ? ELSE NULL END,lease_token=NULL,lease_until=NULL,updated_at=?,mutation_token=?
        WHERE delivery_id IN(SELECT r.delivery_id FROM cms_publishing_removals r JOIN cms_publishing_deliveries d ON d.id=r.delivery_id
          JOIN cms_publishing_posts p ON p.id=d.post_id WHERE r.status='processing' AND r.lease_until<=? AND p.deleted_at IS NULL LIMIT 2)`, recoveredAt, recoveredAt, recoveredToken, recoveredAt),
      statement(env, `INSERT INTO cms_publishing_audit(id,post_id,delivery_id,revision,actor,action,code,at)
        SELECT lower(hex(randomblob(16))),d.post_id,d.id,p.revision,'system','removal_'||r.status,r.error_code,?
        FROM cms_publishing_removals r JOIN cms_publishing_deliveries d ON d.id=r.delivery_id JOIN cms_publishing_posts p ON p.id=d.post_id
        WHERE r.mutation_token=?`, recoveredAt, recoveredToken),
    ]);
    let processed = 0;
    for (let iteration = 0; iteration < JOBS_PER_RUN; iteration++) {
      const item = await statement(env, `SELECT r.delivery_id,d.post_id,d.channel FROM cms_publishing_removals r
        JOIN cms_publishing_deliveries d ON d.id=r.delivery_id JOIN cms_publishing_posts p ON p.id=d.post_id
        WHERE r.status='pending' AND r.due_at<=? AND r.next_attempt_at<=? AND d.status='published' AND p.remove_at=r.due_at AND p.deleted_at IS NULL
        ORDER BY r.due_at,r.delivery_id LIMIT 1`, now(), now()).first();
      if (!item) break;
      const token = crypto.randomUUID(), at = now();
      const row = await statement(env, `UPDATE cms_publishing_removals SET status='processing',attempts=attempts+1,lease_token=?,lease_until=?,updated_at=?
        WHERE delivery_id=? AND status='pending' AND due_at<=? AND next_attempt_at<=?
        AND EXISTS(SELECT 1 FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id
          WHERE d.id=delivery_id AND d.status='published' AND p.remove_at=due_at AND p.deleted_at IS NULL) RETURNING *`, token, at + LEASE_MS, at, item.delivery_id, at, at).first();
      if (!row) continue;
      processed++;
      try {
        if (item.channel === 'website') { await finishRemoval(env, row, 'removed'); continue; }
        let readiness;
        try { readiness = await provider?.removalStatus?.(env); } catch { readiness = null; }
        if (!readiness?.[item.channel]?.configured) {
          await finishRemoval(env, row, 'manual_required', 'publishing_removal_not_supported'); continue;
        }
        const current = await get(env, item.post_id), target = current.deliveries.find(value => value.id === row.delivery_id);
        if (!target?.externalId) { await finishRemoval(env, row, 'manual_required', 'publishing_removal_target_missing'); continue; }
        const result = await provider.remove(env, current, target);
        if (result?.removed !== true) {
          const cause = new CmsError('publishing_removal_uncertain', 502); cause.ambiguous = true; throw cause;
        }
        await finishRemoval(env, row, 'removed');
      } catch (cause) {
        const uncertain = !(cause instanceof CmsError) || cause.ambiguous === true;
        const code = cause instanceof CmsError && /^publishing_[a-z0-9_]{1,100}$/.test(cause.code) ? cause.code : 'publishing_removal_failed';
        const manual = !uncertain && /unsupported|not_supported|manual_required|removal_not_configured|removal_not_confirmed/.test(code);
        await finishRemoval(env, row, uncertain ? 'uncertain' : manual ? 'manual_required' : 'failed', code);
      }
    }
    return { processed };
  });
  return {
    status, get, create, update, command, tick, expire,
    list: (env, { offset = 0, deleted = false } = {}, options = {}) => safe(async () => {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) fail('invalid_offset');
      if (typeof deleted !== 'boolean') fail('invalid_deleted_filter');
      const archived = deleted ? 'IS NOT NULL' : 'IS NULL';
      // SQL fragments are supplied only by the server-side Newsroom wrapper.
      const scope = options.where ? ` AND (${options.where})` : '';
      const scopeArgs = options.parameters || [];
      const total = (await statement(env, `SELECT COUNT(*) AS total FROM cms_publishing_posts WHERE deleted_at ${archived}${scope}`, ...scopeArgs).first()).total;
      const page = await rows(env, `SELECT * FROM cms_publishing_posts WHERE deleted_at ${archived}${scope} ORDER BY updated_at DESC,id LIMIT 100 OFFSET ?`, ...scopeArgs, offset);
      // Freeze this page's IDs before reading its deliveries: a concurrent edit
      // can reorder the next page query, but must not attach another post's jobs.
      const jobs = page.length ? await rows(env, `SELECT d.*,${REMOVAL_SELECT} FROM cms_publishing_deliveries d
        JOIN (SELECT value AS id FROM json_each(?)) page ON page.id=d.post_id
        LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id
        ORDER BY d.post_id,CASE d.channel WHEN 'website' THEN 0 WHEN 'facebook' THEN 1 ELSE 2 END`, JSON.stringify(page.map(row => row.id))) : [];
      const grouped = new Map(page.map(row => [row.id, []]));
      for (const job of jobs) grouped.get(job.post_id)?.push(delivery(job));
      return { posts: await Promise.all(page.map(row => post(row, grouped.get(row.id)))), total, nextOffset: offset + page.length < total ? offset + page.length : null };
    }),
    publicList: (env, { offset = 0 } = {}) => safe(async () => {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) fail('invalid_offset');
      const at = now();
      const total = (await statement(env, `SELECT COUNT(*) AS total FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id
        LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id WHERE d.channel='website' AND d.status='published' AND ${VISIBLE_WEBSITE}`, at, at).first()).total;
      const posts = await Promise.all((await rows(env, `SELECT p.*,d.published_at,${PUBLIC_CONTENT_UPDATED} FROM cms_publishing_posts p JOIN cms_publishing_deliveries d
        ON d.post_id=p.id AND d.channel='website' AND d.status='published' LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id
        WHERE ${VISIBLE_WEBSITE} ORDER BY d.published_at DESC,p.id LIMIT 100 OFFSET ?`, at, at, offset)).map(publicPost));
      return { posts, total, nextOffset: offset + posts.length < total ? offset + posts.length : null };
    }),
    publicGet: (env, slug) => safe(async () => {
      if (!validSlug(slug)) fail('not_found', 404);
      const row = await statement(env, `SELECT p.*,d.published_at,${PUBLIC_CONTENT_UPDATED},${REMOVAL_SELECT} FROM cms_publishing_posts p JOIN cms_publishing_deliveries d
        ON d.post_id=p.id AND d.channel='website' AND d.status='published' LEFT JOIN cms_publishing_removals r ON r.delivery_id=d.id WHERE p.slug=?`, slug).first();
      if (!row || row.deleted_at !== null) fail('not_found', 404);
      if (row.remove_at !== null && row.remove_at <= now() || row.removal_status !== 'cancelled' && (row.expires_at !== null && row.expires_at <= now() || ['removed', 'processing', 'uncertain'].includes(row.removal_status))) fail('expired', 410);
      return publicPost(row);
    }),
  };
}
