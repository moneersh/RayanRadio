export interface Program {
  id: string;
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  seoDescription?: string;
  seoDescriptionEn?: string;
  slug: string;
  host: string;
  hostEn?: string;
  schedule: string;
  scheduleEn?: string;
  image: string;
  isActive: boolean;
  category: string;
  categoryLabel?: string;
  categoryLabelEn?: string;
  duration?: string;
  durationEn?: string;
  frequency?: string;
  frequencyEn?: string;
  playlistId?: string;
  sortOrder?: number;
  revision?: number;
  updatedAt?: string;
  tags?: string[];
  tagsEn?: string[];
  episodes?: Episode[];
}

export interface Episode {
  id: string;
  programId: string;
  title: string;
  titleEn?: string;
  description: string;
  descriptionEn?: string;
  slug: string;
  audioUrl: string;
  duration: number;
  publishedAt: Date;
  image?: string;
}

export interface ProgramsPageContent {
  title: string;
  titleEn: string;
  description: string;
  descriptionEn: string;
  note: string;
  noteEn: string;
  revision: number;
  updatedAt?: string;
}

export interface ProgramsDocument {
  programs: Program[];
  page: ProgramsPageContent;
  updatedAt?: string;
}

export interface Platform {
  id: string;
  nameEn: string;
  nameAr: string;
  descriptionEn: string;
  descriptionAr: string;
  type: string;
  icon: string;
  iconType: "image" | "text" | "svg";
  url: string;
  external: boolean;
  priority: number;
  status: string;
  action?: string;
  features: string[];
  featuresAr: string[];
}

export interface SiteSettings {
  siteName: string;
  siteNameEn?: string;
  description: string;
  descriptionEn?: string;
  logo: string;
  favicon: string;
  socialMedia: {
    facebook?: string;
    instagram?: string;
    youtube?: string;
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
