import { ADMIN_EMAIL, createAccessAuthenticator } from './auth.mjs';
import { CmsError } from './errors.mjs';
import { DEFAULT_NEWSROOM_ROLES, NEWSROOM_CAPABILITY_IDS, defaultMemberGrants, effectiveNewsroomPermissions, isWriterOnlyRole, rolePermissions } from '../../shared/newsroom-roles.mjs';
import { getNewsroomRole, hasNewsroomCapability, roleCapabilitySql, currentMemberCapabilitySql, handleNewsroomRoles } from './newsroom-roles.mjs';
import { attachStaffMemberProfiles, handleStaffDirectory, prepareStaffMemberProfile } from './newsroom-staff.mjs';

export const NEWSROOM_ROLES = Object.freeze(['owner', 'writer', 'publisher', 'broadcaster', 'manager']);
export const ASSIGNABLE_NEWSROOM_ROLES = Object.freeze(['writer', 'publisher', 'broadcaster', 'manager']);
export const isNewsroomOwner = identity => identity?.email === ADMIN_EMAIL
  && identity?.platformOwner === true && identity?.newsroomRole === 'owner';
const categoryPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const emailPattern = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;
const ownerPermissions = [...NEWSROOM_CAPABILITY_IDS, 'newsroom.roles.manage', 'newsroom.members.manage', 'newsroom.settings.manage'];
const joinedMembers = `SELECT m.*,r.name_ar AS role_name_ar,r.name_en AS role_name_en,r.profile AS role_profile,r.permissions_json,r.active AS role_active,r.deleted_at AS role_deleted_at,r.revision AS role_revision FROM newsroom_memberships m LEFT JOIN newsroom_roles r ON r.id=m.role`;
const memberRow = (env,email) => query(env, `${joinedMembers} WHERE m.email=?`,email).first();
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
    try { return Boolean(await query(env, `SELECT 1 AS permitted WHERE ${currentMemberCapabilitySql('?','newsroom.access')}`, email).first()); }
    catch { return false; }
  } });
}
export const authenticateNewsroomAccess = createNewsroomAuthenticator();

export function newsroomPermissions(role, { canPublish=false, canPublishAnnouncements=false, canPublishBreakingNews=false, platformOwner=false, permissions }={}) {
  if (role==='owner') return new Set(platformOwner?ownerPermissions:[]);
  const definition=permissions?{permissions}:DEFAULT_NEWSROOM_ROLES.find(value=>value.id===role);
  return effectiveNewsroomPermissions(definition,{canPublish,canPublishAnnouncements,canPublishBreakingNews});
}

/** Both the membership and the mutable catalog are re-read for every request. */
export async function newsroomIdentity(identity,env) {
  if(identity?.email===ADMIN_EMAIL)return {...identity,newsroomAccess:true,newsroomRole:'owner',newsroomRoleNameAr:'المالك',newsroomRoleNameEn:'Owner',newsroomRoleProfile:null,newsroomRoleRevision:0,newsroomPermissions:new Set(ownerPermissions),newsroomCategories:null,newsroomCanPublish:true,newsroomCanPublishAnnouncements:true,newsroomCanPublishBreakingNews:true,cmsAccess:true,platformOwner:true};
  const row=await memberRow(env,identity?.email||'');
  if(!row||row.active!==1||row.role_active!==1||row.role_deleted_at!=null||['owner','admin','editor','legacy-owner'].includes(row.role))fail();
  const permissions=effectiveNewsroomPermissions({permissions:rolePermissions(row.permissions_json)},{canPublish:row.can_publish===1,canPublishAnnouncements:row.can_publish_announcements===1,canPublishBreakingNews:row.can_publish_breaking_news===1});
  if(!permissions.has('newsroom.access'))fail();
  return {...identity,newsroomAccess:true,newsroomRole:row.role,newsroomRoleNameAr:row.role_name_ar,newsroomRoleNameEn:row.role_name_en,newsroomRoleProfile:row.role_profile,newsroomRoleRevision:row.role_revision,newsroomPermissions:permissions,newsroomCategories:scopes(row.category_ids_json),newsroomCanPublish:permissions.has('newsroom.posts.publish')||permissions.has('newsroom.posts.publish-unrestricted'),newsroomCanPublishAnnouncements:row.can_publish_announcements===1&&(permissions.has('newsroom.announcements.publish')||permissions.has('newsroom.announcements.live')),newsroomCanPublishBreakingNews:permissions.has('newsroom.posts.breaking-direct'),cmsAccess:false,platformOwner:false};
}

