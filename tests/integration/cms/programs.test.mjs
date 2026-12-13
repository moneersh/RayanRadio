import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';
import { csrfToken, ADMIN_EMAIL } from '../../../server/cms/auth.mjs';
import { ProgramsStore, createProgramPlaylists, normalizeProgramPlaylist, programInput, programsPageInput } from '../../../server/cms/programs.mjs';
import { programsSeedSql } from '../../../scripts/cms/seed.mjs';

const origin = 'https://admin.rayanfm.net';
const identity = { email: ADMIN_EMAIL, sub: 'program-manager', token: 'program-session' };
const seed = JSON.parse(readFileSync(new URL('../../../deployment/cms/seed/programs.json', import.meta.url), 'utf8'));
const pageSeed = JSON.parse(readFileSync(new URL('../../../deployment/cms/seed/programs-page.json', import.meta.url), 'utf8'));
const playlist = 'PLabcdefghijklmnopqrstuvwx12345678';

test('Markdown program and directory text preserves meaningful code indentation within the raw character limits', () => {
  const code = '    const station = "Rayan FM";\n    play();\n';
  const input = programInput({ title: 'برنامج تجريبي', slug: 'markdown-program', description: code, descriptionEn: code });
  assert.equal(input.description, code);
  assert.equal(input.descriptionEn, code);
  assert.equal(programInput({ title: '  برنامج تجريبي  ', slug: 'markdown-program', description: '  Ordinary prose.  ' }).description, 'Ordinary prose.');
  const page = programsPageInput({ title: 'برامج الإذاعة', revision: 1, description: code, noteEn: code });
  assert.equal(page.description, code);
  assert.equal(page.noteEn, code);
  assert.throws(() => programInput({ title: 'برنامج', slug: 'too-long', description: ' '.repeat(12000) + 'x' }), error => error.code === 'program_fields_invalid');
  assert.throws(() => programsPageInput({ title: 'برامج الإذاعة', revision: 1, note: ' '.repeat(3000) + 'x' }), error => error.code === 'program_fields_invalid');
});

function d1(database) {
  const statement = (sql, values = []) => ({
    bind: (...input) => statement(sql, input),
    async first() { return database.prepare(sql).get(...values) || null; },
    async all() { return { success: true, results: database.prepare(sql).all(...values) }; },
    async run() { return { success: true, results: [], meta: { changes: database.prepare(sql).run(...values).changes } }; },
  });
  return { prepare: sql => statement(sql), async batch(statements) {
    database.exec('BEGIN');
    try { const results = []; for (const item of statements) results.push(await item.all()); database.exec('COMMIT'); return results; }
    catch (error) { database.exec('ROLLBACK'); throw error; }
  } };
}

async function setup() {
  const database = new DatabaseSync(':memory:');
  database.exec(readFileSync(new URL('../../../deployment/cms/migrations/0001_cms.sql', import.meta.url), 'utf8'));
  database.exec(readFileSync(new URL('../../../deployment/cms/migrations/0018_station_programs.sql', import.meta.url), 'utf8'));
  const env = { CMS_DB: d1(database), CMS_CSRF_SECRET: 'program-test-secret-with-at-least-thirty-two-characters', CMS_ADMIN_EMAIL: ADMIN_EMAIL,
    CMS_ACCESS_TEAM_DOMAIN: 'https://program-test.cloudflareaccess.com', CMS_ACCESS_AUD: 'program-test-audience' };
  const worker = createCmsWorker({ authenticate: async () => identity, logger: { error() {} }, programPlaylists: async () => ({ playlists: [{ id: playlist, title: 'حلقات البرنامج', videoCount: 4 }] }) });
  const csrf = await csrfToken(identity, env);
  const call = (path, { method = 'GET', data, headers = {} } = {}) => worker.fetch(new Request(origin + path, {
    method, headers: { ...(method !== 'GET' ? { Origin: origin, 'X-CSRF-Token': csrf } : {}), ...(data ? { 'Content-Type': 'application/json' } : {}), ...headers },
    body: data ? JSON.stringify(data) : undefined,
  }), env);
  const editable = item => Object.fromEntries(Object.entries(item).filter(([key]) => !['id', 'updatedAt'].includes(key)));
  return { database, env, worker, call, editable };
}

