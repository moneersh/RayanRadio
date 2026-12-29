import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import ts from 'typescript';
import { CMS_RELEASE, PUBLISHING_COLUMNS, PROGRAM_COLUMNS, HR_COLUMNS, RADIO_COLUMNS, NEWSROOM_COLUMNS, FACEBOOK_COLUMNS, REVIEWED_CMS_MIGRATIONS, loadCmsRelease, releaseCms, verifyCmsRelease } from '../../../scripts/cms/release.mjs';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const quiet = () => {};
const reply = results => JSON.stringify([{ success: true, results }]);
const schemaColumns = { ...PUBLISHING_COLUMNS, ...PROGRAM_COLUMNS, ...HR_COLUMNS, ...RADIO_COLUMNS, ...NEWSROOM_COLUMNS, ...FACEBOOK_COLUMNS };
const schemaReads = 3 + Object.keys(schemaColumns).length;

function configurationFixture() {
  const rootDir = mkdtempSync(path.join(tmpdir(), 'rayan-cms-release-'));
  const configPath = path.join(rootDir, 'deployment/cms/wrangler.jsonc');
  mkdirSync(path.dirname(configPath), { recursive: true });
  copyFileSync(path.join(repository, 'deployment/cms/wrangler.jsonc'), configPath);
  const migrationDirectory = path.join(rootDir, 'deployment/cms/migrations');
  mkdirSync(migrationDirectory);
  for (const name of readdirSync(path.join(repository, 'deployment/cms/migrations')).filter(name => name.endsWith('.sql'))) {
    copyFileSync(path.join(repository, 'deployment/cms/migrations', name), path.join(migrationDirectory, name));
  }
  return { rootDir, configPath, close: () => rmSync(rootDir, { recursive: true, force: true }) };
}

function cloudflare({ pending = [], extraMigration, wrongDatabase, missingTable, missingColumn, invalidJson = false,
  rootDir = repository, applyFails = false, preservePending = false } = {}) {
  const calls = [], events = [], service = loadCmsRelease({ rootDir, env: {} }), remaining = new Set(pending);
  const run = async args => {
    calls.push([...args]); events.push(args[0] === 'deploy' ? 'deploy' : args[1] === 'migrations' ? 'migrate' : 'read');
    assert.equal(args[args.indexOf('--config') + 1], service.configPath);
    if (invalidJson) return 'invalid private-provider-output';
    if (args[0] === 'd1' && args[1] === 'info') {
      assert.equal(args[2], CMS_RELEASE.binding);
      return JSON.stringify({ name: wrongDatabase ? 'unrelated-database' : CMS_RELEASE.databaseName, uuid: CMS_RELEASE.databaseId });
    }
    if (args[0] === 'd1' && args[1] === 'execute') {
      assert.equal(args[2], CMS_RELEASE.binding); assert.ok(args.includes('--remote')); assert.ok(args.includes('--json'));
      const sql = args[args.indexOf('--command') + 1];
      if (sql.includes('sqlite_master')) return reply([{ name: 'd1_migrations' }]);
      if (sql === 'SELECT name FROM d1_migrations ORDER BY id') {
        return reply([...service.migrations.filter(name => !remaining.has(name)), ...(extraMigration ? [extraMigration] : [])].map(name => ({ name })));
      }
      const table = /^PRAGMA table_info\(([a-z_]+)\)$/.exec(sql)?.[1];
      assert.ok(table && Object.hasOwn(schemaColumns, table), 'Only fixed schema metadata may be queried');
      return reply(table === missingTable ? [] : schemaColumns[table].filter(name => `${table}.${name}` !== missingColumn).map(name => ({ name })));
    }
    if (args[0] === 'd1' && args[1] === 'migrations') {
      assert.deepEqual(args, ['d1', 'migrations', 'apply', CMS_RELEASE.binding, '--remote', '--config', service.configPath]);
      if (applyFails) throw new Error('private-migration-provider-output');
      if (!preservePending) remaining.clear();
      return 'Reviewed migrations applied';
    }
    if (args[0] === 'deploy') return 'CMS deployed';
    throw new Error('Unexpected or unrelated resource operation');
  };
  const build = async () => { events.push('build'); };
  return { calls, events, run, build };
}

