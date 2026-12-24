/** Shared station channels and community footer for Vue and public News HTML. */
export const FOOTER_CHANNELS = Object.freeze([
  {
    key: 'facebook', name: 'Facebook', url: 'https://www.facebook.com/RayanFMRadio',
    path: 'M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073Z',
  },
  {
    key: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/rayanfm.90.2/', outline: true,
    path: 'M7 3h10a4 4 0 0 1 4 4v10a4 4 0 0 1-4 4H7a4 4 0 0 1-4-4V7a4 4 0 0 1 4-4Zm9 9a4 4 0 1 1-8 0 4 4 0 0 1 8 0Zm1.5-5.5h.01',
  },
  {
    key: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/@RayanFMRadio',
    path: 'M23.498 6.186a3.016 3.016 0 0 0-2.122-2.136C19.505 3.545 12 3.545 12 3.545s-7.505 0-9.377.505A3.017 3.017 0 0 0 .502 6.186C0 8.07 0 12 0 12s0 3.93.502 5.814a3.016 3.016 0 0 0 2.122 2.136c1.871.505 9.376.505 9.376.505s7.505 0 9.377-.505a3.015 3.015 0 0 0 2.122-2.136C24 15.93 24 12 24 12s0-3.93-.502-5.814ZM9.545 15.568V8.432L15.818 12l-6.273 3.568Z',
  },
  {
    key: 'google', name: 'Google Profile', url: 'https://profile.google/@rayanfm.90.2',
    path: 'M12 10.2v3.92h6.44c-.26 1.67-1.95 4.9-6.44 4.9-3.88 0-7.05-3.21-7.05-7.17S8.12 4.68 12 4.68c2.21 0 3.69.94 4.54 1.75l3.09-2.98C17.66 1.6 15.1.5 12 .5 5.65.5.5 5.65.5 12S5.65 23.5 12 23.5c6.63 0 11.03-4.66 11.03-11.22 0-.75-.08-1.32-.18-1.88H12Z',
  },
  {
    key: 'x', name: 'X', url: 'https://x.com/RayanFMRadio',
    path: 'M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.64 7.584H.47l8.6-9.835L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z',
  },
  {
    key: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com/@rayanfmradio',
    path: 'M12.525.02c1.31-.02 2.61-.01 3.91-.02.08 1.53.63 3.09 1.75 4.17 1.12 1.11 2.7 1.62 4.24 1.79v4.03c-1.44-.05-2.89-.35-4.2-.97-.57-.26-1.1-.59-1.62-.93-.01 2.92.01 5.84-.02 8.75-.08 1.4-.54 2.79-1.35 3.94-1.31 1.92-3.58 3.17-5.91 3.21-1.43.08-2.86-.31-4.08-1.03-2.02-1.19-3.44-3.37-3.65-5.71-.02-.5-.03-1-.01-1.49.18-1.9 1.12-3.72 2.58-4.96 1.66-1.44 3.98-2.13 6.15-1.72.02 1.48-.04 2.96-.04 4.44-.99-.32-2.15-.23-3.02.37-.63.41-1.11 1.04-1.36 1.75-.21.51-.15 1.07-.14 1.61.24 1.64 1.82 3.02 3.5 2.87 1.11-.01 2.17-.65 2.75-1.59.19-.33.4-.67.41-1.06.1-1.79.06-3.57.07-5.36.01-4.03-.01-8.05.02-12.08Z',
  },
  {
    key: 'whatsappChannel', name: 'WhatsApp Channel', url: 'https://whatsapp.com/channel/0029Vb8MaOv9xVJWrdfgYd2l',
    path: 'M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 0 1-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 0 1-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 0 1 2.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0 0 12.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 0 0 5.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893A11.821 11.821 0 0 0 20.891 3.488',
  },
  {
    key: 'linkedin', name: 'LinkedIn', url: 'https://www.linkedin.com/company/rayanfm/posts/',
    path: 'M5.37 5.94a2.18 2.18 0 1 0 0-4.36 2.18 2.18 0 0 0 0 4.36ZM3.5 8h3.74v13H3.5V8Zm6.17 0h3.58v1.78h.05A3.94 3.94 0 0 1 16.84 7.8c3.78 0 4.48 2.49 4.48 5.73V21h-3.73v-6.62c0-1.58-.03-3.61-2.2-3.61-2.21 0-2.55 1.72-2.55 3.5V21H9.67V8Z',
  },
  {
    key: 'telegram', name: 'Telegram', url: 'https://t.me/RayanFM902',
    path: 'M21.5 4.4 2.9 11.6c-1 .4-1 1.7 0 2.1l4.3 1.4 1.6 5.1c.3.9 1.4 1 1.9.2l2.1-3 4.3 3.1c.7.5 1.7.1 1.9-.8l3.4-14.3c.2-1-.8-1.8-1.9-1.4ZM8.8 14.4l8.9-6.8-6.8 7.9-.2 3.3-1.9-4.4Z',
  },
].map(channel => Object.freeze(channel)));

