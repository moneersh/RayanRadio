import { test } from 'node:test';
import { URL } from 'node:url';
import assert from 'node:assert/strict';
import { legacyRedirectRules } from '../../../scripts/seo/legacy-redirect-rules.mjs';
import { CORE_INDEXABLE_PATHS } from '../../../shared/indexable-pages.mjs';

test('legacy language redirect rules cover every core page and preserve canonical URLs', () => {
  const rules = legacyRedirectRules();
  assert.equal(rules.length, 5);
  for (const locale of ['ar', 'en']) {
    for (const slash of ['slash', 'bare']) {
      const rule = rules.find(item => item.ref === `rayan_legacy_${locale}_${slash}`);
      assert.equal(rule.action, 'redirect');
      assert.equal(rule.action_parameters.from_value.status_code, 301);
      assert.equal(rule.action_parameters.from_value.preserve_query_string, false);
      assert.match(rule.expression, /http.request.method in \{"GET" "HEAD"\}/);
      assert.ok(rule.expression.includes(`http.request.uri.query eq "lang=${locale}"`));
      // Ensure the match is an exact allowlist, not a wildcard affecting feeds,
      // media, or the private admin application.
      const values = JSON.parse('[' + rule.expression.split('http.request.uri.path in {')[1].slice(0, -1).replaceAll('" "', '","') + ']');
      assert.deepEqual(values, CORE_INDEXABLE_PATHS.filter(path => slash === 'slash' || path !== '/').map(path => slash === 'slash' && path !== '/' ? path + '/' : path));
      const target = rule.action_parameters.from_value.target_url.expression;
      assert.equal(target, `concat("https://rayanfm.net${locale === 'en' ? '/en' : ''}", http.request.uri.path${slash === 'bare' ? ', "/"' : ''})`);
    }
  }
  const contact = rules.find(rule => rule.ref === 'rayan_legacy_ar_contact');
  assert.ok(contact.expression.includes(encodeURI('/اتصل-بنا/')));
  assert.equal(contact.action_parameters.from_value.target_url.value, 'https://rayanfm.net/contact/');
});

test('live audit requires direct redirects and indexable destinations in the right language', async () => {
  const { legacyRedirectCases, checkLegacyRedirects } = await import('../../../scripts/seo/legacy-redirect-rules.mjs');
  const cases = new Map(legacyRedirectCases().map(item => [new URL(item.source).href, item.target]));
  const fetcher = async input => {
    const url = new URL(input);
    const target = cases.get(url.href);
    if (target) return new globalThis.Response(null, { status: 301, headers: { Location: target } });
    return new globalThis.Response(`<html lang="${url.pathname.startsWith('/en/') ? 'en' : 'ar'}"><head><link rel="canonical" href="${url.href}"></head></html>`);
  };
  assert.deepEqual(await checkLegacyRedirects(fetcher), []);
  const failed = await checkLegacyRedirects(async input => {
    if (input === 'https://rayanfm.net/about?lang=ar') return new globalThis.Response(null, { status: 301, headers: { Location: '/about/?lang=ar' } });
    return fetcher(input);
  });
  assert.equal(failed.length, 1);
  assert.match(failed[0], /Expected a direct permanent redirect/);
});
