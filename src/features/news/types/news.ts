export type NewsLocale = 'ar' | 'en';

export interface NewsAlternate {
  language: NewsLocale | 'x-default';
  url: string;
}

export interface NewsPost {
  id: string;
  slug: string;
  title: string;
  summary: string;
  author: string;
  imageUrl: string;
  publishedAt: string | null;
  updatedAt: string | null;
  articleLanguage: NewsLocale;
  originalLanguage: NewsLocale;
  automaticTranslation: boolean;
  canonicalUrl: string;
  alternates: NewsAlternate[];
}

export interface NewsArticle extends NewsPost { body: string }
export interface NewsArchive { posts: NewsPost[]; page: number; total: number; nextPage: number | null }
