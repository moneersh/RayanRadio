import { ADMIN_EMAIL, createAccessAuthenticator } from './auth.mjs';
import { CmsError } from './errors.mjs';

export const NEWSROOM_ROLES = Object.freeze(['owner', 'admin', 'manager', 'editor']);
export const ASSIGNABLE_NEWSROOM_ROLES = Object.freeze(['admin', 'manager', 'editor']);
export const isNewsroomOwner = identity => identity?.email === ADMIN_EMAIL
  && identity?.platformOwner === true && identity?.newsroomRole === 'owner';
const categoryPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const readPermissions = ['newsroom.access', 'newsroom.posts.read', 'newsroom.posts.create', 'newsroom.posts.edit-own', 'newsroom.categories.read', 'newsroom.settings.read', 'newsroom.reviewers.read'];
const responseHeaders = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' };
const respond = (body, status = 200) => globalThis.Response.json(body, { status, headers: responseHeaders });
const fail = (code = 'access_denied', status = 403) => { throw new CmsError(code, status); };
const database = env => {
  if (!env.CMS_DB?.prepare || !env.CMS_DB?.batch) fail('newsroom_setup_required', 503);
  return env.CMS_DB;
};
const query = (env, sql, ...values) => database(env).prepare(sql).bind(...values);
const atomic = async (env, statements) => {
  try { return await database(env).batch(statements); }
  catch (error) {
    if (/UNIQUE constraint failed/i.test(String(error?.message || error))) fail('revision_conflict', 409);
    throw error;
  }
};
const fields = (input, allowed) => {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !allowed.includes(key))) fail('newsroom_input_invalid', 400);
};
const validCategoryId = id => typeof id === 'string' && id.length <= 80 && categoryPattern.test(id);
const revisionRequired = revision => { if (!Number.isSafeInteger(revision) || revision < 1) fail('revision_required', 400); };
const cleanText = (value, max, required = false) => {
  if (typeof value !== 'string' || value.length > max || [...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127) || required && !value.trim()) fail('newsroom_input_invalid', 400);
  return value.trim();
};
const scopes = raw => {
  if (raw === null) return null;
  let values;
  try { values = typeof raw === 'string' ? JSON.parse(raw) : raw; } catch { fail(); }
  if (!Array.isArray(values) || values.length < 1 || values.length > 50 || values.some(id => !validCategoryId(id)) || new Set(values).size !== values.length) fail();
  return [...values].sort();
};

/** The Access application uses Google sign-in; it never grants a role by itself. */
export function createNewsroomAuthenticator({ resolveKeys, now } = {}) {
  return createAccessAuthenticator({ resolveKeys, now, authorizeEmail: async (email, env) => {
    if (email === ADMIN_EMAIL) return true;
    try { return Boolean(await query(env, "SELECT email FROM newsroom_memberships WHERE email=? AND active=1 AND role IN ('admin','manager','editor')", email).first()); }
    catch { return false; }
  } });
}
export const authenticateNewsroomAccess = createNewsroomAuthenticator();

export function newsroomPermissions(role, { canPublish = false, canPublishAnnouncements = false, canPublishBreakingNews = false, platformOwner = false } = {}) {
  if (!NEWSROOM_ROLES.includes(role) || role === 'owner' && !platformOwner) return new Set();
  const permissions = [...readPermissions];
  if (role !== 'editor') permissions.push('newsroom.posts.manage', 'newsroom.posts.review', 'newsroom.posts.approve', 'newsroom.posts.edit-request');
  if (role === 'owner' || role === 'admin' && canPublish) permissions.push('newsroom.posts.publish', 'newsroom.posts.schedule');
  if (['owner', 'admin'].includes(role)) permissions.push('newsroom.announcements.read', 'newsroom.announcements.create');
  if (role === 'owner' || role === 'admin' && canPublishAnnouncements) permissions.push('newsroom.announcements.publish');
  if (role === 'owner' || role === 'admin' && canPublish && canPublishBreakingNews) permissions.push('newsroom.posts.breaking-direct');
  if (role === 'owner') permissions.push('newsroom.categories.manage', 'newsroom.settings.manage');
  if (platformOwner && role === 'owner') permissions.push('newsroom.members.manage');
  return new Set(permissions);
}

