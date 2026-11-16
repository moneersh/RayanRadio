# Rayan FM contact workflow

The Vue form submits to the same-origin `/api/contact`. The Node backend saves each accepted inquiry to SQLite before processing its staff email, Google contact, and customer confirmation as separate steps. Visitors do not sign in to Google. Only the station owner completes OAuth setup.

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

Google's production console displays **"Your app requires verification."** Google verification is not complete, and no owner-only exception has been established for this app. Review the applicable requirements and complete the required verification or establish an applicable exception before launch. Production publishing is separate from Google approval.

Both branding URLs were reachable with HTTP 200 on November 15, 2026. The deployed privacy policy still showed its November 2025 wording and did not specifically disclose Google Contacts storage or confirmation-email processing; the deployed contact page still used the old flow. Publishing the updated contact flow and privacy disclosures remains a launch task. Do not treat valid branding URLs as confirmation that the updated disclosures are live.

The following setup reference describes the configured resources and the remaining production steps. Reuse the existing app and named Web client rather than creating duplicates.

1. Select the existing **Rayan FM Contact** project (`rayan-fm-contact`). Enable both **Gmail API** and **People API** in that project. The People API requires project activation and authorization. [People API setup](https://developers.google.com/people/v1/getting-started).
2. In Google Auth Platform, configure Branding, Audience, and Data Access. Choose **External** for this consumer Gmail account, enter the station's support/developer contacts, and provide its home page and privacy policy URLs.
3. Create OAuth credentials of type **Web application**. Register the exact callback URL the owner setup helper will use. The local default is `http://localhost:3002/oauth/google/callback`. For a server callback, register an HTTPS URL such as `https://rayanfm.net/oauth/google/callback` and temporarily reverse-proxy that path to the owner's setup listener at `127.0.0.1:3002`. Set `GOOGLE_REDIRECT_URI` to that exact URL. Only run this listener during owner setup; it is separate from the public form API. Google's redirect URI must match exactly. [Web server authorization](https://developers.google.com/identity/protocols/oauth2/web-server).
4. Declare these API permissions: `https://www.googleapis.com/auth/gmail.send` and `https://www.googleapis.com/auth/contacts`. The helper also requests `openid` and `email` to verify the station's identity. Gmail send is a sensitive scope; contact creation requires the Contacts scope. [Gmail scopes](https://developers.google.com/workspace/gmail/api/auth/scopes), [Contacts authorization](https://developers.google.com/people/api/rest/v1/people/createContact).
5. During development, add `rayanfm90.2@gmail.com` as a test user. For launch, change the External app's publishing status from **Testing** to **In production**, then reauthorize. With these scopes, External Testing refresh tokens expire after seven days. Production tokens can still be revoked or expire for other reasons; handle authorization failures operationally. [Token expiration](https://developers.google.com/identity/protocols/oauth2/).
6. Review the project's Verification Center and current Google requirements. Google's documented personal-use exception covers a sole user or a few personally known users; assess whether an owner-only OAuth grant qualifies for this station's use. A public contact form does not itself request Google grants from visitors. This architecture does not automatically establish an exemption. If no exception applies, complete required branding/sensitive-scope verification before launch. Moving to production does not itself confer verification. [Verification and exceptions](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).

## Authorize the station account

Completed November 15, 2026: after production publishing, the owner authorized the existing **Rayan FM Contact Backend** client through the localhost callback. The helper obtained fresh offline access with both required API permissions, verified `rayanfm90.2@gmail.com`, and saved the private backend credentials. The read-only connection check passed afterward. Use the procedure below when reauthorization is required; reuse the existing client.

Use Node.js 24 or later and install the repository's dependencies. Put `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` in the backend environment or ignored private `.env.contact.local` file. The existing `.env` is tracked in this checkout, so keep new secrets out of it. Never use a `VITE_` prefix for Google credentials; those variables can reach browser code.

Run from the repository root:

```sh
npm run contact:authorize
```

The script prints an authorization URL, starts a temporary loopback callback listener, and waits up to ten minutes. Open that URL, sign in as `rayanfm90.2@gmail.com`, and grant **both** Gmail sending and Contacts access. It requests offline access and fresh consent. It verifies the Google-reported email before writing `.contact-google.env` with owner-only file permissions (`0600`). Tokens and the client secret are never printed.

The default listener is IPv4 loopback on port 3002. `GOOGLE_CALLBACK_PORT` changes the listener port; `GOOGLE_REDIRECT_URI` changes the registered callback URL. For remote setup, either use an SSH port forward to the loopback listener with the registered localhost URL, or route the registered HTTPS callback to the listener. The helper does not overwrite `.env`, `.env.production`, or `.env.example`. An alternative private output file is supported with `node scripts/contact-google-authorize.mjs --output /private/path/google.env`.

`.contact-google.env` is ignored by Git and loaded by the backend. For production, transfer its values through the hosting provider's secret manager or protected environment configuration. Do not upload it into `public/`, `dist/`, a Site artifact, or a repository. If Contacts access was added to a previous Gmail-only connection, run authorization again; an existing refresh token does not acquire the added permission automatically.

Local backend and setup commands load the process environment first, then `.contact-google.env`, then `.env.contact.local`, and finally `.env`; earlier values take precedence. Store local runtime secrets such as `CONTACT_CHALLENGE_SECRET` in `.env.contact.local` with owner-only permissions. Both private files are ignored by Git and excluded from Docker builds.

After authorizing, run:

```sh
npm run contact:check
```

This read-only check refreshes access, confirms the Google account and OAuth client, validates both API scopes, reads one People API connection, and checks the destination domain's MX records. It sends no email and changes no contacts. Gmail API enablement and actual delivery must be checked through the controlled end-to-end submission below. A prior grant without identity permissions should be reauthorized with this helper.

## Run the backend and Vue app

The supported deployment is one long-running Node process with durable local storage. GitHub Pages cannot run the endpoint. A Netlify function's temporary filesystem cannot provide this workflow's durable queue and rate limits. Host the Node backend on persistent storage, or replace its persistence and worker with managed durable services before using an ephemeral/serverless deployment.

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
| `CONTACT_SERVE_STATIC` | Set `true` for the Node process to serve the built `dist/` site |
| `NODE_ENV` | Set to `production` on the production backend |

Generate `CONTACT_CHALLENGE_SECRET` securely and place it directly in the server secret configuration. Use a private data directory outside the public site root. Restrict access to the directory and its SQLite database, WAL, and shared-memory files to the service account. Back it up using SQLite's backup facilities or while the service is stopped. Keep the data and credentials out of deployments and logs.

For development, configure the local backend variables, then run:

```sh
npm run dev:with-api
```

Vite proxies `/api` to the local backend. For production, build with `npm run build`, set `CONTACT_SERVE_STATIC=true`, and start `npm run contact:server` under a process supervisor. Terminate HTTPS in a trusted reverse proxy, forward requests to the backend, and keep its port private. Preserve `/api/contact` and `/api/contact/challenge`; both must reach Node rather than the SPA fallback. A static frontend on another host requires that host to reverse-proxy `/api` to this backend so the browser can use the same-origin endpoint.

The form uses a hidden honeypot and a signed, expiring challenge with a minimum elapsed time. Backend limits cover submissions and confirmation recipients. The SQLite state must survive restarts for those limits and replay protection to remain effective. For higher abuse levels, add a server-verified CAPTCHA to the existing controls before increasing quotas.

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

## Delivery and retry operations

Each accepted response includes a reference number. The form reports acceptance after storage, rather than claiming that all external actions already succeeded. Track the notification, contact, and confirmation states individually:

```sh
npm run contact:status
npm run contact:retry -- --reference RFM-... --step contact
```

Status reports queue counts and failure references without displaying customers' personal information. Select a stored reference and a step (`staff`, `confirmation`, or `contact`) when requesting an explicit retry. The worker retries eligible failed steps without repeating successful steps. Google contact operations are serialized; the workflow reuses an exact email match without overwriting its name or phone number, otherwise it creates a contact and stores its Google resource ID. Google's API recommends serial mutation requests for each account. [Contacts creation behavior](https://developers.google.com/people/api/rest/v1/people/createContact).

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
| Public deployment | `rayanfm.net` still served the old contact flow, and the new public API endpoints returned HTML 404 responses |

The local backend uses the ignored `.env.contact.local` runtime settings. A private form-protection secret was generated there; it was not committed to the tracked `.env`. These local results do not establish that the prepared Node deployment is live publicly. Complete the deployment and repeat the production delivery checks below.

Run automated tests first, then use real addresses controlled by the station for the following delivery checks:

1. Submit each category: General Inquiries, Career Opportunities, and Technical Support. Check bilingual success feedback and reference numbers, including optional-phone submissions.
2. Confirm staff notification arrives at the verified `inquiries@rayanfm.net` mailbox from `rayanfm90.2@gmail.com`, includes all submitted fields and the reference, and its Reply-To opens the customer's address.
3. Confirm the customer's email subject is `We received your message — Rayan FM`. Verify the body promises a reply within five business days and contains the same reference. Its Reply-To must be `inquiries@rayanfm.net`.
4. Submit an address absent from the station's Google Contacts; verify its name, email, optional phone, and stored contact ID. Submit an existing exact address with different name/phone; verify existing details remain unchanged. Contacts must be stored under the station account.
5. Retry the same submission after an interrupted response; confirm the same reference and no repeated successful actions. Test rate limits without using third-party recipient addresses.
6. Simulate Gmail and Contacts request failures in automated tests. Verify a Contacts failure does not block the staff email or confirmation, and that recovery retries only failed steps. Confirm ambiguous mail outcomes require operator review.
7. Restart the backend with work pending and confirm persisted inquiries resume. Verify validation, header-injection rejection, request-size limits, spam controls, allowed origins, and trusted-proxy behavior.
8. Check the production HTTPS route from the deployed Vue site, actual inbox delivery and spam folders, bounce handling, and monitoring. Record owner confirmation of mailbox spelling and Google production/verification status before enabling public traffic.

Cloud Console changes, owner OAuth consent, mailbox administration, real delivery verification, and host deployment require access to the corresponding accounts. Repository code and local tests alone cannot establish that these launch steps have been completed.
