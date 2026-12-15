# Google Analytics and Tag Manager

The shared HTML template loads `GTM-K5H322X8` once per page. The custom GitHub Pages fallback also includes this container. The station's Analytics destinations are `G-69MK5NGS6G`, `G-YMHJ4Z1JGB`, and `G-BYEVHE4ZSG`. Keep destination configuration in Google Tag Manager so site code does not send duplicate page views.

Page views, browser-history navigation, standard scrolls, outbound clicks, downloads, forms, and supported embedded video events are configured through the Google tag. Review the published container and destination settings when changing measurement; their behavior is separate from the site's custom scroll event.

On November 26, 2026, a read-only check of the publicly served container confirmed resource version `4`, the three destinations above, and enabled history page views, outbound clicks, scroll, downloads, form interactions, and video events. The HTML snippet matches Google's [current container installation instructions](https://support.google.com/tagmanager/answer/14847097). This confirms the published configuration, not successful browser delivery or the private property's current report totals. The site intentionally does not send a second manual `page_view` during Vue navigation.

## Content scrolling

The website scrolls inside `[data-page-scroll]`, rather than the browser window. Production builds also send `rayan_content_scroll` when 90% of that content becomes visible after scrolling, once per page view, including visits through Back/Forward. Its parameters are `percent_scrolled`, `page_location`, `page_title`, and `language`; this custom event's URLs omit query strings and fragments. It does not include inquiry-form field values. The event uses the existing Google tag and its connected destinations. Development builds disable this additional measurement.

Use this custom event to measure content engagement independently of Google's window-based `scroll` event. Its implementation is in `src/utils/analytics.ts`, with the page lifecycle integration in `src/App.vue` and tests in `tests/unit/Analytics.spec.ts` and `tests/unit/AppAnalytics.spec.ts`.

## Official channel visits

Production builds send a separate `rayan_channel_click` event when a visitor follows a link to the station's official Facebook, YouTube, Instagram, Google Profile, X, TikTok, or WhatsApp channel profile. It uses the shared `SOCIAL_CHANNELS` registry in `src/seo/site.ts`, so structured metadata and channel measurement use the same profile identities. The delegated listener also works for links added after client-side navigation.

Parameters are `channel` (the registry ID), `link_url` (the registry's canonical public profile URL), `page_location`, `page_title`, and `language`. Source-page query strings and fragments are removed. Destination query strings, message text, form values, private WhatsApp conversations, unrelated accounts, and arbitrary YouTube video URLs are not copied into this custom event. Google's existing enhanced `click` event remains separate; do not sum the two event types as if they were distinct visits.

Check `rayan_channel_click` and its parameters in Analytics Realtime or DebugView after deployment. For a per-channel custom report, an Analytics Editor can create the event-scoped custom dimension **Channel**, using event parameter `channel`; [Google's custom-dimension instructions](https://support.google.com/analytics/answer/14239696) describe the required role and reporting availability. This does not connect Analytics to a social platform's private insights API. The CMS's native YouTube, Facebook, and Instagram reports use their own connections.

## Content sharing

Rayan Smart Share sends `rayan_content_share` when a visitor chooses a direct social platform, copies a link, copies a headline and link, copies full content, or completes a system share. Its parameters are `content_type` (`news`, `team`, `program`, `episode`, `video`, `live`, or `page`), `content_id`, `share_method` (`facebook`, `whatsapp`, `telegram`, `x`, `linkedin`, `email`, `copy_link`, `copy_headline`, `copy_content`, or `native`), `page_location`, `page_title`, and `language`. Page query strings and fragments are removed. Copy text and share messages are not transmitted to Analytics.

The Web Share API does not tell the page which application the visitor selected. Native shares are therefore recorded as `native` and must not be treated as a specific social platform. News pages use the same event name from the fixed nonced client when a Google tag or `dataLayer` is available; the Google Tag Manager container is still loaded only by the main website template. The Vue implementation is in `src/composables/useSmartShare.ts` and `src/utils/analytics.ts`; the server-rendered news integration is in `src/components/sharing/news-share.ts` and `server/cms/publishing-public.mjs`.

## Verification and privacy

In Tag Assistant, `gtm.init`, `gtm.dom`, `gtm.load`, consent initialization, and `set` messages do not each require an Analytics hit. The reported "Hits delayed" means collection waited for destination configuration; inspect the resulting hits and Analytics Realtime before treating it as an error. See Google's [trigger lifecycle](https://support.google.com/tagmanager/answer/7679319) and [Google tag API reference](https://developers.google.com/tag-platform/gtagjs/reference).

After deployment, scroll a page's content past 90% in Tag Assistant and verify one `rayan_content_scroll` hit per connected destination. Reload or navigate to another page to start a new view. Check the current published tag settings before drawing conclusions about automatic events or user-provided-data features.

For page measurement, test a full page load, a Vue route change, the language switch, and Back/Forward. Compare `page_location`, `page_title`, and referrer on each `page_view` in DebugView, following [Google's SPA verification guidance](https://developers.google.com/analytics/devguides/collection/ga4/single-page-applications). A configured history listener alone does not establish that events are arriving in the intended property. Ad blockers, consent settings, network failures, and reporting delays can affect delivery and visibility.

The YouTube accept/hide controls apply to YouTube content; they do not switch Analytics on or off. Keep the Arabic and English Privacy Policy and Terms and Conditions consistent with the actual measurement, browser controls, and providers in use. The site currently has no separate Analytics preferences panel.
