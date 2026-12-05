# Facebook comments and Listener Voices

The CMS has a separate **Facebook Comments** section at `https://admin.rayanfm.net/#/facebook-comments`. The homepage displays up to six approved excerpts from the station's Facebook posts. It remains absent when there are no eligible comments or the API cannot be reached. No illustrative comments are seeded or published.

## Source connection

Reuse the existing Rayan FM Analytics app `4512653662283659`, Page `160133870515753`, Graph API `v27.0`, and server-held `META_PAGE_ACCESS_TOKEN`. The analytics connection's recorded grants are `pages_show_list`, `pages_read_engagement` and `read_insights`; this does **not** establish permission to read user comments. Comment access may require an owner-authorized replacement Page token with **`pages_read_user_content`** and the appropriate Page task/access level. The live connection test is the authority on whether those reads work. No posting, message, advertising or comment-management API operations are used. [Comments reference](https://developers.facebook.com/docs/graph-api/reference/comment), [Permissions](https://developers.facebook.com/docs/permissions/).

The CMS button **Test up to 10 comments** verifies `/me`, discovers recent Page-owned published posts, and requests at most ten top-level comments from one post. It stores them as pending, never approved. Fewer than ten available comments is a valid sample. Failed permission checks appear in the CMS without exposing provider responses or credentials. Do this before approving any excerpts. An installed token alone is not proof that access works.

### When nothing is collected

`facebook_comments_reconnect_required` means Meta rejected the Page credential; it does not mean the Google CMS session expired. When the last successful sync is empty and the collected count is zero, no comments have been imported. Reloading the list cannot repair the Page connection. The CMS shows the connection failure and suppresses import-progress messaging until a synchronization actually succeeds.

The Page owner must complete fresh Facebook authorization, preserving the existing analytics grants and adding the comment read permission as needed. An expired token cannot be extended; the documented long-lived exchange requires a valid User token and the same app's secret. Install only the final verified Page credential in the Worker. [Meta token renewal](https://developers.facebook.com/documentation/facebook-login/guides/access-tokens/get-long-lived).

