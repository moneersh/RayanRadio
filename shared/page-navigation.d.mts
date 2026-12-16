export type PageNavigationDestination = 'programs' | 'about' | 'live' | 'news' | 'contact' | 'careers' | 'policies' | 'home';
export function pageNavigation(destination: PageNavigationDestination, language: string): { title: string; description: string; links: { label: string; href: string }[] };
export function renderPageNavigation(destination: PageNavigationDestination, locale: string): string;
export const PAGE_NAVIGATION_STYLES: string;
