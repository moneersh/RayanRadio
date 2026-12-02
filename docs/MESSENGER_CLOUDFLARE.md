# Custom Messenger service on Cloudflare

Updated December 2, 2026. The repository-owned Messenger service is **active for public replies**. The user explicitly approved **Activate public replies now**; only the private recipient secret was removed, and a later read-only check confirmed `configured=true`, `sendEnabled=true`, `testMode=false`. The app is Published/default and Manychat is removed from Meta. Live core tests passed intake, welcome, topic confirmation/removal, opt-out and re-entry. Replies remain limited to **ordinary, user-initiated conversations within 24 hours**, with consent and unsubscribe controls. Paid marketing, comment automation and other channels remain outside this service.

The user authorized the Page read permission, completion of the custom public service and removal of all Manychat connections from Meta. The permission/token refresh, publication, default routing and Meta removal are complete. The [Manychat pilot record](MESSENGER_SETUP.md) now documents the previous responder. The existing analytics integration remains active and separate.

Repository verification covers signed intake through the durable queue, Arabic consent, CMS campaign approval, send-time suppression and deletion, using real SQLite-backed persistence and simulated Meta responses. All **506 tests** pass: 53 Messenger, 217 CMS backend and 236 CMS UI, together with type checks, lint and both Worker builds; the 53 Messenger tests passed again after activation. Live provider checks pass. Live validation recorded **11 API-accepted replies**, one earlier explicit `meta_-1` rejection left terminally failed, and **zero review-required outcomes**. Welcomes, seven quick replies, news confirmation/removal, Arabic opt-out/re-entry and English STOP passed before filter removal. Final recorded state is one unsubscribed contact, no topics/eligible audience and no campaigns. START/STOP was not repeated after filter removal; fresh-account Get Started and a direct non-app-role test were also not performed. These are coverage limits, not unfinished activation steps.

## Deployment checkpoint

The authorized Cloudflare stage is complete in account `935ae780b38a3e9c6483c67a47bd08da`; no paid plan change was made.

