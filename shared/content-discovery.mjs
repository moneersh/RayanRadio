// Fixed public topics only. Recruitment applications and CMS URLs are never feeds.
export { NEWS_WEBSUB_HUB as CONTENT_WEBSUB_HUB } from './news-discovery.mjs';
export const CONTENT_FEEDS = Object.freeze({
  ar: 'https://rayanfm.net/content-updates.xml',
  en: 'https://rayanfm.net/content-updates.xml?lang=en',
});
