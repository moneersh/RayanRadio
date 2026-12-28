import type { Plugin } from 'vite';

export const PREVIEW_API_MARKER: string;
export function publicApiPreview(options?: {
  apiOrigin?: string;
  siteOrigin?: string;
  fetcher?: typeof fetch;
  timeoutMs?: number;
  maxJsonBytes?: number;
  maxImageBytes?: number;
  maxHtmlBytes?: number;
  maxHeaderBytes?: number;
}): Plugin;
