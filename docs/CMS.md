# Rayan FM CMS

CMS timestamps and scheduling fields use As-Suwayda time (السويداء, using `Asia/Damascus`), including publishing and removal dates, HR deadlines and interviews, Messenger schedules, analytics and audit history. The interface language changes date formatting, while the timezone stays fixed regardless of the device location. APIs and database records keep their UTC instants. Provider analytics calendar dates and reporting timezone metadata retain their original meaning.

The CMS is a separate Vue application in `admin/`, hosted by `server/cms/worker.mjs` at **https://admin.rayanfm.net**. It does not include the public website's player or navigation. **rayanfm90.2@gmail.com** remains the platform owner and the sole account authorized to assign Newsroom roles. Category-scoped staff use the [Newsroom](NEWSROOM.md); those roles do not grant access to unrelated station or HR modules. See its activation checklist for migration, Google Access and private email-service setup before releasing these extensions.

The [Publishing Center](PUBLISHING_CENTER.md) at `#/publishing` adds drafts, channel previews, editorial review, approval, scheduling, and separate website/Facebook/Instagram delivery records. Its publishing migration and branded public news routes are deployed, with website publishing enabled after editorial approval. Facebook and Instagram still require separately authorized publishing credentials; existing analytics credentials do not grant publishing access. `npm run cms:deploy` verifies the remote migration history and publishing schema before deployment.

Public News now has Vue views at `src/pages/news/main.vue` and `NewsArticle.vue`, using the standard website header, footer and persistent radio player. Their credential-free, no-store JSON endpoints are `GET /api/news?page=1&lang=en` and `GET /api/news/:slug?lang=en`; both support HEAD and expose only published, unexpired content. Archives return up to 100 localized summaries with pagination. Article responses retain the original/translation language, canonical URL and current language alternates. RSS and sitemap URLs are unchanged.

The pages share `src/features/news/stores/useNewsStore.ts` through the installed Pinia instance. Archive and article data have separate loading, error, language and request state; store getters expose posts, totals and pagination. Each visit, route change or retry reads fresh CMS data. Requests are cancelled when superseded or their page unmounts, and late responses cannot replace newer content. News content is not saved to browser storage.

Deploy the CMS/API first, then the frontend. The CMS keeps the existing standalone News page until the fetched frontend shell contains `<meta name="rayan-news-renderer" content="vue">`; after the new frontend is available, direct News loads receive published HTML and metadata inside that same Vue shell. Vue then renders and navigates News without replacing the shared player. Local `npm run dev` serves News through Vite and runs the checkout's `/api/news` handler against the existing public publication feed. This lets local News work before the new CMS route is deployed. Older archive pages use the public paginated News sitemap and fresh public article reads; no content snapshot is stored. Explicit `CMS_DEV_API_TARGET` or `STAFF_DEV_API_TARGET` bypasses this development adapter and uses the configured backend. Feed/XML requests continue to use the server endpoints.

The [custom Messenger service](MESSENGER_CLOUDFLARE.md) is the live Page responder. Its **Messenger** section at `#/messenger` uses protected `/api/admin/messenger/*` routes, a dedicated Worker/D1/Queue and a server-side service binding. Dedicated long-lived Meta credentials, callback and app/Page subscriptions are verified; live welcome, consent, preference and opt-out tests passed. Public sending is enabled with the temporary tester restriction removed, ordinary 24-hour eligibility checks and a 200/day cap. The Published custom app is the default receiver and Manychat is disconnected from Meta; its [runbook](MESSENGER_SETUP.md) preserves the former pilot's history. Facebook analytics/comments credentials remain separate.

The application verifies the manager session before mounting its navbar or any editor/report, including direct section links. Signed-out visitors see only a minimal Google sign-in screen, without the management menus, introductory staff content or approved account email. **View website** and **Sign out** live in the shared navbar on every authenticated section. Confirmed Access expiry or sign-out removes all cached CMS views; ordinary provider permission errors and temporary network failures remain separate from the manager's sign-in. The session is rechecked when the page regains focus or visibility, every minute while visible, and before restoring a cached browser page.

