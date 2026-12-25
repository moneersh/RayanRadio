import { ADMIN_EMAIL } from './auth.mjs';
import { CmsError } from './errors.mjs';
import { emptyStaffProfileSocialLinks, normalizeStaffProfile, normalizeStaffProfileSocialLinks } from '../../shared/newsroom-staff.mjs';

const base='/api/admin/newsroom/staff';
const folderUrl='https://drive.google.com/drive/folders/1AVB193M6yBuEDKH3qGmtvPbUnUXszYA-';
const owner=identity=>identity?.email===ADMIN_EMAIL&&identity?.platformOwner===true&&identity?.newsroomRole==='owner';
const fail=(code='access_denied',status=403)=>{throw new CmsError(code,status);};
const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff'};
const respond=(value,status=200)=>Response.json(value,{status,headers});
const q=(env,sql,...args)=>env.CMS_DB.prepare(sql).bind(...args);
const missing=error=>/no such table:\s*(?:main\.)?newsroom_staff_/i.test(String(error?.message||''));
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const own=(value,key)=>Object.hasOwn(value,key);
const jsonKeys=(value,keys)=>{if(!object(value)||Object.keys(value).some(key=>!keys.includes(key)))fail('staff_profile_invalid',400);};
const checkRevision=value=>{if(!Number.isSafeInteger(value)||value<1)fail('revision_required',400);};
const expectedRevision=(value,current)=>{
  if(current){checkRevision(value);if(value!==current.revision)fail('revision_conflict',409);}
  else if(value!==null)fail('revision_conflict',409);
};
const iso=value=>value==null?null:new Date(value).toISOString();
const profileFromRow=row=>({email:row.email,firstName:row.first_name,lastName:row.last_name,phone:row.phone,socialLinks:normalizeStaffProfileSocialLinks(JSON.parse(row.social_links_json))||emptyStaffProfileSocialLinks()});
const displayName=value=>[...`${value.firstName} ${value.lastName}`].slice(0,120).join('');
const syncView=row=>({status:!row?.sync_status?'not_ready':({pending:'pending',processing:'syncing',completed:'synced',failed:'failed',ambiguous:'ambiguous',superseded:'pending'})[row.sync_status],lastError:row?.sync_last_error||null,syncedAt:row?.sync_status==='completed'?iso(row.sync_completed_at):null});
const profileView=row=>row?{...profileFromRow(row),revision:row.revision,source:row.source,updatedAt:iso(row.updated_at),contactSync:syncView(row)}:null;
const selectedProfile=`SELECT p.*,j.status AS sync_status,j.last_error AS sync_last_error,j.completed_at AS sync_completed_at FROM newsroom_staff_profiles p
 LEFT JOIN newsroom_staff_jobs j ON j.id=(SELECT latest.id FROM newsroom_staff_jobs latest WHERE latest.kind='contact' AND latest.email=p.email AND latest.profile_revision=p.revision ORDER BY latest.created_at DESC,latest.id DESC LIMIT 1)`;

export async function readStaffProfile(env,email,{optionalSchema=false}={}) {
  try{return profileView(await q(env,`${selectedProfile} WHERE p.email=?`,email).first());}
  catch(error){if(optionalSchema&&missing(error))return null;throw error;}
}
export function staffMemberProfileFields(profile) {
  return {firstName:profile?.firstName||'',lastName:profile?.lastName||'',phone:profile?.phone||'',socialLinks:profile?.socialLinks||emptyStaffProfileSocialLinks(),profileRevision:profile?.revision??null,contactSync:profile?.contactSync||syncView(null)};
}
export async function attachStaffMemberProfiles(env,members) {
  if(!members.length)return members;
  let rows;
  try{({results:rows=[]}=await q(env,`${selectedProfile} WHERE p.email IN(SELECT value FROM json_each(?))`,JSON.stringify(members.map(value=>value.email))).all());}
  catch(error){if(!missing(error))throw error;rows=[];}
  const profiles=new Map(rows.map(row=>[row.email,profileView(row)]));
  return members.map(value=>({...value,...staffMemberProfileFields(profiles.get(value.email))}));
}

