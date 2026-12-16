import type { RouteRecordRaw } from 'vue-router';

/** Stable language URLs are shared by the browser router and static renderer. */
export const routes: RouteRecordRaw[] = [
  { path: '/Home', redirect: '/' },
  { path: '/', alias: '/en/', name: 'home', component: () => import('../../pages/home/main.vue') },
  { path: '/live', alias: '/en/live', name: 'live', component: () => import('../../pages/live/main.vue') },
  { path: '/news', alias: '/en/news', name: 'news', component: () => import('../../pages/news/main.vue') },
  { path: '/news/:slug', alias: '/en/news/:slug', name: 'news-article', component: () => import('../../pages/news/NewsArticle.vue') },
  { path: '/about', alias: '/en/about', name: 'about', component: () => import('../../pages/about/main.vue') },
  { path: '/about/chairman-message', alias: '/en/about/chairman-message', name: 'chairman-message', component: () => import('../../pages/about/ChairmanMessagePage.vue') },
  { path: '/team', alias: '/en/team', name: 'team', component: () => import('../../pages/team/main.vue') },
  { path: '/team/:id', alias: '/en/team/:id', name: 'staff-profile', component: () => import('../../pages/team/StaffProfile.vue') },
  { path: '/programs', alias: '/en/programs', name: 'programs', component: () => import('../../pages/programs/main.vue') },
  { path: '/programs/:id', alias: '/en/programs/:id', name: 'program-details', component: () => import('../../pages/programs/ProgramDetailsPage.vue') },
  { path: '/careers', alias: '/en/careers', name: 'careers', component: () => import('../../pages/careers/main.vue') },
  { path: '/careers/success', alias: '/en/careers/success', name: 'careers-success', component: () => import('../../pages/careers/ApplicationSuccess.vue') },
  { path: '/careers/:slug/apply', alias: '/en/careers/:slug/apply', name: 'careers-apply', component: () => import('../../pages/careers/ApplicationForm.vue') },
  { path: '/careers/:slug', alias: '/en/careers/:slug', name: 'careers-detail', component: () => import('../../pages/careers/OpportunityDetails.vue') },
  { path: '/contact', alias: '/en/contact', name: 'contact', component: () => import('../../pages/contact/main.vue') },
  { path: '/privacy-policy', alias: '/en/privacy-policy', name: 'privacy-policy', component: () => import('../../pages/privacy-policy/main.vue') },
  { path: '/terms-of-service', alias: '/en/terms-of-service', name: 'terms-of-service', component: () => import('../../pages/terms-of-service/main.vue') },
  { path: '/PrivacyPolicy', redirect: '/privacy-policy/' },
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: () => import('../../pages/not-found/main.vue') },
];
