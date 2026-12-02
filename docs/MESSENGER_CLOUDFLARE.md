# Custom Messenger service on Cloudflare

Updated December 2, 2026. The repository-owned Messenger service and CMS connection are deployed on Cloudflare with **sending disabled**. The existing Manychat responder has not been replaced. The custom service’s initial delivery policy is **ordinary, user-initiated Messenger conversations within 24 hours**, with separate topic consent and unsubscribe checks; Page followers are not automatically eligible. Paid marketing, comment automation and other channels are outside this initial service.

The existing [Manychat pilot](MESSENGER_SETUP.md) remains the production responder. The user has authorized the additional Page read permission, completion of the custom public service and removal of all Manychat connections from Meta. The permission and dedicated Page-token refresh are complete; publication, tested cutover and Manychat removal remain pending. The existing analytics credentials remain separate.

Repository verification covers signed intake through the durable queue, Arabic consent, CMS campaign approval, send-time suppression and deletion, using real SQLite-backed persistence and simulated Meta responses. All **503 tests** pass: 50 Messenger, 217 CMS backend and 236 CMS UI, together with type checks, lint and both Worker builds. Deployed internal status, callback verification/registration, app-and-Page field subscriptions and the authenticated CMS browser check also pass. The latest live provider check verifies Page identity, the expected app subscription and both required fields. Real signed-event intake, outbound delivery, first-time Get Started and public release remain unverified.

## Deployment checkpoint

The authorized Cloudflare stage is complete in account `935ae780b38a3e9c6483c67a47bd08da`; no paid plan change was made.

