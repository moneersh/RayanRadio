# Staff CMS

The staff CMS is a separate Vue application in `admin/`, hosted by `server/cms/worker.mjs` at **https://admin.rayanfm.net**. It does not include the public website's player or navigation. Only **rayanfm90.2@gmail.com** is authorized to edit.

## Content workflow

- Enter each staff member's English and Arabic name manually. Names are never sent for translation.
- Enter the title and short biography in English. On save, Workers AI translates changed English fields into Arabic using `@cf/qwen/qwen3.8-27b`, with instructions for radio terminology. Existing Arabic translations are kept when the corresponding English text has not changed. Incomplete or invalid model responses are rejected.
- The dashboard shows the saved Arabic text for review. If translation fails, the saved profile is preserved and the draft remains available to retry.
- Upload a JPEG, PNG, or WebP portrait. The dashboard resizes it to a maximum 512-pixel edge; the server validates the file signature and enforces a 768 KiB storage limit.
- Save publishes the profile to the public staff feed. Concurrent edits are protected by a revision check; stale drafts receive HTTP 409 rather than overwriting a newer edit.

The current five staff profiles, existing translations, and exact WebP portraits are imported into the dedicated `rayan-fm-cms` D1 database (`c557e6d2-021b-4e74-8e2b-5a3b87411e3c`). Photos are stored as bounded D1 BLOBs because R2 is not enabled in this account. The original staff JSON remains a build-time and outage fallback for the public website. Re-running the import does not overwrite manager edits.

## Google administrator access

Cloudflare Access protects production editing. The Worker independently verifies the Access token's signature, trusted issuer, application audience, expiry, and exact approved email. It rejects an unverified email header. Every write also requires the same browser origin and a session-bound CSRF token. There is no development authentication bypass in the production Worker.

The self-hosted Cloudflare Access application protects **admin.rayanfm.net/api/admin** and its child paths:

1. Zero Trust Free is enabled in the station Cloudflare account. Its team domain is `https://wild-truth-d022.cloudflareaccess.com`. The owner approved Google-only CMS access setup on November 20, 2026.
2. The **Google** identity provider uses a dedicated OAuth client for Access and requests only `openid`, `email`, and `profile`. Its connection test returned the approved station identity. Google client-secret entry and replacement were completed by the owner.
3. The application permits only the Google login method and has one allow rule for **rayanfm90.2@gmail.com**. One-time PIN and Cloudflare identity are not selected for this application. Its session duration is 24 hours.
4. The team domain and application AUD are set in `CMS_ACCESS_TEAM_DOMAIN` and `CMS_ACCESS_AUD` in `deployment/cms/wrangler.jsonc`. Application ID: `6ffdb686-19d9-438b-b2af-198a4ae69b85`; policy ID: `c8ebdc8b-37f1-4aae-8861-1f3f84663009`; Google provider ID: `5a50a72f-133b-4779-8b2e-ddd819dd0eb0`.
5. A stable random `CMS_CSRF_SECRET` is stored as a Cloudflare Worker secret. To replace it, use `wrangler secret put CMS_CSRF_SECRET --config deployment/cms/wrangler.jsonc`; do not commit it.
6. Rebuild and deploy with `npm run cms:deploy` after any configuration or source update, then verify sign-in and the public feed.

Keep **GET /api/staff** and **GET /media/** outside the Access application. These are the website's public read-only staff feed and photos. Protecting the whole hostname without path exceptions would prevent the public website from refreshing its staff content. `/api/admin/login` starts Access authentication and returns to the CMS after a successful sign-in. Logout uses `/cdn-cgi/access/logout`.

The approved email is also checked in server code. Changing the frontend's displayed account does not grant access. Runtime secrets must never be placed in a `VITE_` variable or committed to Git.

## Build, migrate, and import

```sh
npm run cms:build
npm run test:cms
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

`npm run cms:dev` builds the admin assets and starts the local Worker on 8789 and dashboard dev server on 5174. Copy `deployment/cms/.dev.vars.example` to the ignored `.dev.vars` when providing private local settings. Local protected editing still requires a valid signed Access identity; tests use isolated, in-memory fixtures rather than a runtime login bypass. `npm run dev:cloudflare` includes the staff Worker for the public website's `/api/staff` and `/media` proxies.

## Public website

`VITE_STAFF_API_BASE_URL` is an optional public HTTPS origin. Production defaults to `https://admin.rayanfm.net`; local development uses the Vite proxy. Staff refreshes are read-only, omit credentials, have a bounded timeout, and preserve the last readable roster if the CMS is unavailable. Names, titles, biographies, and pictures switch with the website language.

The staff feed reflects saves without a frontend redeployment when visitors load the page. The bundled no-JavaScript fallback is refreshed on a frontend build; it is not a live database snapshot. CMS pages and APIs carry `noindex` and are separate from the public website's analytics tags.

References: [Cloudflare Access token validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/), [translation model](https://developers.cloudflare.com/workers-ai/models/qwen3.8-27b/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/).

## Deployment verification — November 20, 2026

The CMS Worker and assets are deployed at `https://admin.rayanfm.net`. The public feed returned all five original profiles, and all five served portraits matched the imported source files byte for byte. Production CORS accepted the station origin and rejected an unrelated origin. The dashboard served `noindex` headers. A real Workers AI request through the final translation helper returned readable Arabic for a radio job title and a short biography.

The Google provider connection test succeeded after the owner corrected the client secret. Google-only Access protection and the exact-email policy are configured, and the Worker secret is stored. The approved account signed into the deployed dashboard and loaded all five profiles. Anonymous editing requests redirect to Access while the public feed and portraits remain readable. The public website integration refreshes staff cards from that feed when visitors open the About page.
