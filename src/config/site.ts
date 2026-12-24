import type { SiteSettings } from "../types/site";
import logoUrl from "../assets/logos/logo.png";
import { radioConfig } from "../features/radio/config/radio";

import { SITE_FAVICON, STATION_EMAIL, WHATSAPP_CHANNEL, GOOGLE_PROFILE_URL, LINKEDIN_COMPANY_URL, TELEGRAM_CHANNEL } from "./siteIdentity";

/** Public station configuration shared by every page. */
export const SITE_SETTINGS: Readonly<SiteSettings> = Object.freeze({
  siteName: "راديو الريان",
  siteNameEn: "Rayan FM",
  description:
    "الريان FM 90.2، إذاعة ومنصة إعلامية رقمية تنطلق من السويداء، تجمع بين أصالة التراث وابتكار الإعلام الحديث، وتنقل صوت المجتمع إلى العالم.",
  descriptionEn:
    "Rayan FM 90.2 is a radio station and digital media platform rooted in As-Suwayda, combining cultural heritage with modern media innovation and bringing community voices to the world.",
  vision:
    "أن نكون مؤسسة إعلامية رقمية رائدة وموثوقة، تربط أبناء المنطقة ومجتمعات الاغتراب حول العالم، وتحافظ على الهوية الثقافية والذاكرة الشعبية، وتواكب المستقبل من خلال الابتكار والتكنولوجيا.",
  visionEn:
    "To become a leading and trusted digital media organization that connects regional communities and their diaspora worldwide, preserves cultural identity and collective memory, and embraces the future through innovation and technology.",
  mission:
    "تقديم إعلام مهني وموثوق يحترم عقل الجمهور، من خلال الأخبار الدقيقة والبرامج الإذاعية والمحتوى الثقافي والاجتماعي والرقمي، وصون التراث الشعبي والشعر النبطي، وتعزيز الحوار والتنوع والانتماء، وإيصال أصوات المجتمع إلى جمهور عالمي عبر منصات الإعلام الحديثة.",
  missionEn:
    "To deliver professional, trustworthy media that respects its audience through accurate news, radio programs, and cultural, social, and digital content; preserve folk heritage and Nabati poetry; promote dialogue, diversity, and belonging; and amplify community voices for a global audience across modern media platforms.",
  logo: logoUrl,
  favicon: SITE_FAVICON,
  socialMedia: {
    facebook: "https://www.facebook.com/RayanFMRadio",
    youtube: "https://www.youtube.com/@RayanFMRadio",
    instagram: "https://www.instagram.com/rayanfm.90.2/",
    google: GOOGLE_PROFILE_URL,
    x: "https://x.com/RayanFMRadio",
    tiktok: "https://www.tiktok.com/@rayanfmradio",
    linkedin: LINKEDIN_COMPANY_URL,
    telegram: TELEGRAM_CHANNEL,
    whatsapp: "https://wa.me/971555986871",
    whatsappChannel: WHATSAPP_CHANNEL,
  },
  contact: {
    email: STATION_EMAIL,
    phone: "+971 55 598 6871",
    address: "السويداء، جبل البازلت، جنوب سوريا",
    addressEn: "As-Suwayda, Basalt Mountain, Southern Syria",
  },
  radioStream: {
    liveUrl: radioConfig.streamUrl,
    isLive: true,
    currentShow: "صباحك مع راما",
  },
});
