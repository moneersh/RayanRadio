import { STAFF_PROFILE_ORIGIN, assignStaffProfileSlugs, staffProfileName, staffProfilePath } from './staff-profile.mjs';

export const TEAM_DIRECTORY_COPY = Object.freeze({
  ar: Object.freeze({ heading: 'قابل فريق العمل المميز', description: 'تعرّف على المذيعين والمحررين والمتخصصين الذين يصنعون إذاعة الريان.' }),
  en: Object.freeze({ heading: 'Meet Our Distinguished Team', description: 'Meet the presenters, editors, and specialists behind Rayan Radio.' }),
});

export const teamDirectoryPath = (locale = 'ar') => locale === 'en' ? '/en/team/' : '/team/';

/** Current public employee links only; no independent people or engagement claims. */
export function teamDirectoryMeta(members, locale = 'ar') {
  const language = locale === 'en' ? 'en' : 'ar';
  const copy = TEAM_DIRECTORY_COPY[language];
  const url = STAFF_PROFILE_ORIGIN + teamDirectoryPath(language);
  const published = assignStaffProfileSlugs(members).filter(member => member.active !== false && member.deleted !== true)
    .sort((left, right) => (left.sortOrder || 0) - (right.sortOrder || 0));
  const listId = `${url}#team-directory`;
  const image = `${STAFF_PROFILE_ORIGIN}/assets/logos/rayan-preview.png`;
  return {
    title: `${copy.heading} | ${language === 'en' ? 'Rayan FM' : 'إذاعة الريان'} 90.2`, description: copy.description,
    ogTitle: copy.heading, ogDescription: copy.description, ogType: 'website', url, image,
    imageAlt: language === 'en' ? 'Rayan FM 90.2 logo' : 'شعار إذاعة الريّان 90.2', imageWidth: 1200, imageHeight: 630,
    noindex: false,
    alternates: [
      { hreflang: 'ar', href: STAFF_PROFILE_ORIGIN + teamDirectoryPath('ar') },
      { hreflang: 'en', href: STAFF_PROFILE_ORIGIN + teamDirectoryPath('en') },
      { hreflang: 'x-default', href: STAFF_PROFILE_ORIGIN + teamDirectoryPath('ar') },
    ],
    graph: [{
      '@type': 'CollectionPage', '@id': `${url}#webpage`, url, name: copy.heading, description: copy.description,
      inLanguage: language, isPartOf: { '@id': `${STAFF_PROFILE_ORIGIN}/#website` }, about: { '@id': `${STAFF_PROFILE_ORIGIN}/#station` },
      mainEntity: { '@id': listId }, publisher: { '@id': `${STAFF_PROFILE_ORIGIN}/#station` },
      primaryImageOfPage: { '@type': 'ImageObject', url: image }, isAccessibleForFree: true,
    }, {
      '@type': 'ItemList', '@id': listId, name: copy.heading, numberOfItems: published.length,
      itemListElement: published.map((member, index) => ({ '@type': 'ListItem', position: index + 1,
        name: staffProfileName(member, language), url: STAFF_PROFILE_ORIGIN + staffProfilePath(member, language) })),
    }],
  };
}
