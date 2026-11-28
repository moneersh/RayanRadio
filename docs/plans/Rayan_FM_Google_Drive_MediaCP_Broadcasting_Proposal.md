# Rayan FM 90.2 — Google Drive Media Library, MediaCP Playlists & Broadcast Scheduling

**Project:** Centralized Audio Production, Google Drive Synchronization and Automated Broadcasting  
**Station:** Rayan FM 90.2  
**Radio platform:** Shoutstream / MediaCP / SHOUTcast 2 / Liquidsoap AutoDJ  
**Production cloud storage:** **Google Drive**  
**Website and CMS:** https://rayanfm.net/ and https://admin.rayanfm.net/  
**Proposed technologies:** Google Drive, Rclone, FTPS, MediaCP, Vue.js, Cloudflare Workers  
**Status:** Full FTP library comparison, approved-file copying and MediaCP preview playback passed. Both copy directions between `06_MediaCP_Library` and the full MediaCP media root are individually verified, including FTP readback integrity and connection-test preview playback. The full initial copy and idle repeat run completed successfully. Automatic two-way copying is enabled every 15 minutes, subject to GitHub scheduling delays. Playlist creation and broadcast scheduling remain separate unfinished work.

---

## 1. Executive Summary

Rayan FM already broadcasts through Shoutstream MediaCP, with multiple live presenters, a lower-priority Online DJ source and AutoDJ as the final fallback. The next step is a coordinated audio content and schedule-management workflow **with Google Drive as the central shared production library**.

The proposed workflow combines:

1. **Google Drive — production and approval:** Staff submit, review, organize and approve songs, interviews, jingles and prerecorded programs in a shared folder.
2. **MediaCP Media Library — broadcast copies:** Approved audio is copied from Google Drive into Shoutstream's Media Tracks storage, where it can be indexed and managed.
3. **MediaCP Playlists — playback selection:** The technical team organizes songs and program recordings into General Rotation, scheduled and jingle playlists.
4. **MediaCP Schedule — timing:** The station selects when an AutoDJ playlist, recorded show or supported live program window is scheduled.
5. **Rayan FM CMS — optional future dashboard:** Vue.js and Cloudflare display approval status, synchronization results, playlist inventory and program schedules.

**Google Drive and Shoutstream are separate storage systems.** Google Drive will hold the central source files and archives; MediaCP needs its own playable copies. The synchronization integration is proposed development, not an existing Google Drive button in the MediaCP interface.

## 2. Existing Rayan FM Infrastructure

### 2.1 Google Drive

A shared folder is already prepared in Google Drive:

`My Drive / Broadcasting / Shoutstream`

This will become the production library. The folder should be organized before turning on any automatic file transfers. Shared-folder members, edit permissions and storage ownership must be reviewed by station management.

### 2.2 Shoutstream MediaCP

- **Service ID:** 332
- **Public stream:** `broadcast.shoutstream.co.uk:8078`
- **Media page:** https://broadcast.shoutstream.co.uk:2020/controller/Media/332
- **Available media storage:** 10 GB
- **Storage in use when reviewed:** 85.67 MB
- **Existing folders:** `Ziad RAHBANI`, `intro`, `ondemand`

Preserve the existing folders until their playback and playlist dependencies have been checked. In particular, do not delete or rename content during an active broadcast.

### 2.3 Existing live source priorities

| Source | Example priority | Role |
|---|---:|---|
| Morning Show | 50 | High-priority live program |
| Online DJ | 10 | Lower-priority live broadcast |
| AutoDJ | Fallback | Automated content when no live source takes precedence |

Morning Show and Online DJ use Icecast 2-compatible connections with assigned mountpoints. **The video and audio scheduling proposal must not alter their working streaming ports, credentials or source priorities.**

## 3. Overall Workflow — with Google Drive

