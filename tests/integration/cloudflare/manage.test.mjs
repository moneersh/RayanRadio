import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { CLOUDFLARE_ACCOUNT_ID, loadServices, manage } from '../../../scripts/cloudflare/manage.mjs';

const repository = fileURLToPath(new URL('../../../', import.meta.url));
const services = () => loadServices({ env: {} });
const quiet = () => {};
const reply = results => JSON.stringify([{ success: true, results }]);
const mutation = args => args[0] === 'deploy' || args.slice(0, 3).join(' ') === 'd1 migrations apply';

function simulatedCloudflare(selected, { pending = {}, missingSecret, wrongDatabase, stalledMigrations = false } = {}) {
  const calls = [];
  const events = [];
  const applied = new Map(selected.map(service => [service.key, new Set(service.migrations.filter(name => !(pending[service.key] || []).includes(name)))]));
  const forArgs = args => {
    const configPath = args[args.indexOf('--config') + 1];
    const service = selected.find(item => item.configPath === configPath);
    assert.ok(service, `Unknown or missing service config: ${configPath}`);
    return service;
  };
  const run = async args => {
    calls.push([...args]);
    const service = forArgs(args);
    events.push({ type: args.slice(0, args[0] === 'd1' ? 3 : 1).join(' '), key: service.key });
    if (args[0] === 'd1' && args[1] === 'info') {
      return JSON.stringify({ uuid: service.database.database_id, name: wrongDatabase === service.key ? 'another-project' : service.database.database_name });
    }
    if (args[0] === 'secret' && args[1] === 'list') {
      return JSON.stringify(service.secrets.filter(name => name !== missingSecret).map(name => ({ name, type: 'secret_text' })));
    }
    if (args[0] === 'queues' && args[1] === 'info') return 'Existing queue';
    if (args[0] === 'd1' && args[1] === 'execute') {
      assert.ok(args.includes('--remote'), 'Production migration inspection must select remote D1');
      const sql = args[args.indexOf('--command') + 1];
      if (sql.includes('sqlite_master')) return reply([{ name: 'd1_migrations' }]);
      assert.match(sql, /SELECT\s+name\s+FROM\s+d1_migrations/i);
      return reply([...applied.get(service.key)].map(name => ({ name })));
    }
    if (args.slice(0, 3).join(' ') === 'd1 migrations apply') {
      assert.ok(args.includes('--remote'), 'Migration application must select remote D1');
      if (!stalledMigrations) applied.set(service.key, new Set(service.migrations));
      return 'Applied pending migrations';
    }
    if (args[0] === 'deploy') return 'Deployed existing Worker';
    throw new Error(`Unexpected operation: ${args.join(' ')}`);
  };
  const check = async service => {
    events.push({ type: 'readiness', key: service.key });
    return { origin: service.origin, checks: 5 };
  };
  return { run, check, calls, events };
}

function configurationFixture() {
  const rootDir = mkdtempSync(path.join(tmpdir(), 'rayan-cloudflare-config-'));
  for (const folder of ['cloudflare', 'youtube']) {
    const configFile = path.join('deployment', folder, 'wrangler.jsonc');
    const source = path.join(repository, configFile);
    const destination = path.join(rootDir, configFile);
    mkdirSync(path.dirname(destination), { recursive: true });
    copyFileSync(source, destination);
    const parsed = ts.parseConfigFileTextToJson(source, readFileSync(source, 'utf8')).config;
    const migrationDirectory = path.resolve(path.dirname(source), parsed.d1_databases[0].migrations_dir);
    for (const service of services().filter(item => path.resolve(item.configPath) === path.resolve(source))) {
      for (const name of service.migrations) {
        const target = path.join(path.dirname(destination), parsed.d1_databases[0].migrations_dir, name);
        mkdirSync(path.dirname(target), { recursive: true });
        copyFileSync(path.join(migrationDirectory, name), target);
      }
    }
    const entrypoint = path.resolve(path.dirname(destination), parsed.main);
    mkdirSync(path.dirname(entrypoint), { recursive: true });
    writeFileSync(entrypoint, 'export default {};\n');
  }
  return rootDir;
}

test('the release plan is pinned to the station account and rejects a conflicting account override', () => {
  assert.equal(CLOUDFLARE_ACCOUNT_ID, '935ae780b38a3e9c6483c67a47bd08da');
  const selected = services();
  assert.deepEqual(selected.map(service => service.key).sort(), ['contact', 'youtube']);
  for (const service of selected) {
    assert.equal(service.config.account_id, CLOUDFLARE_ACCOUNT_ID);
    assert.ok(service.migrations.length > 0);
  }
  assert.throws(() => loadServices({ env: { CLOUDFLARE_ACCOUNT_ID: 'another-account' } }), /account/i);
});

