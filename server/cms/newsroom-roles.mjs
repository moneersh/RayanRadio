import { ADMIN_EMAIL } from './auth.mjs';
import { CmsError } from './errors.mjs';
import { NEWSROOM_CAPABILITIES, NEWSROOM_CAPABILITY_IDS, NEWSROOM_ROLE_PROFILES, RESERVED_NEWSROOM_ROLE_IDS, rolePermissions, validRolePermissions } from '../../shared/newsroom-roles.mjs';
export { effectiveNewsroomPermissions, defaultMemberGrants, isWriterOnlyRole, rolePermissions } from '../../shared/newsroom-roles.mjs';
const known = new Set(NEWSROOM_CAPABILITY_IDS);
// Evaluated per selected member: every recipient needs a distinct sender receipt.
const notificationIdSql = "lower(hex(randomblob(4))||'-'||hex(randomblob(2))||'-4'||substr(hex(randomblob(2)),2)||'-'||substr('89AB',(random() & 3)+1,1)||substr(hex(randomblob(2)),2)||'-'||hex(randomblob(6)))";
const owner = identity => identity?.email === ADMIN_EMAIL && identity?.platformOwner === true && identity?.newsroomRole === 'owner';
export const hasNewsroomCapability = (identity, capability) => owner(identity) || identity?.email !== ADMIN_EMAIL && identity?.platformOwner !== true && identity?.newsroomRole !== 'owner' && known.has(capability) && (identity?.newsroomPermissions instanceof Set ? identity.newsroomPermissions.has(capability) : Array.isArray(identity?.newsroomPermissions) && identity.newsroomPermissions.includes(capability));
const flagColumn = flag => flag === 'announcements' || flag === 'can_publish_announcements' ? 'can_publish_announcements' : flag === 'breaking' || flag === 'can_publish_breaking_news' ? 'can_publish_breaking_news' : 'can_publish';
/** SQL expressions supplied here are trusted identifiers owned by server code. */
export function currentMemberCapabilitySql(emailSql, capability, {categorySql, publishFlag=false, expectedRoleSql}={}) {
  if (!known.has(capability)) return '0';
  const effectiveFlag=publishFlag || (['newsroom.posts.publish','newsroom.posts.publish-unrestricted','newsroom.posts.schedule','newsroom.posts.stop'].includes(capability)?true:capability==='newsroom.announcements.publish'?'announcements':false);
  return `EXISTS(SELECT 1 FROM newsroom_memberships role_member JOIN newsroom_roles role_catalog ON role_catalog.id=role_member.role
    WHERE role_member.email=${emailSql} AND role_member.active=1 AND role_catalog.active=1 AND role_catalog.deleted_at IS NULL
      AND role_catalog.id NOT IN ('owner','admin','editor','legacy-owner')
      AND NOT EXISTS(SELECT 1 FROM json_each(role_catalog.permissions_json) invalid_cap WHERE invalid_cap.type!='text' OR invalid_cap.value NOT IN (${NEWSROOM_CAPABILITY_IDS.map(key=>`'${key}'`).join(',')}))
      AND (SELECT COUNT(*) FROM json_each(role_catalog.permissions_json))=(SELECT COUNT(DISTINCT value) FROM json_each(role_catalog.permissions_json))
      AND EXISTS(SELECT 1 FROM json_each(role_catalog.permissions_json) WHERE value='newsroom.access')
      AND EXISTS(SELECT 1 FROM json_each(role_catalog.permissions_json) WHERE value='${capability}')
      ${expectedRoleSql ? `AND role_member.role=${expectedRoleSql}` : ''}
      ${effectiveFlag ? `AND role_member.${flagColumn(effectiveFlag)}=1` : ''}
      ${capability === 'newsroom.posts.breaking-direct' ? "AND role_member.can_publish=1 AND role_member.can_publish_breaking_news=1 AND EXISTS(SELECT 1 FROM json_each(role_catalog.permissions_json) WHERE value='newsroom.posts.publish')" : ''}
      ${categorySql ? `AND (role_member.category_ids_json IS NULL OR EXISTS(SELECT 1 FROM json_each(role_member.category_ids_json) WHERE value=${categorySql}))` : ''})`;
}
export function roleCapabilitySql(identity, capability, {categoryId,publishFlag=false}={}) {
  if (owner(identity)) return {sql:'1',args:[]};
  if (identity?.email === ADMIN_EMAIL || identity?.platformOwner === true || !known.has(capability) || typeof identity?.email !== 'string' || typeof identity?.newsroomRole !== 'string' || RESERVED_NEWSROOM_ROLE_IDS.includes(identity.newsroomRole)) return {sql:'0',args:[]};
  const sql = currentMemberCapabilitySql('?',capability,{categorySql:categoryId === undefined ? undefined : '?',publishFlag,expectedRoleSql:'?'});
  // Placeholder order follows email, expected role, then optional category.
  return {sql,args:[identity.email,identity.newsroomRole,...(categoryId === undefined ? [] : [categoryId])]};
}
export function scheduledPublicationAuthoritySql(workflow='nw') {
  const general = currentMemberCapabilitySql(`${workflow}.publication_requested_by`,'newsroom.posts.publish',{categorySql:`${workflow}.category_id`,publishFlag:true});
  const unrestricted = currentMemberCapabilitySql(`${workflow}.publication_requested_by`,'newsroom.posts.publish-unrestricted',{categorySql:`${workflow}.category_id`,publishFlag:true});
  return `(${workflow}.publication_requested_by='${ADMIN_EMAIL}' OR ${general} OR (${unrestricted} AND ${workflow}.owner_required=0 AND EXISTS(SELECT 1 FROM newsroom_categories authority_category WHERE authority_category.id=${workflow}.category_id AND authority_category.active=1 AND authority_category.owner_approval=0)))`;
}
export const roleView = row => ({id:row.id,nameAr:row.name_ar,nameEn:row.name_en,profile:row.profile,permissions:rolePermissions(row.permissions_json),active:row.active===1 && row.deleted_at==null,builtIn:row.built_in===1,revision:row.revision,updatedAt:new Date(row.updated_at).toISOString(),deletedAt:row.deleted_at==null?null:new Date(row.deleted_at).toISOString(),assignedCount:row.assigned_count ?? 0});
export async function getNewsroomRole(env,id,{includeInactive=false}={}) {
  const row = await env.CMS_DB.prepare(`SELECT * FROM newsroom_roles WHERE id=?${includeInactive?'':' AND active=1 AND deleted_at IS NULL'}`).bind(id).first();
  return row ? roleView(row) : null;
}
export async function getNewsroomRoleCatalog(env,{includeInactive=false}={}) {
  const {results=[]} = await env.CMS_DB.prepare(`SELECT r.*,(SELECT COUNT(*) FROM newsroom_memberships m WHERE m.role=r.id) AS assigned_count FROM newsroom_roles r${includeInactive?'':" WHERE active=1 AND deleted_at IS NULL AND id!='legacy-owner'"} ORDER BY built_in DESC,id`).all();
  return results.map(roleView);
}
const fail = (code='access_denied',status=403) => {throw new CmsError(code,status);};
const respond = value => Response.json(value,{headers:{'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'}});
async function inputJson(request) {
  if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json' || request.headers.has('Content-Encoding')) fail('json_required',415);
  const reader=request.body?.getReader(); if(!reader) fail('invalid_json',400);
  const chunks=[];let size=0;
  try {for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>8192)fail('request_too_large',413);chunks.push(value);}} finally {await reader.cancel().catch(()=>{});}
  const all=new Uint8Array(size);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}
  let value;try{value=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));}catch{fail('invalid_json',400);}
  if(!value||typeof value!=='object'||Array.isArray(value))fail('newsroom_role_invalid',400);return value;
}
const name = value => typeof value==='string' && value.trim() && value.length<=100 && !/[\u0000-\u001f\u007f]/.test(value);
export async function handleNewsroomRoles(request,env,identity) {
  const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
  if(path!=='/api/admin/newsroom/roles'&&!path.startsWith('/api/admin/newsroom/roles/'))return null;
  if(url.search)fail('invalid_query',400);
  if(!hasNewsroomCapability(identity,'newsroom.access'))fail();
  if(path==='/api/admin/newsroom/roles'&&request.method==='GET')return respond({roles:await getNewsroomRoleCatalog(env,{includeInactive:owner(identity)}),capabilities:NEWSROOM_CAPABILITIES,profiles:NEWSROOM_ROLE_PROFILES});
  if(!owner(identity))fail();
  const deleting=request.method==='DELETE';
  if(!['PUT','DELETE'].includes(request.method))fail('method_not_allowed',405);
  const input=await inputJson(request);let id=input.id;
  if(path!=='/api/admin/newsroom/roles'){try{id=decodeURIComponent(path.slice('/api/admin/newsroom/roles/'.length));}catch{fail('newsroom_role_invalid',400);}}
  if(typeof id!=='string'||id.length>80||!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(id)||RESERVED_NEWSROOM_ROLE_IDS.includes(id))fail('newsroom_role_invalid',400);
  if(Object.keys(input).some(key=>!(deleting?['id','revision']:['id','nameAr','nameEn','profile','permissions','active','revision']).includes(key)))fail('newsroom_role_invalid',400);
  const current=await getNewsroomRole(env,id,{includeInactive:true});
  if(current){if(!Number.isSafeInteger(input.revision)||input.revision!==current.revision)fail('revision_conflict',409);if(current.deletedAt)fail('newsroom_role_retired',409);}
  else if(deleting)fail('newsroom_role_not_found',404);
  else if(input.revision!==undefined)fail('revision_conflict',409);
  if(!deleting&&(!name(input.nameAr)||!name(input.nameEn)||!NEWSROOM_ROLE_PROFILES.includes(input.profile)||!validRolePermissions(input.permissions)||typeof input.active!=='boolean'))fail('newsroom_role_invalid',400);
  const stamp=Date.now(),token=crypto.randomUUID(),q=(sql,...args)=>env.CMS_DB.prepare(sql).bind(...args);
  const assigned=(await q('SELECT COUNT(*) AS total FROM newsroom_memberships WHERE role=?',id).first()).total;
  const active=!deleting&&input.active;
  const operation=current?q(`UPDATE newsroom_roles SET name_ar=?,name_en=?,profile=?,permissions_json=?,active=?,deleted_at=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE id=? AND revision=? AND deleted_at IS NULL RETURNING id`,deleting?current.nameAr:input.nameAr.trim(),deleting?current.nameEn:input.nameEn.trim(),deleting?current.profile:input.profile,JSON.stringify(deleting?current.permissions:[...input.permissions].sort()),Number(active),deleting?stamp:null,stamp,identity.email,token,id,input.revision):q(`INSERT INTO newsroom_roles(id,name_ar,name_en,profile,permissions_json,active,built_in,updated_at,updated_by,mutation_token) VALUES(?,?,?,?,?,?,0,?,?,?) RETURNING id`,id,input.nameAr.trim(),input.nameEn.trim(),input.profile,JSON.stringify([...input.permissions].sort()),Number(active),stamp,identity.email,token);
  const event=active?'role_updated':'role_revoked';
  let result;
  try { result=await env.CMS_DB.batch([operation,q(`INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at) SELECT ?,?,?,'role',id,revision,? FROM newsroom_roles WHERE id=? AND mutation_token=?`,crypto.randomUUID(),identity.email,deleting?'role_deleted':'role_saved',stamp,id,token),q(`INSERT INTO newsroom_notifications(id,dedupe_key,recipient,event,payload_json,locale,next_attempt_at,created_at,updated_at) SELECT ${notificationIdSql},?||':'||m.email,m.email,?,?, 'ar',?,?,? FROM newsroom_memberships m WHERE m.role=? AND EXISTS(SELECT 1 FROM newsroom_roles WHERE id=? AND mutation_token=?)`,`catalog:${id}:${token}`,event,JSON.stringify({role:id,roleNameAr:deleting?current.nameAr:input.nameAr.trim(),roleNameEn:deleting?current.nameEn:input.nameEn.trim(),assignedBy:identity.email}),stamp,stamp,stamp,id,id,token)]); }
  catch(error){if(/UNIQUE constraint failed/i.test(String(error?.message||error)))fail('revision_conflict',409);throw error;}
  if(!result[0]?.results?.length)fail('revision_conflict',409);
  return respond(deleting?{deleted:true,id,assignedCount:assigned}:{role:await getNewsroomRole(env,id,{includeInactive:true}),assignedCount:assigned,notification:assigned?'queued':'none'});
}
