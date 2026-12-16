import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { loadConfigFromFile } from 'vite';

const root = fileURLToPath(new globalThis.URL('../../../', import.meta.url));
async function configuration(overrides = {}) {
  const directory = mkdtempSync(path.join(tmpdir(), 'rayan-news-vue-'));
  const previousDirectory = process.cwd();
  const previous = Object.fromEntries(Object.keys(overrides).map(key => [key, process.env[key]]));
  try {
    for (const [key, value] of Object.entries(overrides)) process.env[key] = value;
    process.chdir(directory);
    return (await loadConfigFromFile({ command: 'serve', mode: 'development' }, path.join(root, 'config/vite.config.ts'), directory)).config;
  } finally {
    process.chdir(previousDirectory);
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(directory, { recursive: true, force: true });
  }
}
const matches = (key, url) => key.startsWith('^') ? new RegExp(key).test(url) : url.startsWith(key);

test('News archive and article documents use the Vue dev app instead of a remote HTML proxy', async () => {
  const config = await configuration();
  for (const url of ['/news', '/news/', '/news/?lang=en', '/news/station-story/', '/news/station-story/?lang=en', '/en/news/']) {
    assert.equal(Object.keys(config.server.proxy).some(key => matches(key, url)), false, url);
  }
  assert.equal(config.server.proxy['/news'], undefined);
  assert.equal(config.appType || 'spa', 'spa');
});

test('only News RSS and sitemap XML use the public News proxy, preserving query strings', async () => {
  const config = await configuration();
  const keys = Object.keys(config.server.proxy).filter(key => key.startsWith('^/news/'));
  assert.equal(keys.length, 1);
  for (const url of ['/news/rss.xml', '/news/rss.xml?lang=en', '/news/sitemap.xml', '/news/sitemap-2.xml', '/news/sitemap-100.xml?lang=en']) {
    assert.equal(matches(keys[0], url), true, url);
  }
  for (const url of ['/news/rss.xml/extra', '/news/rssXxml', '/news/sitemap-0.xml', '/news/sitemap.xml/extra']) {
    assert.equal(matches(keys[0], url), false, url);
  }
  assert.equal(config.server.proxy[keys[0]].target, 'https://rayanfm.net');
  assert.equal(config.server.proxy[keys[0]].headers.Origin, 'https://rayanfm.net');
});

test('Vue News JSON reads use the CMS target while XML can use the configured News target', async () => {
  const config = await configuration({ CMS_DEV_API_TARGET: 'http://127.0.0.1:8789', NEWS_DEV_API_TARGET: 'http://127.0.0.1:8790' });
  assert.equal(config.server.proxy['/api/news'].target, 'http://127.0.0.1:8789');
  assert.equal(config.server.proxy['/api/news'].headers.Origin, 'https://rayanfm.net');
  const xml = Object.entries(config.server.proxy).find(([key]) => key.startsWith('^/news/'))[1];
  assert.equal(xml.target, 'http://127.0.0.1:8790');
  assert.equal(xml.selfHandleResponse, undefined, 'XML is never treated as HTML or rewritten');
});