export const FOOTER_PRIMARY_KEYS = Object.freeze(['facebook', 'instagram', 'youtube']);
export const FOOTER_SECONDARY_KEYS = Object.freeze(['tiktok', 'whatsappChannel', 'linkedin']);
export const FOOTER_TERTIARY_KEYS = Object.freeze(['google', 'x', 'telegram']);
export const FOOTER_SHARE_ICON_PATH = 'M12 16V3m-5 5 5-5 5 5M5 13v6a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-6';

export const FOOTER_COMMUNITY_COPY = Object.freeze({
  ar: {
    eyebrow: 'مجتمع الريّان',
    title: 'الريّان أقرب إليك',
    description: 'أخبارنا، كواليسنا وحلقات برامجنا… تابعنا على منصاتك المفضلة.',
    more: 'وتجدنا أيضاً على',
    sharing: {
      share: 'مشاركة', shareAll: 'مشاركة الكل', shareChannel: 'مشاركة {channel}',
      title: 'قنوات الريّان', copied: 'تم نسخ الرابط', copiedAll: 'تم نسخ جميع الروابط',
      shared: 'تمت المشاركة', failed: 'تعذرت المشاركة. حاول مرة أخرى.',
    },
    actions: {
      facebook: 'تابع أخبار الإذاعة', instagram: 'شاهد الكواليس واللحظات', youtube: 'شاهد برامجنا وحلقاتنا',
      google: 'زر ملفنا على Google', x: 'تابع جديدنا', tiktok: 'شاهد مقاطعنا',
      whatsappChannel: 'انضم إلى قناتنا', linkedin: 'تواصل معنا مهنياً', telegram: 'انضم إلى قناة الإذاعة',
    },
  },
  en: {
    eyebrow: 'THE RAYAN COMMUNITY',
    title: 'Stay close to Rayan',
    description: 'Our news, studio moments and program episodes, wherever you like to connect.',
    more: 'You can also find us on',
    sharing: {
      share: 'Share', shareAll: 'Share all', shareChannel: 'Share {channel}',
      title: 'Rayan FM channels', copied: 'Link copied', copiedAll: 'All links copied',
      shared: 'Shared', failed: 'Unable to share. Please try again.',
    },
    actions: {
      facebook: 'Follow station news', instagram: 'See moments from the studio', youtube: 'Watch our programs & episodes',
      google: 'Visit our Google profile', x: 'Follow our updates', tiktok: 'Watch our clips',
      whatsappChannel: 'Join our channel', linkedin: 'Connect with Rayan', telegram: 'Join the station channel',
    },
  },
});

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const icon = channel => `<svg class="social-icon" width="28" height="28" viewBox="0 0 24 24" fill="${channel.outline ? 'none' : 'currentColor'}"${channel.outline ? ' stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"' : ''} aria-hidden="true"><path d="${escape(channel.path)}"/></svg>`;
const shareButton = (key, copy, name = '') => {
  const label = key === 'all' ? copy.shareAll : copy.shareChannel.replace('{channel}', name);
  return `<button class="footer-share-button${key === 'all' ? ' footer-share-all' : ''}" type="button" data-footer-share="${escape(key)}" aria-label="${escape(label)}" title="${escape(label)}"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${FOOTER_SHARE_ICON_PATH}"/></svg><span data-footer-share-label>${escape(key === 'all' ? copy.shareAll : copy.share)}</span></button>`;
};