Employee management lives in `admin/src/EmployeeProfiles.vue`. The CMS shell keeps that editor mounted when switching to **Chairman Message**, **Unified Analytics → Website**, **YouTube**, **Facebook**, **Instagram** or **Live radio**, preserving unsaved staff drafts. The [website analytics module](GA4_CMS.md) uses the same administrator authentication and a separate read-only Google reporting credential. The [YouTube analytics module](YOUTUBE_CMS.md) uses a dedicated channel-owner OAuth connection for private activity, optional revenue and live monitoring. The [Facebook analytics module](FACEBOOK_CMS.md) uses its verified read-only Page token. The [Instagram module](INSTAGRAM_CMS.md) uses its separately authorized User credential; live 7-day and 28-day account Insights, sampled Reels and country distributions were verified on November 29, 2026. The [live radio module](RADIO_API.md) reads current aggregate SHOUTcast statistics. Its protected connection form can validate and encrypt the existing SHOUTcast broadcaster/source password for listener reporting, with country estimates calculated from a bundled offline database. Existing MediaCP customer API keys remain supported.

## Content workflow

Messenger administration lives in `admin/src/MessengerManagement.vue`. Its deployed service connection supports contacts, topic counts, current 24-hour eligibility, templates, rules, audit events and campaign drafts. Authenticated service status returned HTTP 200 with real initial statistics zero. The deployed browser check passed: Messenger navigation, overview and tabs render with Page `160133870515753`, `v27.0`, cap 200, real zero metrics and the disabled-sending/provider-setup state. A campaign requires a recipient preview and explicit revision-aware approval before scheduling; pause and cancel controls remain available. Contact deletion removes its private preference, webhook and delivery records. The existing staff editor remains mounted when navigating to Messenger.

The CMS proxy now has the `MESSENGER_SERVICE` service binding and a matching server-only `MESSENGER_ADMIN_SECRET`; browser code never receives that secret or a Meta token. Authenticated internal status now reports `configured=true`, all Page/storage/queue/secrets readiness flags true, sends disabled and real statistics zero. The earlier browser check showed provider setup still needed; credential installation subsequently completed. An unbound service still displays setup readiness without fabricated audience statistics. Deployment and cutover instructions are in the custom service runbook. Existing CMS secrets and migrations were preserved, with no CMS migration pending.

- Enter each staff member's English and Arabic name manually. Names are never sent for translation.
- Enter the required job title in Arabic. The short Arabic biography is optional. On save, Workers AI translates changed nonempty Arabic fields into English using `@cf/qwen/qwen3.8-27b`, with instructions for radio terminology. Leaving or clearing the biography keeps both language versions empty. Existing English translations are kept when the corresponding Arabic text has not changed. Arabic titles allow up to 640 characters and descriptions up to 2,400; generated English has room for up to 2,560 and 9,600 characters respectively. Incomplete or invalid model responses are rejected.
- The dashboard shows the saved English text for review beside right-to-left Arabic source fields. If translation fails, the saved profile is preserved and the draft remains available to retry.
- A portrait is optional. Upload a JPEG, PNG, or WebP portrait, or use **Remove photo** to clear an existing portrait. The dashboard resizes uploads to a maximum 512-pixel edge; the server validates the file signature and enforces a 768 KiB storage limit. Profiles without photos use initials.
- Each saved profile shows **Public profile pages** links in Arabic and English. Canonical URLs use the saved English name in lowercase with underscores, such as `/team/mazen_abu_hamdan/`. Duplicate names receive a stable unique suffix. Renaming the English name saves the previous address as an alias; old IDs and previous name URLs redirect to the current page. Unsaved drafts have no public page. The dedicated `/team/` directory and `/en/team/` show every active saved profile, with a localized link from About and back links from individual profiles. Public pages, profile search metadata, the main sitemap and existing public update feeds follow saved CMS changes; deletion removes the public page. Search engines choose when to crawl and index changes.
- Save publishes the profile to the public staff feed. Concurrent edits are protected by a revision check; stale drafts receive HTTP 409 rather than overwriting a newer edit.
- **Delete profile** asks for confirmation, then removes that saved profile from the active CMS directory and live website feed. The database archives the record and keeps its edit history and existing media. Deletion uses the saved revision and the same Google session and CSRF protection as editing.

