import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const workflow = readFileSync(new URL('../../../.github/workflows/deploy-backends.yml', import.meta.url), 'utf8');

function shellStep(name) {
  const lines = workflow.split('\n');
  const start = lines.indexOf(`      - name: ${name}`);
  assert.ok(start >= 0, `Missing workflow step: ${name}`);
  const next = lines.findIndex((line, index) => index > start && line.startsWith('      - name:'));
  const step = lines.slice(start, next < 0 ? undefined : next);
  const run = step.indexOf('        run: |');
  assert.ok(run >= 0, `Missing shell block: ${name}`);
  return step.slice(run + 1).filter(line => line.startsWith('          ')).map(line => line.slice(10)).join('\n');
}

function runShell(script, values = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rayan-release-workflow-'));
  const log = path.join(dir, 'calls.jsonl');
  try {
    for (const name of ['npm', 'node']) {
      const filename = path.join(dir, name);
      writeFileSync(filename, `#!${process.execPath}\nconst fs=require('node:fs');fs.appendFileSync(process.env.CALL_LOG,JSON.stringify({command:${JSON.stringify(name)},args:process.argv.slice(2)})+'\\n');\n`);
      chmodSync(filename, 0o700);
    }
    writeFileSync(log, '');
    const result = spawnSync('/bin/bash', ['-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}${path.delimiter}${process.env.PATH || ''}`,
        CALL_LOG: log,
        TARGET: 'all',
        APPLY_MIGRATIONS: 'false',
        CLOUDFLARE_API_TOKEN: 'workflow-test-only',
        ...values,
      },
    });
    return {
      ...result,
      calls: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('backend publication is manual and serialized independently of frontend releases', () => {
  assert.match(workflow, /^  workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^  (push|pull_request|pull_request_target|schedule):/m);
  assert.match(workflow, /group: cloudflare-backends\n  cancel-in-progress: false/);
  assert.match(workflow, /CLOUDFLARE_ACCOUNT_ID: 935ae780b38a3e9c6483c67a47bd08da/);
  assert.ok(workflow.indexOf('- name: Test and build selected backends') < workflow.indexOf('- name: Deploy selected backends'));
  assert.ok(workflow.indexOf('- name: Show release plan') < workflow.indexOf('- name: Deploy selected backends'));
});

test('untrusted target or migration inputs fail before any command can execute', () => {
  const validate = shellStep('Validate release inputs');
  for (const values of [
    { TARGET: 'contact; node injected' },
    { TARGET: '$(node injected)' },
    { TARGET: '../youtube' },
    { TARGET: '' },
    { APPLY_MIGRATIONS: 'true; node injected' },
    { APPLY_MIGRATIONS: '' },
  ]) {
    const result = runShell(validate, values);
    assert.equal(result.status, 1);
    assert.deepEqual(result.calls, []);
  }
});

test('missing deployment credentials fail without exposing token values or invoking remote commands', () => {
  const result = runShell(shellStep('Validate release inputs'), { CLOUDFLARE_API_TOKEN: '' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /CLOUDFLARE_API_TOKEN repository secret/);
  assert.deepEqual(result.calls, []);
  const valid = runShell(shellStep('Validate release inputs'));
  assert.equal(valid.status, 0);
  assert.ok(!`${valid.stdout}${valid.stderr}`.includes('workflow-test-only'));
});

for (const target of ['contact', 'youtube', 'all']) {
  test(`${target} release tests and dry-runs only its selected backends`, () => {
    const result = runShell(shellStep('Test and build selected backends'), { TARGET: target });
    assert.equal(result.status, 0);
    const selected = target === 'all' ? ['contact', 'youtube'] : [target];
    assert.deepEqual(result.calls, selected.flatMap(service => [
      { command: 'npm', args: ['run', `test:${service}`] },
      { command: 'npm', args: ['run', `test:${service}:ui`] },
      { command: 'npm', args: ['run', `${service}:worker:build`] },
    ]));
  });
}

test('remote release delegates migration inspection and deployment without implicitly enabling migrations', () => {
  const script = shellStep('Deploy selected backends');
  for (const target of ['contact', 'youtube', 'all']) {
    const result = runShell(script, { TARGET: target });
    assert.equal(result.status, 0);
    assert.deepEqual(result.calls, [{ command: 'node', args: ['--import', 'tsx', 'scripts/cloudflare/manage.mjs', 'release', target] }]);
    const migrate = runShell(script, { TARGET: target, APPLY_MIGRATIONS: 'true' });
    assert.equal(migrate.status, 0);
    assert.deepEqual(migrate.calls, [{ command: 'node', args: ['--import', 'tsx', 'scripts/cloudflare/manage.mjs', 'release', target, '--apply-migrations'] }]);
  }
});
