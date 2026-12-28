export interface ArticleMarkdownIssue { line: number; message: string }
export interface ArticleMarkdownOptions { headingLevel?: 2 | 3 | 4 }
export declare function renderArticleMarkdown(value: unknown, options?: ArticleMarkdownOptions): string;
export declare function validateArticleMarkdown(value: unknown): ArticleMarkdownIssue[];
export declare function articleMarkdownPlainText(value: unknown): string;
export interface ArticleMarkdownRange { start: number; end: number }
export declare function articleMarkdownCodeRanges(value: unknown): { blocks: ArticleMarkdownRange[]; inline: ArticleMarkdownRange[] };
export declare function articleMarkdownEditorTokens(value: unknown): import('markdown-it').Token[];