If Graph API Explorer does not offer `pages_read_user_content`, open the existing app's **Use cases → Manage everything on your Page → Permissions and features** and add that permission. It must appear as **Ready for testing** before refreshing Explorer. Select `pages_show_list`, `pages_read_engagement`, `pages_read_user_content` and `read_insights`, then let the owner complete Meta's consent. Adding a permission to the app or selecting it in Explorer does not prove it has been granted to the installed Page credential; verify with the CMS connection test. Do not add comment-management or webhook permissions just to repair comment reads. [App dashboard](https://developers.facebook.com/documentation/development/create-an-app/app-dashboard), [Permission requests](https://developers.facebook.com/documentation/facebook-login/guides/permissions/request-revoke).

If Meta's developer site shows **Account confirmation needed**, the owner must complete Meta's verification first. The website cannot bypass that account-security checkpoint or repair it using the expired Page token. Use the account with access to the existing app; do not create a replacement app simply because Graph API Explorer temporarily shows no apps. Never send passwords, verification codes or tokens through chat. After account access and the Page connection are restored, run the ten-comment test again, then review imported comments for approval.

Replace a token only through the existing private setup process or an interactive Wrangler prompt:

```sh
npx wrangler secret put META_PAGE_ACCESS_TOKEN --config deployment/cms/wrangler.jsonc
```

Preserve its existing analytics grants, Page identity and all other Worker secrets. Never put tokens or the app secret in chat, browser configuration, public assets, Git or command arguments. The app's actual access level, Page tasks and any App Review requirements must be checked in Meta; this feature does not expand permissions automatically.

### Production verification — December 5, 2026

The database retained two approved comments from October 19–20, still within the 90-day window, but neither had current source verification. The last successful reconciliation was November 25. Live verification found HTTP 400 / Graph code 100 on the multi-ID approved-post and approved-comment requests. The helper now falls back to individual reads with the same required fields, at most three concurrent reads and a three-minute approved-source budget within the five-minute synchronization lease. Plain parameter errors never imply a deleted source or extend validity.

The individual post reads succeeded, but individual comment reads returned HTTP 403 / Graph code 200. The CMS now reports the Page permission failure instead of the generic unconfirmed-request message. The Page owner must restore comment-read authorization and repeat the connection test before these approved excerpts can appear again; this release does not establish restored Meta access. Original approvals remain saved. Expired verification is now explained on each comment, and mutations obtain a fresh CMS session/CSRF token without automatically replaying failed writes.

Failure logs include only fixed operation/phase/validation names, numeric provider codes and an allowlisted unsupported field name. They exclude provider messages, credentials, source IDs/text and paging URLs.

## Collection, moderation and removal

Migration `0006_facebook_comments.sql` adds separate settings, synchronization, post, comment and audit tables. Employee profiles, chairman content and Google/YouTube credentials are untouched. Collected fields are comment/post IDs, original comment text, source link, timestamps, source validity and moderation state. Author names, profiles and pictures are neither requested nor stored. The original language and text are preserved.

Every new comment is pending. An administrator must explicitly approve its exact revision; edits, source-status changes and detected removals reset approval and unpin it. Local **Hide** and **Pin** affect only this website, never the original Facebook content. Contact details, URLs, excessive length and a small language filter flag comments and prevent approval. Screening is an aid to review, not a comprehensive spam or abuse detector. Older pending comments are rechecked at the source when approved; changes during that check require another review.

The provider must explicitly report comment visibility (`is_hidden`, `is_private`) and post visibility. Private comments retain only their source reference and an ineligible flag, with no comment text; they cannot be approved or displayed. Missing visibility information fails the synchronization instead of assuming the source is public. Meta field/parameter errors preserve import checkpoints and report failure rather than being treated as deleted comments.

The approved pool is bounded to 100 records, with up to six pins. The public selection places pins first and uses a secret-seeded deterministic random ranking that rotates every six hours. Settings can enable or disable the section; the count, rotation and eligibility window remain the roadmap's fixed defaults: six comments, six hours and 90 days.

Cloudflare Cron runs every 15 minutes. Each run validates the Page identity and all approved comments, discovers one page of recent Page-owned posts and advances up to three post-comment scans. Pagination is durable; full scans restart periodically. Only safe cursor values are reused, never provider paging URLs. Missing comments are marked removed only when that post's scan completes. This is a bounded rolling import of top-level comments on posts from the last 90 days, not an instantaneous backfill of the Page's entire history. The CMS shows when post discovery has more pages.

Each successful source read grants at most 30 minutes of display validity. Errors never extend that validity. Expired, hidden, deleted, inaccessible or screened comments cannot enter the public response. Comments, post checkpoints and audit records age out after 90 days during scheduled or manual synchronization, including when Meta authorization fails. The public API uses `no-store`; the homepage refreshes every minute while visible, clears failed/expired results, and clears on page hiding. Removal is therefore detected and propagated within these polling limits, not guaranteed instantaneously.

## Optional signed Page webhooks

The endpoint is `https://admin.rayanfm.net/api/webhooks/facebook`. Configure the app's Page **feed** subscription and the Page's app subscription in Meta. Feed webhooks require **`pages_manage_metadata`**, `pages_show_list` and suitable Page tasks. That extra grant is separate from reading comments. The app secret is not part of the previous analytics setup. [Page webhook setup](https://developers.facebook.com/docs/graph-api/webhooks/getting-started/webhooks-for-pages/), [Page events](https://developers.facebook.com/docs/graph-api/webhooks/reference/page/).

Install `META_APP_SECRET` and a private, random `META_WEBHOOK_VERIFY_TOKEN` of at least 32 characters using interactive secret prompts. Enter that same verification token in Meta's webhook configuration. No webhook is claimed connected until the subscription has actually been verified.

```sh
npx wrangler secret put META_APP_SECRET --config deployment/cms/wrangler.jsonc
npx wrangler secret put META_WEBHOOK_VERIFY_TOKEN --config deployment/cms/wrangler.jsonc
```

GET verification returns only a valid matching challenge. POST checks the raw body against `X-Hub-Signature-256` using the app secret before parsing. Only the configured Page and Page-owned post IDs are accepted. Relevant events immediately invalidate existing excerpts, queue a source scan and request a bounded synchronization; webhook payload text is never published directly. Requests and event counts are bounded; error logs contain only fixed codes. Scheduled reconciliation remains active when webhooks are not configured.

## API

| Endpoint | Purpose |
| --- | --- |
| `GET /api/public/facebook-comments` | Six or fewer approved, valid anonymous excerpts; website CORS allowlist; no-store |
| `GET /api/admin/facebook-comments?status=pending` | Protected moderation list; all/pending/approved/hidden; cursor pagination |
| `GET /api/admin/facebook-comments/status` | Protected configuration and last synchronization result |
| `POST /api/admin/facebook-comments/sync` | `{probe:true}` for initial sample or `{probe:false}` for rolling sync |
| `PATCH /api/admin/facebook-comments/:id` | `{action,revision}` for approve/hide/pin/unpin |
| `PUT /api/admin/facebook-comments/settings` | `{enabled,revision}` |
| `GET/POST /api/webhooks/facebook` | Verification and signed notifications |

All administrator actions retain Cloudflare Access, exact-email authorization, same-origin checks, CSRF protection, write-rate limits and revision conflict handling. There is no public import or approval route. Public responses expose only original text, opaque comment ID and original-post link, plus source/freshness metadata. Approval does not imply permission to display author names or profile images.

## Release and checks

Run `npm run test:cms`, `npm run test:cms:ui`, public unit tests, type checks, lint and both builds. Apply the additive migration before the CMS release; preserve existing resources and secrets. Deploy the public frontend through the existing Pages workflow. Automated tests cover import-to-pending, approval boundaries, edits, deletion, hidden/private posts, screening, expiry, rotation, pagination, signatures, CORS/Access/CSRF and frontend empty/error handling. They do not establish live Meta permission or a working Page webhook subscription.
