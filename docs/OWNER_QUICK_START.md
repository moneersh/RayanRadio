# Rayan FM owner quick start

Use this guide for everyday access to the station's reports. The project includes the features below; the live dashboard also needs the current software, private server setup, and each provider's account authorization. If a control is missing or says setup is required, ask the technical maintainer to finish that setup.

## Sign in

1. Open the [Rayan FM dashboard](https://admin.rayanfm.net/).
2. Continue with Google using **rayanfm90.2@gmail.com** for owner controls. Staff use their own approved Google account and see the sections assigned to them.
3. Open **Unified Analytics**, then choose **Facebook** or **Website**.

Google sign-in identifies the dashboard user. Facebook separately checks permission to read the station's Page. The two accounts do not need to share an email address; the Facebook profile must match the station's configured owner profile.

## Choose who sees Facebook earnings

Open [Unified Analytics → Facebook](https://admin.rayanfm.net/#/analytics/facebook). Under **Financial visibility**, choose:

| Choice | Who can see financial figures? | Who can change the connection or visibility? |
| --- | --- | --- |
| **Only rayanfm90.2@gmail.com** | The owner. This is the default. | The owner only. |
| **Authorized newsroom viewers (read-only)** | The owner and staff assigned **View Facebook analytics** in **Roles and privileges**. | The owner only. |

Choose **Save financial visibility**. Allowing viewers does not give them permission to edit settings, connect another account, or manage payouts. Meta supplies the reported figures; viewers and owners cannot type replacement earnings into the report.

## Connect Facebook and read video earnings

1. In the Facebook report, find **Meta Business Suite connection** and select **Connect Facebook** or **Reconnect Facebook**.
2. Sign in with the one Facebook profile assigned to the station. Confirm the **Rayan FM 90.2** Page and approve the requested reporting access.
3. Return to the dashboard, use **Refresh connection status**, and load a report. Video earnings require the additional video reporting permission and the appropriate Page administrator access. A connection can work while an individual measurement is unavailable.
4. Open **Videos**. Use **Load more videos** to check more returned posts. A video's estimated ad-break amount covers its lifetime; the date range selects which posts appear.

If connection controls are disabled, the technical maintainer must complete the private Facebook setup in [Facebook CMS setup](FACEBOOK_CMS.md). A dash (**—**) means Meta did not provide a usable measurement. It does not establish zero earnings.

Estimated earnings may change after Meta reviews content and payments. To check income paid to the Dubai/UAE business account, use **Manage payouts in Meta**, or open [Meta Business Suite](https://business.facebook.com/) and choose **All tools → Payouts**. The authorized financial administrator completes payout, tax, and bank verification there. Confirm receipt against Meta's payment record and the business bank statement. [Meta's payout guide](https://en-gb.facebook.com/business/learn/lessons/set-up-manage-payouts) explains who can manage the account.

## Read website traffic in Google Analytics

Open [Unified Analytics → Website](https://admin.rayanfm.net/#/analytics/website), choose **7 days**, **28 days**, or **90 days**, and check the report dates and last update. These reports cover completed days. Google may still process or revise recent data for [24–48 hours](https://support.google.com/analytics/answer/11198161?hl=en).

For a comparison, open [Google Analytics](https://analytics.google.com/analytics/web/), select property **565274094** and the website stream **HomePage**, and use the same dates and reporting time zone. The streams named Facebook and Youtube in this Google property measure website activity; the dashboard's native Facebook and YouTube sections have separate platform connections.

If Website says access is missing, the owner or a Google Analytics administrator should check the station's reporting reader under **Admin → Property access management**. Its report-reading role is **Viewer**. The technical maintainer handles its private server credential. [GA4 setup details](GA4_CMS.md) identify the existing reader and property; [Google's access guide](https://support.google.com/analytics/answer/9305587?hl=en) explains the roles.

## Check whether Google can find a page

Open [Google Search Console](https://search.google.com/search-console/) with the approved Google account and select the existing **rayanfm.net** property.

1. Open **Sitemaps** to see whether Google processed the station's submitted sitemaps.
2. Paste an important public page's complete address into **URL Inspection** to see its current indexing result.
3. If access or ownership verification is requested, check the selected account and property first. Ask an existing verified owner to grant access, or follow [Google's ownership verification steps](https://support.google.com/webmasters/answer/9008080?hl=en).

A successful sitemap means Google processed a list of pages. The individual URL Inspection result shows whether a specific page is indexed. Some redirected, duplicate, private, and removed addresses are correctly excluded. See [Search discovery](SEO.md) for the station's sitemap records and [Google's indexing guide](https://support.google.com/webmasters/answer/7440203?hl=en).

## Understand a pending verification message

Meta app/business review, Google app review, and Search Console website ownership each have their own status. For an app-review request, record the exact application name: the Contact backend, Google CMS sign-in, and YouTube authorization can have separate requirements.

Use the [Meta and Google verification checklist](APP_VERIFICATION.md) for the existing app/project links, owner preparation, required policy checks, and the evidence to record.

| Message or situation | Next step |
| --- | --- |
| **Server settings ready** | Load the report to check whether the provider returns measurements. |
| **Page authorization available** | Check the Page identity and the availability of the report you need. |
| Meta or Google requests app/business verification | Open the named provider dashboard and review its current requirements with the owner. Complete the requested review or document any applicable exception with the maintainer. |
| Search Console validation is pending | Read the affected page examples and latest inspection result. Google may still need to revisit the pages. |
| A permission or reconnection message appears | Use the approved account and renew the specific reporting authorization, then retry. |

Software tests, a completed sign-in, and a provider's approval are separate checks. Dated records in the technical guides describe what was observed at that time. Use the provider's current dashboard for today's approval, payout, and indexing status. When asking for help, share the section name and exact message without passwords, authorization codes, keys, or bank details.
