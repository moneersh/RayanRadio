// Generate Cloudflare Single Redirects for old public page URLs without a
// catch-all Worker route. Exact language-only queries avoid losing campaigns,
// and News/RSS, APIs, media and private routes are deliberately excluded.
import { CORE_INDEXABLE_PATHS } from '../../shared/indexable-pages.mjs';
import { pathToFileURL, URL } from 'node:url';
import process from 'node:process';
import { JSDOM } from 'jsdom';

const site = 'https://rayanfm.net';
const common = '(http.host in {"rayanfm.net" "www.rayanfm.net"} and http.request.method in {"GET" "HEAD"})';
const paths = CORE_INDEXABLE_PATHS.filter(path => path !== '/');
const set = values => '{' + values.map(value => JSON.stringify(value)).join(' ') + '}';
const rule = (ref, description, condition, target_url) => ({
  ref, description, enabled: true, action: 'redirect',
  expression: common + ' and ' + condition,
  action_parameters: { from_value: { status_code: 301, target_url, preserve_query_string: false } },
});

export function legacyRedirectRules() {
  const rules = [];
  for (const language of ['ar', 'en']) {
    const prefix = site + (language === 'en' ? '/en' : '');
    for (const slash of [true, false]) {
      const allowed = slash ? ['/', ...paths.map(path => path + '/')] : paths;
      rules.push(rule(
        `rayan_legacy_${language}_${slash ? 'slash' : 'bare'}`,
        `Rayan FM: legacy ${language} language query (${slash ? 'slash' : 'bare'} paths)`,
        `http.request.uri.query eq "lang=${language}" and http.request.uri.path in ${set(allowed)}`,
        { expression: `concat("${prefix}", http.request.uri.path${slash ? '' : ', "/"'})` },
      ));
    }
  }
  const contactAlias = '/اتصل-بنا';
  rules.push(rule('rayan_legacy_ar_contact', 'Rayan FM: former Arabic contact URL',
    `http.request.uri.query in {"" "lang=ar"} and http.request.uri.path in ${set([contactAlias, contactAlias + '/', encodeURI(contactAlias), encodeURI(contactAlias + '/')])}`,
    { value: site + '/contact/' }));
  return rules;
}

export function legacyRedirectCases() {
  return [
    ...['ar', 'en'].flatMap(locale => CORE_INDEXABLE_PATHS.flatMap(path => {
      const canonical = path === '/' ? '/' : path + '/';
      const target = site + (locale === 'en' ? '/en' : '') + canonical;
      return [...new Set([path, canonical])].map(source => ({ source: site + source + '?lang=' + locale, target }));
    })),
    { source: site + '/اتصل-بنا/', target: site + '/contact/' },
  ];
}

export async function checkLegacyRedirects(fetcher = globalThis.fetch) {
  const queue = legacyRedirectCases(), failures = [];
  const destinations = new Map();
  const request = url => fetcher(url, { redirect: 'manual', credentials: 'omit', signal: globalThis.AbortSignal.timeout(15000) });
  const validateTarget = async url => {
    const response = await request(url);
    if (response.status !== 200 || /\bnoindex\b/i.test(response.headers.get('X-Robots-Tag') || '')) {
      await response.body?.cancel();
      throw Error('Canonical destination is not indexable HTTP 200');
    }
    const dom = new JSDOM(await response.text());
    try {
      const document = dom.window.document;
      const canonicals = document.querySelectorAll('link[rel="canonical"]');
      if (canonicals.length !== 1 || canonicals[0].getAttribute('href') !== url) {
        throw Error('Canonical destination has incorrect canonical metadata');
      }
      if ([...document.querySelectorAll('meta[name]')].some(meta =>
        /^(robots|googlebot)$/i.test(meta.getAttribute('name')) && /\bnoindex\b/i.test(meta.getAttribute('content') || ''))) {
        throw Error('Canonical destination forbids indexing');
      }
      if (document.documentElement.lang !== (new URL(url).pathname.startsWith('/en/') ? 'en' : 'ar')) {
        throw Error('Canonical destination has incorrect language');
      }
    } finally { dom.window.close(); }
  };
  await Promise.all(Array.from({ length: 4 }, async () => {
    while (queue.length) {
      const { source, target } = queue.shift();
      try {
        const response = await request(source);
        const location = response.headers.get('Location');
        await response.body?.cancel();
        if (![301, 308].includes(response.status) || !location || new URL(location, source).href !== target) {
          throw Error('Expected a direct permanent redirect to ' + target + ', received ' + response.status + ' ' + (location || ''));
        }
        if (!destinations.has(target)) destinations.set(target, validateTarget(target));
        await destinations.get(target);
      } catch (error) { failures.push(source + ': ' + error.message); }
    }
  }));
  return failures.sort();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === '--check') {
    const failures = await checkLegacyRedirects();
    process.stdout.write((failures.length ? failures.join('\n') : 'All legacy redirects are correct.') + '\n');
    if (failures.length) process.exitCode = 1;
  } else {
    process.stdout.write(JSON.stringify(legacyRedirectRules(), null, 2) + '\n');
  }
}
