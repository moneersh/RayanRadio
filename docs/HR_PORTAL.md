# Rayan FM HR — Opportunities & Recruitment

The module uses the existing Vue website, English CMS, `rayan-fm-cms` Worker and `CMS_DB` D1 database. Public content supports Arabic/RTL and English. It introduces no applicant accounts and seeds no example positions or applicants.

## Public and administrative routes

| Purpose | Arabic | English |
| --- | --- | --- |
| Current opportunities | `/careers/` | `/en/careers/` |
| Opportunity | `/careers/:slug/` | `/en/careers/:slug/` |
| Private application form | `/careers/:slug/apply/` | `/en/careers/:slug/apply/` |
| Private confirmation | `/careers/success/` | `/en/careers/success/` |

The CMS **Opportunities** workspace contains the overview, opportunity editor/preview, published and archived opportunities, per-position and all-application tables, applicant details and recruitment settings. Counts and tables come from saved records.

Public APIs are `GET /api/careers`, `GET /api/careers/:slug` and multipart `POST /api/careers/:slug/apply`. The list returns only current published opportunities. A known closed opportunity can remain readable, with applications disabled and noindex metadata. No public endpoint returns applicant records, notes or document downloads.

Authenticated APIs under `/api/admin/hr/` provide dashboard statistics, opportunities, publication/closure/archive actions, applications, notes/history, secure file downloads, per-position CSV exports, settings and memberships. Writes require the existing CMS session, same-origin CSRF validation and the relevant server-side HR permission. Optimistic revisions prevent overwriting concurrent edits.

## Deployment prerequisites

1. Apply `deployment/cms/migrations/0019_hr.sql` through the existing `npm run cms:d1:migrate:remote` workflow. It adds recruitment tables independently of existing station programs, staff and publications.
2. Apply `deployment/cloudflare/migrations/0004_hr_notification_receipts.sql` to the contact database before deploying the contact mail entrypoint.
3. Create the private R2 bucket `rayanfm-hr-private` and bind it to the CMS Worker as `HR_FILES`. R2 account activation may require the account owner. Do not enable an R2 public development URL or custom public domain for this bucket.
4. Configure `HR_TURNSTILE_SITE_KEY` and the secret `HR_TURNSTILE_SECRET` for the public website. Verification requires action `careers_apply` and hostname `rayanfm.net` or `www.rayanfm.net`. The rate-limit hash uses `HR_RATE_SECRET`, falling back to the existing server-side `CMS_CSRF_SECRET`.
5. Deploy the contact Worker with its private `HrEmailService` entrypoint, and bind CMS `HR_EMAIL` to that entrypoint. It uses the existing server-side Google mail connection; no mail credential enters the browser or CMS response.
6. Enable acceptance in recruitment settings after storage, Turnstile and the notice have been configured. The initial setting is **off**. Missing required bindings keep public acceptance disabled and submission requests fail before saving a CV.

`npm run cms:deploy` builds CMS assets, verifies the account/database identity, requires all local migrations to be applied, and checks the publishing, program and HR table columns before deploying the existing Worker. This guard reads schema metadata rather than applicant information and does not apply migrations or reset storage itself.

The build gateway also exposes the read-only `/api/careers` feed. Static builds require a validated Careers response and write `dist/careers-snapshot.json`; unavailable content blocks deployment instead of publishing an empty directory.

## Roles and access

The existing signed Google/Cloudflare Access identity supplies each actor's email. `rayanfm90.2@gmail.com` is the initial, immutable Super Admin and notification recipient. Other HR roles live in `hr_memberships`; there is no new user/password system.

| Role | Scope |
| --- | --- |
| Super Admin | All HR operations, membership administration and applicant-data deletion |
| HR Manager | Opportunity and recruitment management, assignment, hiring, export, settings; no applicant-data deletion |
| HR Reviewer | Opportunity reading and review/download/notes/status actions for assigned applications only |
| Other users | No applicant access |

