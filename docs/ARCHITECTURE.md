# Frontend architecture

The public website is one Vue application. Route pages compose feature modules; the application shell owns navigation, the shared header/footer, and the persistent radio player. The CMS frontend and backend services retain their separate entry points under `admin/` and `server/`.

The [Newsroom](NEWSROOM.md) adds a category-scoped authorization and editorial layer around the existing publishing engine. `newsroom-access.mjs` resolves current D1 memberships and owner-managed policies; `newsroom-editorial.mjs` appends workflow/history/outbox effects to the same publication batch. `newsroom-notifications.mjs` drains durable events through the private contact Worker's `NewsroomEmailService`. Legacy station and HR APIs retain their own access checks. Public announcement data is an explicit four-field projection shared by Vue News pages and their readable server fallback.

## Ownership

| Location | Responsibility |
| --- | --- |
| `src/app/App.vue` | Application shell, page scroller, persistent player |
| `src/app/router` | Public routes, language URLs, navigation and scrolling |
| `src/pages/` | Section folders, each with a `main.vue` entry and related detail pages |
| `src/features/radio/` | Audio engine, player UI, schedule, listener statistics, radio configuration and analytics |
| `src/features/news/` | News API, Pinia store, metadata, route helpers, waveform, home news feature and translated copy |
| `src/features/programs/` | Published station programs, YouTube catalog, episode UI and program types |
| `src/features/staff/` | Team directory, profile data, social links, staff store and types |
| `src/features/about/` | About disclosures, illustrations and published chairman message |
| `src/features/careers/` | Recruitment services, components, public types, copy and privacy helpers |
| `src/features/contact/` | Public inquiry API client |
| `src/features/sharing/` | Sharing dialog, preview, QR code, platform helpers and standalone News sharing integration |
| `src/components/` | Shared layout, Markdown rendering and home-page composition |
| `src/services/analytics/` | Shared analytics delivery, content engagement and privacy filtering |
| `src/stores/` | Global locale, direction and theme state |
| `src/config/site.ts` | Station descriptions, vision, mission, contact details and settings |
| `src/config/siteIdentity.ts` | Canonical URLs and official channels, safe to import from Node scripts |
| `src/composables/`, `src/utils/`, `src/types/` | Behavior and types shared across features |
| `src/i18n`, `src/assets/`, `src/seo/` | Translations, imported assets/styles, and metadata/rendering helpers |

Each feature uses only the subdirectories it needs: `components`, `composables`, `services`, `stores`, `types`, `config`, `utils`, `analytics`, or `styles`. Imports point directly to the owning module. New features should follow this structure when their implementation exists.

Route pages are grouped separately from reusable feature code:

```text
src/pages/
├── home/main.vue
├── live/main.vue
├── news/
│   ├── main.vue
│   └── NewsArticle.vue
├── about/
│   ├── main.vue
│   └── ChairmanMessagePage.vue
├── team/
│   ├── main.vue
│   └── StaffProfile.vue
├── programs/
│   ├── main.vue
│   └── ProgramDetailsPage.vue
├── careers/
│   ├── main.vue
│   ├── OpportunityDetails.vue
│   ├── ApplicationForm.vue
│   └── ApplicationSuccess.vue
├── contact/main.vue
├── privacy-policy/main.vue
├── terms-of-service/main.vue
└── not-found/main.vue
```

`src/app/router/routes.ts` imports these entry files directly. The folder names organize source code; the published Arabic and English URLs remain defined by the router. Prerendering uses the same paths in its Vite manifest lookup so every generated page includes its route styles.

`useSiteStore` retains a read-only `settings` getter for existing consumers. Its Pinia state contains only runtime UI settings; the institutional text and station URLs are defined in configuration. Live playback state remains in the radio feature.

## Entry points and generated output

- `src/main.ts` installs Vue, Pinia, routing, i18n and metadata for the browser.
- `src/entry-prerender.ts` renders the same route pages into static HTML. `scripts/build/prerender.ts` tracks page styles through the Vite manifest and feature source paths for modification dates.
- `src/news-radio-entry.ts` builds the standalone radio/navigation/sharing client used by the server-rendered News fallback. `scripts/build/news-radio-client.mjs` reads the shared player stylesheet from `src/features/radio/styles/radio-player.css` and generates `server/cms/news-radio-client.mjs`.
- `shared/` contains contracts used by frontend and backend code. Keeping these outside `src/features/` lets Workers and Node scripts import them without loading Vue or browser assets.

`shared/footer-community.mjs` owns the footer's three ordered social tiers, bilingual community copy, News markup, and shared styles. Facebook/Instagram/YouTube lead; TikTok/WhatsApp Channel/LinkedIn are second; Google Profile/X/Telegram are third. Vue uses `FooterSocialCard.vue` for the same card design at progressively smaller sizes while retaining the configured profile URLs. Compact share buttons beside each profile and a share-all action use `src/features/sharing/services/footer-share.ts` in both Vue and server-rendered News. The service opens native sharing when available, falls back to copying the exact profile URL or complete channel list, and announces results through a localized status message. After changing `FOOTER_COMMUNITY_STYLES`, run `node scripts/build/news-radio-client.mjs` (also part of `npm run cms:build`) to regenerate `src/assets/styles/footer-community.css`; edit the shared source rather than that generated stylesheet.

Published routes, API endpoints and public asset URLs remain stable. Moving a source file must update imports, test mocks, direct filesystem reads, build scripts and documentation. Browser asset imports belong in `site.ts`; scripts that run directly in Node should use the constants-only `siteIdentity.ts`.

## Cleanup decisions

The source audit removed two components with no runtime, test, build or dynamic references: `StatisticsSection.vue` and `CategoryGrid.vue`. The unused ESLint presets `@vue/eslint-config-prettier` and `@vue/eslint-config-typescript` were removed from the package manifest and lockfile. The unused `Platform` interface and site-store `updateRadioStatus` action were also removed.

OS metadata and a stale SEO compiler cache were removed. Public media, CMS migration/seed assets, historical reports and user-created output files are retained: public URLs and operational files can have consumers outside the import graph. The standalone News client and optional server renderer remain active build/runtime dependencies.

## Validation

Run `npm run type-check`, `npm run lint:check`, and `npm test` after structural changes. Run `npm run build` before `npm run test:seo` to verify prerendered HTML, route CSS, canonical URLs and published content. `npm run cms:build` validates the CMS frontend and regenerates the standalone News client. Browser checks should include English and Arabic navigation, a single persistent radio player, News rendering, the team directory and private recruitment routes.