test('program migration preserves all Arabic content and idempotent imports retain later edits and archives', async () => {
  const context = await setup();
  try {
    const { programs, page } = await (await context.call('/api/admin/programs')).json();
    assert.equal(programs.length, seed.length);
    assert.deepEqual(page, { ...pageSeed, revision: 1, updatedAt: page.updatedAt });
    assert.ok(Number.isFinite(Date.parse(page.updatedAt)));
    assert.equal(programs.find(item => item.id === '4').playlistId, 'PLv5me99cOqznn7b8YlDq8eUD4vipFQxBK');
    assert.ok(programs.filter(item => ['2', '7', '10'].includes(item.id)).every(item => item.playlistId === ''), 'Programs without a verified playlist remain unlinked');
    for (const source of seed) {
      const item = programs.find(value => value.id === source.id);
      assert.deepEqual(item, { ...source, revision: 1, updatedAt: item.updatedAt });
      assert.ok(Number.isFinite(Date.parse(item.updatedAt)));
    }
    context.database.prepare("UPDATE cms_programs SET content_json=json_set(content_json,'$.title','اسم معدّل'),revision=revision+1 WHERE id=?").run(seed[0].id);
    context.database.prepare('UPDATE cms_programs SET deleted=1,active=0 WHERE id=?').run(seed[1].id);
    context.database.exec(programsSeedSql());
    const current = await new ProgramsStore(context.env.CMS_DB).data();
    assert.equal(current.programs.find(value => value.id === seed[0].id).title, 'اسم معدّل');
    assert.equal(current.programs.some(value => value.id === seed[1].id), false);
  } finally { context.database.close(); }
});

test('Arabic program content, custom categories, metadata and linked playlists round-trip without a translation dependency', async () => {
  const context = await setup();
  try {
    const input = { title: 'برنامج جديد', slug: 'new-program', description: 'شرح البرنامج\nوتفاصيله', host: 'مقدم البرنامج', schedule: 'كل أربعاء', category: 'custom', categoryLabel: 'ثقافة', duration: 'نصف ساعة', frequency: 'أسبوعياً', tags: ['ثقافة', 'تراث'], playlistId: `https://www.youtube.com/playlist?list=${playlist}`, sortOrder: 2, isActive: true };
    const created = await context.call('/api/admin/programs', { method: 'POST', data: input });
    assert.equal(created.status, 201);
    const { program } = await created.json();
    assert.equal(program.playlistId, playlist);
    assert.equal(program.title, input.title);
    assert.equal(program.description, input.description);
    const changed = await context.call(`/api/admin/programs/${program.id}`, { method: 'PUT', data: { ...context.editable(program), title: 'اسم البرنامج المعدّل', titleEn: 'Updated program', playlistId: '', tags: [] } });
    assert.equal(changed.status, 200);
    const updated = (await changed.json()).program;
    assert.equal(updated.revision, program.revision + 1);
    const publicProgram = (await (await context.call('/api/station-programs')).json()).programs.find(item => item.id === program.id);
    assert.equal(publicProgram.title, 'اسم البرنامج المعدّل');
    assert.equal(publicProgram.playlistId, '');
    assert.deepEqual(publicProgram.tags, []);
    assert.equal((await context.call(`/api/admin/programs/${program.id}`, { method: 'PUT', data: context.editable(program) })).status, 409);
  } finally { context.database.close(); }
});