export function assertNewsroomCategory(identity,categoryId,{publish=false,manage=false}={}) {
  if(!hasNewsroomCapability(identity,'newsroom.access')||!validCategoryId(categoryId)||identity.newsroomCategories!==null&&(!Array.isArray(identity.newsroomCategories)||!identity.newsroomCategories.includes(categoryId)))fail('newsroom_category_forbidden');
  if(manage&&!hasNewsroomCapability(identity,'newsroom.posts.review'))fail();
  if(publish&&!hasNewsroomCapability(identity,'newsroom.posts.publish')&&!hasNewsroomCapability(identity,'newsroom.posts.publish-unrestricted'))fail('newsroom_publish_forbidden');
}

const category = row => ({ id: row.id, nameAr: row.name_ar, nameEn: row.name_en, ownerApproval: row.owner_approval === 1, active: row.active === 1, revision: row.revision, updatedAt: new Date(row.updated_at).toISOString() });
export async function getNewsroomCategory(env, id) {
  if (!validCategoryId(id)) fail('newsroom_category_invalid');
  const row = await query(env, 'SELECT * FROM newsroom_categories WHERE id=? AND active=1', id).first();
  if (!row) fail('newsroom_category_invalid');
  return category(row);
}
const member = row => {
  const permissions=rolePermissions(row.permissions_json),effective=effectiveNewsroomPermissions({permissions},{canPublish:row.can_publish===1,canPublishAnnouncements:row.can_publish_announcements===1,canPublishBreakingNews:row.can_publish_breaking_news===1});
  return {email:row.email,displayName:row.display_name||'',role:row.role,roleNameAr:row.role_name_ar||'',roleNameEn:row.role_name_en||row.role,roleProfile:row.role_profile||'writer',permissions,effectivePermissions:[...effective],active:row.active===1&&row.role_active===1&&row.role_deleted_at==null&&effective.has('newsroom.access'),categoryIds:scopes(row.category_ids_json),canPublish:row.can_publish===1,canPublishAnnouncements:row.can_publish_announcements===1,canPublishBreakingNews:row.can_publish_breaking_news===1,revision:row.revision,updatedAt:new Date(row.updated_at).toISOString()};
};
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