test('CMS release is pinned to the existing station account, Worker and database', () => {
  const service = loadCmsRelease({ env: {} });
  assert.equal(service.accountId, '935ae780b38a3e9c6483c67a47bd08da');
  assert.equal(service.worker, 'rayan-fm-cms'); assert.equal(service.databaseId, 'c557e6d2-021b-4e74-8e2b-5a3b87411e3c');
  assert.ok(service.migrations.includes('0013_publishing.sql'));
  assert.ok(service.migrations.includes('0017_publication_discovery.sql'));
  assert.ok(service.migrations.includes('0018_station_programs.sql'));
  assert.ok(service.migrations.includes('0019_hr.sql'));
  assert.ok(service.migrations.includes('0020_content_discovery.sql'));
  assert.ok(service.migrations.includes('0023_radio_audience.sql'));
  assert.ok(service.migrations.includes('0024_newsroom.sql'));
  assert.ok(service.migrations.includes('0030_staff_directory.sql'));
  assert.ok(service.migrations.includes('0031_broadcaster_analytics.sql'));
  assert.ok(service.migrations.includes('0032_facebook_oauth.sql'));
  assert.ok(service.migrations.includes('0033_facebook_financial_access.sql'));
  assert.throws(() => loadCmsRelease({ env: { CLOUDFLARE_ACCOUNT_ID: 'unrelated-account' } }), /identity/);
});

test('Newsroom release requires its checked-in migration and the exact private email service binding', t => {
  const missing = configurationFixture(); t.after(missing.close);
  rmSync(path.join(missing.rootDir, 'deployment/cms/migrations/0024_newsroom.sql'));
  assert.throws(() => loadCmsRelease({ rootDir: missing.rootDir, env: {} }), /local Newsroom access and workflow migration/);
  for (const change of [
    config => { config.services = config.services.filter(service => service.binding !== 'NEWSROOM_EMAIL'); },
    config => { config.services.find(service => service.binding === 'NEWSROOM_EMAIL').service = 'different-email-worker'; },
    config => { config.services.find(service => service.binding === 'NEWSROOM_EMAIL').entrypoint = 'HrEmailService'; },
    config => { config.services.find(service => service.binding === 'NEWSROOM_EMAIL').environment = 'staging'; },
    config => { config.services.push({ binding: 'NEWSROOM_EMAIL', service: 'rayan-fm-contact-api', entrypoint: 'NewsroomEmailService' }); },
  ]) {
    const f = configurationFixture(); t.after(f.close);
    const config = ts.parseConfigFileTextToJson(f.configPath, readFileSync(f.configPath, 'utf8')).config;
    change(config); writeFileSync(f.configPath, JSON.stringify(config));
    assert.throws(() => loadCmsRelease({ rootDir: f.rootDir, env: {} }), /Newsroom email binding identity/);
  }
});

test('staff directory release requires the exact private station contact service binding', t => {
  for (const change of [
    config => { config.services = config.services.filter(service => service.binding !== 'STAFF_DIRECTORY'); },
    config => { config.services.find(service => service.binding === 'STAFF_DIRECTORY').service = 'different-contact-worker'; },
    config => { config.services.find(service => service.binding === 'STAFF_DIRECTORY').entrypoint = 'HrContactsService'; },
    config => { config.services.find(service => service.binding === 'STAFF_DIRECTORY').environment = 'staging'; },
    config => { config.services.push({ binding: 'STAFF_DIRECTORY', service: 'rayan-fm-contact-api', entrypoint: 'StaffDirectoryService' }); },
  ]) {
    const f = configurationFixture(); t.after(f.close);
    const config = ts.parseConfigFileTextToJson(f.configPath, readFileSync(f.configPath, 'utf8')).config;
    change(config); writeFileSync(f.configPath, JSON.stringify(config));
    assert.throws(() => loadCmsRelease({ rootDir: f.rootDir, env: {} }), /staff directory binding identity/);
  }
});

test('configuration drift cannot deploy a different account, Worker, database, migration directory or entrypoint', t => {
  for (const change of [
    config => { config.account_id = 'unrelated-account'; }, config => { config.name = 'unrelated-worker'; },
    config => { config.main = '../../server/messenger/worker.mjs'; },
    config => { config.d1_databases[0].database_id = '00000000-0000-0000-0000-000000000000'; },
    config => { config.d1_databases[0].database_name = 'unrelated-database'; },
    config => { config.d1_databases[0].binding = 'CONTACT_DB'; },
    config => { config.d1_databases[0].migrations_dir = '../youtube/migrations'; },
    config => { config.d1_databases.push({ ...config.d1_databases[0] }); },
  ]) {
    const f = configurationFixture(); t.after(f.close);
    const config = ts.parseConfigFileTextToJson(f.configPath, readFileSync(f.configPath, 'utf8')).config;
    change(config); writeFileSync(f.configPath, JSON.stringify(config));
    assert.throws(() => loadCmsRelease({ rootDir: f.rootDir, env: {} }), /identity/);
  }
});

