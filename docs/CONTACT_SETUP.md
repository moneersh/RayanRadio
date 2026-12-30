# Rayan FM contact workflow

The Vue form submits to `/api/contact` on the configured backend. The selected hosted setup keeps the frontend on GitHub Pages and uses a Cloudflare Worker with D1 for the API and durable inquiry storage. Cloudflare Queues wakes the worker after a saved submission and between actions; a one-minute Cron Trigger recovers missed wake-ups and due retries. Staff email, Google contact, and customer confirmation are tracked separately. The local Node/SQLite and combined Node/Caddy options remain available. Visitors do not sign in to Google; only the station owner completes OAuth setup.

The optional birthday fields accept a day and month without a year, or a complete birth date. The backend saves the supplied date with the inquiry and writes it to the Google Contact's Birthday field; no year is invented when omitted. Each inquiry's reference number is added to the contact's Notes. Existing notes are preserved and the same reference is not appended again during a retry. The message text remains in the inquiry and email, rather than being copied into contact Notes.

The backend lives in `server/contact/`, operational helpers in `scripts/contact/`, backend tests in `tests/integration/contact/`, and Worker configuration and migrations in `deployment/cloudflare/`. The root `contact-server.mjs` starts the local or combined Node deployment. Use the npm commands below to run authorization, checks, and operational tasks.

For coordinated Cloudflare releases, resource checks, explicit local/remote migration commands, and local Worker development, see the [Cloudflare backend runbook](CLOUDFLARE.md).

## Accounts and mailbox verification

| Purpose | Account |
| --- | --- |
| Gmail sender and Google Contacts owner | `rayanfm90.2@gmail.com` |
| Staff inbox and customer confirmation Reply-To | `inquiries@rayanfm.net` |

The owner confirmed the spelling `inquiries`. On November 15, 2026, a controlled notification addressed to `inquiries@rayanfm.net` was found in the user-opened Rayan Titan inbox, displayed as `tarek@rayanfm.net`. This verifies delivery for that test; the mailbox administrator should document whether the inquiry address is a dedicated mailbox or an alias/forward. Domain MX records or Gmail API acceptance alone do not prove inbox delivery.

The owner authorization helper refuses to save credentials for any other Google account. Connected ChatGPT Gmail/Contacts accounts are separate from the backend OAuth client; they do not provide this website with server credentials.

## Google Cloud setup

The station's Google Cloud project has been created under `rayanfm90.2@gmail.com`. Reuse this project for both APIs and the OAuth client; do not create a second project for authorization.

| Project identity | Value |
| --- | --- |
| Display name | Rayan FM Contact |
| Project ID | `rayan-fm-contact` |
| Project number | `629203937182` |
| Console | [Rayan FM Contact project](https://console.cloud.google.com/home/dashboard?project=rayan-fm-contact) |

Verified on November 15, 2026: **Gmail API** (`gmail.googleapis.com`) and **People API** (`people.googleapis.com`) both appear in this project's [Enabled APIs & Services](https://console.cloud.google.com/apis/dashboard?project=rayan-fm-contact). OAuth app configuration, Web client creation, and the station owner's offline authorization were also completed on that date.

| OAuth configuration completed November 15, 2026 | Recorded state |
| --- | --- |
| App and audience | Rayan FM Contact; **External**, **In production** |
| Support and developer contact | `rayanfm90.2@gmail.com` |
| Branding links | Home: `https://rayanfm.net/`; privacy: `https://rayanfm.net/privacy-policy/` |
| Authorized domain | `rayanfm.net` |
| Web application client | **Rayan FM Contact Backend**, in the existing `rayan-fm-contact` project |
| Authorized redirect URI | `http://localhost:3002/oauth/google/callback` |
| Configured scopes | `gmail.send`, `contacts`, `openid`, and `userinfo.email` |
| Authorized owner | `rayanfm90.2@gmail.com` |
| Owner grant | Fresh Gmail sending, Contacts, and offline authorization obtained after production publishing; exact verified owner confirmed by the helper |
| Local credential storage | `.contact-google.env`, owner-only permissions (`0600`), excluded from Git |

Production publishing was completed on November 15, 2026, and the owner then authorized the app again. The current saved grant was issued after the app moved out of Testing. The live `npm run contact:check` passed against that fresh grant: it verified the station identity, Gmail send and Contacts permissions, People API access, and the domain's two MX records. That read-only check sent no mail and changed no contacts. The subsequent controlled workflow test below also verified staff and customer inbox delivery.

At the November 15, 2026 setup checkpoint, Google's production console displayed **"Your app requires verification."** Verification was incomplete and no owner-only exception had been established. The current approval must be checked in Google Auth Platform; working email delivery or production publishing does not establish Google approval. This contact app review is separate from GA4 reporting access and Search Console website ownership. See the [owner's quick start](OWNER_QUICK_START.md) for those separate checks.

Both branding URLs were reachable with HTTP 200 on November 15, 2026. For each release, verify that the published privacy policy and form notice disclose Google Contacts storage and confirmation-email processing; a valid branding URL alone does not establish that its content matches the deployed workflow.