async function inputJson(request,maximum=8192) {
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
      if (size > maximum) fail('request_too_large', 413);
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
  if (!isNewsroomOwner(identity)) fail();
  const input = await inputJson(request,32768);
  fields(input, ['email', 'displayName', 'firstName','lastName','phone','socialLinks','profileRevision','role', 'active', 'categoryIds', 'canPublish', 'canPublishAnnouncements', 'canPublishBreakingNews', 'revision']);
  if (typeof input.email !== 'string' || input.email.length > 254 || !emailPattern.test(input.email)) fail('newsroom_member_invalid', 400);
  const email = input.email.toLowerCase();
  if (email === ADMIN_EMAIL) fail('platform_owner_immutable');
  const current = await query(env, 'SELECT * FROM newsroom_memberships WHERE email=?', email).first();
  if (current) { revisionRequired(input.revision); if (input.revision !== current.revision) fail('revision_conflict', 409); }
  else if (request.method === 'DELETE') fail('newsroom_member_not_found', 404);
  else if (input.revision !== undefined) fail('revision_conflict', 409);
  let displayName = input.displayName === undefined ? current?.display_name || '' : cleanText(input.displayName, 120);
  let profileChange=null;
  let role = current?.role, active = false, categoryIds = current ? scopes(current.category_ids_json) : null, canPublish = false;
  let canPublishAnnouncements = current?.can_publish_announcements === 1, canPublishBreakingNews = current?.can_publish_breaking_news === 1;
  let roleDefinition;
  if (request.method === 'PUT') {
    roleDefinition=typeof input.role==='string'?await getNewsroomRole(env,input.role):null;
    if(!roleDefinition||roleDefinition.id==='legacy-owner'||typeof input.active!=='boolean')fail('newsroom_member_invalid',400);
    if(input.categoryIds!==null&&(!Array.isArray(input.categoryIds)||input.categoryIds.length<1||input.categoryIds.length>50||input.categoryIds.some(id=>!validCategoryId(id))||new Set(input.categoryIds).size!==input.categoryIds.length))fail('newsroom_member_invalid',400);
    const defaults=defaultMemberGrants(roleDefinition.profile);
    const articleEligible=['newsroom.posts.publish','newsroom.posts.publish-unrestricted','newsroom.posts.stop'].some(key=>roleDefinition.permissions.includes(key));
    const announcementEligible=['newsroom.announcements.publish','newsroom.announcements.live'].some(key=>roleDefinition.permissions.includes(key));
    defaults.canPublish&&=articleEligible;defaults.canPublishAnnouncements&&=announcementEligible;
    role=input.role;active=input.active;categoryIds=scopes(input.categoryIds);
    for(const key of ['canPublish','canPublishAnnouncements','canPublishBreakingNews'])if(input[key]!==undefined&&typeof input[key]!=='boolean')fail('newsroom_member_invalid',400);
    canPublish=input.canPublish??(current?current.can_publish===1:defaults.canPublish);
    canPublishAnnouncements=input.canPublishAnnouncements??(current?current.can_publish_announcements===1:defaults.canPublishAnnouncements);
    canPublishBreakingNews=input.canPublishBreakingNews??(current?current.can_publish_breaking_news===1:defaults.canPublishBreakingNews);
    const preserved=key=>current?.role===role&&current[key]===1;
    if(canPublish&&!articleEligible&&!preserved('can_publish')||canPublishAnnouncements&&!announcementEligible&&!preserved('can_publish_announcements')||canPublishBreakingNews&&(!canPublish||(!roleDefinition.permissions.includes('newsroom.posts.breaking-direct')||!roleDefinition.permissions.includes('newsroom.posts.publish'))&&!preserved('can_publish_breaking_news')))fail('newsroom_member_invalid',400);
    for (const id of categoryIds || []) await getNewsroomCategory(env, id);
    profileChange=await prepareStaffMemberProfile(env,input,{email,actor:identity.email,currentDisplayName:displayName,inheritDisplayName:input.displayName===undefined});
    displayName=profileChange.displayName;
  }
  const stamp = Date.now(), token = globalThis.crypto.randomUUID();
  const categoryGuard = request.method === 'PUT' && categoryIds !== null
    ? { sql: 'NOT EXISTS(SELECT 1 FROM json_each(?) AS scope WHERE NOT EXISTS(SELECT 1 FROM newsroom_categories WHERE id=scope.value AND active=1))', args: [JSON.stringify(categoryIds)] }
    : { sql: '1', args: [] };
  if(request.method==='PUT'){categoryGuard.sql+=` AND EXISTS(SELECT 1 FROM newsroom_roles WHERE id=? AND active=1 AND deleted_at IS NULL AND revision=?)`;categoryGuard.args.push(role,roleDefinition.revision);}
  if(profileChange){categoryGuard.sql+=` AND (${profileChange.guard.sql})`;categoryGuard.args.push(...profileChange.guard.args);}
  const operation = current
    ? query(env, `UPDATE newsroom_memberships SET display_name=?,role=?,active=?,category_ids_json=?,can_publish=?,can_publish_announcements=?,can_publish_breaking_news=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE email=? AND revision=? AND ${categoryGuard.sql} RETURNING email`, displayName, role, active ? 1 : 0, categoryIds === null ? null : JSON.stringify(categoryIds), request.method === 'DELETE' ? current.can_publish : canPublish ? 1 : 0, canPublishAnnouncements ? 1 : 0, canPublishBreakingNews ? 1 : 0, stamp, identity.email, token, email, input.revision, ...categoryGuard.args)
    : query(env, `INSERT INTO newsroom_memberships(email,display_name,role,active,category_ids_json,can_publish,can_publish_announcements,can_publish_breaking_news,updated_at,updated_by,mutation_token) SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE ${categoryGuard.sql} RETURNING email`, email, displayName, role, active ? 1 : 0, categoryIds === null ? null : JSON.stringify(categoryIds), canPublish ? 1 : 0, canPublishAnnouncements ? 1 : 0, canPublishBreakingNews ? 1 : 0, stamp, identity.email, token, ...categoryGuard.args);
  const event = !active ? 'role_revoked' : current ? 'role_updated' : 'role_assigned';
  const notificationRole=roleDefinition??await getNewsroomRole(env,role,{includeInactive:true});
  const notification = query(env, `INSERT INTO newsroom_notifications(id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at)
    SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM newsroom_memberships WHERE email=? AND mutation_token=?)`,
  globalThis.crypto.randomUUID(), `membership:${email}:${token}`, email, event, JSON.stringify({ role,roleNameAr:notificationRole?.nameAr||role,roleNameEn:notificationRole?.nameEn||role, categoryIds, canPublish: request.method === 'DELETE' ? current.can_publish === 1 : canPublish, canPublishAnnouncements, canPublishBreakingNews, assignedBy: identity.email }), 'ar', stamp, stamp, stamp, email, token);
  const result = await atomic(env, [operation, auditStatement(env, identity, event, 'membership', email, stamp, 'newsroom_memberships', 'email', token), notification,...(profileChange?.statements({token,at:stamp})||[])]);
  if (!result[0].results?.length) fail('revision_conflict', 409);
  return respond({ member: (await attachStaffMemberProfiles(env,[member(await memberRow(env,email))]))[0], notification: 'queued' });
}

