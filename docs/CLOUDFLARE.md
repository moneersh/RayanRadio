# Cloudflare backend hosting

The production frontend remains on GitHub Pages. Inquiry and YouTube backends run in Cloudflare account `935ae780b38a3e9c6483c67a47bd08da`. The separate [staff CMS](CMS.md) adds its own Worker and D1 database at `admin.rayanfm.net`; it uses the `cms:*` commands rather than the contact/YouTube release helper below. Gmail, Google Contacts, YouTube, and ShoutStream remain external providers; hosting the backend on Cloudflare does not move those providers' own data or media.

| Service | Worker and public origin | D1 binding / database | Queue |
| --- | --- | --- | --- |
| Inquiries | `rayan-fm-contact-api` — `https://rayan-fm-contact-api.rayanfm902.workers.dev` | `CONTACT_DB` / `rayan-fm-contact` | `rayan-fm-contact-work` |
| YouTube catalog | `rayan-fm-youtube-api` — `https://rayan-fm-youtube-api.rayanfm902.workers.dev` | `YOUTUBE_DB` / `rayan-fm-youtube` | `rayan-fm-youtube-sync` |

The existing resource IDs, bindings, queues, recovery cron triggers, and public non-secret settings are declared in [contact configuration](../deployment/cloudflare/wrangler.jsonc) and [YouTube configuration](../deployment/youtube/wrangler.jsonc). Reuse these resources. An ordinary release does not create databases, replace IDs, recreate queues, or change DNS or the account plan.

