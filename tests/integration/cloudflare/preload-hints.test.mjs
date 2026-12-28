import assert from 'node:assert/strict';
import { mkdtemp, mkdir, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import test from 'node:test';
import { build, loadConfigFromFile } from 'vite';

const root = fileURLToPath(new globalThis.URL('../../../', import.meta.url));

test('lazy routes preload their requested module and CSS while shared scripts load through normal imports', async t => {
  const directory = await realpath(await mkdtemp(path.join(tmpdir(), 'rayan-preload-hints-')));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const previousDirectory = process.cwd();
  let configuration;
  try {
    // The fixture loads the actual build policy without consulting local .env files.
    process.chdir(directory);
    configuration = (await loadConfigFromFile({ command: 'build', mode: 'production' },
      path.join(root, 'config/vite.config.ts'), directory)).config;
  } finally {
    process.chdir(previousDirectory);
  }
  assert.equal(typeof configuration.build.modulePreload.resolveDependencies, 'function');
  const sources = {
    'package.json': JSON.stringify({ type: 'module' }),
    'index.html': '<!doctype html><html><head></head><body><script type="module" src="/entry.js"></script></body></html>',
    'entry.js': `import { station } from './entry-shared.js';
      globalThis.fixtureStation = station;
      globalThis.openLive = () => import('./live.js');
      globalThis.openPrograms = () => import('./programs.js');`,
    'entry-shared.js': 'export const station = "Rayan FM";',
    'route-shared.js': 'export const label = value => value.toUpperCase();',
    'live.js': `import { label } from './route-shared.js'; import './live.css';
      export const title = label('live');`,
    'programs.js': `import { label } from './route-shared.js'; import './programs.css';
      export const title = label('programs');`,
    'live.css': '.live-fixture { color: #25397c; }',
    'programs.css': '.programs-fixture { color: #f57e20; }',
  };
  await Promise.all(Object.entries(sources).map(([file, source]) => writeFile(path.join(directory, file), source)));
  const result = await build({
    configFile: false, root: directory, publicDir: false, logLevel: 'silent',
    build: {
      write: false, minify: false, cssCodeSplit: true,
      modulePreload: configuration.build.modulePreload,
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (id.endsWith('/entry-shared.js')) return 'entry-shared';
            if (id.endsWith('/route-shared.js')) return 'route-shared';
          },
        },
      },
    },
  });
  const output = result.output;
  const entry = output.find(file => file.type === 'chunk' && file.isEntry);
  const shared = output.find(file => file.type === 'chunk' && file.name === 'route-shared');
  const entryShared = output.find(file => file.type === 'chunk' && file.name === 'entry-shared');
  const html = output.find(file => file.fileName === 'index.html').source;
  assert.ok(entry && shared && entryShared);
  assert.match(html, new RegExp(`<link[^>]+rel="modulepreload"[^>]+href="/${entryShared.fileName}"`),
    'Initial entry dependencies keep their module-preload hints');

  const hints = [...entry.code.matchAll(/__vitePreload\(\(\) => import\((['"])([^'"\n]+)\1\),\s*(?:true\s*\?\s*)?(\[[^\]\n]*\])/g)]
    .map(([, , request, dependencies]) => ({ request, dependencies: JSON.parse(dependencies).map(file => file.replace(/^\//, '')) }));
  assert.equal(hints.length, 2, 'Both fixture routes retain lazy loading');
  const outputDirectory = path.join(directory, 'dist');
  for (const file of output) {
    const destination = path.join(outputDirectory, file.fileName);
    await mkdir(path.dirname(destination), { recursive: true });
    await writeFile(destination, file.type === 'chunk' ? file.code : file.source);
  }
  for (const hint of hints) {
    const routeFile = path.posix.join(path.posix.dirname(entry.fileName), hint.request);
    const route = output.find(file => file.type === 'chunk' && file.fileName === routeFile);
    assert.ok(route);
    assert.deepEqual(hint.dependencies.filter(file => file.endsWith('.js')), [routeFile],
      'Only the requested route module is explicitly preloaded');
    assert.ok(hint.dependencies.some(file => file.endsWith('.css')), 'Route styles still load before the route renders');
    assert.ok(!hint.dependencies.includes(shared.fileName), 'Transitive JS dependencies receive no speculative hint');
    assert.ok(route.imports.includes(shared.fileName), 'The route keeps its normal shared-module import');
    const loaded = await import(pathToFileURL(path.join(outputDirectory, routeFile)).href);
    assert.equal(loaded.title, route.name === 'live' ? 'LIVE' : 'PROGRAMS');
  }
});