async function deleteMember(request, env, identity, rawEmail) {
  if (!isNewsroomOwner(identity)) fail();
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
  const notificationRole=await getNewsroomRole(env,current.role,{includeInactive:true});
  const result = await atomic(env, [
    query(env, `INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at)
      SELECT ?,?,'membership_deleted','membership',email,revision,? FROM newsroom_memberships WHERE email=? AND revision=?`,
    globalThis.crypto.randomUUID(), identity.email, stamp, email, input.revision),
    query(env, `INSERT INTO newsroom_notifications(id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at)
      SELECT ?,?,?,?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM newsroom_memberships WHERE email=? AND revision=?)`,
    globalThis.crypto.randomUUID(), `membership:${email}:deleted:${token}`, email, 'role_revoked',
    JSON.stringify({ role: current.role,roleNameAr:notificationRole?.nameAr||current.role,roleNameEn:notificationRole?.nameEn||current.role, categoryIds: scopes(current.category_ids_json), canPublish: current.can_publish === 1,
      canPublishAnnouncements: current.can_publish_announcements === 1, canPublishBreakingNews: current.can_publish_breaking_news === 1, assignedBy: identity.email }),
    'ar', stamp, stamp, stamp, email, input.revision),
    query(env, 'DELETE FROM newsroom_memberships WHERE email=? AND revision=? RETURNING email', email, input.revision),
  ]);
  if (!result[2].results?.length) fail('revision_conflict', 409);
  return respond({ deleted: true, email });
}

