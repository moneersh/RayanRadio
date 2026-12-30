# Rayan FM Contact — Google OAuth verification demonstration

**Release baseline:** GitHub Actions deployment #262, successful; commit `f0fbf85b7328d5dc35a4bda811c1580585d81659`. The live website and CMS are deployed. This is a recording plan, not a recording or a claim of Google approval. The review project is `rayan-fm-contact`; the linked Meta business-login configuration is unrelated.

## Prepare a dedicated, empty Gmail mailbox and Google Contacts account

Use a new, separate Gmail account controlled by the station for OAuth verification only. Do not use the production station account, its dotted/plus aliases, staff accounts, or a personal account. Sign into that account in a separate Chrome profile. The Gmail and Contacts tabs must only display synthetic data. A Gmail plus address routes to the same dedicated mailbox but provides distinct contact identities.

Confirm the live Google Auth Platform branding, client **Rayan FM Contact Backend**, English consent screen, and four requested permissions in [Data Access](https://console.cloud.google.com/auth/scopes?project=rayan-fm-contact). Do not change the existing project audience, production grant, or scopes merely to record a demo. If the unverified user cap prevents the dedicated account from granting consent, arrange a separate staging Google Cloud project and matching staging client with the same permissions before proceeding; do not bypass the cap.

## Isolated operator tool

From the RayanRadio root:

```sh
node scripts/contact/verification-demo.mjs prepare YOUR_DEDICATED_TEST_ACCOUNT@gmail.com
# Copy the exact private staging path printed by the tool:
STAGE="/path/printed/by/prepare"
node scripts/contact/verification-demo.mjs authorize "$STAGE"
node scripts/contact/verification-demo.mjs serve "$STAGE"
```

The staging tool copies only a source allowlist into an owner-only temporary directory and builds the actual Vue application. It does not deploy or use the production contact database, provider refresh token, remote D1 or production API for the contact form. It uses the existing OAuth client ID and secret privately to request a new grant for the dedicated account, verifies the actual Google identity, and writes credentials with mode 0600 outside the public bundle. Production code is unchanged; the test copy changes sender/recipient constants, excludes previously granted scopes, adds a staging banner and limits recipients and inquiry email to controlled aliases. The backend binds only to loopback, on port 4317; authorization uses the existing registered loopback callback on port 3002. If a local sandbox blocks listening, run the commands normally from the station developer's Terminal. Do not upload the demo grant to the production secret store.

During authorization, open the generated consent URL privately. Do not record secret keys, access or refresh tokens, authorization codes, callback query strings, login credentials, or other open tabs. Start recording after account login, and stop/hide the browser address bar before the callback returns. Show consent fully expanded in English. No demo evidence may be fabricated.

## Recording plan (suggested 8–10 minutes, English)

| Scene | Record on screen | Narration / proof |
| --- | --- | --- |
| 1. Branding | Public homepage, footer policy link, English policy Google section; Arabic policy briefly | “Rayan FM Contact is the station's inquiry and operations integration. Visitors do not connect their Google accounts. The station authorizes the backend.” |
| 2. Project | Google Cloud project, app name, public OAuth client ID, Data Access (not client secret) | Describe `openid`, `userinfo.email`, `gmail.send`, `contacts`; no Gmail inbox read or restricted scopes. |
| 3. Full consent | Dedicated account only; Google consent in English; expand all permissions/readable details; grant both requested sensitive scopes | “Identity and email verify the connected station identity. Gmail send is required for actual messages; Contacts read-only cannot perform the required changes.” |
| 4. Before state | Empty synthetic-only Contacts and Gmail Sent for the demo account | Confirm the test account cannot affect the real station inbox or contacts. |
| 5. First inquiry | Local stage URL http://127.0.0.1:4317/en/contact/; actual form; General Inquiries; name OAuth Demo Listener; email printed by prepare (the +inquiry alias); message “Synthetic Google OAuth verification inquiry, first submission.”; optional birthday day 15 month 6 (no year). Accept contact notice and submit. | Show the real receipt and reference number. Wait for actual processing; no pretend success. |
| 6. Gmail proof | Dedicated Gmail Sent, open both staff notification and confirmation. Search by actual reference; show both destination aliases and references, no unrelated correspondence. | Explain why sending is required; no reading/deleting the inbox through the API. |
| 7. Contacts creation | Dedicated Google Contacts, search inquiry alias and open contact | Show actual name, email, notes reference and birthday. |
| 8. Existing contact update | Submit second form with same alias, another synthetic message, different day/month. Show new receipt, both messages and the same existing Google Contacts record with new reference and updated birthday, preserving other fields. | Explain exact-email matching and update, not a duplicate. Read-only permission cannot write notes or birthday. |
| 9. Staff and applicant | Run the staging staff command below and show actual Contacts Staff label and updated synthetic profile; create Applicant label manually in dedicated account, run applicant command, show the actual labeled synthetic contact. | These local operator commands invoke the actual server-side Google client, not a simulated production CMS UI. For review of CMS interface workflows, separately demonstrate the real UI against approved staging credentials; do not present CLI operations as CMS UI. |
| 10. Additional emails | Run notifications command; open both resulting synthetic Sent messages. | Recruitment and newsroom alerts reuse the sending API. |
| 11. Privacy/revocation | Live policy's data sharing, Limited Use, retention and deletion sections; Google Account third-party connections in test account. Revoke the test app only after all recording/testing is complete, if no further review access is required. | Explain providers, servers, no AI training on Google API data, operator-assisted deletion and Google revocation. Never revoke the production grant. |

Secondary commands (in another Terminal):

```sh
node scripts/contact/verification-demo.mjs status "$STAGE"
node scripts/contact/verification-demo.mjs staff "$STAGE"
# Create the Applicant label in the dedicated Google Contacts UI first.
# Supply the exact contactGroups/ID for that label, verified by the app:
node scripts/contact/verification-demo.mjs applicant "$STAGE" contactGroups/ID
node scripts/contact/verification-demo.mjs notifications "$STAGE"
```

If the account or Google API has not returned actual results, stop and resolve the error; do not label any operation as successful. The stage-based CLI shows the actual backend API implementation, but is not an end-to-end CMS UI demonstration; Google may ask for the actual staged CMS screens too.

## Reply to Google after real recording and review

Provide both privacy URLs: https://rayanfm.net/en/privacy-policy/ and https://rayanfm.net/privacy-policy/. Upload only the privacy-reviewed recording to the station channel as **Unlisted**, then provide its actual watch URL in Verification Center and reply to the existing verification email. Do not reuse the previously rejected video or submit until the real consent and results are visible. If reviewer testing access is requested, follow Google's secure test-access process; do not email passwords, tokens or production credentials.

AI provider disclosure: Cloudflare Workers AI, account **Free** plan verified in the dashboard; Cloudflare-hosted Qwen `@cf/qwen/qwen3.8-27b`, direct `env.AI.run` binding (no downstream external API or AI Gateway routing in the audited translation source). Standard inference is stateless; Cloudflare describes zero data retention for inputs/outputs subject to limited legal/safety exceptions and no training on customer content. Independently authored editorial strings are translated; the Gmail/Contacts API paths do not submit OAuth-derived data to AI. Link https://developers.cloudflare.com/workers-ai/platform/data-usage/ and https://developers.cloudflare.com/ai/models/%40cf/qwen/qwen3.8-27b/. Confirm material provider/config changes before replying.

Google's [Demo Video guide](https://support.google.com/cloud/answer/13804565) and [Manage App Data Access guide](https://support.google.com/cloud/answer/15549135) explain complete English consent and evidence of every permission.

## Completion checklist

- [x] Website/CMS deployment #262 completed successfully.
- [x] Privacy policy and Data Access justification updated.
- [x] Isolated staging builder verified via offline build; 92 existing Google client/authorization tests passed.
- [ ] Confirm dedicated account identity and empty test-only data.
- [ ] New actual OAuth consent and provider-confirmed inquiry sends/contacts creation/update.
- [ ] Staff and applicant labels; recruitment and newsroom sends.
- [ ] Record final English demonstration and inspect for secrets and real data.
- [ ] Upload unlisted, insert URL in Google verification request, send reviewer response with provider details.
- [ ] Await Google's approval.
