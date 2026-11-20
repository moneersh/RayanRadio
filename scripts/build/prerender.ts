import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { SITE_URL, SITE_LOGO, indexablePaths, localizedPath, pageSeo, activePrograms } from '../../src/seo/site';

const escape = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]!));
const dist = path.resolve('dist');
const template = await readFile(path.join(dist, 'index.html'), 'utf8');
// Production mode makes Vue's rendered scope IDs match the production CSS.
process.env.NODE_ENV = 'production';
const middlewareServer = createHttpServer();
const server = await createServer({
  configFile: false,
  plugins: [vue()],
  resolve: { alias: { '@': path.resolve('src') } },
  mode: 'production',
  appType: 'custom',
  optimizeDeps: { disabled: true },
  server: { middlewareMode: true, hmr: { server: middlewareServer } },
});
const urls: string[] = [];
const assets = JSON.parse(await readFile(path.join(dist, 'asset-manifest.json'), 'utf8'));
const pageFiles: Record<string, string> = { '/': 'Home', '/about': 'About', '/programs': 'Programs', '/contact': 'Contact', '/privacy-policy': 'PrivacyPolicy', '/terms-of-service': 'TermsOfService' };
const allCss = (entry: string, visited = new Set<string>()): string[] => {
  if (visited.has(entry) || !assets[entry]) return [];
  visited.add(entry);
  return [...(assets[entry].css || []), ...(assets[entry].imports || []).flatMap((item: string) => allCss(item, visited))];
};
try {
  const { render } = await server.ssrLoadModule('/src/entry-prerender.ts');
  for (const route of indexablePaths) {
    for (const locale of ['ar', 'en'] as const) {
      const routePath = localizedPath(route, locale);
      const seo = pageSeo(route, locale);
      const meta = (key: string, value: string, property = false) => `<meta ${property ? 'property' : 'name'}="${key}" content="${escape(value)}">`;
      const pageFile = pageFiles[route] || 'ProgramDetailsPage';
      const routeCss = allCss(`src/pages/${pageFile}.vue`).filter(file => !template.includes(file));
      const head = [
        ...routeCss.map(file => `<link rel="stylesheet" href="/${file}">`),
        `<title>${escape(seo.title)}</title>`,
        meta('description', seo.description),
        meta('robots', 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1'),
        meta('og:title', seo.title, true), meta('og:description', seo.description, true),
        meta('og:url', seo.url, true), meta('og:image', seo.image, true), meta('og:image:alt', seo.imageAlt, true),
        ...(seo.imageWidth && seo.imageHeight ? [meta('og:image:width', String(seo.imageWidth), true), meta('og:image:height', String(seo.imageHeight), true)] : []),
        meta('og:type', 'website', true), meta('og:site_name', 'Rayan FM', true),
        meta('og:locale', locale === 'ar' ? 'ar_SY' : 'en_US', true),
        meta('og:locale:alternate', locale === 'ar' ? 'en_US' : 'ar_SY', true),
        meta('twitter:card', 'summary_large_image'), meta('twitter:title', seo.title),
        meta('twitter:description', seo.description), meta('twitter:image', seo.image), meta('twitter:image:alt', seo.imageAlt),
        `<link rel="canonical" href="${seo.url}">`,
        ...seo.alternates.map(item => `<link rel="alternate" hreflang="${item.hreflang}" href="${item.href}">`),
        `<script type="application/ld+json" data-seo-schema>${JSON.stringify({ '@context': 'https://schema.org', '@graph': seo.graph }).replace(/</g, '\\u003c')}</script>`,
      ].join('\n').replace(/<(title|meta|script)(?=[ >])/g, '<$1 data-seo-prerender').replace(/<link rel="(canonical|alternate)"/g, '<link data-seo-prerender rel="$1"');
      let body = await render(routePath, locale);
      body = body.replace(/\/src\/assets\/logos\/logo\.png/g, new URL(SITE_LOGO).pathname);
      const html = template
        .replace(/<html[^>]*>/, `<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">`)
        .replace(/<meta name="seo-placeholder"[^>]*>/, head)
        .replace('<div id="app"></div>', `<div id="app">${body}</div>`);
      if (!html.includes(escape(seo.title)) || !html.includes('<h1')) throw new Error(`Incomplete render: ${routePath}`);
      const directory = path.join(dist, routePath);
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, 'index.html'), html);
      urls.push(`  <url><loc>${seo.url}</loc>${seo.alternates.map(item => `<xhtml:link rel="alternate" hreflang="${item.hreflang}" href="${item.href}"/>`).join('')}</url>`);
    }
  }
} finally { await server.close(); }
const sitemap = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">\n${urls.join('\n')}\n</urlset>\n`;
await writeFile(path.join(dist, 'sitemap.xml'), sitemap);
await writeFile('public/sitemap.xml', sitemap);
const llms = `# Rayan FM — إذاعة الريان\n\n> Arabic radio station broadcasting on FM 90.2, based in As-Suwayda. Programs cover heritage, Nabati poetry, culture, and community topics.\n\n## Main pages\n${indexablePaths.filter(route => !/^\/programs\//.test(route)).map(route => `- [${pageSeo(route, 'en').title}](${SITE_URL + localizedPath(route, 'en')})`).join('\n')}\n\n## Programs\n${activePrograms.map(program => `- [${program.titleEn} — ${program.title}](${SITE_URL + localizedPath(`/programs/${program.id}`, 'en')}): ${program.descriptionEn}`).join('\n')}\n\n## Arabic content\n- [Arabic home](${SITE_URL}/)\n- [XML sitemap](${SITE_URL}/sitemap.xml)\n\nProgram schedules are published on the individual program pages. A Listen Live button plays the station's live stream, not an on-demand recording of a specific program.\n`;
await writeFile('public/llms.txt', llms);
await writeFile(path.join(dist, 'llms.txt'), llms);
process.stdout.write(`Rendered ${urls.length} public pages; generated sitemap.xml and llms.txt.\n`);
