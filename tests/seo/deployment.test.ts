import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import path from 'node:path';
import { checkSeoDeployment } from '../../scripts/seo/check-deployment';
import { SITE_URL, activePrograms, legacyPageAliases } from '../../src/seo/site';

function builtSite(change?: (pathname: string, html: string) => { body?: string; headers?: Record<string, string>; status?: number }) {
  const fetcher: typeof fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);
    const pathname = decodeURIComponent(url.pathname);
    let body = '';
    let status = 200;
    let headers: Record<string, string> = {};
    try {
      const filename = path.join('dist', pathname, pathname.endsWith('/') ? 'index.html' : '');
      if ((await stat(filename)).isDirectory()) {
        status = 301;
        headers.Location = SITE_URL + url.pathname + '/';
      } else {
        body = await readFile(filename, 'utf8');
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      status = 404;
      body = await readFile(path.join('dist', '404.html'), 'utf8');
    }
    const changed = change?.(pathname, body);
    status = changed?.status ?? status;
    headers = { ...headers, ...changed?.headers };
    if ([301, 302, 303, 307, 308].includes(status) && init?.redirect === 'error') throw new TypeError('Unexpected HTTP redirect');
    return new Response(changed?.body ?? body, { status, headers });
  };
  return fetcher;
}

test('public deployment smoke check accepts the complete generated site', async () => {
  const result = await checkSeoDeployment(builtSite());
  assert.equal(result.pagesChecked, result.expectedPages);
  assert.equal(result.aliasesChecked, activePrograms.length * 2 + legacyPageAliases.length);
  assert.equal(result.aliasesChecked, result.expectedAliases);
  assert.equal(result.redirectsChecked, 2);
  assert.equal(result.missingPagesChecked, 2);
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

test('public deployment check catches an incorrect canonical on a discovered numeric alias', async () => {
  const result = await checkSeoDeployment(builtSite((pathname, html) => pathname === '/programs/10/'
    ? { body: html.replace(/(<link[^>]*rel="canonical"[^>]*href=")[^"]+/, '$1https://rayanfm.net/programs/10/') }
    : {}));
  assert.equal(result.pagesChecked, result.expectedPages);
  assert.equal(result.aliasesChecked, result.expectedAliases - 1);
  assert.deepEqual(result.failures, ['/programs/10/: Incorrect alias canonical URL']);
});

test('public deployment check rejects noindex on legacy aliases in HTML and hosting headers', async () => {
  const legacyPath = legacyPageAliases[0].path;
  const result = await checkSeoDeployment(builtSite((pathname, html) => {
    if (pathname === '/programs/4/') return { body: html.replace(/(<meta[^>]*name="robots"[^>]*content=")[^"]+/, '$1noindex, follow') };
    if (pathname === legacyPath) return { headers: { 'X-Robots-Tag': 'noindex' } };
    return {};
  }));
  assert.equal(result.aliasesChecked, result.expectedAliases - 2);
  assert.deepEqual(result.failures, [
    '/programs/4/: Alias forbids indexing',
    `${legacyPath}: The hosting X-Robots-Tag forbids indexing`,
  ]);
});

test('public deployment check catches soft 404s on genuinely missing pages', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/kcy2/' ? { status: 200 } : {}));
  assert.equal(result.missingPagesChecked, 1);
  assert.deepEqual(result.failures, ['/kcy2/: Expected HTTP 404, received 200']);
});

test('public deployment check rejects missing pages that redirect through HTML or JavaScript', async () => {
  const result = await checkSeoDeployment(builtSite((pathname, html) => {
    if (pathname === '/kcy2/') return { body: html.replace('</head>', '<meta http-equiv="refresh" content="0;url=/"></head>') };
    if (pathname === '/seo-check-missing-page/') return { body: html.replace('</body>', '<script>window.location.replace("/")</script></body>') };
    return {};
  }));
  assert.equal(result.missingPagesChecked, 0);
  assert.deepEqual(result.failures, [
    '/kcy2/: Missing page must not redirect with a meta refresh',
    '/seo-check-missing-page/: Missing page must not redirect with an inline script',
  ]);
});

test('public deployment check catches a historical URL redirecting to the wrong page', async () => {
  const result = await checkSeoDeployment(builtSite(pathname => pathname === '/about'
    ? { headers: { Location: SITE_URL + '/' } }
    : {}));
  assert.equal(result.redirectsChecked, 1);
  assert.deepEqual(result.failures, ['/about: Incorrect redirect destination']);
});
