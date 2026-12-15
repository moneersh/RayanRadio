import ar from '../i18n/ar.json';
import en from '../i18n/en.json';
import { shallowReactive, shallowRef } from 'vue';
import type { Program } from '../types/content';
import type { StaffMember } from '../types/staff';
import type { PublishedChairmanMessage } from '../types/chairman';
import { staffProfilePath, staffProfileMeta, staffProfileMatches, assignStaffProfileSlugs } from '../../shared/staff-profile.mjs';
export { staffProfilePath, staffProfileAliasPaths } from '../../shared/staff-profile.mjs';
import { teamDirectoryMeta, TEAM_DIRECTORY_COPY } from '../../shared/team-directory.mjs';
import { programImageUrl } from '../utils/programsApi';
import broadcastingPlatforms from '../data/BroadcastingPlatforms.json';
import { SHOUTSTREAM_LINKS } from '../data/shoutstream';
import { articleMarkdownPlainText } from '../../shared/article-markdown.mjs';

export const SITE_URL = 'https://rayanfm.net';
export const SITE_LOGO = `${SITE_URL}/assets/logos/rayan-logo.png`;
export const SITE_PREVIEW_IMAGE = `${SITE_URL}/assets/logos/rayan-preview.png`;
export const SITE_FAVICON = '/assets/logos/rayan-icon-64.png';
export const STATION_EMAIL = 'inquiries@rayanfm.net';
export const WHATSAPP_CHANNEL = 'https://whatsapp.com/channel/0029Vb8MaOv9xVJWrdfgYd2l';
export const GOOGLE_PROFILE_URL = 'https://profile.google/@rayanfm.90.2';
export const SOCIAL_CHANNELS = [
  { id: 'facebook', name: 'Facebook', url: 'https://www.facebook.com/RayanFMRadio' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/@RayanFMRadio' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/rayanfm.90.2/' },
  { id: 'google', name: 'Google Profile', url: GOOGLE_PROFILE_URL },
  { id: 'x', name: 'X', url: 'https://x.com/RayanFMRadio' },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com/@rayanfmradio' },
  { id: 'whatsapp', name: 'WhatsApp Channel', url: WHATSAPP_CHANNEL },
];
export const SOCIAL_LINKS = SOCIAL_CHANNELS.map(channel => channel.url);
export const LISTENING_PLATFORMS = broadcastingPlatforms.platforms.filter(platform => platform.status === 'active' && platform.external);
export const LIVE_STREAM_URL = SHOUTSTREAM_LINKS.stream;
export type SiteLocale = 'ar' | 'en';
/** Known previously published page URLs retain full content on static hosting. */
export const legacyPageAliases: { path: string; target: string; locale: SiteLocale }[] = [
  { path: '/اتصل-بنا/', target: '/contact', locale: 'ar' },
  { path: '/Home/', target: '/', locale: 'ar' },
  { path: '/PrivacyPolicy/', target: '/privacy-policy', locale: 'ar' },
];
export const activePrograms = shallowReactive<Program[]>([]);
export const activeStaff = shallowReactive<StaffMember[]>([]);
export const activeChairman = shallowRef<PublishedChairmanMessage | null>(null);
export interface PublicOpportunitySeo { id: string; slug: string; title: string; title_ar?: string; description: string; description_ar?: string; status: string; updated_at?: string; application_deadline?: string | null }
export const activeOpportunities = shallowReactive<PublicOpportunitySeo[]>([]);
const mainPaths = ['/', '/live', '/about', '/about/chairman-message', '/team', '/programs', '/careers', '/contact', '/privacy-policy', '/terms-of-service'];
export const indexablePaths = shallowReactive([...mainPaths]);

/** The CMS is the only program source for runtime routes and generated metadata. */
export function setPublishedPrograms(programs: Program[]) {
  activePrograms.splice(0, activePrograms.length, ...programs.filter(program => program.isActive));
  refreshIndexablePaths();
}

export function setPublishedChairman(message: PublishedChairmanMessage | null) {
  activeChairman.value = message;
}

