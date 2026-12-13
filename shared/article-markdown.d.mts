export interface ArticleMarkdownIssue { line: number; message: string }
export declare function renderArticleMarkdown(value: unknown): string;
export declare function validateArticleMarkdown(value: unknown): ArticleMarkdownIssue[];
export declare function articleMarkdownPlainText(value: unknown): string;
export interface ArticleMarkdownRange { start: number; end: number }
export declare function articleMarkdownCodeRanges(value: unknown): { blocks: ArticleMarkdownRange[]; inline: ArticleMarkdownRange[] };
