import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';
import { createServer as createHttpServer } from 'node:http';
import { createServer } from 'vite';
import vue from '@vitejs/plugin-vue';
import { execFileSync } from 'node:child_process';
import { SITE_URL, SITE_LOGO, SOCIAL_CHANNELS, LISTENING_PLATFORMS, LIVE_STREAM_URL, indexablePaths, localizedPath, pageSeo, programPath, activePrograms, activeOpportunities, legacyPageAliases, setPublishedChairman, setPublishedPrograms, setPublishedOpportunities, setPublishedStaff, activeStaff, staffProfilePath, staffProfileAliasPaths } from '../../src/seo/site';
import { seoLinks, seoMetaTags, serializeSchema } from '../../src/seo/head';
import { latestContentDate, type PrerenderContent } from '../../src/seo/prerender-content';
import { articleMarkdownPlainText } from '../../shared/article-markdown.mjs';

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
const programUrls: string[] = [];
const staffUrls: string[] = [];
let legacyAliases = 0;
const assets = JSON.parse(await readFile(path.join(dist, 'asset-manifest.json'), 'utf8'));
const pageFiles: Record<string, string> = { '/': 'home/main', '/live': 'live/main', '/about': 'about/main', '/about/chairman-message': 'about/ChairmanMessagePage', '/team': 'team/main', '/programs': 'programs/main', '/careers': 'careers/main', '/contact': 'contact/main', '/privacy-policy': 'privacy-policy/main', '/terms-of-service': 'terms-of-service/main' };
const committedUpdate = (route: string) => {
  const shared = ['src/seo/site.ts', 'src/seo/head.ts', 'src/config/site.ts', 'src/config/siteIdentity.ts', 'src/app/App.vue', 'src/app/router', 'src/entry-prerender.ts', 'scripts/build/prerender.ts', 'src/i18n/ar.json', 'src/i18n/en.json', 'src/components/layout', 'src/features/radio/config/BroadcastingPlatforms.json'];
  const specific: Record<string, string[]> = {
    '/': ['src/pages/home/main.vue', 'src/components/home', 'src/features/news/components/NewsFeature.vue'],
    '/live': ['src/pages/live/main.vue', 'src/features/radio/config/radio.ts'],
    '/about': ['src/pages/about/main.vue', 'src/features/about/components/AboutDisclosure.vue', 'src/features/about/components/ChairmanMessage.vue', 'src/features/about/components/EditorialIllustration.vue', 'src/features/about/components/GoalsIllustration.vue', 'shared/team-directory.mjs', 'src/features/about/services/chairmanApi.ts'],
    '/about/chairman-message': ['src/pages/about/ChairmanMessagePage.vue', 'src/features/about/components/ChairmanMessage.vue', 'src/features/about/services/chairmanApi.ts'],
    '/team': ['shared/team-directory.mjs', 'shared/staff-profile.mjs', 'src/pages/team/main.vue', 'src/features/staff'],
    '/programs': ['src/pages/programs/main.vue', 'src/features/programs'],
    '/careers': ['src/pages/careers', 'src/features/careers'],
    '/contact': ['src/pages/contact/main.vue', 'src/features/contact'],
    '/privacy-policy': ['src/pages/privacy-policy/main.vue'],
    '/terms-of-service': ['src/pages/terms-of-service/main.vue'],
  };
  const sources = [...shared, ...(specific[route] || (route.startsWith('/team/') ? ['shared/staff-profile.mjs', 'src/pages/team/StaffProfile.vue', 'src/features/staff'] : route.startsWith('/careers/') ? specific['/careers'] : ['src/pages/programs/ProgramDetailsPage.vue', 'src/features/programs']))];
  try {
    // A shallow checkout cannot establish the last real source change reliably.
    if (execFileSync('git', ['rev-parse', '--is-shallow-repository'], { encoding: 'utf8' }).trim() === 'true') return undefined;
    if (execFileSync('git', ['status', '--porcelain', '--untracked-files=all', '--', ...sources], { encoding: 'utf8' }).trim()) return undefined;
    return latestContentDate([execFileSync('git', ['log', '-1', '--format=%cI', '--', ...sources], { encoding: 'utf8' }).trim()]);
  } catch { return undefined; }
};
const allCss = (entry: string, visited = new Set<string>()): string[] => {
  if (visited.has(entry) || !assets[entry]) return [];
  visited.add(entry);
  return [...(assets[entry].css || []), ...(assets[entry].imports || []).flatMap((item: string) => allCss(item, visited))];
};
try {
  const { render } = await server.ssrLoadModule('/src/entry-prerender.ts');
  const { fetchPrerenderContent, requirePublishedPrograms, requirePublishedCareers, requirePublishedStaff } = await server.ssrLoadModule('/src/seo/prerender-content.ts');
  // Every build uses published CMS content for staff and the chairman statement.
  // A failed public read blocks deployment instead of dropping profile pages.
  const cmsOrigin = process.env.PRERENDER_CMS_ORIGIN || process.env.VITE_STAFF_API_BASE_URL || SITE_URL;
  const content: PrerenderContent = await fetchPrerenderContent(cmsOrigin);
  for (const warning of content?.warnings || []) process.stderr.write(`SEO content: ${warning}\n`);
  const staff = requirePublishedStaff(content);
  setPublishedStaff(staff.members);
  const programs = requirePublishedPrograms(content);
  const careers = requirePublishedCareers(content);
  setPublishedPrograms(programs.programs);
  setPublishedOpportunities(careers.opportunities);
  setPublishedChairman(content?.chairman || null);
  // Records the public content used by this build for deployment verification.
  await writeFile(path.join(dist, 'programs-snapshot.json'), JSON.stringify(programs));
  await writeFile(path.join(dist, 'careers-snapshot.json'), JSON.stringify(careers));
  await writeFile(path.join(dist, 'staff-snapshot.json'), JSON.stringify(staff));
  // Keep the exact validated public statement for SEO tests, outside the deployed site.
  await mkdir('tmp', { recursive: true });
  await writeFile('tmp/seo-chairman-snapshot.json', JSON.stringify({
    message: content.chairman ? { ...content.chairman, status: 'published' } : null,
  }));
  if (content?.staff) process.stdout.write(`SEO content: refreshed ${content.staff.members.length} published staff profiles.\n`);
  for (const route of indexablePaths) {
    const sourceUpdate = committedUpdate(route);
    const member = activeStaff.find(item => route === staffProfilePath(item).replace(/\/$/, ''));
    const program = activePrograms.find(item => route === programPath(item));
    const opportunity = activeOpportunities.find(item => route === `/careers/${item.slug}`);
    const lastmod = latestContentDate([
      sourceUpdate,
      ...(route === '/about' || route === '/about/chairman-message' ? [content?.chairman?.updated_at] : []),
      ...(route === '/team' ? [staff.metadata.lastUpdated, ...staff.members.map(member => member.updatedAt)] : []),
      ...(route === '/programs' ? [programs.updatedAt, programs.page.updatedAt] : []),
      program?.updatedAt,
      member?.updatedAt,
      opportunity?.updated_at,
      ...(route === '/careers' ? careers.opportunities.map(item => item.updated_at) : []),
    ]);
    for (const locale of ['ar', 'en'] as const) {
      const routePath = localizedPath(route, locale);
      const seo = pageSeo(route, locale);
      const pageFile = pageFiles[route] || (member ? 'team/StaffProfile' : opportunity ? 'careers/OpportunityDetails' : 'programs/ProgramDetailsPage');
      const routeCss = allCss(`src/pages/${pageFile}.vue`).filter(file => !template.includes(file));
      const heroRoutes = ['/', '/live', '/about', '/programs', '/contact', '/privacy-policy', '/terms-of-service', '/careers'];
      const head = [
        ...((heroRoutes.includes(route) || Boolean(opportunity)) ? ['<link data-seo-prerender rel="preload" as="image" href="/images/background/backgroundMic.webp" fetchpriority="high">'] : []),
        ...routeCss.map(file => `<link rel="stylesheet" href="/${file}">`),
        `<title>${escape(seo.title)}</title>`,
        ...seoMetaTags(seo, locale).map(tag => `<meta ${tag.property ? 'property' : 'name'}="${tag.property || tag.name}" content="${escape(tag.content)}">`),
        ...seoLinks(seo).map(link => `<link ${Object.entries(link).map(([key, value]) => `${key}="${escape(value)}"`).join(' ')}>`),
        `<script type="application/ld+json" data-seo-schema>${serializeSchema(seo.graph)}</script>`,
      ].join('\n').replace(/<(title|meta|script)(?=[ >])/g, '<$1 data-seo-prerender').replace(/<link rel="(canonical|alternate)"/g, '<link data-seo-prerender rel="$1"');
      let body = await render(routePath, locale, content);
      body = body.replace(/\/src\/assets\/logos\/logo\.png/g, new URL(SITE_LOGO).pathname);
      const html = template
        .replace(/<html[^>]*>/, `<html lang="${locale}" dir="${locale === 'ar' ? 'rtl' : 'ltr'}">`)
        .replace(/<meta name="seo-placeholder"[^>]*>/, head)
        .replace('<div id="app"></div>', `<div id="app">${body}</div>`);
      if (!html.includes(escape(seo.title)) || !html.includes('<h1')) throw new Error(`Incomplete render: ${routePath}`);
      const directory = path.join(dist, routePath);
      await mkdir(directory, { recursive: true });
      await writeFile(path.join(directory, 'index.html'), html);
      for (const alias of legacyPageAliases.filter(item => item.target === route && item.locale === locale)) {
        const aliasDirectory = path.join(dist, alias.path);
        await mkdir(aliasDirectory, { recursive: true });
        await writeFile(path.join(aliasDirectory, 'index.html'), html);
        legacyAliases++;
      }
      // GitHub Pages cannot issue custom HTTP redirects. Keep full crawlable
      // legacy pages, with the descriptive URL as their shared canonical.
      if (program) {
        const aliasDirectory = path.join(dist, locale === 'en' ? 'en' : '', 'programs', program.id);
        await mkdir(aliasDirectory, { recursive: true });
        await writeFile(path.join(aliasDirectory, 'index.html'), html);
        legacyAliases++;
      }
      if (member) for (const aliasPath of staffProfileAliasPaths(member, locale)) {
        const aliasDirectory = path.join(dist, aliasPath);
        await mkdir(aliasDirectory, { recursive: true });
        await writeFile(path.join(aliasDirectory, 'index.html'), html);
        legacyAliases++;
      }
      const entry = `  <url><loc>${escape(seo.url)}</loc>${lastmod ? `<lastmod>${lastmod}</lastmod>` : ''}${seo.alternates.map(item => `<xhtml:link rel="alternate" hreflang="${item.hreflang}" href="${escape(item.href)}"/>`).join('')}${program || member?.image || route === '/about/chairman-message' && content.chairman?.photo_url ? `<image:image><image:loc>${escape(seo.image)}</image:loc></image:image>` : ''}</url>`;
      if (!seo.noindex) urls.push(entry);
      if (route === '/team') {
        const directoryModified = latestContentDate([staff.metadata.lastUpdated, ...staff.members.map(member => member.updatedAt)]);
        staffUrls.push(`  <url><loc>${escape(seo.url)}</loc>${directoryModified ? `<lastmod>${directoryModified}</lastmod>` : ''}${seo.alternates.map(item => `<xhtml:link rel="alternate" hreflang="${item.hreflang}" href="${escape(item.href)}"/>`).join('')}</url>`);
      }
      const staffModified = member && latestContentDate([member.updatedAt]);
      if (member) staffUrls.push(`  <url><loc>${escape(seo.url)}</loc>${staffModified ? `<lastmod>${staffModified}</lastmod>` : ''}${seo.alternates.map(item => `<xhtml:link rel="alternate" hreflang="${item.hreflang}" href="${escape(item.href)}"/>`).join('')}${member.image ? `<image:image><image:loc>${escape(seo.image)}</image:loc></image:image>` : ''}</url>`);
      const programModified = program && latestContentDate([program.updatedAt]);
      if (program) programUrls.push(`  <url><loc>${escape(seo.url)}</loc>${programModified ? `<lastmod>${programModified}</lastmod>` : ''}${seo.alternates.map(item => `<xhtml:link rel="alternate" hreflang="${item.hreflang}" href="${escape(item.href)}"/>`).join('')}<image:image><image:loc>${escape(seo.image)}</image:loc></image:image></url>`);
    }
  }
} finally { await server.close(); }
// News HTML and expiring article URLs are maintained by the CMS Worker. Link
// both canonical archives here; robots.txt advertises its live article sitemap.
const newsArchives = [{ hreflang: 'ar', href: `${SITE_URL}/news/` }, { hreflang: 'en', href: `${SITE_URL}/news/?lang=en` }, { hreflang: 'x-default', href: `${SITE_URL}/news/` }];
for (const archive of newsArchives.slice(0, 2)) urls.push(`  <url><loc>${escape(archive.href)}</loc>${newsArchives.map(item => `<xhtml:link rel="alternate" hreflang="${item.hreflang}" href="${escape(item.href)}"/>`).join('')}</url>`);
const xml = (entries: string[]) => `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">\n${entries.join('\n')}\n</urlset>\n`;
const sitemap = xml(urls);
await writeFile(path.join(dist, 'sitemap.xml'), sitemap);
await writeFile(path.join(dist, 'programs-sitemap.xml'), xml(programUrls));
await mkdir(path.join(dist, 'team'), { recursive: true });
await writeFile(path.join(dist, 'team/sitemap.xml'), xml(staffUrls));
await writeFile('public/sitemap.xml', sitemap);
const llms = `# Rayan FM — إذاعة الريان\n\n> Arabic radio station broadcasting on FM 90.2, based in As-Suwayda. Programs cover heritage, Nabati poetry, culture, and community topics.\n\n## Main pages\n${indexablePaths.filter(route => !/^\/(?:programs|team)\//.test(route)).map(route => `- [${pageSeo(route, 'en').title}](${SITE_URL + localizedPath(route, 'en')})`).join('\n')}\n\n## Station news\n- [News and announcements](${SITE_URL}/news/)\n- [Live news sitemap](${SITE_URL}/news/sitemap.xml)\n\n## Official channels\n${SOCIAL_CHANNELS.map(channel => `- [${channel.name}](${channel.url})`).join('\n')}\n\n## Listen live\n- [Direct station stream](${LIVE_STREAM_URL})\n${LISTENING_PLATFORMS.map(platform => `- [${platform.nameEn}](${platform.url})`).join('\n')}\n\n## Programs\n${activePrograms.map(program => { const title = program.titleEn ? `${program.titleEn} — ${program.title}` : program.title; const description = articleMarkdownPlainText(program.descriptionEn || program.description).replace(/\s+/g, ' ').trim(); return `- [${title}](${SITE_URL + localizedPath(programPath(program), 'en')})${description ? `: ${description}` : ''}`; }).join('\n')}\n\n## Station team\n${activeStaff.map(member => `- [${member.nameEn || member.nameAr}](${SITE_URL + staffProfilePath(member, 'en')})`).join('\n')}\n\n## Arabic content\n- [Arabic home](${SITE_URL}/)\n- [XML sitemap](${SITE_URL}/sitemap.xml)\n\nProgram schedules are published on the individual program pages. A Listen Live button plays the station's live stream, not an on-demand recording of a specific program.\n`;
await writeFile('public/llms.txt', llms);
await writeFile(path.join(dist, 'llms.txt'), llms);
process.stdout.write(`Rendered ${urls.length} canonical pages and ${legacyAliases} legacy aliases; generated sitemap.xml and llms.txt.\n`);