async function inputJson(request) {
  if(request.headers.get('Content-Type')?.split(';')[0].trim().toLowerCase()!=='application/json'||request.headers.has('Content-Encoding'))fail('json_required',415);
  const reader=request.body?.getReader();if(!reader)fail('invalid_json',400);
  const chunks=[];let size=0;
  try{for(;;){const {value,done}=await reader.read();if(done)break;size+=value.byteLength;if(size>32768)fail('request_too_large',413);chunks.push(value);}}
  finally{await reader.cancel().catch(()=>{});}
  const all=new Uint8Array(size);let offset=0;for(const chunk of chunks){all.set(chunk,offset);offset+=chunk.length;}
  try{return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(all));}catch{fail('invalid_json',400);}
}
const profileGuard=(email,current)=>current?{sql:'EXISTS(SELECT 1 FROM newsroom_staff_profiles WHERE email=? AND revision=?)',args:[email,current.revision]}:{sql:'NOT EXISTS(SELECT 1 FROM newsroom_staff_profiles WHERE email=?)',args:[email]};
function profileEffects(env,value,current,{token,at,actor,source='owner',submissionId=null,parent={sql:'1',args:[]}}) {
  const revision=(current?.revision||0)+1,social=JSON.stringify(value.socialLinks),jobId=crypto.randomUUID();
  const payload=JSON.stringify({syncId:jobId,...value,profileRevision:revision});
  const write=current?q(env,`UPDATE newsroom_staff_profiles SET first_name=?,last_name=?,phone=?,social_links_json=?,revision=revision+1,source=?,source_submission_id=?,updated_at=?,updated_by=?,mutation_token=? WHERE email=? AND revision=? AND (${parent.sql}) RETURNING email`,value.firstName,value.lastName,value.phone,social,source,submissionId,at,actor,token,value.email,current.revision,...parent.args)
    :q(env,`INSERT INTO newsroom_staff_profiles(email,first_name,last_name,phone,social_links_json,source,source_submission_id,created_at,updated_at,updated_by,mutation_token)
      SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (${parent.sql}) AND NOT EXISTS(SELECT 1 FROM newsroom_staff_profiles WHERE email=?) RETURNING email`,value.email,value.firstName,value.lastName,value.phone,social,source,submissionId,at,at,actor,token,...parent.args,value.email);
  return [write,
    q(env,`UPDATE newsroom_staff_jobs SET status='superseded',updated_at=? WHERE kind='contact' AND email=? AND status='pending' AND profile_revision<? AND EXISTS(SELECT 1 FROM newsroom_staff_profiles WHERE email=? AND mutation_token=?)`,at,value.email,revision,value.email,token),
    q(env,`INSERT INTO newsroom_staff_jobs(id,kind,entity_id,email,profile_revision,payload_json,dedupe_key,created_at,updated_at,mutation_token)
      SELECT ?,'contact',email,email,revision,?,?,?,?,? FROM newsroom_staff_profiles WHERE email=? AND mutation_token=?`,jobId,payload,`staff-contact:${value.email}:${revision}`,at,at,token,value.email,token),
    q(env,`INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at) SELECT ?,?,'staff_profile_saved','staff_profile',email,revision,? FROM newsroom_staff_profiles WHERE email=? AND mutation_token=?`,crypto.randomUUID(),actor,at,value.email,token),
  ];
}

/** Called from the Owner's membership batch; the first member write also uses this CAS guard. */
export async function prepareStaffMemberProfile(env,input,{email,actor,currentDisplayName='',inheritDisplayName=false}) {
  const current=await readStaffProfile(env,email,{optionalSchema:true});
  const supplied=['firstName','lastName','phone','socialLinks'].some(key=>own(input,key));
  const legacyName=inheritDisplayName&&current?displayName(current):currentDisplayName;
  if(!supplied)return {displayName:legacyName,guard:inheritDisplayName&&current?profileGuard(email,current):{sql:'1',args:[]},statements:()=>[]};
  const social=normalizeStaffProfileSocialLinks(input.socialLinks??current?.socialLinks??{});
  if(!social)fail('staff_profile_invalid',400);
  const data={email,firstName:input.firstName??current?.firstName??'',lastName:input.lastName??current?.lastName??'',phone:input.phone??current?.phone??'',socialLinks:social};
  if(!current&&!data.firstName&&!data.lastName&&!data.phone&&!Object.values(social).some(Boolean))return {displayName:legacyName,guard:{sql:'1',args:[]},statements:()=>[]};
  const value=normalizeStaffProfile(data);if(!value)fail('staff_profile_invalid',400);
  expectedRevision(input.profileRevision,current);
  const guard=profileGuard(email,current);
  const unchanged=current&&JSON.stringify(value)===JSON.stringify({email:current.email,firstName:current.firstName,lastName:current.lastName,phone:current.phone,socialLinks:current.socialLinks});
  return {displayName:displayName(value),guard,statements:({token,at})=>unchanged?[]:profileEffects(env,value,current,{token,at,actor,parent:{sql:'EXISTS(SELECT 1 FROM newsroom_memberships WHERE email=? AND mutation_token=?)',args:[email,token]}})};
}