| Item | Verified deployment state |
| --- | --- |
| Worker | [rayan-fm-messenger-api.rayanfm902.workers.dev](https://rayan-fm-messenger-api.rayanfm902.workers.dev/health); public version `7f7c9dc1-a6ba-4db3-a38a-9205892aae9d`, 100% at **2026-12-02 19:58:26 UTC**; sends enabled, test mode off, cap 200 |
| D1 | `rayan-fm-messenger`, ID `81aaf14b-1e6c-4864-8efc-fb606f84448b`; migration `0001` applied successfully (29 SQL commands) |
| Queues / recovery | Work queue `4cc41bb9f604465e85e8a02a589f8857` has one producer and one consumer; dead-letter queue `dba6fd9ac62940b78b8d187f534da4f3` has no ordinary producer/consumer; batch-one consumer and one-minute Cron deployed |
| Installed secrets | Secret metadata confirms only the four original encrypted Messenger secrets remain. `MESSENGER_TEST_RECIPIENTS` was removed under explicit public-activation approval; no recipient values are stored in Git |
| Runtime check | Final **2026-12-02 20:02:28 UTC** check: `configured=true`, `sendEnabled=true`, `testMode=false`, cap 200; contact 1, subscribed/eligible/topics 0, accepted 11, review-required 0; campaigns empty |
| Provider check | Final HTTP 200 at **20:02:28 UTC**: Page identity, expected app subscription and required fields all verified |
| Callback verification | Direct GET challenge HTTP 200 and Meta **Verify & Save** succeeded; saved callback persisted |
| CMS | Service binding and matching admin secret deployed at [admin.rayanfm.net](https://admin.rayanfm.net); current version `26641ecd-2217-4bf0-b4e9-e47988ef9db8` adds a manual provider-connection check and retains Arabic fallback labels for all four topics |
| CMS browser check | Authenticated UI and manual **Check Meta Connection** previously passed; latest server probe verifies all three provider checks. A refreshed UI observation after token replacement is not recorded |
| CMS preservation | Existing six secrets preserved plus the new admin secret (seven total); no Messenger or CMS migration pending; previous CMS deployment `1420bde5-87b2-4ab2-9d32-5c6932f8c524` retained for rollback |
| Dedicated app | **Rayan FM Audience**, ID `1195285190109115`, and its Messenger use case verified in Meta’s dashboard |
| Intended Page | Rayan FM `160133870515753`; a refreshed dedicated-app User token with the four approved permissions obtained only this Page’s token, which was privately installed in the existing Worker secret |
| Meta webhook | Callback registered; exactly `messages` and `messaging_postbacks` subscribed at both app level and intended Rayan FM Page level |
| Real intake | After the tester thread was marked **Done** in Meta Inbox, a fresh personal **START** produced a real D1 contact and eligibility record. Signed native intake is verified |
| Live delivery | **11 accepted**, one earlier explicit `meta_-1` rejection remains terminally failed, **0 review-required**. Arabic/English confirmations were visible; the earlier rejection was not replayed |
| Consent state | News confirmation stored one topic; individual removal and Arabic global opt-out acknowledgements passed. Opt-out cleared all topics/subscription/eligibility; explicit Arabic re-entry welcomed back. English STOP at **12:53 America/Denver**, after credential refresh, visibly acknowledged and left unsubscribed |
| Page profile | POST succeeded and GET verified **GET_STARTED**, three persistent-menu actions and `composer_input_disabled:false`; greeting was not returned and is not verified |
| App publication | User published **Rayan FM Audience**; dashboard shows **Published** and **No required actions** |
| Routing | Page default is **Rayan FM Audience**; all three custom-app conversation view/takeover controls are on |
| Manychat removal | Facebook Business Integrations Active lists only Audience and Analytics; Removed explicitly records Manychat on December 2. Its historical routing partner row remains but all three view/takeover switches are off; Business Portfolio Connected Apps is empty |
| Public privacy / Basic settings | Three-file privacy PR, release run and live English/Arabic pages verified. Meta Basic saved Privacy, Terms and deletion-instructions URLs plus category **News**; app remains Published |
| Browser work | User confirmed Ready; Meta Inbox and Messenger are being left untouched while private validation continues |
| Public rollout | Initial automatic review block superseded by explicit **Activate public replies now** approval. Only the private allowlist secret was removed; public reply mode verified after propagation |
| Token lifetime | Official User-token extension → exact-FM Page exchange; credential release `e246621c` (version prefix) at **19:48 UTC**. Debugger verified dedicated app/Page, **Valid True**, **Expires Never**; this remains revocable |
| Public runtime | Post-activation health HTTP 200 with sends true and all readiness flags true; work queue has one producer and one consumer |

The approved **`pages_read_engagement`** grant is installed alongside **`pages_messaging`**, **`pages_manage_metadata`** and **`pages_show_list`**. The long-lived User-token flow and exact-Page exchange returned only the FM Page credential, which was installed privately. Provider checks, real intake, visible replies and opt-out pass. Publication, profile and privacy release are verified. Public reply mode is now enabled under explicit approval, with the normal window, consent, suppression and daily-cap controls still enforced.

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
| Sending | Source/deployment `MESSENGER_SEND_ENABLED=true`; private recipient secret absent, `testMode=false`; application daily limit `200` |

The config contains the provisioned D1 ID. The database, both queues, Worker and private CMS connection already exist; ordinary releases reuse them. The deployed `workers.dev` endpoint is sufficient initially; `api.rayanfm.net` is optional later. Meta currently identifies `v27.0` as the latest Graph API version. [Graph version reference](https://developers.facebook.com/docs/graph-api/changelog/)

## Implemented workflow

The CMS Messenger screen is connected to the deployed service and supports real contact/topic counts, current-window eligibility, templates, fixed Arabic command rules, campaign states and audit events. A manual connection check verifies Page identity and subscriptions through the protected proxy. Configuration/provider checks pass and public reply mode is enabled. Live testing created a news preference, then verified removal and final unsubscribe; no topic or eligible audience remained at activation. Contact deletion requires an explicit UI confirmation and removes linked private webhook, consent and delivery records.

Incoming messages and postbacks pass raw-body HMAC and Page checks, then enter a durable, deduplicated inbox. Unknown free-form message text is discarded at intake. A topic choice asks for agreement; confirmation records a topic-specific consent event and actual interaction time. Users can remove one topic, unsubscribe globally or explicitly re-enter with Arabic/English commands. A STOP is applied at intake before queue processing, and event ordering prevents an older event from overwriting newer preferences.

Campaigns begin as drafts. Recipient preview precedes explicit revision-aware approval; scheduling, pause, resume and cancellation are supported. Audience fanout runs in bounded batches, and every send rechecks consent, window, suppression, campaign state and the application daily cap. Direct replies use `RESPONSE`; proactive campaigns within the ordinary window use `UPDATE`. Statistics marked sent mean **API accepted**, not delivery/read confirmation. Ambiguous sends remain in `review_required` and are never resent automatically; reconcile them with Meta before creating replacement messages.

The existing CMS does not contain a general news/episode editorial publishing workflow. This version uses reviewed campaign drafts rather than treating YouTube catalog refreshes or arbitrary content changes as publication approval. Comment replies, paid marketing, a conversation-history inbox, delivery/read analytics, automatic editorial triggers and additional channels are later features.

Processed/failed inbox controls are scrubbed; their deduplication records expire after seven days, delivery logs after 30 days and old quota buckets after seven days. Contacts, consent evidence and outbox history persist until deletion. Persisted inbox processing stops after three failed attempts. The sender also limits provider attempts and preserves uncertain results for review.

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

Meta documents an own-Page exception to App Review, so App Review is not a universal requirement for this service. This app is Published with **No required actions**; credential, profile and privacy checks pass and public reply mode is enabled. Fresh-account Get Started and a direct non-app-role user test remain coverage limitations. [Messenger overview](https://developers.facebook.com/docs/messenger-platform/overview/), [webhook access requirements](https://developers.facebook.com/docs/messenger-platform/webhooks/)

The installed long-lived Page credential was derived after Meta’s official User-token extension and verified privately in the debugger for the exact app/Page: **Valid True**, **Expires Never**. This indicates no scheduled token expiration, not immunity from revocation or future access changes. Keep credentials private and repeat validity/expiry inspection when reconnecting. [Token lifetime](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived), [token debugger fields](https://developers.facebook.com/docs/graph-api/reference/debug_token/)

Register the public callback only after it is deployed and reachable. `GET` checks the verify token and returns `hub.challenge`; `POST` verifies `X-Hub-Signature-256` against the exact received bytes before accepting JSON. Subscribe the app and Page to `messages` and `messaging_postbacks`; add delivery/read/handover subscriptions only for implemented consumers. Acknowledge valid events only after durable acceptance and within Meta’s five-second deadline. Deduplicate redeliveries and use event timestamps for ordering. Do not put this public webhook behind the CMS’s interactive Cloudflare Access login. [Meta webhook contract](https://developers.facebook.com/docs/messenger-platform/webhooks/)

### Diagnose tester intake before cutover

Real native intake is now verified. For the tested existing thread, marking it **Done** in Meta Inbox and then sending a fresh personal **START** was followed by the first real D1 contact and eligibility record. This is the observed handover sequence, not a requirement established for every conversation. The app is Published and custom default routing is verified. Earlier dashboard probes returned `messenger_page_mismatch`; those failed probes did not establish a signature failure or prove that a particular native message was rejected. Keep correlating actual user interactions with accepted records.

The CMS manual check requests only `me?fields=id`, then checks `160133870515753/subscribed_apps`; it can also attempt the subscription read independently after a Page-stage HTTP 400/code 100. The earlier read-permission rejection is resolved. After the long-lived credential refresh, Page identity, expected app subscription and required fields again passed at **19:52 UTC on December 2, 2026**. Real signed intake and visible replies have separate live evidence. [Page reference](https://developers.facebook.com/docs/graph-api/reference/page/), [Page subscribed-apps reference](https://developers.facebook.com/docs/graph-api/reference/page/subscribed_apps/), [Meta’s exact-Page token exchange](https://www.postman.com/meta/facebook/http-request/23987686-3140b0f8-248a-4107-87ae-f321759ac3c7)

Conversation ownership remains a separate gate: non-owner notifications can arrive as `standby`, which this Worker deliberately ignores. Do not send automated replies to standby events. If an existing thread is not reaching the custom default receiver, inspect its Meta Inbox/handover state as well as subscriptions. The private test succeeded after the Inbox Done step described above. An isolated test Page requires a separately configured test instance because this Worker hard-pins the production Page ID. [Meta conversation routing](https://developers.facebook.com/documentation/business-messaging/messenger-platform/conversation-routing)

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

The public Messenger privacy/deletion update passed its three-file PR, release run and live English/Arabic checks. Meta Basic saved the Privacy, Terms and **User Data Deletion Instructions URL**, along with category News. This service uses deletion instructions, not Meta’s signed-request deletion callback. An app-scoped user ID must not be mistaken for a Messenger PSID: verify a request’s identity, cancel that contact’s work and use the authenticated contact-delete operation. [Meta deletion requirements](https://developers.facebook.com/docs/development/create-an-app/app-dashboard/data-deletion-callback/)

## Releases and remaining provider setup

The station’s one-time D1/Queue provisioning, `0001` remote migration, Worker deployment and CMS service binding are complete. **Do not rerun resource-creation commands or replace the configured D1 ID for an ordinary release.** Reuse the existing resources and preserve the installed secrets.

For subsequent code releases, review pending migrations and preserve the intended sending mode. Current source enables public replies and has no private recipient filter:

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

For a new credential or routing investigation, disable sends or deliberately install a strict private test allowlist. Changes to that mode must be intentional; ordinary releases preserve the current public setting. Callback registration is complete. The CMS already has this service binding and the matching server-only admin secret:

```json
{
  "binding": "MESSENGER_SERVICE",
  "service": "rayan-fm-messenger-api"
}
```

The CMS proxy, not the browser, supplies the bearer secret. Existing CMS Access/CSRF checks continue to protect `/api/admin/messenger/*`. The protected Messenger screen and real empty-state/readiness display passed a deployed browser check; repeat it after a CMS release. No CMS database migration is required for this connection.

## Private validation and public rollout

1. Preserve the current custom routing/profile configuration and verified Manychat revocation. The historical partner row is not an active permission grant: all its conversation controls are off and Business Integrations records it as Removed.
2. Private validation used a server-only `MESSENGER_TEST_RECIPIENTS` value derived from fresh custom intake. That secret was removed only after explicit public-activation approval. For future isolated testing, malformed nonempty values fail closed and other recipients are skipped; never store a recipient identifier in source, commands, logs or this runbook.
3. Private core-path validation is complete: signed intake, visible welcomes, news confirmation/removal, Arabic global opt-out/re-entry and final English STOP. The recorded outcome is 11 accepted replies, one earlier terminal provider rejection and no ambiguous review work. Existing Manychat tags are not automatically imported; collect fresh confirmed preferences.
4. Token lifetime, Page profile and public privacy release are verified. Public-recipient activation was explicitly approved and verified with test mode off after propagation. The same tester’s START/STOP was not repeated after filter removal; earlier live tests, the unrestricted-path fixture tests and post-activation runtime checks provide the recorded evidence. Fresh-account Get Started and a direct non-app-role user test remain additional coverage limitations.
5. For operational rollback, disable custom sends and pause/cancel pending work, then use Meta Inbox for manual handling. Do not automatically reconnect revoked Manychat, delete D1 or disconnect Analytics. If a previous responder is deliberately restored later, recheck its access, routing and competing replies.

No paid plan change was made. The app is Published/default, Manychat is removed, and live core tests pass. Long-lived credential, Page profile and public privacy release are verified. Public replies are activated with test mode off and the ordinary eligibility controls intact. The remaining testing limits are fresh-account Get Started, a direct non-app-role user, and repeating the same tester’s START/STOP after filter removal.