function refreshIndexablePaths() {
  indexablePaths.splice(0, indexablePaths.length, ...mainPaths, ...activeStaff.map(member => staffProfilePath(member).replace(/\/$/, '')), ...activePrograms.map(programPath), ...activeOpportunities.filter(item => item.status === 'published' && (!item.application_deadline || Date.parse(item.application_deadline) > Date.now())).map(item => `/careers/${item.slug}`));
}
export function setPublishedStaff(members: StaffMember[]) {
  const published = assignStaffProfileSlugs(members).filter(member => member.active !== false);
  for (const member of published) staffProfilePath(member);
  activeStaff.splice(0, activeStaff.length, ...published);
  refreshIndexablePaths();
}
export function setPublishedOpportunities(opportunities: PublicOpportunitySeo[]) {
  activeOpportunities.splice(0, activeOpportunities.length, ...opportunities.filter(item => ['published', 'closed'].includes(item.status)));
  refreshIndexablePaths();
}

/** Human-readable program URLs stay independent of the data's internal IDs. */
export function programPath(program: { slug: string }): string {
  return `/programs/${program.slug}`;
}

/** Keep previously shared numeric program URLs usable during canonicalization. */
export function resolveProgram(identifier: string) {
  return activePrograms.find(program => program.id === identifier || program.slug === identifier);
}

