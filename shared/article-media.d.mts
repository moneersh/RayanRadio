export interface ArticleVideoSource { url: string; embedUrl: string; kind: 'youtube' | 'vimeo' | 'file'; mimeType?: string }
export interface ArticleMediaReference { kind: 'image' | 'video'; url: string; start: number; end: number; labelStart: number; labelEnd: number }
export interface ArticleMediaToken { kind: 'image' | 'video'; label: string; url: string; video?: ArticleVideoSource }
export declare function articleImageUrl(value: unknown): string | null;
export declare function articleVideoUrl(value: unknown): ArticleVideoSource | null;
export declare function articleImageMarkup(label: unknown, value: unknown): string | null;
export declare function articleVideoMarkup(label: unknown, value: unknown): string | null;
export declare function parseArticleMedia(value: unknown): ArticleMediaToken | null;
export declare function articleMediaReferences(value: unknown): ArticleMediaReference[];
export declare function articleMediaStructure(value: unknown): Array<{ kind: 'image' | 'video'; url: string }>;