```text
Google Drive / Broadcasting / Shoutstream
                  |
         Submission and review
                  |
       Approved for Broadcast
                  |
   Rclone / secure transfer job (proposed)
                  |
      Shoutstream MediaCP Media Tracks
                  |
        MediaCP folders and tracks
                  |
             MediaCP playlists
                  |
       MediaCP scheduling calendar
                  |
               Liquidsoap AutoDJ
                  |
          SHOUTcast audio stream
                  |
     Rayan FM website / radio applications
```

**Important distinction:** Google Drive is for collaboration and approvals; MediaCP manages the actual broadcast library and playlist events. A new Drive file does not automatically air merely because it has been uploaded.

## 4. Google Drive Folder Structure

Create the following structure inside the shared `Broadcasting/Shoutstream` folder:

```text
Broadcasting/
└── Shoutstream/
    ├── 01_Submissions/
    │   ├── Music/
    │   ├── Recorded_Programs/
    │   ├── Jingles/
    │   └── Advertisements/
    ├── 02_Under_Review/
    ├── 03_Approved_for_Broadcast/
    │   ├── Music/
    │   │   ├── Morning/
    │   │   ├── Daytime/
    │   │   ├── Evening/
    │   │   └── Night/
    │   ├── Recorded_Programs/
    │   │   ├── Interviews/
    │   │   ├── Cultural_Programs/
    │   │   └── News/
    │   ├── Jingles/
    │   └── Advertisements/
    ├── 04_Broadcast_Archive/
    └── 05_Documents_and_Schedules/
```

**Submissions:** Contributors place new recordings here. They are not broadcast automatically.  
**Under Review:** The designated reviewer checks technical quality, correct filenames, rights, suitability, audio completeness and metadata.  
**Approved for Broadcast:** Only finalized, approved files may enter the automated transfer process. Restrict write permission here.  
**Broadcast Archive:** Preserve completed and superseded recordings for accountability and possible reuse.  
**Documents and Schedules:** Keep program briefs, approved weekly schedules, operating instructions and content approvals.

### Suggested media metadata

Record: file name, title, artist/program, category, duration, language, producer, approval status, date approved, broadcast permissions, optional expiration date and target playlist.

## 5. Organizing MediaCP Media Tracks

In **MediaCP → Media → Media Tracks**, create folders for the synchronized broadcast media:

```text
RayanFM_Synced/
├── Music/
│   ├── Morning/
│   ├── Daytime/
│   ├── Evening/
│   └── Night/
├── Recorded_Programs/
│   ├── Interviews/
│   ├── Cultural_Programs/
│   └── News/
├── Jingles/
└── Advertisements/
```

### Create and manage folders

1. Open https://broadcast.shoutstream.co.uk:2020/controller/Media/332.
2. Select **Create Folder** and enter a folder name, such as `RayanFM_Synced`.
3. Open it and create the corresponding subfolders.
4. Use **Add Media** to upload a small set of approved MP3 or AAC recordings.
5. After processing, check the track's title, duration and metadata.
6. Preview the file before making it available in a playlist.
7. Keep existing station folders unchanged during the test.

MediaCP storage remains limited to the contracted allocation (10 GB in the reviewed interface), irrespective of how much space Google Drive provides.

## 6. Synchronizing Google Drive with Shoutstream

### 6.1 Recommended approach

Use a scheduled **one-way Rclone copy job** to transfer files from Google Drive's `03_Approved_for_Broadcast` folder to MediaCP's broadcast media area using **FTPS if Shoutstream supports it**. A persistent cloud VM or reliable always-on server is preferable to depending on a studio workstation.

The implemented Approved queue retains this route. A separate two-way, copy-only queue now connects `06_MediaCP_Library` with the complete MediaCP FTP library, using the configured GitHub cloud runner. Section 19 records the current connections, successful copy tests and enabled automation.

The integration needs to be implemented and tested; it is not a currently confirmed native Google Drive feature in MediaCP.

### 6.2 Transfer process