export function basePath(path: string): string {
  const clean = path.split(/[?#]/)[0].replace(/^\/en(?=\/|$)/, '').replace(/\/+$/, '');
  return clean || '/';
}

export function resolveLegacyPage(path: string) {
  const clean = basePath(path);
  return legacyPageAliases.find(alias => {
    const aliasPath = basePath(alias.path);
    // Browser history supplies percent-encoded non-ASCII pathnames.
    return clean === aliasPath || clean.toLowerCase() === encodeURI(aliasPath).toLowerCase();
  });
}

function canonicalPath(path: string): string {
  const clean = resolveLegacyPage(path)?.target || basePath(path);
  const staffId = clean.match(/^\/team\/([^/]+)$/)?.[1];
  let member: StaffMember | undefined;
  try { member = staffId ? activeStaff.find(item => staffProfileMatches(item, decodeURIComponent(staffId))) : undefined; } catch { /* Malformed paths remain unknown. */ }
  if (member) return staffProfilePath(member).replace(/\/$/, '');
  const identifier = clean.match(/^\/programs\/([^/]+)$/)?.[1];
  const program = identifier ? resolveProgram(identifier) : undefined;
  return program ? programPath(program) : clean;
}

export function localizedPath(path: string, locale: string): string {
  const [pathname, hash] = path.split('#');
  const base = canonicalPath(pathname);
  const result = `${locale === 'en' ? '/en' : ''}${base === '/' ? '/' : `${base}/`}`;
  return hash ? `${result}#${hash}` : result;
}

export function pageSeo(path: string, locale: SiteLocale) {
  const messages = locale === 'en' ? en : ar;
  const clean = canonicalPath(path);
  const staff = activeStaff.find(member => clean === staffProfilePath(member).replace(/\/$/, ''));
  const profile = staff ? staffProfileMeta(staff, locale) : null;
  const team = clean === '/team' ? teamDirectoryMeta(activeStaff, locale) : null;
  const opportunity = activeOpportunities.find(item => clean.replace(/\/apply$/, '') === `/careers/${item.slug}`);
  const privateCareers = /^\/careers\/(?:success|[^/]+\/apply)$/.test(clean);
  const careers = clean === '/careers' || Boolean(opportunity) || privateCareers;
  const program = activePrograms.find(item => clean === programPath(item));
  const chairman = clean === '/about/chairman-message' ? activeChairman.value : null;
  const keys: Record<string, keyof typeof messages.pages> = { '/': 'home', '/live': 'live', '/about': 'about', '/programs': 'programs', '/contact': 'contact', '/privacy-policy': 'privacyPolicy', '/terms-of-service': 'termsOfService' };
  const page = keys[clean] ? messages.pages[keys[clean]] as { metaTitle: string; metaDescription: string; ogTitle?: string; ogDescription?: string } : null;
  const opportunityTitle = opportunity ? (locale === 'ar' ? opportunity.title_ar || opportunity.title : opportunity.title || opportunity.title_ar) : '';
  const chairmanTitle = locale === 'ar' ? 'كلمة رئيس مجلس الإدارة – ريان FM' : 'Message from the Chairman of the Board – Rayan FM';
  const title = chairman ? chairmanTitle : team?.title || profile?.title || (careers ? `${privateCareers ? (locale === 'ar' ? 'تقديم طلب' : 'Application') : opportunityTitle || (locale === 'ar' ? 'فرص العمل والتطوع' : 'Careers & Opportunities')} | ${messages.seo.siteName} FM 90.2` : program ? `${locale === 'en' ? program.titleEn || program.title : program.title} | ${messages.seo.siteName} FM 90.2` : page?.metaTitle || `404 — ${messages['404'].title}`);
  const fullDescription = program ? articleMarkdownPlainText(locale === 'en' ? program.descriptionEn || program.description : program.description) : '';
  const chairmanDescription = chairman ? articleMarkdownPlainText(locale === 'ar' ? chairman.message_ar : chairman.message_en).replace(/\s+/g, ' ').trim().slice(0, 280) : '';
  const description = chairman ? chairmanDescription : team?.description || profile?.description || (careers ? opportunity ? (locale === 'ar' ? opportunity.description_ar || opportunity.description : opportunity.description || opportunity.description_ar || '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 280) : locale === 'ar' ? 'اكتشف فرص العمل والتطوع والتدريب والعمل الحر في إذاعة الريان، وتعرّف إلى متطلبات الفرص المتاحة وكيفية التقديم.' : 'Explore employment, volunteering, internships and freelance opportunities at Rayan FM, with current requirements and application details.' : program ? articleMarkdownPlainText(locale === 'en' ? program.seoDescriptionEn || program.seoDescription : program.seoDescription) || fullDescription || title : page?.metaDescription || messages['404'].description);
  const ogTitle = team?.ogTitle || page?.ogTitle || title;
  const ogDescription = team?.ogDescription || page?.ogDescription || description;
  const url = SITE_URL + localizedPath(clean, locale);
  const artwork = program && programImageUrl(program.image);
  const image = chairman?.photo_url || team?.image || profile?.image || (artwork ? new URL(artwork, SITE_URL).href : SITE_PREVIEW_IMAGE);
  const imageAlt = chairman ? (locale === 'ar' ? chairman.name_ar : chairman.name_en) : team?.imageAlt || profile?.imageAlt || (program ? (locale === 'en' ? program.titleEn || program.title : program.title) : locale === 'en' ? 'Rayan FM 90.2 logo' : 'شعار إذاعة الريّان 90.2');
  const publishedTime = chairman ? chairman.first_published_at || chairman.published_at : undefined;
  const modifiedTime = chairman ? chairman.last_published_at || chairman.updated_at : undefined;
  const noindex = privateCareers || !indexablePaths.includes(clean) || clean === '/about/chairman-message' && !chairman;
  const station = {
    '@type': 'RadioStation', '@id': `${SITE_URL}/#station`,
    name: messages.seo.siteName, alternateName: ['Rayan FM', 'Rayan Radio', 'إذاعة الريان'],
    url: `${SITE_URL}/`, logo: { '@type': 'ImageObject', url: SITE_LOGO, width: 557, height: 776 },
    foundingDate: '2009', description: messages.seo.baseDescription,
    address: { '@type': 'PostalAddress', addressLocality: 'As-Suwayda', addressCountry: 'SY' },
    telephone: '+971555986871', email: STATION_EMAIL,
    sameAs: [...SOCIAL_LINKS, ...LISTENING_PLATFORMS.map(platform => platform.url)],
    publishingPrinciples: SITE_URL + localizedPath('/about#editorial', locale),
    contactPoint: {
      '@type': 'ContactPoint', contactType: 'listener inquiries',
      email: STATION_EMAIL, telephone: '+971555986871', availableLanguage: ['ar', 'en'],
      url: SITE_URL + localizedPath('/contact', locale),
    },
  };
  const webpage: Record<string, unknown> = {
    '@type': clean === '/about' ? 'AboutPage' : clean === '/contact' ? 'ContactPage' : ['/programs', '/careers'].includes(clean) ? 'CollectionPage' : 'WebPage',
    '@id': `${url}#webpage`, url, name: title, description, inLanguage: locale,
    isPartOf: { '@id': `${SITE_URL}/#website` }, about: { '@id': `${SITE_URL}/#station` },
    primaryImageOfPage: { '@type': 'ImageObject', url: image },
    publisher: { '@id': `${SITE_URL}/#station` }, isAccessibleForFree: true,
  };
  if (profile) Object.assign(webpage, profile.graph.find(item => item['@type'] === 'ProfilePage'));
  if (team) Object.assign(webpage, team.graph.find(item => item['@type'] === 'CollectionPage'));
  const graph: Record<string, unknown>[] = [station, {
    '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: `${SITE_URL}/`,
    name: messages.seo.siteName, alternateName: ['Rayan FM', 'Rayan Radio', 'إذاعة الريان'],
    description: messages.seo.baseDescription, inLanguage: ['ar', 'en'], publisher: { '@id': `${SITE_URL}/#station` },
  }, webpage, {
    '@type': 'BroadcastService', '@id': `${SITE_URL}/#broadcast`,
    name: 'Rayan FM 90.2', broadcastDisplayName: 'Rayan FM 90.2',
    url: SITE_URL + localizedPath('/', locale),
    broadcaster: { '@id': `${SITE_URL}/#station` }, inLanguage: 'ar',
    broadcastFrequency: { '@type': 'BroadcastFrequencySpecification', broadcastFrequencyValue: 90.2, broadcastSignalModulation: 'FM' },
    availableChannel: [
      { '@type': 'ServiceChannel', name: 'Rayan FM website', serviceUrl: SITE_URL + localizedPath('/', locale), providesService: { '@id': `${SITE_URL}/#broadcast` } },
      ...LISTENING_PLATFORMS.map(platform => ({
        '@type': 'ServiceChannel', name: locale === 'en' ? platform.nameEn : platform.nameAr,
        serviceUrl: platform.url, providesService: { '@id': `${SITE_URL}/#broadcast` },
      })),
    ],
    potentialAction: { '@type': 'ListenAction', target: SITE_URL + localizedPath('/live', locale), object: { '@id': `${SITE_URL}/#live-audio` } },
  }, {
    '@type': 'AudioObject', '@id': `${SITE_URL}/#live-audio`,
    name: 'Rayan FM 90.2 — Live', contentUrl: LIVE_STREAM_URL,
    inLanguage: 'ar', isAccessibleForFree: true,
    publisher: { '@id': `${SITE_URL}/#station` },
  }];
  if (profile) graph.push(...profile.graph.filter(item => item['@type'] !== 'ProfilePage'));
  if (team) graph.push(...team.graph.filter(item => item['@type'] !== 'CollectionPage'));
  if (chairman) {
    const articleId = `${url}#article`;
    graph.push({
      '@type': 'Article', '@id': articleId, headline: title, description, image, inLanguage: locale,
      datePublished: publishedTime, dateModified: modifiedTime,
      author: { '@type': 'Person', name: locale === 'ar' ? chairman.name_ar : chairman.name_en },
      publisher: { '@id': `${SITE_URL}/#station` },
      mainEntityOfPage: { '@id': `${url}#webpage` },
    });
    webpage.mainEntity = { '@id': articleId };
  }
  if (clean === '/' || clean === '/live') webpage.mainEntity = { '@id': `${SITE_URL}/#broadcast` };
  if (clean === '/about' || clean === '/contact') webpage.mainEntity = { '@id': `${SITE_URL}/#station` };
  if (clean === '/contact') webpage.significantLink = [...SOCIAL_LINKS, ...LISTENING_PLATFORMS.map(platform => platform.url)];
  if (clean === '/about') {
    webpage.hasPart = [
      { id: 'mechanisms', name: messages.about.mechanisms.title, text: [messages.about.mechanisms.description, ...Array.from({ length: 5 }, (_, index) => messages.about.mechanisms[`item${index + 1}` as 'item1'])].join(' ') },
      { id: 'goals', name: messages.about.goals.title, text: Array.from({ length: 6 }, (_, index) => messages.about.goals[`item${index + 1}` as 'item1']).join(' ') },
      { id: 'editorial', name: messages.about.editorialStandards.title, text: [messages.about.editorialStandards.description, ...['accuracy', 'neutrality', 'credibility', 'objectivity', 'privacy', 'transparency', 'integrity', 'responsibility'].map(key => messages.about.editorialStandards[key as 'accuracy'])].join(' ') },
    ].map(section => ({ '@type': 'WebPageElement', '@id': `${url}#${section.id}`, name: section.name, text: section.text, isPartOf: { '@id': `${url}#webpage` } }));
  }
  if (program) {
    const programId = `${url}#program`;
    webpage.mainEntity = { '@id': programId };
    graph.push({ '@type': 'RadioSeries', '@id': programId, url,
      name: locale === 'en' ? program.titleEn || program.title : program.title,
      description: fullDescription, image, inLanguage: 'ar', genre: program.category,
      keywords: locale === 'en' && program.tagsEn?.length ? program.tagsEn : program.tags,
      mainEntityOfPage: { '@id': `${url}#webpage` },
      productionCompany: { '@id': `${SITE_URL}/#station` },
    });
  }
  // These are the visible radio-program directory links, not a video catalog.
  // The privacy-gated YouTube catalog must not invent VideoObjects at build time.
  if (clean === '/' || clean === '/programs') {
    const directoryId = `${url}#station-programs`;
    graph.push({ '@type': 'ItemList', '@id': directoryId, name: messages.nav.programs,
      itemListElement: activePrograms.map((item, index) => ({ '@type': 'ListItem', position: index + 1,
        name: locale === 'en' ? item.titleEn || item.title : item.title,
        url: SITE_URL + localizedPath(programPath(item), locale),
      })),
    });
    if (clean === '/programs') webpage.mainEntity = { '@id': directoryId };
    else webpage.hasPart = [{ '@id': directoryId }];
  }
  if (clean === '/careers') {
    const directoryId = `${url}#opportunities`;
    const opportunities = activeOpportunities.filter(item => item.status === 'published'
      && (!item.application_deadline || Date.parse(item.application_deadline) > Date.now()));
    graph.push({ '@type': 'ItemList', '@id': directoryId, name: locale === 'ar' ? 'فرص العمل' : 'Careers',
      numberOfItems: opportunities.length,
      itemListElement: opportunities.map((item, index) => ({ '@type': 'ListItem', position: index + 1,
        name: locale === 'ar' ? item.title_ar || item.title : item.title || item.title_ar,
        url: SITE_URL + localizedPath(`/careers/${item.slug}`, locale),
      })),
    });
    webpage.mainEntity = { '@id': directoryId };
  }
  if (clean !== '/' && !noindex) {
    const crumbs = [{ name: messages.nav.home, item: SITE_URL + localizedPath('/', locale) }];
    if (program) crumbs.push({ name: messages.nav.programs, item: SITE_URL + localizedPath('/programs', locale) });
    if (staff) crumbs.push({ name: TEAM_DIRECTORY_COPY[locale].heading, item: SITE_URL + localizedPath('/team', locale) });
    if (chairman) crumbs.push({ name: messages.nav.about, item: SITE_URL + localizedPath('/about', locale) });
    if (opportunity) crumbs.push({ name: locale === 'ar' ? 'فرص العمل' : 'Careers', item: SITE_URL + localizedPath('/careers', locale) });
    crumbs.push({ name: team ? TEAM_DIRECTORY_COPY[locale].heading : staff ? (locale === 'en' ? staff.nameEn || staff.nameAr : staff.nameAr || staff.nameEn) : program ? (locale === 'en' ? program.titleEn || program.title : program.title) : title.split(' - ')[0], item: url });
    graph.push({ '@type': 'BreadcrumbList', '@id': `${url}#breadcrumbs`, itemListElement: crumbs.map((item, index) => ({ '@type': 'ListItem', position: index + 1, ...item })) });
    webpage.breadcrumb = { '@id': `${url}#breadcrumbs` };
  }
  return { title, description, ogTitle, ogDescription, ogType: chairman ? 'article' : profile ? 'profile' : 'website', publishedTime, modifiedTime, url, image, imageAlt, imageWidth: profile ? profile.imageWidth : program ? undefined : 1200, imageHeight: profile ? profile.imageHeight : program ? undefined : 630, noindex, graph, alternates: [
    { hreflang: 'ar', href: SITE_URL + localizedPath(clean, 'ar') },
    { hreflang: 'en', href: SITE_URL + localizedPath(clean, 'en') },
    { hreflang: 'x-default', href: SITE_URL + localizedPath(clean, 'ar') },
  ] };
}

export type PageSeo = ReturnType<typeof pageSeo>;
