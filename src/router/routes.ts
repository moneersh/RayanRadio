import type { RouteRecordRaw } from 'vue-router';

/** Stable language URLs are shared by the browser router and static renderer. */
export const routes: RouteRecordRaw[] = [
  { path: '/Home', redirect: '/' },
  { path: '/', alias: '/en/', name: 'home', component: () => import('../pages/Home.vue') },
  { path: '/about', alias: '/en/about', name: 'about', component: () => import('../pages/About.vue') },
  { path: '/programs', alias: '/en/programs', name: 'programs', component: () => import('../pages/Programs.vue') },
  { path: '/programs/:id', alias: '/en/programs/:id', name: 'program-details', component: () => import('../pages/ProgramDetailsPage.vue') },
  { path: '/contact', alias: '/en/contact', name: 'contact', component: () => import('../pages/Contact.vue') },
  { path: '/privacy-policy', alias: '/en/privacy-policy', name: 'privacy-policy', component: () => import('../pages/PrivacyPolicy.vue') },
  { path: '/terms-of-service', alias: '/en/terms-of-service', name: 'terms-of-service', component: () => import('../pages/TermsOfService.vue') },
  { path: '/PrivacyPolicy', redirect: '/privacy-policy/' },
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: () => import('../pages/NotFound.vue') },
];