1. An authorized producer marks a file approved by placing it in Google Drive's Approved folder.
2. Every 15–30 minutes, the synchronization job checks for approved files.
3. The job copies eligible completed files to the matching MediaCP folder.
4. MediaCP detects/imports the tracks; staff check metadata and the desired playlist.
5. The job records success or failure and alerts operators when intervention is required.

**Initial policy: copy, not destructive sync.** Do not delete a MediaCP file automatically when its Google Drive source is deleted, moved or renamed; doing so may break active playlists.

### 6.3 Illustrative Rclone dry run

```bash
rclone copy \
  "rayan-drive:Broadcasting/Shoutstream/03_Approved_for_Broadcast" \
  "shoutstream-ftps:RayanFM_Synced" \
  --include "*.mp3" \
  --include "*.aac" \
  --dry-run
```

The Drive and destination paths are examples, not confirmed remote root paths. Verify the actual folder ID, FTP root, allowed extensions and TLS settings first. Remove `--dry-run` only after comparing the planned transfer list with the approved inventory.

### 6.4 Operational safeguards

- Confirm the Shoutstream FTP hostname, port and FTPS capability; do not substitute listener port 8078 or a DJ input port.
- Keep Google OAuth tokens and FTP credentials in secure server-side storage or encrypted GitHub Actions secrets, never in Vue frontend code, source commits or logs.
- Avoid concurrent runs, incomplete uploads and accidental duplicates.
- Check that file sizes, durations and metadata are correct after transfer.
- Do not overwrite files currently playing.
- Track usage so the MediaCP library does not exceed 10 GB.
- Monitor errors and use a manual approval step before replacing or deleting existing content.

## 7. Creating and Managing MediaCP Playlists

**Media folder:** Where audio files are stored.  
**Playlist:** Which tracks or folders MediaCP can select.  
**Schedule event:** When a particular playlist is used.

Open https://broadcast.shoutstream.co.uk:2020/controller/AudioPlaylist/332.

### Suggested playlists

| Playlist | Content | Intended use |
|---|---|---|
| Rayan FM — General Music | Approved general music | Default AutoDJ General Rotation |
| Morning Music | `Music/Morning` folder | Morning music period |
| Daytime Music | `Music/Daytime` folder | Daytime rotation |
| Evening Music | `Music/Evening` folder | Evening rotation |
| Night Songs | `Music/Night` folder | Overnight music |
| Recorded Interviews | Approved interviews | Scheduled broadcast |
| Cultural Programs | Approved cultural shows | Scheduled broadcast |
| News Bulletin | Current approved news recording | Scheduled bulletin |
| Station Jingles | Approved station IDs | Jingle/interval playback |
| Commercial Breaks | Approved sponsors/ads | Advertising periods |

### Create a playlist

1. Open **Playlists** and choose the control to add a new playlist.
2. Name the playlist clearly.
3. Choose the appropriate playlist type (such as General Rotation, Scheduled or Jingle/Interval) in the available MediaCP interface.
4. Save it and open its **Tracks** manager.
5. Add the required tracks or an entire MediaCP folder.
6. Set playback options where supported: shuffle, repeat/loop, rotation weight, repeat protection and the intended schedule.
7. Save and verify that the tracks are actually included.

**Folder-based playlists** are valuable for ongoing music rotation: new approved songs copied into the referenced folder can join the rotation without rebuilding its track list, subject to MediaCP's media indexing and playlist behavior.

For a prerecorded program that must play in a fixed order, use a dedicated playlist and add only the required recordings. Avoid shuffle for such programs.

## 8. Scheduling Songs and Recorded Programs

Open the calendar at https://broadcast.shoutstream.co.uk:2020/controller/Event/332.

### Schedule a playlist

1. Open **Schedule** in MediaCP.
2. Select the desired date and time range on the calendar (or use the event creation control).
3. Choose **Playlist** as the event type.
4. Select the desired playlist.
5. Configure start and end times, available shuffle/loop/interrupt settings and recurrence.
6. Save the event and confirm that it appears on the calendar.
7. Verify its behavior in a safe test window before relying on it for live programming.

### Example — weekly cultural program

