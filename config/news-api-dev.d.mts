import type { Plugin } from 'vite';

export function newsApiDev(options?: {
  enabled?: boolean;
  apiOrigin?: string;
  siteOrigin?: string;
  fetcher?: typeof fetch;
}): Plugin;
