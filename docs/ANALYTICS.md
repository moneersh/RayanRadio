# Google Analytics and Tag Manager

The shared HTML template loads `GTM-K5H322X8` once per page. The custom GitHub Pages fallback also includes this container. The station's Analytics destinations are `G-69MK5NGS6G`, `G-YMHJ4Z1JGB`, and `G-BYEVHE4ZSG`. Keep destination configuration in Google Tag Manager so site code does not send duplicate page views.

Page views, browser-history navigation, standard scrolls, outbound clicks, downloads, forms, and supported embedded video events are configured through the Google tag. Review the published container and destination settings when changing measurement; their behavior is separate from the site's custom scroll event.

## Content scrolling

The website scrolls inside `[data-page-scroll]`, rather than the browser window. Production builds also send `rayan_content_scroll` when 90% of that content becomes visible after scrolling, once per page view, including visits through Back/Forward. Its parameters are `percent_scrolled`, `page_location`, `page_title`, and `language`; this custom event's URLs omit query strings and fragments. It does not include inquiry-form field values. The event uses the existing Google tag and its connected destinations. Development builds disable this additional measurement.

Use this custom event to measure content engagement independently of Google's window-based `scroll` event. Its implementation is in `src/utils/analytics.ts`, with the page lifecycle integration in `src/App.vue` and tests in `tests/unit/Analytics.spec.ts` and `tests/unit/AppAnalytics.spec.ts`.

## Verification and privacy

In Tag Assistant, `gtm.init`, `gtm.dom`, `gtm.load`, consent initialization, and `set` messages do not each require an Analytics hit. The reported "Hits delayed" means collection waited for destination configuration; inspect the resulting hits and Analytics Realtime before treating it as an error. See Google's [trigger lifecycle](https://support.google.com/tagmanager/answer/7679319) and [Google tag API reference](https://developers.google.com/tag-platform/gtagjs/reference).

After deployment, scroll a page's content past 90% in Tag Assistant and verify one `rayan_content_scroll` hit per connected destination. Reload or navigate to another page to start a new view. Check the current published tag settings before drawing conclusions about automatic events or user-provided-data features.

The YouTube accept/hide controls apply to YouTube content; they do not switch Analytics on or off. Keep the Arabic and English Privacy Policy and Terms and Conditions consistent with the actual measurement, browser controls, and providers in use. The site currently has no separate Analytics preferences panel.