async function saveCategory(request, env, identity) {
  if (!hasNewsroomCapability(identity,'newsroom.categories.manage')) fail();
  const input = await inputJson(request);
  fields(input, ['id', 'nameAr', 'nameEn', 'ownerApproval', 'active', 'revision']);
  if (!validCategoryId(input.id)) fail('newsroom_category_invalid', 400);
  const current = await query(env, 'SELECT * FROM newsroom_categories WHERE id=?', input.id).first();
  if (current) { revisionRequired(input.revision); if (current.revision !== input.revision) fail('revision_conflict', 409); }
  else if (request.method === 'DELETE') fail('newsroom_category_not_found', 404);
  else if (input.revision !== undefined) fail('revision_conflict', 409);
  if(!isNewsroomOwner(identity)){assertNewsroomCategory(identity,input.id);if(!current&&identity.newsroomCategories!==null)fail('newsroom_category_forbidden');}
  const categoryAuthority=roleCapabilitySql(identity,'newsroom.categories.manage',{...(current?{categoryId:input.id}:{})});
  if(!current&&!isNewsroomOwner(identity)){
    categoryAuthority.sql+=` AND EXISTS(SELECT 1 FROM newsroom_memberships WHERE email=? AND category_ids_json IS NULL)`;
    categoryAuthority.args.push(identity.email);
  }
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
    ? query(env, `UPDATE newsroom_categories SET name_ar=?,name_en=?,owner_approval=?,active=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE id=? AND revision=? AND (${categoryAuthority.sql}) RETURNING id`, nameAr, nameEn, ownerApproval ? 1 : 0, active ? 1 : 0, stamp, identity.email, token, input.id, input.revision,...categoryAuthority.args)
    // Retain the last category audit revision if audit retention changes: it
    // prevents an old confirmation from matching a recreated category ID.
    : query(env, `INSERT INTO newsroom_categories(id,name_ar,name_en,owner_approval,active,updated_at,updated_by,mutation_token,revision)
      SELECT ?,?,?,?,?,?,?,?,(SELECT COALESCE(MAX(revision),0)+1 FROM newsroom_audit WHERE entity_type='category' AND entity_id=?) WHERE (${categoryAuthority.sql}) RETURNING id`, input.id, nameAr, nameEn, ownerApproval ? 1 : 0, active ? 1 : 0, stamp, identity.email, token, input.id,...categoryAuthority.args);
  const result = await atomic(env, [operation, auditStatement(env, identity, active ? 'category_saved' : 'category_disabled', 'category', input.id, stamp, 'newsroom_categories', 'id', token)]);
  if (!result[0].results?.length) fail('revision_conflict', 409);
  return respond({ category: category(await query(env, 'SELECT * FROM newsroom_categories WHERE id=?', input.id).first()) });
}

