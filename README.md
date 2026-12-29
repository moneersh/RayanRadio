# Rayan Radio — إذاعة الريّان

The Arabic and English website for Rayan FM 90.2, serving Basalt Mountain and the surrounding plain and steppe. Built with Vue, TypeScript, Vite, Pinia, Vue Router, Vue I18n, Unhead, Tailwind CSS, and DaisyUI.

- Website: [rayanfm.net](https://rayanfm.net/)
- Repository: [moneersh/RayanRadio](https://github.com/moneersh/RayanRadio)

For everyday dashboard use, start with the [owner quick start](docs/OWNER_QUICK_START.md): sign in, choose who sees Facebook earnings, connect the station's Page, and check Google reports.

The site includes Rayan Player, station and program information, a YouTube program catalog, and an inquiry form. Arabic uses right-to-left layouts; English has its own `/en/` URLs. Production builds render readable HTML and metadata for both languages before JavaScript loads.

The radio uses a custom controller and one persistent native audio element, with automatic primary/proxy recovery and Media Session controls for supported phone lock screens and Bluetooth receivers. Progressive AAC/MP3 and extensionless streams start through native playback directly from the listener's action. Shaka Player 5.3.8 remains optional for HLS/DASH that the browser cannot play natively. Vue controls and Pinia state remain shared across pages. Current metadata and recent tracks come through the cached Cloudflare API. See [player behavior and verification](docs/PLAYER.md) for engine selection, browser limits, and the real-device checklist.

## Technology stack

| Layer | Technology |
| --- | --- |
| Frontend | Vue 3 + TypeScript + Vite |
| State management | Pinia |
| Player | Native HTML audio + optional Shaka Player |
| Background computations | Web Workers — listener-map geometry |
| Web application configuration | Web App Manifest |

Pinia manages the shared player, site, News, programs, YouTube catalog, and staff stores. The browser installs one Pinia instance, and prerendering creates a separate instance for each render.

The listener map starts worker processing on mount when it needs geometry, caches the result for later use, and terminates the worker during cleanup. If Web Workers are unavailable, geometry processing loads lazily on the main thread. Audio playback stays on the persistent native media element.

The Web App Manifest configures the app name, colors, icons, and standalone display. Its shared launch URL is `/`, with Arabic and right-to-left defaults.

Seasonal decorations are configured in [`src/features/seasonal/seasonal.config.ts`](src/features/seasonal/seasonal.config.ts). The current theme runs from December 29, 2026 at 00:00 through January 1, 2027 at 00:00, As-Suwayda time (`+03:00`), with CSS lights, snowfall, and an Arabic/English countdown. Change the window and feature switches there for a future occasion, or set `enabled: false` to disable it. The decorations load only during the active window on public pages, can be hidden with the close button, and unmount automatically at expiry without replacing the radio player. Background tabs pause animation and countdown updates; returning from sleep resynchronizes the schedule. Reduced-motion preferences disable snowfall and animated lights. Private recruitment forms omit the decorations.

The player architecture is:

```text
Vue.js 3
├── Pinia — shared playback state management
└── Persistent global media player
    ├── Native HTML5 Audio — current SHOUTcast AAC stream
    ├── Optional Shaka Player — HLS/DASH without native support
    ├── Media Session API
    ├── Automatic reconnection and primary/proxy failover
    └── Interruption recovery
```

The current AAC stream starts without importing or preparing Shaka. Native-capable HLS also stays on the native element, selected through `canPlayType`. This mobile compatibility update keeps native Play synchronous and uses native mute at zero volume, including on iOS devices that ignore volume writes. No station HLS source is configured today. Reconnection and interruption recovery operate within browser and operating-system limits; see [mobile website behavior](docs/MOBILE_WEB.md) for layout and device verification.

Google AdSense and Google Funding Choices are the selected advertising and consent services. Manual ads are restricted to reviewed news articles and require a valid runtime consent decision. Advertising stays disabled while account approval and message verification are pending; see the [monetization plan and recorded dashboard status](docs/MONETIZATION.md).

## Development

Use Node.js 24 or later and npm.

```sh
git clone https://github.com/moneersh/RayanRadio.git
cd RayanRadio
npm ci
npm run dev
```

Vite serves the frontend at `http://localhost:3000`. After configuring the contact backend using [Contact setup](docs/CONTACT_SETUP.md), `npm run dev:with-api` starts the frontend and Node/SQLite inquiry API together. `npm run youtube:worker:dev` starts the separate local YouTube catalog Worker on port 8788.

`npm run dev` runs the live-page schedule and country-statistics handlers locally, fetching current data from Shoutstream with the checked-out server code. Set `CMS_DEV_API_TARGET` or `STAFF_DEV_API_TARGET` to send these requests to a specific Worker instead. Other CMS feeds use the deployed public API by default.

For the Cloudflare backend workflow, follow [Cloudflare setup and releases](docs/CLOUDFLARE.md), apply the local D1 migrations, and run `npm run dev:cloudflare`. This builds the CMS assets and starts Vite plus the contact, YouTube, and staff Workers on ports 8787/8788/8789. Private development settings stay in each Worker's ignored `.dev.vars` file; templates are provided. `npm run cloudflare:plan` validates the checked-in contact and YouTube resources offline, `cloudflare:status` checks their production resource metadata and migrations, and `cloudflare:check` runs their public readiness checks. The staff CMS has [separate setup and deployment commands](docs/CMS.md).

```sh
npm run build
npm run preview
```

The build writes `dist/`, generates localized pages, and refreshes `public/sitemap.xml` and `public/llms.txt`. Preview serves the result at `http://localhost:4173`. Build output is generated locally and is not source code.

## Project structure

```text
src/
├── app/                # Application shell and shared route definitions
├── assets/             # Imported images, global styles, shared policy styles
├── components/         # Shared Markdown, layout, and home-page composition
├── composables/        # Shared Vue behavior, locale direction, metadata
├── config/             # Station identity and institutional information
├── features/           # Components, services, state, and types owned by a feature
│   ├── about/          # About disclosures, illustrations, chairman message
│   ├── careers/        # Opportunities, applications, recruitment privacy
│   ├── contact/        # Inquiry API client
│   ├── news/           # Published news, sharing copy, API, and state
│   ├── programs/       # CMS programs, YouTube catalog, episodes
│   ├── radio/          # Playback controller, optional Shaka, schedule, analytics
│   ├── seasonal/       # Scheduled lights, snowfall, countdown, automatic expiry
│   ├── sharing/        # Share dialog, platforms, clipboard integration
│   └── staff/          # Published team directory and staff profiles
├── i18n/               # Arabic and English translations
├── pages/              # Section folders with main.vue entries and related pages
├── seo/                # Canonical URLs, metadata, structured data
├── services/analytics/ # Shared event delivery and content analytics
├── stores/             # Global locale, direction, and theme state
├── types/              # Shared TypeScript interfaces
├── utils/              # Generic asset, scrolling, and clipboard helpers
├── entry-prerender.ts  # Vue rendering entry used by the static build
├── news-radio-entry.ts # Standalone client for server-rendered News fallback
└── main.ts             # Browser entry
admin/                  # Separate content CMS application
public/                 # Static assets, hosting files, manifest, 404 page
server/
├── contact/            # Inquiry processing, Google APIs, SQLite/D1, Worker
├── cms/                # Staff and chairman editing, Access validation, translation, D1
└── youtube/            # Catalog synchronization, storage, Worker
scripts/
├── build/              # Static page rendering and server-build helpers
├── cms/                # Existing staff and portrait import
├── contact/            # Authorization, deployment checks, inquiry operations
└── youtube/            # Catalog deployment checks
tests/
├── unit/               # Vue components, navigation, analytics, player tests
├── integration/        # Contact, YouTube, staff, and Cloudflare runtime tests
└── seo/                # Generated HTML and discovery-file checks
config/                 # Vite, Vitest, and TypeScript configuration
deployment/             # Cloudflare Workers/migrations and Node/Caddy hosting
docs/                   # Setup, release, SEO, and analytics documentation
contact-server.mjs      # Node contact API and optional static-site entry
```

Application imports are explicit. Keep feature components, API clients, state, and types together; operational commands stay under `scripts/` and tests under `tests/`. See [the architecture guide](docs/ARCHITECTURE.md) for ownership, entry points, and cleanup decisions. The optional bot-rendering Express implementation remains under `server/`; static hosting uses the build-time renderer.

## Checks

```sh
npm run type-check
npm run lint:check
npm test
npm run build
npm run test:seo
```

After publishing, `npm run seo:deployment:check` makes read-only requests to all localized production pages, the sitemap, robots.txt, and fallback page. It checks canonical URLs, metadata, language links, readable HTML, official channel profiles, and the Google Tag Manager installation. Google Search Console indexing and private Analytics ingestion require separate account verification.

`npm test` runs the Vue/unit, contact, YouTube, Cloudflare release, and CMS tests. Backend tests use temporary databases and simulated external services; runtime tests need permission to open local sockets. `test:seo` reads the generated `dist/` files, so build first.

For focused work, use `npm run test:unit -- --run`, `npm run test:contact`, `npm run test:contact:ui`, `npm run test:youtube`, `npm run test:youtube:ui`, or `npm run test:seo:unit`. Running `npm run test:unit` without `--run` starts watch mode. `npm run lint` applies automatic lint fixes.

## Pages and content

| Page | Arabic | English |
| --- | --- | --- |
| Home | `/` | `/en/` |
| About | `/about/` | `/en/about/` |
| Programs | `/programs/` | `/en/programs/` |
| Contact | `/contact/` | `/en/contact/` |
| Privacy Policy | `/privacy-policy/` | `/en/privacy-policy/` |
| Terms and Conditions | `/terms-of-service/` | `/en/terms-of-service/` |

Individual programs use `/programs/:slug/` and `/en/programs/:slug/`; existing internal-ID links still open their saved program. The language switch preserves the current page.

Update interface and policy text in `src/i18n/ar.json` and `src/i18n/en.json`. Edit `src/features/radio/config/BroadcastingPlatforms.json` for listening platforms, `src/config/site.ts` for institutional information, and `src/config/siteIdentity.ts` for station URLs and official channels. `src/stores/useSiteStore.ts` manages runtime locale, direction, and theme. Manage programs, staff and the Chairman's message in the [CMS](docs/CMS.md) at `https://admin.rayanfm.net`. The English **Programs** section (`#/programs`) edits program names, descriptions, presenters, schedules, categories, tags, artwork, visibility, order and the program directory's introduction. It also links each program to a YouTube playlist through the station playlist dropdown or a pasted playlist URL. English fields are optional; missing translations display the Arabic source. Public program content comes only from `/api/station-programs`, with no bundled frontend fallback. Historical content in `deployment/cms/seed/` is for database initialization and tests. Program metadata follows the published CMS feed; static search-engine pages refresh on the next frontend build. The theme uses blue `#25397C`, royal blue `#1A4D9F`, and orange `#F57E20`; theme configuration is in `tailwind.config.js` and shared styles in `src/assets/styles/`.

## APIs and deployment

The separate [staff CMS](docs/CMS.md) uses `admin/`, its own Cloudflare Worker, and a dedicated D1 database at `admin.rayanfm.net`. The verified Google account `rayanfm90.2@gmail.com` remains the platform owner; approved staff receive the specific Newsroom permissions assigned to their roles. The manager supplies names in Arabic and English; English titles and biographies are translated into Arabic on save. Public staff cards read its separate read-only feed. Use `npm run cms:build`, `npm run test:cms`, and `npm run cms:deploy` for its release.

**Chairman Message** manages a separate bilingual statement for the About page. Arabic changes generate an English draft for review; publishing requires both versions and an uploaded chairman portrait. The original Contact-page statement is preserved as an unpublished draft by migration `0004_chairman_message.sql`. Public visitors receive only the published snapshot; later draft edits remain private until published. See [the chairman workflow](docs/CMS.md#chairman-message) for migration, review and release details.

The CMS also includes **Unified Analytics → Website** for 7-, 28-, and 90-day GA4 reports. Its protected API filters the confirmed website stream and uses a dedicated Analytics Viewer service account stored in Worker secrets. See [GA4 CMS setup](docs/GA4_CMS.md) for the Google connection, reporting periods, and validation. Analytics credentials never belong in public frontend configuration.

**Unified Analytics → YouTube** adds channel-owner activity reports, optional estimated revenue and current livestream monitoring for **@RayanFMRadio**. Its dedicated OAuth connection is separate from Access, GA4 and the public video catalog. See [YouTube CMS setup](docs/YOUTUBE_CMS.md) for migration, authorization, caching and production verification.

**Unified Analytics → Facebook** includes read-only Page reports, paginated verified video measurements, an owner-controlled Facebook connection, and two saved choices for financial visibility. Earnings are owner-only by default; authorized viewers can receive read-only access when the owner enables it. Per-video ad-break earnings are estimates, and their availability depends on Meta authorization. The [Facebook CMS guide](docs/FACEBOOK_CMS.md) separates the implementation, private setup, and dated provider checks. Bank and payout administration stays in Meta Business Suite.

**Unified Analytics → Instagram** adds a separate read-only Professional account report, with direct account totals, current followers, daily reach, sampled media, current Stories and supported audience breakdowns. Its separate Instagram authorization and November 29, 2026 provider checks are recorded in [Instagram CMS setup](docs/INSTAGRAM_CMS.md), alongside IDs, permissions, metric periods, and availability limits.

**Unified Analytics → Live radio** reads the station's current SHOUTcast summary, while the public player receives only basic listener/status fields. The manager can connect private SHOUTcast listener reporting in the CMS to show a country map, identified apps/players and device types. Country estimates use a bundled offline database; listener addresses are never sent to a geolocation service. Existing MediaCP customer API connections remain supported. See [Live radio API](docs/RADIO_API.md) for setup, private aggregate reporting, caching and release checks.

**Facebook Comments** collects the station's own Page comments for CMS approval. The homepage's **Listener Voices** section rotates six approved anonymous excerpts and hides expired or removed content. [Connection, moderation and webhook setup](docs/FACEBOOK_COMMENTS.md) explains the additional Meta permissions and initial ten-comment test.

The [custom Cloudflare Messenger service](docs/MESSENGER_CLOUDFLARE.md) is the live Page responder, with repository-owned contacts, consent history, Arabic menus, templates, approved campaigns and CMS management. Its Published Meta app is the default receiver, public sending is enabled and the temporary tester restriction is removed. Live welcome, topic confirmation/removal, Arabic opt-out/re-entry and English STOP tests passed. Replies retain consent checks, the ordinary 24-hour window and a 200/day cap. Manychat is disconnected from Meta; its [runbook](docs/MESSENGER_SETUP.md) preserves the former pilot's history. Paid marketing and comment automation remain outside this initial service.

The frontend is configured for GitHub Pages. The [Pages workflow](.github/workflows/deploy.yml) runs on pushes to `main` and can also be started manually. It checks the configured contact and YouTube backends, builds the site, verifies generated metadata, and uploads `dist/`. Its manual inputs select public API origins; changing an origin requires rebuilding because Vite embeds it in the frontend.

The separate [backend workflow](.github/workflows/deploy-backends.yml) releases the contact Worker, YouTube Worker, or both through a manual run. It tests and builds before checking existing resources and migration history. Pending migrations stop the release unless explicitly selected for application. It reuses the existing D1 databases, queues, and Worker secrets in the station's Cloudflare account. See the [Cloudflare runbook](docs/CLOUDFLARE.md) for the release order, token permissions, and rollback procedure.

The contact form saves an inquiry and tracks staff email, confirmation, and Google Contacts processing separately. Cloudflare Workers, D1, and Queues provide the hosted backend; a Node/SQLite implementation supports local or combined hosting. Preserve existing inquiry data, authorization, and migration history when releasing changes. [Contact setup and release procedure](docs/CONTACT_SETUP.md) covers credentials, optional birthdays, retry handling, migrations, readiness checks, and Node/Caddy deployment.

The Programs page automatically displays public uploads and playlists for **@RayanFMRadio** from a separate Cloudflare Worker and D1 catalog. A program with a playlist assigned in the CMS also displays its episodes in a scrollable menu on its detail page, with pagination for longer playlists. Recorded videos offer one-minute YouTube previews with links to continue on YouTube. [YouTube setup](docs/YOUTUBE_SETUP.md) covers the server-side API key, synchronization, retention, privacy notice, preview player, and release checks. API keys and Google credentials belong in private backend configuration or Worker secrets. Public API origins use `VITE_CONTACT_API_BASE_URL`, `VITE_YOUTUBE_API_BASE_URL` and `VITE_STAFF_API_BASE_URL` (the shared CMS content origin).

For a local GitHub Pages deployment through `npm run deploy`, supply both public API origins in the build environment; that command does not read the workflow's defaults or manual inputs:

```sh
VITE_CONTACT_API_BASE_URL=https://rayan-fm-contact-api.rayanfm902.workers.dev \
VITE_YOUTUBE_API_BASE_URL=https://rayan-fm-youtube-api.rayanfm902.workers.dev \
npm run deploy
```

The static build generates known page URLs directly. Every build reads the CMS's public staff and published chairman feeds for the About page's static HTML. `PRERENDER_CMS_ORIGIN` can select another public CMS for that read; otherwise it uses an explicitly supplied `VITE_STAFF_API_BASE_URL` or `https://admin.rayanfm.net`. If a feed is unavailable, its profiles or statement are omitted rather than filled from repository content. `public/404.html` supplies the GitHub Pages fallback for other deep links; keep its `noindex` behavior. Static hosting does not provide `/api` endpoints. See [Search discovery](docs/SEO.md) for rendering and canonical URLs, and [Analytics and Tag Manager](docs/ANALYTICS.md) for measurement configuration and verification.

## License

[MIT](LICENSE).
