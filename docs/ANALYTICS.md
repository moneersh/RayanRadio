# Google Analytics and Tag Manager

The shared HTML template loads `GTM-K5H322X8` once per public page outside local loopback origins. Localhost and IPv4/IPv6 loopback development or preview pages do not insert the production container or queue its initialization event. This also prevents its automatic YouTube listener from creating an extra player while a local iframe is still loading. The custom GitHub Pages fallback also includes this container. The station's Analytics destinations are `G-69MK5NGS6G`, `G-YMHJ4Z1JGB`, and `G-BYEVHE4ZSG`. Keep destination configuration in Google Tag Manager so site code does not send duplicate page views.

Page views, browser-history navigation, standard scrolls, outbound clicks, downloads, forms, and supported embedded video events are configured through the Google tag. Review the published container and destination settings when changing measurement; their behavior is separate from the site's custom scroll event.

On November 26, 2026, a read-only check of the publicly served container confirmed resource version `4`, the three destinations above, and enabled history page views, outbound clicks, scroll, downloads, form interactions, and video events. The HTML snippet matches Google's [current container installation instructions](https://support.google.com/tagmanager/answer/14847097). This confirms the published configuration, not successful browser delivery or the private property's current report totals. The site intentionally does not send a second manual `page_view` during Vue navigation.

## Content scrolling

The website scrolls inside `[data-page-scroll]`, rather than the browser window. Production builds also send `rayan_content_scroll` when 90% of that content becomes visible after scrolling, once per page view, including visits through Back/Forward. Its parameters are `percent_scrolled`, `page_location`, `page_title`, and `language`; this custom event's URLs omit query strings and fragments. It does not include inquiry-form field values. The event uses the existing Google tag and its connected destinations. Development builds disable this additional measurement.

Use this custom event to measure content engagement independently of Google's window-based `scroll` event. Its implementation is in `src/services/analytics/analytics.ts`, with the page lifecycle integration in `src/app/App.vue` and tests in `tests/unit/Analytics.spec.ts` and `tests/unit/AppAnalytics.spec.ts`.

## Official channel visits

Production builds send a separate `rayan_channel_click` event when a visitor follows a link to the station's official Facebook, YouTube, Instagram, Google Profile, X, TikTok, or WhatsApp channel profile. It uses the shared `SOCIAL_CHANNELS` registry in `src/seo/site.ts`, so structured metadata and channel measurement use the same profile identities. The delegated listener also works for links added after client-side navigation.

Parameters are `channel` (the registry ID), `link_url` (the registry's canonical public profile URL), `page_location`, `page_title`, and `language`. Source-page query strings and fragments are removed. Destination query strings, message text, form values, private WhatsApp conversations, unrelated accounts, and arbitrary YouTube video URLs are not copied into this custom event. Google's existing enhanced `click` event remains separate; do not sum the two event types as if they were distinct visits.

Check `rayan_channel_click` and its parameters in Analytics Realtime or DebugView after deployment. For a per-channel custom report, an Analytics Editor can create the event-scoped custom dimension **Channel**, using event parameter `channel`; [Google's custom-dimension instructions](https://support.google.com/analytics/answer/14239696) describe the required role and reporting availability. This does not connect Analytics to a social platform's private insights API. The CMS's native YouTube, Facebook, and Instagram reports use their own connections.

## Content sharing

Rayan Smart Share sends `rayan_content_share` when a visitor chooses a direct social platform, copies a link, copies a headline and link, copies full content, or completes a system share. Its parameters are `content_type` (`news`, `team`, `program`, `episode`, `video`, `live`, or `page`), `content_id`, `share_method` (`facebook`, `whatsapp`, `telegram`, `x`, `linkedin`, `email`, `copy_link`, `copy_headline`, `copy_content`, or `native`), `page_location`, `page_title`, and `language`. Page query strings and fragments are removed. Copy text and share messages are not transmitted to Analytics.

The Web Share API does not tell the page which application the visitor selected. Native shares are therefore recorded as `native` and must not be treated as a specific social platform. News pages use the same event name from the fixed nonced client when a Google tag or `dataLayer` is available; the Google Tag Manager container is still loaded only by the main website template. The Vue implementation is in `src/features/sharing/composables/useSmartShare.ts` and `src/services/analytics/analytics.ts`; the server-rendered news integration is in `src/features/sharing/services/news-share.ts` and `server/cms/publishing-public.mjs`.

## Radio playback performance

The Vue radio player and the server-rendered News radio island forward technical diagnostics through the existing Google tag. No additional analytics service or destination is configured.

| Event | Measurements |
| --- | --- |
| `radio_play` | `startup_ms` from a playback request to confirmed playback, when available |
| `radio_buffering` | A buffering episode, with known reason and connectivity |
| `radio_playback_failure` | A native playback failure, with an allowlisted reason code |
| `radio_autoplay_blocked` | A browser rejection requiring a new Play action |
| `radio_reconnect` | A scheduled retry, with `recovery_attempts` and `retry_delay_ms` |
| `radio_recovery_success` | A completed recovery, with `recovery_attempts` and `recovery_ms` |
| `radio_recovery_exhausted` | The automatic retry budget was exhausted, with attempt count and elapsed time |

Events retain the existing page path, page title and language fields and may add `browser_family` (`chrome`, `edge`, `firefox`, `safari`, `samsung`, or `other`). They exclude source-page queries/fragments, raw user agents, stream URLs, song titles, artist names and arbitrary diagnostic values. Timing/count fields are finite, nonnegative and bounded; errors use known codes rather than browser error messages. Private recruitment paths remain excluded.

Use buffering episodes per listening start and failure counts to compare equivalent browser/network windows. `radio_reconnect` counts scheduling, including a pending retry accelerated by connectivity; it is not a unique listening session or the denominator for recovery success. For completed recoveries, compare successes with successes plus exhausted recoveries; pauses, canceled sessions and unavailable analytics can leave incomplete observations. The previous release measured selected event counts but did not send startup durations, buffering or general playback failures. Establish a comparable preview/device baseline before claiming an improvement. Confirm actual receipt in Realtime/DebugView after release; building these events does not establish delivery.

## Verification and privacy

In Tag Assistant, `gtm.init`, `gtm.dom`, `gtm.load`, consent initialization, and `set` messages do not each require an Analytics hit. The reported "Hits delayed" means collection waited for destination configuration; inspect the resulting hits and Analytics Realtime before treating it as an error. See Google's [trigger lifecycle](https://support.google.com/tagmanager/answer/7679319) and [Google tag API reference](https://developers.google.com/tag-platform/gtagjs/reference).

After deployment, scroll a page's content past 90% in Tag Assistant and verify one `rayan_content_scroll` hit per connected destination. Reload or navigate to another page to start a new view. Check the current published tag settings before drawing conclusions about automatic events or user-provided-data features.

For page measurement, test a full page load, a Vue route change, the language switch, and Back/Forward. Compare `page_location`, `page_title`, and referrer on each `page_view` in DebugView, following [Google's SPA verification guidance](https://developers.google.com/analytics/devguides/collection/ga4/single-page-applications). A configured history listener alone does not establish that events are arriving in the intended property. Ad blockers, consent settings, network failures, and reporting delays can affect delivery and visibility.

The YouTube accept/hide controls apply to YouTube content; they do not switch Analytics on or off. Keep the Arabic and English Privacy Policy and Terms and Conditions consistent with the actual measurement, browser controls, and providers in use. The site currently has no separate Analytics preferences panel.
