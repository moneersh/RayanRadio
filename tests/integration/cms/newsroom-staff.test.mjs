import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync,readdirSync } from 'node:fs';
import { ADMIN_EMAIL } from '../../../server/cms/auth.mjs';
import { CmsError } from '../../../server/cms/errors.mjs';
import { handleNewsroomAdmin,newsroomIdentity } from '../../../server/cms/newsroom-access.mjs';
import { createStaffDirectory,ingestStaffIntake,readStaffProfile } from '../../../server/cms/newsroom-staff.mjs';
import { createStaffDirectoryJobs } from '../../../server/cms/staff-directory-jobs.mjs';
import { STAFF_PROFILE_SOCIAL_PLATFORMS,emptyStaffProfileSocialLinks,normalizeStaffProfile,normalizeStaffProfileSocialLinks } from '../../../shared/newsroom-staff.mjs';
import { normalizeStaffSocialLink } from '../../../shared/staff-social-links.mjs';

const base='https://admin.rayanfm.net/api/admin/newsroom';
const owner={email:ADMIN_EMAIL,platformOwner:true,newsroomRole:'owner',newsroomPermissions:new Set(['newsroom.access'])};
const profile=(overrides={})=>({email:'writer@example.test',firstName:'Rama',lastName:'Karim',phone:'+963 900 123 456',socialLinks:{instagram:'https://www.instagram.com/rayanfm.90.2',website:'https://example.test/about'},...overrides});
const member=(overrides={})=>({email:'writer@example.test',role:'writer',active:true,categoryIds:null,...overrides});
const intake=(overrides={})=>({submissionId:'response-123',formId:'form-456',submittedAt:'2026-12-25T12:00:00.000Z',...profile(),consent:true,...overrides});
const rejects=(action,code,status)=>assert.rejects(action,error=>error instanceof CmsError&&error.code===code&&error.status===status);
const json=async(response,status=200)=>{assert.equal(response.status,status,await response.clone().text());return response.json();};
function fixture({beforeMigration}={}){
  const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');
  const directory=new URL('../../../deployment/cms/migrations/',import.meta.url);
  for(const name of readdirSync(directory).filter(name=>name.endsWith('.sql')).sort()){if(name==='0030_staff_directory.sql')beforeMigration?.(sqlite);sqlite.exec(readFileSync(new URL(name,directory),'utf8'));}
  const statement=(sql,values=[])=>({bind:(...args)=>statement(sql,args),async first(){return sqlite.prepare(sql).get(...values)||null;},async all(){return {success:true,results:sqlite.prepare(sql).all(...values)};},async run(){return {success:true,meta:{changes:sqlite.prepare(sql).run(...values).changes}};},execute(){return {success:true,results:sqlite.prepare(sql).all(...values)};}});
  let beforeBatch;
  const env={CMS_DB:{prepare:sql=>statement(sql),async batch(operations){const action=beforeBatch;beforeBatch=undefined;action?.();sqlite.exec('BEGIN');try{const result=operations.map(operation=>operation.execute());sqlite.exec('COMMIT');return result;}catch(error){sqlite.exec('ROLLBACK');throw error;}}},STAFF_DIRECTORY:{async fetch(){return Response.json({success:true});}}};
  let at=Date.parse('2026-12-25T12:01:00Z');const service=createStaffDirectory({now:()=>at});
  const request=(path,method='GET',body)=>new Request(base+path,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const call=(path,method='GET',body,identity=owner)=>service.handle(request('/staff'+path,method,body),env,identity);
  const access=(path,method='GET',body,identity=owner)=>handleNewsroomAdmin(request(path,method,body),env,identity);
  const save=async(value=profile(),revision=null)=>(await json(await call('/profiles','PUT',{...value,revision}))).profile;
  const records=table=>sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all();
  return {sqlite,env,call,access,save,records,request,now:()=>at,setNow:value=>{at=value;},beforeBatch:fn=>{beforeBatch=fn;},close:()=>sqlite.close()};
}

test('private profile validation supports bilingual names and twelve safe social-link fields',()=>{
  const value=normalizeStaffProfile(profile({firstName:'راما',lastName:'عبد الكريم'}));assert.equal(value.firstName,'راما');assert.equal(Object.keys(value.socialLinks).length,12);
  assert.deepEqual(Object.keys(emptyStaffProfileSocialLinks()),STAFF_PROFILE_SOCIAL_PLATFORMS);
  assert.equal(normalizeStaffProfile(profile({firstName:''})),null);assert.equal(normalizeStaffProfile(profile({lastName:'x'.repeat(121)})),null);
  assert.equal(normalizeStaffProfile(profile({phone:'not a phone'})),null);assert.equal(normalizeStaffProfile(profile({email:'bad\r\n@example.test'})),null);
  assert.equal(normalizeStaffProfile(profile({phone:null})),null);assert.equal(normalizeStaffProfile(profile({email:'writer@example.test\n'})),null);assert.equal(normalizeStaffProfileSocialLinks({website:null}),null);
  assert.equal(normalizeStaffProfile(profile({phone:''})).phone,'');assert.equal(normalizeStaffProfile(profile({phone:''}),{requirePhone:true}),null);
  for(const link of ['javascript:alert(1)','https://user:pass@example.test/','https://example.test/\nunsafe','https://example.test/%0aunsafe'])assert.equal(normalizeStaffProfileSocialLinks({website:link}),null);
  assert.equal(normalizeStaffProfileSocialLinks({tiktok:'https://example.test/@staff'}),null);assert.equal(normalizeStaffProfileSocialLinks({unknown:'https://example.test'}),null);
  assert.equal(normalizeStaffProfileSocialLinks({x:'https://x.com/intent/tweet'}),null);assert.equal(normalizeStaffProfileSocialLinks({linkedin:'https://linkedin.com/in/a'}).linkedin,'https://linkedin.com/in/a');
});

test('private profiles accept only exact Facebook share links while public profile links remain strict',()=>{
  for(const [link,expected] of [
    ['https://www.facebook.com/share/1AbC234def/','https://www.facebook.com/share/1AbC234def/'],
    ['https://facebook.com/share/AbC09','https://facebook.com/share/AbC09'],
    ['https://m.facebook.com/share/AbC09/','https://m.facebook.com/share/AbC09/'],
    ['HTTPS://WWW.FACEBOOK.COM/share/AbC09/','https://www.facebook.com/share/AbC09/'],
  ]){
    assert.equal(normalizeStaffProfile(profile({socialLinks:{facebook:link}})).socialLinks.facebook,expected,link);
    assert.equal(normalizeStaffSocialLink('facebook',link),null,link);
  }
  for(const link of [
    'http://www.facebook.com/share/AbC09/','//www.facebook.com/share/AbC09/',
    'javascript:https://www.facebook.com/share/AbC09/','https://example.test/share/AbC09/',
    'https://www.facebook.com.example.test/share/AbC09/','https://www.facebook.com@evil.test/share/AbC09/',
    'https://user:pass@www.facebook.com/share/AbC09/','https://@www.facebook.com/share/AbC09/',
    'https://www.facebook.com:443/share/AbC09/','https://www.facebook.com:8443/share/AbC09/',
    'https://www.facebook.com/share/AbC09/?mibextid=test','https://www.facebook.com/share/AbC09/?',
    'https://www.facebook.com/share/AbC09/#profile','https://www.facebook.com/share/AbC09/#',
    'https://www.facebook.com/share/','https://www.facebook.com/Share/AbC09/',
    'https://www.facebook.com//share/AbC09/','https://www.facebook.com/share//AbC09/',
    'https://www.facebook.com/share/AbC09//','https://www.facebook.com/share/AbC09/extra',
    'https://www.facebook.com/share/r/AbC09/','https://www.facebook.com/share/p/AbC09/',
    'https://www.facebook.com/share/Ab_C09/','https://www.facebook.com/share/Ab-C09/',
    'https://www.facebook.com/share/%41bC09/','https://www.facebook.com/%73hare/AbC09/',
    'https://www.facebook.com/share/AbC09%2f/','https://www.facebook.com/share/./AbC09/',
    'https://www.facebook.com/share/AbC09/../Other/','https://www.facebook.com/share/AbC09/\n',
    'https://www.facebook.com/share.php?id=123','https://www.facebook.com/sharer.php?u=https://example.test',
    'https://www.facebook.com/login','https://www.facebook.com/dialog/share',
  ])assert.equal(normalizeStaffProfileSocialLinks({facebook:link}),null,link);
  const canonical='https://www.facebook.com/profile.php?id=12345';
  assert.equal(normalizeStaffProfileSocialLinks({facebook:canonical}).facebook,canonical);
  assert.equal(normalizeStaffSocialLink('facebook',canonical),canonical);
});

test('staff directory migration preserves existing assignments and content without seeding contacts or messages',t=>{
  let memberships,posts;
  const f=fixture({beforeMigration(db){db.prepare("INSERT INTO newsroom_memberships(email,role,active,can_publish,display_name,updated_at,updated_by,mutation_token) VALUES('legacy@example.test','manager',1,1,'Legacy Name',1,?,'kept')").run(ADMIN_EMAIL);memberships=db.prepare('SELECT * FROM newsroom_memberships').all();posts=db.prepare('SELECT * FROM cms_publishing_posts').all();}});t.after(f.close);
  assert.deepEqual(f.records('newsroom_memberships'),memberships);assert.deepEqual(f.records('cms_publishing_posts'),posts);
  for(const table of ['newsroom_staff_profiles','newsroom_staff_intake','newsroom_staff_jobs'])assert.equal(f.records(table).length,0);
});

test('Owner membership saves atomically store names, phone and socials with a versioned contact job',async t=>{
  const f=fixture();t.after(f.close);
  const saved=await json(await f.access('/members','PUT',{...member(),...profile(),profileRevision:null}));
  assert.equal(saved.member.displayName,'Rama Karim');assert.equal(saved.member.firstName,'Rama');assert.equal(saved.member.phone,profile().phone);assert.equal(saved.member.profileRevision,1);assert.equal(saved.member.contactSync.status,'pending');
  assert.equal(f.records('newsroom_staff_profiles').length,1);assert.equal(f.records('newsroom_staff_jobs').length,1);
  const payload=JSON.parse(f.records('newsroom_staff_jobs')[0].payload_json);assert.equal(payload.profileRevision,1);assert.equal(payload.syncId,f.records('newsroom_staff_jobs')[0].id);assert.equal(payload.email,profile().email);
  assert.equal(f.records('newsroom_memberships')[0].can_publish,0);assert.equal(f.records('newsroom_memberships')[0].role,'writer');
  await rejects(f.access('/members','PUT',{...member({email:'bad@example.test'}),firstName:'Only',profileRevision:null}),'staff_profile_invalid',400);
  assert.equal(f.records('newsroom_memberships').length,1);
});

test('legacy membership edits preserve contact data, explicit same-value saves do not create duplicate Google jobs',async t=>{
  const f=fixture();t.after(f.close);
  let saved=(await json(await f.access('/members','PUT',{...member(),...profile(),profileRevision:null}))).member;
  saved=(await json(await f.access('/members','PUT',{...member(),revision:saved.revision}))).member;
  assert.equal(saved.firstName,'Rama');assert.equal(saved.profileRevision,1);assert.equal(f.records('newsroom_staff_jobs').length,1);
  saved=(await json(await f.access('/members','PUT',{...member(),...profile(),profileRevision:1,revision:saved.revision}))).member;
  assert.equal(saved.profileRevision,1);assert.equal(f.records('newsroom_staff_jobs').length,1);
  const legacy=await json(await f.access('/members','PUT',member({email:'legacy@example.test',displayName:'Legacy Name',firstName:'',lastName:'',phone:'',socialLinks:emptyStaffProfileSocialLinks(),profileRevision:null})));
  assert.equal(legacy.member.displayName,'Legacy Name');assert.equal(legacy.member.profileRevision,null);
});

test('Owner profile payloads support all twelve bounded links above eight kilobytes',async t=>{
  const f=fixture();t.after(f.close);const suffix='a'.repeat(900);
  const socialLinks={facebook:'https://facebook.com/'+suffix,instagram:'https://instagram.com/'+suffix,youtube:'https://youtube.com/@'+suffix,tiktok:'https://tiktok.com/@'+suffix,whatsapp:'https://wa.me/'+suffix,linkedin:'https://linkedin.com/in/'+suffix,x:'https://x.com/'+suffix,telegram:'https://t.me/'+suffix,snapchat:'https://snapchat.com/add/'+suffix,threads:'https://threads.net/@'+suffix,github:'https://github.com/'+suffix,website:'https://example.test/'+suffix};
  const input={...member(),...profile({socialLinks}),profileRevision:null};assert.ok(JSON.stringify(input).length>8192);
  const saved=await json(await f.access('/members','PUT',input));assert.equal(saved.member.socialLinks.website,socialLinks.website);assert.equal(Object.values(saved.member.socialLinks).filter(Boolean).length,12);
});

test('profile and member revisions prevent an in-flight contact edit from changing staff access or replacing newer profile data',async t=>{
  const f=fixture();t.after(f.close);
  const saved=(await json(await f.access('/members','PUT',{...member(),...profile(),profileRevision:null}))).member;
  const old=f.records('newsroom_memberships')[0],jobs=f.records('newsroom_staff_jobs').length,audit=f.records('newsroom_audit').length;
  f.beforeBatch(()=>f.sqlite.exec("UPDATE newsroom_staff_profiles SET first_name='Newer',revision=2 WHERE email='writer@example.test'"));
  await rejects(f.access('/members','PUT',{...member({role:'manager',canPublish:true}),...profile({phone:'+963 111 222 333'}),profileRevision:1,revision:saved.revision}),'revision_conflict',409);
  assert.deepEqual(f.records('newsroom_memberships')[0],old);assert.equal(f.records('newsroom_staff_profiles')[0].first_name,'Newer');assert.equal(f.records('newsroom_staff_jobs').length,jobs);assert.equal(f.records('newsroom_audit').length,audit);
});

test('assigning access from an existing unassigned profile cannot copy an out-of-date contact name',async t=>{
  const f=fixture();t.after(f.close);await f.save();
  f.beforeBatch(()=>f.sqlite.exec("UPDATE newsroom_staff_profiles SET first_name='Newer',revision=2"));
  await rejects(f.access('/members','PUT',member()),'revision_conflict',409);
  assert.equal(f.records('newsroom_memberships').length,0);assert.equal(f.records('newsroom_staff_profiles')[0].first_name,'Newer');
});

test('contact queue storage failures roll back both a profile save and its access assignment',async t=>{
  const f=fixture();t.after(f.close);const initialAudit=f.records('newsroom_audit');f.sqlite.exec("CREATE TRIGGER fail_staff_queue BEFORE INSERT ON newsroom_staff_jobs BEGIN SELECT RAISE(ABORT,'queue unavailable'); END;");
  await assert.rejects(f.access('/members','PUT',{...member(),...profile(),profileRevision:null}));
  assert.equal(f.records('newsroom_memberships').length,0);assert.equal(f.records('newsroom_staff_profiles').length,0);assert.equal(f.records('newsroom_notifications').length,0);assert.deepEqual(f.records('newsroom_audit'),initialAudit);
});

test('the permanent Owner profile can be saved independently without creating or changing Owner access',async t=>{
  const f=fixture();t.after(f.close);const saved=await f.save(profile({email:ADMIN_EMAIL}));
  assert.equal(saved.revision,1);assert.equal(f.records('newsroom_memberships').length,0);
  const list=await json(await f.access('/members'));assert.equal(list.members[0].email,ADMIN_EMAIL);assert.equal(list.members[0].firstName,'Rama');assert.equal(list.members[0].role,'owner');assert.equal(list.members[0].revision,0);
  await rejects(f.access('/members','PUT',{...member({email:ADMIN_EMAIL}),...profile({email:ADMIN_EMAIL}),profileRevision:1}),'platform_owner_immutable',403);
});

test('private contact fields are restricted to Owner and do not leak into Manager assignment or reviewer projections',async t=>{
  const f=fixture();t.after(f.close);
  await f.access('/members','PUT',{...member(),...profile(),profileRevision:null});
  await f.access('/members','PUT',member({email:'manager@example.test',role:'manager',displayName:'Team Manager'}));
  const manager=await newsroomIdentity({email:'manager@example.test'},f.env);
  for(const path of ['/profiles','/intake'])await rejects(f.call(path,'GET',undefined,manager),'access_denied',403);
  await rejects(f.call('/profiles','PUT',{...profile(),revision:1},manager),'access_denied',403);
  const people=await json(await f.access('/writer-categories','GET',undefined,manager));
  assert.equal(people.members[0].displayName,'Rama Karim');for(const key of ['firstName','lastName','phone','socialLinks','profileRevision','contactSync'])assert.equal(key in people.members[0],false);
  const reviewers=await json(await f.access('/reviewers','GET',undefined,manager));for(const person of reviewers.reviewers)assert.equal('phone' in person,false);
});

test('intake receipt is idempotent, sends two queued receipts and grants no profile, Google contact or CMS role',async t=>{
  const f=fixture();t.after(f.close);
  assert.equal((await ingestStaffIntake(f.env,intake(),{now:f.now})).duplicate,false);
  assert.equal((await ingestStaffIntake(f.env,intake(),{now:f.now})).duplicate,true);
  assert.equal(f.records('newsroom_staff_intake').length,1);assert.equal(f.records('newsroom_staff_profiles').length,0);assert.equal(f.records('newsroom_memberships').length,0);
  const jobs=f.records('newsroom_staff_jobs');assert.deepEqual(new Set(jobs.map(row=>row.kind)),new Set(['staff_submission_received','staff_submission_owner']));assert.deepEqual(new Set(jobs.map(row=>JSON.parse(row.payload_json).to)),new Set([profile().email,ADMIN_EMAIL]));
  await rejects(ingestStaffIntake(f.env,intake({firstName:'Different'}),{now:f.now}),'staff_intake_conflict',409);
  for(const extra of [{consent:false},{role:'owner'},{phone:''},{submittedAt:'2026-02-30T12:00:00.000Z'},{submissionId:'../bad'}])await assert.rejects(ingestStaffIntake(f.env,intake({submissionId:'invalid-response',...extra}),{now:f.now}));
  const list=await json(await f.call('/intake'));assert.equal(list.submissions[0].state,'pending');assert.equal(list.submissions[0].profileRevision,null);assert.match(list.integration.folderUrl,/1AVB193M6yBuEDKH3qGmtvPbUnUXszYA-/);
  assert.equal(list.integration.intakeEnabled,false);f.env.STAFF_INTAKE_GOOGLE_AUDIENCE='123-staff.apps.googleusercontent.com';f.env.STAFF_INTAKE_FORM_ID='form-456';assert.equal((await json(await f.call('/intake'))).integration.intakeEnabled,true);
});

test('Facebook share intake retains its source response ID and stable receipt jobs through retries and Owner acceptance',async t=>{
  const f=fixture();t.after(f.close);
  const input=intake({submissionId:'original-Google-response-123',socialLinks:{facebook:'https://www.facebook.com/share/1AbC234def/'}});
  const first=await ingestStaffIntake(f.env,input,{now:f.now});assert.equal(first.submissionId,input.submissionId);assert.equal(first.duplicate,false);
  const receiptJobs=f.records('newsroom_staff_jobs');assert.equal(receiptJobs.length,2);
  assert.equal((await ingestStaffIntake(f.env,input,{now:f.now})).duplicate,true);
  assert.deepEqual(f.records('newsroom_staff_jobs'),receiptJobs);assert.equal(f.records('newsroom_staff_intake').length,1);
  const list=await json(await f.call('/intake'));assert.equal(list.submissions[0].state,'pending');assert.equal(list.submissions[0].submissionId,input.submissionId);assert.equal(list.submissions[0].socialLinks.facebook,input.socialLinks.facebook);
  assert.equal(f.records('newsroom_staff_profiles').length,0);assert.equal(f.records('newsroom_memberships').length,0);
  const accepted=await json(await f.call('/intake/'+input.submissionId+'/accept','POST',{revision:1,profileRevision:null}));assert.equal(accepted.profile.socialLinks.facebook,input.socialLinks.facebook);
  const acceptedJobs=f.records('newsroom_staff_jobs');assert.equal(acceptedJobs.length,3);assert.equal(acceptedJobs.filter(row=>row.kind==='contact').length,1);
  assert.equal((await ingestStaffIntake(f.env,input,{now:f.now})).duplicate,true);assert.deepEqual(f.records('newsroom_staff_jobs'),acceptedJobs);
  const delivered=[];f.env.STAFF_DIRECTORY={async fetch(request){delivered.push({path:new URL(request.url).pathname,payload:await request.json()});return Response.json({success:true});}};
  const jobs=createStaffDirectoryJobs({now:f.now});assert.equal((await jobs.drain(f.env,10)).processed,3);
  assert.equal((await jobs.drain(f.env,10)).processed,0);assert.equal(delivered.length,3);
  assert.deepEqual(new Set(delivered.filter(value=>value.path==='/submission-email').map(value=>value.payload.notificationId)),new Set(receiptJobs.map(row=>row.id)));
  for(const delivery of delivered)assert.equal(delivery.payload.socialLinks.facebook,input.socialLinks.facebook);
  assert.equal(delivered.find(value=>value.path==='/contact').payload.profileRevision,1);assert.equal(f.records('newsroom_memberships').length,0);
});

test('intake notification outbox failure rolls back a submission and audit as one transaction',async t=>{
  const f=fixture();t.after(f.close);const initialAudit=f.records('newsroom_audit');f.sqlite.exec("CREATE TRIGGER fail_staff_mail BEFORE INSERT ON newsroom_staff_jobs BEGIN SELECT RAISE(ABORT,'mail unavailable'); END;");
  await assert.rejects(ingestStaffIntake(f.env,intake(),{now:f.now}));assert.equal(f.records('newsroom_staff_intake').length,0);assert.deepEqual(f.records('newsroom_audit'),initialAudit);
});

test('Owner accepts or dismisses versioned intake without granting membership, and existing profiles need explicit current revision',async t=>{
  const f=fixture();t.after(f.close);await ingestStaffIntake(f.env,intake(),{now:f.now});
  let accepted=await json(await f.call('/intake/response-123/accept','POST',{revision:1,profileRevision:null}));assert.equal(accepted.accepted,true);assert.equal(accepted.profile.revision,1);assert.equal(f.records('newsroom_memberships').length,0);assert.equal(f.records('newsroom_staff_jobs').filter(row=>row.kind==='contact').length,1);
  await rejects(f.call('/intake/response-123/accept','POST',{revision:1,profileRevision:null}),'revision_conflict',409);
  await ingestStaffIntake(f.env,intake({submissionId:'response-456',firstName:'Updated'}),{now:f.now});
  await rejects(f.call('/intake/response-456/accept','POST',{revision:1,profileRevision:null}),'revision_required',400);
  accepted=await json(await f.call('/intake/response-456/accept','POST',{revision:1,profileRevision:1}));assert.equal(accepted.profile.firstName,'Updated');assert.equal(accepted.profile.revision,2);
  assert.equal(f.records('newsroom_staff_jobs').find(row=>row.kind==='contact'&&row.profile_revision===1).status,'superseded');
  await ingestStaffIntake(f.env,intake({submissionId:'response-789',email:'another@example.test'}),{now:f.now});
  const dismissed=await json(await f.call('/intake/response-789/dismiss','POST',{revision:1}));assert.equal(dismissed.dismissed,true);assert.equal(await readStaffProfile(f.env,'another@example.test'),null);
});

test('accepting intake rechecks profile version at commit and preserves membership privileges',async t=>{
  const f=fixture();t.after(f.close);await f.access('/members','PUT',{...member({role:'manager',canPublish:true,canPublishAnnouncements:true}),...profile(),profileRevision:null});
  const membership=f.records('newsroom_memberships')[0];await ingestStaffIntake(f.env,intake({firstName:'New'}),{now:f.now});
  f.beforeBatch(()=>f.sqlite.exec('UPDATE newsroom_staff_profiles SET revision=2'));
  await rejects(f.call('/intake/response-123/accept','POST',{revision:1,profileRevision:1}),'revision_conflict',409);assert.equal(f.records('newsroom_staff_intake')[0].state,'pending');
  await f.call('/intake/response-123/accept','POST',{revision:1,profileRevision:2});const after=f.records('newsroom_memberships')[0];
  for(const key of ['email','role','active','category_ids_json','can_publish','can_publish_announcements','can_publish_breaking_news'])assert.equal(after[key],membership[key],key);assert.equal(after.display_name,'New Karim');
});

test('contact jobs guard current profile revisions and retain stable IDs across retries and lost responses',async t=>{
  const f=fixture();t.after(f.close);await f.save();let calls=0;const seen=[];
  f.env.STAFF_DIRECTORY={async fetch(request){calls++;seen.push(await request.json());return calls===1?new Response('',{status:503}):Response.json({success:true});}};
  const jobs=createStaffDirectoryJobs({now:f.now,timeoutMs:20,logger:{error(){}}});
  assert.equal((await jobs.drain(f.env,1)).processed,1);assert.equal(f.records('newsroom_staff_jobs')[0].status,'pending');
  f.setNow(f.now()+60000);assert.equal((await jobs.drain(f.env,1)).processed,1);assert.equal(f.records('newsroom_staff_jobs')[0].status,'completed');assert.equal(seen[0].syncId,seen[1].syncId);assert.equal((await readStaffProfile(f.env,profile().email)).contactSync.status,'synced');
  await f.save(profile({phone:'+963 111 222 333'}),1);f.sqlite.exec('UPDATE newsroom_staff_profiles SET revision=3');
  assert.equal((await jobs.drain(f.env,1)).processed,0);assert.equal(calls,2);assert.equal(f.records('newsroom_staff_jobs').at(-1).status,'superseded');
});

test('job claim rechecks latest profile revision and provider uncertainty requires reconciliation',async t=>{
  const f=fixture();t.after(f.close);await f.save();let calls=0;
  const prepare=f.env.CMS_DB.prepare;let changed=false;
  f.env.CMS_DB.prepare=sql=>{if(!changed&&sql.includes("SET status='processing'")){changed=true;f.sqlite.exec('UPDATE newsroom_staff_profiles SET revision=2');}return prepare(sql);};
  f.env.STAFF_DIRECTORY={async fetch(){calls++;return new Response('',{status:409});}};
  const jobs=createStaffDirectoryJobs({now:f.now,logger:{error(){}}});assert.equal((await jobs.drain(f.env,1)).processed,0);assert.equal(calls,0);
  f.env.CMS_DB.prepare=prepare;f.sqlite.exec('UPDATE newsroom_staff_profiles SET revision=1');
  await jobs.drain(f.env,1);assert.equal(f.records('newsroom_staff_jobs')[0].status,'ambiguous');
  await rejects(f.call('/profiles/writer%40example.test/retry','POST',{revision:1}),'staff_sync_attention_required',409);
});

test('bounded delivery retries use the same notification IDs and never expose provider diagnostics',async t=>{
  const f=fixture();t.after(f.close);await ingestStaffIntake(f.env,intake(),{now:f.now});const seen=[];
  f.env.STAFF_DIRECTORY={async fetch(request){seen.push({url:request.url,payload:await request.json()});return Response.json({success:true});}};
  const jobs=createStaffDirectoryJobs({now:f.now,logger:{error(){}}});assert.equal((await jobs.drain(f.env,10)).processed,2);assert.ok(seen.every(value=>value.url.endsWith('/submission-email')));assert.equal(new Set(seen.map(value=>value.payload.notificationId)).size,2);assert.ok(f.records('newsroom_staff_jobs').every(row=>row.status==='completed'));
  await f.save();f.env.STAFF_DIRECTORY={async fetch(){return new Response('private provider details',{status:503,headers:{'X-Staff-Error-Code':'secret private provider diagnostics'}});}};
  f.sqlite.exec("UPDATE newsroom_staff_jobs SET attempts=7 WHERE kind='contact'");await jobs.drain(f.env,1);const row=f.records('newsroom_staff_jobs').find(value=>value.kind==='contact');assert.equal(row.status,'failed');assert.equal(row.last_error,'staff_directory_attempts_exhausted');
  const retried=await json(await f.call('/profiles/writer%40example.test/retry','POST',{revision:1}));assert.equal(retried.profile.contactSync.status,'pending');assert.equal(f.records('newsroom_staff_jobs').find(value=>value.kind==='contact').id,row.id);
});

test('response streaming and storage failures are bounded, with no duplicate sends from an unclaimed job',async t=>{
  const f=fixture();t.after(f.close);await f.save();let cancelled=false;
  f.env.STAFF_DIRECTORY={async fetch(){return new Response(new ReadableStream({cancel(){cancelled=true;}}),{headers:{'Content-Type':'application/json'}});}};
  const jobs=createStaffDirectoryJobs({now:f.now,timeoutMs:5,logger:{error(){}}});await jobs.drain(f.env,1);assert.equal(cancelled,true);assert.equal(f.records('newsroom_staff_jobs')[0].status,'pending');
  f.sqlite.exec("UPDATE newsroom_staff_jobs SET status='processing',attempts=8,lease_until=0");await jobs.drain(f.env,1);assert.equal(f.records('newsroom_staff_jobs')[0].status,'ambiguous');
});
