# Previous Manychat pilot and custom Messenger transition

Updated December 2, 2026. **Manychat is removed from Meta and custom public replies are active.** The Published **Rayan FM Audience** app is the Page default. The [Cloudflare service](MESSENGER_CLOUDFLARE.md) passed real intake, welcome, news confirmation/removal, Arabic opt-out/re-entry and English STOP tests. Explicit public activation removed only the private recipient secret; `configured=true`, `sendEnabled=true`, `testMode=false` were verified. Long-lived credential, profile and privacy release are verified. Public activation is complete. Coverage limits are fresh-account Get Started, a direct non-app-role test and repeating START/STOP after filter removal. This document preserves the previous Manychat pilot’s evidence.

The [JSON reference](../deployment/messenger/manychat-flow.json) is human-readable, not a Manychat import or executable integration. Its `activation` section records the prior pilot and current custom-service checkpoint; the broader Manychat menu/flow sections are an expanded design, not a deployment inventory.

## Recorded Manychat configuration before removal

| Item | Verified state |
| --- | --- |
| Workspace | [Rayan FM 90.2 in Manychat](https://app.manychat.com/fb160133870515753/dashboard) |
| Page | **160133870515753**, [Rayan FM 90.2](https://www.facebook.com/RayanFMRadio) |
| Welcome | [Welcome Message](https://app.manychat.com/fb160133870515753/automation/welcome/edit?channel=facebook) published and saved |
| Get Started | Enabled; blue/right switch and green card without Disabled badge; accessibility Value 1 and saved state persisted after reload/reopen |
| Menu | Five quick replies: four topics and global unsubscribe; real website button to `https://rayanfm.net` |
| Native opt-in | Published Arabic message → Welcome; fixed **START** retained |
| Arabic opt-in | Exact **Message is**: **اشتراك**, **الاشتراك**, **اشترك**; enabled |
| Native opt-out | Published Arabic acknowledgement and explicit **الاشتراك مجددًا** button; fixed **STOP** retained |
| Arabic opt-out | Exact **Message is**: **إلغاء الاشتراك**, **الغاء الاشتراك**, **توقف**, **إلغاء**, **الغاء**; enabled |
| Default Reply | **Service Stopped**; unmatched-message fallback not deployed |
| Current routing/access | Default is **Rayan FM Audience**; Manychat is recorded Removed in Meta and all three of its old conversation controls are off |
| Keyboard input | Enabled |
| Plan | Free, displayed limit **25 contacts**. Earlier usage was **1/25**; it is not a final/current count |
| Current authorized transition | Page read grant/token refresh, app publication, custom default routing and Manychat removal complete |
| Custom live checkpoint | Source/runtime sends enabled, test mode off; 11 accepted private replies, one earlier terminal provider rejection, review-required 0. Final pre-activation state: contact 1, subscribed/eligible/topics 0; campaigns empty |
| Public activation | Explicit **Activate public replies now** approval received; private recipient secret removed and public mode verified after propagation. No Meta required actions shown |
| Verification limits | Fresh-account Get Started, direct non-app-role user testing and same-tester START/STOP after filter removal were not performed; activation itself is complete |

The station’s [Facebook reporting connection](FACEBOOK_CMS.md) remains separate and active. Manychat hosted the pilot described below; the repository-owned service is now the default and accepts eligible public replies under its messaging-window and consent controls.

## Recorded Manychat preferences and unsubscribe

The tested Manychat pilot used a literal Arabic prompt with **أوافق** and **رجوع** for each topic. Agreement added its tag, set native Messenger opt-in and stored actual time/context. Back returned to Welcome without adding a tag; multiple confirmed tags were retained.

| Topic | Tag |
| --- | --- |
| الأخبار العاجلة | `breaking_news` |
| البرامج والحلقات | `episodes` |
| البث المباشر | `live` |
| النشرة الأسبوعية | `weekly` |

The three deployed fields are `rayan_preference_confirmed_at` (Date & Time), `rayan_preference_context` (Text) and `rayan_opted_out_at` (Date & Time). Dates use actual action time. Context is `notice=rayan-messenger-preferences-2026-12-02;source=messenger_preferences;topic=<id>`. These retain latest values, not a complete per-topic consent history.

Welcome unsubscribe clears four tags and records opt-out time, sends the Arabic acknowledgement, then ends with **Finalize unsubscribe → Set Messenger Opt-Out**. Native opt-out also clears topics and records time. Re-entry is explicit: a subscribe command, or **الاشتراك مجددًا → Set Opt-In → Successfully Subscribed → Welcome Message**. **STOP** does not automatically restart Welcome.

Topic preferences and native opt-in do not grant paid marketing permission or extend Meta’s ordinary messaging window.

## Executed Manychat validation before removal

Tests used the actual station Page. No tester name, PSID, chat body or private preview reference is retained.

| Test | Observed result |
| --- | --- |
| Real Welcome delivery | Arabic welcome, website button, four topic quick replies and unsubscribe delivered |
| Four topic confirmations | All four tags present together after refresh; actual confirmation time and notice/source/topic context stored |
| News **رجوع** | Menu returned without adding a topic |
| **START**, then news confirmation | Arabic opt-in and published Welcome; `breaking_news` and fresh metadata stored |
| **STOP** | Native Arabic rich acknowledgement and resubscribe button; no tags, **Unsubscribed**, updated opt-out time |
| **اشتراك**, then programs confirmation | Arabic opt-in and Welcome; `episodes` and fresh metadata stored |
| **إلغاء الاشتراك** | Welcome-style acknowledgement, no tags and **Unsubscribed**. Exact native route not assumed; same-text quick-reply recognition may have handled it |
| **توقف** | Verified native Arabic rich acknowledgement and resubscribe button |
| Explicit **الاشتراك مجددًا** | Arabic Successfully Subscribed followed by published Welcome |
| Final **STOP** | No tags, **Unsubscribed**, opt-out time updated **December 2, 2026, 10:11 America/Denver** |
| Get Started setting | Enabled/saved state persisted after reload/reopen |

A fresh-account, first-time **Get Started** end-to-end test was **not performed**. Its enabled configuration is verified; real Welcome preview and published native command tests passed. The in-Manychat widget passed message/navigation paths but does not execute Actions; storage evidence above comes from real Messenger tests.

## Legacy Manychat operating notes

Keep acknowledgement **before** terminal native opt-out. Earlier reverse ordering cleared state but suppressed acknowledgement; the corrected Welcome chain passed a real retest.

Inspect the actual toggle card, badge and switch position. An accessibility action label was misleading; enlarged visual evidence showed Disabled. The same checkbox was then enabled successfully, and reload confirmed persistence.

These notes preserve the former Manychat setup; current operations use the [custom runbook](MESSENGER_CLOUDFLARE.md). Local blueprint edits do not reconnect Manychat or alter the live service. Historical platform references: [welcome setup](https://help.manychat.com/en/articles/17742066-welcome-message-in-manychat), [keywords](https://help.manychat.com/en/articles/17742064-how-to-use-keywords-trigger-in-manychat), [routing](https://help.manychat.com/en/articles/17742227-conversation-routing-for-facebook-messenger).

## Expanded design — not deployed

The JSON’s broader menus/flows are future design. The pilot does **not** implement `rayan_messenger_opted_out`, `rayan_pending_topic`, individual category removal, an edit-preferences menu or a running Default Reply. It uses four topic tags, native subscription status and the three fields above. Meta Business Suite’s instant reply was not modified.

The former Manychat pilot did not configure comment automation, content notifications, broadcasts, delayed queues, Marketing Campaigns, Utility Message Templates, a CMS integration or Instagram/WhatsApp/Telegram distribution. The separate Cloudflare service is now active for eligible public replies, as described below. A future comment pilot must use supported **Comment Reply** behavior and explicit Messenger interactions; comments alone do not subscribe users. [Comment guidance](https://help.manychat.com/en/articles/17742196-facebook-comments-trigger).

Marketing Campaigns and Utility Message Templates showed **Upgrade required**. No upgrade, payment, budget, paid consent or campaign was configured. Future sends require actual account/country eligibility, supported opt-in, approved budget/campaign and send-time checks. Ordinary automated sends stay within the permitted 24-hour window. Do not use human-agent allowances for automated updates or deprecated recurring notifications. [Messaging windows](https://help.manychat.com/en/articles/17742014-understanding-messaging-windows), [marketing setup](https://help.manychat.com/en/articles/17742225-marketing-messages-on-messenger), [Meta legacy notice](https://developers.facebook.com/docs/messenger-platform/marketing-messages/).

The [custom Cloudflare service](MESSENGER_CLOUDFLARE.md) implements durable consent/audit records, queue deduplication, campaign approval and signed webhooks. Its app is Published/default, Manychat is revoked and provider checks pass. Native intake and 11 accepted replies verified the core paths before filter removal, including news confirmation/removal, Arabic opt-out/re-entry and English STOP after the long-lived credential refresh. The debugger verified the exact app/Page Valid with Expires Never; profile GET verified GET_STARTED, three menu actions and keyboard input enabled, without verifying greeting. Public privacy release passed in both languages. Explicit public activation removed only the private recipient secret; test mode is off and four core secrets remain. Public release `7f7c9dc1-a6ba-4db3-a38a-9205892aae9d` is at 100%, with successful health/readiness checks and all 53 Messenger tests passing again. Remaining test coverage limits are in the custom runbook. Meta’s own-Page exception does not impose a universal App Review gate; Analytics remains separate. [Messenger overview](https://developers.facebook.com/docs/messenger-platform/overview/), [Meta webhooks](https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks).

Expanded Manychat controls were not deployed by the former pilot. The custom service has its own fixture tests and live validation record; the old pilot’s results do not establish custom behavior. Comment-entry consent, automated publishing, paid delivery and other channels remain separately scoped future work.
