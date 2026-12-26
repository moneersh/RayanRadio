import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { ADMIN_EMAIL } from '../../../server/cms/auth.mjs';
import { handleNewsroomAdmin, newsroomIdentity } from '../../../server/cms/newsroom-access.mjs';
import { getNewsroomRoleCatalog, roleCapabilitySql, scheduledPublicationAuthoritySql } from '../../../server/cms/newsroom-roles.mjs';
import { DEFAULT_NEWSROOM_ROLES, effectiveNewsroomPermissions, validRolePermissions } from '../../../shared/newsroom-roles.mjs';
import { newsroomNotificationEmail } from '../../../shared/newsroom-notifications.mjs';
import { createNewsroomEmailHandler } from '../../../server/contact/newsroom-email.mjs';
const baseMigrations=['0013_publishing.sql','0024_newsroom.sql','0025_newsroom_announcements.sql','0027_newsroom_member_names.sql','0028_breaking_news_expiry.sql'];
const migration=name=>readFileSync(new URL('../../../deployment/cms/migrations/'+name,import.meta.url),'utf8');
const request=(path,method='GET',body)=>new Request('https://admin.rayanfm.net/api/admin/newsroom/'+path,{method,headers:body===undefined?{}:{'Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
function fixture({beforeMigration}={}){
  const sqlite=new DatabaseSync(':memory:');sqlite.exec('PRAGMA foreign_keys=ON');for(const name of baseMigrations)sqlite.exec(migration(name));beforeMigration?.(sqlite);sqlite.exec(migration('0029_newsroom_role_catalog.sql'));
  const statement=(sql,args=[])=>({bind:(...values)=>statement(sql,values),async first(){return sqlite.prepare(sql).get(...args)||null;},async all(){return {results:sqlite.prepare(sql).all(...args)};},async run(){return {meta:{changes:sqlite.prepare(sql).run(...args).changes}};}});
  let beforeBatch;
  const env={CMS_DB:{prepare:sql=>statement(sql),async batch(operations){const action=beforeBatch;beforeBatch=null;action?.();sqlite.exec('BEGIN');try{const values=[];for(const operation of operations)values.push(await operation.all());sqlite.exec('COMMIT');return values;}catch(error){sqlite.exec('ROLLBACK');throw error;}}}};
  const identity=email=>newsroomIdentity({email},env);
  const call=async(path,method,body,actor)=>handleNewsroomAdmin(request(path,method,body),env,actor||await identity(ADMIN_EMAIL));
  const member=async(email,role='writer',values={})=>(await call('members','PUT',{email,role,active:true,categoryIds:['general'],...values})).json();
  const role=async(id,permissions,values={})=>(await call('roles','PUT',{id,nameAr:'دور خاص',nameEn:'Custom role',profile:'writer',permissions,active:true,...values})).json();
  return {sqlite,env,identity,call,member,role,beforeBatch:action=>{beforeBatch=action;},close:()=>sqlite.close()};
}
const rolePermissions=id=>[...DEFAULT_NEWSROOM_ROLES.find(role=>role.id===id).permissions];

test('role migration preserves every legacy membership field and queued publication authority',async t=>{
  let originals;
  const f=fixture({beforeMigration(sqlite){
    for(const [role,publish,announcements,breaking,active] of [['editor',0,0,0,1],['manager',0,0,0,0],['admin',1,1,1,1],['owner',1,0,0,1]])sqlite.prepare(`INSERT INTO newsroom_memberships(email,role,active,category_ids_json,can_publish,can_publish_announcements,can_publish_breaking_news,display_name,revision,updated_at,updated_by,mutation_token) VALUES(?,?,?,NULL,?,?,?,?,7,123,'actor','unchanged-token')`).run(role+'@example.test',role,active,publish,announcements,breaking,'Saved '+role);
    originals=sqlite.prepare('SELECT * FROM newsroom_memberships ORDER BY email').all();
    sqlite.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token) VALUES('queued','Queued','queued','Body','["website"]','scheduled',1,2,'fallback@example.test','unchanged-post')`).run();
    sqlite.prepare(`INSERT INTO newsroom_post_workflow(post_id,category_id,author_email,mutation_token) VALUES('queued','general','writer@example.test','unchanged-workflow')`).run();
    sqlite.prepare(`INSERT INTO cms_publishing_audit(id,post_id,revision,actor,action,at) VALUES('later','queued',1,'admin@example.test','schedule',2)`).run();
  }});t.after(f.close);
  const mapping={editor:'writer',manager:'publisher',admin:'manager',owner:'legacy-owner'};
  for(const original of originals){const actual=f.sqlite.prepare('SELECT * FROM newsroom_memberships WHERE email=?').get(original.email);assert.deepEqual({...actual},{...original,role:mapping[original.role]});}
  const catalog=await getNewsroomRoleCatalog(f.env);
  // This fixture verifies the historical 0029 seed. New code understands both
  // the original saved Broadcaster profile and the expanded source preset.
  for(const role of DEFAULT_NEWSROOM_ROLES)assert.deepEqual(new Set(catalog.find(item=>item.id===role.id).permissions),new Set(role.permissions.filter(permission=>role.id!=='broadcaster'||!['newsroom.analytics.website.read','newsroom.analytics.radio.read'].includes(permission))));
  assert.equal(f.sqlite.prepare('SELECT publication_requested_by FROM newsroom_post_workflow').get().publication_requested_by,'admin@example.test');
  assert.equal(f.sqlite.prepare('SELECT mutation_token FROM cms_publishing_posts').get().mutation_token,'unchanged-post');
  assert.equal(f.sqlite.prepare('SELECT mutation_token FROM newsroom_post_workflow').get().mutation_token,'unchanged-workflow');
  await assert.rejects(f.identity('owner@example.test'),{code:'access_denied'});
  assert.equal((await f.identity('admin@example.test')).newsroomCanPublishBreakingNews,true);
});

test('capability-aware code preserves existing Broadcaster access before its analytics grants are backfilled',async t=>{
  const f=fixture();t.after(f.close);await f.member('bridge-broadcaster@example.test','broadcaster');
  const beforeMembership=f.sqlite.prepare('SELECT * FROM newsroom_memberships').get();
  const before=await f.identity('bridge-broadcaster@example.test');
  assert.ok(before.newsroomPermissions.has('newsroom.posts.create'));
  assert.ok(before.newsroomPermissions.has('newsroom.announcements.live'));
  assert.equal(before.cmsAccess,false);
  for(const capability of ['newsroom.analytics.website.read','newsroom.analytics.radio.read']){
    assert.ok(!before.newsroomPermissions.has(capability));
    const guard=roleCapabilitySql(before,capability);
    assert.equal(f.sqlite.prepare('SELECT '+guard.sql+' AS allowed').get(...guard.args).allowed,0);
  }
  const stored=(await getNewsroomRoleCatalog(f.env)).find(role=>role.id==='broadcaster');
  assert.ok(validRolePermissions(stored.permissions));
  await f.call('roles','PUT',{id:stored.id,nameAr:stored.nameAr,nameEn:stored.nameEn,profile:stored.profile,active:stored.active,revision:stored.revision,permissions:rolePermissions('broadcaster')});
  const after=await f.identity('bridge-broadcaster@example.test');
  assert.ok(after.newsroomPermissions.has('newsroom.posts.create'));
  assert.ok(after.newsroomPermissions.has('newsroom.announcements.live'));
  assert.equal(after.cmsAccess,false);
  for(const capability of ['newsroom.analytics.website.read','newsroom.analytics.radio.read']){
    assert.ok(after.newsroomPermissions.has(capability));
    const guard=roleCapabilitySql(after,capability);
    assert.equal(f.sqlite.prepare('SELECT '+guard.sql+' AS allowed').get(...guard.args).allowed,1);
  }
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM newsroom_memberships').get(),beforeMembership);
});

test('Owner creates and edits capability roles while reserved IDs and owner privileges are never assignable',async t=>{
  const f=fixture();t.after(f.close);await f.member('writer@example.test');const writer=await f.identity('writer@example.test');
  await assert.rejects(f.call('roles','PUT',{id:'custom'},writer),{code:'access_denied'});
  const created=await f.role('custom',rolePermissions('writer'));assert.equal(created.role.nameEn,'Custom role');assert.equal(created.role.builtIn,false);
  await f.member('custom@example.test','custom');const custom=await f.identity('custom@example.test');assert.equal(custom.newsroomRoleNameEn,'Custom role');assert.equal(custom.cmsAccess,false);assert.equal(custom.platformOwner,false);
  const updated=await f.role('custom',rolePermissions('publisher'),{profile:'writer',revision:1,nameEn:'Custom publisher',nameAr:'ناشر خاص'});assert.equal(updated.role.revision,2);
  assert.ok((await f.identity('custom@example.test')).newsroomPermissions.has('newsroom.posts.edit-direct'));
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS total FROM newsroom_notifications WHERE recipient='custom@example.test' AND event='role_updated'").get().total,1);
  const notice=JSON.parse(f.sqlite.prepare("SELECT payload_json FROM newsroom_notifications WHERE recipient='custom@example.test' AND event='role_updated'").get().payload_json);assert.equal(notice.roleNameAr,'ناشر خاص');assert.equal(notice.roleNameEn,'Custom publisher');
  for(const id of ['owner','admin','editor','legacy-owner'])await assert.rejects(f.role(id,rolePermissions('writer')),{code:'newsroom_role_invalid'});
  for(const permission of ['newsroom.roles.manage','newsroom.members.manage','newsroom.settings.manage','unknown'])await assert.rejects(f.role('bad-role',[...rolePermissions('writer'),permission]),{code:'newsroom_role_invalid'});
  assert.equal((await f.identity(ADMIN_EMAIL)).newsroomRole,'owner');
});

test('role retirement immediately denies its members and retains assignments without resurrection',async t=>{
  const f=fixture();t.after(f.close);await f.role('retire-me',rolePermissions('writer'));await f.member('assigned@example.test','retire-me');
  const identity=await f.identity('assigned@example.test'),guard=roleCapabilitySql(identity,'newsroom.posts.read',{categoryId:'general'});
  assert.equal(f.sqlite.prepare('SELECT '+guard.sql+' AS allowed').get(...guard.args).allowed,1);
  const removed=await (await f.call('roles/retire-me','DELETE',{revision:1})).json();assert.deepEqual(removed,{deleted:true,id:'retire-me',assignedCount:1});
  assert.equal(f.sqlite.prepare('SELECT role FROM newsroom_memberships').get().role,'retire-me');
  await assert.rejects(f.identity('assigned@example.test'),{code:'access_denied'});
  assert.equal(f.sqlite.prepare('SELECT '+guard.sql+' AS allowed').get(...guard.args).allowed,0);
  await assert.rejects(f.role('retire-me',rolePermissions('writer'),{revision:2}),{code:'newsroom_role_retired'});
  await assert.rejects(f.call('roles/retire-me','DELETE',{revision:1}),{code:'revision_conflict'});
  const active=await (await f.call('roles',undefined,undefined,await f.identity(ADMIN_EMAIL))).json();assert.ok(active.roles.some(role=>role.id==='retire-me'&&!role.active));
});

test('catalog writes and their assigned-user notifications roll back together',async t=>{
  const f=fixture();t.after(f.close);await f.role('atomic-role',rolePermissions('writer'));await f.member('atomic@example.test','atomic-role');
  f.sqlite.exec("CREATE TRIGGER reject_role_mail BEFORE INSERT ON newsroom_notifications BEGIN SELECT RAISE(ABORT,'outbox unavailable'); END;");
  await assert.rejects(f.role('atomic-role',rolePermissions('publisher'),{revision:1}),/outbox unavailable/);
  assert.equal(f.sqlite.prepare("SELECT revision FROM newsroom_roles WHERE id='atomic-role'").get().revision,1);
  assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS total FROM newsroom_audit WHERE entity_type='role'").get().total,1);
});

test('a role edit gives each assigned recipient a valid durable sender receipt without duplicate retry mail',async t=>{
  const f=fixture();t.after(f.close);
  await f.member('one-role-recipient@example.test','broadcaster');await f.member('two-role-recipient@example.test','broadcaster');
  const memberships=f.sqlite.prepare('SELECT * FROM newsroom_memberships ORDER BY email').all();
  for(const name of ['0004_hr_notification_receipts.sql','0005_hr_contact_sync.sql'])f.sqlite.exec(readFileSync(new URL('../../../deployment/cloudflare/migrations/'+name,import.meta.url),'utf8'));
  await f.role('broadcaster',rolePermissions('broadcaster'),{profile:'broadcaster',revision:1,nameEn:'Station broadcaster',nameAr:'مذيع المحطة'});
  const rows=f.sqlite.prepare("SELECT * FROM newsroom_notifications WHERE event='role_updated' ORDER BY recipient").all();
  assert.equal(rows.length,2);assert.equal(new Set(rows.map(row=>row.id)).size,2);assert.equal(new Set(rows.map(row=>row.dedupe_key)).size,2);
  assert.deepEqual(f.sqlite.prepare('SELECT * FROM newsroom_memberships ORDER BY email').all(),memberships);
  const sent=[];
  const handler=createNewsroomEmailHandler({mailerFactory:()=>({async sendRecruitment(input){sent.push(input);return {id:'mock-role-mail-'+sent.length};}})});
  for(const row of rows){
    assert.match(row.id,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.ok(row.dedupe_key.startsWith('catalog:broadcaster:'));
    const envelope=newsroomNotificationEmail(row);assert.match(envelope.text,/مذيع المحطة/);assert.match(envelope.text,/rayanfm90\.2@gmail\.com/);
    for(let attempt=0;attempt<2;attempt++){
      const response=await handler(new Request('https://newsroom-email.internal/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(envelope)}),{CONTACT_DB:f.env.CMS_DB});
      assert.equal(response.status,200);
    }
  }
  assert.equal(sent.length,2);
  assert.deepEqual(sent.map(input=>input.to).sort(),['one-role-recipient@example.test','two-role-recipient@example.test']);
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS total FROM hr_notification_receipts').get().total,2);
});

test('new assignment defaults preserve separate article and announcement grants',async t=>{
  const f=fixture();t.after(f.close);
  for(const [role,publish,announcements] of [['writer',false,false],['publisher',true,false],['broadcaster',false,true],['manager',true,true]]){const {member}=await f.member(role+'@example.test',role);assert.equal(member.canPublish,publish);assert.equal(member.canPublishAnnouncements,announcements);assert.equal(member.canPublishBreakingNews,false);}
  await f.member('review-live@example.test','broadcaster',{canPublishAnnouncements:false});const broadcaster=await f.identity('review-live@example.test');assert.ok(broadcaster.newsroomPermissions.has('newsroom.announcements.live'));assert.equal(broadcaster.newsroomCanPublishAnnouncements,false);
  await f.role('stop-only',['newsroom.access','newsroom.posts.read','newsroom.posts.stop']);await f.member('stop@example.test','stop-only',{canPublish:true});const stopper=await f.identity('stop@example.test');assert.ok(stopper.newsroomPermissions.has('newsroom.posts.stop'));assert.equal(stopper.newsroomCanPublish,false);
});

test('current capability SQL stops stale role, flag, scope and malformed-catalog grants',async t=>{
  const f=fixture();t.after(f.close);await f.member('manager@example.test','manager',{categoryIds:['general'],canPublishBreakingNews:true});
  const identity=await f.identity('manager@example.test'),guard=roleCapabilitySql(identity,'newsroom.posts.publish',{categoryId:'general',publishFlag:true});
  const allowed=()=>f.sqlite.prepare('SELECT '+guard.sql+' AS allowed').get(...guard.args).allowed;
  assert.equal(allowed(),1);
  for(const mutation of ["UPDATE newsroom_memberships SET active=0","UPDATE newsroom_memberships SET can_publish=0","UPDATE newsroom_memberships SET category_ids_json='[\"breaking-news\"]'","UPDATE newsroom_memberships SET role='publisher'","UPDATE newsroom_roles SET active=0 WHERE id='manager'","UPDATE newsroom_roles SET permissions_json='[\"newsroom.access\",\"newsroom.posts.publish\",\"unknown\"]' WHERE id='manager'"]){f.sqlite.exec('SAVEPOINT permission_test');f.sqlite.exec(mutation);assert.equal(allowed(),0,mutation);f.sqlite.exec('ROLLBACK TO permission_test; RELEASE permission_test');}
  const denied=roleCapabilitySql({...identity,newsroomRole:'owner'},'newsroom.posts.publish');assert.equal(denied.sql,'0');
});

test('Manager changes only safe Writers whose old and requested scopes fit the current manager scope',async t=>{
  const f=fixture();t.after(f.close);await f.member('manager@example.test','manager');await f.member('writer@example.test');await f.member('outside@example.test','writer',{categoryIds:['breaking-news']});await f.member('all@example.test','writer',{categoryIds:null});await f.member('publisher@example.test','publisher');
  await f.role('elevated-writer',rolePermissions('publisher'),{profile:'writer'});await f.member('elevated@example.test','elevated-writer');
  const manager=await f.identity('manager@example.test');
  const list=await (await f.call('writer-categories',undefined,undefined,manager)).json();assert.deepEqual(list.members.map(value=>value.email),['writer@example.test']);assert.deepEqual(list.categoryIds,['general']);
  await f.call('writer-categories','PUT',{email:'writer@example.test',categoryIds:['general'],revision:1},manager);
  const assignmentNotice=JSON.parse(f.sqlite.prepare("SELECT payload_json FROM newsroom_notifications WHERE recipient='writer@example.test' AND event='role_updated'").get().payload_json);assert.equal(assignmentNotice.roleNameEn,'Writer');assert.equal(assignmentNotice.roleNameAr,'كاتب');
  const saved=f.sqlite.prepare("SELECT * FROM newsroom_memberships WHERE email='writer@example.test'").get();assert.equal(saved.revision,2);assert.equal(saved.role,'writer');assert.equal(saved.active,1);assert.equal(saved.can_publish,0);
  for(const email of ['outside@example.test','all@example.test','publisher@example.test','elevated@example.test'])await assert.rejects(f.call('writer-categories','PUT',{email,categoryIds:['general'],revision:1},manager),{code:'access_denied'});
  for(const ids of [null,['breaking-news']])await assert.rejects(f.call('writer-categories','PUT',{email:'writer@example.test',categoryIds:ids,revision:2},manager),{code:'access_denied'});
  await assert.rejects(f.call('writer-categories','PUT',{email:'writer@example.test',categoryIds:['general'],role:'manager',revision:2},manager),{code:'newsroom_input_invalid'});
  await assert.rejects(f.call('members','PUT',{email:'another@example.test',role:'writer',active:true,categoryIds:['general']},manager),{code:'access_denied'});
});

test('Writer assignments atomically recheck current Manager scope and target role privileges',async t=>{
  for(const mutation of ["UPDATE newsroom_memberships SET category_ids_json='[\"breaking-news\"]' WHERE email='manager@example.test'","UPDATE newsroom_roles SET permissions_json='[\"newsroom.access\",\"newsroom.posts.read\",\"newsroom.posts.read-all\"]' WHERE id='writer'","UPDATE newsroom_roles SET permissions_json='[\"newsroom.access\"]' WHERE id='manager'"]){
    const f=fixture();t.after(f.close);await f.member('manager@example.test','manager');await f.member('writer@example.test');const manager=await f.identity('manager@example.test');f.beforeBatch(()=>f.sqlite.exec(mutation));
    await assert.rejects(f.call('writer-categories','PUT',{email:'writer@example.test',categoryIds:['general'],revision:1},manager),{code:'revision_conflict'});assert.equal(f.sqlite.prepare("SELECT revision FROM newsroom_memberships WHERE email='writer@example.test'").get().revision,1);assert.equal(f.sqlite.prepare("SELECT COUNT(*) AS total FROM newsroom_audit WHERE action='writer_categories_saved'").get().total,0);
  }
});

test('Manager category policy changes honor scope, creation limits, current capabilities and deletion guards',async t=>{
  const f=fixture();t.after(f.close);await f.member('manager@example.test','manager');const manager=await f.identity('manager@example.test');
  const category={id:'general',nameAr:'عام',nameEn:'General',ownerApproval:true,active:true,revision:1};await f.call('categories','PUT',category,manager);assert.equal(f.sqlite.prepare("SELECT owner_approval FROM newsroom_categories WHERE id='general'").get().owner_approval,1);
  await assert.rejects(f.call('categories','PUT',{...category,id:'breaking-news'},manager),{code:'newsroom_category_forbidden'});
  await assert.rejects(f.call('categories','PUT',{...category,id:'new-category',revision:undefined},manager),{code:'newsroom_category_forbidden'});
  f.beforeBatch(()=>f.sqlite.exec("UPDATE newsroom_roles SET permissions_json='[\"newsroom.access\"]' WHERE id='manager'"));await assert.rejects(f.call('categories','PUT',{...category,revision:2},manager),{code:'revision_conflict'});assert.equal(f.sqlite.prepare("SELECT revision FROM newsroom_categories WHERE id='general'").get().revision,2);
});

test('scheduled authority requires a current publishing grant and never widens unrestricted Publisher gates',async t=>{
  const f=fixture();t.after(f.close);await f.member('publisher@example.test','publisher');
  const sql=scheduledPublicationAuthoritySql('w','p');const allowed=(email,ownerRequired=0,categoryId='general')=>f.sqlite.prepare(`SELECT ${sql} AS allowed FROM (SELECT ? AS publication_requested_by,? AS owner_required,? AS category_id) w CROSS JOIN (SELECT 1 AS approved_revision) p`).get(email,ownerRequired,categoryId).allowed;
  assert.equal(allowed('publisher@example.test'),1);assert.equal(allowed('publisher@example.test',1),0);assert.equal(allowed('publisher@example.test',0,'breaking-news'),0);assert.equal(allowed(ADMIN_EMAIL,1,'breaking-news'),1);
  f.sqlite.exec("UPDATE newsroom_memberships SET can_publish=0");assert.equal(allowed('publisher@example.test'),0);
});

test('permission dependencies reject owner escalation and missing publication prerequisites',()=>{
  assert.equal(validRolePermissions(['newsroom.access','newsroom.posts.breaking-direct']),false);
  assert.equal(validRolePermissions(['newsroom.access','newsroom.posts.schedule']),false);
  assert.equal(validRolePermissions(['newsroom.access','newsroom.roles.manage']),false);
  assert.equal(effectiveNewsroomPermissions({permissions:['unknown']}).size,0);
});

test('all-scope Manager may create categories while Owner can assign a Writer all categories',async t=>{
  const f=fixture();t.after(f.close);await f.member('manager@example.test','manager',{categoryIds:null});await f.member('writer@example.test');const manager=await f.identity('manager@example.test');
  await f.call('categories','PUT',{id:'culture',nameAr:'ثقافة',nameEn:'Culture',active:true,ownerApproval:false},manager);
  assert.equal(f.sqlite.prepare("SELECT name_en FROM newsroom_categories WHERE id='culture'").get().name_en,'Culture');
  await f.call('writer-categories','PUT',{email:'writer@example.test',categoryIds:null,revision:1});assert.equal(f.sqlite.prepare("SELECT category_ids_json FROM newsroom_memberships WHERE email='writer@example.test'").get().category_ids_json,null);
});

test('removing catalog privileges preserves saved member flags and limited profiles get safe assignment defaults',async t=>{
  const f=fixture();t.after(f.close);await f.member('manager@example.test','manager',{canPublishBreakingNews:true});
  await f.role('manager',rolePermissions('writer'),{profile:'manager',revision:1});
  await f.call('members','PUT',{email:'manager@example.test',role:'manager',active:true,categoryIds:['general'],displayName:'Saved name',revision:1});
  const saved=f.sqlite.prepare("SELECT * FROM newsroom_memberships WHERE email='manager@example.test'").get();assert.equal(saved.can_publish,1);assert.equal(saved.can_publish_announcements,1);assert.equal(saved.can_publish_breaking_news,1);assert.equal((await f.identity(saved.email)).newsroomCanPublish,false);
  const {member}=await f.member('new-manager@example.test','manager');assert.equal(member.canPublish,false);assert.equal(member.canPublishAnnouncements,false);
});