| Setting | Example |
|---|---|
| Program | Wednesday Cultural Program |
| Event type | Playlist |
| Playlist content | One approved cultural recording |
| Day | Wednesday |
| Time | 7:00–8:00 PM |
| Recurrence | Weekly |
| Shuffle | Off |
| Loop | Off |
| Interrupt | On, if its scheduled start must interrupt other AutoDJ material |

The recording must already exist in the MediaCP library and be included in the selected playlist. Confirm the behavior if the audio recording is shorter or longer than the event window.

### Schedule one particular song

For a fixed-time song, create a dedicated single-track playlist and schedule that playlist for the intended time. **For ordinary song rotation, use General Rotation rather than scheduling every track individually.**

### Timezone

The MediaCP screens reviewed for Rayan FM displayed **Asia/Dubai**. Before publishing the weekly schedule, management must choose the official station scheduling timezone and check conversions carefully, particularly for broadcasts intended for listeners in Syria.

## 9. Example Daily Broadcast Schedule (Illustrative)

| Time | Program | Source or method |
|---|---|---|
| 12:00 AM–6:00 AM | Night Music | AutoDJ / General Rotation |
| 6:00 AM–8:00 AM | Morning Show | Higher-priority Live DJ |
| 8:00 AM–9:00 AM | Morning Music | AutoDJ playlist |
| 9:00 AM–12:00 PM | Rayan FM Daytime | Online DJ or AutoDJ |
| 12:00 PM–12:15 PM | News Bulletin | Scheduled playlist |
| 12:15 PM–3:00 PM | Daytime Music | AutoDJ / General Rotation |
| 3:00 PM–4:00 PM | Cultural Program | Scheduled playlist |
| 4:00 PM–6:00 PM | Online DJ | Live DJ |
| 6:00 PM–7:00 PM | Recorded Interviews | Scheduled playlist |
| 7:00 PM–10:00 PM | Evening Music | AutoDJ / General Rotation |
| 10:00 PM–12:00 AM | Night Music | AutoDJ / General Rotation |

This is a planning example, not an instruction to modify the existing live station schedule immediately.

## 10. Critical Limitation: Online DJ vs Scheduled AutoDJ

**The live DJ priority system and the MediaCP AutoDJ calendar do not automatically override each other.** If Online DJ remains continuously connected and selected as the active live source, creating a scheduled AutoDJ playlist does not guarantee that the playlist will be heard at its scheduled time.

Two supported operating models are:

**Model A — AutoDJ drives the schedule (recommended for automation):** AutoDJ plays scheduled music and recorded programs. Online DJ connects for live programs. Morning Show connects at a higher priority. Once live sources disconnect, AutoDJ resumes its scheduled material.

**Model B — Online DJ stays connected continuously:** The live operator must coordinate the scheduled recording, play it from the live source or arrange a controlled transition to AutoDJ. Do not rely on AutoDJ's playlist Interrupt option to interrupt an active prioritized live DJ.

Before adopting the full automated schedule, the technical operations team should choose one of these models. **Do not disconnect a current broadcaster or restart AutoDJ without approval.**

## 11. Jingles, Advertising and Announcements

Manage station identity, intros, promotions, advertisements and emergency announcements separately from regular songs.

Open https://broadcast.shoutstream.co.uk:2020/controller/Jingle/332.

Potential categories: station identity, show intros, upcoming-program announcements, sponsored ads and emergency alerts. Check MediaCP's available interval and scheduling controls before configuring a fixed number of plays. Sponsored content should have an approved start date, end date and intended frequency, with rights and approvals documented in Google Drive.

## 12. Future Rayan FM Website/CMS Dashboard

Add a **Broadcasting → Google Drive Media & Scheduling** section to https://admin.rayanfm.net/.

