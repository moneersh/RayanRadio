export type ArticleLanguage = 'ar' | 'en';
export interface ArticleLanguageSource { title?: string; summary?: string; body?: string; author?: string }
export declare function detectArticleLanguage(source: ArticleLanguageSource | string | unknown): ArticleLanguage | null;
