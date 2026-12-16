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
