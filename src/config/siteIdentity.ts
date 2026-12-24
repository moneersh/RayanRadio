export const SITE_URL = 'https://rayanfm.net';
export const SITE_LOGO = `${SITE_URL}/assets/logos/rayan-logo.png`;
export const SITE_PREVIEW_IMAGE = `${SITE_URL}/assets/logos/rayan-preview.png`;
export const SITE_FAVICON = '/assets/logos/rayan-player.png?v=rayan-player';
export const STATION_EMAIL = 'inquiries@rayanfm.net';
export const WHATSAPP_CHANNEL = 'https://whatsapp.com/channel/0029Vb8MaOv9xVJWrdfgYd2l';
export const GOOGLE_PROFILE_URL = 'https://profile.google/@rayanfm.90.2';
export const LINKEDIN_COMPANY_URL = 'https://www.linkedin.com/company/rayanfm/posts/';
export const TELEGRAM_CHANNEL = 'https://t.me/RayanFM902';
export const SOCIAL_CHANNELS = [
  { id: 'facebook', name: 'Facebook', url: 'https://www.facebook.com/RayanFMRadio' },
  { id: 'youtube', name: 'YouTube', url: 'https://www.youtube.com/@RayanFMRadio' },
  { id: 'instagram', name: 'Instagram', url: 'https://www.instagram.com/rayanfm.90.2/' },
  { id: 'google', name: 'Google Profile', url: GOOGLE_PROFILE_URL },
  { id: 'x', name: 'X', url: 'https://x.com/RayanFMRadio' },
  { id: 'tiktok', name: 'TikTok', url: 'https://www.tiktok.com/@rayanfmradio' },
  { id: 'linkedin', name: 'LinkedIn', url: LINKEDIN_COMPANY_URL },
  { id: 'telegram', name: 'Telegram', url: TELEGRAM_CHANNEL },
  { id: 'whatsapp', name: 'WhatsApp Channel', url: WHATSAPP_CHANNEL },
];
export const SOCIAL_LINKS = SOCIAL_CHANNELS.map(channel => channel.url);