test('inactive and archived programs disappear from public feeds and archives are recorded with the manager identity', async () => {
  const context = await setup();
  try {
    const list = (await (await context.call('/api/admin/programs')).json()).programs;
    const hidden = await context.call(`/api/admin/programs/${list[0].id}`, { method: 'PUT', data: { ...context.editable(list[0]), isActive: false } });
    assert.equal(hidden.status, 200);
    assert.equal((await (await context.call('/api/station-programs')).json()).programs.some(item => item.id === list[0].id), false);
    assert.equal((await (await context.call('/api/admin/programs')).json()).programs.find(item => item.id === list[0].id).isActive, false);
    const route = `/api/admin/programs/${list[1].id}`;
    assert.equal((await context.call(route, { method: 'DELETE', data: { revision: 99 } })).status, 409);
    assert.equal((await context.call(route, { method: 'DELETE', data: { revision: list[1].revision } })).status, 200);
    assert.equal((await (await context.call('/api/station-programs')).json()).programs.some(item => item.id === list[1].id), false);
    assert.equal((await (await context.call('/api/admin/programs')).json()).programs.some(item => item.id === list[1].id), false);
    const audit = context.database.prepare('SELECT actor,action FROM cms_programs_audit WHERE program_id=? ORDER BY rowid DESC LIMIT 1').get(list[1].id);
    assert.equal(audit.actor, ADMIN_EMAIL);
    assert.equal(audit.action, 'archive');
  } finally { context.database.close(); }
});

test('page introduction and note remain editable and conflict-safe', async () => {
  const context = await setup();
  try {
    const page = context.editable((await (await context.call('/api/admin/programs')).json()).page);
    const saved = await context.call('/api/admin/programs-page', { method: 'PUT', data: { ...page, title: 'برامجنا', description: '', note: 'شاهد حلقات البرامج هنا' } });
    assert.equal(saved.status, 200);
    const updated = (await saved.json()).page;
    assert.equal(updated.revision, 2);
    assert.equal(updated.description, '');
    assert.deepEqual((await (await context.call('/api/station-programs')).json()).page, updated);
    assert.equal((await context.call('/api/admin/programs-page', { method: 'PUT', data: page })).status, 409);
  } finally { context.database.close(); }
});

test('public content dates follow saved edits and removals instead of reads', async () => {
  const context = await setup();
  try {
    let now = Date.now() + 60_000;
    const store = new ProgramsStore(context.env.CMS_DB, { now: () => now });
    const original = await store.get(seed[0].id);
    const changed = await store.update(original.id, { ...context.editable(original), title: 'اسم جديد' }, ADMIN_EMAIL);
    assert.equal(changed.updatedAt, new Date(now).toISOString());
    const first = await store.data({ publicOnly: true });
    assert.equal(first.updatedAt, changed.updatedAt);
    now += 60_000;
    assert.deepEqual(await store.data({ publicOnly: true }), first, 'reading does not change dates');
    await store.archive(changed.id, changed.revision, ADMIN_EMAIL);
    const archived = await store.data({ publicOnly: true });
    assert.equal(archived.updatedAt, new Date(now).toISOString());
    assert.equal(archived.programs.some(item => item.id === changed.id), false);
    now += 60_000;
    const page = context.editable(archived.page);
    const updatedPage = await store.savePage({ ...page, title: 'برامج الإذاعة' }, ADMIN_EMAIL);
    assert.equal(updatedPage.updatedAt, new Date(now).toISOString());
    assert.equal((await store.data({ publicOnly: true })).updatedAt, updatedPage.updatedAt);
  } finally { context.database.close(); }
});

test('a deleted program releases its slug while preserving the earlier record and archive audit', async () => {
  const context = await setup();
  try {
    const programs = new ProgramsStore(context.env.CMS_DB);
    const original = await programs.get(seed[0].id);
    await programs.archive(original.id, original.revision, ADMIN_EMAIL);
    const replacement = await context.call('/api/admin/programs', { method: 'POST', data: { title: 'نسخة جديدة من البرنامج', slug: original.slug } });
    assert.equal(replacement.status, 201);
    const item = (await replacement.json()).program;
    assert.notEqual(item.id, original.id);
    assert.equal(item.slug, original.slug);
    assert.equal((await programs.data({ publicOnly: true })).programs.filter(value => value.slug === original.slug).length, 1);
    const archived = context.database.prepare('SELECT deleted,revision FROM cms_programs WHERE id=?').get(original.id);
    assert.equal(archived.deleted, 1);
    assert.equal(archived.revision, original.revision + 1);
    assert.equal(context.database.prepare('SELECT action FROM cms_programs_audit WHERE program_id=? ORDER BY rowid DESC LIMIT 1').get(original.id).action, 'archive');
    context.database.exec(programsSeedSql());
    assert.equal((await programs.data()).programs.filter(value => value.slug === original.slug).length, 1, 'A seed replay cannot restore the earlier program');
  } finally { context.database.close(); }
});

