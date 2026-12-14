import { CONTENT_FEEDS, CONTENT_WEBSUB_HUB } from '../../shared/content-discovery.mjs';
import { articleMarkdownPlainText } from '../../shared/article-markdown.mjs';
import { staffProfilePath } from '../../shared/staff-profile.mjs';
import { teamDirectoryPath } from '../../shared/team-directory.mjs';

const SITE = 'https://rayanfm.net';
const PATH = '/content-updates.xml';
const MAX_ITEMS_PER_TYPE = 100;
const MAX_FEED_BYTES = 1048576;
const slug = value => typeof value === 'string' && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 100;
const opportunitySlug = value => slug(value) && !['success', 'privacy', 'sitemap'].includes(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const escape = value => String(value ?? '').replace(/[&<>"']/g, character => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[character]);
const savedDate = (value, now) => {
  if (value === undefined || value === null || value === '') return null;
  const date = new Date(value);
  return Number.isFinite(date.getTime()) && date.getTime() > 0 && date.getTime() <= now ? date.toISOString() : null;
};
const latest = (values, now) => values.map(value => savedDate(value, now)).filter(Boolean).sort().at(-1) || null;
const translated = (item, key, locale) => String(locale === 'en' ? item[`${key}En`] || item[key] || '' : item[key] || item[`${key}En`] || '');
const opportunityText = (item, key, locale) => String(locale === 'ar' ? item[`${key}_ar`] || item[key] || '' : item[key] || item[`${key}_ar`] || '');
const plain = (value, maximum = 1600) => {
  const text = String(value ?? '');
  if (text.length > 80000 || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(text)) throw Error('invalid_public_feed_text');
  return Array.from(text.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim()).slice(0, maximum).join('');
};
const markdownPlain = value => { plain(value); return articleMarkdownPlainText(value); };
const copy = {
  ar: { title: 'الريان FM · البرامج والفريق والفرص', description: 'جديد برامج إذاعة الريان وفريقها وفرص العمل والتطوع والتدريب المنشورة.', programs: 'برامج إذاعة الريان', team: 'فريق إذاعة الريان', careers: 'فرص العمل والتطوع', careersIntro: 'اكتشف فرص العمل والتطوع والتدريب والعمل الحر في إذاعة الريان، وتعرّف إلى متطلبات الفرص المتاحة وكيفية التقديم.' },
  en: { title: 'Rayan FM · Programs, Team and Opportunities', description: 'New and updated Rayan FM radio programs, public team profiles and published employment, volunteering and training opportunities.', programs: 'Rayan FM radio programs', team: 'The Rayan FM team', careers: 'Careers & Opportunities', careersIntro: 'Explore employment, volunteering, internships and freelance opportunities at Rayan FM, with current requirements and application details.' },
};
const programFields = ['slug', 'title', 'titleEn', 'description', 'descriptionEn', 'host', 'hostEn', 'schedule', 'scheduleEn', 'updatedAt'];
const opportunityFields = ['slug', 'title', 'title_ar', 'description', 'description_ar', 'updated_at', 'published_at', 'application_deadline'];
const pick = (item, fields) => Object.fromEntries(fields.filter(key => item[key] !== undefined).map(key => [key, item[key]]));

/** One public snapshot serves both languages; private recruitment records are never queried. */
export async function readContentFeedSnapshot(programsStore, hrStore, { now = Date.now, contentStore } = {}) {
  const at = now();
  const [source, opportunities, careersUpdatedAt, staff] = await Promise.all([
    programsStore.data({ publicOnly: true, origin: SITE }), hrStore.publicList(), hrStore.publicUpdatedAt(),
    contentStore ? contentStore.publicData(SITE) : null,
  ]);
  if (!object(source) || !Array.isArray(source.programs) || !object(source.page) || !Array.isArray(opportunities)) throw Error('content_feed_source_unavailable');
  const programs = source.programs.filter(item => object(item) && item.isActive === true);
  if (programs.some(item => !slug(item.slug) || !translated(item, 'title', 'ar').trim())) throw Error('invalid_public_program');
  const positions = opportunities.filter(item => object(item) && item.status === 'published'
    && (!item.application_deadline || Number.isFinite(Date.parse(item.application_deadline)) && Date.parse(item.application_deadline) > at));
  if (positions.some(item => !opportunitySlug(item.slug) || !opportunityText(item, 'title', 'ar').trim())) throw Error('invalid_public_opportunity');
  if (contentStore && (!object(staff) || !object(staff.teamInfo) || !object(staff.metadata) || !Array.isArray(staff.members))) throw Error('content_feed_staff_unavailable');
  const members = staff ? staff.members.filter(item => object(item) && item.active !== false && item.deleted !== true) : [];
  if (members.some(item => typeof item.id !== 'string' || !/^[A-Za-z0-9_-]{1,80}$/.test(item.id)
    || !['nameAr', 'nameEn', 'positionAr', 'positionEn'].every(key => typeof item[key] === 'string')
    || !object(item.bio) || typeof item.bio.ar !== 'string' || typeof item.bio.en !== 'string')) throw Error('invalid_public_staff');
  return {
    programs: programs.map(item => pick(item, programFields)),
    page: pick(source.page, ['title', 'titleEn', 'description', 'descriptionEn', 'note', 'noteEn', 'updatedAt']),
    programsUpdatedAt: latest([source.updatedAt, source.page.updatedAt, ...programs.map(item => item.updatedAt)], at),
    opportunities: positions.map(item => pick(item, opportunityFields)), careersUpdatedAt: savedDate(careersUpdatedAt, at),
    ...(staff ? { members: members.map(item => ({ ...pick(item, ['id', 'nameAr', 'nameEn', 'positionAr', 'positionEn', 'updatedAt', 'profileSlug', 'profileAliases']), bio: pick(item.bio, ['ar', 'en']) })),
      team: pick(staff.teamInfo, ['titleAr', 'titleEn', 'descriptionAr', 'descriptionEn']), staffUpdatedAt: latest([staff.metadata.lastUpdated, ...members.map(member => member.updatedAt)], at) } : {}),
  };
}

function failure(request, status) {
  return new Response(request.method === 'HEAD' ? null : 'Public content updates are unavailable.', { status, headers: {
    'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff',
    'X-Robots-Tag': 'noindex, nofollow', ...(status === 503 ? { 'Retry-After': '60' } : {}), ...(status === 405 ? { Allow: 'GET, HEAD' } : {}),
  } });
}

function route(request) {
  const url = new URL(request.url);
  if (!['rayanfm.net', 'www.rayanfm.net'].includes(url.hostname) || url.pathname !== PATH) return { response: failure(request, 404) };
  if (!['GET', 'HEAD'].includes(request.method)) return { response: failure(request, 405) };
  if ([...url.searchParams.keys()].some(key => key !== 'lang') || url.searchParams.getAll('lang').length > 1
    || url.searchParams.has('lang') && !['ar', 'en'].includes(url.searchParams.get('lang'))) return { response: failure(request, 400) };
  const locale = url.searchParams.get('lang') === 'en' ? 'en' : 'ar';
  if (url.hostname !== 'rayanfm.net' || url.searchParams.get('lang') === 'ar') return { response: new Response(null, {
    status: 308, headers: { Location: CONTENT_FEEDS[locale], 'Cache-Control': 'public, max-age=0, must-revalidate' },
  }) };
  return { locale };
}

function rss(snapshot, locale, now) {
  if (!object(snapshot) || !Array.isArray(snapshot.programs) || !object(snapshot.page) || !Array.isArray(snapshot.opportunities)
    || snapshot.members !== undefined && !Array.isArray(snapshot.members)) throw Error('invalid_feed_snapshot');
  const t = copy[locale], prefix = locale === 'en' ? '/en' : '';
  const recent = (items, date, key = 'slug') => [...items].sort((a, b) => (Date.parse(b[date]) || 0) - (Date.parse(a[date]) || 0) || a[key].localeCompare(b[key])).slice(0, MAX_ITEMS_PER_TYPE);
  const items = [
    { title: translated(snapshot.page, 'title', locale) || t.programs, url: `${SITE}${prefix}/programs/`,
      description: [translated(snapshot.page, 'description', locale), translated(snapshot.page, 'note', locale)].filter(Boolean).map(markdownPlain).join('\n\n'), updatedAt: snapshot.programsUpdatedAt },
    { title: t.careers, url: `${SITE}${prefix}/careers/`, description: t.careersIntro, updatedAt: snapshot.careersUpdatedAt },
    ...recent(snapshot.programs, 'updatedAt').map(item => ({ title: translated(item, 'title', locale), url: `${SITE}${prefix}/programs/${encodeURIComponent(item.slug)}/`,
      description: [markdownPlain(translated(item, 'description', locale)), translated(item, 'host', locale), translated(item, 'schedule', locale)].filter(Boolean).join('\n\n'), updatedAt: item.updatedAt })),
    ...recent(snapshot.opportunities, 'updated_at').map(item => ({ title: opportunityText(item, 'title', locale), url: `${SITE}${prefix}/careers/${encodeURIComponent(item.slug)}/`,
      description: opportunityText(item, 'description', locale), updatedAt: item.updated_at || item.published_at })),
    ...(snapshot.team ? [{ title: snapshot.team[`title${locale === 'ar' ? 'Ar' : 'En'}`] || t.team, url: SITE + teamDirectoryPath(locale),
      description: markdownPlain(snapshot.team[`description${locale === 'ar' ? 'Ar' : 'En'}`] || ''), updatedAt: snapshot.staffUpdatedAt }] : []),
    ...recent(snapshot.members || [], 'updatedAt', 'id').map(item => ({ title: item[`name${locale === 'ar' ? 'Ar' : 'En'}`] || item.nameAr || item.nameEn,
      url: SITE + staffProfilePath(item, locale), description: [item[`position${locale === 'ar' ? 'Ar' : 'En'}`], markdownPlain(item.bio?.[locale] || '')].filter(Boolean).join('\n\n'), updatedAt: item.updatedAt })),
  ];
  const modified = latest(items.map(item => item.updatedAt), now);
  return `<?xml version="1.0" encoding="UTF-8"?><rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>${t.title}</title><link>${SITE}${prefix}/</link><language>${locale}</language><description>${t.description}</description><atom:link href="${escape(CONTENT_FEEDS[locale])}" rel="self" type="application/rss+xml"/><atom:link href="${CONTENT_WEBSUB_HUB}" rel="hub"/>${modified ? `<lastBuildDate>${new Date(modified).toUTCString()}</lastBuildDate><atom:updated>${modified}</atom:updated>` : ''}${items.map(item => {
    const date = savedDate(item.updatedAt, now);
    return `<item><title>${escape(plain(item.title, 400))}</title><link>${escape(item.url)}</link><guid isPermaLink="true">${escape(item.url)}</guid><description>${escape(plain(item.description))}</description>${date ? `<pubDate>${new Date(date).toUTCString()}</pubDate><atom:updated>${date}</atom:updated>` : ''}</item>`;
  }).join('')}</channel></rss>`;
}

/** RSS contains current public editorial records only, never applicant data. */
export function renderContentFeed(request, snapshot, { now = Date.now } = {}) {
  const { locale, response } = route(request);
  if (response) return response;
  try {
    if (request.signal.aborted) throw Error('cancelled');
    const xml = rss(snapshot, locale, now());
    if (new TextEncoder().encode(xml).byteLength > MAX_FEED_BYTES) throw Error('feed_too_large');
    return new Response(request.method === 'HEAD' ? null : xml, { headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8', 'Cache-Control': 'public, max-age=0, must-revalidate',
      'X-Content-Type-Options': 'nosniff', 'Content-Language': locale,
      Link: `<${CONTENT_WEBSUB_HUB}>; rel="hub", <${CONTENT_FEEDS[locale]}>; rel="self"; type="application/rss+xml"`,
    } });
  } catch { return failure(request, 503); }
}

/** Validate routes before touching D1, then fail closed on a broken source. */
export async function handleContentFeed(request, programsStore, hrStore, { now = Date.now, contentStore } = {}) {
  const { response } = route(request);
  if (response) return response;
  try {
    if (request.signal.aborted) throw Error('cancelled');
    return renderContentFeed(request, await readContentFeedSnapshot(programsStore, hrStore, { now, contentStore }), { now });
  } catch { return failure(request, 503); }
}
