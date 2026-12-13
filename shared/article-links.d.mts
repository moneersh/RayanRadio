export interface ArticleTextSegment { text: string; href?: string }
export interface ArticleLinkStructure { href: string; named: boolean }
export declare function articleLinkUrl(value: unknown): string | null;
export declare function articleLinkMarkup(label: unknown, url: unknown): string | null;
export declare function articleTextSegments(value: unknown): ArticleTextSegment[];
export declare function articleLinkStructure(value: unknown): ArticleLinkStructure[];
export declare function articlePlainText(value: unknown): string;