test('capacity counts undeleted programs, permits seed replays at the limit and frees a slot after deletion', async () => {
  const context = await setup();
  try {
    const programs = new ProgramsStore(context.env.CMS_DB);
    for (let index = seed.length; index < 100; index++) {
      await programs.create({ title: 'برنامج تجريبي', slug: `capacity-${index}`, isActive: index % 2 === 0, sortOrder: 0 }, ADMIN_EMAIL);
    }
    assert.equal((await programs.data()).programs.length, 100);
    const auditCount = context.database.prepare('SELECT COUNT(*) AS count FROM cms_programs_audit').get().count;
    context.database.exec(programsSeedSql());
    assert.equal(context.database.prepare('SELECT COUNT(*) AS count FROM cms_programs_audit').get().count, auditCount, 'An idempotent replay at capacity must not log edits');
    await assert.rejects(programs.create({ title: 'برنامج إضافي', slug: 'over-capacity', isActive: true, sortOrder: 0 }, ADMIN_EMAIL), { code: 'program_capacity' });
    await programs.archive(seed[0].id, 1, ADMIN_EMAIL);
    await programs.create({ title: 'برنامج بديل', slug: 'replacement-at-capacity', isActive: true, sortOrder: 0 }, ADMIN_EMAIL);
    assert.equal((await programs.data()).programs.length, 100);
  } finally { context.database.close(); }
});

test('authentication, CSRF, origin policy and query validation protect every program write', async () => {
  const context = await setup();
  try {
    const anonymous = createCmsWorker({ logger: { error() {} } });
    for (const route of ['/api/admin/programs', '/api/admin/program-playlists']) assert.equal((await anonymous.fetch(new Request(origin + route), context.env)).status, 401);
    const data = { title: 'برنامج جديد', slug: 'new-program' };
    for (const headers of [{ Origin: 'https://evil.example' }, { 'X-CSRF-Token': 'wrong' }]) assert.equal((await context.call('/api/admin/programs', { method: 'POST', data, headers })).status, 403);
    const feed = await context.call('/api/station-programs', { headers: { Origin: 'https://rayanfm.net' } });
    assert.equal(feed.status, 200);
    assert.equal(feed.headers.get('Access-Control-Allow-Origin'), 'https://rayanfm.net');
    assert.equal((await context.call('/api/station-programs', { headers: { Origin: 'https://evil.example' } })).status, 403);
    assert.equal((await context.call('/api/station-programs?all=1')).status, 400);
    assert.equal((await context.call('/api/admin/programs?all=1')).status, 400);
    assert.equal((await context.call('/api/station-programs', { method: 'POST', data })).status, 405);
    assert.equal((await context.call('/api/admin/program-playlists')).status, 200);
  } finally { context.database.close(); }
});

test('primary-origin build feeds expose only the same published program content without authentication', async () => {
  const context = await setup();
  try {
    const anonymous = createCmsWorker({ authenticate: async () => { throw new Error('Public read must not authenticate'); }, logger: { error() {} } });
    const program = (await new ProgramsStore(context.env.CMS_DB).data()).programs[0];
    context.database.prepare("UPDATE cms_programs SET content_json=json_set(content_json,'$.image','/media/public-program.webp') WHERE id=?").run(program.id);
    for (const host of ['https://rayanfm.net', 'https://www.rayanfm.net']) {
      const response = await anonymous.fetch(new Request(host + '/api/station-programs'), context.env);
      assert.equal(response.status, 200);
      assert.match(response.headers.get('X-Robots-Tag'), /noindex/);
      const body = await response.json();
      assert.equal(body.programs.find(item => item.id === program.id).image, host + '/media/public-program.webp');
      assert.ok(body.programs.every(item => item.isActive));
      assert.ok(Number.isFinite(Date.parse(body.updatedAt)));
    }
  } finally { context.database.close(); }
});

