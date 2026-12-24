export interface SiteSettings {
  siteName: string;
  siteNameEn?: string;
  description: string;
  descriptionEn?: string;
  vision: string;
  visionEn: string;
  mission: string;
  missionEn: string;
  logo: string;
  favicon: string;
  socialMedia: {
    facebook?: string;
    instagram?: string;
    youtube?: string;
    linkedin?: string;
    telegram?: string;
    x?: string;
    tiktok?: string;
    google?: string;
    whatsapp?: string;
    whatsappChannel?: string;
  };
  contact: {
    email: string;
    phone: string;
    address: string;
    addressEn?: string;
  };
  radioStream: {
    liveUrl: string;
    isLive: boolean;
    currentShow?: string;
  };
}
