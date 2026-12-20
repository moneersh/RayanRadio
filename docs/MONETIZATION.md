# Rayan FM website monetization

Google AdSense and Google Funding Choices (AdSense → Privacy & messaging) are the selected advertising and consent services for rayanfm.net. The publisher ID remains `ca-pub-9184248472994317`.

| Service | Purpose |
| --- | --- |
| Google AdSense | Responsive manual advertisements and revenue reporting |
| Google Funding Choices | Applicable advertising consent and privacy messages |

## Placement and playback rules

Advertisements are limited to eligible, editorially reviewed news articles with original content. The prepared placement is one responsive AdSense unit after the article body and before article navigation. Home, Live Radio, Programs, Contact, Radio, news listings, and all other pages have no advertising placements. The global player and website footer contain no advertisements; functional stream-provider credits remain available.

Keep Auto ads disabled in AdSense, including anchors, vignettes, and overlays. The manual unit's `data-ad-format="auto"` selects a responsive format; it does not activate Auto ads. Do not inject advertising through Tag Manager. Live audio, playback controls, reconnection, and interruption recovery must remain independent of advertising and consent availability.

Manual advertisement requests remain blocked until the consent service provides a valid, ready decision for the applicable framework. Unavailable or unresolved consent does not authorize a request. The Arabic and English footer provides an advertising privacy settings control so visitors can revisit the available Google privacy choices. [Google Privacy & messaging](https://support.google.com/adsense/answer/10924669), [consent revocation](https://support.google.com/adsense/answer/10959060).

When `VITE_ADSENSE_CMP_READY=true`, eligible production public pages can initialize Google's privacy messages through the AdSense tag with advertisement requests paused. An eligible article and a valid consent decision are still required before a manual advertisement request. Excluded routes keep advertisement requests paused. Initial visits to the privacy policy, recruitment forms, admin, or localhost do not load Google advertising or consent tags. When the consent service is disabled or unavailable, the footer explains that its settings are unavailable; it does not report that a privacy choice was changed.

The custom footer control reopens Google's European consent flow where applicable. Applicable US opt-outs use Google's own **Do not sell or share my personal information** link when Google provides it; the website does not replace that AdSense control with a custom US dialog. If the custom footer flow is unavailable, it provides localized privacy information and directs visitors to Google's opt-out control where available.

When an updated US privacy signal is detected, new advertisement requests stay blocked for the current document until a new document obtains a fresh decision. The website does not reload itself to apply an advertising change, protecting uninterrupted radio playback.

## Recorded status — 20 December 2026

| Task | Status and evidence |
| --- | --- |
| AdSense account | Existing account and publisher verified in the live dashboard |
| Website registration | rayanfm.net is submitted; the live dashboard shows **Getting ready** |
| Publisher and ads.txt | `public/ads.txt` matches the publisher; the live dashboard shows **Authorized**, updated 16 December 2026 |
| Manual responsive article placement | Prepared in the website code; activation remains disabled by default |
| Responsive ad unit | **Rayan FM News Article** created as a responsive Display unit; actual slot ID **2603461968** verified in the dashboard |
| Auto ads and Auto optimize | Both **OFF**, verified in the live dashboard |
| Google Funding Choices — Europe | **Rayan FM European privacy choices** verified **Published**, enabled, and assigned to **rayanfm.net**, with **English (en)**; the prepared message has Consent / Do not consent / Manage options, refusal in all message regions, text branding, and optimization off |
| Google Funding Choices — US | **Rayan FM US privacy choices** verified **Published**, enabled, and assigned to **rayanfm.net**, with **English (en-US)** |
| Advertising consent mode | Enabled and saved in European regulations settings; analytics consent mode left unchanged |
| Privacy policy | Arabic and English advertising disclosures updated; review against the final dashboard configuration before activation |
| Original articles | Ongoing editorial priority; review each article and available translation before adding its slug |
| Final AdSense approval | Not yet confirmed |
| Impression and revenue monitoring | Pending activation; use AdSense reporting after advertisements begin serving |

The AdSense account, site, unit, and message statuses above were observed in the live dashboard on 20 December 2026. The final message check showed **1 active** European message and **1 active** US message; each regional list confirmed the name, language, site assignment, **Published** status, and enabled publication switch. Publication does not establish that production consent collection has been tested. **Getting ready** does not establish final site approval, and creating an ad unit or publishing a consent message does not activate website advertising or establish revenue. Maintain the seller record and the `google-adsense-account` verification meta tag during approval. [Google ads.txt guidance](https://support.google.com/adsense/answer/12171244).

## Dashboard activation checklist

1. In the existing [AdSense account](https://adsense.google.com/), wait for rayanfm.net to receive final approval. Its verified status is currently **Getting ready**. Record approval before enabling advertising.
2. Keep Auto ads and Auto optimize off. Use the created responsive Display unit **Rayan FM News Article**, slot `2603461968`, for the manual news-article placement.
3. Both regional messages are now published in Privacy & messaging. The European message was prepared with `https://rayanfm.net/en/privacy-policy/` and station name **Rayan FM 90.2**. Before website advertising activation, verify the selected ad partners, refusal, privacy-management and opt-out choices, consent mode values, and both published messages on the actual production site. [European messages](https://support.google.com/adsense/answer/10960768), [US state messages](https://support.google.com/adsense/answer/10960771), [Google CMP requirements](https://support.google.com/adsense/answer/13554116).
4. Verify message languages in the dashboard. Website privacy text and footer controls support Arabic and English. Google's current European message language list does not include Arabic, and US state messages support English and Spanish variants. Use an English fallback where needed; do not promise that every Google consent message will appear in Arabic. Review the actual dashboard options before publication. [Supported message languages](https://support.google.com/adsense/answer/10924669#supported-languages).
5. Review the full original article and available translation, then add only approved article slugs to the allowlist. Remove materially changed or no-longer-eligible articles until reviewed again.
6. Keep advertising disabled while configuring the publisher and slot variables. Set the readiness and activation flags below only after their respective checks are complete, then deploy using the existing website workflow.

| Variable | Value |
| --- | --- |
| VITE_ADSENSE_PUBLISHER_ID | `ca-pub-9184248472994317` |
| VITE_ADSENSE_NEWS_SLOT_ID | `2603461968` |
| VITE_ADSENSE_CMP_READY | `true` after Google messages are published and verified |
| VITE_ADSENSE_APPROVED_ARTICLES | Comma-separated reviewed article slugs |
| VITE_ADSENSE_ENABLED | `true` only after the activation checks pass |

The readiness flag records completed dashboard work; runtime consent still controls individual advertisement requests. Keep `VITE_ADSENSE_ENABLED=false` while approval, the slot, or consent verification remains outstanding.

## Production verification and monitoring

Check consent acceptance, refusal, opt-out, and later changes in applicable regions, both site languages, and a fresh browser session. Verify that unresolved or unavailable consent blocks manual ad requests, and that leaving an eligible article does not request another advertisement. Google's published-message testing parameters can help verify message appearance; use the supported parameters for the message type being tested. [Google message testing](https://support.google.com/adsense/answer/10924669#test-your-messages).

Confirm the responsive placement and no-fill behavior on desktop and mobile without clicking advertisements. Check that Home, Live Radio, Programs, Contact, Radio, news listings, and the global footer remain free of advertisements, and that navigation, consent changes, ad blockers, and ad failures do not pause or reload live audio. If verification fails, disable advertising and redeploy before continuing activation.

Use AdSense reports for impressions and earnings, and review its Policy center and ads.txt status. Revenue monitoring starts when approved advertisements actually serve; no revenue is assumed from account creation or site submission. Existing GA/GTM measurement and Search Console remain separate from the article advertising gate and need their own settings review. Do not add ad-click tracking or automatic advertisement refreshes.
