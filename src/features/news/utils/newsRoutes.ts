/** Published News URLs keep their existing query-based language convention. */
export function isNewsPath(path: string): boolean {
  return /^\/(?:en\/)?news(?:\/|$)/i.test(path);
}

export function newsRouteLocale(path: string, language: unknown): 'ar' | 'en' {
  if (language === 'ar') return 'ar';
  return language === 'en' || /^\/en\//i.test(path) ? 'en' : 'ar';
}

export function newsCanonicalPath(path: string): string {
  return path.replace(/^\/en(?=\/)/i, '').replace(/^\/news(?=\/|$)/i, '/news').replace(/\/+$/, '') + '/';
}