| Item | Verified deployment state |
| --- | --- |
| Worker | [rayan-fm-messenger-api.rayanfm902.workers.dev](https://rayan-fm-messenger-api.rayanfm902.workers.dev/health); existing Page-token secret refreshed, sends disabled, daily cap 200 |
| D1 | `rayan-fm-messenger`, ID `81aaf14b-1e6c-4864-8efc-fb606f84448b`; migration `0001` applied successfully (29 SQL commands) |
| Queues / recovery | Work queue `4cc41bb9f604465e85e8a02a589f8857` has one producer and one consumer; dead-letter queue `dba6fd9ac62940b78b8d187f534da4f3` has no ordinary producer/consumer; batch-one consumer and one-minute Cron deployed |
| Installed secrets | All four Messenger secrets installed as encrypted secret text: independent verify token, shared server-only admin secret, dedicated app secret and Rayan FM Page access token |
| Runtime check | Authenticated internal status HTTP 200; `configured=true`, all readiness flags true, sends disabled, cap 200 and real statistics zero |
| Private provider check | Live check at **2026-12-02 18:59:54 UTC**: `pageVerified=true`, `appSubscribed=true`, `requiredFieldsSubscribed=true` |
| Callback verification | Direct GET challenge HTTP 200 and Meta **Verify & Save** succeeded; saved callback persisted |
| CMS | Service binding and matching admin secret deployed at [admin.rayanfm.net](https://admin.rayanfm.net); current version `26641ecd-2217-4bf0-b4e9-e47988ef9db8` adds a manual provider-connection check and retains Arabic fallback labels for all four topics |
| CMS browser check | Authenticated UI and manual **Check Meta Connection** previously passed; latest server probe verifies all three provider checks. A refreshed UI observation after token replacement is not recorded |
| CMS preservation | Existing six secrets preserved plus the new admin secret (seven total); no Messenger or CMS migration pending; previous CMS deployment `1420bde5-87b2-4ab2-9d32-5c6932f8c524` retained for rollback |
| Dedicated app | **Rayan FM Audience**, ID `1195285190109115`, and its Messenger use case verified in Meta’s dashboard |
| Intended Page | Rayan FM `160133870515753`; a refreshed dedicated-app User token with the four approved permissions obtained only this Page’s token, which was privately installed in the existing Worker secret |
| Meta webhook | Callback registered; exactly `messages` and `messaging_postbacks` subscribed at both app level and intended Rayan FM Page level |
| Real intake check | Tester **START** sent; read-only remote D1 checks still show zero contacts, webhook inbox events and outbox records. Real ingress is not verified |
| Dashboard fixtures | **Send to server** showed Success at 11:44 and 11:46 America/Denver; no HTTP response status was captured because the tail monitor did not start. These toasts do not prove accepted signed POST intake |
| Tester / app state | Accepted app Admin role inspected and apparently matches the active Messenger profile; app remains unpublished. Meta shows **No Recent Errors**, which does not prove an event was attempted or accepted |
| Publication prerequisites | Meta currently requires a **1024 × 1024 app icon**, privacy-policy URL and category. URLs and **News** category were partly entered but not saved; the icon picker was interrupted. No explicit App Review or Business Verification gate was shown |
| Public privacy update | Three-file PR pending website release; the new public text is not yet verified as deployed |
| Browser work | Paused awaiting idle confirmation after Chrome switched to another profile during the icon step |
| Live responder | Manychat routing and sending remain unchanged; the custom sender is still disabled |

The approved **`pages_read_engagement`** grant is now installed alongside **`pages_messaging`**, **`pages_manage_metadata`** and **`pages_show_list`**. An exact-Page token exchange returned the FM Page credential without listing other Pages’ credentials; the existing Worker secret was replaced privately. The subsequent provider probe verified all three checks. These reads establish the configured Page and subscriptions, not real message intake, delivery or public launch. Manychat remains connected and default; its removal is authorized but has not happened. Custom sends remain disabled while the publication prerequisites, privacy release and live tests are completed.

## Components and defaults

| Component | Configuration |
| --- | --- |
| Dedicated Worker | `rayan-fm-messenger-api`; source `server/messenger/worker.mjs` |
| Public callback | `GET` / `POST https://rayan-fm-messenger-api.rayanfm902.workers.dev/webhooks/messenger` |
| Health | `GET /health`; redacted readiness flags, not proof of Meta access |
| Private management API | `/internal/admin/*`, requiring the server-only admin bearer secret; `/connection` performs bounded, read-only Graph checks |
| CMS | Same-origin `/api/admin/messenger/*`; existing Access identity and CSRF protection, then a server-side service binding |
| Dedicated D1 binding | `MESSENGER_DB`; deployed database `rayan-fm-messenger` |
| Work queue | `MESSENGER_QUEUE`; `rayan-fm-messenger-work` |
| Dead-letter queue | `rayan-fm-messenger-dead` |
| Recovery schedule | One Cron expression, every minute; durable D1 work is authoritative |
| Graph API | Pinned `v27.0`; a future upgrade requires code and provider verification |
| App identity | Non-secret `MESSENGER_APP_ID=1195285190109115`; must match the pinned custom app |
| Sending | `MESSENGER_SEND_ENABLED=false`; application daily send limit `200` |

The config contains the provisioned D1 ID. The database, both queues, Worker and private CMS connection already exist; ordinary releases reuse them. The deployed `workers.dev` endpoint is sufficient initially; `api.rayanfm.net` is optional later. Meta currently identifies `v27.0` as the latest Graph API version. [Graph version reference](https://developers.facebook.com/docs/graph-api/changelog/)

## Implemented workflow

The CMS Messenger screen is connected to the deployed service and supports real contact/topic counts, current-window eligibility, templates, fixed Arabic command rules, campaign states and audit events. A manual connection check uses the protected CMS proxy to verify Page identity and required registered-app fields without exposing credentials. The authenticated browser check passed before the token refresh; the latest private server check now verifies Page identity and subscriptions. Configuration remains ready, sending disabled and real statistics zero. An unbound service displays setup readiness and unavailable metrics. Contact deletion requires an explicit UI confirmation and removes linked private webhook, consent and delivery records.

Incoming messages and postbacks pass raw-body HMAC and Page checks, then enter a durable, deduplicated inbox. Unknown free-form message text is discarded at intake. A topic choice asks for agreement; confirmation records a topic-specific consent event and actual interaction time. Users can remove one topic, unsubscribe globally or explicitly re-enter with Arabic/English commands. A STOP is applied at intake before queue processing, and event ordering prevents an older event from overwriting newer preferences.

Campaigns begin as drafts. Recipient preview precedes explicit revision-aware approval; scheduling, pause, resume and cancellation are supported. Audience fanout runs in bounded batches, and every send rechecks consent, window, suppression, campaign state and the application daily cap. Direct replies use `RESPONSE`; proactive campaigns within the ordinary window use `UPDATE`. Statistics marked sent mean **API accepted**, not delivery/read confirmation. Ambiguous sends remain in `review_required` and are never resent automatically; reconcile them with Meta before creating replacement messages.

The existing CMS does not contain a general news/episode editorial publishing workflow. This version uses reviewed campaign drafts rather than treating YouTube catalog refreshes or arbitrary content changes as publication approval. Comment replies, paid marketing, a conversation-history inbox, delivery/read analytics, automatic editorial triggers and additional channels are later features.

Processed/failed inbox controls are scrubbed; their deduplication records expire after seven days, delivery logs after 30 days and old quota buckets after seven days. Contacts, consent evidence and outbox history persist until deletion; choose and document their operational retention before public release. Persisted inbox processing stops after three failed attempts. The sender also limits provider attempts and preserves uncertain results for review.

Deletion retains a seven-day, HMAC-derived suppression marker and erasure time, without the raw PSID, to prevent old webhook retries from rebuilding the erased contact. A later, fresh user interaction can start a new empty contact. This marker is pseudonymous data and belongs in the privacy/retention description. Its HMAC uses the server admin secret; keep that value stable through the retention period or deliberately migrate the markers when rotating it.

## Local development and checks

Use the repository’s Node.js requirement, **Node 24 or later**, and installed dependencies. From the repository root:

```sh
cp deployment/messenger/.dev.vars.example deployment/messenger/.dev.vars
npm run messenger:d1:migrate:local
npm run messenger:worker:dev
```

Keep the copied `.dev.vars` private and ignored. Its non-secret `MESSENGER_APP_ID` must match the pinned app; blank secrets deliberately fail closed. Local fixture tests do not require the station’s Meta credentials:

```sh
npm run test:messenger
npm run test:cms
npm run test:cms:ui
npm run type-check
npm run lint:check
npm run messenger:worker:build
npm run cms:worker:build
curl --fail http://127.0.0.1:8790/health
```

The health route does not establish that the token has messaging access, that Meta accepts the callback, or that public delivery is approved. The authenticated `GET /internal/admin/connection` performs read-only provider checks; the CMS reaches it through `GET /api/admin/messenger/connection`. A failed provider request leaves verification flags false without proving the corresponding configuration absent. The internal API also supports status, contacts, campaigns, templates, rules and audit; contact deletion is an authenticated `DELETE /internal/admin/contacts/:id` operation. Keep the shared admin secret out of browser JavaScript and command-line arguments.

To exercise scheduled recovery locally, start Wrangler with `--test-scheduled` and invoke its local scheduled-test endpoint. Use local D1 and fixture events; do not submit unsigned production events or enable real sends just to test scheduling.

## Current free-plan constraints

These are documented limits, not an account-usage audit. They are shared with other applications in the Cloudflare account.

| Product | Free allowance / design constraint |
| --- | --- |
| Workers | 100,000 requests/day/account; 10 ms CPU per HTTP or Cron invocation; 50 external and 1,000 internal subrequests/invocation; five Cron triggers/account |
| D1 | 5 million rows read/day; 100,000 rows written/day; 5 GB total storage, 500 MB/database, ten databases/account; 50 query calls/invocation and 100 bound parameters/query |
| Queues | 10,000 operations/day; fixed 24-hour retention; normally three operations per successful message under 64 KB: write, read and delete |

Waiting for network I/O is distinct from CPU time. Keep handlers and consumers bounded and profile them against Free’s CPU budget. Queue documentation also describes higher consumer CPU limits while referring to ordinary Worker limits; do not assume a Free consumer receives a paid-level CPU allowance. This config uses batch size one and concurrency one. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/), [D1 pricing](https://developers.cloudflare.com/d1/platform/pricing/), [D1 limits](https://developers.cloudflare.com/d1/platform/limits/), [Queue pricing](https://developers.cloudflare.com/queues/platform/pricing/), [Queue limits](https://developers.cloudflare.com/queues/platform/limits/)

D1 counts rows scanned, not only rows returned. Use indexed due-work/contact lookups and bounded pages; quota exhaustion causes failures rather than free unlimited processing. Queues retries and larger payload chunks consume additional operations. A normal interaction uses an inbox job and an outbound reply job: about **six Queue operations**, before retries or extra replies. Thus 200 ordinary one-reply interactions use about 1,200 operations; 200 outbound campaign jobs alone use about 600. Both exclude other applications and recovery duplicates, and neither is an audience-size entitlement.

The repository now declares four Cron expressions: Contact, YouTube, CMS and Messenger. Check the actual account total before adding another trigger; other deployed services may also consume the five-trigger allowance. Existing Contact and YouTube queue usage also shares the daily Queue allowance.

D1 stores inbox/outbox state and schedules longer than Queue retention. Queue messages contain compact job references such as `{ "type": "inbox", "id": "…" }` or `{ "type": "outbox", "id": "…" }`; expired or failed queue notifications can be recovered from D1. Queues delivers at least once, so consumers need job leases and deduplication. An uncertain Graph request outcome after a timeout must not be blindly resent: provider acceptance and local recording are not one atomic transaction. [Delivery guarantees](https://developers.cloudflare.com/queues/reference/delivery-guarantees/), [batching and retries](https://developers.cloudflare.com/queues/configuration/batching-retries/)

## Separate Meta app and credentials

The **Rayan FM Audience** app **`1195285190109115`** and its Messenger use case are verified in Meta’s dashboard. The user authorized connecting the intended Rayan FM Page **`160133870515753`** and private Cloudflare storage of its generated Page token and app secret; both are now installed. Keep the existing analytics app and its read-only token separate. A managed-Page chooser can list other available Pages; that list alone does not establish a token or webhook subscription for them. [App settings/name requirements](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/basic-settings/)

All four are installed as Worker secrets; preserve them during ordinary releases:

| Secret | Purpose |
| --- | --- |
| `MESSENGER_PAGE_ACCESS_TOKEN` | Page token issued for this dedicated app and the required Page messaging tasks |
| `MESSENGER_APP_SECRET` | HMAC verification of Meta’s raw webhook body |
| `MESSENGER_VERIFY_TOKEN` | Independent random value used for callback verification |
| `MESSENGER_ADMIN_SECRET` | New high-entropy secret of at least 32 characters, shared only with the CMS server proxy |

The dedicated app’s refreshed User token was granted `pages_messaging`, `pages_manage_metadata`, `pages_show_list` and the newly approved `pages_read_engagement`. The exact FM Page token derived from it is installed, and the live Page/subscription checks pass. Other dependencies remain specific to the implemented endpoint and actual dashboard grant chain; do not add them from an unrelated example. Comment-reading/moderation grants are a separately scoped feature. [Messenger overview](https://developers.facebook.com/docs/messenger-platform/overview/), [permission reference](https://developers.facebook.com/docs/permissions/)

Start with app-role testers. Meta documents an own-Page exception to App Review, so App Review is not a universal requirement for this service. Follow the actual app/use-case requirements; owner tests still do not prove public readiness. At this checkpoint the Publish screen shows icon, privacy URL and category prerequisites, with no explicit App Review or Business Verification gate shown. [Messenger overview](https://developers.facebook.com/docs/messenger-platform/overview/), [webhook access requirements](https://developers.facebook.com/docs/messenger-platform/webhooks/)

Register the public callback only after it is deployed and reachable. `GET` checks the verify token and returns `hub.challenge`; `POST` verifies `X-Hub-Signature-256` against the exact received bytes before accepting JSON. Subscribe the app and Page to `messages` and `messaging_postbacks`; add delivery/read/handover subscriptions only for implemented consumers. Acknowledge valid events only after durable acceptance and within Meta’s five-second deadline. Deduplicate redeliveries and use event timestamps for ordering. Do not put this public webhook behind the CMS’s interactive Cloudflare Access login. [Meta webhook contract](https://developers.facebook.com/docs/messenger-platform/webhooks/)

### Diagnose tester intake before cutover

The accepted Admin role and active Messenger profile appear to match in the inspected UI. Standard-access owner tests and public approval remain separate; this app is unpublished. Meta’s recent-errors view currently shows no errors. Correlate a fresh test with the matching Worker response before changing routing. A `messenger_signature_invalid` response means HMAC failed; `messenger_page_mismatch` means the Page identity guard rejected the event. A generic dashboard fixture with Page ID `0` is expected to fail that guard and is not a real Rayan FM intake test.

The CMS manual check requests only `me?fields=id`, then checks `160133870515753/subscribed_apps`; it can also attempt the subscription read independently after a Page-stage HTTP 400/code 100. The earlier `pages_read_engagement` rejection is resolved by the approved grant and exact-Page token refresh. At **18:59:54 UTC on December 2, 2026**, Page identity, expected app subscription and required fields all verified. Keep real signed-event intake and outbound delivery as separate tests. [Page reference](https://developers.facebook.com/docs/graph-api/reference/page/), [Page subscribed-apps reference](https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/), [Meta’s exact-Page token exchange](https://www.postman.com/meta/facebook/http-request/23987686-3140b0f8-248a-4107-87ae-f321759ac3c7)

Conversation ownership is a separate gate: non-owner notifications can arrive as `standby`, which this Worker deliberately ignores. Do not reply to standby events or change the Page’s global default just to diagnose reception. A supported handoff of only the tester conversation by its current owner can avoid a public responder cutover. An isolated test Page requires a separately configured test instance because this Worker hard-pins the production Page ID. [Meta conversation routing](https://developers.facebook.com/documentation/business-messaging/messenger-platform/conversation-routing)

## Configure the Page’s Get Started payload

The Worker recognizes the exact postback **`GET_STARTED`**. Changing routing alone does not replace a Manychat-specific Get Started payload or menu. The following are live Page-profile changes: perform them only during the planned cutover, after preserving the existing Manychat profile/routing for rollback.

In Meta’s **Graph API Explorer**, select the dedicated custom app, API **v27.0** and that app’s **Page access token** with `pages_messaging`. Use Explorer’s private token control; do not put tokens in shell arguments, saved request URLs, screenshots or this repository. First read **`GET me?fields=id`** and verify Page `160133870515753`. Then read:

```text
GET me/messenger_profile?fields=get_started,greeting,persistent_menu,ice_breakers
```

Save only the returned profile-property values in a private rollback record. Also preserve the Manychat-side profile settings; do not assume a new app’s response alone captures every existing provider setting. Inspect any existing icebreaker/menu payloads that the custom Worker does not recognize.

Set **`POST me/messenger_profile`** with this JSON body. `get_started` is required for this service’s first-time entry; the Arabic greeting and three-item persistent menu are the proposed custom profile:

```json
{
  "get_started": { "payload": "GET_STARTED" },
  "greeting": [
    {
      "locale": "default",
      "text": "أهلاً بكم في ريان FM 90.2 💙 هذه محادثة آلية. اضغطوا «بدء الاستخدام» لاختيار المحتوى الذي يهمكم."
    }
  ],
  "persistent_menu": [
    {
      "locale": "default",
      "composer_input_disabled": false,
      "call_to_actions": [
        {
          "type": "postback",
          "title": "اشتراك واختيار الفئات",
          "payload": "RAYAN:START:v1"
        },
        {
          "type": "web_url",
          "title": "زيارة الموقع",
          "url": "https://rayanfm.net/"
        },
        {
          "type": "postback",
          "title": "إلغاء الاشتراك",
          "payload": "RAYAN:UNSUBSCRIBE:v1"
        }
      ]
    }
  ]
}
```

Explorer should return `result: "success"`; repeat the GET and compare the saved values. Keep `composer_input_disabled` false so typed START/STOP and Arabic commands remain available. The greeting is the pre-conversation screen, separate from the Worker’s welcome message/CMS template. Ensure the app and Page subscribe to `messaging_postbacks`, then test Get Started from an authorized first-time tester in native Messenger or its supported web client. Development/Standard Access visibility is restricted to app-role testers, and Meta documents that Get Started is unsupported in Facebook’s mobile in-app browser. Do not erase an existing conversation just to manufacture a fresh test. [Profile API](https://developers.facebook.com/docs/messenger-platform/reference/messenger-profile-api/), [welcome-screen requirements](https://developers.facebook.com/docs/messenger-platform/reference/messenger-profile-api/get-started-button/), [Meta’s profile configuration sample](https://github.com/fbsamples/original-coast-clothing/blob/main/services/profile.js)

For rollback, restore the saved property values through the appropriate provider/token and recheck them with GET. Only fields included in a POST are overwritten. If a property was originally absent, the Profile API supports deleting that specific property with a `fields` array; do not delete unrelated profile settings. Respect the documented limit of ten Profile API calls per ten minutes per Page.

## Messaging policy and user data

Incoming user messages and Get Started/postback interactions can establish an ordinary conversation window. This service conservatively uses 24 hours from supported, verified user interactions; delivery receipts, read receipts and the Page’s own echoes do not extend it. Current Meta documentation also describes a possible seven-day standard window after the first user message following a click-to-message ad; that exception is not assumed here. A stored contact, follower, topic preference or scheduled campaign is not sufficient to send. Recheck current topic consent, global opt-out, window and campaign state immediately before each outbound attempt. [Send API policy](https://developers.facebook.com/docs/messenger-platform/send-messages/)

Private replies to comments are a separate future feature: one reply within seven days, followed by a normal conversation only after the person responds. Do not import all commenters as campaign subscribers. [Private-reply limitations](https://developers.facebook.com/documentation/business-messaging/messenger-platform/discovery/private-replies)

Paid Marketing Messages requires a separate eligible product, consent and permissions. The current permission reference identifies `marketing_messages_messenger` with advertising/messaging dependencies. Do not enable it, reuse legacy recurring-notification tokens, assume Syrian eligibility or promise free out-of-window news campaigns. [Paid permission](https://developers.facebook.com/docs/permissions/), [legacy deprecation notice](https://developers.facebook.com/docs/messenger-platform/marketing-messages/)

Before public release, verify that the live privacy policy describes this service’s Messenger identifiers, preferences, necessary records, retention and deletion process. A three-file public privacy update is in a pending PR and awaits website release; its new text is not yet verified as deployed. Configure a real **User Data Deletion Instructions URL** in Meta; this MVP does not implement Meta’s signed-request deletion callback. The callback’s app-scoped user ID must not be mistaken for a Messenger PSID. Verify a request’s identity, cancel that contact’s jobs and use the authenticated contact-delete operation according to the documented deletion process. [Meta deletion requirements](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback/)

## Releases and remaining provider setup

The station’s one-time D1/Queue provisioning, `0001` remote migration, disabled Worker deployment and CMS service binding are already complete. **Do not rerun resource-creation commands or replace the configured D1 ID for an ordinary release.** Reuse the existing resources and preserve the installed secrets.

For subsequent code releases, review pending migrations and deploy with sending still disabled:

```sh
npm run messenger:d1:pending
npm run messenger:d1:migrate:remote
npm run messenger:worker:deploy
```

Confirm the pending-migration script’s target before applying changes. The `0001` migration is already applied. All four secrets are installed. Keep existing values private and stable; do not rotate them as a release step. For an intentional provider credential replacement only, use private prompts:

```sh
npx wrangler secret put MESSENGER_PAGE_ACCESS_TOKEN --config deployment/messenger/wrangler.jsonc
npx wrangler secret put MESSENGER_APP_SECRET --config deployment/messenger/wrangler.jsonc
```

Keep sends disabled during real-event diagnosis, permission checks and initial observation. Callback registration is complete. The CMS already has this service binding and the matching server-only admin secret:

```json
{
  "binding": "MESSENGER_SERVICE",
  "service": "rayan-fm-messenger-api"
}
```

The CMS proxy, not the browser, supplies the bearer secret. Existing CMS Access/CSRF checks continue to protect `/api/admin/messenger/*`. The protected Messenger screen and real empty-state/readiness display passed a deployed browser check; repeat it after a CMS release. No CMS database migration is required for this connection.

## Cutover from Manychat and rollback

1. Preserve the live Manychat Welcome, system keywords, Page profile/Get Started configuration, routing and responder settings. Record safe configuration, not credentials or private chats.
2. Test the dedicated app with an isolated test Page or authorized app-role testers. With sends off it must not reply to the station’s real audience. Existing Manychat tags/fields are not automatically migrated; collect fresh confirmed preferences unless a verified consent migration is implemented.
3. Check Page subscriptions and conversation ownership. At cutover, choose the custom app as the intended routing receiver and configure its applicable takeover permissions. Stop overlapping Manychat triggers before allowing the new responder to send; otherwise Manychat can regain control or produce competing replies. Ignore standby events for outbound automation. [Conversation routing](https://developers.facebook.com/docs/messenger-platform/conversation-routing/)
4. Enable sending only after the callback, actual permissions, Page identity, ownership, user data instructions, daily cap and tester paths pass. Review pending work and cancel test campaigns/jobs that should not be released when sending starts. Test all four confirmations, cancellation, typed Arabic/English opt-out, explicit re-entry, replayed events, expired windows, cancelled campaigns and delivery failure handling. An API-accepted message is distinct from a confirmed delivery/read event.
5. To roll back, disable custom sends first and cancel/pause pending custom work. Restore the saved Manychat routing and trigger settings, then test a single responder. Do not delete D1 or disconnect the analytics app as part of rollback. Retain only the evidence needed to reconcile work and honor deletion requests.

No account plan change was made. The dedicated app, refreshed private Page credential, callback and app/Page subscriptions are configured, and the live provider check verifies all three flags. The user has authorized completing the public service and removing all Manychat from Meta; neither the public launch nor removal is complete. The app remains unpublished, required Basic settings are unsaved, and the public privacy PR awaits website release. Browser work is paused awaiting idle confirmation. Manychat remains connected/default and custom sending remains disabled; real signed-event intake, outbound delivery and a tested production cutover remain unfinished.