A membership does not automatically change Cloudflare Access policies. An added Google account must also be admitted by the existing Access application. HR-only users receive the HR workspace; other CMS modules retain their existing authorization. Reviewer assignment restrictions are enforced by backend queries and individual-record checks.

## Applications and private CVs

An application requires first/last name, email, a CV, the current recruitment privacy version/consent and a valid Turnstile token. Phone is optional; cover-letter requirements come from the opportunity. Accepted extensions are PDF, DOC, DOCX, RTF, TXT and ODT, capped at 10 MiB. Backend validation checks format/content as well as extension and size.

A UUID submission key and content fingerprint protect retries. The backend rechecks publication state and deadline while saving the application, document metadata, status history and notification outbox. A network retry reuses the key; a conflicting payload does not replace a saved application. Uploaded objects use generated keys such as `opportunities/<opportunity-id>/<application-id>/resume-<file-id>.pdf`.

**CVs remain quarantined until a private scanner is connected.** This was explicitly selected for the initial rollout. Private storage is not a malware verdict. No manual “mark clean” action is exposed. Download requests return `423 hr_resume_quarantined` until a trusted scan reports `clean`.

An optional private `HR_SCANNER` service binding receives `POST https://hr-scanner.internal/scan` with the stored file bytes, content type, `X-File-ID` and `X-File-SHA256`. It must return bounded JSON `{ "status": "clean" | "infected", "sha256": "<matching digest>" }`. Missing services leave files pending; scan errors remain blocked and retry. The scanner must be chosen/configured before any CV is sent to an external scanning provider.

Authorized downloads are private, non-cacheable attachments with restrictive browser headers and an audit record. CVs are never attached to email, published in a sitemap or given public R2 links. CSV exports require export permission, are audited, and neutralize spreadsheet formula prefixes.

## Notifications, retention and privacy

Application acceptance does not wait for email. Durable `hr_outbox` records cover confirmation, new application, reviewer assignment, interview invitation, offer, rejection and approaching deadlines. Internal messages link to authenticated CMS records and omit CVs. Applicant-facing messages use the application's language.

The CMS minute job claims pending messages and retries failed delivery through the private contact mail service. Contact-side notification receipts deduplicate confirmed sends. Ambiguous delivery is retained for operator reconciliation rather than blindly sending a duplicate. Mail failure does not delete or reject an accepted application.

Recruitment settings contain the Arabic/English notice, its version, notification address and retention period. The default is 12 months; supported configuration is 1–60 months. Each application records its consent version/time and calculated retention date. The minute job schedules expired records for deletion, excluding accepted, hired and offer-sent records. Deletion hides records immediately, removes private objects first and then deletes associated personal records; storage failures retain a retry job. Minimal action audit records remain. Notice wording and retention settings require the station's own operational review; the implementation makes no jurisdiction-specific compliance claim.

Application and confirmation documents have noindex/no-store headers, restrictive CSP and no tracking bootstrap. Navigation starts a fresh document when entering or leaving these private routes, so already-loaded tracking scripts cannot observe a form. Names, email, cover letters and files never enter URLs, browser storage or analytics events. The confirmation reference is held only in tab memory; reloading shows a generic confirmation message.

## Search discovery and verification

Published positions and current Careers pages are rendered from D1 for all visitors without requiring a website rebuild. `/careers-sitemap.xml` and the main sitemap include current canonical Arabic/English opportunities; private forms, confirmations, drafts and closed/expired entries are excluded. Robots advertises the Careers sitemap. Google controls crawling and indexing after discovery; publication does not guarantee inclusion or ranking.

The ordinary public feed and public HTML contain editorial opportunity information only. The search build does not request applicants, files, audit records, HR mail or internal settings.

Relevant checks:

```sh
npm run type-check
npm run lint:check
npm run test:hr
node --test tests/integration/cms/release.test.mjs
npm run test:unit -- --run
npm run build:static
npm run test:seo
npm run seo:deployment:check
```

Use isolated test records for submission, scanner, mail and deletion tests. Do not create fictional recruitment records or send test applicant messages in production. Protected backup/export procedures must apply the same access and retention policy; this module does not publish or create CV backup archives.
