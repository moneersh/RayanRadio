import ar from '../i18n/ar.json';
import en from '../i18n/en.json';
import programs from '../data/programs.json';

export const SITE_URL = 'https://rayanfm.net';
export const SITE_LOGO = `${SITE_URL}/assets/logos/rayan-logo.png`;
export const SITE_PREVIEW_IMAGE = `${SITE_URL}/assets/logos/rayan-preview.png`;
export const SITE_FAVICON = '/assets/logos/rayan-icon-64.png';
export const STATION_EMAIL = 'inquiries@rayanfm.net';
export const WHATSAPP_CHANNEL = 'https://whatsapp.com/channel/0029Vb8MaOv9xVJWrdfgYd2l';
export const SOCIAL_LINKS = [
  'https://www.facebook.com/RayanFMRadio',
  'https://www.youtube.com/@RayanFMRadio',
  'https://www.instagram.com/rayanfm.90.2/',
  'https://t.me/RayanFMRadio',
  WHATSAPP_CHANNEL,
];
export type SiteLocale = 'ar' | 'en';
export const activePrograms = programs.filter(program => program.isActive);
export const indexablePaths = ['/', '/about', '/programs', '/contact', '/privacy-policy', '/terms-of-service', ...activePrograms.map(program => `/programs/${program.id}`)];

export function basePath(path: string): string {
  const clean = path.split(/[?#]/)[0].replace(/^\/en(?=\/|$)/, '').replace(/\/+$/, '');
  return clean || '/';
}

export function localizedPath(path: string, locale: string): string {
  const [pathname, hash] = path.split('#');
  const base = basePath(pathname);
  const result = `${locale === 'en' ? '/en' : ''}${base === '/' ? '/' : `${base}/`}`;
  return hash ? `${result}#${hash}` : result;
}

export function pageSeo(path: string, locale: SiteLocale) {
  const messages = locale === 'en' ? en : ar;
  const clean = basePath(path);
  const program = activePrograms.find(item => clean === `/programs/${item.id}`);
  const keys: Record<string, keyof typeof messages.pages> = { '/': 'home', '/about': 'about', '/programs': 'programs', '/contact': 'contact', '/privacy-policy': 'privacyPolicy', '/terms-of-service': 'termsOfService' };
  const page = keys[clean] ? messages.pages[keys[clean]] as { metaTitle: string; metaDescription: string; ogTitle?: string; ogDescription?: string } : null;
  const title = program ? `${locale === 'en' ? program.titleEn : program.title} | ${messages.seo.siteName} FM 90.2` : page?.metaTitle || `404 — ${messages['404'].title}`;
  const fullDescription = program ? (locale === 'en' ? program.descriptionEn : program.description) : '';
  const description = program ? (locale === 'en' ? program.seoDescriptionEn : program.seoDescription) || fullDescription : page?.metaDescription || messages['404'].description;
  const ogTitle = page?.ogTitle || title;
  const ogDescription = page?.ogDescription || description;
  const url = SITE_URL + localizedPath(clean, locale);
  const image = program ? `${SITE_URL}/${program.image}` : SITE_PREVIEW_IMAGE;
  const imageAlt = program ? (locale === 'en' ? program.titleEn : program.title) : locale === 'en' ? 'Rayan FM 90.2 logo' : 'شعار إذاعة الريّان 90.2';
  const noindex = !indexablePaths.includes(clean);
  const station = {
    '@type': 'RadioStation', '@id': `${SITE_URL}/#station`,
    name: messages.seo.siteName, alternateName: ['Rayan FM', 'Rayan Radio', 'إذاعة الريان'],
    url: `${SITE_URL}/`, logo: { '@type': 'ImageObject', url: SITE_LOGO, width: 557, height: 776 },
    foundingDate: '2009', description: messages.seo.baseDescription,
    address: { '@type': 'PostalAddress', addressLocality: 'As-Suwayda', addressCountry: 'SY' },
    telephone: '+971555986871', email: STATION_EMAIL, sameAs: SOCIAL_LINKS,
  };
  const webpage: Record<string, unknown> = {
    '@type': clean === '/about' ? 'AboutPage' : clean === '/contact' ? 'ContactPage' : clean === '/programs' ? 'CollectionPage' : 'WebPage',
    '@id': `${url}#webpage`, url, name: title, description, inLanguage: locale,
    isPartOf: { '@id': `${SITE_URL}/#website` }, about: { '@id': `${SITE_URL}/#station` },
    primaryImageOfPage: { '@type': 'ImageObject', url: image },
  };
  const graph: Record<string, unknown>[] = [station, {
    '@type': 'WebSite', '@id': `${SITE_URL}/#website`, url: `${SITE_URL}/`,
    name: messages.seo.siteName, alternateName: ['Rayan FM', 'Rayan Radio', 'إذاعة الريان'],
    description: messages.seo.baseDescription, inLanguage: ['ar', 'en'], publisher: { '@id': `${SITE_URL}/#station` },
  }, webpage, {
    '@type': 'BroadcastService', '@id': `${SITE_URL}/#broadcast`,
    name: 'Rayan FM 90.2', broadcaster: { '@id': `${SITE_URL}/#station` }, inLanguage: 'ar',
    broadcastFrequency: { '@type': 'BroadcastFrequencySpecification', broadcastFrequencyValue: 90.2, broadcastSignalModulation: 'FM' },
    potentialAction: { '@type': 'ListenAction', target: SITE_URL + localizedPath('/', locale) },
  }];
  if (program) {
    const programId = `${url}#program`;
    webpage.mainEntity = { '@id': programId };
    graph.push({ '@type': 'RadioSeries', '@id': programId, url,
      name: locale === 'en' ? program.titleEn : program.title,
      description: fullDescription, image, inLanguage: 'ar', genre: program.category,
      keywords: locale === 'en' ? program.tagsEn : program.tags,
      mainEntityOfPage: { '@id': `${url}#webpage` },
      productionCompany: { '@id': `${SITE_URL}/#station` },
    });
  }
  // The YouTube catalog loads after the visitor accepts its privacy notice.
  // Do not advertise the old static program list as this page's video catalog.
  if (clean !== '/' && !noindex) {
    const crumbs = [{ name: messages.nav.home, item: SITE_URL + localizedPath('/', locale) }];
    if (program) crumbs.push({ name: messages.nav.programs, item: SITE_URL + localizedPath('/programs', locale) });
    crumbs.push({ name: program ? (locale === 'en' ? program.titleEn : program.title) : title.split(' - ')[0], item: url });
    graph.push({ '@type': 'BreadcrumbList', '@id': `${url}#breadcrumbs`, itemListElement: crumbs.map((item, index) => ({ '@type': 'ListItem', position: index + 1, ...item })) });
    webpage.breadcrumb = { '@id': `${url}#breadcrumbs` };
  }
  return { title, description, ogTitle, ogDescription, url, image, imageAlt, imageWidth: program ? undefined : 1200, imageHeight: program ? undefined : 630, noindex, graph, alternates: [
    { hreflang: 'ar', href: SITE_URL + localizedPath(clean, 'ar') },
    { hreflang: 'en', href: SITE_URL + localizedPath(clean, 'en') },
    { hreflang: 'x-default', href: SITE_URL + localizedPath(clean, 'ar') },
  ] };
}

export type PageSeo = ReturnType<typeof pageSeo>;
