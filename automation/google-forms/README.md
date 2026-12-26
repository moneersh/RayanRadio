# Staff intake connection

The station owns the [staff form](https://docs.google.com/forms/d/1R1niQSe7Ix0fistPN6seDAbhiPAdAt2D5zhah8hk8ZE/edit), [response spreadsheet](https://docs.google.com/spreadsheets/d/15AAYDtdYgRdjtZQaXQJOhXtNiN1Sz9ZsHUwY0oyDc2o/edit), and their private [information folder](https://drive.google.com/drive/folders/1AVB193M6yBuEDKH3qGmtvPbUnUXszYA-). The published [respondent link](https://docs.google.com/forms/d/e/1FAIpQLScF3qOKZDBFwvKBviqlfRxJBJbVnBCP55Cb2WUI-9whWA-Geg/viewform?usp=header) collects Google-verified email addresses. Keep response editing and results summaries disabled. Do not replace verified collection with a free-text email field.

The bound [Apps Script project](https://script.google.com/u/0/home/projects/1oy9ZPfnTKLs3ctqxPThMMy3ItAg7Ze9CqjK1J9gJjfz-lVnB0QhmWLR_/edit) uses the reviewed `staff-intake.gs` and `appsscript.json` files. Its five scopes cover the bound form, its triggers, calls to the CMS, and the executing station identity. It requests no Gmail, Google Contacts or Google Drive access: the station's existing private Worker services handle mail and contacts.

Production setup is complete: the Owner authorized the project, both triggers are installed, and the CMS retains the exact Google audience in its Worker configuration. The manifest keeps the Owner's `Asia/Amman` timezone. The steps below also serve as recovery instructions; creating replacement projects requires pinning their own audience. Real submission and inbox delivery remain separate from installation checks.

1. Review the code and explicit manifest scopes in the bound project while signed in as `rayanfm90.2@gmail.com`.
2. Choose `installStaffIntake` and run it. Google requires a one-time authorization for the new project. Granting it is a separate action from creating the Form/Sheet or deploying the CMS.
3. Pin this project's Google OAuth client ID as `STAFF_INTAKE_GOOGLE_AUDIENCE` on the existing CMS Worker. It is a public identifier, not a token. The deployment may retain it as a Worker secret/configuration value so subsequent source deployments preserve the connection:

   ```sh
   npx wrangler secret put STAFF_INTAKE_GOOGLE_AUDIENCE --config deployment/cms/wrangler.jsonc
   ```

4. Confirm installation logs show only the public audience/form ID and `installed:true`. Never copy or log the identity token. Confirm the project has one `onStaffFormSubmit` Form trigger and one ten-minute `retryStaffIntake` trigger. The installer queues recent pre-installation responses without forwarding them during setup.
5. After the audience is pinned, `retryStaffIntake` can deliver queued response IDs. Failed/uncertain network calls retry the same immutable submission ID; the CMS prevents duplicate receipt emails. `queueRecentStaffResponses` can recover a missed trigger within its bounded seven-day window.

## Checking and recovering missing responses

The CMS response count covers imported records. Reloading the list does not fetch Google Forms directly. An empty pending list can mean every imported response was reviewed, or that a response has not reached the CMS yet.

Run `inspectStaffIntake` in the bound project as the station Owner to inspect aggregate delivery states and sanitized failure reasons. It does not log staff contact details, response IDs, tokens or provider response bodies. Compare these counts with the native Form and the CMS before attempting recovery.

After correcting the reported cause, `requeueReviewedStaffResponses` queues reviewed attention records from the most recent 50 responses within seven days. It preserves each original response ID and timestamp, skips completed deliveries and known conflicts, and does not transmit during recovery. Run `retryStaffIntake` to deliver queued responses, then verify their pending records in the CMS. Existing accepted responses, profiles, memberships and notification receipts must remain unchanged. Review older or conflicting responses separately rather than clearing state or generating replacement IDs.

Private staff contacts accept Facebook's HTTPS `/share/<id>/` links as well as normal profile links. This does not change the stricter links accepted for public staff biographies. Deploy the shared validation update to both the CMS and private contact Worker before recovering affected responses, so a subsequently accepted contact can synchronize to Google Contacts.

Creating or publishing the form does not activate forwarding or email delivery. The Google grant, installed triggers and exact Worker audience/form pins must all be in place. Do not submit fake production staff details or send live test mail as a deployment check. Use a controlled real submission only when explicitly authorized, then inspect its CMS and delivery records.

CMS ingestion creates a pending profile and two receipt-email jobs. The Owner separately accepts its contact information; this never grants a role or CMS sign-in. Contact synchronization uses the private **Staff** label and the existing station Google account. Public staff biographies and HR access stay separate.

Implementation references: [Apps Script identity tokens](https://developers.google.com/apps-script/reference/script/script-app#getIdentityToken()), [installable triggers](https://developers.google.com/apps-script/guides/triggers/installable), and [Google ID-token verification](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token).
