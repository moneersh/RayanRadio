import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import process from 'node:process';
import { URL } from 'node:url';

const workflow = readFileSync(new URL('../../../.github/workflows/deploy-backends.yml', import.meta.url), 'utf8');
const frontendWorkflow = readFileSync(new URL('../../../.github/workflows/deploy.yml', import.meta.url), 'utf8');

function workflowStep(name, source = workflow) {
  const lines = source.split('\n');
  const start = lines.indexOf(`      - name: ${name}`);
  assert.ok(start >= 0, `Missing workflow step: ${name}`);
  const next = lines.findIndex((line, index) => index > start && line.startsWith('      - name:'));
  return lines.slice(start, next < 0 ? undefined : next);
}

function shellStep(name, source = workflow) {
  const step = workflowStep(name, source);
  const inline = step.find(line => line.startsWith('        run: ') && line !== '        run: |');
  if (inline) return inline.slice('        run: '.length);
  const run = step.indexOf('        run: |');
  assert.ok(run >= 0, `Missing shell block: ${name}`);
  return step.slice(run + 1).filter(line => line.startsWith('          ')).map(line => line.slice(10)).join('\n');
}

function runShell(script, values = {}) {
  const dir = mkdtempSync(path.join(tmpdir(), 'rayan-release-workflow-'));
  const log = path.join(dir, 'calls.jsonl');
  const output = path.join(dir, 'outputs.txt');
  try {
    for (const name of ['npm', 'node']) {
      const filename = path.join(dir, name);
      writeFileSync(filename, `#!${process.execPath}\nconst fs=require('node:fs');fs.appendFileSync(process.env.CALL_LOG,JSON.stringify({command:${JSON.stringify(name)},args:process.argv.slice(2)})+'\\n');if(${JSON.stringify(name)}==='npm'&&process.argv[2]==='run'&&process.argv[3]===process.env.RAYAN_FAIL_NPM_SCRIPT)process.exit(1);\n`);
      chmodSync(filename, 0o700);
    }
    writeFileSync(log, '');
    writeFileSync(output, '');
    const result = spawnSync('/bin/bash', ['-c', script], {
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${dir}${path.delimiter}${process.env.PATH || ''}`,
        CALL_LOG: log,
        GITHUB_OUTPUT: output,
        RAYAN_FAIL_NPM_SCRIPT: '',
        TARGET: 'all',
        APPLY_MIGRATIONS: 'false',
        CLOUDFLARE_API_TOKEN: 'workflow-test-only',
        ...values,
      },
    });
    return {
      ...result,
      outputs: readFileSync(output, 'utf8'),
      calls: readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map(line => JSON.parse(line)),
    };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

test('backend publication is manual and serialized independently of frontend releases', () => {
  assert.match(workflow, /^ {2}workflow_dispatch:/m);
  assert.doesNotMatch(workflow, /^ {2}(push|pull_request|pull_request_target|schedule):/m);
  assert.match(workflow, /group: cloudflare-backends\n {2}cancel-in-progress: false/);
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

test('frontend releases use the guarded CMS deployment and require full metadata before building Pages', () => {
  const ordered = [
    '- name: Check CMS deployment credentials',
    '- name: 🔍 Type check',
    '- name: Check code style',
    '- name: Verify frontend',
    '- name: Verify staff CMS',
    '- name: Verify contact workflow',
    '- name: Verify deployed contact backend',
    '- name: Verify YouTube catalog workflow',
    '- name: Verify deployed YouTube catalog',
    '- name: Verify ShoutStream audio and links',
    '- name: Verify station metadata release checks',
    '- name: Deploy station CMS API',
    '- name: Verify deployed station metadata',
    '- name: 🏗️ Build application for GitHub Pages',
    '- name: 📤 Upload to GitHub Pages',
    '- name: 🚀 Deploy to GitHub Pages',
  ].map(name => {
    const index = frontendWorkflow.indexOf(name);
    assert.ok(index >= 0, `Missing frontend release step: ${name}`);
    return index;
  });
  assert.deepEqual(ordered, [...ordered].sort((a, b) => a - b));
  assert.match(frontendWorkflow, /group: "pages"\n {2}cancel-in-progress: false/);
  assert.match(frontendWorkflow, /CLOUDFLARE_ACCOUNT_ID: 935ae780b38a3e9c6483c67a47bd08da/);
  assert.equal(shellStep('Verify station metadata release checks', frontendWorkflow), 'npm run test:radio-metadata-check');
  assert.equal(shellStep('Verify deployed station metadata', frontendWorkflow), 'npm run radio:metadata:check');
  assert.ok(workflowStep('Verify deployed station metadata', frontendWorkflow)
    .includes('          RADIO_METADATA_CHECK_ORIGIN: ${{ env.PRERENDER_CMS_ORIGIN }}'));
  assert.match(frontendWorkflow, /PRERENDER_CMS_ORIGIN: "https:\/\/rayan-fm-public-content\.rayanfm902\.workers\.dev"/);
  assert.ok(workflowStep('Deploy station CMS API', frontendWorkflow).includes("        if: steps.cms-credentials.outputs.available == 'true'"));
  assert.equal(workflowStep('Verify deployed station metadata', frontendWorkflow).some(line => line.trimStart().startsWith('if:')), false);

  const release = runShell(shellStep('Deploy station CMS API', frontendWorkflow));
  assert.equal(release.status, 0);
  assert.deepEqual(release.calls, [{ command: 'npm', args: ['run', 'cms:deploy', '--', '--apply-reviewed-migrations'] }]);
  assert.doesNotMatch(frontendWorkflow, /d1 migrations apply|--apply-migrations/);
  assert.equal((frontendWorkflow.match(/--apply-reviewed-migrations/g) || []).length, 1);
});

test('the metadata transport is configured only for the mandatory check and cannot weaken browser configuration', () => {
  const configuredSteps = frontendWorkflow.split(/(?= {6}- name: )/)
    .filter(step => step.includes('RADIO_METADATA_CHECK_ORIGIN:'));
  assert.equal(configuredSteps.length, 1);
  assert.ok(configuredSteps[0].startsWith('      - name: Verify deployed station metadata\n'));
  assert.equal(workflowStep('Verify deployed station metadata', frontendWorkflow).some(line => line.trimStart().startsWith('if:')), false);
  assert.doesNotMatch(frontendWorkflow, /VITE_RADIO_(?:JSON_URL|API_BASE_URL):/);
  assert.doesNotMatch(shellStep('Verify deployed station metadata', frontendWorkflow), /continue-on-error|\|\|\s*true/);
});

test('frontend CMS credential selection does not expose tokens or require a new credential for an existing backend', () => {
  const check = shellStep('Check CMS deployment credentials', frontendWorkflow);
  const missing = runShell(check, { CLOUDFLARE_API_TOKEN: '' });
  assert.equal(missing.status, 0);
  assert.equal(missing.outputs, 'available=false\n');
  assert.match(missing.stdout, /using the existing deployed CMS.*full metadata check remains mandatory/);
  assert.deepEqual(missing.calls, []);
  const ready = runShell(check);
  assert.equal(ready.status, 0);
  assert.equal(ready.outputs, 'available=true\n');
  assert.deepEqual(ready.calls, []);
  assert.ok(!`${ready.stdout}${ready.stderr}`.includes('workflow-test-only'));
  assert.equal((frontendWorkflow.match(/CLOUDFLARE_API_TOKEN: \$\{\{ secrets\.CLOUDFLARE_API_TOKEN \}\}/g) || []).length, 2);
});

test('missing CMS credentials cannot bypass a failed full metadata check or build Pages', () => {
  const check = shellStep('Check CMS deployment credentials', frontendWorkflow);
  const release = shellStep('Deploy station CMS API', frontendWorkflow);
  const verify = shellStep('Verify deployed station metadata', frontendWorkflow);
  const build = shellStep('🏗️ Build application for GitHub Pages', frontendWorkflow);
  const pipeline = `set -euo pipefail\n${check}\nif grep -qx 'available=true' "$GITHUB_OUTPUT"; then\n${release}\nfi\n${verify}\n${build}`;
  const blocked = runShell(pipeline, { CLOUDFLARE_API_TOKEN: '', RAYAN_FAIL_NPM_SCRIPT: 'radio:metadata:check' });
  assert.equal(blocked.status, 1);
  assert.deepEqual(blocked.calls, [{ command: 'npm', args: ['run', 'radio:metadata:check'] }]);
  const ready = runShell(pipeline, { CLOUDFLARE_API_TOKEN: '' });
  assert.equal(ready.status, 0);
  assert.deepEqual(ready.calls, [
    { command: 'npm', args: ['run', 'radio:metadata:check'] },
    { command: 'npm', args: ['run', 'build:static'] },
  ]);
});