test('malformed or unsafe inputs cannot overwrite a saved program', async () => {
  const context = await setup();
  try {
    const program = (await (await context.call('/api/admin/programs')).json()).programs[0];
    const before = context.database.prepare('SELECT * FROM cms_programs WHERE id=?').get(program.id);
    for (const invalid of [
      { title: 'English only' }, { title: '' }, { slug: '../program' }, { image: 'javascript:alert(1)' },
      { image: '/media/does-not-exist.webp' }, { isActive: 'true' }, { sortOrder: -1 }, { tags: 'culture' },
      { playlistId: 'https://youtube.com.evil.example/playlist?list=' + playlist }, { playlistId: 'javascript:alert(1)' },
      { playlistId: 'https://user:pass@youtube.com/playlist?list=' + playlist }, { unexpected: true },
    ]) {
      const result = await context.call(`/api/admin/programs/${program.id}`, { method: 'PUT', data: { ...context.editable(program), ...invalid } });
      assert.equal(result.status, 400, JSON.stringify(invalid));
      assert.deepEqual(context.database.prepare('SELECT * FROM cms_programs WHERE id=?').get(program.id), before);
    }
    const duplicate = await context.call('/api/admin/programs', { method: 'POST', data: { title: 'اسم مكرر', slug: program.slug } });
    assert.equal(duplicate.status, 409);
    assert.equal((await duplicate.json()).error, 'program_slug_exists');
  } finally { context.database.close(); }
});

test('playlist catalog proxy fetches only the fixed public catalog and validates returned playlist IDs', async () => {
  const calls = [];
  const load = createProgramPlaylists({ fetchImpl: async (...args) => { calls.push(args); return Response.json({ categories: [{ id: playlist, title: 'حلقات', videoCount: 5 }, { id: playlist, title: 'حلقات', videoCount: 5 }] }); } });
  assert.deepEqual(await load(), { playlists: [{ id: playlist, title: 'حلقات', videoCount: 5 }] });
  assert.equal(calls[0][0], 'https://rayan-fm-youtube-api.rayanfm902.workers.dev/api/programs');
  assert.equal(calls[0][1].redirect, 'manual');
  for (const categories of [[{ id: '<script>', title: 'bad', videoCount: 1 }], [{ id: playlist, title: 'bad', videoCount: -1 }], null]) {
    await assert.rejects(createProgramPlaylists({ fetchImpl: async () => Response.json({ categories }) }), { code: 'program_playlists_unavailable' });
  }
  assert.equal(normalizeProgramPlaylist(`https://www.youtube.com/watch?v=abcdefghijk&list=${playlist}`), playlist);
});

test('playlist catalog uses the configured Worker service without forwarding browser credentials', async () => {
  const calls = [];
  const load = createProgramPlaylists({ fetchImpl: async () => { throw new Error('public fetch must not run'); } });
  const result = await load({ YOUTUBE_CATALOG: { fetch: async request => {
    calls.push(request);
    return Response.json({ categories: [{ id: playlist, title: 'حلقات البرنامج', videoCount: 3 }] });
  } } });
  assert.deepEqual(result, { playlists: [{ id: playlist, title: 'حلقات البرنامج', videoCount: 3 }] });
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://youtube-catalog.internal/api/programs');
  assert.equal(calls[0].method, 'GET');
  assert.equal(calls[0].redirect, 'manual');
  assert.deepEqual([...calls[0].headers], [['accept', 'application/json']]);
});

test('playlist catalog rejects redirects without requesting their destination', async () => {
  let calls = 0;
  const load = createProgramPlaylists({ fetchImpl: async (_url, options) => {
    calls++;
    assert.equal(options.redirect, 'manual');
    return new Response(null, { status: 302, headers: { Location: 'https://untrusted.example/catalog' } });
  } });
  await assert.rejects(load(), { code: 'program_playlists_unavailable' });
  assert.equal(calls, 1);
});
