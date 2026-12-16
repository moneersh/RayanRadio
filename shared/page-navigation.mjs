// Shared public navigation copy and server-rendered equivalent.
const COPY = {
  en: {
    programs: ['Explore Our Programs', 'Discover our presenters, radio programs and broadcast schedules.', ['/programs/', 'View All Programs']],
    about: ['About Radio', 'Learn about Rayan FM, our mission, editorial principles and team.', ['/about/', 'About Radio']],
    live: ['Listen Live', 'Listen to the current Rayan FM 90.2 broadcast from anywhere.', ['/live/', 'Listen Live']],
    news: ['See Our News', 'Station news, announcements and stories from our community.', ['/news/', 'See Our News']],
    contact: ['Contact Us', 'Get in touch with our team to share your questions, suggestions or inquiries.', ['/contact/', 'Contact Us']],
    careers: ['Careers & Opportunities', 'Explore employment, volunteering, training and freelance opportunities at Rayan FM.', ['/careers/', 'Explore Careers']],
    policies: ['Privacy & Terms', 'Learn how Rayan FM handles your information and the terms of using our website.', ['/privacy-policy/', 'Privacy Policy'], ['/terms-of-service/', 'Terms and Conditions']],
    home: ['Return to Home', 'Explore our latest news, radio programs and live broadcasts.', ['/', 'Return to Home']],
  },
  ar: {
    programs: ['استكشف برامجنا', 'تعرّف إلى مقدّمي البرامج الإذاعية ومواعيد بثها على إذاعة الريّان.', ['/programs/', 'عرض جميع البرامج']],
    about: ['حول الإذاعة', 'تعرّف إلى إذاعة الريّان ورسالتها ومبادئها التحريرية وفريق عملها.', ['/about/', 'حول الإذاعة']],
    live: ['البث المباشر', 'استمع إلى البث المباشر لإذاعة الريّان 90.2 من أي مكان.', ['/live/', 'البث المباشر']],
    news: ['اطّلع على أخبارنا', 'آخر أخبار الإذاعة وإعلاناتها وقصص مجتمعنا.', ['/news/', 'اطّلع على أخبارنا']],
    contact: ['اتصل بنا', 'تواصل مع فريقنا لمشاركة أسئلتك ومقترحاتك واستفساراتك.', ['/contact/', 'اتصل بنا']],
    careers: ['فرص العمل والتطوع', 'اكتشف فرص العمل والتطوع والتدريب والعمل الحر في إذاعة الريّان.', ['/careers/', 'استكشف الفرص']],
    policies: ['الخصوصية والشروط', 'تعرّف إلى كيفية تعامل إذاعة الريّان مع معلوماتك وشروط استخدام الموقع.', ['/privacy-policy/', 'سياسة الخصوصية'], ['/terms-of-service/', 'الشروط والأحكام']],
    home: ['العودة إلى الرئيسية', 'استكشف آخر الأخبار والبرامج الإذاعية والبث المباشر.', ['/', 'العودة إلى الرئيسية']],
  },
};
export function pageNavigation(destination, language) {
  const locale = language === 'en' ? 'en' : 'ar';
  const [title, description, ...links] = COPY[locale][destination];
  return { title, description, links: links.map(([path, label]) => ({
    label, href: path === '/news/' ? (locale === 'en' ? '/news/?lang=en' : path) : (locale === 'en' ? '/en' + path : path),
  })) };
}
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
export function renderPageNavigation(destination, locale) {
  const { title, description, links } = pageNavigation(destination, locale);
  return `<section class="page-navigation" dir="${locale === 'en' ? 'ltr' : 'rtl'}" aria-label="${escape(title)}"><div class="page-navigation-inner"><div class="page-navigation-copy"><h2>${escape(title)}</h2><p>${escape(description)}</p></div><div class="page-navigation-actions">${links.map(({label,href}) => `<a class="page-navigation-link" href="${escape(href)}">${escape(label)}<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><path d="m9 5 7 7-7 7"/></svg></a>`).join('')}</div></div></section>`;
}
export const PAGE_NAVIGATION_STYLES = `
.page-navigation{background:#fff;border-top:1px solid #dee5f3;padding-block:40px}
.page-navigation .page-navigation-inner{width:min(1280px,100%);margin-inline:auto;padding-inline:24px;display:flex;flex-direction:row;align-items:center;justify-content:space-between;gap:20px;box-sizing:border-box}
.page-navigation .page-navigation-copy{min-width:0}
.page-navigation .page-navigation-copy h2{margin:0;color:#25397c;font-size:24px;font-weight:800;line-height:1.4}
.page-navigation .page-navigation-copy p{margin:8px 0 0;color:rgb(37 57 124 / 65%);font-size:14px;line-height:1.75rem}
.page-navigation .page-navigation-actions{display:flex;flex-wrap:wrap;align-items:center;gap:12px;flex-shrink:0;max-width:100%}
.page-navigation a.page-navigation-link{display:inline-flex;align-items:center;gap:8px;min-height:46px;padding:10px 18px;border:1px solid #cfd9ec;border-radius:12px;color:#25397c;background:#f5f7fc;font-size:14px;font-weight:800;line-height:1.5;text-decoration:none}
.page-navigation a.page-navigation-link:hover{border-color:#f57e20;background:#fff0e4}
.page-navigation a.page-navigation-link:focus-visible{outline:2px solid #f57e20;outline-offset:4px}
.page-navigation .page-navigation-link svg{flex-shrink:0}
.page-navigation[dir="rtl"] .page-navigation-link svg{transform:rotate(180deg)}
@media(max-width:639px){.page-navigation .page-navigation-inner{flex-direction:column;align-items:flex-start;padding-inline:20px}.page-navigation .page-navigation-actions{flex-shrink:1}}
`;
