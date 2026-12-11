import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';
import ts from 'typescript';
import { CMS_RELEASE, PUBLISHING_COLUMNS, loadCmsRelease, releaseCms, verifyCmsRelease } from '../../../scripts/cms/release.mjs';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const quiet = () => {};
const reply = results => JSON.stringify([{ success: true, results }]);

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

function cloudflare({ pending = [], extraMigration, wrongDatabase, missingTable, missingColumn, invalidJson = false } = {}) {
  const calls = [], events = [], service = loadCmsRelease({ env: {} });
  const run = async args => {
    calls.push([...args]); events.push(args[0] === 'deploy' ? 'deploy' : 'read');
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
        return reply([...service.migrations.filter(name => !pending.includes(name)), ...(extraMigration ? [extraMigration] : [])].map(name => ({ name })));
      }
      const table = /^PRAGMA table_info\((cms_publishing_[a-z_]+)\)$/.exec(sql)?.[1];
      assert.ok(table && Object.hasOwn(PUBLISHING_COLUMNS, table), 'Only fixed schema metadata may be queried');
      return reply(table === missingTable ? [] : PUBLISHING_COLUMNS[table].filter(name => `${table}.${name}` !== missingColumn).map(name => ({ name })));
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
  assert.throws(() => loadCmsRelease({ env: { CLOUDFLARE_ACCOUNT_ID: 'unrelated-account' } }), /identity/);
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
  for (const options of [{ missingTable: 'cms_publishing_posts' }, { missingTable: 'cms_publishing_audit' }, { missingTable: 'cms_publishing_removals' }, { missingColumn: 'cms_publishing_posts.remove_at' }, { missingColumn: 'cms_publishing_deliveries.container_id' }]) {
    const f = cloudflare(options);
    await assert.rejects(releaseCms({ env: {}, run: f.run, build: f.build, log: quiet }), /publishing schema is incomplete/);
    assert.equal(f.calls.some(args => args[0] === 'deploy'), false);
  }
});

test('CMS assets build and all metadata reads precede the single CMS deployment', async () => {
  const f = cloudflare();
  const result = await releaseCms({ env: {}, run: f.run, build: f.build, log: quiet });
  assert.equal(result.schemaReady, true); assert.equal(result.worker, 'rayan-fm-cms');
  assert.deepEqual(f.events, ['build', ...Array(8).fill('read'), 'deploy']);
  assert.deepEqual(f.calls.at(-1), ['deploy', '--config', loadCmsRelease({ env: {} }).configPath]);
  assert.ok(f.calls.slice(0, -1).every(args => args[0] === 'd1' && args[2] === 'CMS_DB'));
  assert.equal(f.calls.some(args => ['secret', 'queues', 'kv', 'r2'].includes(args[0])), false);
});

test('standalone verification is read-only and uses schema metadata rather than publication values', async () => {
  const f = cloudflare();
  const result = await verifyCmsRelease({ env: {}, run: f.run });
  assert.equal(result.schemaReady, true); assert.equal(f.calls.length, 8);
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
    for (const [table, required] of Object.entries(PUBLISHING_COLUMNS)) {
      const actual = sqlite.prepare(`PRAGMA table_info(${table})`).all().map(row => row.name);
      assert.ok(required.every(name => actual.includes(name)));
    }
  } finally { sqlite.close(); }
  const pkg = JSON.parse(readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.scripts['cms:deploy'], 'node scripts/cms/release.mjs');
});
