import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { checkSeoDeployment } from '../../scripts/seo/check-deployment';

function builtSite(change?: (pathname: string, html: string) => { body?: string; headers?: Record<string, string> }) {
  const fetcher: typeof fetch = async input => {
    const pathname = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url).pathname;
    const body = await readFile(path.join('dist', pathname, pathname.endsWith('/') ? 'index.html' : ''), 'utf8');
    const changed = change?.(pathname, body);
    return new Response(changed?.body ?? body, { headers: changed?.headers });
  };
  return fetcher;
}

test('public deployment smoke check accepts the complete generated site', async () => {
  const result = await checkSeoDeployment(builtSite());
  assert.equal(result.pagesChecked, result.expectedPages);
  assert.deepEqual(result.failures, []);
});

test('public deployment check identifies a wrong canonical on one localized page', async () => {
  const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === '/en/about/'
    ? { body: html.replace(/(<link[^>]*rel="canonical"[^>]*href=")[^"]+/, '$1https://wrong.example/') }
    : {}));
  assert.equal(result.pagesChecked, result.expectedPages - 1);
  assert.deepEqual(result.failures, ['/en/about/: Incorrect canonical URL']);
});

test('public deployment check catches a hosting noindex header even with valid page metadata', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/contact/'
    ? { headers: { 'X-Robots-Tag': 'noindex' } }
    : {}));
  assert.equal(result.pagesChecked, result.expectedPages - 1);
  assert.deepEqual(result.failures, ['/contact/: The hosting X-Robots-Tag forbids indexing']);
});
