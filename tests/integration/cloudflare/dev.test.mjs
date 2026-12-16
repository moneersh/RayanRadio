import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile } from 'vite';
import { parse } from 'dotenv';
import { createContactWorker } from '../../../server/contact/worker.mjs';
import { createYouTubeWorker } from '../../../server/youtube/worker.mjs';
import { createCmsWorker } from '../../../server/cms/worker.mjs';

const root = fileURLToPath(new globalThis.URL('../../../', import.meta.url));
const read = relative => readFileSync(path.join(root, relative), 'utf8');
const config = relative => JSON.parse(read(relative).replace(/^\s*\/\/.*$/gm, ''));

test('Vite defaults to public APIs with local radio widgets and supports explicit Workers', async () => {
  const originalDirectory = process.cwd();
  const originalTarget = process.env.CONTACT_DEV_API_TARGET;
  const originalStaffTarget = process.env.STAFF_DEV_API_TARGET;
  const originalCmsTarget = process.env.CMS_DEV_API_TARGET;
  const originalYoutubeTarget = process.env.YOUTUBE_DEV_API_TARGET;
  const temporaryDirectory = mkdtempSync(path.join(tmpdir(), 'rayan-local-config-'));
  // Resolve the config in an empty directory so this check never loads local .env files.
  process.chdir(temporaryDirectory);
  try {
    delete process.env.CONTACT_DEV_API_TARGET;
    delete process.env.STAFF_DEV_API_TARGET;
    delete process.env.CMS_DEV_API_TARGET;
    delete process.env.YOUTUBE_DEV_API_TARGET;
    const cms = config('deployment/cms/wrangler.jsonc');
    const load = () => loadConfigFromFile({ command: 'serve', mode: 'development' }, path.join(root, 'config/vite.config.ts'), temporaryDirectory);
    const workerConfig = (await load()).config;
    const proxy = workerConfig.server.proxy;
    const radioMiddlewareCount = loaded => {
      let count = 0;
      const plugin = loaded.plugins.find(item => item.name === 'rayan-radio-widget-dev');
      assert.equal(plugin.apply, 'serve');
      plugin.configureServer({ middlewares: { use() { count++; } } });
      return count;
    };
    assert.equal(radioMiddlewareCount(workerConfig), 1);
    assert.equal(proxy['/api'].target, 'https://rayan-fm-contact-api.rayanfm902.workers.dev');
    for (const route of ['/api/programs', '/api/videos']) {
      assert.equal(proxy[route].target, 'https://rayan-fm-youtube-api.rayanfm902.workers.dev');
    }
    for (const route of ['/api/staff', '/api/public/chairman-message', '/media']) {
      assert.equal(proxy[route].target, 'https://admin.rayanfm.net');
      assert.equal(proxy[route].changeOrigin, true);
      assert.equal(proxy[route].headers.Origin, 'https://admin.rayanfm.net');
    }
    assert.ok(Object.keys(proxy).indexOf('/api/staff') < Object.keys(proxy).indexOf('/api'), 'The staff feed must reach its Worker before the generic contact proxy');
    assert.ok(Object.keys(proxy).indexOf('/api/public/chairman-message') < Object.keys(proxy).indexOf('/api'), 'The published chairman message must reach the CMS before the generic contact proxy');

    process.env.CONTACT_DEV_API_TARGET = 'http://127.0.0.1:3001';
    const nodeConfig = (await load()).config;
    assert.equal(nodeConfig.server.proxy['/api'].target, process.env.CONTACT_DEV_API_TARGET);
    assert.equal(nodeConfig.server.proxy['/api/videos'].target, proxy['/api/videos'].target);
    assert.equal(nodeConfig.server.proxy['/api/staff'].target, proxy['/api/staff'].target);
    assert.equal(nodeConfig.server.proxy['/api/public/chairman-message'].target, proxy['/api/public/chairman-message'].target);

    process.env.STAFF_DEV_API_TARGET = `http://${cms.dev.ip}:${cms.dev.port}`;
    const localCmsConfig = (await load()).config;
    assert.equal(radioMiddlewareCount(localCmsConfig), 0);
    for (const route of ['/api/staff', '/api/public/chairman-message', '/media']) {
      assert.equal(localCmsConfig.server.proxy[route].target, process.env.STAFF_DEV_API_TARGET);
      assert.equal(localCmsConfig.server.proxy[route].headers.Origin, process.env.STAFF_DEV_API_TARGET);
    }
    delete process.env.STAFF_DEV_API_TARGET;
    process.env.CMS_DEV_API_TARGET = 'http://127.0.0.1:9876';
    const explicitCmsConfig = (await load()).config;
    assert.equal(radioMiddlewareCount(explicitCmsConfig), 0);
    assert.equal(explicitCmsConfig.server.proxy['/api/radio'].target, process.env.CMS_DEV_API_TARGET);
  } finally {
    process.chdir(originalDirectory);
    if (originalTarget === undefined) delete process.env.CONTACT_DEV_API_TARGET;
    else process.env.CONTACT_DEV_API_TARGET = originalTarget;
    if (originalStaffTarget === undefined) delete process.env.STAFF_DEV_API_TARGET;
    else process.env.STAFF_DEV_API_TARGET = originalStaffTarget;
    if (originalCmsTarget === undefined) delete process.env.CMS_DEV_API_TARGET;
    else process.env.CMS_DEV_API_TARGET = originalCmsTarget;
    if (originalYoutubeTarget === undefined) delete process.env.YOUTUBE_DEV_API_TARGET;
    else process.env.YOUTUBE_DEV_API_TARGET = originalYoutubeTarget;
    rmSync(temporaryDirectory, { recursive: true, force: true });
  }
});

test('local examples allow browser preflights while production Workers continue rejecting local origins', async () => {
  const services = [
    { directory: 'cloudflare', create: createContactWorker, route: '/api/contact', method: 'POST' },
    { directory: 'youtube', create: createYouTubeWorker, route: '/api/programs', method: 'GET' },
    { directory: 'cms', create: createCmsWorker, route: '/api/staff', method: 'GET' },
    { directory: 'cms', create: createCmsWorker, route: '/api/public/chairman-message', method: 'GET' },
  ];
  for (const { directory, create, route, method } of services) {
    const local = parse(read(`deployment/${directory}/.dev.vars.example`));
    const production = config(`deployment/${directory}/wrangler.jsonc`).vars;
    const worker = create();
    for (const origin of ['http://localhost:3000', 'http://127.0.0.1:3000', 'http://localhost:4173', 'http://127.0.0.1:4173']) {
      const request = () => new globalThis.Request(`http://127.0.0.1${route}`, {
        method: 'OPTIONS',
        headers: { Origin: origin, 'Access-Control-Request-Method': method },
      });
      const accepted = await worker.fetch(request(), local);
      assert.equal(accepted.status, 204, `${directory}: local origin ${origin}`);
      assert.equal(accepted.headers.get('Access-Control-Allow-Origin'), origin);
      const rejected = await worker.fetch(request(), production);
      assert.equal(rejected.status, 403, `${directory}: production rejects ${origin}`);
      assert.equal(rejected.headers.get('Access-Control-Allow-Origin'), null);
    }
  }
});