/** Render configured public profiles; a supplied URL map omits unconfigured links. */
export function renderFooterCommunity(locale = 'ar', urls) {
  const language = locale === 'en' ? 'en' : 'ar';
  const copy = FOOTER_COMMUNITY_COPY[language];
  const channels = FOOTER_CHANNELS.flatMap(channel => {
    const value = urls === undefined ? channel.url : urls?.[channel.key];
    if (typeof value !== 'string' || !value.trim()) return [];
    const url = value.trim();
    try {
      const parsed = new globalThis.URL(url);
      if (parsed.protocol !== 'https:' || parsed.username || parsed.password) return [];
    } catch { return []; }
    return [{ ...channel, url }];
  });
  const channelsByKey = new Map(channels.map(channel => [channel.key, channel]));
  const renderLink = (channel, tier) => {
    const content = `${icon(channel)}<span class="social-copy"><strong class="social-name" dir="ltr">${escape(channel.name)}</strong><span class="social-action">${escape(copy.actions[channel.key])}</span></span>`;
    return `<div class="social-card social-card--${tier}"><a class="social-link social-link--${tier}" data-platform="${escape(channel.key)}" href="${escape(channel.url)}" aria-label="${escape(channel.name)}" title="${escape(channel.name)}" target="_blank" rel="noopener noreferrer">${content}</a>${shareButton(channel.key, copy.sharing, channel.name)}</div>`;
  };
  const renderTier = (keys, tier) => {
    const links = keys.flatMap(key => {
      const channel = channelsByKey.get(key);
      return channel ? [renderLink(channel, tier)] : [];
    }).join('');
    return links ? `<div class="footer-${tier}-links">${links}</div>` : '';
  };
  const primary = renderTier(FOOTER_PRIMARY_KEYS, 'primary');
  const secondary = renderTier(FOOTER_SECONDARY_KEYS, 'secondary');
  const tertiary = renderTier(FOOTER_TERTIARY_KEYS, 'tertiary');
  return `<section class="footer-community" data-footer-locale="${language}" aria-labelledby="footer-social-title" dir="${language === 'ar' ? 'rtl' : 'ltr'}"><div class="footer-community-inner container mx-auto"><div class="footer-community-header"><div class="footer-community-heading"><p class="footer-community-eyebrow">${escape(copy.eyebrow)}</p><h2 id="footer-social-title">${escape(copy.title)}</h2><p class="footer-community-description">${escape(copy.description)}</p></div>${shareButton('all', copy.sharing)}</div>${primary}${secondary || tertiary ? `<div class="footer-other-channels"><p class="footer-more-label">${escape(copy.more)}</p>${secondary}${tertiary}</div>` : ''}<p class="footer-share-status" data-footer-share-status role="status" aria-live="polite" aria-atomic="true" hidden></p></div></section>`;
}