test('configuration drift cannot redirect release operations to a different Worker or database', () => {
  for (const change of [
    config => { config.account_id = 'another-account'; },
    config => { config.name = 'another-worker'; },
    config => { config.d1_databases[0].database_name = 'another-database'; },
    config => { config.d1_databases = []; },
    config => { config.d1_databases.push({ ...config.d1_databases[0], binding: 'UNREVIEWED_DB' }); },
    config => { config.queues.producers = []; },
    config => { config.queues.producers.push({ binding: 'UNREVIEWED_QUEUE', queue: 'unreviewed-queue' }); },
    config => { config.queues.consumers.push({ queue: 'unreviewed-queue' }); },
  ]) {
    const rootDir = configurationFixture();
    try {
      const filename = path.join(rootDir, 'deployment/cloudflare/wrangler.jsonc');
      const config = ts.parseConfigFileTextToJson(filename, readFileSync(filename, 'utf8')).config;
      change(config);
      writeFileSync(filename, JSON.stringify(config));
      assert.throws(() => loadServices({ rootDir, env: {} }));
    } finally {
      rmSync(rootDir, { recursive: true, force: true });
    }
  }
});

test('planning and public readiness checks never invoke Wrangler or mutate account resources', async () => {
  const selected = services();
  let checks = 0;
  const options = { services: selected, log: quiet, run: async () => assert.fail('Unexpected Wrangler operation'), check: async () => { checks++; } };
  await manage('plan', 'all', options);
  assert.equal(checks, 0);
  await manage('check', 'youtube', options);
  assert.equal(checks, 1);
});

test('unknown actions, targets, and inappropriate migration flags are rejected before remote access', async () => {
  const options = { services: services(), log: quiet, run: async () => assert.fail('Unexpected remote access') };
  for (const [action, target, extra] of [
    ['delete', 'all', {}],
    ['release', 'contact; echo unsafe', {}],
    ['status', 'all', { applyMigrations: true }],
  ]) await assert.rejects(() => manage(action, target, { ...options, ...extra }));
});

test('pending migrations in the second service prevent every deployment until explicitly selected', async () => {
  const selected = services();
  const youtube = selected.find(service => service.key === 'youtube');
  const cloudflare = simulatedCloudflare(selected, { pending: { youtube: [youtube.migrations.at(-1)] } });
  await assert.rejects(() => manage('release', 'all', { services: selected, ...cloudflare, log: quiet }), /migration/i);
  assert.equal(cloudflare.calls.filter(mutation).length, 0);
  assert.ok(cloudflare.events.some(event => event.key === 'contact'));
  assert.ok(cloudflare.events.some(event => event.key === 'youtube'));
});

test('an explicit schema release applies all pending migrations before deploying either Worker', async () => {
  const selected = services();
  const cloudflare = simulatedCloudflare(selected, { pending: Object.fromEntries(selected.map(service => [service.key, [service.migrations.at(-1)]])) });
  await manage('release', 'all', { services: selected, ...cloudflare, log: quiet, applyMigrations: true });
  const migrations = cloudflare.events.map((event, index) => event.type === 'd1 migrations apply' ? index : -1).filter(index => index >= 0);
  const deployments = cloudflare.events.map((event, index) => event.type === 'deploy' ? index : -1).filter(index => index >= 0);
  assert.equal(migrations.length, 2);
  assert.equal(deployments.length, 2);
  assert.ok(Math.max(...migrations) < Math.min(...deployments));
  assert.deepEqual(cloudflare.events.filter(event => event.type === 'readiness').map(event => event.key).sort(), ['contact', 'youtube']);
  assert.ok(cloudflare.calls.filter(mutation).every(args => args[0] === 'deploy' || args.includes('--remote')));
});

test('missing production secrets or mismatched remote database metadata fail before any mutation', async () => {
  for (const issue of [{ missingSecret: 'YOUTUBE_API_KEY' }, { wrongDatabase: 'youtube' }]) {
    const selected = services();
    const cloudflare = simulatedCloudflare(selected, issue);
    await assert.rejects(() => manage('release', 'all', { services: selected, ...cloudflare, log: quiet, applyMigrations: true }));
    assert.equal(cloudflare.calls.filter(mutation).length, 0);
  }
});

test('a successful migration command cannot bypass verification of the actual remote migration history', async () => {
  const selected = services();
  const contact = selected.find(service => service.key === 'contact');
  const cloudflare = simulatedCloudflare(selected, { pending: { contact: [contact.migrations.at(-1)] }, stalledMigrations: true });
  await assert.rejects(() => manage('release', 'contact', { services: selected, ...cloudflare, log: quiet, applyMigrations: true }), /migration/i);
  assert.equal(cloudflare.events.filter(event => event.type === 'd1 migrations apply').length, 1);
  assert.equal(cloudflare.events.filter(event => event.type === 'deploy').length, 0);
});

test('a service-specific release leaves the other Worker and database untouched', async () => {
  const selected = services();
  const cloudflare = simulatedCloudflare(selected);
  await manage('release', 'contact', { services: selected, ...cloudflare, log: quiet });
  assert.ok(cloudflare.events.length > 0);
  assert.ok(cloudflare.events.every(event => event.key === 'contact'));
  assert.equal(cloudflare.events.filter(event => event.type === 'deploy').length, 1);
  assert.equal(cloudflare.events.filter(event => event.type === 'readiness').length, 1);
});