| Dashboard feature | Description |
|---|---|
| Google Drive submissions | Show newly uploaded files from the shared folder |
| Review and approval | Track editorial review and final approval |
| Approved media | Display files eligible for transfer to Shoutstream |
| Sync monitor | Pending, completed and failed transfers |
| MediaCP inventory | Search broadcast copies and identify storage usage |
| Playlist directory | Show playlists, types and included folders |
| Schedule calendar | Show planned programs and recording windows |
| Now Playing / events | Show supported MediaCP current source and events |
| Broadcast history | Completed scheduled programs and interruptions |
| Alerts | Missing files, invalid recordings, storage limits and transfer errors |

### Proposed implementation

- **Vue.js:** CMS interface.
- **Cloudflare Workers:** Authentication-aware backend endpoints.
- **Cloudflare D1:** Approval records, transfer audit events, metadata and scheduling references.
- **Google Drive API:** Read authorized files and folder information.
- **Rclone service:** Move approved copies to MediaCP over secure transfers.
- **MediaCP:** Primary broadcast and playback engine; direct management remains within the official control panel initially.

Do not claim MediaCP supports all desired management APIs until Shoutstream confirms which endpoints and credentials are available in the hosted service.

## 13. Roles and Responsibilities

| Role | Responsibility |
|---|---|
| CEO | Approve direction, priorities and major expenditures |
| COO / Technical Operations | Validate broadcasting feasibility and protect continuity |
| Program Producer | Prepare songs, recorded shows and schedule proposals |
| Content Reviewer | Verify quality, rights, suitability and approval |
| Digital Platforms Developer | Build Google Drive integration, dashboard and monitoring |
| Studio Operator | Manage daily broadcasting, live sources and handovers |

Create least-privilege Drive permissions and avoid providing all producers with access to streaming secrets or server administration.

## 14. Monitoring and Quality Assurance

Track media submitted/approved/rejected, transfer success and failure, storage usage, playlist inventory, scheduled events, successful playbacks, missing recordings, DJ-source events and technical interruptions. Use MediaCP Stream Events and Log Manager for broadcast diagnosis, with CMS reporting developed later.

A failed Google Drive synchronization run should produce an alert, not stop an existing radio broadcast. Retain approved originals and logs for recovery.

## 15. Security and Broadcast Continuity

- Google Drive remains the source of truth for approved files; MediaCP holds broadcast copies.
- Restrict who can move files into the Approved folder.
- Avoid destructive automatic mirroring and unintended deletions.
- Keep Google API tokens and FTP passwords out of source commits, logs and client-side JavaScript. Use encrypted GitHub Actions secrets for the configured cloud runner.
- Use encrypted transfers and verify remote paths.
- Do not replace active tracks without checking dependencies.
- Back up media and document a recovery procedure.
- Do not change the working SHOUTcast/DJ configuration as part of the media synchronization project.
- Confirm licensing, broadcast permissions and commercial-use rights before content is aired.

## 16. Implementation Phases

**Phase 1 — Google Drive organization:** Create the shared submission, review, approval and archive structure. Define who may approve audio.

**Phase 2 — MediaCP folders and playlists:** Create media folders and build/test a small General Rotation playlist and one scheduled playlist. Preserve existing media.

**Phase 3 — Schedule testing:** Confirm timezone and test a short recurring playlist event. Verify how it behaves alongside Online DJ and Morning Show.

**Phase 4 — Google Drive synchronization:** Confirm FTP/FTPS support, configure a one-way Rclone copy, complete dry runs, validate metadata and introduce monitored scheduled transfers.

**Phase 5 — Vue.js CMS integration:** Expose Google Drive review status, media inventory, sync errors and schedule visibility in the existing admin portal.

**Phase 6 — Advanced automation:** Explore approved MediaCP APIs for playlist and calendar changes, plus analytics and sponsorship reporting.

## 17. Acceptance Criteria

The initial solution is ready when:

- Google Drive holds the shared structured production library.
- Staff can submit and approve audio without publishing unapproved files.
- Approved MP3/AAC transfers arrive correctly in MediaCP folders.
- MediaCP identifies their duration and metadata.
- General Rotation and dedicated program playlists work.
- A scheduled recording runs in an approved test window.
- Morning Show, Online DJ and AutoDJ continue following the agreed priority design.
- Transfers are logged, retried safely, and do not automatically delete broadcast media.
- The existing radio stream continues without interruption.