test('pending publishing migration blocks deployment without applying or resetting anything', async () => {
  const f = cloudflare({ pending: ['0013_publishing.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0013_publishing.sql/);
  assert.equal(f.events[0], 'build'); assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  assert.ok(f.calls.every(args => args[0] === 'd1' && ['info', 'execute'].includes(args[1])));
  assert.equal(f.calls.some(args => args.includes('apply') || args.includes('delete') || args.includes('create')), false);
});

test('pending public audience storage blocks deployment without changing provider measurements', async () => {
  const f = cloudflare({ pending: ['0023_radio_audience.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0023_radio_audience.sql/);
  assert.equal(f.calls.some(args => args[0] === 'deploy' || args.includes('apply')), false);
});

test('pending Newsroom storage blocks deployment without applying the migration or sending email', async () => {
  const f = cloudflare({ pending: ['0024_newsroom.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0024_newsroom.sql/);
  assert.equal(f.calls.some(args => args[0] === 'deploy' || args.includes('apply')), false);
  assert.ok(f.calls.every(args => args[0] === 'd1' && ['info', 'execute'].includes(args[1])));
});

test('the role catalog migration must be reviewed and applied before a CMS release', async t => {
  const f = cloudflare({ pending: ['0029_newsroom_role_catalog.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0029_newsroom_role_catalog.sql/);
  assert.equal(f.calls.some(args => args[0] === 'deploy' || args.includes('apply')), false);
  const missing = configurationFixture(); t.after(missing.close);
  rmSync(path.join(missing.rootDir, 'deployment/cms/migrations/0029_newsroom_role_catalog.sql'));
  assert.throws(() => loadCmsRelease({ rootDir: missing.rootDir, env: {} }), /local Newsroom role catalog migration/);
});

test('staff directory migration is required locally and pending remote storage blocks release without writes', async t => {
  const f = cloudflare({ pending: ['0030_staff_directory.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0030_staff_directory.sql/);
  assert.equal(f.calls.some(args => args[0] === 'deploy' || args.includes('apply') || args.includes('secret')), false);
  assert.ok(f.calls.every(args => args[0] === 'd1' && ['info', 'execute'].includes(args[1])));
  const missing = configurationFixture(); t.after(missing.close);
  rmSync(path.join(missing.rootDir, 'deployment/cms/migrations/0030_staff_directory.sql'));
  assert.throws(() => loadCmsRelease({ rootDir: missing.rootDir, env: {} }), /local staff directory migration/);
});

test('Broadcaster analytics permissions migration must be reviewed and applied before the final release', async t => {
  const f = cloudflare({ pending: ['0031_broadcaster_analytics.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0031_broadcaster_analytics.sql/);
  assert.equal(f.calls.some(args => args[0] === 'deploy' || args.includes('apply') || args.includes('secret')), false);
  const missing = configurationFixture(); t.after(missing.close);
  rmSync(path.join(missing.rootDir, 'deployment/cms/migrations/0031_broadcaster_analytics.sql'));
  assert.throws(() => loadCmsRelease({ rootDir: missing.rootDir, env: {} }), /local Broadcaster analytics permissions migration/);
});

test('pending discovery storage blocks deployment before any announcement or remote mutation', async () => {
  const f = cloudflare({ pending: ['0017_publication_discovery.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0017_publication_discovery.sql/);
  assert.deepEqual(f.events, ['build', 'read', 'read', 'read']);
  assert.ok(f.calls.every(args => args[0] === 'd1' && ['info', 'execute'].includes(args[1])));
});

test('a checkout missing the discovery migration cannot start a release', async t => {
  const f = configurationFixture(); t.after(f.close);
  rmSync(path.join(f.rootDir, 'deployment/cms/migrations/0017_publication_discovery.sql'));
  assert.throws(() => loadCmsRelease({ rootDir: f.rootDir, env: {} }), /discovery migrations/);
});

test('pending content discovery storage blocks release before notifications or remote mutations', async () => {
  const f = cloudflare({ pending: ['0020_content_discovery.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0020_content_discovery.sql/);
  assert.deepEqual(f.events, ['build', 'read', 'read', 'read']);
  assert.ok(f.calls.every(args => args[0] === 'd1' && ['info', 'execute'].includes(args[1])));
});

test('a checkout missing Programs and Careers discovery storage cannot start a release', t => {
  const f = configurationFixture(); t.after(f.close);
  rmSync(path.join(f.rootDir, 'deployment/cms/migrations/0020_content_discovery.sql'));
  assert.throws(() => loadCmsRelease({ rootDir: f.rootDir, env: {} }), /content discovery migration/);
});

test('pending program migration blocks release without changing remote data', async () => {
  const f = cloudflare({ pending: ['0018_station_programs.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0018_station_programs.sql/);
  assert.deepEqual(f.events, ['build', 'read', 'read', 'read']);
  assert.equal(f.calls.some(args => args[0] === 'deploy' || args.includes('apply')), false);
});

test('a checkout missing the program migration cannot start a release', async t => {
  const f = configurationFixture(); t.after(f.close);
  rmSync(path.join(f.rootDir, 'deployment/cms/migrations/0018_station_programs.sql'));
  assert.throws(() => loadCmsRelease({ rootDir: f.rootDir, env: {} }), /station programs migration/);
});

test('pending HR migration blocks release before any deployment or personal-data read', async () => {
  const f = cloudflare({ pending: ['0019_hr.sql'] });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0019_hr.sql/);
  assert.deepEqual(f.events, ['build', 'read', 'read', 'read']);
  assert.equal(f.calls.some(args => args[0] === 'deploy' || args.includes('apply')), false);
});

test('a checkout missing HR storage cannot start a release', t => {
  const f = configurationFixture(); t.after(f.close);
  rmSync(path.join(f.rootDir, 'deployment/cms/migrations/0019_hr.sql'));
  assert.throws(() => loadCmsRelease({ rootDir: f.rootDir, env: {} }), /HR recruitment migration/);
});

test('an untracked remote migration blocks release without reflecting untrusted remote details', async () => {
  const privateName = '9999_private_remote_value.sql';
  const f = cloudflare({ extraMigration: privateName });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), error => /not represented/.test(error.message) && !error.message.includes(privateName));
  assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
});

test('remote database identity mismatch fails before migration or article inspection', async () => {
  const f = cloudflare({ wrongDatabase: true });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /database identity/);
  assert.equal(f.calls.length, 1); assert.deepEqual(f.calls[0].slice(0, 3), ['d1', 'info', 'CMS_DB']);
});

test('migration history alone is insufficient when a publishing table or required column is missing', async () => {
  for (const options of [{ missingTable: 'cms_publishing_posts' }, { missingTable: 'cms_publishing_audit' }, { missingTable: 'cms_publishing_removals' },
    { missingTable: 'cms_publishing_discovery' }, { missingColumn: 'cms_publishing_posts.remove_at' },
    { missingColumn: 'cms_publishing_deliveries.container_id' }, { missingColumn: 'cms_publishing_discovery.notified_hash' },
    { missingColumn: 'cms_publishing_discovery.lease_until' }, { missingColumn: 'cms_publishing_discovery.last_error' }]) {
    const f = cloudflare(options);
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /publishing schema is incomplete/);
    assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  }
});

test('content discovery table and every required receipt column are checked before deployment', async () => {
  for (const options of [{ missingTable: 'cms_content_discovery' }, ...PUBLISHING_COLUMNS.cms_content_discovery.map(name => ({ missingColumn: `cms_content_discovery.${name}` }))]) {
    const f = cloudflare(options);
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /publishing schema is incomplete: cms_content_discovery/);
    assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  }
});

test('program schema preflight blocks release for each absent program table or required column', async () => {
  for (const options of Object.entries(PROGRAM_COLUMNS).flatMap(([table, columns]) => [
    { missingTable: table }, ...columns.map(name => ({ missingColumn: `${table}.${name}` })),
  ])) {
    const f = cloudflare(options);
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /program schema is incomplete/);
    assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  }
});

test('HR preflight blocks release for every missing recruitment table or required column', async () => {
  for (const options of Object.entries(HR_COLUMNS).flatMap(([table, columns]) => [
    { missingTable: table }, ...columns.map(name => ({ missingColumn: `${table}.${name}` })),
  ])) {
    const f = cloudflare(options);
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /recruitment schema is incomplete/);
    assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  }
});

test('radio preflight blocks deployment when recorded migrations lack the audience table or columns', async () => {
  for (const options of Object.entries(RADIO_COLUMNS).flatMap(([table, columns]) => [
    { missingTable: table }, ...columns.map(name => ({ missingColumn: `${table}.${name}` })),
  ])) {
    const f = cloudflare(options);
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /radio audience schema is incomplete/);
    assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  }
});

test('Newsroom preflight blocks deployment when recorded migrations lack any authorization or workflow column', async () => {
  for (const options of Object.entries(NEWSROOM_COLUMNS).flatMap(([table, columns]) => [
    { missingTable: table }, ...columns.map(name => ({ missingColumn: `${table}.${name}` })),
  ])) {
    const f = cloudflare(options);
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Newsroom schema is incomplete/);
    assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  }
});

test('CMS assets build and all metadata reads precede the single CMS deployment', async () => {
  const f = cloudflare();
  const result = await releaseCms({ env: {}, run: f.run, build: f.build, log: quiet });
  assert.equal(result.schemaReady, true); assert.equal(result.worker, 'rayan-fm-cms');
  assert.deepEqual(f.events, ['build', ...Array(schemaReads).fill('read'), 'deploy']);
  assert.deepEqual(f.calls.at(-1), ['deploy', '--config', loadCmsRelease({ env: {} }).configPath]);
  assert.ok(f.calls.slice(0, -1).every(args => args[0] === 'd1' && args[2] === 'CMS_DB'));
  assert.equal(f.calls.some(args => ['secret', 'queues', 'kv', 'r2'].includes(args[0])), false);
});

test('Facebook migrations remain blocked by default and standalone verification is always read-only', async () => {
  for (const verify of [false, true]) {
    const f = cloudflare({ pending: Object.keys(REVIEWED_CMS_MIGRATIONS) });
    await assert.rejects(verify
      ? verifyCmsRelease({ env: {}, run: f.run })
      : releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /Pending CMS migrations: 0032_facebook_oauth.sql, 0033_facebook_financial_access.sql/);
    assert.equal(f.calls.some(args => args[0] === 'deploy' || args[1] === 'migrations'), false);
  }
});

test('explicit reviewed migration release applies only the fixed Facebook pending set then rechecks every schema', async () => {
  for (const pending of [Object.keys(REVIEWED_CMS_MIGRATIONS), ['0032_facebook_oauth.sql'], ['0033_facebook_financial_access.sql']]) {
    const f = cloudflare({ pending });
    const result = await releaseCms({ env: {}, run: f.run, build: f.build, log: quiet, applyReviewedMigrations: true });
    assert.equal(result.schemaReady, true);
    assert.deepEqual(f.events, ['build', 'read', 'read', 'read', 'migrate', ...Array(schemaReads).fill('read'), 'deploy']);
    const migration = f.calls.find(args => args[1] === 'migrations');
    assert.deepEqual(migration, ['d1', 'migrations', 'apply', 'CMS_DB', '--remote', '--config', loadCmsRelease({ env: {} }).configPath]);
    assert.equal(f.calls.filter(args => args[0] === 'deploy').length, 1);
    assert.equal(f.calls.filter(args => args[1] === 'info').length, 2, 'Remote identity is checked before and after migration');
  }
});

test('reviewed migration mode does not write when the database is already current', async () => {
  const f = cloudflare();
  await releaseCms({ env: {}, run: f.run, build: f.build, log: quiet, applyReviewedMigrations: true });
  assert.deepEqual(f.events, ['build', ...Array(schemaReads).fill('read'), 'deploy']);
  assert.equal(f.calls.some(args => args[1] === 'migrations'), false);
});

test('reviewed mode refuses older or mixed migrations and unknown remote history before any writes', async () => {
  for (const options of [
    { pending: ['0013_publishing.sql'] }, { pending: ['0031_broadcaster_analytics.sql', '0032_facebook_oauth.sql'] },
    { pending: ['0033_facebook_financial_access.sql'], extraMigration: '9999_unknown_remote.sql' },
    { pending: ['0032_facebook_oauth.sql'], wrongDatabase: true },
  ]) {
    const f = cloudflare(options);
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet, applyReviewedMigrations: true }), /only the reviewed|not represented|database identity/);
    assert.equal(f.calls.some(args => args[0] === 'deploy' || args[1] === 'migrations'), false);
  }
});

test('a new local migration cannot enter the reviewed release allowlist by filename or mixed pending state', async t => {
  const files = configurationFixture(); t.after(files.close);
  writeFileSync(path.join(files.rootDir, 'deployment/cms/migrations/0034_unreviewed.sql'), 'DROP TABLE cms_publishing_posts;');
  const f = cloudflare({ rootDir: files.rootDir, pending: ['0033_facebook_financial_access.sql', '0034_unreviewed.sql'] });
  await assert.rejects(releaseCms({ rootDir: files.rootDir, env: {}, run: f.run, build: f.build, log: quiet, applyReviewedMigrations: true }), /only the reviewed Facebook migrations/);
  assert.equal(f.calls.some(args => args[0] === 'deploy' || args[1] === 'migrations'), false);
});

test('changed reviewed SQL cannot be applied even under the same approved filename', async t => {
  for (const name of Object.keys(REVIEWED_CMS_MIGRATIONS)) {
    const files = configurationFixture(); t.after(files.close);
    writeFileSync(path.join(files.rootDir, 'deployment/cms/migrations', name), 'DROP TABLE cms_publishing_posts;');
    const f = cloudflare({ rootDir: files.rootDir, pending: ['0033_facebook_financial_access.sql'] });
    await assert.rejects(releaseCms({ rootDir: files.rootDir, env: {}, run: f.run, build: f.build, log: quiet, applyReviewedMigrations: true }), /migration content changed/);
    assert.equal(f.calls.some(args => args[0] === 'deploy' || args[1] === 'migrations'), false);
  }
});

test('missing local Facebook migrations prevent even starting a release', t => {
  for (const name of Object.keys(REVIEWED_CMS_MIGRATIONS)) {
    const files = configurationFixture(); t.after(files.close);
    rmSync(path.join(files.rootDir, 'deployment/cms/migrations', name));
    assert.throws(() => loadCmsRelease({ rootDir: files.rootDir, env: {} }), /local Facebook connection and financial-access migrations/);
  }
});

test('migration failures and unchanged remote history block deployment without automatic retry', async () => {
  for (const options of [{ applyFails: true }, { preservePending: true }]) {
    const f = cloudflare({ pending: Object.keys(REVIEWED_CMS_MIGRATIONS), ...options });
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet, applyReviewedMigrations: true }), error => /migration application failed|Pending CMS migrations/.test(error.message) && !error.message.includes('private'));
    assert.equal(f.calls.filter(args => args[1] === 'migrations').length, 1);
    assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  }
});

test('Facebook schema metadata is verified after migration and missing columns block deployment', async () => {
  for (const options of Object.entries(FACEBOOK_COLUMNS).flatMap(([table, columns]) => [
    { missingTable: table }, ...columns.map(name => ({ missingColumn: `${table}.${name}` })),
  ])) {
    const f = cloudflare({ pending: Object.keys(REVIEWED_CMS_MIGRATIONS), ...options });
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet, applyReviewedMigrations: true }), /Facebook schema is incomplete/);
    assert.equal(f.calls.filter(args => args[1] === 'migrations').length, 1);
    assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  }
});

test('a post-migration deployment failure reports that migrations may already be applied', async () => {
  const f = cloudflare({ pending: Object.keys(REVIEWED_CMS_MIGRATIONS) });
  await assert.rejects(releaseCms({ env: {}, build: f.build, log: quiet, applyReviewedMigrations: true, run: args => {
    if (args[0] === 'deploy') throw new Error('private-deploy-failure');
    return f.run(args);
  } }), error => /deployment failed after reviewed migrations/.test(error.message) && !error.message.includes('private'));
});

test('reviewed migration mode cannot bypass a failed build or accept arbitrary CLI flags', async () => {
  const f = cloudflare({ pending: Object.keys(REVIEWED_CMS_MIGRATIONS) });
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: async () => { throw new Error('private-build-failure'); }, log: quiet, applyReviewedMigrations: true }), /could not be built/);
  assert.equal(f.calls.length, 0);
  await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet, applyReviewedMigrations: 'true' }), /must be true or false/);
  assert.equal(f.calls.length, 0);
  for (const args of [['--apply-migrations'], ['--unknown'], ['--apply-reviewed-migrations', '--apply-reviewed-migrations']]) {
    const result = spawnSync(process.execPath, [path.join(repository, 'scripts/cms/release.mjs'), ...args], { encoding: 'utf8', env: {} });
    assert.equal(result.status, 1); assert.match(result.stderr, /accepts only --apply-reviewed-migrations/);
  }
});

test('reviewed Facebook migrations add only isolated tables and keep existing publication data unchanged', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0013_publishing.sql', import.meta.url), 'utf8'));
    sqlite.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,created_at,updated_at,updated_by,mutation_token)
      VALUES('existing','Existing article','existing-article','Original body','["website"]',1,1,'owner','original')`).run();
    const existing = sqlite.prepare('SELECT * FROM cms_publishing_posts').all();
    for (const name of Object.keys(REVIEWED_CMS_MIGRATIONS)) sqlite.exec(readFileSync(new URL(`../../../deployment/cms/migrations/${name}`, import.meta.url), 'utf8'));
    assert.deepEqual(sqlite.prepare('SELECT * FROM cms_publishing_posts').all(), existing);
    for (const [table, required] of Object.entries(FACEBOOK_COLUMNS)) {
      assert.deepEqual(new Set(sqlite.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name)), new Set(required));
    }
    assert.equal(sqlite.prepare('SELECT visibility FROM cms_facebook_financial_settings WHERE id=1').get().visibility, 'owner_only');
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM cms_facebook_oauth_connections').get().count, 0);
  } finally { sqlite.close(); }
});

test('standalone verification is read-only and uses schema metadata rather than publication values', async () => {
  const f = cloudflare();
  const result = await verifyCmsRelease({ env: {}, run: f.run });
  assert.equal(result.schemaReady, true); assert.equal(f.calls.length, schemaReads);
  assert.ok(f.calls.every(args => args[0] === 'd1'));
  const sql = f.calls.filter(args => args[1] === 'execute').map(args => args[args.indexOf('--command') + 1]);
  assert.ok(sql.every(query => query.includes('sqlite_master') || query.includes('d1_migrations') || query.startsWith('PRAGMA table_info(')));
});

test('build, remote, invalid-JSON and deploy failures produce safe messages without automatic retries', async () => {
  const secret = 'private-credential-value';
  const buildFailure = cloudflare();
  await assert.rejects(releaseCms({ env: {}, run: buildFailure.run, build: async () => { throw new Error(secret); }, log: quiet }), error => /could not be built/.test(error.message) && !error.message.includes(secret));
  assert.equal(buildFailure.calls.length, 0);
  await assert.rejects(verifyCmsRelease({ env: {}, run: async () => { throw new Error(secret); } }), error => /remote inspection failed/.test(error.message) && !error.message.includes(secret));
  const malformed = cloudflare({ invalidJson: true });
  await assert.rejects(verifyCmsRelease({ env: {}, run: malformed.run }), /invalid JSON/);
  const deployment = cloudflare();
  await assert.rejects(releaseCms({ env: {}, build: deployment.build, log: quiet, run: async args => {
    if (args[0] === 'deploy') { deployment.calls.push(args); throw new Error(secret); }
    return deployment.run(args);
  } }), error => /deployment failed/.test(error.message) && !error.message.includes(secret));
  assert.equal(deployment.calls.filter(args => args[0] === 'deploy').length, 1);
});

test('publishing schema requirements match the additive migration and cms:deploy invokes the guard', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0013_publishing.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0014_publication_expiry.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0015_publication_archive.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0016_publication_translations.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0017_publication_discovery.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0020_content_discovery.sql', import.meta.url), 'utf8'));
    for (const [table, required] of Object.entries(PUBLISHING_COLUMNS)) {
      const actual = sqlite.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
      assert.ok(required.every(name => actual.includes(name)));
    }
  } finally { sqlite.close(); }
  const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts['cms:deploy'], 'node scripts/cms/release.mjs');
});

test('program schema preflight requirements match the additive programs migration', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0018_station_programs.sql', import.meta.url), 'utf8'));
    for (const [table, required] of Object.entries(PROGRAM_COLUMNS)) {
      const actual = sqlite.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
      assert.ok(required.every(name => actual.includes(name)), table);
    }
  } finally { sqlite.close(); }
});

test('HR schema preflight requirements match the additive recruitment migration', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0019_hr.sql', import.meta.url), 'utf8'));
    for (const [table, required] of Object.entries(HR_COLUMNS)) {
      const actual = sqlite.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
      assert.deepEqual(new Set(required), new Set(actual), table);
    }
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM opportunities').get().count, 0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS count FROM applications').get().count, 0);
  } finally { sqlite.close(); }
});

test('Newsroom preflight requirements match the additive migration without replacing legacy publication data', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0013_publishing.sql', import.meta.url), 'utf8'));
    sqlite.prepare(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,created_at,updated_at,updated_by,mutation_token)
      VALUES('existing','Existing article','existing-article','Original body','["website"]',1,1,'rayanfm90.2@gmail.com','original')`).run();
    const existing = sqlite.prepare('SELECT * FROM cms_publishing_posts').all();
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0024_newsroom.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0025_newsroom_announcements.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0026_announcement_lifecycle.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0027_newsroom_member_names.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0028_breaking_news_expiry.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0029_newsroom_role_catalog.sql', import.meta.url), 'utf8'));
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0030_staff_directory.sql', import.meta.url), 'utf8'));
    for (const [table, required] of Object.entries(NEWSROOM_COLUMNS)) {
      const actual = sqlite.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
      assert.deepEqual(new Set(required), new Set(actual), table);
    }
    assert.deepEqual(sqlite.prepare('SELECT * FROM cms_publishing_posts').all(), existing);
    assert.deepEqual({ ...sqlite.prepare('SELECT post_id,category_id,author_email FROM newsroom_post_workflow').get() },
      { post_id: 'existing', category_id: 'general', author_email: 'rayanfm90.2@gmail.com' });
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM newsroom_memberships').get().total, 0);
    assert.equal(sqlite.prepare('SELECT COUNT(*) AS total FROM newsroom_notifications').get().total, 0);
  } finally { sqlite.close(); }
});