The [custom Messenger service](MESSENGER_CLOUDFLARE.md) is live at [rayan-fm-messenger-api.rayanfm902.workers.dev](https://rayan-fm-messenger-api.rayanfm902.workers.dev/health), with its dedicated D1 migration, work/dead-letter queues, one-minute Cron and CMS service binding. Its Published Meta app is the Page default; four encrypted secrets, callback, app/Page subscriptions and runtime readiness are verified. Native intake and core Arabic reply/consent/opt-out tests passed. Public sending is enabled, the temporary tester restriction is removed, and ordinary eligibility checks plus a 200/day cap remain active. Manychat is disconnected from Meta. Reuse the provisioned resources through the `messenger:*` commands; the contact/YouTube release helper does not deploy this service. No paid plan change was made.

## Inspect before releasing

Use Node.js 24+, run `npm ci`, and execute commands from the repository root:

```sh
node --import tsx scripts/cloudflare/manage.mjs plan all
node --import tsx scripts/cloudflare/manage.mjs status all
node --import tsx scripts/cloudflare/manage.mjs check all
```

`plan` describes the selected configuration. `status` inspects the configured Cloudflare resources and pending remote migrations; `check` runs the existing public readiness checks. Select `contact` or `youtube` instead of `all` to focus on one backend. Status and readiness checks do not submit inquiries, send emails, start a catalog synchronization, or change customer records. They do not establish actual inbox delivery or future background-job timing.

The contact readiness check uses health, challenge, and CORS preflight requests. The catalog readiness check reads the published cache and verifies the pinned station channel. After changing a frontend API origin, rebuild the frontend with `VITE_CONTACT_API_BASE_URL` and `VITE_YOUTUBE_API_BASE_URL`; these values are public HTTPS origins, not credentials.

## Noninteractive deployment credentials

The [Deploy Cloudflare backends workflow](../.github/workflows/deploy-backends.yml) reads one GitHub repository secret named `CLOUDFLARE_API_TOKEN`. Create an account-scoped API token for the configured station account with the permissions needed to inspect and deploy its Workers, inspect queues and secret metadata, and inspect/apply D1 migrations. Keep its resource scope restricted to this account. The configured account ID is public configuration; do not substitute an unrelated account.

Use a repository secret in **Settings → Secrets and variables → Actions**. An organization secret can also be made available to this repository. If an owner later attaches a GitHub deployment environment to the job, the same secret name can be supplied there. The workflow adds no approval requirement or new Cloudflare plan.

Production provider credentials stay in the existing Worker secret stores:

| Worker | Required secret names |
| --- | --- |
| Contact | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REFRESH_TOKEN`, `CONTACT_CHALLENGE_SECRET` |
| YouTube | `YOUTUBE_API_KEY` |

Do not copy these values into GitHub Pages settings, any `VITE_` variable, tracked files, logs, or command arguments. An ordinary code release preserves existing Worker secrets. For initial setup or an intentional credential update, use Wrangler's hidden secret prompts as documented in [Contact setup](CONTACT_SETUP.md#add-backend-secrets-and-deploy) and [YouTube setup](YOUTUBE_SETUP.md#google-api-key).

## Release existing backends

The **Deploy Rayan FM** website workflow checks the full public radio metadata API before publishing Pages. CI sets `RADIO_METADATA_CHECK_ORIGIN` to `PRERENDER_CMS_ORIGIN`, the existing read-only public-content Worker. Its exact metadata route reaches CMS through the existing service binding and validates the allowed browser Origin and upstream CORS. This lets automated builds use the normal backend connection while the browser-facing zone retains Bot Fight Mode. It never forwards visitor credentials or arbitrary proxy URLs. The default local check still targets the browser-facing CMS endpoint.

If the repository has `CLOUDFLARE_API_TOKEN`, the website workflow first runs the guarded `npm run cms:deploy -- --apply-reviewed-migrations`; otherwise the existing deployed CMS must already pass the metadata check. This explicit option can apply only the reviewed additive migrations `0032_facebook_oauth.sql` and `0033_facebook_financial_access.sql`. The release builds CMS assets, verifies the existing account/database identity and migration history, requires the entire pending set to contain only these two filenames, and checks their exact reviewed SHA-256 content before applying them. Older, unknown, mixed or changed migrations block the release. After applying approved migrations, it rereads the remote identity/history and verifies every publishing, program, recruitment, audience-estimate, Newsroom and Facebook schema before deploying the existing CMS Worker. An application or verification failure prevents Worker deployment; already applied migrations are not rolled back automatically.

A missing route, basic-status-only response, access error or challenge still blocks the website release. For a manual CMS update, review pending migrations, run the CMS tests and Worker dry run, then use `npm run cms:deploy` followed by `npm run radio:metadata:check`. The default command and standalone release verification remain read-only with respect to migrations and stop whenever any migration is pending. Use the explicit reviewed option only for the two approved Facebook additions; other migrations require a separate reviewed application. The contact/YouTube backend workflow below retains its existing independent migration controls.

In GitHub, open **Actions → Deploy Cloudflare backends → Run workflow**. Choose `contact`, `youtube`, or `all`.

The workflow checks inputs and credentials, shows the resource plan, type-checks, runs the selected backend and UI suites, and builds the selected Workers without publishing. It then uses the shared release command to inspect pending remote D1 migrations before any Worker deployment. Pending migrations stop the release unless **Apply pending D1 migrations** was selected. Review those SQL files before selecting that option. When selected, all pending migrations for the selected backends run before either Worker is deployed, followed by public readiness checks.

The equivalent local release command is:

```sh
node --import tsx scripts/cloudflare/manage.mjs release all
# Only after reviewing pending migrations:
node --import tsx scripts/cloudflare/manage.mjs release all --apply-migrations
```

Run the same tests and Worker dry-run builds before a local release. The release helper does not create missing databases or queues and does not upload replacement provider secrets. Missing resources or secrets require fixing that setup before retrying. A successful release updates the selected existing backends; it does not publish the frontend. Deploy the frontend separately after both public APIs are ready.

## Database changes and recovery

Keep existing migration files immutable and add numbered SQL migrations under the corresponding `deployment/*/migrations/` directory. Preserve inquiry records, outbox completion and review states, rate history, and catalog checkpoints. The YouTube catalog is a metadata cache; its existing retention rules remain in force. A local D1 migration initializes local Wrangler state, while a remote migration updates the production database. Always choose the intended target explicitly.

| Purpose | Contact | YouTube |
| --- | --- | --- |
| Local migrations | `npm run contact:d1:migrate:local` | `npm run youtube:d1:migrate:local` |
| Pending production migrations | `npm run contact:d1:pending` | `npm run youtube:d1:pending` |
| Reviewed production migrations | `npm run contact:d1:migrate:remote` | `npm run youtube:d1:migrate:remote` |

The coordinated release command provides the migration gate for ordinary releases. The low-level remote aliases apply pending migrations immediately; use them only when that operation is intended. The older `*:d1:migrate` aliases remain available for compatibility and require an explicit `--local` or `--remote` argument.

Record the current Worker version and migration state before a release. For code recovery, inspect `wrangler deployments list --config deployment/cloudflare/wrangler.jsonc` (or the YouTube configuration), then use `wrangler rollback` with that same configuration and the intended version. Rolling back Worker code does **not** undo D1 migrations, revert provider actions, or unsend email. Keep additive schema changes compatible with the previous Worker where practical, and use a reviewed corrective migration for schema issues. A D1 restore is a separate data-changing recovery action; assess records accepted since the restore point before considering it.

Inspect aggregate D1/job state, queue backlog, redacted Worker events, error rates, and catalog publication age after a release. A passing public health check does not replace observing background completion. Contact email sends with ambiguous results require review before another attempt; preserve their successful and review states.

## Local development and alternate hosting

Initialize local databases and private development settings, then start all three Workers and Vite together:

```sh
cp deployment/cloudflare/.dev.vars.example deployment/cloudflare/.dev.vars
cp deployment/youtube/.dev.vars.example deployment/youtube/.dev.vars
cp deployment/cms/.dev.vars.example deployment/cms/.dev.vars
# Fill the private development values locally; the contact challenge secret needs 32+ characters.
npm run contact:d1:migrate:local
npm run youtube:d1:migrate:local
npm run cms:d1:migrate:local
npm run cms:seed:local
npm run dev:cloudflare
```

Vite uses port 3000, the contact Worker uses 8787, the catalog Worker uses 8788, and the staff Worker uses 8789. The combined command builds the CMS assets and clears public production API-origin overrides for this session, so the browser uses Vite's local proxies. The example files allow local origins while production CORS stays restricted to the station website. Each individual `contact:worker:dev` / `youtube:worker:dev` / `cms:worker:dev` command remains available. Protected CMS editing still requires a valid Access identity; see [CMS setup](CMS.md). Keep development credentials separate from production. The optional Node/SQLite contact backend remains available through `npm run dev:with-api` and the Node/Caddy deployment; it is an alternative, not an additional production requirement.

`npm run contact:status:local` and `npm run contact:retry:local` (also available as the existing `contact:status` / `contact:retry` aliases) operate on the **local Node SQLite** database at `CONTACT_DATA_DIR`. They do not manage hosted D1. Use the Cloudflare status command for production resource checks, and the service-specific operations guidance for authorized production repairs.

Detailed behavior and history: [Contact setup](CONTACT_SETUP.md), [YouTube catalog setup](YOUTUBE_SETUP.md). This runbook describes the checked-in release process; it does not claim that a workflow was run or that an external resource was changed by a repository edit.

## Verification recorded November 20, 2026

Wrangler authenticated the station account and confirmed the checked-in D1 database IDs and both existing queues. Both queues had one producer and one consumer. All four contact secret names and the YouTube API secret name were present; their values were not read. Remote migration inspection found no pending migrations, and both public API readiness checks passed. This review did not deploy Workers, apply production migrations, submit an inquiry, send an email, or replace existing data.

The repository's GitHub secret list was empty during this review. Add the account-scoped `CLOUDFLARE_API_TOKEN` repository secret before the first backend workflow run. Existing deployed Workers continue using their current Cloudflare secrets; this GitHub token is for the new release automation.

Cloudflare reference: [GitHub Actions authentication and deployment](https://developers.cloudflare.com/workers/ci-cd/external-cicd/github-actions/), [D1 migration commands](https://developers.cloudflare.com/workers/wrangler/commands/d1/), [Queue bindings](https://developers.cloudflare.com/queues/configuration/configure-queues/).