## 18. Final Recommendation

Implement the workflow **with Google Drive** in this order:

1. Organize the already-shared `Broadcasting/Shoutstream` Google Drive folder.
2. Create matching MediaCP Media Tracks folders and manually test approved recordings.
3. Build General Rotation, scheduled program and jingle playlists.
4. Set up and test the weekly broadcasting calendar.
5. Add monitored one-way Google Drive → MediaCP transfers.
6. Develop the Vue.js/Cloudflare CMS dashboard for approval, synchronization, inventory and schedule visibility.

This plan builds on the station's existing investments rather than replacing them. It is intended to reduce repetitive uploads, improve coordination, protect the live radio service and make the station's existing productions easier to organize and broadcast.

---

## Technical References

- [MediaCP — Broadcasting with AutoDJ](https://www.mediacp.net/doc/audio-broadcaster-guide/broadcasting-with-autodj/)
- [MediaCP — Media Library](https://www.mediacp.net/doc/user-manual/audio/media-library/)
- [MediaCP — Playlists](https://www.mediacp.net/doc/user-manual/audio/playlists/)
- [MediaCP — Scheduling](https://www.mediacp.net/doc/user-manual/audio/playlists/scheduling/)
- [MediaCP — DJ Manager](https://www.mediacp.net/doc/user-manual/audio/dj-manager/)
- [MediaCP — FTP Media Management](https://www.mediacp.net/doc/audio-broadcaster-guide/managing-media-using-ftp/)
- [Rclone — Google Drive](https://rclone.org/drive/)
- [Rclone — FTP and FTPS](https://rclone.org/ftp/)

## 19. Implementation record — November 27, 2026

The production library is [the supplied Shoutstream Drive folder](https://drive.google.com/drive/folders/1z-Dc0XgGhJ21H9Hz4GPF5dbskKHkGyrs). The complete 20-folder structure in section 4 was created and read back in the station account. The approved source child is `1TsgzZ03eOBgsbxg1lh7rSvIP-Phgea5l`; [Documents and Schedules](https://drive.google.com/drive/folders/1W4Y6QFhKE1uco3gQQo6PDPdhbqNCTieM) is the handover destination. Existing human sharing permissions were retained, so the station owner controls approval; additional submitter/reviewer rights have not been granted. The dedicated `rayan-fm-broadcast-reader@rayan-fm-contact.iam.gserviceaccount.com` identity was granted Viewer (API Reader) access only to the approved child; general access remains Restricted. The Google Drive API is enabled in `rayan-fm-contact`, and the service account has no project IAM roles or domain-wide delegation. An authenticated read returned the approved folder successfully with listing allowed and editing, adding children and sharing denied; the unshared parent returned HTTP 404.

All 12 MediaCP folders in section 5 were created under `RayanFM_Synced`. Existing `Ziad RAHBANI`, `intro`, and `ondemand` folders were preserved. MediaCP displayed **85.67 MB / 10 GB**, **Asia/Dubai**, and **Online DJ** on air. The existing **Night Songs** playlist still had one item, duration **01:11:26**, General Rotation enabled and sequential playback. No live DJ settings, source priorities, existing playlist, or calendar event was changed.

The transfer implementation is in [deployment/broadcast/README.md](../../deployment/broadcast/README.md), with Node/Rclone runners, a gated GitHub Actions cloud workflow, a Linux timer alternative, a 10 GB total-library ceiling, a 1 GB reserve, an 8 GB warning, MP3/AAC selection, source/audio validation, private credential handling and no destructive remote mirroring. The workflow defaults to read-only dry run. The approved categories continue to copy into `RayanFM_Synced`; the additional [06_MediaCP_Library](https://drive.google.com/drive/folders/19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV) folder maps to the entire FTP media root, preserving all relative paths for copies in both directions. Only new files stable for at least five minutes are eligible; existing paths are preserved and conflicts require review. The combined approved and library work shares a maximum of 20 files and 1 GB per run, with a 500 MB per-file limit. The inventory and schedule CSV templates contain no invented approved recordings or program times. The ten playlist mappings are plans only, with Rayan FM prefixes to avoid confusing them with the existing Night Songs playlist.

MediaCP advertises **broadcast.shoutstream.co.uk:2121** for FTP. An authentication-free probe confirmed explicit TLS, but the server supplied only its leaf certificate. Default verification failed with `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. The reviewed official Let’s Encrypt YR2 / cross-signed Root YR / ISRG Root X1 bundle verified through the identical root in Node's built-in trust store; a second probe passed certificate and hostname verification using TLS 1.2, with no credentials sent. The supplemental bundle is applied only to FTPS destination commands; Google Drive keeps its normal trust roots. Shoutstream should still serve its full certificate chain, and the client bundle must be rechecked if the issuer changes after renewal. [Official chain reference](https://letsencrypt.org/certificates/), [Rclone TLS options](https://rclone.org/docs/#ca-cert-stringarray).

**Private connections and full-library verification:** the dedicated read-only Drive connection and existing FTP login are stored in encrypted repository Actions secrets named `BROADCAST_DRIVE_SERVICE_ACCOUNT`, `BROADCAST_FTP_USERNAME` and `BROADCAST_FTP_PASSWORD`. The [initial authenticated inventory-only cloud test](https://github.com/moneersh/RayanRadio/actions/runs/46112933016) passed with one planned recording, 7,435,412 pending bytes and no storage warning. The later [full-library comparison](https://github.com/moneersh/RayanRadio/actions/runs/46113723071) matched the MediaCP library: all four expected top-level folders, 17 files and 85,667,457 bytes. The FTP account's empty root path is verified as the complete library. `BROADCAST_MEDIA_ROOT_VERIFIED` and `BROADCAST_SYNC_APPLY_ENABLED` are enabled.

**Approved-file copy and playback passed:** the [first authenticated apply](https://github.com/moneersh/RayanRadio/actions/runs/46113869796) uploaded one 7,435,412-byte approved recording. MediaCP indexed it with a displayed duration of **03:52**. Its preview changed from Play to Pause and the playback progress control advanced from 12 to 22 before being paused; the control's unit was not independently verified. The on-air source remained **Online DJ**; no live source setting, playlist or broadcast event was changed.

**Bidirectional library connection configured:** following explicit user approval, a dedicated Desktop OAuth client was created for the station account and its credential was stored as the fourth encrypted Actions secret, `BROADCAST_DRIVE_LIBRARY_OAUTH`. OAuth consent is **In production**. This station-user connection is required for uploads into the station's personal My Drive storage. Its Google permission is the full Drive scope; the runner restricts library operations to the configured `06_MediaCP_Library` folder. The existing service account remains a Reader on the approved child only. The `BROADCAST_LIBRARY_SYNC_ENABLED` gate and library-folder variable are configured. The [authenticated bidirectional dry run](https://github.com/moneersh/RayanRadio/actions/runs/46114730306) passed with 18 FTP files totaling 93,102,869 bytes, one newly planned approved Morning recording, and 18 MediaCP-to-Drive imports totaling 93,102,869 bytes. It reported no conflicts, storage warning or unknown modification times. A `Connection_Tests` child folder was created in the Drive library, and `RayanFM_Connection_Test.mp3` was added at 23:03 on November 27, 2026 (America/Denver) for a controlled Drive-library-to-FTP test.

**Both copy directions individually verified:** the [first full apply attempt](https://github.com/moneersh/RayanRadio/actions/runs/46114911392) copied one additional approved recording and imported two `RayanFM_Synced` recordings to the Drive library before failing; it did not finish the legacy import. The later [Drive-library-to-FTP test](https://github.com/moneersh/RayanRadio/actions/runs/46115271478) uploaded `Connection_Tests/RayanFM_Connection_Test.mp3` and verified its FTP readback MD5 against the staged source. That run imported no further recordings. MediaCP indexed the connection-test file at **03:52**; its preview played and the progress control advanced to 30 before being paused. The control's unit was not independently verified. The on-air source and program schedule remained untouched.

**Initial import retry:** a [diagnostic retry](https://github.com/moneersh/RayanRadio/actions/runs/46115693579) measured 20 FTP files totaling 107,973,693 bytes, with 17 legacy recordings totaling 85,667,457 bytes still pending import. It identified Rclone exit 8 at the download max-transfer ceiling for a 5,683,575-byte new Drive file. Commit `c39f9de` bounds each download's read allowance at four times the expected size plus 16 MiB, retains HARD cutoff, disables multithreaded download streams and checks the worst-case private disk requirement. Exact staged size, available MD5 and fresh source checks remain mandatory. This read allowance does not change the distinct 1 GB/20-file media batch budget, 500 MB file limit, 10 GB storage ceiling or 1 GB reserve.

**Full initial copy passed:** the [full initial-copy run](https://github.com/moneersh/RayanRadio/actions/runs/46116172035) succeeded with all 69 isolated tests passing. It imported 18 recordings to Drive and uploaded one new 5,683,575-byte library recording to FTP, with MD5 verification in both directions. No additional approved recording was uploaded. All 19 planned library transfers completed without deferred files, conflicts, waiting files, unsupported files, unknown modification times or a storage warning. Browser readback of the Drive `Ziad RAHBANI` folder showed 17 audio rows. Before copying, FTP held 20 files totaling 107,973,693 bytes. The successful idle run confirmed the final total of 21 files and 113,657,268 bytes.

**Idle repeat run and automation enabled:** the [idle apply](https://github.com/moneersh/RayanRadio/actions/runs/46117239599) passed all 69 tests and confirmed 21 FTP files, 113,657,268 bytes and five top-level directories. Both queues had zero planned files; no recordings were uploaded or imported, and there were no deferred files, conflicts, waiting files, unknown modification times, unsupported files or storage warning. The 21 existing library paths remain marked unverified because FTP inventories do not provide reliable hashes; this idle result does not establish ongoing checksum equality for existing files. Newly created copies were MD5 verified during their actual transfer.

The workflow API reports **Approved broadcast media copy** (`.github/workflows/broadcast-sync.yml`) as **active**. The configured library-folder variable points to `19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV`; `BROADCAST_LIBRARY_SYNC_ENABLED`, `BROADCAST_MEDIA_ROOT_VERIFIED`, `BROADCAST_SYNC_APPLY_ENABLED` and `BROADCAST_SYNC_ENABLED` are all confirmed true. Automatic copying is requested by cron `*/15 * * * *`. A scheduled run has not yet been observed; GitHub can delay scheduled runs, so this is not an exact-time guarantee. This copy schedule is separate from MediaCP's on-air program schedule. No new MediaCP playlist or program event was created. New playlist saves were previously rejected by automatic approval review because MediaCP exposes General Rotation only after saving; approval of the empty-playlist save-first sequence remains pending. The Vue/Cloudflare broadcasting dashboard remains a future phase.

Verification: 69 isolated broadcasting tests cover storage, transport/CA validation, dry-run/apply guards, audio validation, private connection secrets, OAuth callback security, cloud secret isolation, cleanup and bidirectional transfer planning. These tests use mocked media operations. Live checks passed for strict TLS, read-only approved-folder access, complete FTP-root inventory, approved-file uploads, two MediaCP-to-Drive imports, the Drive-library-to-FTP connection test with MD5 readback, both MediaCP preview playback checks and the bidirectional dry run. The full initial library copy passed with MD5 verification of new copies in both directions; the idle apply also passed and automatic copying is enabled. Existing files are preserved without claiming unavailable FTP checksum verification.