const auditIntake=(env,id,token,actor,action,at)=>q(env,`INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at) SELECT ?,?,?,'staff_intake',submission_id,revision,? FROM newsroom_staff_intake WHERE submission_id=? AND mutation_token=?`,crypto.randomUUID(),actor,action,at,id,token);
const validId=value=>typeof value==='string'&&/^[A-Za-z0-9_-]{1,128}$/.test(value);
const strictDate=value=>typeof value==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/.test(value)&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value;
const digest=async value=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value)))].map(value=>value.toString(16).padStart(2,'0')).join('');

/** Only invoke after the Worker verifies Google identity, audience, owner and pinned form ID. */
export async function ingestStaffIntake(env,input,{now=Date.now}={}) {
  jsonKeys(input,['submissionId','formId','submittedAt','firstName','lastName','email','phone','socialLinks','consent']);
  if(!validId(input.submissionId)||!validId(input.formId)||!strictDate(input.submittedAt)||input.consent!==true)fail('staff_intake_invalid',400);
  const value=normalizeStaffProfile({email:input.email,firstName:input.firstName,lastName:input.lastName,phone:input.phone,socialLinks:input.socialLinks},{requirePhone:true});
  if(!value)fail('staff_intake_invalid',400);
  const snapshot={submissionId:input.submissionId,formId:input.formId,submittedAt:input.submittedAt,...value,consent:true};
  const fingerprint=await digest(JSON.stringify(snapshot));
  const existing=await q(env,'SELECT fingerprint FROM newsroom_staff_intake WHERE submission_id=?',input.submissionId).first();
  if(existing){if(existing.fingerprint!==fingerprint)fail('staff_intake_conflict',409);return {received:true,submissionId:input.submissionId,duplicate:true};}
  const at=now(),token=crypto.randomUUID(),actor='google-forms';
  const notifications=['staff_submission_received','staff_submission_owner'].map(kind=>{
    const id=crypto.randomUUID(),to=kind==='staff_submission_owner'?ADMIN_EMAIL:value.email;
    const payload=JSON.stringify({notificationId:id,kind,to,submissionId:input.submissionId,submittedAt:input.submittedAt,...value,locale:'ar'});
    return q(env,`INSERT INTO newsroom_staff_jobs(id,kind,entity_id,email,payload_json,dedupe_key,created_at,updated_at,mutation_token)
      SELECT ?,?,submission_id,?,?,?,?,?,? FROM newsroom_staff_intake WHERE submission_id=? AND mutation_token=? ON CONFLICT(dedupe_key) DO NOTHING`,id,kind,to,payload,`staff-intake:${input.submissionId}:${kind}`,at,at,token,input.submissionId,token);
  });
  const result=await env.CMS_DB.batch([
    q(env,`INSERT INTO newsroom_staff_intake(submission_id,form_id,fingerprint,submitted_at,email,first_name,last_name,phone,social_links_json,consent,created_at,updated_at,mutation_token)
      VALUES(?,?,?,?,?,?,?,?,?,1,?,?,?) ON CONFLICT(submission_id) DO NOTHING RETURNING submission_id`,input.submissionId,input.formId,fingerprint,Date.parse(input.submittedAt),value.email,value.firstName,value.lastName,value.phone,JSON.stringify(value.socialLinks),at,at,token),
    auditIntake(env,input.submissionId,token,actor,'staff_intake_received',at),...notifications,
  ]);
  if(!result[0]?.results?.length){const latest=await q(env,'SELECT fingerprint FROM newsroom_staff_intake WHERE submission_id=?',input.submissionId).first();if(latest?.fingerprint===fingerprint)return {received:true,submissionId:input.submissionId,duplicate:true};fail('staff_intake_conflict',409);}
  return {received:true,submissionId:input.submissionId,duplicate:false};
}
const safeUrl=(value,host)=>{if(typeof value!=='string'||value.length>2048)return null;try{const url=new URL(value);return url.protocol==='https:'&&!url.username&&!url.password&&(!host||url.hostname===host)?url.href:null;}catch{return null;}};
const integration=env=>({formUrl:safeUrl(env.STAFF_INTAKE_FORM_URL,'docs.google.com'),responseSheetUrl:safeUrl(env.STAFF_INTAKE_RESPONSE_SHEET_URL,'docs.google.com'),folderUrl:safeUrl(env.STAFF_INTAKE_FOLDER_URL,'drive.google.com')||folderUrl,
  intakeEnabled:typeof env.STAFF_INTAKE_GOOGLE_AUDIENCE==='string'&&/^[A-Za-z0-9_-]+\.apps\.googleusercontent\.com$/.test(env.STAFF_INTAKE_GOOGLE_AUDIENCE)&&validId(env.STAFF_INTAKE_FORM_ID)});

