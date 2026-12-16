# Rayan FM website monetization

## Ownership and setup

Obtain written station permission and use the genuine, eligible publisher's legal name, payment profile, country and tax information. Read Google's [availability list](https://support.google.com/adsense/answer/13402307) and [country restrictions](https://support.google.com/adsense/answer/6167308); do not use a different country or an individual account to bypass restrictions. Verify eligibility for the station and its ownership before proceeding.

1. Sign in to [AdSense](https://adsense.google.com/) or register. Go to Account → Settings → Account information and copy the publisher ID (pub- followed by 16 digits).
2. Add rayanfm.net under Sites. In GitHub, open Settings → Secrets and variables → Actions → Variables, or the github-pages environment variables, The station publisher ID pub-9184248472994317 is already configured. Set VITE_ADSENSE_PUBLISHER_ID only if the authorized publisher changes. Keep VITE_ADSENSE_ENABLED false. The deployment generates dist/ads.txt with the authorized Google seller record and inserts a google-adsense-account meta tag into the site's built HTML. It does not request advertising yet.
3. After deployment, check https://rayanfm.net/ads.txt and View Source on the homepage. Compare the seller record and meta tag with the values provided by your account; verify the site and request approval. Only proceed when Sites shows Ready.
4. In Ads, disable Auto ads, including anchors, vignette and other overlay formats. Create a responsive display ad unit named Rayan FM News Article and obtain its data-ad-slot value.
5. Under Privacy & messaging, configure and publish Google's certified CMP for applicable regions, including European regulations messages with consent, refusal, manage options and revocation. Configure other regional privacy messages and ad settings as applicable. Review GA/GTM's separate consent settings: existing analytics is not governed by this ad placement gate. Confirm no ads are injected via GTM. [Google CMP requirements](https://support.google.com/adsense/answer/13554116), [revocation](https://support.google.com/adsense/answer/10959060).
6. Editorial staff review the full original article and available translations for Google publisher policies, advertising restrictions, copyright and sufficient original content. Exclude sensitive events, violence, graphic imagery and unreviewed or materially changed articles. Use the exact reviewed news slugs as a comma-separated allowlist. Review before later edits and remove any affected slug until re-reviewed.
7. Set the remaining Actions variables only after approval, provider consent setup and editorial review:

| Variable | Value |
| --- | --- |
| VITE_ADSENSE_NEWS_SLOT_ID | Actual 10-digit ad slot |
| VITE_ADSENSE_CMP_READY | true after publication and verification |
| VITE_ADSENSE_APPROVED_ARTICLES | Comma-separated reviewed slugs |
| VITE_ADSENSE_ENABLED | true after all steps above |

Run the existing Deploy Rayan FM workflow. No secret API key or new backend is required. The code renders one responsive manual ad after an approved news article body and before article navigation. Other pages, the fixed radio player, admin, recruitment forms, localhost and prerendered HTML do not render/request ad slots. Do not enable Auto ads: the AdSense script can remain loaded during SPA navigation. No click tracking or automatic ad refreshing is added.

## Validate before public activation

- Check the privacy policy in Arabic and English, and the CMP consent/reject/change behavior in applicable regions, including on SPA navigation. Check on an actual approved production deployment without clicking ads. If CMP is not working, turn VITE_ADSENSE_ENABLED back to false, redeploy, and disable the ad unit in AdSense.
- Confirm live radio playback and controls remain available when moving to and away from a reviewed article. Check desktop/mobile, both directions, ad blockers, no-fill and limited consent. Check that no overlays or ads appear on other routes.
- Monitor the AdSense policy center and ads.txt status. Never click your own ads, solicit clicks, use paid-to-click traffic or test real ad clicks.

## Existing growth measurement

Keep existing GTM/GA and Search Console. Confirm the existing GA property records SPA page views, article views, languages and countries, playback events, engagement and returning users in GA DebugView and reports. Validate listening-duration measurement separately; GA engagement is not equivalent to listening duration. Use AdSense reporting for impressions and earnings; optionally link AdSense to GA from the dashboards if supported. Do not send personal information or ad-click events to analytics. Check the existing sitemap and dynamic news sitemap in Search Console.

Revenue planning: monthly page views / 1,000 × estimated page RPM; figures are illustrative and not guaranteed. Configure payment information, tax information and account verification directly with Google. Develop separately negotiated sponsorship packages (website placements, programs, interviews), disclose commercial relationships, and keep sponsorship apart from editorial decisions. The existing affiliate footer remains unchanged.

Official links: [site management](https://support.google.com/adsense/answer/12131223), [ads.txt](https://support.google.com/adsense/answer/12171244), [privacy disclosures](https://support.google.com/publisherpolicies/answer/10437794), [publisher policies](https://support.google.com/adsense/answer/10502938).