export const FOOTER_COMMUNITY_STYLES = `
.site-footer .footer-community{color:#fff;background:linear-gradient(115deg,#182b67 0%,#25397c 48%,#1a4d9f 100%);border-bottom:1px solid rgb(255 255 255 / 14%)}
.site-footer .footer-community,.site-footer .footer-community *{box-sizing:border-box}
.site-footer .footer-community-inner{width:100%;max-width:1280px;margin-inline:auto;padding:52px 24px}
.site-footer .footer-community-header{display:flex;align-items:flex-end;justify-content:space-between;gap:20px;margin-bottom:28px}
.site-footer .footer-community-heading{max-width:680px;min-width:0}
.site-footer .footer-community-eyebrow{display:flex;align-items:center;gap:10px;margin:0 0 10px;color:#ffb47b;font-size:11px;font-weight:800;line-height:1.6;letter-spacing:.12em}
.site-footer .footer-community-eyebrow::before{content:'';width:26px;height:3px;flex-shrink:0;border-radius:2px;background:#f57e20}
.site-footer .footer-community[dir=rtl] .footer-community-eyebrow{letter-spacing:0}
.site-footer .footer-community-heading h2{margin:0;color:#fff;font-size:36px;font-weight:800;line-height:1.35;letter-spacing:-.02em}
.site-footer .footer-community-description{margin:12px 0 0;color:#dce5f7;font-size:15px;line-height:1.9}
.site-footer .footer-primary-links,.site-footer .footer-secondary-links,.site-footer .footer-tertiary-links{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;min-width:0;width:100%}
.site-footer .footer-community .social-card{display:flex;align-items:stretch;min-width:0;border:1px solid rgb(255 255 255 / 90%);border-radius:18px;background:#fff;box-shadow:0 8px 24px rgb(8 22 62 / 10%);transition:background 180ms ease,border-color 180ms ease,transform 180ms ease}
.site-footer .footer-community .social-link{display:flex;align-items:center;justify-content:flex-start;flex:1;gap:16px;min-width:0;width:auto;height:auto;max-width:100%;border:0;border-radius:inherit;color:#25397c;background:transparent;box-shadow:none;font-family:inherit;text-decoration:none;cursor:pointer}
.site-footer .footer-community .social-link--primary{min-height:92px;padding:18px 20px}
.site-footer .footer-community .social-link>svg{display:block;width:48px;height:48px;flex-shrink:0;padding:11px;border-radius:13px;fill:currentColor;stroke:none;color:#25397c;background:#edf1fa}
.site-footer .footer-community .social-link[data-platform=facebook]>svg{color:#1877f2;background:#edf4ff}
.site-footer .footer-community .social-link[data-platform=instagram]>svg{color:#bf2f83;background:#fff0f7}
.site-footer .footer-community .social-link[data-platform=youtube]>svg{color:#df2025;background:#fff0f0}
.site-footer .footer-community .social-link[data-platform=tiktok]>svg{color:#141414;background:#f1f2f5}
.site-footer .footer-community .social-link[data-platform=whatsappChannel]>svg{color:#128c57;background:#eaf8f0}
.site-footer .footer-community .social-link[data-platform=linkedin]>svg{color:#0a66c2;background:#edf4ff}
.site-footer .footer-community .social-link[data-platform=google]>svg{color:#4285f4;background:#edf4ff}
.site-footer .footer-community .social-link[data-platform=x]>svg{color:#25397c;background:#edf1fa}
.site-footer .footer-community .social-link[data-platform=telegram]>svg{color:#229ed9;background:#ecf7fc}
.site-footer .footer-community .social-copy{display:flex;flex-direction:column;align-items:flex-start;gap:5px;min-width:0;text-align:start}
.site-footer .footer-community .social-name{display:block;color:#25397c;font-family:Inter,'Segoe UI',sans-serif;font-size:20px;font-weight:800;line-height:1.3}
.site-footer .footer-community .social-action{display:block;color:#526485;font-size:12px;font-weight:600;line-height:1.65;overflow-wrap:anywhere}
.site-footer .footer-community .social-card:hover{border-color:#ffb47b;background:#f8faff;transform:translateY(-2px)}
.site-footer .footer-community .social-link:hover{color:#25397c}
.site-footer .footer-other-channels{display:grid;gap:12px;margin-top:24px}
.site-footer .footer-more-label{margin:0;color:#dce5f7;font-size:12px;font-weight:600;line-height:1.8}
.site-footer .footer-community .social-card--secondary{border-radius:16px}
.site-footer .footer-community .social-card--tertiary{border-radius:14px}
.site-footer .footer-community .social-link--secondary{gap:12px;min-height:80px;padding:14px 18px;border-radius:16px}
.site-footer .footer-community .social-link--secondary>svg{width:40px;height:40px;padding:9px;border-radius:11px}
.site-footer .footer-community .social-link--secondary .social-copy{gap:4px}
.site-footer .footer-community .social-link--secondary .social-name{font-size:17px;font-weight:700}
.site-footer .footer-community .social-link--secondary .social-action{font-size:11.5px}
.site-footer .footer-community .social-link--tertiary{gap:10px;min-height:64px;padding:10px 14px;border-radius:14px}
.site-footer .footer-community .social-link--tertiary>svg{width:32px;height:32px;padding:7px;border-radius:9px}
.site-footer .footer-community .social-link--tertiary .social-copy{gap:3px}
.site-footer .footer-community .social-link--tertiary .social-name{font-size:14px;font-weight:700}
.site-footer .footer-community .social-link--tertiary .social-action{font-size:11px}
.site-footer .footer-community .social-link[data-platform=instagram]>svg{fill:none;stroke:currentColor;stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.site-footer .footer-community .social-link:focus-visible{outline:3px solid #f57e20;outline-offset:4px}
.site-footer .footer-community .footer-share-button{display:inline-flex;align-items:center;justify-content:center;align-self:center;flex:none;gap:7px;width:44px;min-height:44px;margin-inline-end:8px;padding:0;border:1px solid #dce5f7;border-radius:12px;color:#526485;background:#f4f7fc;font-family:inherit;font-size:12px;font-weight:600;line-height:1.4;cursor:pointer;transition:background 180ms ease,border-color 180ms ease}
.site-footer .footer-community .footer-share-button>svg{display:block;flex:none;width:16px;height:16px;fill:none;stroke:currentColor}
.site-footer .footer-community .social-card [data-footer-share-label]{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.site-footer .footer-community .footer-share-button:hover{border-color:#c9d4ed;color:#25397c;background:#e9effa}
.site-footer .footer-community .footer-share-button:focus-visible{outline:3px solid #f57e20;outline-offset:3px}
.site-footer .footer-community .footer-share-button:disabled{opacity:.55;cursor:wait}
.site-footer .footer-community .footer-share-all{width:auto;min-height:44px;align-self:flex-end;margin:0;padding:0 14px;border-color:rgb(255 255 255 / 30%);color:#fff;background:rgb(255 255 255 / 10%);white-space:nowrap}
.site-footer .footer-community .footer-share-all:hover{border-color:rgb(255 255 255 / 55%);color:#fff;background:rgb(255 255 255 / 18%)}
.site-footer .footer-community .footer-share-status{margin:16px 0 0;color:#dce5f7;font-size:12px;line-height:1.6}
.site-footer .footer-community .footer-share-status[hidden]{display:none}
@media(min-width:768px) and (max-width:1023px){.site-footer .footer-community .social-link{gap:8px;padding-inline:10px}.site-footer .footer-community .social-link--primary>svg{width:34px;height:34px;padding:7px}.site-footer .footer-community .social-link--primary .social-name{font-size:16px}.site-footer .footer-community .social-link--tertiary>svg{width:26px;height:26px;padding:5px}.site-footer .footer-community .social-link--tertiary .social-name{font-size:12px}.site-footer .footer-secondary-links,.site-footer .footer-tertiary-links{gap:12px}.site-footer .footer-community .social-link--secondary{gap:8px;padding-inline:10px}.site-footer .footer-community .social-link--secondary>svg{width:28px;height:28px;padding:6px}.site-footer .footer-community .social-link--secondary .social-name{font-size:13px}.site-footer .footer-community .social-link--secondary .social-action{font-size:11px}}
@media(max-width:767px){.site-footer .footer-community-inner{padding:32px 20px}.site-footer .footer-community-header{flex-direction:column;align-items:flex-start;gap:16px;margin-bottom:22px}.site-footer .footer-community .footer-share-all{align-self:flex-start}.site-footer .footer-community-heading h2{font-size:28px}.site-footer .footer-community-description{font-size:14px}.site-footer .footer-primary-links,.site-footer .footer-secondary-links,.site-footer .footer-tertiary-links{grid-template-columns:minmax(0,1fr);gap:12px}.site-footer .footer-community .social-link--primary{min-height:72px;padding:14px 16px;gap:14px;border-radius:15px}.site-footer .footer-community .social-link--primary>svg{width:42px;height:42px;padding:9px;border-radius:11px}.site-footer .footer-community .social-link--primary .social-name{font-size:18px}.site-footer .footer-other-channels{gap:10px;margin-top:22px}.site-footer .footer-community .social-link--secondary{min-height:68px;padding:12px 14px}.site-footer .footer-community .social-link--secondary>svg{width:36px;height:36px;padding:8px;border-radius:10px}.site-footer .footer-community .social-link--secondary .social-name{font-size:15px}.site-footer .footer-community .social-link--tertiary{min-height:56px;padding:10px 12px;border-radius:12px}.site-footer .footer-community .social-link--tertiary>svg{width:30px;height:30px;padding:7px;border-radius:8px}.site-footer .footer-community .social-link--tertiary .social-name{font-size:13px}.site-footer .footer-community .social-link--tertiary .social-action{font-size:10.5px}}
@media(prefers-reduced-motion:reduce){.site-footer .footer-community .social-card,.site-footer .footer-community .footer-share-button{transition:none}.site-footer .footer-community .social-card:hover{transform:none}}
`;