/** Re-read memberships per request so role/scope revocations take effect immediately. */
export async function newsroomIdentity(identity, env) {
  const platformOwner = identity?.email === ADMIN_EMAIL;
  if (platformOwner) return { ...identity, newsroomAccess: true, newsroomRole: 'owner', newsroomPermissions: newsroomPermissions('owner', { platformOwner: true }), newsroomCategories: null, newsroomCanPublish: true, newsroomCanPublishAnnouncements: true, newsroomCanPublishBreakingNews: true, cmsAccess: true, platformOwner: true };
  const row = await query(env, 'SELECT role,category_ids_json,can_publish,can_publish_announcements,can_publish_breaking_news FROM newsroom_memberships WHERE email=? AND active=1', identity?.email || '').first();
  if (!row || !ASSIGNABLE_NEWSROOM_ROLES.includes(row.role)) fail();
  const categoryIds = scopes(row.category_ids_json);
  const canPublish = row.role === 'admin' && row.can_publish === 1;
  const canPublishAnnouncements = row.role === 'admin' && row.can_publish_announcements === 1;
  const canPublishBreakingNews = row.role === 'admin' && canPublish && row.can_publish_breaking_news === 1;
  return { ...identity, newsroomAccess: true, newsroomRole: row.role, newsroomPermissions: newsroomPermissions(row.role, { canPublish, canPublishAnnouncements, canPublishBreakingNews }), newsroomCategories: categoryIds, newsroomCanPublish: canPublish, newsroomCanPublishAnnouncements: canPublishAnnouncements, newsroomCanPublishBreakingNews: canPublishBreakingNews, cmsAccess: false, platformOwner: false };
}

export function assertNewsroomCategory(identity, categoryId, { publish = false, manage = false } = {}) {
  if (!NEWSROOM_ROLES.includes(identity?.newsroomRole) || identity.newsroomRole === 'owner' && !isNewsroomOwner(identity) || !validCategoryId(categoryId)
    || identity.newsroomCategories !== null && (!Array.isArray(identity.newsroomCategories) || !identity.newsroomCategories.includes(categoryId))) fail('newsroom_category_forbidden');
  if (manage && !['owner', 'admin', 'manager'].includes(identity.newsroomRole)) fail();
  if (publish && (!identity.newsroomCanPublish || !['owner', 'admin'].includes(identity.newsroomRole))) fail('newsroom_publish_forbidden');
}

const category = row => ({ id: row.id, nameAr: row.name_ar, nameEn: row.name_en, ownerApproval: row.owner_approval === 1, active: row.active === 1, revision: row.revision, updatedAt: new Date(row.updated_at).toISOString() });
export async function getNewsroomCategory(env, id) {
  if (!validCategoryId(id)) fail('newsroom_category_invalid');
  const row = await query(env, 'SELECT * FROM newsroom_categories WHERE id=? AND active=1', id).first();
  if (!row) fail('newsroom_category_invalid');
  return category(row);
}
const member = row => ({ email: row.email, displayName: row.display_name || '', role: row.role, active: row.active === 1 && ASSIGNABLE_NEWSROOM_ROLES.includes(row.role), categoryIds: scopes(row.category_ids_json), canPublish: row.role === 'admin' && row.can_publish === 1, canPublishAnnouncements: row.role === 'admin' && row.can_publish_announcements === 1, canPublishBreakingNews: row.role === 'admin' && row.can_publish === 1 && row.can_publish_breaking_news === 1, revision: row.revision, updatedAt: new Date(row.updated_at).toISOString() });
const expired = (row, at) => row.expires_at != null && row.expires_at <= at;
const settings = (row, at = Date.now()) => ({ announcementAr: row.announcement_ar, announcementEn: row.announcement_en, announcementEnabled: row.announcement_enabled === 1 && !expired(row, at),
  liveNow: row.live_now === 1 && !expired(row, at), expiresAt: row.expires_at == null ? null : new Date(row.expires_at).toISOString(), revision: row.revision, updatedAt: new Date(row.updated_at).toISOString() });

