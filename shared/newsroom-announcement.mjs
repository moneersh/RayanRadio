import { articleTextSegments } from './article-links.mjs';

export const NEWSROOM_ANNOUNCEMENT_STYLES = `
.newsroom-banner{border-block-end:1px solid #e2e8f3;background:#fff5eb;color:#25397c;font-family:inherit}
.newsroom-banner-inner{display:flex;align-items:center;gap:14px;width:min(1280px,100%);min-height:54px;margin-inline:auto;padding:8px 24px;box-sizing:border-box}
.newsroom-banner-live{display:inline-flex;align-items:center;justify-content:center;gap:7px;flex:none;min-height:36px;padding:0 12px;border-radius:999px;background:#b91c1c;color:#fff;font-size:11px;font-weight:800;text-decoration:none;white-space:nowrap}
.newsroom-banner-live span{width:6px;height:6px;border-radius:50%;background:#fff}
.newsroom-banner-label{flex:none;color:#9a4210;font-size:12px;font-weight:800;white-space:nowrap}
.newsroom-banner-copy{flex:1;min-width:0;margin:0;color:#25397c;font-size:13px;font-weight:600;line-height:1.8;overflow-wrap:anywhere}
.newsroom-banner-copy a{color:inherit;text-decoration:underline;text-underline-offset:3px}.newsroom-banner-copy bdi{unicode-bidi:isolate}
.newsroom-banner-live:hover{background:#991b1b}.newsroom-banner a:focus-visible{outline:3px solid #25397c;outline-offset:3px}
@media(max-width:639px){.newsroom-banner-inner{flex-wrap:wrap;gap:6px 12px;padding-inline:20px}.newsroom-banner-copy{flex-basis:100%;font-size:12px}.newsroom-banner-live{min-height:36px;font-size:10px}}
`;
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

/** Author text stays literal; only validated HTTP(S) destinations become links. */
export function renderBreakingNewsText(text) {
  return articleTextSegments(text).map(segment => segment.href
    ? `<a href="${escape(segment.href)}" target="_blank" rel="noopener noreferrer" dir="auto"><bdi>${escape(segment.text)}</bdi></a>`
    : escape(segment.text)).join('');
}

export function renderNewsroomAnnouncement(value, locale = 'ar') {
  if (value?.expiresAt != null && (!Number.isFinite(Date.parse(value.expiresAt)) || Date.parse(value.expiresAt) <= Date.now())) return '';
  const english = locale === 'en';
  const text = value?.announcementEnabled ? value[english ? 'announcementEn' : 'announcementAr'] : '';
  if (!text && !value?.liveNow) return '';
  return `<section class="newsroom-banner" dir="${english ? 'ltr' : 'rtl'}" aria-label="${english ? 'Breaking News' : 'الأخبار العاجلة'}"><div class="newsroom-banner-inner">${value.liveNow ? `<a class="newsroom-banner-live" href="${english ? '/en/live/' : '/live/'}"><span aria-hidden="true"></span>${english ? 'LIVE NOW' : 'مباشر الآن'}</a>` : ''}${text ? `<span class="newsroom-banner-label">${english ? 'Breaking News' : 'الأخبار العاجلة'}</span><p class="newsroom-banner-copy" dir="auto">${renderBreakingNewsText(text)}</p>` : ''}</div></section>`;
}
