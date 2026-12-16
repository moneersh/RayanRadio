export interface NewsRssFeed { code: 'ar' | 'en'; label: string; url: string; path: string }
export interface NewsRssOptions {
  title: string; hint: string; copy: string; open: string; copied: string; manual: string; feeds: NewsRssFeed[];
}
export function newsRssOptions(locale: 'ar' | 'en'): NewsRssOptions;
export function renderNewsRss(locale: 'ar' | 'en'): string;
