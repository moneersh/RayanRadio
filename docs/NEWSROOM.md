# Rayan FM Newsroom

The Newsroom extends the existing Vue administration site and Cloudflare CMS Worker. Articles continue to use the existing bilingual translation, publication receipts, scheduling, expiry and search-discovery engine. The navigation and editorial concepts were adapted from [moneersh/suwayda-newsroom](https://github.com/moneersh/suwayda-newsroom); its React application and Supabase policies are not imported.

## Roles, capabilities and sign-in

Staff enter through **Staff Login** in the public footer, opening `https://admin.rayanfm.net/#/publishing`. The shared session endpoint verifies the signed token from the existing Cloudflare Access application, whose identity provider must remain Google. An active D1 membership and an active role with Newsroom access are required on protected requests. Google sign-in alone does not grant a role.

These are the default role presets. The Owner can edit their capabilities and create other named roles, so the current saved capability list governs authority rather than a role's name or rank.

| Role | Default article access | Other default access |
| --- | --- | --- |
| Writer | Create/edit own drafts in assigned categories and submit for review. Reviewed content must be returned before the Writer can edit it. | No announcement or category/member administration. |
| Publisher | Writer abilities plus read/review/return category articles and immediately edit other authors' draft, review or approved articles. Publish, schedule and stop unrestricted articles when the member publishing flag permits it. | No general announcement or role administration. |
| Broadcaster | Writer's own-article drafting and submission controls. | Own structured livestream announcements; direct publication/stop requires the member announcement flag. Read-only Website and Live radio reports. |
| Manager | Former Admin. Review/edit category articles and publish/schedule/stop with required approvals and the member publishing flag. | Own general/livestream announcements, category policies and Writer category assignments. Managing other authors' announcements requires explicit delegation. |
| Owner | Full Newsroom authority, including editing eligible content by other authors and granting owner approval. | Memberships, add/edit/retire lower roles, their capabilities, all announcements and settings. |

There is one immutable Owner: `rayanfm90.2@gmail.com`, pinned in server code and required by `CMS_ADMIN_EMAIL`. Its verified identity has intrinsic Owner authority. No membership, role profile, editable capability or request body can create another Owner or change this account. Legacy nonprimary owner rows are inert until the Owner reassigns them.

`categoryIds: null` means all categories; a nonempty list restricts access. Profiles `writer`, `publisher`, `broadcaster` and `manager` are presets/default-grant hints, not an authorization hierarchy. The Owner chooses capabilities from the code-owned vocabulary. Disabled or retired roles cannot grant access; retired IDs remain reserved by their history. Existing members of such roles must be reassigned, or their disabled role re-enabled.

Member grants also apply. `canPublish` enables eligible article publication/stop capabilities; `canPublishAnnouncements` enables eligible direct announcement publication; `canPublishBreakingNews` is a separate explicit opt-in that requires general article publishing authority. A grant cannot create a capability absent from the role. New Publisher/Manager memberships default to article publishing and new Broadcaster/Manager memberships to direct announcements. Direct Breaking News defaults off. Migration preserves existing grants, including disabled grants.

Newsroom roles/custom capabilities grant no recruitment/HR access, station settings, staff management or other legacy CMS authority. The two explicit analytics read capabilities below delegate only their named reports. Separately assigned HR access remains independent. Existing Owner station-CMS access is unchanged.

### Read-only analytics

`newsroom.analytics.website.read` permits the Website report. `newsroom.analytics.radio.read` permits the Live radio summary, aggregate listener breakdowns and listener history. Both are default Broadcaster capabilities and can be selected by the Owner in the role catalog. Existing stored role permissions still govern access; a role's name or profile alone never grants a report.

The server rechecks active membership and the current role on each request. These permissions allow only `GET /api/admin/analytics/website`, `GET /api/admin/analytics/radio`, `GET /api/admin/analytics/radio/listeners` and `GET /api/admin/analytics/radio/history`. They do not set `cmsAccess`. Other analytics providers, station management and radio configuration endpoints remain restricted to the Owner's existing authority.

Readers see actual listener counts in the report. The **Website listener count** panel and its **Show listener count on website** switch are not rendered for readers, and the server rejects both reads and changes to the visibility-setting endpoint. Radio connection setup, operational configuration, schedule and transfer panels also remain Owner-only. Owner controls and the website's saved listener-count setting are preserved.

For an existing database, deploy the capability-aware Worker before adding the new identifiers to the saved Broadcaster role. The compatibility deployment accepts the historical role permissions without granting analytics prematurely. Apply the reviewed role backfill only after that code is active; it grants the two report reads without replacing memberships or publishing grants.

### Cloudflare Access admission

Cloudflare Access uses an [External Evaluation rule](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/external-evaluation/) to check current saved staff membership after Google authentication. The Worker independently checks membership, role capabilities and category scope on protected requests and final writes. Revocation therefore applies even with an earlier Access session. A Newsroom revocation does not remove a separate HR role.

The existing Access application protects `admin.rayanfm.net/api/admin`. Keep Google as its only identity provider, retain the exact-email Owner Allow policy for `rayanfm90.2@gmail.com`, and attach a reusable Allow policy whose Include selector is External Evaluation:

| Setting | URL |
| --- | --- |
| Evaluate URL | `https://admin.rayanfm.net/api/access/newsroom/evaluate` |
| Keys URL | `https://admin.rayanfm.net/api/access/newsroom/keys` |

These endpoints sit outside `/api/admin` so Access can call them. Evaluation accepts signed requests from the configured Access team and returns a short-lived signed decision bound to the request nonce. Keys exposes public signing material only. Keep other identity providers, broad Google admission and bypass policies disabled. Existing issuer/audience validation and Owner checks on unrelated APIs remain in force. Once connected, staff membership changes require no second Access email list or Cloudflare management token.

## Article workflow and owner gates

1. A Writer saves a draft, selects an allowed category and an eligible reviewer, then submits it. Saving prepares the stored second-language version; submission needs valid current translation. The reviewer receives an outbox notification. Reviewer choices include the single Owner and active category-scoped reviewers, including custom roles.
2. A reviewer returns the article with required feedback. The Writer receives that feedback, revises the draft and resubmits; the assigned reviewer is notified again.
3. A Publisher, Manager or custom direct editor saves another author's eligible content immediately. Review/approved content returns to draft in the **same content update**, its approvals are invalidated, and the original Writer receives an actor/revision/changed-field summary. No author-consent request is needed or sent. Owner has full direct editing authority.
4. An authorized publisher publishes an eligible reviewed article directly, or approves then schedules it. The existing durable per-channel queue reports actual delivery outcomes.
5. A category or article owner gate requires approval for the exact approved version. Owner **Approve & publish** grants approval and queues publication. For existing queued work blocked by a new category policy, Owner approval releases the same jobs without duplicate deliveries.

Category `ownerApproval` and article `requireOwnerApproval` are independent. An unrestricted article has neither. A Publisher carrying only `newsroom.posts.publish-unrestricted` cannot publish, schedule, stop or delete a public article while either applies, **even if Owner previously approved it**. The Publisher can review, return and directly edit eligible unpublished content in that category; editing returns it to draft for a fresh review cycle.

Manager's general `newsroom.posts.publish` respects both gates. The default `general` category is unrestricted; `breaking-news` starts with category owner approval. A Manager/custom role with general publishing, `newsroom.posts.breaking-direct`, both current member flags and Breaking News scope can use a separate direct Breaking News grant. It bypasses only that category's inherited gate, never explicit article owner review or another category's gate. Direct grants remain separate from Owner approval, bound to the approved version and invalidated by relevant edits/returns.

Publication requests record their authorized requester. Both due-job selection and the atomic claim recheck current member/role activation, capability, member grant and scope, plus category activation and owner gates. Revoking ordinary publishing authority stops pending work as well as revoking a direct Breaking News grant. Owner-approved requests use Owner authority and do not depend on the Writer retaining membership. Role changes do not silently replay or delete confirmed deliveries.

An explicit authorized retry reauthorizes pending publication under the retrying actor, after current approval/category checks. A custom stop-only role can stop unrestricted content when its member publishing flag is enabled, even without article publishing capability. Stopping restricted content requires general publish plus stop authority; Owner approval does not turn an unrestricted-only or stop-only role into a restricted-category publisher.

Content, workflow, audit/history and outbox rows commit together. Final write predicates recheck current authority after translation or provider-readiness work; a delayed save cannot rely on stale authority, scope, category policy or revision. Failure to queue an edit notification rolls back the edit. Requests cannot choose an actor or author email.

Writer/Broadcaster translation retries are draft-only. Manager/Owner live translation refresh additionally needs direct-edit, general publish and stop authority, the member grant, scope and current approval gates. Changed public translation invalidates approval for future pending jobs while preserving confirmed receipts; identical refresh preserves approval. Custom roles with edit-request but no direct-edit can retain named, revision-bound author consent for draft editing. The next edit consumes it; direct editors do not use it.

**Save draft** is available at the top of the editor and never itself requires Owner approval. Enabled automatic removal needs a valid removal date. Publication, removal and unpublish retain readiness checks, leases, uncertainty handling and confirmed receipts. Published content must be stopped and removal confirmed before reopening for a fresh publication cycle.

## Category policies and Writer assignments

Owner and roles with `newsroom.categories.manage` can edit policies within their scope. Only an all-category manager can create categories. Moving an article out of an owner-gated category cannot silently discard its owner review; non-Owners carry that gate forward on the article.

**Settings → Category policies** permits an authorized manager to permanently delete an unused nondefault category after named confirmation. `general` cannot be disabled/deleted. Any article workflow (including retained history) or active/inactive member scope prevents deletion: reassign references or deactivate the category. Deletion never moves articles, rewrites scopes or relaxes approval policies. The legacy collection DELETE disables a category.

Permanent deletion atomically rechecks references and writes its audit using the saved revision. Member writes recheck category existence/activation, preventing dangling scopes during concurrent deletion. Recreated IDs start beyond their prior audit revision, invalidating old confirmations; future audit cleanup must retain that high-water mark.

Manager Writer assignments change an existing active Writer's category scope. The target must have a Writer-only role, including a custom Writer profile without elevated capabilities. Both current and proposed target scopes must fit the Manager's scope. This operation cannot change role, activation or publishing grants. Only Owner assigns/revokes memberships or changes roles/member grants.

## Announcements and livestreams

The separate tab is **Announcements**, retaining `#/newsroom/announcements` and existing mail/bookmark links. It is independent of Breaking News articles and their publishing permission. Each record has an internal name, author, revision, lifecycle history, optional duration and `kind: general` or `kind: livestream`.

General announcements accept one source message up to 500 characters. Saving detects Arabic/English and prepares the other language through the existing Workers AI service, preserving the original. Unchanged current translations are reused. Invalid/unavailable/overlong translation saves the source draft, clears stale target text and blocks enabled announcements from submission/publication until a valid retry. Review both saved versions.

Livestream announcements accept an internal name and validated HTTP/HTTPS `streamUrl` of at most **400 characters**. The server generates fixed Arabic/English copy containing that URL and enables announcement/LIVE NOW. Arbitrary text, language overrides and flag fields are rejected for this kind. The URL is clickable through the safe shared renderer. Broadcaster's livestream capability cannot create/edit general announcements.

Staff normally see their own records. An author may send an eligible draft to Owner, queuing a durable notification. Owner can edit/publish another author's draft or submitted record, or return a submitted record with feedback. Owner self-submission is forbidden in UI and API. Direct announcement publishers need their current member grant, can publish their own eligible records, and may still choose Owner review.

`newsroom.announcements.manage` explicitly delegates list/read/edit/return/delete of other staff announcements. It is intrinsic to Owner and absent from default lower roles, including Manager. Publishing/unpublishing another author's record additionally needs the proper publishing capability and member grant. General publication alone does not grant access to others' drafts.

There is one live slot. A livestream-only publisher can fill an empty/disabled or expired slot, or replace their own live livestream. They cannot replace an active general announcement or another person's active livestream. The transaction rechecks this restriction. General announcement publishers have broader slot replacement, still subject to record ownership/delegation and version checks.

Drafts/submissions/requested changes do not affect live settings. Publication atomically saves the record, live settings, audit and outbox using both the saved announcement revision and current `liveRevision`. Unpublish disables announcement/LIVE NOW only when the record still owns the current settings token and both versions match. An older record cannot hide a newer live announcement.

The saved library retains published versions. Authorized authors/delegates can edit an unpublished/expired record and resubmit/republish with current authority. Delete hides it from the library while retaining audit/outbox history. A current live record must first be unpublished; deleting an old/expired record never changes its replacement.

New UI drafts start with a two-hour duration. Staff can select custom minutes/hours up to 365 days or no expiry. Time starts at successful publication, including after Owner review, not at draft save/submission. The transaction stores the same absolute deadline on record and live settings. At expiry, public reads and already-open pages hide announcement/LIVE NOW without a refresh. Expired records retain their history and authorized lifecycle actions. Existing records keep their nullable/no-expiry deadline.

Plain HTTP/HTTPS URLs and named Markdown links such as `[Listen live](https://rayanfm.net/live/)` remain clickable in both languages and previews. Shared rendering escapes author text and permits validated web destinations only.

## Public website

The **Announcements** bar shows published bilingual text and optional **LIVE NOW** across News, home, about, team, programs and careers pages. The client refreshes every minute while visible; unavailable status hides unconfirmed state. Server-rendered News includes readable current announcement HTML. Existing internal `breaking-news` asset/function names are compatibility details, separate from the article category.

`GET /api/public/newsroom` still exposes exactly `announcementAr`, `announcementEn`, `announcementEnabled`, `liveNow` and public `expiresAt` (ISO UTC or null). No membership, email, author/kind metadata, approval or notification content is exposed. A livestream URL appears only in generated public text. Public status calls omit credentials/referrers, including on recruitment pages. Admin/staff pages retain their workspace UI. The footer retains Staff Login, privacy, advertising privacy, terms and Careers links.

## Email delivery

Membership changes, catalog changes affecting assigned members and editorial/announcement transitions append to `newsroom_notifications`. Assignment queues a welcome/role notice; a successful save does not assert inbox delivery. Templates use the saved Arabic/English locale, defaulting to Arabic. Feedback/source text retain their original language. Direct edits notify the original Writer with actor, revision, changed fields and a Newsroom link, without consent solicitation.

The existing minute Cron drains the outbox; a successful mutation may also start one delivery through `ctx.waitUntil()`. Private binding `NEWSROOM_EMAIL` targets `NewsroomEmailService` on the existing contact Worker, reusing station Gmail credentials and durable notification receipts. No public endpoint accepts arbitrary Newsroom mail. [Cloudflare service bindings](https://developers.cloudflare.com/workers/runtime-apis/bindings/service-bindings/rpc/) provide the private connection.

Stable notification IDs, bounded requests/responses and backoff limit delivery to eight attempts. A lost response reuses the sender's receipt instead of duplicating a confirmed Gmail send. Ambiguous outcomes stop automatic sends and require receipt/provider reconciliation. Do not clear receipts or invent a new event ID to retry uncertain mail.

Outbox event/recipient metadata supports delivery; contact receipts retain fingerprints/status without message bodies. Apply the organization's audit/history/outbox retention policy before prolonged operation. Owner sees aggregate queued/sent/attention-needed counts in Settings. The connection indicator confirms a binding, not Google credential validity or inbox delivery.

## Private staff directory and Google intake

**User management** now separates private staff contact information from website access. Owner can save first name, last name, Google email, phone and optional Facebook, Instagram, YouTube, TikTok, WhatsApp, LinkedIn, X/Twitter, Telegram, Snapchat, Threads, GitHub and personal website links. Both names are required once contact information is supplied; phone is optional for an Owner's direct entry. A bare role assignment still works without a new profile. Existing display names are retained rather than guessed into first/last names. Saving structured names also updates the reviewer display name.

Private profiles are keyed by email in `newsroom_staff_profiles`, independently of memberships. Owner may edit the permanent Owner's contact information through **Edit contact** without changing Owner authority. Profile writes and profile-related membership display changes use optimistic revisions and transactional audit/queue effects. An access save cannot silently overwrite a concurrently changed contact profile. Reviewers and Managers' Writer-category screens receive no private phone/social data; public staff biographies and the public Newsroom endpoint remain separate.

The prepared Google resources belong in the requested private folder:

| Resource | Link or identifier |
| --- | --- |
| Form editor | [Rayan FM staff information form](https://docs.google.com/forms/d/1R1niQSe7Ix0fistPN6seDAbhiPAdAt2D5zhah8hk8ZE/edit) |
| Response spreadsheet | [Staff form responses](https://docs.google.com/spreadsheets/d/15AAYDtdYgRdjtZQaXQJOhXtNiN1Sz9ZsHUwY0oyDc2o/edit) |
| Private folder | [Staff information folder](https://drive.google.com/drive/folders/1AVB193M6yBuEDKH3qGmtvPbUnUXszYA-) |
| Bound Apps Script project | `1oy9ZPfnTKLs3ctqxPThMMy3ItAg7Ze9CqjK1J9gJjfz-lVnB0QhmWLR_` |

The form collects a **verified Google respondent email**, required first/last names, required phone, the twelve optional social links and required consent. It has no free-text email question: automation uses `FormResponse.getRespondentEmail()`. Response editing and respondent access to the results summary are disabled. Do not publish the response spreadsheet or broaden folder sharing when enabling the form.

**The production Google connection is activated.** The Owner authorized the bound project, and installation confirmed one `onStaffFormSubmit` Form trigger and one ten-minute `retryStaffIntake` trigger. The exact Google OIDC audience is pinned in retained CMS Worker configuration as `STAFF_INTAKE_GOOGLE_AUDIENCE`, alongside the source-configured `STAFF_INTAKE_FORM_ID`. User management now clears its activation-pending notice. Reviewed source lives in `automation/google-forms/staff-intake.gs` with manifest `automation/google-forms/appsscript.json`; the manifest preserves the Owner's `Asia/Amman` timezone. This setup verification does not assert delivery of a real staff submission or inbox receipt. Keep full bearer tokens out of source, logs and browser assets. If the audience configuration is removed, the integration endpoint fails closed with setup-required status rather than accepting submissions.

`POST /api/integrations/staff-intake` accepts only the configured form's bounded submission envelope authenticated by Google's signed identity token: Google issuer, pinned audience, verified email and the single Owner email must match. The Google identity is the trigger's executing Owner; the separately collected verified respondent email identifies the staff profile and confirmation recipient. A form submission ID is immutable/idempotent; replaying identical content returns the saved result, while different content under that ID conflicts. No form input can supply an access role, publishing grant or CMS actor.

Accepted ingestion stores a **pending review** response in `newsroom_staff_intake` and atomically queues two email receipts: a short acknowledgment to the verified respondent and a review notice to `rayanfm90.2@gmail.com`. The acknowledgment confirms receipt only. The Owner notice links to User management and contains the submitted contact details; full links remain available in the private CMS. These emails do not claim a role or sign-in privilege has been granted.

Private contact validation also accepts Facebook's HTTPS `/share/<id>/` profile-sharing links; public biography validation remains separate. A rejected optional social link can otherwise block the entire form import. The bound script's `inspectStaffIntake` reports aggregate delivery health and sanitized failure categories without contact details or tokens. After reviewing and fixing a failure, the Owner can use `requeueReviewedStaffResponses` and `retryStaffIntake` to retry eligible recent attention records with their original IDs and timestamps. Completed deliveries and known conflicts are skipped. See [staff intake recovery](../automation/google-forms/README.md#checking-and-recovering-missing-responses).

Owner reviews pending responses in User management. **Accept contact details** saves the private profile and queues Google Contacts synchronization; an existing profile needs a named replacement confirmation and its current profile revision. **Dismiss** retains the reviewed response without changing the saved profile. Neither operation creates a membership or changes a role, activation, publishing grant or category scope. Role assignment remains a separate deliberate Owner operation. New names may update an existing membership's display name/revision while retaining its access settings.

For accepted responses, **Add to Newsroom team** fills the access form from the current saved contact profile, including all social links. The email stays tied to that profile and the role starts unselected. The Owner chooses a role, reviews publishing grants/category access, then uses **Save access** to save the contact details and membership together. **Edit access** preserves an existing member's role, activation, grants and categories until the Owner changes them. **Edit contact only** remains available for updates that do not involve access, including the permanent Owner. Opening either form does not write data or grant access.

Private binding `STAFF_DIRECTORY` targets the existing `rayan-fm-contact-api` entrypoint `StaffDirectoryService`. Its `/contact` handler resolves the canonical email in the station's Google account, updates the structured name and staff-managed phone/URLs, and adds the exact user label **Staff**, creating that label if necessary. Unrelated labels, email addresses, notes, phones and URLs are preserved. Multiple exact contact matches or uncertain creation stop for review rather than selecting an arbitrary person or blindly creating a duplicate. This path shares canonical-email ownership with recruitment and serializes Google mutations; it does not create a second OAuth account or grant recruitment access.

`newsroom_staff_jobs` retains stable job IDs across retries for contact synchronization and the two submission emails. The private sender owns durable provider receipts; contact migration `0006_staff_directory.sql` adds hash/resource/version/lock metadata, without copying private profile text into receipt rows. Outdated pending contact jobs are superseded by the current profile version. Queues use bounded retries/backoff; ambiguous outcomes require reconciliation in Google Contacts or the existing email receipts. UI retries are allowed only for pending/failed contact jobs at the saved profile revision, never for an ambiguous result. **Queued** is not a delivery confirmation; **Saved as Staff** appears only after the synchronization receipt completes.

## Migration and activation

| Migration | Purpose and preservation |
| --- | --- |
| `0024_newsroom.sql` | Membership/category/settings/workflow/history/audit/outbox tables. Existing articles become Owner-authored `general` articles without replacing publishing/delivery tables. |
| `0025_newsroom_announcements.sql` | Announcement drafts/review, initially disabled announcement/Breaking News member grants and version-bound direct Breaking News grants. Existing live values/receipts remain. |
| `0026_announcement_lifecycle.sql` | Names, source/translation metadata and delete/unpublish timestamps; backfills names while preserving content, tokens, revisions and history. |
| `0027_newsroom_member_names.sql` | Optional display names without changing authority. |
| `0028_breaking_news_expiry.sql` | Nullable announcement duration/deadlines and live deadline; preserves existing visibility/permissions. |
| `0029_newsroom_role_catalog.sql` | Editable lower-role catalog, general/livestream kinds and publication requester; preserves old member grants/scopes/activation/versions/tokens and existing content/receipts/live settings/history. |
| `0030_staff_directory.sql` | Adds private staff profiles, pending/reviewed form intake and durable contact/email jobs. Does not seed contacts, send mail, assign roles or change existing staff grants/content. |
| `0031_broadcaster_analytics.sql` | Adds only the Website/Live radio read capabilities to the saved built-in Broadcaster role, with a role audit and deduped active-staff notices. Preserves other role choices, memberships, publishing flags and public listener visibility. |

Migration 29 maps `editor → writer`, `admin → manager`, and old review-only `manager → publisher`. **Old Manager `canPublish=0` stays zero**: the new name does not activate publishing. Nonprimary old `owner` rows become inert `legacy-owner`; pinned Owner stays intrinsic/unassignable. Existing announcements become `general` without content/token changes. Approved/queued publication authority comes from the latest publish/schedule audit actor, falling back to the post updater. Existing opted-in direct Breaking News grants remain effective when the migrated member still meets current requirements.

The release helper requires applied migration records and required schema columns before deployment. It performs read-only inspection and does not auto-apply remote migrations.

Migration 31 has a code-first requirement: the compatibility Worker from commit `8d7c0f0f40197849498e01b8313f36e0532d89c1` was deployed with the previous 30 migrations before applying the role backfill. That code recognizes the new permission identifiers while retaining the historical role's existing access. After applying 31, deploy the final guarded release. Do not activate code older than that compatibility release against the expanded role permissions. Existing Owner choices made after the backfill are not re-granted by a migration retry.

Activation is separate from local development:

1. Verify the intended Cloudflare account, existing CMS/contact resources and recovery procedure. Inspect migrations, then apply reviewed CMS migrations with `npm run cms:d1:migrate:remote`. Do not reset/recreate D1.
2. Confirm contact migrations `0004_hr_notification_receipts.sql`, `0005_hr_contact_sync.sql` and `0006_staff_directory.sql` and the existing station Gmail/People configuration. Apply the reviewed contact migration and deploy contact using `npm run contact:worker:deploy` before CMS so `StaffDirectoryService` is available. Preserve existing OAuth credentials and all receipts.
3. If admission signing is not already configured, provision an RSA signing JWK with stable `kid` using established tooling. Store private JSON only in server secret `CMS_NEWSROOM_ADMISSION_JWK` using `npx wrangler secret put CMS_NEWSROOM_ADMISSION_JWK --config deployment/cms/wrangler.jsonc`. Keep it out of source/logs/browser assets, preserve it across normal releases and coordinate rotation with Access's public-key cache.
4. Deploy through `npm run cms:deploy`, then release the public Vue build through the existing site process. Verify public-only key material and rejection of unsigned evaluation requests before configuring Access. Existing databases/Cron schedules remain.
5. Configure Google-only Access and External Evaluation above, preserving the Owner exact-email policy and application identity. Later membership changes need no Cloudflare policy edits or management credentials.
6. As Owner, review the migrated catalog/preserved grants and assign roles/scopes. Verify active admission, unassigned-account rejection and revoked-request/sign-in rejection. With controlled content, check direct Publisher edits, restricted Publisher denials, Manager/Owner approvals, livestream slot isolation and one authorized onboarding email. Membership save does not independently verify Access policy/inbox delivery.
7. For staff intake, verify the private Form/Sheet folder locations and settings above. Obtain the Owner's one-time Google authorization, install the reviewed bound-script triggers, then configure the exact OIDC audience. `STAFF_INTAKE_FORM_URL`, `STAFF_INTAKE_RESPONSE_SHEET_URL` and `STAFF_INTAKE_FOLDER_URL` supply the Owner's resource links. Verify one controlled real submission and its two delivery receipts only when authorized; local tests never submit a live staff response or send test mail.

Local tests mock providers; they do not send production mail, grant real access, change Access policy or apply remote migrations. Worker rollback does not roll back D1. Before returning to code predating these checks, pause new publishing and reconcile/cancel pending work: older code does not enforce catalog/owner gates. Preserve additive schema, articles, delivery receipts and audit/mail history.

## API map and verification

Protected writes retain same-origin checks, session CSRF, write limits, optimistic revisions and transactional audits. UI action lists use the command authority; final SQL rechecks authority at commit.

| Endpoint | Contract |
| --- | --- |
| `GET /api/admin/session` | Identity/CSRF, independent CMS/HR access, role ID/bilingual names/profile/revision, effective capabilities, scopes and member publishing state. |
| `POST /api/access/newsroom/evaluate` | Signed Access evaluation; no browser membership lookup. |
| `GET /api/access/newsroom/keys` | Public admission verification material only. |
| `GET /api/admin/newsroom/roles` | Active catalog, capability vocabulary and profile presets; Owner also sees inactive/retired entries. |
| `PUT /api/admin/newsroom/roles` or `/:id` | Owner saves `{id,nameAr,nameEn,profile,permissions,active,revision?}`. Existing roles require revision; new roles omit it. Reserved IDs and unknown/inconsistent capabilities are rejected. |
| `DELETE /api/admin/newsroom/roles/:id` | Owner retires using `{revision}`; keeps assignments/history, disables authority and queues affected-member notices. |
| `/api/admin/newsroom/members` | Owner lists/assigns/updates/disables roles/grants. A Manager-capable GET returns its permitted Writer assignment view. Collection DELETE disables with `{email,revision}`. |
| `GET/PUT /api/admin/newsroom/staff/profiles` | Owner-only private profiles; PUT uses `{email,firstName,lastName,phone,socialLinks,revision}` with `null` for a new profile. No role/access assignment. |
| `POST /api/admin/newsroom/staff/profiles/:email/retry` | Owner retries a pending/failed contact job using the current `{revision}`; ambiguous outcomes require manual reconciliation. |
| `GET /api/admin/newsroom/staff/intake` | Owner-only submitted profiles/current-profile revisions and the configured form/spreadsheet/folder links. |
| `POST /api/admin/newsroom/staff/intake/:submissionId/accept` | Owner accepts using `{revision,profileRevision}`; saves the profile and contact job without granting membership. |
| `POST /api/admin/newsroom/staff/intake/:submissionId/dismiss` | Owner dismisses using `{revision}` without changing profile or access. |
| `POST /api/integrations/staff-intake` | Google OIDC-authenticated submission from the pinned Form/Owner/audience; stores pending review and queues submitter/Owner acknowledgments. Not a browser sign-in endpoint. |
| `DELETE /api/admin/newsroom/members/:email` | Owner permanently removes with `{revision}`, audit and revocation notice; pinned Owner is immutable. |
| `GET/PUT /api/admin/newsroom/writer-categories` | Lists eligible Writers/categories or saves `{email,categoryIds,revision}` with current target/actor scope checks; cannot change roles/activation/grants. |
| `/api/admin/newsroom/categories` | Scoped GET and capability-governed policy PUT with revision for existing entries; collection DELETE disables. |
| `DELETE /api/admin/newsroom/categories/:id` | Deletes unused nondefault category with `{revision}`, returning `{deleted:true,id}`. |
| `GET /api/admin/newsroom/reviewers?categoryId=...` | Eligible current reviewers, including custom roles, in an accessible category. |
| `/api/admin/newsroom/settings` | Capability-governed staff reads; Owner-only live-settings write and notification summary. |
| `/api/admin/newsroom/announcements` | Ownership/capability-governed GET/POST. General uses source text; livestream uses `kind:livestream` and `streamUrl`, omitting text/flag overrides. |
| `/api/admin/newsroom/announcements/:id` | GET/PUT or revisioned DELETE. Responses include kind/URL and `availableActions`. |
| `.../announcements/:id/{submit,publish,return,unpublish}` | Revisioned POST; return needs feedback, publish/unpublish also need current `liveRevision`. Submit is author-only and forbidden for Owner. |
| `/api/admin/publishing/*` | Existing article routes through scoped Newsroom authorization, including submit/review/approve/publish/schedule/stop/delete/restore/translation. |
| `.../publishing/posts/:id/{request-edit,approve-edit,request-owner-approval,owner-approve}` | Optional consent or Owner review; direct editors use normal content update. |
| `GET /api/public/newsroom` | Five public announcement fields, bounded CORS, no authentication/staff data. |

Run `npm run type-check`, `npm run lint:check`, `npm run test:cms`, `npm run test:hr`, `npm run test:cms:ui` and `npm run test:unit -- --run`. Coverage includes signed admission, catalog/member revocation, immutable Owner, custom roles/scopes, HTTP/CSRF, direct-edit notification rollback, restricted Publishers, livestream isolation, owner-gated jobs, selection/claim races, legacy grants and duplicate-mail prevention. `npm run cms:worker:build` and `npm run contact:worker:build` package Workers without deployment; public production/SEO checks validate the site shell and News fallbacks.
