#!/usr/bin/env node
import { execFile } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import ts from 'typescript';

export const CLOUDFLARE_ACCOUNT_ID = '935ae780b38a3e9c6483c67a47bd08da';
const root = fileURLToPath(new URL('../../', import.meta.url));
const execute = promisify(execFile);
const definitions = [
  {
    key: 'contact', configPath: 'deployment/cloudflare/wrangler.jsonc',
    name: 'rayan-fm-contact-api', databaseName: 'rayan-fm-contact', binding: 'CONTACT_DB',
    queue: 'rayan-fm-contact-work', queueBinding: 'CONTACT_QUEUE',
    origin: 'https://rayan-fm-contact-api.rayanfm902.workers.dev',
    secrets: ['GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'GOOGLE_REFRESH_TOKEN', 'CONTACT_CHALLENGE_SECRET'],
  },
  {
    key: 'youtube', configPath: 'deployment/youtube/wrangler.jsonc',
    name: 'rayan-fm-youtube-api', databaseName: 'rayan-fm-youtube', binding: 'YOUTUBE_DB',
    queue: 'rayan-fm-youtube-sync', queueBinding: 'YOUTUBE_SYNC_QUEUE',
    origin: 'https://rayan-fm-youtube-api.rayanfm902.workers.dev',
    secrets: ['YOUTUBE_API_KEY'],
  },
];

/** Read checked-in configuration only; private development files are never opened. */
export function loadServices({ rootDir = root, env = process.env } = {}) {
  if (env.CLOUDFLARE_ACCOUNT_ID && env.CLOUDFLARE_ACCOUNT_ID !== CLOUDFLARE_ACCOUNT_ID) {
    throw new Error('CLOUDFLARE_ACCOUNT_ID does not match the station account.');
  }
  return definitions.map(definition => {
    const configPath = path.resolve(rootDir, definition.configPath);
    const parsed = ts.parseConfigFileTextToJson(configPath, readFileSync(configPath, 'utf8'));
    if (parsed.error) throw new Error(`Invalid JSONC: ${definition.configPath}`);
    const config = parsed.config;
    if (config.account_id !== CLOUDFLARE_ACCOUNT_ID || config.name !== definition.name) {
      throw new Error(`Unexpected Cloudflare account or Worker for ${definition.key}.`);
    }
    const database = config.d1_databases?.find(item => item.binding === definition.binding);
    if (config.d1_databases?.length !== 1 || !database || database.database_name !== definition.databaseName
      || !/^[a-f0-9-]{36}$/i.test(database.database_id || '')) {
      throw new Error(`Unexpected D1 configuration for ${definition.key}.`);
    }
    const producer = config.queues?.producers?.find(item => item.binding === definition.queueBinding);
    if (config.queues?.producers?.length !== 1 || config.queues?.consumers?.length !== 1
      || producer?.queue !== definition.queue
      || !config.queues?.consumers?.some(item => item.queue === definition.queue)) {
      throw new Error(`Missing queue producer/consumer for ${definition.key}.`);
    }
    if (!config.compatibility_flags?.includes('nodejs_compat')
      || !config.triggers?.crons?.includes('* * * * *')) {
      throw new Error(`Missing Worker compatibility or recovery cron for ${definition.key}.`);
    }
    const migrationDir = path.resolve(path.dirname(configPath), database.migrations_dir || 'migrations');
    const migrations = readdirSync(migrationDir).filter(name => name.endsWith('.sql')).sort();
    if (!migrations.length || migrations.some(name => !/^\d{4}_[a-z0-9_]+\.sql$/.test(name))) {
      throw new Error(`Missing or invalid migration files for ${definition.key}.`);
    }
    return { ...definition, configPath, config, database, migrations };
  });
}

async function runWrangler(args) {
  try {
    const result = await execute(process.execPath, [path.join(root, 'node_modules/wrangler/bin/wrangler.js'), ...args], {
      cwd: root, timeout: 300000, maxBuffer: 2 * 1024 * 1024,
      env: { ...process.env, CI: 'true', WRANGLER_SEND_METRICS: 'false' },
    });
    return result.stdout;
  } catch {
    // Keep tokens, credentials, and any unexpected provider response out of logs.
    throw new Error(`Wrangler ${args.slice(0, 2).join(' ')} failed. Check Cloudflare authentication, permissions, and resource configuration.`);
  }
}

function json(output, label) {
  try { return JSON.parse(output); }
  catch { throw new Error(`Cloudflare returned invalid JSON for ${label}.`); }
}

async function query(service, sql, run) {
  const response = json(await run(['d1', 'execute', service.database.binding, '--remote', '--command', sql, '--json', '--config', service.configPath]), `${service.key} migrations`);
  if (!Array.isArray(response) || response.length !== 1 || response[0].success !== true || !Array.isArray(response[0].results)) {
    throw new Error(`Cannot verify migration state for ${service.key}.`);
  }
  return response[0].results;
}

async function pendingMigrations(service, run) {
  const tables = await query(service, "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'd1_migrations'", run);
  const applied = tables.length ? await query(service, 'SELECT name FROM d1_migrations ORDER BY id', run) : [];
  if (applied.some(row => typeof row.name !== 'string')) throw new Error(`Invalid migration history for ${service.key}.`);
  const known = new Set(service.migrations);
  if (applied.some(row => !known.has(row.name))) {
    throw new Error(`Production ${service.key} has migrations absent from this checkout. Update the branch before releasing.`);
  }
  const names = new Set(applied.map(row => row.name));
  return service.migrations.filter(name => !names.has(name));
}

async function inspect(service, run) {
  const info = json(await run(['d1', 'info', service.database.binding, '--json', '--config', service.configPath]), `${service.key} database`);
  if (info.uuid !== service.database.database_id || info.name !== service.database.database_name) {
    throw new Error(`Production D1 identity does not match ${service.key} configuration.`);
  }
  const secrets = json(await run(['secret', 'list', '--config', service.configPath]), `${service.key} secret names`);
  if (!Array.isArray(secrets) || service.secrets.some(name => !secrets.some(secret => secret.name === name && secret.type === 'secret_text'))) {
    throw new Error(`Required production Worker secrets are missing for ${service.key}. Values were not read.`);
  }
  await run(['queues', 'info', service.queue, '--config', service.configPath]);
  const pending = await pendingMigrations(service, run);
  return { service: service.key, worker: service.name, database: info.name, databaseId: info.uuid, queue: service.queue, requiredSecretsPresent: true, pendingMigrations: pending };
}

async function checkReadiness(service) {
  if (service.key === 'contact') {
    const { verifyContactDeployment } = await import('../contact/check-deployment.mjs');
    return verifyContactDeployment(service.origin);
  }
  const { verifyYouTubeDeployment } = await import('../youtube/check-deployment.mjs');
  return verifyYouTubeDeployment(service.origin);
}

/** No mutations occur until every selected service passes the release preflight. */
export async function manage(action, target = 'all', {
  applyMigrations = false, services, run = runWrangler, check = checkReadiness, log = console.log,
} = {}) {
  if (!['plan', 'check', 'status', 'release'].includes(action)) throw new Error('Choose plan, check, status, or release.');
  if (!['all', 'contact', 'youtube'].includes(target)) throw new Error('Choose all, contact, or youtube.');
  if (applyMigrations && action !== 'release') throw new Error('--apply-migrations is only valid with release.');
  const selected = (services || loadServices()).filter(service => target === 'all' || service.key === target);
  if (selected.length !== (target === 'all' ? 2 : 1)) throw new Error('Selected service configuration is incomplete.');
  if (action === 'plan') {
    const plan = selected.map(service => ({ service: service.key, account: service.config.account_id, worker: service.name, database: service.database.database_name, databaseId: service.database.database_id, queue: service.queue, secretNames: service.secrets, migrations: service.migrations, origin: service.origin }));
    log(JSON.stringify(plan, null, 2));
    return plan;
  }
  if (action === 'check') {
    const results = [];
    for (const service of selected) {
      const result = await check(service);
      log(`${service.key}: public readiness checks passed.`);
      results.push(result);
    }
    return results;
  }
  const states = [];
  for (const service of selected) {
    log(`Inspecting ${service.key} resources and migration history...`);
    states.push(await inspect(service, run));
  }
  if (action === 'status') { log(JSON.stringify(states, null, 2)); return states; }
  const pending = states.flatMap(state => state.pendingMigrations.map(name => `${state.service}/${name}`));
  if (pending.length && !applyMigrations) {
    throw new Error(`Pending migrations: ${pending.join(', ')}. Review them and rerun release with --apply-migrations.`);
  }
  for (const [index, service] of selected.entries()) {
    if (!states[index].pendingMigrations.length) continue;
    log(`Applying reviewed migrations for ${service.key}...`);
    await run(['d1', 'migrations', 'apply', service.database.binding, '--remote', '--config', service.configPath]);
    if ((await pendingMigrations(service, run)).length) throw new Error(`Migrations remain unapplied for ${service.key}; no Worker was deployed.`);
  }
  for (const service of selected) {
    log(`Deploying ${service.key} using its existing resources...`);
    await run(['deploy', '--config', service.configPath]);
    await check(service);
    log(`${service.key}: deployed and public readiness checks passed.`);
  }
  return states;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length === 0 || args.length === 1 && args[0] === '--help') {
    console.log('Usage: node --import tsx scripts/cloudflare/manage.mjs <plan|check|status|release> [all|contact|youtube] [--apply-migrations]\nplan is offline; status reads Cloudflare resource metadata; check uses public GET/OPTIONS readiness requests. Only release deploys Workers. No databases or queues are created.');
    return;
  }
  const [action, ...rest] = args;
  const applyMigrations = rest.includes('--apply-migrations');
  const targets = rest.filter(value => value !== '--apply-migrations');
  if (targets.length > 1 || rest.filter(value => value === '--apply-migrations').length > 1) throw new Error('Supply one target and at most one --apply-migrations flag.');
  await manage(action, targets[0] || 'all', { applyMigrations });
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main().catch(error => { console.error(`Cloudflare operation failed: ${error.message}`); process.exitCode = 1; });
}
