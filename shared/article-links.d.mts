export interface ArticleTextSegment { text: string; href?: string }
export declare function articleLinkUrl(value: unknown): string | null;
export declare function articleLinkMarkup(label: unknown, url: unknown): string | null;
export declare function articleTextSegments(value: unknown): ArticleTextSegment[];
export declare function articlePlainText(value: unknown): string;