export function createStaffDirectory({now=Date.now}={}) {
  return {handle:async(request,env,identity)=>{
    const url=new URL(request.url),path=url.pathname.replace(/\/$/,'');
    if(path!==base&&!path.startsWith(base+'/'))return null;
    if(!owner(identity))fail();
    if(url.search)fail('invalid_query',400);
    try{
      if(path===base+'/profiles'){
        if(request.method==='GET'){const {results=[]}=await q(env,`${selectedProfile} ORDER BY p.updated_at DESC,p.email LIMIT 200`).all();return respond({profiles:results.map(profileView)});}
        if(request.method!=='PUT')fail('method_not_allowed',405);
        const input=await inputJson(request);jsonKeys(input,['email','firstName','lastName','phone','socialLinks','revision']);
        const value=normalizeStaffProfile(Object.fromEntries(Object.entries(input).filter(([key])=>key!=='revision')));if(!value)fail('staff_profile_invalid',400);
        const current=await readStaffProfile(env,value.email);expectedRevision(input.revision,current);
        const at=now(),token=crypto.randomUUID(),guard=profileGuard(value.email,current);
        // A transaction rolls the first profile CAS, queue and member display-name update together.
        const statements=profileEffects(env,value,current,{token,at,actor:identity.email,parent:guard});
        statements.push(q(env,`UPDATE newsroom_memberships SET display_name=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE email=? AND EXISTS(SELECT 1 FROM newsroom_staff_profiles WHERE email=? AND mutation_token=?)`,displayName(value),at,identity.email,token,value.email,value.email,token));
        const result=await env.CMS_DB.batch(statements);if(!result[0]?.results?.length)fail('revision_conflict',409);
        return respond({profile:await readStaffProfile(env,value.email)});
      }
      const retry=path.match(/^\/api\/admin\/newsroom\/staff\/profiles\/([^/]+)\/retry$/);
      if(retry){
        if(request.method!=='POST')fail('method_not_allowed',405);
        let email;try{email=decodeURIComponent(retry[1]).toLowerCase();}catch{fail('staff_profile_invalid',400);}
        const input=await inputJson(request);jsonKeys(input,['revision']);checkRevision(input.revision);
        const current=await readStaffProfile(env,email);if(!current)fail('staff_profile_not_found',404);if(current.revision!==input.revision)fail('revision_conflict',409);
        const job=await q(env,"SELECT * FROM newsroom_staff_jobs WHERE email=? AND kind='contact' AND profile_revision=? ORDER BY created_at DESC,id DESC LIMIT 1",email,input.revision).first();
        if(!job)fail('staff_sync_not_ready',409);if(job.status==='ambiguous')fail('staff_sync_attention_required',409);
        if(!['pending','failed'].includes(job.status))fail('staff_sync_state_invalid',409);
        const at=now(),token=crypto.randomUUID();
        const result=await env.CMS_DB.batch([
          q(env,`UPDATE newsroom_staff_jobs SET status='pending',attempts=0,next_attempt_at=?,last_error=NULL,updated_at=?,mutation_token=? WHERE id=? AND status IN ('pending','failed') AND EXISTS(SELECT 1 FROM newsroom_staff_profiles WHERE email=? AND revision=?) RETURNING id`,at,at,token,job.id,email,input.revision),
          q(env,`INSERT INTO newsroom_audit(id,actor,action,entity_type,entity_id,revision,at) SELECT ?,?,'staff_contact_retry','staff_profile',email,revision,? FROM newsroom_staff_profiles WHERE email=? AND revision=? AND EXISTS(SELECT 1 FROM newsroom_staff_jobs WHERE id=? AND mutation_token=?)`,crypto.randomUUID(),identity.email,at,email,input.revision,job.id,token),
        ]);if(!result[0]?.results?.length)fail('revision_conflict',409);return respond({profile:await readStaffProfile(env,email)});
      }
      if(path===base+'/intake'){
        if(request.method!=='GET')fail('method_not_allowed',405);
        const {results=[]}=await q(env,"SELECT * FROM newsroom_staff_intake ORDER BY CASE state WHEN 'pending' THEN 0 ELSE 1 END,submitted_at DESC,submission_id LIMIT 200").all();
        const {results:profiles=[]}=await q(env,`${selectedProfile} WHERE p.email IN(SELECT value FROM json_each(?))`,JSON.stringify(results.map(row=>row.email))).all();
        const savedProfiles=new Map(profiles.map(row=>[row.email,profileView(row)]));
        const submissions=results.map(row=>{
          const currentProfile=savedProfiles.get(row.email)||null;
          return {submissionId:row.submission_id,formId:row.form_id,submittedAt:iso(row.submitted_at),...profileFromRow(row),state:row.state,revision:row.revision,reviewedAt:iso(row.reviewed_at),reviewedBy:row.reviewed_by,currentProfile,profileRevision:currentProfile?.revision??null};
        });
        return respond({submissions,integration:integration(env)});
      }
      const decision=path.match(/^\/api\/admin\/newsroom\/staff\/intake\/([A-Za-z0-9_-]{1,128})\/(accept|dismiss)$/);
      if(decision){
        if(request.method!=='POST')fail('method_not_allowed',405);
        const [,id,action]=decision,input=await inputJson(request);jsonKeys(input,action==='accept'?['revision','profileRevision']:['revision']);checkRevision(input.revision);
        const row=await q(env,'SELECT * FROM newsroom_staff_intake WHERE submission_id=?',id).first();if(!row)fail('staff_intake_not_found',404);
        if(row.revision!==input.revision)fail('revision_conflict',409);if(row.state!=='pending')fail('staff_intake_state_invalid',409);
        const current=action==='accept'?await readStaffProfile(env,row.email):null;
        if(action==='accept')expectedRevision(input.profileRevision,current);
        const guard=action==='accept'?profileGuard(row.email,current):{sql:'1',args:[]},at=now(),token=crypto.randomUUID();
        const statements=[q(env,`UPDATE newsroom_staff_intake SET state=?,revision=revision+1,reviewed_at=?,reviewed_by=?,updated_at=?,mutation_token=? WHERE submission_id=? AND revision=? AND state='pending' AND (${guard.sql}) RETURNING submission_id`,action==='accept'?'accepted':'dismissed',at,identity.email,at,token,id,input.revision,...guard.args),auditIntake(env,id,token,identity.email,action==='accept'?'staff_intake_accepted':'staff_intake_dismissed',at)];
        if(action==='accept'){
          const value=profileFromRow(row);
          statements.push(...profileEffects(env,value,current,{token,at,actor:identity.email,source:'form',submissionId:id,parent:{sql:'EXISTS(SELECT 1 FROM newsroom_staff_intake WHERE submission_id=? AND mutation_token=?)',args:[id,token]}}),
            q(env,`UPDATE newsroom_memberships SET display_name=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE email=? AND EXISTS(SELECT 1 FROM newsroom_staff_profiles WHERE email=? AND mutation_token=?)`,displayName(value),at,identity.email,token,row.email,row.email,token));
        }
        const result=await env.CMS_DB.batch(statements);if(!result[0]?.results?.length)fail('revision_conflict',409);
        return respond({accepted:action==='accept',dismissed:action==='dismiss',submissionId:id,revision:row.revision+1,profile:action==='accept'?await readStaffProfile(env,row.email):null});
      }
      fail('not_found',404);
    }catch(error){if(error instanceof CmsError)throw error;if(missing(error))fail('staff_directory_setup_required',503);if(/UNIQUE constraint failed/i.test(String(error?.message||'')))fail('revision_conflict',409);fail('staff_directory_unavailable',503);}
  }};
}
const directory=createStaffDirectory();
export const handleStaffDirectory=(request,env,identity)=>directory.handle(request,env,identity);