The original five staff profiles, existing translations, and exact WebP portraits were imported into the dedicated `rayan-fm-cms` D1 database (`c557e6d2-021b-4e74-8e2b-5a3b87411e3c`). Photos are stored as bounded D1 BLOBs because R2 is not enabled in this account. The historical import now lives at `deployment/cms/seed/staff.json` for database initialization and tests only; the public frontend does not import it. Re-running the import does not overwrite manager edits.

## Program management

Open **Programs** at `#/programs`. The program editor uses an English interface with right-to-left Arabic content fields. Select an existing program or choose **Add program**. Edit its Arabic name, presenter, broadcast schedule, description, category and label, duration, frequency, hashtags, artwork, display order and website visibility. English fields are optional and entered manually; the website uses Arabic when an English value is empty. Search summaries can be edited separately from the full program description. The page introduction editor controls the program directory heading, description and closing note in both languages.

Choose a playlist under **Station playlists**, or paste a public YouTube playlist URL or ID under **Playlist URL or ID**. The dropdown reads the station's existing synchronized public YouTube catalog through the protected CMS endpoint; **Refresh YouTube playlists** reloads those choices. When the catalog cannot be read, the saved playlist and manual URL field remain available. Save the program to publish the selection. A linked program displays its available public episodes in a scrollable list on the website, with **تحميل المزيد من الفيديوهات** for longer lists. Selecting a recorded episode opens the existing one-minute preview and pauses the live radio; full playback continues on YouTube. Clear the playlist field and save to remove the episode section.

Saving a visible program updates the public CMS feed. Saving with visibility disabled hides it; **Delete program** archives the saved record after confirmation. Both operations use the saved revision and preserve a newer edit made in another session. Unsaved edits remain available when switching CMS sections. Uploads use the existing protected image endpoint and become public only after the program is saved. Changing the program slug changes its descriptive URL; previously shared internal-ID URLs continue to resolve the saved program.

Migration `0018_station_programs.sql` adds the program records, directory copy and edit history, and imports the eight original program descriptions. `deployment/cms/seed/programs.json` and `programs-page.json` preserve that initialization content for migrations and tests. They are not read by the public frontend. Apply the migration to the intended CMS database, release the CMS Worker/editor, then build and release the frontend. The migration links five verified playlists for the morning program, عناقيد نبطية, نباهم, ذهب عتيق and نافذة على القانون. Programs without a verified match remain unlinked; managers can select or change any playlist in the CMS.

| Route | Purpose |
| --- | --- |
| `GET /api/station-programs` | Published programs and directory copy for the public website |
| `GET /api/admin/programs` | Saved program editor records, including hidden programs |
| `POST /api/admin/programs` | Create a program |
| `PUT /api/admin/programs/:id` | Save a revision of a program |
| `DELETE /api/admin/programs/:id` | Archive a saved program revision |
| `PUT /api/admin/programs-page` | Save the directory heading, introduction and note |
| `GET /api/admin/program-playlists` | Read station playlist choices for the editor |

The separate YouTube catalog continues to use `GET /api/programs` and `GET /api/videos`; it is not the CMS program directory. The CMS reads playlist choices through its `YOUTUBE_CATALOG` service binding to `rayan-fm-youtube-api`, avoiding same-account public Worker fetch restrictions. Keep `/api/station-programs` publicly readable alongside the other public content feeds. All `/api/admin/*` routes remain protected by the existing Google administrator session, and writes require the existing CSRF and revision checks.

## Markdown editing and previews

