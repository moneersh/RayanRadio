# Rayan FM Messenger — live pilot runbook

Updated December 2, 2026. The **free Manychat pilot remains live**: Arabic welcome, four topic confirmations, global unsubscribe and native Arabic/English subscribe commands. The separate [custom Cloudflare service](MESSENGER_CLOUDFLARE.md) and CMS connection are deployed. Its newly approved Page read permission and exact-Page token refresh are complete; the live provider check verifies Page identity, expected app subscription and required fields. The user has authorized completing the custom public service and removing all Manychat from Meta, but publication, live delivery tests, cutover and removal are not yet complete. Custom sending remains disabled; Manychat is still connected/default. Paid marketing and comment automation remain outside this service.

The [JSON reference](../deployment/messenger/manychat-flow.json) is human-readable, not a Manychat import or executable integration. Its `activation` section records the live pilot; the broader menu/flow sections are an expanded design, not a deployment inventory.

## Live configuration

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
| Routing/access | Default routing **Manychat**, saved and reread; no social/link overrides. All three access/control switches were already stored on |
| Keyboard input | Enabled |
| Plan | Free, displayed limit **25 contacts**. Earlier usage was **1/25**; it is not a final/current count |
| Current authorized transition | Additional Page read grant, custom public-service completion and all Manychat removal from Meta approved; read grant/token refresh complete, removal still pending |
| Custom publication blockers | App unpublished; 1024 × 1024 icon, privacy URL and category required. Partly entered URLs/News category are unsaved; privacy PR awaits website release; browser work paused awaiting idle confirmation |

The station’s [Facebook reporting connection](FACEBOOK_CMS.md) is separate. Manychat hosts this live pilot. The new repository-owned Messenger runtime and CMS management code have not replaced it in production.

## Preferences and unsubscribe

Each topic has a literal Arabic prompt with **أوافق** and **رجوع**. Agree adds its tag, sets native Messenger opt-in and stores actual action time/context. Back returns to Welcome without adding a tag. Multiple confirmed tags are retained.

| Topic | Tag |
| --- | --- |
| الأخبار العاجلة | `breaking_news` |
| البرامج والحلقات | `episodes` |
| البث المباشر | `live` |
| النشرة الأسبوعية | `weekly` |

The three deployed fields are `rayan_preference_confirmed_at` (Date & Time), `rayan_preference_context` (Text) and `rayan_opted_out_at` (Date & Time). Dates use actual action time. Context is `notice=rayan-messenger-preferences-2026-12-02;source=messenger_preferences;topic=<id>`. These retain latest values, not a complete per-topic consent history.

Welcome unsubscribe clears four tags and records opt-out time, sends the Arabic acknowledgement, then ends with **Finalize unsubscribe → Set Messenger Opt-Out**. Native opt-out also clears topics and records time. Re-entry is explicit: a subscribe command, or **الاشتراك مجددًا → Set Opt-In → Successfully Subscribed → Welcome Message**. **STOP** does not automatically restart Welcome.

Topic preferences and native opt-in do not grant paid marketing permission or extend Meta’s ordinary messaging window.

## Executed validation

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

## Operating notes

Keep acknowledgement **before** terminal native opt-out. Earlier reverse ordering cleared state but suppressed acknowledgement; the corrected Welcome chain passed a real retest.

Inspect the actual toggle card, badge and switch position. An accessibility action label was misleading; enlarged visual evidence showed Disabled. The same checkbox was then enabled successfully, and reload confirmed persistence.

Manychat hosts the live automation; local file edits do not modify it. Preview future changes, verify real stored actions where relevant, publish the intended version, then reread its saved trigger state. [Welcome setup](https://help.manychat.com/en/articles/17742066-welcome-message-in-manychat), [keywords](https://help.manychat.com/en/articles/17742064-how-to-use-keywords-trigger-in-manychat), [routing](https://help.manychat.com/en/articles/17742227-conversation-routing-for-facebook-messenger).

## Expanded design — not deployed

The JSON’s broader menus/flows are future design. The pilot does **not** implement `rayan_messenger_opted_out`, `rayan_pending_topic`, individual category removal, an edit-preferences menu or a running Default Reply. It uses four topic tags, native subscription status and the three fields above. Meta Business Suite’s instant reply was not modified.

For the Manychat pilot, comment automation, content notifications, broadcasts, delayed queues, Marketing Campaigns, Utility Message Templates, a custom CMS integration and Instagram/WhatsApp/Telegram distribution remain unconfigured. The separate Cloudflare CMS API is deployed with sending disabled, as described below. A future comment pilot must use supported **Comment Reply** behavior and explicit Messenger interactions; comments alone do not subscribe users. [Comment guidance](https://help.manychat.com/en/articles/17742196-facebook-comments-trigger).

Marketing Campaigns and Utility Message Templates showed **Upgrade required**. No upgrade, payment, budget, paid consent or campaign was configured. Future sends require actual account/country eligibility, supported opt-in, approved budget/campaign and send-time checks. Ordinary automated sends stay within the permitted 24-hour window. Do not use human-agent allowances for automated updates or deprecated recurring notifications. [Messaging windows](https://help.manychat.com/en/articles/17742014-understanding-messaging-windows), [marketing setup](https://help.manychat.com/en/articles/17742225-marketing-messages-on-messenger), [Meta legacy notice](https://developers.facebook.com/docs/messenger-platform/marketing-messages/).

The [custom Cloudflare service](MESSENGER_CLOUDFLARE.md) implements durable consent/audit records, queue deduplication, campaign approval and signed webhooks. Its Cloudflare resources and CMS connection are deployed; the dedicated app, refreshed private Page token, callback and exactly `messages` / `messaging_postbacks` app/Page subscriptions are configured. The live check at **2026-12-02 18:59:54 UTC** verifies all three provider flags; internal status remains configured, sends off and all statistics zero. A real tester START has not yet produced verified custom intake, and outbound delivery is unverified. Meta publication prerequisites, the pending public privacy release and tested responder cutover remain unfinished; Manychat removal is authorized but has not happened. Meta’s own-Page App Review exception applies according to the actual app/use case, so App Review is not asserted as a universal prerequisite. The existing analytics token remains separate. [Messenger overview](https://developers.facebook.com/docs/messenger-platform/overview/), [Meta webhooks](https://developers.facebook.com/documentation/business-messaging/messenger-platform/webhooks).

Future validation is separate from the completed pilot: category removal/control-tag rules, fallback suppression, comment-entry consent, queued-send cancellation, send-time eligibility, duplicate publication events, unavailable paid delivery and channel-specific consent. Those cases have **not** passed merely because the free pilot is live.
