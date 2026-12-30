# Owner checklist: Meta and Google verification

Start with the [owner quick start](OWNER_QUICK_START.md) for everyday reports. This checklist prepares the owner and technical maintainer for provider review. It does not record a current approval: authenticated Meta and Google dashboards were unavailable during this document review. Record the exact status, application name, and date when the owner checks each account.

## Keep these checks separate

| Check | Open | What to confirm |
| --- | --- | --- |
| Meta app permissions | [Rayan FM Analytics app](https://developers.facebook.com/apps/4512653662283659/) — app **4512653662283659** | Requested permissions, their access level, and any App Review decision. |
| Meta business verification | [Meta Business Suite](https://business.facebook.com/) — portfolio **rayanfm.90.2**, **1990638468124733** | Business verification and the app's connection to this portfolio. |
| Google Contact app review | [Google Auth Platform](https://console.cloud.google.com/auth/overview?project=rayan-fm-contact) — project **rayan-fm-contact** | Branding, Audience, Data Access, and Verification Center results for the existing Contact app. |
| Google Analytics reporting | [Google Analytics](https://analytics.google.com/analytics/web/) — property **565274094** | The station's reporting reader has Viewer access and Website reports load for HomePage. |
| Website ownership and indexing | [Search Console](https://search.google.com/search-console/) — **rayanfm.net** | Ownership verification, followed separately by sitemap processing and individual URL indexing. |

Publishing an app, granting access to one account, loading a report, and receiving provider approval are separate events. Meta's payout verification is another process handled by its authorized financial administrator.

## Meta: decide whether review is required

**Provider requirement:** Meta distinguishes apps used only by people with an app role from apps used by others. Its documentation provides an app-role-only exception; broader use can require App Review. Advanced permission access can also require a verified business. Confirm the actual audience and requirements displayed for this app before starting a submission. A Google Newsroom role is separate from a Meta app role. [App Review](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review), [Business Verification](https://developers.facebook.com/documentation/development/release/business-verification).

**Owner actions if review is requested:**

1. Check that app **4512653662283659** is linked to the intended portfolio and Page **Rayan FM 90.2**, **160133870515753**. Review the selected Facebook profile and the registered callback with the maintainer using [Facebook CMS setup](FACEBOOK_CMS.md).
2. Explain each reporting permission: Page discovery, reading Page information, Page insights, and the additional video-insights grant where requested. Request only features used by the implementation.
3. Prepare an English screen recording showing consent and each requested permission being used. Meta requires reviewer access, a demonstration for every requested permission, a compliant 1024×1024 app icon, and a successful API call within 30 days for each permission requesting Advanced Access. Arrange an approved review/test path with the maintainer while preserving the production owner restriction and keeping the owner's login private. [Meta submission requirements](https://developers.facebook.com/documentation/resp-plat-initiatives/individual-processes/app-review/submission-guide).
4. If Business Verification is required, a business administrator completes it in Meta's business settings. Prepare the legal business identity and supporting records that Meta's current screen requests. [Meta's business verification guide](https://developers.facebook.com/documentation/development/release/business-verification) links its document requirements.

**Our preparation recommendation:** keep the current business registration/licence and proof of the registered address or phone available privately; use only document types accepted by the owner's actual verification screen. Capture the app's permission status and the portfolio's verification message, with the app/portfolio ID and date visible. Hide tokens, authorization codes, private messages, and bank details. No documents or recordings are uploaded by this checklist.

Meta also requires a way to request deletion and a privacy-policy explanation. Check the published [Meta data-deletion instructions](https://rayanfm.net/privacy-policy/#privacy-requests) and the app's configured deletion setting together. An instructions page is different from implementing an automatic deletion callback. [Meta deletion requirements](https://developers.facebook.com/documentation/development/create-an-app/app-dashboard/data-deletion-callback).

## Google: review the existing Contact app

Use **rayanfm90.2@gmail.com** and the existing **Rayan FM Contact Backend** client in **rayan-fm-contact**. The public form's visitors do not authorize Google access; the station owner authorizes the backend. Check the exact client and audience rather than creating a duplicate project.

**Provider requirements and owner actions:**

1. In Google Auth Platform, check **Branding**, **Audience**, **Clients**, **Data Access**, and **Verification Center**. Confirm the name, support contact, homepage, privacy link, authorized domain, and actual callback match the application. [Consent-screen configuration](https://developers.google.com/workspace/guides/configure-oauth-consent).
2. Confirm the scopes requested by the helper: `gmail.send`, `contacts`, `openid`, and email identity. Gmail send is a sensitive scope; creating Google Contacts requires `https://www.googleapis.com/auth/contacts`. Explain why each is used and why a narrower grant cannot provide that feature. [Gmail scope classification](https://developers.google.com/workspace/gmail/api/auth/scopes), [Contact creation permission](https://developers.google.com/people/api/rest/v1/people/createContact).
3. Check whether a documented verification exception applies to the actual owner-only use. Record its basis with the maintainer; an External app marked In production does not establish an exception or approval. For review, verify the authorized domain through Search Console, publish accurate branding and policy links, and follow Verification Center's data-access requirements. When requested, prepare an English consent-and-feature demonstration and submit its unlisted video link directly to Google. [Google sensitive-scope verification](https://developers.google.com/identity/protocols/oauth2/production-readiness/sensitive-scope-verification).

**Our preparation recommendation:** capture the project ID plus the current Branding and Verification Center messages, the listed scope names, and the Audience status. Prepare a demonstration with controlled sample inquiries showing the staff email, confirmation, and created/updated contact. Explain the optional birthday and inquiry reference, and show how a deletion request is handled. Keep real listener information and all credentials out of the recording. [Technical Contact workflow](CONTACT_SETUP.md) documents the existing processing and callback.

## Review and publish the updated privacy policy before submission

The English and Arabic policy source already explains inquiry storage, Gmail notifications, Google Contacts fields, retention, privacy requests, Meta reporting, and Meta data-deletion instructions. The contact form also displays a Google Contacts and confirmation notice. These observations concern source code, not a confirmed live deployment.

The current review identified these updates for the owner and maintainer to check in the prepared policy draft:

| Item | Requirement or project recommendation |
| --- | --- |
| Google data handling | **Provider requirement:** accurately disclose access, use, storage, and sharing of Google data, and link the policy in OAuth configuration. [Google User Data Policy](https://developers.google.com/terms/api-services-user-data-policy). |
| Limited Use statement | **Provider requirement:** publish an affirmative statement about complying with Google Workspace Limited Use restrictions. Review the actual processing before publishing that commitment. [Workspace User Data Policy](https://developers.google.com/workspace/workspace-api-user-data-developer-policy#limited-use-of-user-data). |
| New Meta reporting details | **Project recommendation for accurate disclosure:** explain video earnings, owner/authorized-viewer financial visibility, stored profile/grant metadata, encrypted connection storage, and removal/retention behavior. Confirm that the text matches the released implementation. |
| Published pages | **Submission check:** review and publish the approved text in both languages, open the public pages while signed out, and confirm the exact URLs entered in each provider's dashboard. A local draft does not update those pages. |

## Finish with the account evidence

For GA4, check the existing reader's Viewer role and compare the same HomePage dates with **Unified Analytics → Website**; this is report access, not OAuth app approval. See [GA4 setup](GA4_CMS.md).

For Search Console, use **Settings → Ownership verification** to inspect ownership. If ownership needs restoring, follow [Google's ownership procedure](https://support.google.com/webmasters/answer/9008080?hl=en). Verify an individual public page through URL Inspection; a processed sitemap alone does not certify indexing. See [Search discovery](SEO.md).

Keep a private record of each provider's exact decision, date, remaining action, and submission reference. The owner completes any document submission, business/identity confirmation, or legal attestation directly in the provider's account after reviewing the concrete information.
