# Rayan FM Newsroom

The Newsroom extends the existing Vue administration site and Cloudflare CMS Worker. The public news website, bilingual translation, publication receipts, scheduling, expiry and search discovery continue to use the existing publishing engine. The reference is [moneersh/suwayda-newsroom](https://github.com/moneersh/suwayda-newsroom): its vertical newsroom navigation and editorial concepts are adapted to Vue and the existing D1 backend. Its Supabase policies and React application are not imported.

## Roles and sign-in

Staff enter through **Staff Login** in the public footer, opening `https://admin.rayanfm.net/#/publishing`. The shared session endpoint verifies the existing signed Cloudflare Access application token; Cloudflare Access must use the Google identity provider. The application checks active D1 membership on each request. A Google sign-in alone never grants a Newsroom role.

| Role | Newsroom access |
| --- | --- |
| Platform owner | Existing `CMS_ADMIN_EMAIL` account, `rayanfm90.2@gmail.com`; full station CMS and Newsroom; exclusively assigns/revokes all Newsroom roles |
| Assigned Newsroom owner | All Newsroom categories, owner approval, category/settings governance; cannot assign roles or access unrelated station/HR modules |
| Admin | Assigned categories; draft/review/approval; publishing and scheduling only when the platform owner enables publishing privileges |
| Manager | Assigned categories; draft/review/approval; no publication privilege |
| Editor | Own drafts in assigned categories; submission, revisions and approval of a named administrator's edit request |

`categoryIds: null` means all categories; a nonempty list restricts access. The bootstrap platform owner is immutable. Assigned owners must have all categories. Managers and editors cannot receive publishing privileges. HR memberships remain separate; a Newsroom role does not grant recruitment access, analytics, station settings, staff management or other legacy CMS capabilities.

Cloudflare Access deployment must admit the assigned Google identities to the protected API application. Either maintain an exact-email staff allow policy or allow the Google identity provider through Access and let the Worker enforce the active D1 membership. Keep other identity providers and bypass policies disabled for this staff application. Use the existing issuer/audience values, validate tokens at the Worker, and preserve the legacy owner checks on unrelated APIs. See [Cloudflare JWT validation](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/).

## Editorial workflow

1. An editor creates a bilingual draft, chooses an allowed category and a permitted reviewer, then submits it. The reviewer receives an outbox email notification.
2. A reviewer returns it with required feedback. The author receives that feedback by email, saves revisions and resubmits; the assigned reviewer is notified again.
3. For a direct administrator edit, the reviewer requests permission and supplies a reason. The author approves the named request for the current version. Permission is consumed by the next edit and cleared by subsequent content/version changes. A saved administrator edit sends the author a changed-field summary with actor, revision and a Newsroom link.
4. An authorized admin can approve and publish an eligible article directly, or approve then schedule it. Publication continues through the existing durable per-channel delivery queue; the interface shows actual delivery outcomes.
5. A category or article can require owner approval. Ordinary approval and scheduling cannot bypass it. **Approve & publish** by a Newsroom owner approves the current version and queues publication. For an already queued article blocked by a newly enabled owner policy, approval releases its existing jobs instead of creating duplicate deliveries.

The default categories are `general` (no owner gate) and `breaking-news` (owner approval required). Owners can change the per-category policy. Moving an article out of an owner-gated category does not let a non-owner discard the article's required owner approval. The scheduled delivery claim checks the category and saved owner grant before invoking a publication provider.

Every write retains optimistic revision checks, same-origin checks, session-bound CSRF, the existing write rate limit and an audit trail. Editorial metadata, state changes and related notification rows commit in the same D1 batch. The new API never accepts an actor or authority from the submitted article body.

## Public news

The Newsroom settings page controls Arabic and English announcement text and the **LIVE NOW** indicator. The public news archive and article pages display this bar above the content. The Vue client refreshes it every minute while visible; an unavailable response hides the bar rather than displaying an unconfirmed live state. The server-rendered News response also includes the current announcement in readable HTML.

`GET /api/public/newsroom` exposes only `announcementAr`, `announcementEn`, `announcementEnabled` and `liveNow`. It contains no memberships, email addresses, approval state or notification content. The public footer includes Staff Login alongside privacy, advertising privacy, terms and Careers links.

## Email delivery

Role assignments/changes/revocations and editorial transitions append events to `newsroom_notifications`. Role assignment queues a welcome/role notice; it does not claim that a message has reached the recipient's inbox. Templates support Arabic and English using the saved event locale, with Arabic as the default where no locale is supplied. User feedback and article text retain their original language.

The existing minute Cron drains the outbox. A successful mutation can also start one delivery using `ctx.waitUntil()`. The CMS calls the new private `NEWSROOM_EMAIL` service binding, targeting `NewsroomEmailService` on the existing contact Worker. This reuses the station Gmail credentials and durable notification-receipt table. No public HTTP endpoint accepts arbitrary Newsroom mail requests. [Cloudflare service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/) provide the private Worker connection.

Delivery uses a stable notification ID and bounded requests/responses. Known failures retry with backoff, up to eight attempts. A lost response reuses the private sender's receipt, which prevents a second Gmail send after a confirmed delivery. Ambiguous provider outcomes stop automatic sends and require reconciliation against the existing receipt/Gmail record. Never clear those receipts or create a new event ID simply to retry an uncertain message.

The outbox stores event/recipient metadata needed for delivery. Existing contact receipts store a fingerprint and delivery status without retaining message bodies. Set and enforce the organization's retention policy for the new Newsroom audit/history/outbox records before prolonged operation.

Owners can see aggregate queued, sent and attention-needed notification counts in Newsroom Settings. The connection indicator means the private service binding is present; it does not assert inbox delivery or verify Google credentials. Review the durable receipt and provider result before reconciling an ambiguous message.

## Migration and activation

Migration `0024_newsroom.sql` adds memberships, categories, settings, workflow metadata, editorial history, audit and notification-outbox tables. It does not replace publication or delivery tables. Existing articles are backfilled into `general` and attributed to the platform owner, preserving the earlier owner-only newsroom.

The checked-in CMS release helper requires all migration records and all Newsroom table columns before deploying. It performs read-only inspection and deliberately does not auto-apply a remote migration.

After reviewing the change:

1. Verify the intended Cloudflare account, existing CMS/contact resources and recovery procedure. Apply the reviewed CMS migration using `npm run cms:d1:migrate:remote`; inspect pending/applied migrations first. Do not reset or recreate D1.
2. Confirm the existing contact database has `0004_hr_notification_receipts.sql` and `0005_hr_contact_sync.sql`, and the station Gmail sender is configured. Deploy the contact Worker with `npm run contact:worker:deploy` so `NewsroomEmailService` exists before the CMS binding targets it. No new contact migration is introduced by this change.
3. Configure the Access application's Google identity provider and staff admission policy as described above. Do not add Cloudflare management credentials or Google secrets to the browser application.
4. Deploy the CMS through `npm run cms:deploy`, then publish the public Vue build through the existing website release process. The CMS configuration adds the public announcement route and the private email binding to existing resources; no new database or Cron schedule is required.
5. Use the platform-owner account to assign initial memberships and category scopes. Verify one authorized onboarding email and role-specific sign-in, then exercise draft/review/owner-approval scenarios with controlled content before granting wider staff access.

These activation operations are separate from local validation. Local tests mock delivery providers and do not send production emails, grant real staff access, modify live Access policies or apply remote migrations.

For a code rollback to a pre-Newsroom CMS version, pause new publishing first and reconcile/cancel pending Newsroom jobs before restoring the older Worker: that version does not enforce the new owner/category gates. Preserve the additive D1 tables, articles, audit history and mail receipts. A Worker rollback does not roll back its database.

## Verification and API map

- `GET /api/admin/session`: common identity, CSRF, legacy CMS/HR capabilities and Newsroom role/scopes.
- `/api/admin/newsroom/members`: platform-owner-only role assignment and revocation.
- `/api/admin/newsroom/categories`: scoped reads; owner-managed category and approval settings.
- `/api/admin/newsroom/reviewers?categoryId=...`: permitted reviewer choices for an accessible category.
- `/api/admin/newsroom/settings`: staff-readable announcement settings; owner writes.
- `/api/admin/publishing/*`: existing publishing routes now pass through the Newsroom authorization/workflow wrapper.
- Additional article actions: `request-edit`, `approve-edit`, `request-owner-approval`, `owner-approve`, and `publish`.

Run `npm run type-check`, `npm run lint:check`, `npm run test:cms`, `npm run test:hr`, `npm run test:cms:ui` and `npm run test:unit -- --run`. The Newsroom suites cover signed Access tokens, revocation, scope isolation, real HTTP routes, CSRF, consent, owner-gated jobs, transactional notifications and duplicate-mail prevention. `npm run cms:worker:build` and `npm run contact:worker:build` package both Workers without deploying. The public production build and SEO checks validate the shared site shell and News fallbacks.
