import { NEWS_FEEDS } from './news-discovery.mjs';

const labels = {
  ar: { title: 'تغذية الأخبار RSS', hint: 'انسخ رابط التغذية وأضفه إلى قارئ الأخبار المفضّل لديك.', copy: 'نسخ الرابط', open: 'فتح XML', copied: 'تم نسخ رابط التغذية.', manual: 'تعذّر النسخ تلقائياً. انسخ الرابط المحدد يدوياً.' },
  en: { title: 'News RSS feed', hint: 'Copy a feed URL into your preferred RSS reader.', copy: 'Copy link', open: 'Open XML', copied: 'Feed URL copied.', manual: 'Automatic copying is unavailable. Copy the selected URL manually.' },
};
export function newsRssOptions(locale) {
  const language = locale === 'ar' ? 'ar' : 'en';
  return {
    ...labels[language],
    feeds: [language, language === 'ar' ? 'en' : 'ar'].map(code => ({
      code, label: code === 'ar' ? 'العربية' : 'English',
      url: NEWS_FEEDS[code], path: '/news/rss.xml' + (code === 'en' ? '?lang=en' : ''),
    })),
  };
}

export function renderNewsRss(locale) {
  const copy = newsRssOptions(locale);
  return `<details class="news-rss-subscribe" data-news-rss><summary class="news-rss news-rss-button"><svg class="news-rss-icon" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M5 11a8 8 0 0 1 8 8M5 4a15 15 0 0 1 15 15"/><circle cx="5" cy="19" r="1" fill="currentColor"/></svg><span>${copy.title}</span></summary><div class="news-rss-panel"><p>${copy.hint}</p>${copy.feeds.map(feed => `<div class="news-rss-row" role="group" aria-label="${feed.label}"><label lang="${feed.code}"><span>${feed.label}</span><input dir="ltr" type="text" readonly value="${feed.url}"></label><div class="news-rss-actions"><button type="button" class="news-rss-copy" data-news-rss-copy>${copy.copy}</button><a class="news-rss-open" href="${feed.url}" target="_blank" rel="noopener noreferrer">${copy.open}</a></div></div>`).join('')}<p class="news-rss-feedback" role="status" data-news-rss-feedback></p></div></details>`;
}
