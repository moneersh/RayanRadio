import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';
import { JSDOM } from 'jsdom';
import { build } from 'esbuild';

const clock = Date.parse('2026-12-11T12:00:00Z');
test('real Workers/D1 render current bilingual feeds and announce changes without editorial or private-data writes', async t => {
  const names = ['server/cms/content-feeds.mjs', 'server/cms/content-discovery.mjs', 'server/cms/publishing-discovery.mjs',
    'server/cms/programs.mjs', 'server/cms/errors.mjs', 'server/cms/hr/store.mjs', 'server/cms/hr/validation.mjs',
    'server/cms/store.mjs', 'shared/staff-profile.mjs', 'shared/staff-social-links.mjs', 'shared/team-directory.mjs', 'shared/content-discovery.mjs', 'shared/news-discovery.mjs', 'shared/hr-delivery.mjs'];
  const modules = names.map(name => ({ type: 'ESModule', path: '/virtual/' + name, contents: readFileSync(new URL('../../../' + name, import.meta.url), 'utf8') }));
  const markdown = await build({ entryPoints: ['shared/article-markdown.mjs'], bundle: true, write: false, format: 'esm', platform: 'neutral', mainFields: ['module', 'main'], target: 'es2022', logLevel: 'silent' });
  modules.push({ type: 'ESModule', path: '/virtual/shared/article-markdown.mjs', contents: markdown.outputFiles[0].text });
  const mf = new Miniflare(convertV4MiniflareOptions({ workers: [{ compatibilityDate: '2026-11-20', modulesRoot: '/virtual',
    d1Databases: ['CMS_DB'], bindings: { CMS_SEARCH_DISCOVERY_ENABLED: 'true' }, modules: [{ type: 'ESModule', path: '/virtual/entry.mjs', contents: `
import {handleContentFeed} from './server/cms/content-feeds.mjs';
import {createContentDiscovery} from './server/cms/content-discovery.mjs';
import {ProgramsStore} from './server/cms/programs.mjs';
import {HrStore} from './server/cms/hr/store.mjs';
import {CmsStore} from './server/cms/store.mjs';
let hubCalls=0;
const now=()=>${clock};
const discovery=createContentDiscovery({now,logger:null,fetcher:async(url,init)=>{if(url!=='https://pubsubhubbub.appspot.com/'||init.method!=='POST')throw Error('unexpected_external_request');hubCalls++;return new Response(null,{status:202});}});
export default{async fetch(request,env){if(new URL(request.url).pathname==='/__tick')return Response.json({...await discovery.synchronize(env),hubCalls});return handleContentFeed(request,new ProgramsStore(env.CMS_DB,{now}),new HrStore(env.CMS_DB,{now}),{now,contentStore:new CmsStore(env.CMS_DB,{now})});}};
` }, ...modules] }] }));
  t.after(() => mf.dispose());
  const db = await mf.getD1Database('CMS_DB');
  await db.exec('CREATE TABLE cms_programs(id TEXT PRIMARY KEY,slug TEXT NOT NULL,content_json TEXT NOT NULL,active INTEGER NOT NULL DEFAULT 1,deleted INTEGER NOT NULL DEFAULT 0,sort_order INTEGER NOT NULL DEFAULT 0,revision INTEGER NOT NULL DEFAULT 1,created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL); CREATE TABLE cms_programs_page(id INTEGER PRIMARY KEY,content_json TEXT NOT NULL,revision INTEGER NOT NULL DEFAULT 1,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL);');
  await db.exec("CREATE TABLE cms_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL); CREATE TABLE cms_staff(id TEXT PRIMARY KEY,name_en TEXT NOT NULL,name_ar TEXT NOT NULL,position_en TEXT NOT NULL,position_ar TEXT NOT NULL,bio_en TEXT NOT NULL,bio_ar TEXT NOT NULL,image TEXT NOT NULL,sort_order INTEGER NOT NULL DEFAULT 0,social_links_json TEXT NOT NULL DEFAULT '{}',revision INTEGER NOT NULL DEFAULT 1,active INTEGER NOT NULL DEFAULT 1,extras_json TEXT NOT NULL DEFAULT '{}',created_at INTEGER NOT NULL,updated_at INTEGER NOT NULL,updated_by TEXT NOT NULL);");
  await db.prepare("INSERT INTO cms_settings(key,value) VALUES('teamInfo',?),('departments','[]')").bind(JSON.stringify({ titleAr: 'فريق الإذاعة', titleEn: 'Radio team', descriptionAr: 'أصوات الريان', descriptionEn: 'The voices of Rayan FM' })).run();
  for (const name of ['0019_hr', '0020_content_discovery']) {
    const migration = readFileSync(new URL(`../../../deployment/cms/migrations/${name}.sql`, import.meta.url), 'utf8');
    for (const statement of migration.split(';').map(value => value.trim()).filter(Boolean)) await db.prepare(statement).run();
  }
  const modified = clock - 60000, stamp = new Date(modified).toISOString();
  await db.prepare("INSERT INTO cms_staff(id,name_en,name_ar,position_en,position_ar,bio_en,bio_ar,image,created_at,updated_at,updated_by) VALUES('current-presenter','Current presenter','مقدم حالي','Radio presenter','مقدم برامج','Public biography','سيرة منشورة','',?,?,'PRIVATE_EDITOR')").bind(modified, modified).run();
  await db.prepare("INSERT INTO cms_programs_page(id,content_json,updated_at,updated_by) VALUES(1,?,?,'PRIVATE_EDITOR')").bind(JSON.stringify({ title: 'برامج الإذاعة', titleEn: 'Radio programs', description: 'برامج حالية', descriptionEn: 'Current shows' }), modified).run();
  await db.prepare("INSERT INTO cms_programs(id,slug,content_json,created_at,updated_at,updated_by) VALUES('public-show','public-show',?,?,?,'PRIVATE_EDITOR')").bind(JSON.stringify({ title: 'برنامج ثقافي', titleEn: 'Cultural show', image: '', description: 'برنامج منشور', descriptionEn: 'Published show', schedule: 'يومياً', scheduleEn: 'Daily' }), modified, modified).run();
  await db.prepare("INSERT INTO opportunities(id,slug,title,title_ar,description,description_ar,status,published_at,created_by,updated_by,created_at,updated_at) VALUES('public-position','public-position','Public position','فرصة منشورة','Public requirements','متطلبات منشورة','published',?,'PRIVATE_EDITOR','PRIVATE_EDITOR',?,?)").bind(stamp, stamp, stamp).run();
  const read = path => mf.dispatchFetch('https://rayanfm.net' + path);
  const tick = async () => (await read('/__tick')).json();
  for (const language of ['ar', 'en']) {
    const response = await read('/content-updates.xml' + (language === 'en' ? '?lang=en' : ''));
    assert.equal(response.status, 200);
    const body = await response.text(), d = new JSDOM(body, { contentType: 'application/xml' }).window.document;
    assert.equal(d.querySelector('channel > language').textContent, language);
    assert.equal(d.querySelectorAll('item').length, 6);
    assert.ok(body.includes('/team/current_presenter/'));
    assert.ok(!body.includes('/team/current-presenter/'));
    assert.ok(!body.includes('PRIVATE_EDITOR') && !body.includes('application_files') && !body.includes('/apply/'));
  }
  assert.deepEqual(await tick(), { enabled: true, notified: 2, unchanged: 0, deferred: 0, failed: 0, hubCalls: 2 });
  assert.equal((await tick()).unchanged, 2);
  await db.prepare("UPDATE cms_programs SET content_json=json_set(content_json,'$.scheduleEn','Wednesday evening'),updated_at=? WHERE id='public-show'").bind(clock).run();
  await db.prepare("UPDATE opportunities SET status='closed',updated_at=? WHERE id='public-position'").bind(new Date(clock).toISOString()).run();
  await db.prepare("UPDATE cms_staff SET name_en='Updated presenter',updated_at=? WHERE id='current-presenter'").bind(clock).run();
  const updated = await read('/content-updates.xml?lang=en'), body = await updated.text();
  assert.ok(body.includes('Wednesday evening')); assert.ok(!body.includes('/careers/public-position/'));
  assert.ok(body.includes('Updated presenter'));
  assert.ok(body.includes('/team/updated_presenter/'));
  assert.ok(!body.includes('/team/current-presenter/') && !body.includes('/team/current_presenter/'));
  const next = await tick(); assert.equal(next.notified, 2); assert.equal(next.hubCalls, 4);
  const receipts = await db.prepare('SELECT notified_hash,last_error FROM cms_content_discovery').all();
  assert.ok(receipts.results.every(row => row.notified_hash && row.last_error === null));
  await db.prepare("UPDATE cms_staff SET active=0,updated_at=? WHERE id='current-presenter'").bind(clock).run();
  const removed = await (await read('/content-updates.xml?lang=en')).text(); assert.ok(!removed.includes('/team/current_presenter/') && !removed.includes('/team/updated_presenter/'));
  assert.equal((await tick()).notified, 2, 'Removing a public profile announces the current team directory');
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM hr_audit').first()).n, 0);
  assert.equal((await db.prepare('SELECT COUNT(*) AS n FROM applications').first()).n, 0);
});
