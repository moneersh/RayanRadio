import type { RouteRecordRaw } from 'vue-router';

/** Stable language URLs are shared by the browser router and static renderer. */
export const routes: RouteRecordRaw[] = [
  { path: '/Home', redirect: '/' },
  { path: '/', alias: '/en/', name: 'home', component: () => import('../pages/Home.vue') },
  { path: '/live', alias: '/en/live', name: 'live', component: () => import('../pages/Live.vue') },
  { path: '/about', alias: '/en/about', name: 'about', component: () => import('../pages/About.vue') },
  { path: '/about/chairman-message', alias: '/en/about/chairman-message', name: 'chairman-message', component: () => import('../pages/ChairmanMessagePage.vue') },
  { path: '/team', alias: '/en/team', name: 'team', component: () => import('../pages/Team.vue') },
  { path: '/team/:id', alias: '/en/team/:id', name: 'staff-profile', component: () => import('../pages/StaffProfile.vue') },
  { path: '/programs', alias: '/en/programs', name: 'programs', component: () => import('../pages/Programs.vue') },
  { path: '/programs/:id', alias: '/en/programs/:id', name: 'program-details', component: () => import('../pages/ProgramDetailsPage.vue') },
  { path: '/careers', alias: '/en/careers', name: 'careers', component: () => import('../pages/careers/CareersView.vue') },
  { path: '/careers/success', alias: '/en/careers/success', name: 'careers-success', component: () => import('../pages/careers/ApplicationSuccess.vue') },
  { path: '/careers/:slug/apply', alias: '/en/careers/:slug/apply', name: 'careers-apply', component: () => import('../pages/careers/ApplicationForm.vue') },
  { path: '/careers/:slug', alias: '/en/careers/:slug', name: 'careers-detail', component: () => import('../pages/careers/OpportunityDetails.vue') },
  { path: '/contact', alias: '/en/contact', name: 'contact', component: () => import('../pages/Contact.vue') },
  { path: '/privacy-policy', alias: '/en/privacy-policy', name: 'privacy-policy', component: () => import('../pages/PrivacyPolicy.vue') },
  { path: '/terms-of-service', alias: '/en/terms-of-service', name: 'terms-of-service', component: () => import('../pages/TermsOfService.vue') },
  { path: '/PrivacyPolicy', redirect: '/privacy-policy/' },
  { path: '/:pathMatch(.*)*', name: 'NotFound', component: () => import('../pages/NotFound.vue') },
];