async function deleteCategory(request, env, identity, id) {
  if (!hasNewsroomCapability(identity,'newsroom.categories.manage')) fail();
  if (!validCategoryId(id)) fail('newsroom_category_invalid', 400);
  assertNewsroomCategory(identity,id);
  const authority=roleCapabilitySql(identity,'newsroom.categories.manage',{categoryId:id});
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
      SELECT ?,?,'category_deleted','category',id,revision,? FROM newsroom_categories WHERE id=? AND revision=? AND ${unused} AND (${authority.sql})`,
    globalThis.crypto.randomUUID(), identity.email, stamp, id, input.revision, id, id,...authority.args),
    query(env, `DELETE FROM newsroom_categories WHERE id=? AND revision=? AND ${unused} AND (${authority.sql}) RETURNING id`, id, input.revision, id, id,...authority.args),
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

const writerScopeFits = (identity,ids) => identity.newsroomCategories===null || ids!==null&&ids.every(id=>identity.newsroomCategories.includes(id));
async function writerCategories(request,env,identity) {
  if(!hasNewsroomCapability(identity,'newsroom.members.assign-writers'))fail();
  if(request.method==='GET'){
    const {results}=await query(env,`${joinedMembers} WHERE m.active=1 AND r.active=1 AND r.deleted_at IS NULL ORDER BY m.email`).all();
    const {results:categories}=await query(env,'SELECT * FROM newsroom_categories WHERE active=1 ORDER BY id').all();
    return respond({members:results.filter(row=>isWriterOnlyRole({profile:row.role_profile,permissions:rolePermissions(row.permissions_json)})&&writerScopeFits(identity,scopes(row.category_ids_json))).map(member),categories:categories.filter(row=>identity.newsroomCategories===null||identity.newsroomCategories.includes(row.id)).map(category),categoryIds:identity.newsroomCategories});
  }
  if(request.method!=='PUT')fail('method_not_allowed',405);
  const input=await inputJson(request);fields(input,['email','categoryIds','revision']);revisionRequired(input.revision);
  if(typeof input.email!=='string'||!emailPattern.test(input.email)||input.email.toLowerCase()===ADMIN_EMAIL)fail('newsroom_member_invalid',400);
  const email=input.email.toLowerCase(),row=await memberRow(env,email),ids=scopes(input.categoryIds);
  if(!row||row.active!==1||row.role_active!==1||row.role_deleted_at!=null||!isWriterOnlyRole({profile:row.role_profile,permissions:rolePermissions(row.permissions_json)})||!writerScopeFits(identity,scopes(row.category_ids_json))||!writerScopeFits(identity,ids))fail();
  if(row.revision!==input.revision)fail('revision_conflict',409);
  for(const id of ids||[])await getNewsroomCategory(env,id);
  const authority=roleCapabilitySql(identity,'newsroom.members.assign-writers'),scopeJson=ids===null?null:JSON.stringify(ids);
  const writerAllowed=JSON.stringify(DEFAULT_NEWSROOM_ROLES.find(value=>value.id==='writer').permissions);
  const guard=`(${authority.sql}) AND EXISTS(SELECT 1 FROM newsroom_roles target_role WHERE target_role.id=newsroom_memberships.role AND target_role.profile='writer' AND target_role.active=1 AND target_role.deleted_at IS NULL AND EXISTS(SELECT 1 FROM json_each(target_role.permissions_json) WHERE value='newsroom.access') AND NOT EXISTS(SELECT 1 FROM json_each(target_role.permissions_json) permission WHERE permission.value NOT IN (SELECT value FROM json_each(?)))) AND (?=1 OR EXISTS(SELECT 1 FROM newsroom_memberships actor WHERE actor.email=? AND (actor.category_ids_json IS NULL OR (? IS NOT NULL AND newsroom_memberships.category_ids_json IS NOT NULL AND NOT EXISTS(SELECT 1 FROM json_each(?) requested WHERE requested.value NOT IN (SELECT value FROM json_each(actor.category_ids_json))) AND NOT EXISTS(SELECT 1 FROM json_each(newsroom_memberships.category_ids_json) existing WHERE existing.value NOT IN (SELECT value FROM json_each(actor.category_ids_json))))))) AND NOT EXISTS(SELECT 1 FROM json_each(?) requested WHERE NOT EXISTS(SELECT 1 FROM newsroom_categories WHERE id=requested.value AND active=1))`;
  const stamp=Date.now(),token=crypto.randomUUID();
  const result=await atomic(env,[query(env,`UPDATE newsroom_memberships SET category_ids_json=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE email=? AND revision=? AND active=1 AND ${guard} RETURNING email`,scopeJson,stamp,identity.email,token,email,input.revision,...authority.args,writerAllowed,Number(isNewsroomOwner(identity)),identity.email,scopeJson,scopeJson,scopeJson),auditStatement(env,identity,'writer_categories_saved','membership',email,stamp,'newsroom_memberships','email',token),query(env,`INSERT INTO newsroom_notifications(id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at) SELECT ?,?,?,'role_updated',?,'ar',?,?,? WHERE EXISTS(SELECT 1 FROM newsroom_memberships WHERE email=? AND mutation_token=?)`,crypto.randomUUID(),`writer-categories:${email}:${token}`,email,JSON.stringify({role:row.role,roleNameAr:row.role_name_ar||row.role,roleNameEn:row.role_name_en||row.role,categoryIds:ids,assignedBy:identity.email}),stamp,stamp,stamp,email,token)]);
  if(!result[0]?.results?.length)fail('revision_conflict',409);
  return respond({member:member(await memberRow(env,email)),notification:'queued'});
}

/** The Worker authenticates and enforces same-origin CSRF before mutations. */
export async function handleNewsroomAdmin(request,env,identity) {
  if(!hasNewsroomCapability(identity,'newsroom.access'))fail();
  const url=new URL(request.url),endpoint=url.pathname.replace(/\/$/,'');
  const staff=await handleStaffDirectory(request,env,identity);if(staff)return staff;
  if(endpoint==='/api/admin/newsroom/roles'||endpoint.startsWith('/api/admin/newsroom/roles/'))return handleNewsroomRoles(request,env,identity);
  const reviewers=endpoint==='/api/admin/newsroom/reviewers';
  if(url.search&&(!reviewers||[...url.searchParams.keys()].some(key=>key!=='categoryId')||url.searchParams.getAll('categoryId').length!==1))fail('invalid_query',400);
  if(endpoint==='/api/admin/newsroom/writer-categories')return writerCategories(request,env,identity);
  if(reviewers){
    if(!hasNewsroomCapability(identity,'newsroom.reviewers.read'))fail();
    if(request.method!=='GET')fail('method_not_allowed',405);
    const categoryId=url.searchParams.get('categoryId');if(categoryId){assertNewsroomCategory(identity,categoryId);await getNewsroomCategory(env,categoryId);}
    const {results}=await query(env,`${joinedMembers} WHERE m.active=1 AND r.active=1 AND r.deleted_at IS NULL ORDER BY m.email`).all();
    const visible=results.map(member).filter(value=>value.effectivePermissions.includes('newsroom.posts.review')&&value.effectivePermissions.includes('newsroom.posts.read-all')).filter(value=>categoryId?value.categoryIds===null||value.categoryIds.includes(categoryId):identity.newsroomCategories===null||value.categoryIds===null||value.categoryIds.some(id=>identity.newsroomCategories.includes(id)));
    return respond({reviewers:[{email:ADMIN_EMAIL,role:'owner',roleNameAr:'المالك',roleNameEn:'Owner',roleProfile:null,categoryIds:null,canPublish:true,permissions:ownerPermissions,effectivePermissions:ownerPermissions},...visible]});
  }
  if(endpoint==='/api/admin/newsroom/members'){
    if(request.method==='GET'&&!isNewsroomOwner(identity)&&hasNewsroomCapability(identity,'newsroom.members.assign-writers'))return writerCategories(request,env,identity);
    if(!isNewsroomOwner(identity))fail();
    if(request.method==='GET'){
      const {results}=await query(env,`${joinedMembers} ORDER BY m.email`).all();
      const members=[{email:ADMIN_EMAIL,role:'owner',roleNameAr:'المالك',roleNameEn:'Owner',roleProfile:null,permissions:ownerPermissions,effectivePermissions:ownerPermissions,active:true,categoryIds:null,canPublish:true,canPublishAnnouncements:true,canPublishBreakingNews:true,revision:0,updatedAt:null,platformOwner:true},...results.filter(row=>row.email!==ADMIN_EMAIL).map(member)];
      return respond({members:await attachStaffMemberProfiles(env,members),platformOwner:ADMIN_EMAIL});
    }
    if(!['PUT','DELETE'].includes(request.method))fail('method_not_allowed',405);return saveMember(request,env,identity);
  }
  const memberDelete=endpoint.match(/^\/api\/admin\/newsroom\/members\/([^/]+)$/);
  if(memberDelete){if(request.method!=='DELETE')fail('method_not_allowed',405);return deleteMember(request,env,identity,memberDelete[1]);}
  if(endpoint==='/api/admin/newsroom/categories'){
    if(request.method==='GET'){
      if(!hasNewsroomCapability(identity,'newsroom.categories.read'))fail();
      const {results}=await query(env,`SELECT * FROM newsroom_categories${isNewsroomOwner(identity)||hasNewsroomCapability(identity,'newsroom.categories.manage')?'':' WHERE active=1'} ORDER BY id`).all();
      return respond({categories:results.filter(row=>identity.newsroomCategories===null||identity.newsroomCategories.includes(row.id)).map(category)});
    }
    if(!['PUT','DELETE'].includes(request.method))fail('method_not_allowed',405);return saveCategory(request,env,identity);
  }
  const categoryDelete=endpoint.match(/^\/api\/admin\/newsroom\/categories\/([^/]+)$/);
  if(categoryDelete){if(request.method!=='DELETE')fail('method_not_allowed',405);return deleteCategory(request,env,identity,categoryDelete[1]);}
  if(endpoint==='/api/admin/newsroom/settings'){
    if(request.method==='GET'){
      if(!hasNewsroomCapability(identity,'newsroom.settings.read'))fail();
      const row=await query(env,'SELECT * FROM newsroom_settings WHERE id=1').first();if(!row)fail('newsroom_setup_required',503);
      let notifications;if(isNewsroomOwner(identity)){notifications={pending:0,sending:0,sent:0,failed:0,ambiguous:0};const {results}=await query(env,'SELECT status,COUNT(*) AS total FROM newsroom_notifications GROUP BY status').all();for(const item of results)if(Object.hasOwn(notifications,item.status))notifications[item.status]=item.total;}
      return respond({...settings(row),emailReady:Boolean(env.NEWSROOM_EMAIL?.fetch),...(notifications?{notifications}:{})});
    }
    if(request.method!=='PUT')fail('method_not_allowed',405);return saveSettings(request,env,identity);
  }
  fail('not_found',404);
}
