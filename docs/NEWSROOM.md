# Rayan FM Newsroom

The Newsroom extends the existing Vue administration site and Cloudflare CMS Worker. The public news website, bilingual translation, publication receipts, scheduling, expiry and search discovery continue to use the existing publishing engine. The reference is [moneersh/suwayda-newsroom](https://github.com/moneersh/suwayda-newsroom): its vertical newsroom navigation and editorial concepts are adapted to Vue and the existing D1 backend. Its Supabase policies and React application are not imported.

## Roles and sign-in

Staff enter through **Staff Login** in the public footer, opening `https://admin.rayanfm.net/#/publishing`. The shared session endpoint verifies the existing signed Cloudflare Access application token; Cloudflare Access must use the Google identity provider. The application checks active D1 membership on each request. A Google sign-in alone never grants a Newsroom role.

| Role | Newsroom access |
| --- | --- |
| Platform owner | Existing `CMS_ADMIN_EMAIL` account, `rayanfm90.2@gmail.com`; full station CMS and Newsroom; exclusively assigns/revokes all Newsroom roles |
| Admin | Assigned categories; draft/review/approval; publishing and scheduling only when the platform owner enables publishing privileges |
| Manager | Assigned categories; draft/review/approval; no publication privilege |
| Editor | Own drafts in assigned categories; submission, revisions and approval of a named administrator's edit request |

`categoryIds: null` means all categories; a nonempty list restricts access. There is one immutable platform owner: `rayanfm90.2@gmail.com`. User management can assign only Admin, Manager and Editor roles; it cannot create another owner. Legacy delegated-owner memberships do not grant Newsroom access or owner authority and must be reassigned to a supported staff role by the platform owner. Managers and editors cannot receive publishing privileges. HR memberships remain separate; a Newsroom role does not grant recruitment access, analytics, station settings, staff management or other legacy CMS capabilities.

User management highlights two independent admin permissions: **Publish announcements without owner approval** (`canPublishAnnouncements`) and **Publish Breaking News without owner approval** (`canPublishBreakingNews`). Both default to disabled for existing and new admins. Breaking News also requires the normal article-publishing permission and access to that category. Only the platform owner can grant or revoke these capabilities; changing an admin to manager/editor clears them. Owner approval and category/settings governance remain exclusively with the platform owner.

Cloudflare Access uses an [External Evaluation rule](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/external-evaluation/) to check saved active staff membership after Google authentication. Once configured, assigning or disabling a Newsroom member in the CMS controls their next staff sign-in automatically; there is no second email list to maintain. The Worker still checks current membership, roles and categories on every protected request, so revocation blocks Newsroom access even when an earlier Access session remains valid. A Newsroom revocation does not remove a separately assigned HR role.

The existing Access application protects `admin.rayanfm.net/api/admin` and must keep Google as its only identity provider. Retain the separate exact-email platform-owner Allow policy for `rayanfm90.2@gmail.com`, and attach an additional reusable Allow policy whose Include selector is External Evaluation:

| Setting | URL |
| --- | --- |
| Evaluate URL | `https://admin.rayanfm.net/api/access/newsroom/evaluate` |
| Keys URL | `https://admin.rayanfm.net/api/access/newsroom/keys` |

These endpoints sit outside the protected `/api/admin` path so Access can call them. The evaluation endpoint accepts only signed requests from the configured Access team and returns a short-lived signed decision bound to the request nonce. The keys endpoint exposes only the public signing key. Keep other identity providers, broad Google admission and bypass policies disabled. Existing issuer/audience validation and legacy owner checks on unrelated APIs remain in force. No Cloudflare management API token is needed for staff invitations.

## Editorial workflow

1. An editor creates a bilingual draft, chooses an allowed category and a permitted reviewer, then submits it. The reviewer receives an outbox email notification.
2. A reviewer returns it with required feedback. The author receives that feedback by email, saves revisions and resubmits; the assigned reviewer is notified again.
3. For a direct administrator edit, the reviewer requests permission and supplies a reason. The author approves the named request for the current version. Permission is consumed by the next edit and cleared by subsequent content/version changes. A saved administrator edit sends the author a changed-field summary with actor, revision and a Newsroom link.
4. An authorized admin can approve and publish an eligible article directly, or approve then schedule it. Publication continues through the existing durable per-channel delivery queue; the interface shows actual delivery outcomes.
5. A category or article can require owner approval. Ordinary approval and scheduling cannot bypass it. **Approve & publish** by the platform owner approves the current version and queues publication. For an already queued article blocked by a newly enabled owner policy, approval releases its existing jobs instead of creating duplicate deliveries.

The default categories are `general` (no owner gate) and `breaking-news` (owner approval required). An explicitly permitted admin can publish Breaking News without the inherited category gate; an explicit article request for owner approval still requires the owner. This exception does not apply to owner-gated articles in other categories. Direct grants are stored separately from owner approval, bound to the approved article version, and cleared by revisions. The delivery claim rechecks the granting admin's active role, publishing permission and category scope, so queued work stops if that authority is revoked. An owner can approve and release that same queued delivery.

The platform owner can change per-category policy. Moving an article out of an owner-gated category does not let a non-owner discard its required owner review. Saving a draft never requires owner approval. **Save draft** is available at the top of the editor; enabling automatic removal requires a removal date before saving, with validation shown beside that action.

In **Settings → Category policies**, the platform owner can permanently delete an unused category after a named confirmation. The required default category (`general`) cannot be deleted. Categories referenced by any article workflow (including retained publication history) or any active/inactive staff category scope cannot be deleted: reassign those references first, or mark the category inactive. Deletion never moves articles, rewrites scopes or relaxes approval policies. The legacy collection DELETE still disables a category.

The dedicated deletion endpoint requires the saved revision and atomically writes the deletion audit with predicates that recheck all references. Membership saves also recheck scoped-category existence/activation inside their write, so a concurrent category deletion cannot leave a dangling scope. Recreated category IDs start beyond their prior audit revision, invalidating confirmations from the old category. Future audit cleanup must retain that per-category revision high-water mark. No database migration is needed.

## Breaking News banners

**Breaking News** (`#/newsroom/announcements`, retained for bookmarks and mail links) is a separate tab for the platform owner and admins. Settings contains category policies and mail status. Each banner has an internal name and one source message (up to 500 characters). Arabic/English detection uses the shared article-language detector. Saving prepares the other language through the existing Workers AI translation service and preserves the exact original. Unchanged current translations are reused; an unavailable, invalid or overlong translation saves the original as a draft, clears the stale target and blocks a visible banner from submission/publication until a retry succeeds. Review both saved language versions before publishing.

An admin can save a banner/LIVE NOW draft and select **Send to owner**; the owner receives a durable email notification and sees the request in the tab. The owner can publish the submitted version or request changes with feedback. Owners never see or use **Send to owner**; the server also rejects owner self-submission. An admin with the announcement permission can publish their own draft directly, and can still choose owner review.

Drafts, submitted requests and requested changes do not alter the public banner. Publishing atomically updates the live announcement, audit and notification outbox. It requires both the saved draft revision and the currently displayed live-banner revision, preventing a stale tab from overwriting a newer announcement. Published versions remain in the saved history. **Unpublish** disables both banner and LIVE NOW only when the selected record still owns the current live settings token and both revisions match. A newer banner cannot be hidden from an older record. The author can edit/resubmit an unpublished record or publish it again with the current permission. **Delete announcement** requires confirmation, hides the record from the library and retains audit/outbox history. A current live record must be unpublished first; deleting historical records never changes the live banner. These lifecycle actions retain current membership checks and transactional audit/email events. Admins see their own announcement drafts; the platform owner can review all requests. Managers and editors have no announcement-management access.

Every write retains optimistic revision checks, same-origin checks, session-bound CSRF, the existing write rate limit and an audit trail. Editorial metadata, state changes and related notification rows commit in the same D1 batch. The new API never accepts an actor or authority from the submitted article body.

New drafts start with a two-hour duration. Staff can choose a custom duration in minutes or hours (up to 365 days) or no automatic expiry. The clock starts at successful publication, including after owner review. Saving/submitting a draft does not consume the duration. The publication transaction stores the same absolute deadline on the saved version and current live settings. At the deadline, public reads hide both banner and LIVE NOW, and an already-open page hides them without waiting for a refresh. Expired records remain in history and can be safely deleted or edited/resubmitted/republished by their author with the existing permissions. They cannot affect a newer live banner. Old records remain without expiry.

Plain HTTP/HTTPS URLs and named Markdown links such as `[Listen live](https://rayanfm.net/live/)` are clickable in both languages and in CMS previews. Shared rendering escapes author text and permits only validated web links. Public status requests omit credentials and referrers, including on recruitment pages. Admin/staff account pages retain their workspace UI.

## Public website

The Breaking News tab controls published Arabic and English banner text and the **LIVE NOW** indicator. The bar appears across public website pages, including News, home, about, team, programs and careers. The Vue client refreshes it every minute while visible; an unavailable response hides the bar rather than displaying an unconfirmed live state. The server-rendered News response also includes the current announcement in readable HTML.

`GET /api/public/newsroom` exposes only `announcementAr`, `announcementEn`, `announcementEnabled`, `liveNow` and the public `expiresAt` deadline (ISO UTC or null). It contains no memberships, email addresses, approval state or notification content. The public footer includes Staff Login alongside privacy, advertising privacy, terms and Careers links.

## Email delivery

Role assignments/changes/revocations and editorial transitions append events to `newsroom_notifications`. Role assignment queues a welcome/role notice; it does not claim that a message has reached the recipient's inbox. Templates support Arabic and English using the saved event locale, with Arabic as the default where no locale is supplied. User feedback and article text retain their original language.

The existing minute Cron drains the outbox. A successful mutation can also start one delivery using `ctx.waitUntil()`. The CMS calls the new private `NEWSROOM_EMAIL` service binding, targeting `NewsroomEmailService` on the existing contact Worker. This reuses the station Gmail credentials and durable notification-receipt table. No public HTTP endpoint accepts arbitrary Newsroom mail requests. [Cloudflare service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/) provide the private Worker connection.

Delivery uses a stable notification ID and bounded requests/responses. Known failures retry with backoff, up to eight attempts. A lost response reuses the private sender's receipt, which prevents a second Gmail send after a confirmed delivery. Ambiguous provider outcomes stop automatic sends and require reconciliation against the existing receipt/Gmail record. Never clear those receipts or create a new event ID simply to retry an uncertain message.

The outbox stores event/recipient metadata needed for delivery. Existing contact receipts store a fingerprint and delivery status without retaining message bodies. Set and enforce the organization's retention policy for the new Newsroom audit/history/outbox records before prolonged operation.

The platform owner can see aggregate queued, sent and attention-needed notification counts in Newsroom Settings. The connection indicator means the private service binding is present; it does not assert inbox delivery or verify Google credentials. Review the durable receipt and provider result before reconciling an ambiguous message.

## Migration and activation

Migration `0024_newsroom.sql` adds memberships, categories, settings, workflow metadata, editorial history, audit and notification-outbox tables. It does not replace publication or delivery tables. Existing articles are backfilled into `general` and attributed to the platform owner, preserving the earlier owner-only newsroom.

Migration `0025_newsroom_announcements.sql` adds announcement drafts/review history and the two opt-in admin capabilities, plus version-bound direct Breaking News grants. It preserves existing articles, receipts, live banner values and memberships, with both new admin grants disabled. No notification or announcement is seeded.

Migration `0026_announcement_lifecycle.sql` adds internal names, source/translation metadata and deletion/unpublish timestamps. It backfills names from existing content (or a stable record identifier) and preserves public text, settings, publishing tokens, revisions and history. Migration `0027_newsroom_member_names.sql` adds an optional staff display name without changing any membership or permission. Migration `0028_breaking_news_expiry.sql` adds nullable duration/deadline columns to announcement records and live settings; existing text, visibility, publication revisions and permissions are preserved. Assigned reviewer choices show the single Platform owner once, followed by eligible category-scoped Admins and Managers labelled with role and name, falling back to email.

The checked-in CMS release helper requires all migration records and all Newsroom table columns before deploying. It performs read-only inspection and deliberately does not auto-apply a remote migration.

After reviewing the change:

1. Verify the intended Cloudflare account, existing CMS/contact resources and recovery procedure. Apply the reviewed CMS migration using `npm run cms:d1:migrate:remote`; inspect pending/applied migrations first. Do not reset or recreate D1.
2. Confirm the existing contact database has `0004_hr_notification_receipts.sql` and `0005_hr_contact_sync.sql`, and the station Gmail sender is configured. Deploy the contact Worker with `npm run contact:worker:deploy` before the CMS so the private `NewsroomEmailService` accepts the new announcement events. No new contact migration is introduced by this change.
3. Provision an RSA signing JWK with a stable `kid` using established key-generation tooling. Store its private JSON as the server-only `CMS_NEWSROOM_ADMISSION_JWK` secret using `npx wrangler secret put CMS_NEWSROOM_ADMISSION_JWK --config deployment/cms/wrangler.jsonc`. Keep the private key out of source control, logs and browser assets. Preserve the same key across ordinary deployments; coordinate key rotation with Access's public-key cache.
4. Deploy the CMS through `npm run cms:deploy`, then publish the public Vue build through the existing website release process. Confirm the public keys endpoint returns only public key material and unsigned evaluation requests are denied before configuring Access. The configuration continues using existing resources; no new database or Cron schedule is required.
5. Configure the existing Access application's Google-only identity provider and reusable External Evaluation policy as described above. Preserve the platform-owner exact-email Allow policy and existing application identity. This is a one-time connection; later CMS membership changes need no Cloudflare policy edits or management credentials.
6. Use the platform-owner account to assign memberships and category scopes. Verify an active invited account reaches its permitted dashboard, an unassigned Google account is denied, and revocation blocks protected Newsroom requests and subsequent sign-in. Verify one authorized onboarding email, then exercise draft/review/owner-approval scenarios with controlled content before granting wider staff access. A successful role save confirms the membership record; it does not independently verify the live Access policy or inbox delivery.

These activation operations are separate from local validation. Local tests mock delivery providers and do not send production emails, grant real staff access, modify live Access policies or apply remote migrations.

For a code rollback to a pre-Newsroom CMS version, pause new publishing first and reconcile/cancel pending Newsroom jobs before restoring the older Worker: that version does not enforce the new owner/category gates. Preserve the additive D1 tables, articles, audit history and mail receipts. A Worker rollback does not roll back its database.

## Verification and API map

- `GET /api/admin/session`: common identity, CSRF, legacy CMS/HR capabilities and Newsroom role/scopes.
- `POST /api/access/newsroom/evaluate`: signed Cloudflare Access staff-admission evaluation; no browser membership lookup.
- `GET /api/access/newsroom/keys`: public verification key for signed admission decisions; never private key material.
- `/api/admin/newsroom/members`: platform-owner-only role assignment and revocation.
- `DELETE /api/admin/newsroom/members/:email`: permanently removes a membership with revision checking, an audit record and a revocation notification.
- `/api/admin/newsroom/announcements`: owner/admin draft listing and creation; `/:id` saves a draft and `/:id/submit`, `/:id/publish`, `/:id/return` perform versioned review actions; `/:id/unpublish` requires announcement/live revisions, and `DELETE /:id` requires the announcement revision.
- `/api/admin/newsroom/categories`: scoped reads; owner-managed category and approval settings. `DELETE /api/admin/newsroom/categories/:id` permanently deletes an unused non-default category with `{revision}`, returning `{deleted: true, id}`.
- `/api/admin/newsroom/reviewers?categoryId=...`: permitted reviewer choices for an accessible category.
- `/api/admin/newsroom/settings`: staff-readable announcement settings; owner writes.
- `/api/admin/publishing/*`: existing publishing routes now pass through the Newsroom authorization/workflow wrapper.
- Additional article actions: `request-edit`, `approve-edit`, `request-owner-approval`, `owner-approve`, and `publish`.

Run `npm run type-check`, `npm run lint:check`, `npm run test:cms`, `npm run test:hr`, `npm run test:cms:ui` and `npm run test:unit -- --run`. The Newsroom suites cover signed Access tokens, revocation, scope isolation, real HTTP routes, CSRF, consent, owner-gated jobs, transactional notifications and duplicate-mail prevention. `npm run cms:worker:build` and `npm run contact:worker:build` package both Workers without deploying. The public production build and SEO checks validate the shared site shell and News fallbacks.