The following setup reference describes the configured resources and the remaining production steps. Reuse the existing app and named Web client rather than creating duplicates.

1. Select the existing **Rayan FM Contact** project (`rayan-fm-contact`). Enable both **Gmail API** and **People API** in that project. The People API requires project activation and authorization. [People API setup](https://developers.google.com/people/v1/getting-started).
2. In Google Auth Platform, configure Branding, Audience, and Data Access. Choose **External** for this consumer Gmail account, enter the station's support/developer contacts, and provide its home page and privacy policy URLs.
3. Create OAuth credentials of type **Web application**. Register the exact callback URL the owner setup helper will use. The local default is `http://localhost:3002/oauth/google/callback`. For a server callback, register an HTTPS URL such as `https://rayanfm.net/oauth/google/callback` and temporarily reverse-proxy that path to the owner's setup listener at `127.0.0.1:3002`. Set `GOOGLE_REDIRECT_URI` to that exact URL. Only run this listener during owner setup; it is separate from the public form API. Google's redirect URI must match exactly. [Web server authorization](https://developers.google.com/identity/protocols/oauth2/web-server).
4. Declare these API permissions: `https://www.googleapis.com/auth/gmail.send` and `https://www.googleapis.com/auth/contacts`. The helper also requests `openid` and `email` to verify the station's identity. Gmail send is a sensitive scope; contact creation requires the Contacts scope. [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes), [Contacts authorization](https://developers.google.com/people/api/rest/v1/people/createContact).
5. During development, add `rayanfm90.2@gmail.com` as a test user. For launch, change the External app's publishing status from **Testing** to **In production**, then reauthorize. With these scopes, External Testing refresh tokens expire after seven days. Production tokens can still be revoked or expire for other reasons; handle authorization failures operationally. [Token expiration](https://developers.google.com/identity/protocols/oauth2/).
6. Review the project's Verification Center and current Google requirements. Google's documented personal-use exception covers a sole user or a few personally known users; assess whether an owner-only OAuth grant qualifies for this station's use. A public contact form does not itself request Google grants from visitors. This architecture does not automatically establish an exemption. If no exception applies, complete required branding/sensitive-scope verification before launch. Moving to production does not itself confer verification. [Verification and exceptions](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).

## Authorize the station account

Completed November 15, 2026: after production publishing, the owner authorized the existing **Rayan FM Contact Backend** client through the localhost callback. The helper obtained fresh offline access with both required API permissions, verified `rayanfm90.2@gmail.com`, and saved the private backend credentials. The read-only connection check passed afterward. Use the procedure below when reauthorization is required; reuse the existing client.

Use Node.js 24 or later and install the repository's dependencies. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the backend environment or ignored private `.env.contact.local` file. Private environment files are ignored by Git; keep new secrets in private local configuration or Cloudflare Worker secrets. Never use a `VITE_` prefix for Google credentials; those variables can reach browser code.

Run from the repository root:

```sh
npm run contact:authorize
```

The script prints an authorization URL, starts a temporary loopback callback listener, and waits up to ten minutes. Open that URL, sign in as `rayanfm90.2@gmail.com`, and grant **both** Gmail sending and Contacts access. It requests offline access and fresh consent. It verifies the Google-reported email before writing `.contact-google.env` with owner-only file permissions (`0600`). Tokens and the client secret are never printed.

The default listener is IPv4 loopback on port 3002. `GOOGLE_CALLBACK_PORT` changes the listener port; `GOOGLE_REDIRECT_URI` changes the registered callback URL. For remote setup, either use an SSH port forward to the loopback listener with the registered localhost URL, or route the registered HTTPS callback to the listener. The helper does not overwrite `.env`, `.env.production`, or `.env.example`. An alternative private output file is supported with `node scripts/contact/authorize.mjs --output /private/path/google.env`.

`.contact-google.env` is ignored by Git and loaded by the backend. For production, transfer its values through the hosting provider's secret manager or protected environment configuration. Do not upload it into `public/`, `dist/`, a Site artifact, or a repository. If Contacts access was added to a previous Gmail-only connection, run authorization again; an existing refresh token does not acquire the added permission automatically.

Local backend and setup commands load the process environment first, then `.contact-google.env`, then `.env.contact.local`, and finally `.env`; earlier values take precedence. Store local runtime secrets such as `CONTACT_CHALLENGE_SECRET` in `.env.contact.local` with owner-only permissions. Both private files are ignored by Git and excluded from Docker builds.

After authorizing, run:

```sh
npm run contact:check
```

This read-only check refreshes access, confirms the Google account and OAuth client, validates both API scopes, reads one People API connection, and checks the destination domain's MX records. It sends no email and changes no contacts. Gmail API enablement and actual delivery must be checked through the controlled end-to-end submission below. A prior grant without identity permissions should be reauthorized with this helper.

## Run the backend and Vue app

For local development or a self-hosted server, use one long-running Node process with durable SQLite storage. GitHub Pages cannot run this endpoint, and an ephemeral function's local filesystem cannot preserve its queue. The selected Cloudflare option below uses a separate Worker implementation with D1 persistence and a Cron Trigger; it does not run the Node HTTP server or require a persistent filesystem volume.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID` | Web application OAuth client ID |
| `GOOGLE_CLIENT_SECRET` | Server-only client secret |
| `GOOGLE_REFRESH_TOKEN` | Offline token granted by the station account |
| `GOOGLE_AUTHORIZED_EMAIL` | Identity recorded by owner setup; must be `rayanfm90.2@gmail.com` |
| `CONTACT_CHALLENGE_SECRET` | Random secret of at least 32 characters for signed form challenges |
| `CONTACT_DATA_DIR` | Durable directory for `contacts.sqlite`; default `.contact-data` |
| `CONTACT_ALLOWED_ORIGINS` | Comma-separated exact browser origins, including the production HTTPS origin |
| `CONTACT_API_HOST` | Bind address; default `127.0.0.1` behind the reverse proxy |
| `CONTACT_API_PORT` | Backend listen port; default `3001` |
| `PORT` | Hosting-platform port override; when set, takes precedence over `CONTACT_API_PORT` |
| `CONTACT_TRUST_PROXY` | Set `true` only when direct access is blocked and a trusted proxy sets client IP headers |
| `CONTACT_CLIENT_IP_HEADER` | Node-only trusted proxy header: `x-forwarded-for` by default; `cf-connecting-ip` only behind an edge that rewrites it |
| `CONTACT_SERVE_STATIC` | Set `true` for the Node process to serve the built `dist/` site |
| `NODE_ENV` | Set to `production` on the production backend |

Generate `CONTACT_CHALLENGE_SECRET` securely and place it directly in the server secret configuration. Use a private data directory outside the public site root. Restrict access to the directory and its SQLite database, WAL, and shared-memory files to the service account. Back it up using SQLite's backup facilities or while the service is stopped. Keep the data and credentials out of deployments and logs.

For development, configure the local backend variables, then run:

```sh
npm run dev:with-api
```

Vite proxies `/api` to the local backend. For a combined production host, build with `npm run build`, set `CONTACT_SERVE_STATIC=true`, and start `npm run contact:server` under a process supervisor. Terminate HTTPS in a trusted reverse proxy, forward requests to the backend, and keep its port private. Preserve `/api/contact` and `/api/contact/challenge`; both must reach Node rather than the SPA fallback. A static frontend can either use such a same-origin proxy or configure the separate HTTPS API origin below with the backend's strict CORS allowlist.

The form uses a hidden honeypot and a signed, expiring challenge with a minimum elapsed time. Backend limits cover submissions and confirmation recipients. The SQLite state must survive restarts for those limits and replay protection to remain effective. For higher abuse levels, add a server-verified CAPTCHA to the existing controls before increasing quotas.

Current application limits use rolling windows rather than resetting at midnight:

| Scope | Per hour | Per 24 hours |
| --- | --- | --- |
| New inquiries per email address | 10 | 20 |
| New inquiries per IP address | 10 | 20 |
| Confirmation-email attempts per recipient | 10 | 20 |
| New inquiries across the whole site | — | 200 |

Challenge issuance remains limited to 30 per IP per hour. Replaying an already saved submission with the same submission ID does not consume another inquiry allowance. Raising the thresholds preserves existing rate events and saved inquiries; earlier submissions still count within their rolling windows. The D1 policy is upgraded by migration `0002`, with matching confirmation checks in the Worker and Node/SQLite backend. Keep these policies and their boundary tests aligned when changing limits again; do not edit an already applied migration.

## GitHub Pages frontend and Cloudflare Workers + D1

GitHub Pages publishes the built Vue frontend only. It cannot execute the backend or create the `/api` routes. An HTML 404 from `https://rayanfm.net/api/contact/challenge` after a Pages deployment means the browser is requesting an API from the static site. Rebuilding that frontend alone does not publish a backend.

The configuration is [deployment/cloudflare/wrangler.jsonc](../deployment/cloudflare/wrangler.jsonc). The Worker is published at **`https://rayan-fm-contact-api.rayanfm902.workers.dev`** and binds the `rayan-fm-contact` D1 database as `CONTACT_DB`. All five public HTTPS health, challenge, and CORS preflight readiness checks passed. Keep `rayanfm.net` on its existing GitHub Pages DNS configuration: this setup requires no DNS migration or paid service.

| Cloudflare setup recorded November 15, 2026 | State |
| --- | --- |
| Connected owner | `rayanfm90.2@gmail.com` |
| Cloudflare account | `935ae780b38a3e9c6483c67a47bd08da` |
| D1 database | `rayan-fm-contact`; ID `4e1c0366-0dbd-4ab2-8882-fb4892c2bd69` |
| Remote schema | Migrations `0001` and `0002` applied successfully |
| Backend secrets | Google client settings, offline token, and stable challenge secret uploaded privately |
| Worker publication | Published at `https://rayan-fm-contact-api.rayanfm902.workers.dev` |
| Queue | `rayan-fm-contact-work`, producer binding `CONTACT_QUEUE`; batch size 1, no batching delay, one consumer at a time |
| Cron Trigger | Once per minute, processing one available action and waking the queue when more work is ready |
| HTTPS/readiness | All five public health/challenge/CORS preflight checks passed |
| Pages configuration | Published frontend bundles verified to use the Worker origin; push-triggered deployments use that checked-in verified default, and manual workflow runs can override it with `contact_api_base_url` |
| Observability | Included Workers Logs enabled in the deployment configuration; failure events redact customer details and credentials |

The real account and database IDs are already stored in the configuration. Reuse these resources for this station; do not create another database or replace its IDs with placeholders. Readiness checks verify API availability and permitted browser access. Inbox delivery and Google action completion are separate release checks.

### Free-plan capacity

The target hosting cost is **$0 while using Workers Free and staying within its included quotas**. This is not an unconditional free-capacity promise. Do not switch the account to Workers Paid or enable paid products as part of this setup. Other workloads in the same account also consume shared allowances.

| Free-plan resource | Included limit relevant to this API |
| --- | --- |
| Worker invocations | 100,000 requests per day |
| Worker CPU | 10 ms per HTTP request **and per Cron invocation**; waiting for network/database responses is excluded |
| Worker execution | 128 MB memory; 50 external subrequests per invocation |
| Cron Triggers | 5 per account; this configuration uses one |
| Queues | 10,000 operations per day; messages retained for 24 hours on Free |
| D1 daily usage | 5 million rows read and 100,000 rows written |
| D1 storage | 5 GB total per account; 500 MB maximum for this database |
| D1 invocation queries | 50 per Worker invocation |
| Included Workers Logs | 200,000 events per day and 3 days retention on Free, as documented November 15, 2026 |

These limits were checked against the current official [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [Workers pricing](https://developers.cloudflare.com/workers/platform/pricing/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), and [Workers Logs pricing](https://developers.cloudflare.com/workers/observability/logs/workers-logs/). Free-plan request/CPU or D1 limits can stop requests or database operations; they do not provide unlimited capacity. Monitor actual CPU, subrequests, rows read/written, storage, logs, and queue age. If limits are reached, reduce load or wait for daily quotas to reset; no paid upgrade is included in this plan. Google's sending/API quotas also continue to apply.

Each queue invocation processes **one available action** and publishes another wake-up if more work is ready. Staff notification, customer confirmation, and contact storage can therefore run seconds apart instead of waiting three minute-based ticks; actual timing depends on queue delivery, backlog, and Google responses. Submission acceptance is immediate after D1 storage. Queue messages contain only a wake-up marker, with no customer details. D1 remains the durable outbox: lost, expired, or duplicate queue messages cannot discard an inquiry or reset a completed action. Queue publication failures leave the saved submission accepted, and Cron recovers the work.

The Cron Trigger still runs once per minute and processes one available action as a fallback. Failed actions retain their existing backoff; the queue continues other ready actions rather than immediately repeating a failure. Backoff and review remain independent, so a failed contact action does not block the email actions. The global D1 lease and fenced writes serialize Contacts mutations across both queue and Cron invocations. A busy consumer retries its wake-up after 30 seconds. Monitor CPU, oldest pending work, retries, and queue operations after deployment. At 200 accepted inquiries per day, three normal wake-ups per inquiry use about 1,800 queue operations before overlapping wake-ups or retries. Other workloads share the account allowance. [Queues pricing](https://developers.cloudflare.com/queues/platform/pricing/), [batching and retries](https://developers.cloudflare.com/queues/configuration/batching-retries/).

New or changed Cron Triggers can take up to 15 minutes to propagate before scheduled invocations begin. Observe the queue and invocation logs during that interval rather than resubmitting an already accepted inquiry. [Cron propagation](https://developers.cloudflare.com/workers/configuration/cron-triggers/).

### Reuse the configured account and D1

The station account is already connected and remote D1 migrations `0001`, `0002`, and `0003` have succeeded. Migration `0003` and the nullable birthday column were verified in the station's production database on November 19, 2026. For subsequent releases, run from the repository root after installing dependencies:

The birthday update adds migration `0003`, which preserves saved inquiries and action state while adding the optional birthday column. Apply it before deploying the updated Worker, then rebuild/deploy the frontend to show the birthday fields. The Node/SQLite alternative adds the matching nullable column automatically at startup. No additional Google OAuth scope is needed: the existing Contacts permission covers Notes and Birthday updates.

```sh
npx wrangler whoami
npm run contact:worker:build
npm run contact:d1:migrate -- --remote
# Once only, if the station's wake-up queue does not exist:
npx wrangler queues create rayan-fm-contact-work --config deployment/cloudflare/wrangler.jsonc --message-retention-period-secs 86400
npm run contact:worker:deploy
```

`contact:worker:build` is a dry run; it does not publish code. The migration command applies pending migrations to the configured **remote** database, and deploy updates the existing named Worker. Confirm the expected account and database before either remote operation. Reauthenticate with `npx wrangler login` only when required, and retain the **Free** Workers plan. Cloudflare login credentials are separate from the Google owner grant. [Wrangler account commands](https://developers.cloudflare.com/workers/wrangler/commands/).

For a **new account or independent fork only**, log into that account and first change the fork's `account_id` to that intended account. Then create its own database and put the returned database UUID in that fork's configuration. Do not run a fork's creation command while its configuration still targets the station's account:

```sh
npx wrangler login
npx wrangler whoami
# Set this fork's account_id to its intended account before creating resources.
npm run contact:d1:create
# Set this fork's database_id to its newly returned UUID before migration.
npm run contact:d1:migrate -- --remote
```

These identifiers are configuration rather than secrets. Keep the binding `CONTACT_DB` and migrations directory unchanged. Running a local migration does not initialize a remote database. [D1 setup](https://developers.cloudflare.com/d1/get-started/), [D1 migrations](https://developers.cloudflare.com/d1/reference/migrations/).

### Add backend secrets and deploy

The station's four backend secrets have already been uploaded privately. Reuse the existing owner-authorized Google client and offline grant. The following commands are for a fresh deployment or an intentional credential update, rather than a requirement to overwrite the existing secrets on each release. Enter values only through Wrangler's interactive prompts, without putting them in command arguments or shell history:

```sh
npx wrangler secret put GOOGLE_CLIENT_ID --config deployment/cloudflare/wrangler.jsonc
npx wrangler secret put GOOGLE_CLIENT_SECRET --config deployment/cloudflare/wrangler.jsonc
npx wrangler secret put GOOGLE_REFRESH_TOKEN --config deployment/cloudflare/wrangler.jsonc
npx wrangler secret put CONTACT_CHALLENGE_SECRET --config deployment/cloudflare/wrangler.jsonc
npm run contact:worker:deploy
```

Use the three Google values from private `.contact-google.env`. Choose one strong `CONTACT_CHALLENGE_SECRET` of at least 32 characters and keep it stable across deployments and restarts; do not regenerate it in deploy commands. It signs challenges and keys persisted submission protection. `GOOGLE_AUTHORIZED_EMAIL=rayanfm90.2@gmail.com` and the two production CORS origins are nonsecret configuration already present in `vars`. Google secrets and the form-protection secret must never be placed in `vars`, frontend variables, Git, or public logs. A secret update can itself create/deploy a Worker version; complete the final code deployment before checking readiness. [Worker secrets](https://developers.cloudflare.com/workers/configuration/secrets/).

The assigned origin is `https://rayan-fm-contact-api.rayanfm902.workers.dev`, and the one-minute Cron Trigger is published. Public HTTPS readiness checks have passed; repeat them after deployment changes and confirm the expected D1 binding. Reuse the localhost Google callback for future owner reauthorization; no second Google OAuth app or visitor Google sign-in is needed for Workers hosting.

For Worker-local development, `npm run contact:worker:dev` uses Wrangler's local runtime and local D1 state. Apply local migrations separately and put any development secrets only in an ignored `deployment/cloudflare/.dev.vars` file. Local data and local secrets do not automatically populate remote D1 or the deployed Worker. The existing `npm run dev:with-api` continues to run the Node/SQLite version for local development.

### Connect the Pages build to the API

Use the assigned **origin only**, `https://rayan-fm-contact-api.rayanfm902.workers.dev`. Do not append `/api`, another path, a query, fragment, or credentials. Repeat the passing read-only readiness check when releasing changes:

```sh
npm run contact:worker:check -- https://rayan-fm-contact-api.rayanfm902.workers.dev
```

The check requests health, a challenge, and the JSON-submission preflight for both Pages origins. It sends no inquiry or email. The Pages workflow also runs this check and fails before publishing if no backend origin is available, it returns static HTML/404, or it does not allow the expected CORS origins.

The Pages workflow uses `https://rayan-fm-contact-api.rayanfm902.workers.dev` as its checked-in verified public default for push-triggered deployments. To override the origin for a manual deployment, open **Actions → 🚀 Deploy Rayan FM → Run workflow** and set the optional input:

| Workflow input | Value |
| --- | --- |
| `contact_api_base_url` | Defaults to `https://rayan-fm-contact-api.rayanfm902.workers.dev`; optionally supply another public HTTPS origin for this run |

The URL is public configuration and may be checked into the workflow. The workflow no longer reads the `VITE_CONTACT_API_BASE_URL` repository variable. It passes the selected origin to both the readiness check and Vite build. Google secrets and the challenge secret remain exclusively on the backend. [GitHub Actions workflow inputs](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onworkflow_dispatchinputs).

After changing the checked-in workflow default, **rebuild and redeploy GitHub Pages** by pushing the change to its configured branch or running the deployment workflow again. To deploy a temporary override, run the workflow manually with the desired `contact_api_base_url` input; a later push uses the checked-in default again. A configuration change does not update JavaScript that is already deployed: Vite embeds the selected origin at build time. The browser then uses the Worker origin for both `/api/contact/challenge` and `/api/contact`, while navigation stays on `rayanfm.net`. [Vite environment variables](https://vite.dev/guide/env-and-mode).

For the local Vite proxy or the combined Node/Caddy option, leave `VITE_CONTACT_API_BASE_URL` unset. This environment variable remains supported for manually invoked local builds: provide the public origin explicitly if the build is intended for the separate API deployment. Local builds do not read GitHub workflow defaults or inputs.

### Verify after both deployments

For each release, confirm in the browser that challenge and submission requests go to the assigned Worker origin, rather than `rayanfm.net/api/...`, and that responses are JSON. Retain the exact allowed browser origins `https://rayanfm.net,https://www.rayanfm.net`; the Worker grants CORS only to these origins, with no wildcard or browser credentials. Test rejected origins, then run the controlled inquiry and inbox-delivery checks below. Confirm the D1 outbox survives a redeploy, the Queue consumer promptly chains ready actions, and Cron recovers pending work without repeating successful steps. Record observed delivery separately from the passing public readiness check.

### Observe the Worker and D1 queue

Workers Logs observability is enabled in the deployment configuration. The application emits redacted events such as `contact_intake_failed`, `contact_action_failed`, `contact_worker_failed`, `contact_queue_publish_failed`, and `contact_queue_failed`; action failures include a reference, action kind, status, and bounded error code rather than the submitted message, customer details, or credentials. Use Worker metrics for request errors, CPU/subrequest limits, and Queue/Cron outcomes, Queue metrics for backlog and retries, and D1 metrics for rows read/written and storage. Watch logs and query outbox counts with authorized Wrangler access:

```sh
npx wrangler tail --config deployment/cloudflare/wrangler.jsonc
npx wrangler d1 execute rayan-fm-contact --remote --config deployment/cloudflare/wrangler.jsonc --command "SELECT kind,status,COUNT(*) AS total FROM actions GROUP BY kind,status ORDER BY kind,status;"
npx wrangler d1 execute rayan-fm-contact --remote --config deployment/cloudflare/wrangler.jsonc --command "SELECT reference,kind,status,attempts,last_error,updated_at FROM actions WHERE status IN ('failed','review') ORDER BY updated_at LIMIT 50;"
```

These status queries omit customer names, emails, phone numbers, and messages. Keep monitoring output private. Check pending queue age as well as failure counts: accepted inquiries can wait if Cron is disabled, a quota is exhausted, or Google credentials fail. D1 Free includes seven days of Time Travel recovery; establish authorized export/recovery procedures and a retention period instead of relying on a local SQLite file for the hosted queue. [D1 recovery limits](https://developers.cloudflare.com/d1/platform/limits/).

Eligible `failed` actions are retried by the Queue or Cron after their D1 backoff expires. An ambiguous Gmail outcome is held in `review` and requires an operator to check the station's Sent folder and the destination inbox using the reference. A confirmed delivered action should be resolved as done; only a confirmed unsent action may be requeued. Before a manual D1 state change, pause both the Queue consumer and Cron Trigger, wait for in-flight work and its worker lease to finish, take a database recovery point/export, and target exactly the reviewed reference, action kind, and expected state. Preserve successful actions and fencing/lease fields; never bulk-reset email actions or clear an active worker lock. No public administration/retry endpoint is exposed. The Node `contact:status` and `contact:retry` commands below operate on local SQLite, **not remote D1**.

For a single contact-only recovery after a verified People API 404, an exclusive D1 lease can replace pausing the triggers: acquire only while the worker is idle and no action is processing, fence the update to that lease owner, and match the exact reference, contact kind, prior status, and missing resource ID. Preserve attempts and email actions, then release the lease so normal processing resumes. Retain a recovery bookmark and verify the resulting Google contact directly.

## Prepared Docker deployment

`deployment/Dockerfile` builds the Vue site in a Node 24 build stage, then installs production dependencies in a separate runtime stage. The application runs as the unprivileged `node` user. `deployment/compose.yaml` keeps SQLite in the durable `contact_data` volume and exposes only Caddy's HTTP/HTTPS ports. Caddy serves `https://rayanfm.net` by proxying the entire site to Node, so the frontend and API share one origin. The included `.dockerignore` excludes secrets, local data, dependencies, and old build output from the image build context. [Docker multi-stage builds](https://docs.docker.com/build/building/multi-stage/).

On the deployment host, place the owner-authorized `.contact-google.env` in a private directory **outside** this checkout and protect it with mode `0600`. Create a second private file, for example `/etc/rayan-fm/runtime.env`, containing the following settings with a generated random secret:

```dotenv
CONTACT_GOOGLE_ENV_FILE=/etc/rayan-fm/.contact-google.env
CONTACT_CHALLENGE_SECRET=<random-secret-of-at-least-32-characters>
```

Protect that file with mode `0600` too. These files are read at container startup; Google credentials are never passed as Docker build arguments or copied into the image. Keep them out of shell history and deployment logs. Do not run `docker compose config` without `--quiet` because the expanded configuration contains environment secrets. [Compose environment and service configuration](https://docs.docker.com/reference/compose-file/services/).

After Google authorization and the read-only check succeed, point the domain's DNS A/AAAA records to this host, remove records pointing elsewhere, and allow inbound TCP ports 80 and 443 (optionally UDP 443 for HTTP/3). Run from the repository root:

```sh
docker compose --env-file /etc/rayan-fm/runtime.env -f deployment/compose.yaml config --quiet
docker compose --env-file /etc/rayan-fm/runtime.env -f deployment/compose.yaml up -d --build
docker compose --env-file /etc/rayan-fm/runtime.env -f deployment/compose.yaml ps
docker compose --env-file /etc/rayan-fm/runtime.env -f deployment/compose.yaml exec app npm run contact:check
docker compose --env-file /etc/rayan-fm/runtime.env -f deployment/compose.yaml exec app npm run contact:status
```

The compose file pins both `PORT` and `CONTACT_API_PORT` to `3001`, uses `CONTACT_API_HOST=0.0.0.0` only within Docker, and enables static serving. It enables trusted-proxy mode because the application port is not published and Caddy overwrites incoming forwarding headers. The Caddy configuration assumes clients connect directly to this host. If a CDN or another proxy is added, deliberately configure that proxy's trusted client-IP handling before launch. [Caddy proxy headers](https://caddyserver.com/docs/caddyfile/directives/reverse_proxy).

Run only one app instance against this local SQLite queue. Back up `contact_data` using a consistent SQLite backup or after stopping the app; preserve `caddy_data` for TLS state. A normal `docker compose down` retains named volumes; do not use `down --volumes` on production because it deletes them. Changing credentials requires recreating the app container so its environment is refreshed. An unhealthy container is visible through Compose health status; configure external alerts and inspect `docker compose ... logs --tail=100 app` for the redacted failure events.

These files prepare the Node deployment. Starting containers, obtaining a certificate, and confirming delivery against real mailboxes are separate host/account actions; a validated configuration is not a completed deployment.

## Node/SQLite delivery and retry operations

For the Node server alternatives, each accepted response includes a reference number. The form reports acceptance after storage, rather than claiming that all external actions already succeeded. Track the notification, contact, and confirmation states individually in that Node server's SQLite database:

```sh
npm run contact:status
npm run contact:retry -- --reference RFM-... --step contact
```

Status reports queue counts and failure references without displaying customers' personal information. Select a stored reference and a step (`staff`, `confirmation`, or `contact`) when requesting an explicit retry. The worker retries eligible failed steps without repeating successful steps. Google contact operations are serialized. A stored Google resource ID is verified through People API before reuse; it must still exist and contain the exact submitted email. A missing/deleted contact or changed email triggers a fresh exact-email lookup, creating a replacement only when no match exists. Existing matches keep their original name and phone number. The contact's Notes gain the inquiry reference while retaining previous notes. A supplied birthday updates the Birthday field; omitting it leaves any existing birthday intact. Updates use the contact's current etag so a conflicting edit is retried after rereading the contact. Authorization, temporary Google errors, and malformed responses remain retryable failures rather than permission to create another contact. The resulting resource ID is stored with the inquiry. Google's API recommends serial mutation requests for each account. [Contacts creation behavior](https://developers.google.com/people/api/rest/v1/people/createContact), [contact updates](https://developers.google.com/people/api/rest/v1/people/updateContact).

An ambiguous Gmail send result, such as a timeout after the request was dispatched, requires review because Google may have accepted the message. Check the sender's Sent folder and the destination mailbox using the stored reference before resolving that step. If delivery is confirmed, use `npm run contact:retry -- --reference RFM-... --step staff --resolve sent`; if it is confirmed not sent, use `--resolve not-sent` to permit another attempt. Substitute `confirmation` for the customer email. Do not blindly resend an ambiguous email. Contact failures leave the saved inquiry, staff notification, and customer confirmation independent.

Monitor failed/review states and queue age, restart the supervised worker after a crash, and alert an operator on prolonged failure or authorization errors. Reauthorize after revoked/expired credentials, then retry failed work. Avoid logging raw form submissions, access tokens, refresh tokens, or Google error response bodies. Establish a retention/deletion period for inquiries and contacts and fulfill privacy requests through authorized staff access.

## Controlled acceptance test before launch

### Completed local test — November 15, 2026

Reference: `RFM-20261116-07B52876C43`. This clearly marked General Inquiries test used the station's own Gmail address as the customer and no phone number.

| Check | Observed result |
| --- | --- |
| Local Vite proxy and Node backend | `/api/health` and `/api/contact/challenge` returned JSON HTTP 200 through `http://localhost:3000` |
| Save before processing | Submission returned HTTP 202 and a persisted reference |
| Staff notification | Gmail accepted the send to `inquiries@rayanfm.net`; the matching reference was found in the user-opened Rayan Titan inbox |
| Customer confirmation | Received in `rayanfm90.2@gmail.com` with the required subject/body and `inquiries@rayanfm.net` as Reply-To |
| Google Contacts | Contact action succeeded; its stored Google resource ID was read back and matched the exact station email |
| Repeat submission | Returned HTTP 200 with the same reference; every Google action remained at one attempt |
| Backend restart | Saved inquiry and duplicate recovery survived restart without repeating Google actions |

The local backend uses the ignored `.env.contact.local` runtime settings. A private form-protection secret was generated there; it was not committed to the tracked `.env`. These local inbox results are distinct from hosted Worker verification.

### Published Worker checks — November 15, 2026

The public Worker at `https://rayan-fm-contact-api.rayanfm902.workers.dev` passed all five health, challenge, and CORS preflight checks. A controlled production submission returned HTTP 202 with reference `RFM-20261116-1B036300281340FC`; replay returned HTTP 200 with the same reference. D1 subsequently recorded **staff**, **confirmation**, and **contact** actions as **done**, confirming that the three Google actions succeeded. Each email was successfully sent once. This production record verifies saved intake, duplicate recovery, and Google API processing; the earlier local test is the recorded inbox inspection.

The published GitHub Pages frontend bundles were inspected and verified to use `https://rayan-fm-contact-api.rayanfm902.workers.dev`. Repeat browser routing, Cron outcome, and mailbox checks when releasing changes using the procedure below.

### Prompt processing release — November 15, 2026

Recent production contact actions completed 148–159 seconds after acceptance, with one successful attempt each; the delay came from the three minute-based processing ticks. Worker version `a6c37d56-21fb-4b55-b500-1cfa5effa102` adds the `rayan-fm-contact-work` Queue to continue ready actions promptly. The deployed Worker is registered as both producer and consumer, and all five public readiness checks passed after deployment. All 195 contact tests passed, including real local workerd/D1/Queue tests with mocked Google responses, duplicate wake-ups, and a failed Contacts action. No new production inquiry or test email was created for this release, so post-release Google delivery timing still needs observation on the next authorized submission. Existing production actions remained done.

### Higher contact limits — November 15, 2026

Worker version `a1067ed2-b4e7-44d6-a7df-7e46aef1a20a` and remote migration `0002_contact_limits.sql` raise per-email inquiry limits from 3/hour and 5/day to the owner's selected 10/hour and 20/day. The IP hourly cap also increases from 5 to 10 to support that allowance; its daily cap stays 20. Confirmation-attempt limits match 10/hour and 20/day. The site-wide 200/day cap remains in place. The migration replaces only the two quota triggers, preserving inquiries, action state, and rate history. All 202 contact tests passed, including upgrade preservation and real D1 boundary tests. Five public readiness checks passed; the live trigger definitions and Queue producer/consumer registration were verified. Existing production actions remained done. No production test submission was created.

### Missing-contact recovery — November 15, 2026

The latest inquiry, `RFM-20261116-27D0797BD6904888`, had reused a previously stored Google resource ID that now returned People API 404. Worker version `0a3248dd-7a7d-49aa-9ca2-34b53ab00ed0` verifies stored IDs before claiming contact completion and resolves missing records through an exact-email lookup before creation. All 230 contact tests and five public readiness checks passed. A contact-only requeue under an exclusive, fenced D1 lease repaired this inquiry; its contact action completed on attempt 2, while both email actions retained their original successful attempt 1. A direct People API read under the verified station account confirmed that the replacement contact exists and matches the submitted email, name, and optional phone. No new inquiry or email was created by the repair.

Run automated tests first, then use real addresses controlled by the station for the following delivery checks:

1. Submit each category: General Inquiries, Career Opportunities, and Technical Support. Check bilingual success feedback and reference numbers, including optional-phone submissions. Check birthdays left blank, day/month only (including February 29), and full dates; incomplete or impossible dates should be rejected.
2. Confirm staff notification arrives at the verified `inquiries@rayanfm.net` mailbox from `rayanfm90.2@gmail.com`, includes all submitted fields and the reference, and its Reply-To opens the customer's address.
3. Confirm the customer's email subject is `We received your message — Rayan FM`. Verify the body promises a reply within five business days and contains the same reference. Its Reply-To must be `inquiries@rayanfm.net`.
4. Submit an address absent from the station's Google Contacts; verify its name, email, optional phone, optional birthday, reference in Notes, and stored contact ID. Submit an existing exact address with different name/phone; verify its name, phone and previous notes are preserved, its Notes include the new reference, and a supplied birthday is saved. Check that omitting birthday preserves any existing birthday. Contacts must be stored under the station account.
5. Retry the same submission after an interrupted response; confirm the same reference and no repeated successful actions. Test rate limits without using third-party recipient addresses.
6. Simulate Gmail and Contacts request failures in automated tests. Verify a Contacts failure does not block the staff email or confirmation, and that recovery retries only failed steps. Confirm ambiguous mail outcomes require operator review.
7. Restart the backend with work pending and confirm persisted inquiries resume. Verify validation, header-injection rejection, request-size limits, spam controls, allowed origins, and trusted-proxy behavior.
8. Check the production HTTPS route from the deployed Vue site, actual inbox delivery and spam folders, bounce handling, and monitoring. Record owner confirmation of mailbox spelling and Google production/verification status before enabling public traffic.

Cloud Console changes, owner OAuth consent, mailbox administration, real delivery verification, and host deployment require access to the corresponding accounts. Repository code and local tests alone cannot establish that these launch steps have been completed.