The Publishing Center opens articles in **Visual editor**, with live text formatting and inline image/video handling. Toolbar buttons toggle the current formatting, and **Undo**/**Redo** are available while editing visually. **Markdown source** remains available for direct source editing. Opening a draft or switching modes does not rewrite its source until content is edited. Articles retain their 20,000-character source limit and existing save, review, approval and publication workflow.

Programs, Employee Profiles, and Chairman Message use the same safe Markdown rules as the Publishing Center. Program descriptions and directory introductions/notes, Arabic employee biographies, and both chairman message fields have formatting buttons, a Markdown guide, **Check formatting**, and **Preview content**. The preview updates while typing and suggestions identify common mistakes by line. Original Markdown remains in the field and save payload.

Use `## Section heading`, `### Subheading`, `**bold**`, `*italic*`, lists, quotes, code, and complete HTTP(S) links. Headings fit their surrounding public page so embedded profiles and messages do not add a new H1. Raw HTML stays inert; supported HTTPS image references and YouTube, Vimeo or direct-video references render through the shared formatter. The Publishing Center's **Add image** and **Add video** controls insert this media inside the article, separately from its featured image. Program names, employee names/job titles, schedules and SEO summaries remain plain text. Program descriptions retain their 12,000-character limit, page introductions/notes 3,000, Arabic staff biographies 2,400, and chairman messages 50,000 per language.

Staff English biographies remain generated and readonly. Biography and chairman translations preserve Markdown, links, code and factual values. Chairman draft saving, English review and explicit publication still apply. Public Vue pages and live CMS HTML share the formatter; program cards, search metadata, schema and discovery feed summaries use readable plain text.

## Arabic-first staff editing

Staff writes accept `nameAr`, `nameEn`, `positionAr`, optional `bioAr`, optional `image`, `sortOrder`, and optional `socialLinks`; updates also require the saved `revision`. Generated `positionEn` and `bioEn` are not editable input. Responses and the public feed retain both language versions with the same field names as before. Names in both languages remain manual and are never sent to AI. Changing only names, links, portraits, or display order reuses saved English text. Clearing the Arabic description clears both descriptions without calling AI.

Apply migration `0008_staff_arabic_source.sql` before deploying this editor and Worker. It widens English storage without changing any saved profile values, media, timestamps, revisions, or audit records. The public parser must also be released to accept longer English translations. Existing profiles load their saved Arabic title and biography as the source; deployment does not bulk translate or rewrite them. Old open editor tabs must be refreshed because English source submissions are rejected. Failed translations keep the existing saved profile and the editable draft.

## Optional staff social profiles and YouTube episodes

Each employee profile has optional Facebook, Instagram, LinkedIn, GitHub, and YouTube links. Enter the complete public HTTPS profile URL in the corresponding CMS field. The YouTube field also accepts a video, Short, livestream, or playlist URL, so a team member can link an episode now or a collection of future episodes later. Leave a field empty to omit its website icon; saving a cleared field removes that link. Only supplied links appear beneath the profile biography, and a profile with no links has no empty social row.

The API exposes `socialLinks` with the keys `facebook`, `instagram`, `linkedin`, `github`, and `youtube`, each a string. New profiles default to empty strings. Updates from an older client that omits `socialLinks` preserve existing links; when the object is supplied, omitted platform keys become empty. Links use the same normalization rules in the editor, public parser, and Worker: the URL must belong to the selected platform, use HTTPS, and identify a public profile or supported YouTube destination. Credentials, unsafe schemes, provider redirect/login pages, and unrelated hostnames are rejected. Link edits do not invoke translation. Existing session, CSRF, revision, and write-rate checks remain in force.

Migration `0007_staff_social_links.sql` adds one JSON object column with an empty default. It preserves current staff names, biographies, portraits, revisions, timestamps, settings, media, and audit entries. Apply this additive migration to the intended CMS database before releasing the updated Worker/editor, then publish the public frontend using its existing workflow:

```sh
npm run cms:d1:migrate:local
npm run test:cms
npm run test:cms:ui
npm run type-check
npm run lint:check
npm run cms:worker:build
# Production release, after reviewing the migration and build:
npm run cms:d1:migrate:remote
npm run cms:deploy
```

The source update does not fill in anyone's links, apply a remote migration, or publish a real profile. Managers supply the links they want made public after deployment.

## Chairman message

**Chairman Message** is a separate CMS section at `/#/chairman-message`. It keeps one statement for **Tarek Abu Saleh / طارق أبو صالح**, with the fixed website title **Chairman of the Board / رئيس مجلس الإدارة**. Its record and publication snapshot are independent of employee profiles and analytics. Switching CMS sections preserves unsaved editor fields.

1. Upload the chairman's JPEG, PNG or WebP portrait. The existing photo optimization, signature validation, bounded D1 media storage and CSRF protection also apply here. Until a real portrait is supplied, the editor shows a placeholder and publication stays disabled.
2. Enter the names and Arabic message, then choose **Save Draft**. Each language supports up to **50,000 characters**. Changed Arabic text generates an English translation using the existing Workers AI binding. Names are supplied manually. Review the saved English text and correct it as needed. A review of the old English text cannot skip translation after Arabic changes.
3. If translation is unavailable, the Arabic draft is still saved. Retry translation or correct and review the English version; unchanged stale English cannot be marked current by checking the review box. Saving an unresolved draft retries automatic translation. The draft cannot be published with an unresolved translation. The previous public statement remains available.
4. Use **Preview** to inspect both languages. Save any edits before publication. **Publish** copies the saved, reviewed text and photo into the public snapshot, assigns the first publication timestamp, and retains it on future publications. Last-updated time changes separately.

Saving or translating a draft never updates the public snapshot. A revision check rejects concurrent writes with HTTP 409. Publishing requires both names, both messages, a stored portrait and a current or explicitly reviewed English version. Only the approved published snapshot is returned publicly; before the first publication the public API returns `{"message":null}` and the About page omits the section. There is no public draft fallback.

Migration `0004_chairman_message.sql` creates the singleton draft/publication storage and imports the original Arabic and English Contact-page paragraphs as a draft, with no photo or publication date. It does not modify employee tables or existing content. The Contact accordion and the About page's establishment highlight and statistics cards are removed by the frontend update; staff profiles, contact form, phone, email and other frequency references remain available.

Migration `0005_chairman_message_limits.sql` widens the message fields to 50,000 characters while preserving the current draft, portrait, published snapshot, revisions, timestamps and audit history. Long translations are processed in ordered sections of at most 1,500 characters, with at most four provider requests in flight, a 90-second per-section deadline and a three-minute overall deadline. A partial or truncated English result is never saved as a complete translation. The chairman API accepts JSON bodies up to 1 MiB; staff content limits stay separate.

| Endpoint | Purpose |
| --- | --- |
| `GET /api/public/chairman-message` | Published snapshot only, or `message: null` |
| `GET /api/admin/chairman-message` | Current editor draft and publication metadata |
| `PUT /api/admin/chairman-message` | Save draft; automatically translate changed Arabic |
| `POST /api/admin/chairman-message/translate` | Retry Arabic-to-English translation and save the draft |
| `POST /api/admin/chairman-message/publish` | Publish the saved reviewed revision |

The draft fields are `name_ar`, `name_en`, `message_ar`, `message_en`, `photo_url`, `status`, `published_at`, `updated_at`, `revision`, `published_revision` and `translation_status`. PUT accepts the editable fields and `revision`, with optional `english_reviewed`. Translate accepts `message_ar` and `revision`; publish accepts `revision`. All write endpoints use the existing write-rate limit, Access identity, same-origin requirement and session-bound CSRF token. The public response excludes editor revisions and translation state, and resolves the portrait to its absolute CMS URL.

The About component reads this endpoint through `VITE_STAFF_API_BASE_URL`, formats the publication date in the visitor's language and preserves plain-text paragraph breaks. It never renders stored message text as HTML. Development and production default to `https://admin.rayanfm.net`; a local CMS Worker can be selected explicitly for local editing. No chairman names, message copy or portrait are supplied by a frontend fallback. No new translation secret or public credential is required: Workers AI remains server-side.

Release this feature after checks pass:

```sh
npm run cms:d1:migrate:local
npm run test:cms
npm run test:cms:ui
npm run type-check
npm run cms:worker:build
# Apply the additive migration before deploying its routes/editor:
npm run cms:d1:migrate:remote
npm run cms:deploy
# Deploy the public frontend through its existing Pages workflow.
```

Check that the anonymous public response is `message: null` until approved publication, admin endpoints still require Access, and both public languages load without the removed blocks. Uploading a portrait and publishing the official statement are separate editorial actions in the CMS.

## Google administrator access

Cloudflare Access protects production editing. The Worker independently verifies the Access token's signature, trusted issuer, application audience, expiry, and exact approved email. It rejects an unverified email header. Every write also requires the same browser origin and a session-bound CSRF token. There is no development authentication bypass in the production Worker.

HTML responses include a fresh, cryptographically random CSP nonce in the `script-src` response header. [Cloudflare JavaScript Detections](https://developers.cloudflare.com/cloudflare-challenges/challenge-types/javascript-detections/#if-you-have-a-content-security-policy-csp) reads that nonce and applies it to its injected scripts. This allows bot detection to run without `unsafe-inline` or a fixed script hash. The CMS bundle stays on the same origin, HTML responses retain `Cache-Control: no-store`, and API/non-HTML responses retain their existing CSP.

On December 2, 2026, the blocked `sha256-tcVoiR4VjMgy+8h11bCx5fFc6Tg0EcDzhNSYEEwNddw=` script was traced to Cloudflare's unnonced `google_tags_first_party` marker and a second gateway loader, conditionally injected into browser-like HTML responses. **Set up tag** was already off and did not prevent injection. With user approval, Google Tag Gateway was disabled zone-wide; [Cloudflare documents that individual subdomains cannot be excluded](https://developers.cloudflare.com/google-tag-gateway/#zone-level-configuration). Reloading the CMS Live radio page produced no CSP errors. The nonce remains for JavaScript Detections; no `unsafe-inline` or script-hash exceptions were added. The public website retains its explicit GTM loader; GA4 event delivery was not verified during this fix.

The separate Cloudflare-hosted Access login page at `wild-truth-d022.cloudflareaccess.com` was also observed blocking its own `data:image/svg+xml` favicon (`<link rel="icon">`, SVG viewBox `0 0 62 50`). Its response uses `default-src https: 'unsafe-inline'` without `img-src`. This is a hosted login-page icon issue: the CMS already permits `data:` images, and changing its Worker CSP cannot change the policy on Cloudflare's login origin.

The self-hosted Cloudflare Access application protects **admin.rayanfm.net/api/admin** and its child paths:

1. Zero Trust Free is enabled in the station Cloudflare account. Its team domain is `https://wild-truth-d022.cloudflareaccess.com`. The owner approved Google-only CMS access setup on November 20, 2026.
2. The **Google** identity provider uses a dedicated OAuth client for Access and requests only `openid`, `email`, and `profile`. Its connection test returned the approved station identity. Google client-secret entry and replacement were completed by the owner.
3. The initial owner setup used only the Google login method and one allow rule for **rayanfm90.2@gmail.com**, with a 24-hour session. Current Newsroom staff access also uses the signed External Evaluation policy described in [Newsroom access](NEWSROOM.md). Google sign-in identifies the person; the current membership and role permissions decide which reports or editors they can open. The owner account retains exclusive control over role assignment and Facebook connection/settings changes.
4. The team domain and application AUD are set in `CMS_ACCESS_TEAM_DOMAIN` and `CMS_ACCESS_AUD` in `deployment/cms/wrangler.jsonc`. Application ID: `6ffdb686-19d9-438b-b2af-198a4ae69b85`; policy ID: `c8ebdc8b-37f1-4aae-8861-1f3f84663009`; Google provider ID: `5a50a72f-133b-4779-8b2e-ddd819dd0eb0`.
5. A stable random `CMS_CSRF_SECRET` is stored as a Cloudflare Worker secret. To replace it, use `wrangler secret put CMS_CSRF_SECRET --config deployment/cms/wrangler.jsonc`; do not commit it.
6. Rebuild and deploy with `npm run cms:deploy` after any configuration or source update, then verify sign-in and the public feed.

Keep **GET /api/staff**, **GET /api/station-programs**, **GET /api/public/chairman-message**, **GET /media/** and **GET /api/radio/status** outside the Access application. These provide the website's read-only staff, programs, photos and basic radio status. Detailed radio statistics remain under **GET /api/admin/analytics/radio**. Protecting the whole hostname without path exceptions would prevent public website refreshes. `/api/admin/login` starts Access authentication and returns to the CMS after a successful sign-in. Authenticated GET/HEAD visits to `/api/admin` and `/api/admin/` also redirect to `/`, so Access can return users to its configured application base without an API 404. Logout uses `/cdn-cgi/access/logout?returnTo=https%3A%2F%2Fadmin.rayanfm.net%2F`; [Cloudflare's supported return destination](https://developers.cloudflare.com/cloudflare-one/access-controls/access-settings/session-management/#log-out-as-a-user) takes the signed-out user back to the CMS sign-in screen. Redirects do not accept an arbitrary client-supplied destination.

The approved email is also checked in server code. Changing the frontend's displayed account does not grant access. Runtime secrets must never be placed in a `VITE_` variable or committed to Git.

## Build, migrate, and import

```sh
npm run cms:build
npm run test:cms
npm run test:cms:ui
npm run type-check
npm run cms:worker:build
# Explicitly initialize the intended database:
npm run cms:d1:migrate:local
npm run cms:seed:local
# Production initialization/import, already completed for the initial five profiles:
npm run cms:d1:migrate:remote
npm run cms:seed:remote
# Publish the separate dashboard after access configuration:
npm run cms:deploy
```

The seed helper chunks binary data below D1's SQL statement limit. Existing IDs, manager edits, and current images are preserved on repeated imports. No contact or YouTube tables are changed.

`npm run cms:dev` builds the admin assets and starts the local Worker on 8789 and dashboard dev server on 5174. Copy `deployment/cms/.dev.vars.example` to the ignored `.dev.vars` when providing private local settings. Local protected editing still requires a valid signed Access identity; tests use isolated, in-memory fixtures rather than a runtime login bypass. `npm run dev:cloudflare` includes the CMS Worker for the public website's `/api/staff`, `/api/station-programs`, `/api/public/chairman-message` and `/media` proxies.

## Public website

`VITE_STAFF_API_BASE_URL` is an optional public HTTPS origin. Development and production default to `https://admin.rayanfm.net`; a local CMS Worker must be selected explicitly when testing local content. Staff refreshes are read-only, omit credentials, and have a bounded timeout. Names, titles, biographies, and pictures switch with the website language. Before a successful CMS response there are no frontend-supplied people; an unavailable feed shows its loading/error state. A later failed refresh may retain the last successful CMS response from the current session, but never restores the historical import.

The staff and program feeds reflect saves and deletions without a frontend redeployment when visitors load the page. A successful empty feed clears the directory; a later failed request does not restore deleted records. Every static build reads the public CMS staff, program and published chairman feeds once for search-engine HTML. Set `PRERENDER_CMS_ORIGIN` to choose another public source for that read; otherwise it uses an explicitly supplied `VITE_STAFF_API_BASE_URL` or `https://admin.rayanfm.net`. Only validated CMS responses enter that snapshot. If a feed is unavailable, its profiles, programs or statement remain absent; the build does not read bundled initialization content. `dist/programs-snapshot.json` records the exact public program document used by the build, or `null` if unavailable, for deployment verification. This file is not a runtime fallback. Program pages, sitemap links and metadata are generated from the same validated feed. A static CMS snapshot reflects the build-time publication and is refreshed on the next build, while the browser reads the current public feed. CMS pages and APIs carry `noindex` and are separate from the public website's analytics tags.

References: [Cloudflare Access token validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), [translation model](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

## Deployment verification — November 20, 2026

The CMS Worker and assets are deployed at `https://admin.rayanfm.net`. The public feed returned all five original profiles, and all five served portraits matched the imported source files byte for byte. Production CORS accepted the station origin and rejected an unrelated origin. The dashboard served `noindex` headers. A real Workers AI request through the final translation helper returned readable Arabic for a radio job title and a short biography.

The Google provider connection test succeeded after the owner corrected the client secret. Google-only Access protection and the exact-email policy are configured, and the Worker secret is stored. The approved account signed into the deployed dashboard and loaded all five profiles. Anonymous editing requests redirect to Access while the public feed and portraits remain readable. The public website integration refreshes staff cards from that feed when visitors open the About page.

## Optional details and deletion release — November 21, 2026

Migration `0002_optional_staff_details.sql` was applied locally and to the dedicated production CMS database. It preserves existing profiles, audit history, settings, and media while allowing empty biographies and portraits. All six current profiles remained active after the migration; manager edits made during the update were retained.

The deployed dashboard includes **Delete profile**, **Remove photo**, and optional-description controls. An isolated HTTP check created a profile with names and a job title only, then deleted it and verified its absence from the feed. No real staff profile was deleted for testing. Eleven CMS integration tests, eight dashboard tests, 151 public frontend tests, type checking, lint, both builds, and 38 generated-page checks passed. Live checks confirmed the updated dashboard assets and continued Google Access protection.

## Chairman CMS release — November 22, 2026

Migration `0004_chairman_message.sql` was applied to the dedicated production CMS database, then Worker version `51c813cf-0c4e-4038-873d-ccbe2fc936b5` was deployed. Read-only production checks confirmed the new dashboard asset, `noindex`, the existing public staff feed, and Access redirects for anonymous chairman editing requests. The public chairman endpoint returns `message: null`; station-origin CORS is accepted and an unrelated origin is denied. The imported statement remains an unpublished draft with no portrait.

Validation passed: 150 CMS integration tests, 142 CMS UI tests, 174 public frontend tests, 18 Cloudflare tests, Contact and YouTube runtime suites, all TypeScript checks, lint, both application builds, the Worker dry run, and 38 generated-page checks. Browser preview access failed, so visual mobile/desktop inspection and a real signed-in translation/upload/publish session remain unverified. No official chairman statement was published during testing.

## Expanded chairman translation capacity — November 22, 2026

Migration `0005_chairman_message_limits.sql` was applied and CMS Worker version `abde0f37-d30b-461f-8ecf-31ed7c78ba17` deployed with 50,000-character editors, visible character counters and longer translation deadlines. Regression tests cover exact preservation of an edited draft, published snapshot and audit history, ordered long-message translation, concurrent-request limits, deadline handling and stale-review recovery. The public parser accepts the same expanded content size.

All 158 CMS integration tests, 146 CMS UI tests, 175 public frontend tests, TypeScript checks, lint, both builds, the Worker dry run and 38 generated-page checks passed. A real Workers AI request translated a synthetic 2,299-character Arabic fixture into 3,214 English characters in 19 seconds. This check used no private draft and performed no CMS content writes. Existing drafts should use **Retry translation** to regenerate an older English version.

Subsequent tuning uses 2,500-character sections, up to four concurrent requests, a 60-second section deadline and a three-minute overall deadline. It also preserves numeric-only tails, adds spacing at unavoidable hard splits and records sanitized failure categories. These updates shipped with CMS version `862024c0-d37d-4be2-b202-0c0383ec54be`. The long synthetic live check encountered provider failures; maximum-length live translation remains unverified, while boundary, ordering, timeout and draft-preservation tests pass. No private chairman draft was sent during live verification.

On December 13, 2026, translation requests explicitly disabled model thinking using the provider’s documented `chat_template_kwargs.enable_thinking` option. Staff requests have a 90-second deadline. Chairman sections use the limits above; the overall deadline stays three minutes. The supplied 3,056-character statement was translated through live provider calls and its results passed the production Markdown/fact checks, including the year 2011. No draft or published content was modified. CMS request deadlines release stalled progress indicators and require saved-state reconciliation after an uncertain mutation. Unchanged saved English can also be explicitly reviewed against its matching saved Arabic revision.