test('discovery migration seeds exactly two durable feeds and preserves all previous publications and receipts', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    for (const name of ['0013_publishing.sql', '0014_publication_expiry.sql', '0015_publication_archive.sql', '0016_publication_translations.sql']) {
      sqlite.exec(readFileSync(new URL(`../../../deployment/cms/migrations/${name}`, import.meta.url), 'utf8'));
    }
    sqlite.exec(`INSERT INTO cms_publishing_posts(id,title,slug,body,channels_json,state,created_at,updated_at,updated_by,mutation_token)
      VALUES('existing','Existing article','existing-article','Original article body.','["website"]','scheduled',1,1,'editor','old');
      INSERT INTO cms_publishing_deliveries(id,post_id,channel,status,next_attempt_at,external_id,published_at,created_at,updated_at,mutation_token)
      VALUES('receipt','existing','website','published',1,'existing',1,1,1,'receipt');
      INSERT INTO cms_publishing_audit(id,post_id,delivery_id,revision,actor,action,at) VALUES('audit','existing','receipt',1,'editor','published',1);`);
    const tables = ['posts', 'deliveries', 'audit', 'removals', 'delivery_history'];
    const before = tables.map(table => sqlite.prepare(`SELECT * FROM cms_publishing_${table}`).all());
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0017_publication_discovery.sql', import.meta.url), 'utf8'));
    for (const [index, table] of tables.entries()) assert.deepEqual(sqlite.prepare(`SELECT * FROM cms_publishing_${table}`).all(), before[index]);
    assert.deepEqual(sqlite.prepare('SELECT * FROM cms_publishing_discovery ORDER BY language').all().map(row => ({ ...row })), ['ar', 'en'].map(language => ({
      language, notified_hash: null, lease_token: null, lease_until: null, attempts: 0, next_attempt_at: 0, last_notified_at: null, last_error: null,
    })));
    assert.throws(() => sqlite.prepare("INSERT INTO cms_publishing_discovery(language) VALUES('fr')").run());
    assert.throws(() => sqlite.prepare('INSERT INTO cms_publishing_discovery(language) VALUES(NULL)').run());
    assert.throws(() => sqlite.prepare("INSERT INTO cms_publishing_discovery(language) VALUES('ar')").run());
    assert.throws(() => sqlite.prepare('UPDATE cms_publishing_discovery SET attempts=-1').run());
    assert.throws(() => sqlite.prepare('UPDATE cms_publishing_discovery SET next_attempt_at=-1').run());
    sqlite.prepare("UPDATE cms_publishing_discovery SET attempts=100,next_attempt_at=9999999999999,last_error='publishing_discovery_unavailable' WHERE language='ar'").run();
    assert.equal(sqlite.prepare("SELECT attempts FROM cms_publishing_discovery WHERE language='ar'").get().attempts, 100, 'Backoff and retry counters have no artificial small upper bound');
  } finally { sqlite.close(); }
});