/** Announcement projection deliberately excludes all staff and operational data. */
export async function readNewsroomAnnouncement(env, { now = Date.now } = {}) {
  const empty = { announcementAr: '', announcementEn: '', announcementEnabled: false, liveNow: false, expiresAt: null };
  if (!env.CMS_DB?.prepare) return empty;
  let row;
  try { row = await env.CMS_DB.prepare('SELECT announcement_ar,announcement_en,announcement_enabled,live_now,expires_at FROM newsroom_settings WHERE id=1').first(); }
  catch (error) {
    if (/no such table:\s*newsroom_settings/i.test(String(error?.message || error))) return empty;
    fail('newsroom_announcement_unavailable', 503);
  }
  if (!row) return empty;
  const at = typeof now === 'function' ? now() : now;
  return { announcementAr: row.announcement_ar, announcementEn: row.announcement_en, announcementEnabled: row.announcement_enabled === 1 && !expired(row, at),
    liveNow: row.live_now === 1 && !expired(row, at), expiresAt: row.expires_at == null ? null : new Date(row.expires_at).toISOString() };
}

async function inputJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || request.headers.has('Content-Encoding')) fail('json_required', 415);
  const reader = request.body?.getReader();
  if (!reader) fail('invalid_json', 400);
  const chunks = [];
  let size = 0;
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
  try { return JSON.parse(new globalThis.TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { fail('invalid_json', 400); }
}

function auditStatement(env, identity, action, type, id, stamp, table, key, token) {
  return query(env, `INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at)
    SELECT ?,?,?,?,?,revision,? FROM ${table} WHERE ${key}=? AND mutation_token=?`, globalThis.crypto.randomUUID(), identity.email, action, type, String(id), stamp, id, token);
}

async function saveMember(request, env, identity) {
  if (!identity.platformOwner || identity.email !== ADMIN_EMAIL) fail();
  const input = await inputJson(request);
  fields(input, ['email', 'displayName', 'role', 'active', 'categoryIds', 'canPublish', 'canPublishAnnouncements', 'canPublishBreakingNews', 'revision']);
  if (typeof input.email !== 'string' || input.email.length > 254 || !emailPattern.test(input.email)) fail('newsroom_member_invalid', 400);
  const email = input.email.toLowerCase();
  if (email === ADMIN_EMAIL) fail('platform_owner_immutable');
  const current = await query(env, 'SELECT * FROM newsroom_memberships WHERE email=?', email).first();
  if (current) { revisionRequired(input.revision); if (input.revision !== current.revision) fail('revision_conflict', 409); }
  else if (request.method === 'DELETE') fail('newsroom_member_not_found', 404);
  else if (input.revision !== undefined) fail('revision_conflict', 409);
  const displayName = input.displayName === undefined ? current?.display_name || '' : cleanText(input.displayName, 120);
  let role = current?.role, active = false, categoryIds = current ? scopes(current.category_ids_json) : null, canPublish = false;
  let canPublishAnnouncements = current?.can_publish_announcements === 1, canPublishBreakingNews = current?.can_publish_breaking_news === 1;
  if (request.method === 'PUT') {
    if (!ASSIGNABLE_NEWSROOM_ROLES.includes(input.role) || typeof input.active !== 'boolean' || typeof input.canPublish !== 'boolean') fail('newsroom_member_invalid', 400);
    if (input.categoryIds !== null && (!Array.isArray(input.categoryIds) || input.categoryIds.length < 1 || input.categoryIds.length > 50
      || input.categoryIds.some(id => !validCategoryId(id)) || new Set(input.categoryIds).size !== input.categoryIds.length)) fail('newsroom_member_invalid', 400);
    role = input.role; active = input.active; categoryIds = scopes(input.categoryIds); canPublish = input.canPublish;
    for (const key of ['canPublishAnnouncements', 'canPublishBreakingNews']) if (input[key] !== undefined && typeof input[key] !== 'boolean') fail('newsroom_member_invalid', 400);
    canPublishAnnouncements = input.canPublishAnnouncements ?? canPublishAnnouncements;
    canPublishBreakingNews = input.canPublishBreakingNews ?? canPublishBreakingNews;
    if (['manager', 'editor'].includes(role) && (canPublishAnnouncements || canPublishBreakingNews)
      || role === 'admin' && canPublishBreakingNews && !canPublish) fail('newsroom_member_invalid', 400);
    if (['manager', 'editor'].includes(role) && canPublish) fail('newsroom_member_invalid', 400);
    for (const id of categoryIds || []) await getNewsroomCategory(env, id);
  }
  const stamp = Date.now(), token = globalThis.crypto.randomUUID();
  const categoryGuard = request.method === 'PUT' && categoryIds !== null
    ? { sql: 'NOT EXISTS(SELECT 1 FROM json_each(?) AS scope WHERE NOT EXISTS(SELECT 1 FROM newsroom_categories WHERE id=scope.value AND active=1))', args: [JSON.stringify(categoryIds)] }
    : { sql: '1', args: [] };
  const operation = current
    ? query(env, `UPDATE newsroom_memberships SET display_name=?,role=?,active=?,category_ids_json=?,can_publish=?,can_publish_announcements=?,can_publish_breaking_news=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE email=? AND revision=? AND ${categoryGuard.sql} RETURNING email`, displayName, role, active ? 1 : 0, categoryIds === null ? null : JSON.stringify(categoryIds), request.method === 'DELETE' ? current.can_publish : canPublish ? 1 : 0, canPublishAnnouncements ? 1 : 0, canPublishBreakingNews ? 1 : 0, stamp, identity.email, token, email, input.revision, ...categoryGuard.args)
    : query(env, `INSERT INTO newsroom_memberships(email,display_name,role,active,category_ids_json,can_publish,can_publish_announcements,can_publish_breaking_news,updated_at,updated_by,mutation_token) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${categoryGuard.sql} RETURNING email`, email, displayName, role, active ? 1 : 0, categoryIds === null ? null : JSON.stringify(categoryIds), canPublish ? 1 : 0, canPublishAnnouncements ? 1 : 0, canPublishBreakingNews ? 1 : 0, stamp, identity.email, token, ...categoryGuard.args);
  const event = !active ? 'role_revoked' : current ? 'role_updated' : 'role_assigned';
  const notification = query(env, `INSERT INTO newsroom_notifications(id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM newsroom_memberships WHERE email=? AND mutation_token=?)`,
  globalThis.crypto.randomUUID(), `membership:${email}:${token}`, email, event, JSON.stringify({ role, categoryIds, canPublish: request.method === 'DELETE' ? current.can_publish === 1 : canPublish, canPublishAnnouncements, canPublishBreakingNews, assignedBy: identity.email }), 'ar', stamp, stamp, stamp, email, token);
  const result = await atomic(env, [operation, auditStatement(env, identity, event, 'membership', email, stamp, 'newsroom_memberships', 'email', token), notification]);
  if (!result[0].results?.length) fail('revision_conflict', 409);
  return respond({ member: member(await query(env, 'SELECT * FROM newsroom_memberships WHERE email=?', email).first()), notification: 'queued' });
}

async function deleteMember(request, env, identity, rawEmail) {
  if (!identity.platformOwner || identity.email !== ADMIN_EMAIL) fail();
  let email;
  try { email = decodeURIComponent(rawEmail).toLowerCase(); } catch { fail('newsroom_member_invalid', 400); }
  if (email === ADMIN_EMAIL || !emailPattern.test(email)) fail('newsroom_member_invalid', 400);
  const input = await inputJson(request);
  fields(input, ['revision']);
  revisionRequired(input.revision);
  const current = await query(env, 'SELECT * FROM newsroom_memberships WHERE email=?', email).first();
  if (!current) fail('newsroom_member_not_found', 404);
  if (input.revision !== current.revision) fail('revision_conflict', 409);
  const stamp = Date.now(), token = globalThis.crypto.randomUUID();
  const result = await atomic(env, [
    query(env, `INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at)
      SELECT ?,?,'membership_deleted','membership',email,revision,? FROM newsroom_memberships WHERE email=? AND revision=?`,
    globalThis.crypto.randomUUID(), identity.email, stamp, email, input.revision),
    query(env, `INSERT INTO newsroom_notifications(id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM newsroom_memberships WHERE email=? AND revision=?)`,
    globalThis.crypto.randomUUID(), `membership:${email}:deleted:${token}`, email, 'role_revoked',
    JSON.stringify({ role: current.role, categoryIds: scopes(current.category_ids_json), canPublish: current.can_publish === 1,
      canPublishAnnouncements: current.can_publish_announcements === 1, canPublishBreakingNews: current.can_publish_breaking_news === 1, assignedBy: identity.email }),
    'ar', stamp, stamp, stamp, email, input.revision),
    query(env, 'DELETE FROM newsroom_memberships WHERE email=? AND revision=? RETURNING email', email, input.revision),
  ]);
  if (!result[2].results?.length) fail('revision_conflict', 409);
  return respond({ deleted: true, email });
}

async function saveCategory(request, env, identity) {
  if (!isNewsroomOwner(identity)) fail();
  const input = await inputJson(request);
  fields(input, ['id', 'nameAr', 'nameEn', 'ownerApproval', 'active', 'revision']);
  if (!validCategoryId(input.id)) fail('newsroom_category_invalid', 400);
  const current = await query(env, 'SELECT * FROM newsroom_categories WHERE id=?', input.id).first();
  if (current) { revisionRequired(input.revision); if (current.revision !== input.revision) fail('revision_conflict', 409); }
  else if (request.method === 'DELETE') fail('newsroom_category_not_found', 404);
  else if (input.revision !== undefined) fail('revision_conflict', 409);
  const active = request.method !== 'DELETE' && input.active;
  if (input.id === 'general' && !active) fail('newsroom_general_category_required', 400);
  let nameAr = current?.name_ar, nameEn = current?.name_en, ownerApproval = current?.owner_approval === 1;
  if (request.method === 'PUT') {
    nameAr = cleanText(input.nameAr, 100, true); nameEn = cleanText(input.nameEn, 100, true);
    if (typeof input.active !== 'boolean' || typeof input.ownerApproval !== 'boolean') fail('newsroom_category_invalid', 400);
    ownerApproval = input.ownerApproval;
  }
  const stamp = Date.now(), token = globalThis.crypto.randomUUID();
  const operation = current
    ? query(env, 'UPDATE newsroom_categories SET name_ar=?,name_en=?,owner_approval=?,active=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE id=? AND revision=? RETURNING id', nameAr, nameEn, ownerApproval ? 1 : 0, active ? 1 : 0, stamp, identity.email, token, input.id, input.revision)
    // Retain the last category audit revision if audit retention changes: it
    // prevents an old confirmation from matching a recreated category ID.
    : query(env, `INSERT INTO newsroom_categories(id,name_ar,name_en,owner_approval,active,updated_at,updated_by,mutation_token,revision)
      VALUES(?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(revision),0)+1 FROM newsroom_audit WHERE entity_type='category' AND entity_id=?)) RETURNING id`, input.id, nameAr, nameEn, ownerApproval ? 1 : 0, active ? 1 : 0, stamp, identity.email, token, input.id);
  const result = await atomic(env, [operation, auditStatement(env, identity, active ? 'category_saved' : 'category_disabled', 'category', input.id, stamp, 'newsroom_categories', 'id', token)]);
  if (!result[0].results?.length) fail('revision_conflict', 409);
  return respond({ category: category(await query(env, 'SELECT * FROM newsroom_categories WHERE id=?', input.id).first()) });
}

async function deleteCategory(request, env, identity, id) {
  if (!isNewsroomOwner(identity)) fail();
  if (!validCategoryId(id)) fail('newsroom_category_invalid', 400);
  const input = await inputJson(request);
  fields(input, ['revision']); revisionRequired(input.revision);
  if (id === 'general') fail('newsroom_general_category_required', 400);
  const current = await query(env, 'SELECT revision FROM newsroom_categories WHERE id=?', id).first();
  if (!current) fail('newsroom_category_not_found', 404);
  if (current.revision !== input.revision) fail('revision_conflict', 409);
  const unused = `NOT EXISTS(SELECT 1 FROM newsroom_post_workflow WHERE category_id=?)
    AND NOT EXISTS(SELECT 1 FROM newsroom_memberships,json_each(category_ids_json) AS scope WHERE scope.value=?)`;
  const isUnused = async () => (await query(env, `SELECT ${unused} AS unused`, id, id).first()).unused === 1;
  if (!await isUnused()) fail('newsroom_category_in_use', 409);
  const stamp = Date.now();
  const result = await atomic(env, [
    query(env, `INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at)
      SELECT ?,?,'category_deleted','category',id,revision,? FROM newsroom_categories WHERE id=? AND revision=? AND ${unused}`,
    globalThis.crypto.randomUUID(), identity.email, stamp, id, input.revision, id, id),
    query(env, `DELETE FROM newsroom_categories WHERE id=? AND revision=? AND ${unused} RETURNING id`, id, input.revision, id, id),
  ]);
  if (!result[1].results?.length) {
    const latest = await query(env, 'SELECT revision FROM newsroom_categories WHERE id=?', id).first();
    if (latest?.revision === input.revision && !await isUnused()) fail('newsroom_category_in_use', 409);
    fail('revision_conflict', 409);
  }
  return respond({ deleted: true, id });
}

async function saveSettings(request, env, identity) {
  if (!isNewsroomOwner(identity)) fail();
  const input = await inputJson(request);
  fields(input, ['announcementAr', 'announcementEn', 'announcementEnabled', 'liveNow', 'revision']);
  revisionRequired(input.revision);
  const announcementAr = cleanText(input.announcementAr, 500), announcementEn = cleanText(input.announcementEn, 500);
  if (typeof input.announcementEnabled !== 'boolean' || typeof input.liveNow !== 'boolean' || input.announcementEnabled && (!announcementAr || !announcementEn)) fail('newsroom_settings_invalid', 400);
  const stamp = Date.now(), token = globalThis.crypto.randomUUID();
  const result = await atomic(env, [
    query(env, 'UPDATE newsroom_settings SET announcement_ar=?,announcement_en=?,announcement_enabled=?,live_now=?,expires_at=NULL,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE id=1 AND revision=? RETURNING id', announcementAr, announcementEn, input.announcementEnabled ? 1 : 0, input.liveNow ? 1 : 0, stamp, identity.email, token, input.revision),
    auditStatement(env, identity, 'settings_saved', 'settings', 1, stamp, 'newsroom_settings', 'id', token),
  ]);
  if (!result[0].results?.length) fail('revision_conflict', 409);
  return respond(settings(await query(env, 'SELECT * FROM newsroom_settings WHERE id=1').first()));
}

/** The Worker must authenticate and enforce same-origin CSRF before mutations. */
export async function handleNewsroomAdmin(request, env, identity) {
  if (!NEWSROOM_ROLES.includes(identity?.newsroomRole) || identity.newsroomRole === 'owner' && !isNewsroomOwner(identity)) fail();
  const url = new globalThis.URL(request.url), endpoint = url.pathname.replace(/\/$/, '');
  const reviewers = endpoint === '/api/admin/newsroom/reviewers';
  if (url.search && (!reviewers || [...url.searchParams.keys()].some(key => key !== 'categoryId') || url.searchParams.getAll('categoryId').length !== 1)) fail('invalid_query', 400);
  if (reviewers) {
    if (request.method !== 'GET') fail('method_not_allowed', 405);
    const categoryId = url.searchParams.get('categoryId');
    if (categoryId) { assertNewsroomCategory(identity, categoryId); await getNewsroomCategory(env, categoryId); }
    const { results } = await query(env, "SELECT * FROM newsroom_memberships WHERE active=1 AND role IN ('admin','manager') ORDER BY email").all();
    const visible = results.map(member).filter(value => categoryId
      ? value.categoryIds === null || value.categoryIds.includes(categoryId)
      : identity.newsroomCategories === null || value.categoryIds === null || value.categoryIds.some(id => identity.newsroomCategories.includes(id)));
    return respond({ reviewers: [{ email: ADMIN_EMAIL, role: 'owner', categoryIds: null, canPublish: true }, ...visible.map(value => ({ email: value.email, displayName: value.displayName, role: value.role, categoryIds: value.categoryIds, canPublish: value.canPublish }))] });
  }
  if (endpoint === '/api/admin/newsroom/members') {
    if (!identity.platformOwner || identity.email !== ADMIN_EMAIL) fail();
    if (request.method === 'GET') {
      const { results } = await query(env, 'SELECT * FROM newsroom_memberships ORDER BY email').all();
      return respond({ members: [{ email: ADMIN_EMAIL, role: 'owner', active: true, categoryIds: null, canPublish: true, canPublishAnnouncements: true, canPublishBreakingNews: true, revision: 0, updatedAt: null, platformOwner: true }, ...results.map(member)], platformOwner: ADMIN_EMAIL });
    }
    if (!['PUT', 'DELETE'].includes(request.method)) fail('method_not_allowed', 405);
    return saveMember(request, env, identity);
  }
  const memberDelete = endpoint.match(/^\/api\/admin\/newsroom\/members\/([^/]+)$/);
  if (memberDelete) {
    if (request.method !== 'DELETE') fail('method_not_allowed', 405);
    return deleteMember(request, env, identity, memberDelete[1]);
  }
  if (endpoint === '/api/admin/newsroom/categories') {
    if (request.method === 'GET') {
      const { results } = await query(env, `SELECT * FROM newsroom_categories${identity.newsroomRole === 'owner' ? '' : ' WHERE active=1'} ORDER BY id`).all();
      return respond({ categories: results.filter(row => identity.newsroomCategories === null || identity.newsroomCategories.includes(row.id)).map(category) });
    }
    if (!['PUT', 'DELETE'].includes(request.method)) fail('method_not_allowed', 405);
    return saveCategory(request, env, identity);
  }
  const categoryDelete = endpoint.match(/^\/api\/admin\/newsroom\/categories\/([^/]+)$/);
  if (categoryDelete) {
    if (request.method !== 'DELETE') fail('method_not_allowed', 405);
    return deleteCategory(request, env, identity, categoryDelete[1]);
  }
  if (endpoint === '/api/admin/newsroom/settings') {
    if (request.method === 'GET') {
      const row = await query(env, 'SELECT * FROM newsroom_settings WHERE id=1').first();
      if (!row) fail('newsroom_setup_required', 503);
      let notifications;
      if (identity.newsroomRole === 'owner') {
        notifications = { pending: 0, sending: 0, sent: 0, failed: 0, ambiguous: 0 };
        const { results } = await query(env, 'SELECT status,COUNT(*) AS total FROM newsroom_notifications GROUP BY status').all();
        for (const item of results) if (Object.hasOwn(notifications, item.status)) notifications[item.status] = item.total;
      }
      return respond({ ...settings(row), emailReady: Boolean(env.NEWSROOM_EMAIL?.fetch), ...(notifications ? { notifications } : {}) });
    }
    if (request.method !== 'PUT') fail('method_not_allowed', 405);
    return saveSettings(request, env, identity);
  }
  fail('not_found', 404);
}