test('discovery retains the two existing account cron slots and its independent enable flag', () => {
  const file = path.join(repository, 'deployment/cms/wrangler.jsonc');
  const config = ts.parseConfigFileTextToJson(file, readFileSync(file, 'utf8')).config;
  assert.deepEqual(config.triggers.crons, ['* * * * *', '*/15 * * * *']);
  assert.equal(config.vars.CMS_SEARCH_DISCOVERY_ENABLED, 'true');
  assert.equal(config.vars.CMS_PUBLISHING_ENABLED, 'true'); assert.equal(config.vars.CMS_EXPIRY_ENABLED, 'true');
});

test('content discovery migration adds exactly two receipt rows and preserves existing News announcements', () => {
  const sqlite = new DatabaseSync(':memory:');
  try {
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0017_publication_discovery.sql', import.meta.url), 'utf8'));
    sqlite.prepare("UPDATE cms_publishing_discovery SET notified_hash='accepted-news-hash',last_notified_at=1234").run();
    const before = sqlite.prepare('SELECT * FROM cms_publishing_discovery ORDER BY language').all();
    sqlite.exec(readFileSync(new URL('../../../deployment/cms/migrations/0020_content_discovery.sql', import.meta.url), 'utf8'));
    assert.deepEqual(sqlite.prepare('SELECT * FROM cms_publishing_discovery ORDER BY language').all(), before);
    const actual = sqlite.prepare('PRAGMA table_info(cms_content_discovery)').all().map(row => row.name);
    assert.deepEqual(new Set(actual), new Set(PUBLISHING_COLUMNS.cms_content_discovery));
    assert.deepEqual(sqlite.prepare('SELECT * FROM cms_content_discovery ORDER BY language').all().map(row => ({ ...row })), ['ar', 'en'].map(language => ({
      language, notified_hash: null, lease_token: null, lease_until: null, attempts: 0, next_attempt_at: 0, last_notified_at: null, last_error: null,
    })));
    assert.throws(() => sqlite.prepare("INSERT INTO cms_content_discovery(language) VALUES('fr')").run());
    assert.throws(() => sqlite.prepare('UPDATE cms_content_discovery SET attempts=-1').run());
    assert.throws(() => sqlite.prepare('UPDATE cms_content_discovery SET next_attempt_at=-1').run());
  } finally { sqlite.close(); }
});
