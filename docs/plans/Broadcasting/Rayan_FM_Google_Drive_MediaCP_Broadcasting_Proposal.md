# Rayan FM 90.2 — Google Drive / MediaCP Mirror and Broadcast Scheduling Plan

**Station:** Rayan FM 90.2

**Radio platform:** Shoutstream / MediaCP service 332 / SHOUTcast 2 / Liquidsoap AutoDJ

**Operational stack:** Google Drive, GitHub Actions, Node.js 24, Rclone 1.73.1, FFprobe and verified explicit FTPS

**Future dashboard:** Vue.js and Cloudflare Workers/D1

**Website and CMS:** https://rayanfm.net/ and https://admin.rayanfm.net/

**Configuration revision:** November 28, 2026 (America/Denver)

**Deployment status:** The tracked two-way mirror is operational. Its baseline, 17-check live acceptance and separate zero-change normal-mode run passed on November 28. Recurring execution was enabled and read back at 13:06:15 UTC (06:06:15 America/Denver), with the first subsequent scheduled run not yet observed. The current implementation passes 123 automated tests, including seven document-publisher checks, and the verified checkpoint is revision 10. The configured recurring interval remains 15 minutes. Playlist creation, on-air program events and the CMS broadcasting dashboard remain separate future work.

---

## 1. Executive Summary

Rayan FM uses Google Drive and Shoutstream MediaCP as a connected production audio library. The operational GitHub Actions job tracks changes between the two libraries. It compares the current files with a durable, verified baseline so that additions, deletions, moves, renames and one-sided content updates can be mirrored without treating every missing file as a new upload.

The production pair is:

- [Google Drive — 06_MediaCP_Library](https://drive.google.com/drive/folders/19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV).
- The entire FTP media root of **MediaCP service 332**, preserving relative folder paths.

The separate **03_Approved_for_Broadcast** folder is an intake feed. Each eligible Drive file ID is ingested once into **06_MediaCP_Library/RayanFM_Synced/**, then mirrored to MediaCP. Existing eligible Approved IDs are recorded during cutover so that leaving an original in Approved cannot recreate a production file that was later deleted or renamed. Submissions, review, archive and documents remain outside the mirror.

Initialization records all existing eligible Approved IDs, including any not currently present in production. It does not publish those older intake files. To deliberately publish one after cutover, submit a new Approved copy with a new file ID or add the finalized recording to the production library.

MediaCP playlists and its on-air calendar still determine playback. Mirroring a file does not itself add it to a playlist, schedule a program, disconnect a live presenter or change AutoDJ priorities.

| Setting | Current verified configuration |
|---|---|
| Service | MediaCP 332 |
| Production pair | Drive 06_MediaCP_Library ↔ complete MediaCP FTP media root |
| Recurring interval | 15 minutes, cron `*/15 * * * *`; GitHub may delay execution |
| File stability | New or changed audio must be unchanged for at least five minutes |
| Managed audio | MP3 and AAC; extension case ignored |
| Shared run budget | 20 affected recordings and 1 GB of selected recording bytes; 500 MB per recording |
| MediaCP storage | 10,000,000,000-byte ceiling; 1,000,000,000 bytes reserved; 8 GB warning |
| Durable mirror state | Private Drive **06_MediaCP_Library/.rayan-sync/** |
| Recovery copies | **.rayan-sync/recovery/** in Drive, outside active mirrored audio |
| Conflict policy | Stop for review instead of choosing a winner |
| Last accepted copy-only inventory | 21 audio files, 113,657,268 bytes (113.66 MB decimal), verified November 27 |
| Accepted mirror baseline | Checkpoint revision 1; 21 audio files; FTP usage 113,657,437 bytes including the 169-byte access marker |
| Accepted live mirror test | 17 checks passed; checkpoint revision 10; fixtures cleaned up and an internal idle repeat planned zero changes |
| Current operation | Live test and separate normal-mode idle run accepted; recurring mirroring enabled November 28 at 13:06:15 UTC |

## 2. Existing Rayan FM Infrastructure

### 2.1 Google Drive

The organized production library is [My Drive / Broadcasting / Shoutstream](https://drive.google.com/drive/folders/1z-Dc0XgGhJ21H9Hz4GPF5dbskKHkGyrs).

Existing human access is preserved. The dedicated broadcast-reader service account has Reader access only to the Approved child. A separately authorized station-user OAuth connection provides the write access used inside the two-way library and its private mirror-control area. The OAuth application is In production.

### 2.2 Shoutstream MediaCP

- **Service ID:** 332.
- **Public listener:** broadcast.shoutstream.co.uk:8078.
- **Media management:** https://broadcast.shoutstream.co.uk:2020/controller/Media/332.
- **Verified transfer endpoint:** broadcast.shoutstream.co.uk:2121, explicit FTPS.
- **Verified transfer root:** the FTP account's empty root path, containing the complete media library.
- **Known media-root folders:** RayanFM_Synced, Ziad RAHBANI, intro, ondemand and Connection_Tests.
- **Latest accepted pre-migration inventory:** 21 audio files totaling 113,657,268 bytes. The earlier 85.67 MB figure is the historical pre-copy baseline.
- **Accepted mirror baseline, November 28:** Checkpoint revision 1, 21 audio files and 113,657,437 bytes of FTP usage including the 169-byte access marker.
- **Contracted storage:** 10 GB, independent of Google Drive storage.

### 2.3 Existing live source priorities

| Source | Previously reviewed example priority | Role |
|---|---:|---|
| Morning Show | 50 | High-priority live program |
| Online DJ | 10 | Lower-priority live broadcast |
| AutoDJ | Fallback | Automated content when no live source takes precedence |

The mirror does not modify working stream ports, presenter credentials, mountpoints, source priorities, playlists or calendar events. The existing Night Songs playlist remains separate from the proposed new programming playlists.

## 3. Overall Workflow

```text
Drive / 01_Submissions -> 02_Under_Review -> 03_Approved_for_Broadcast
                                                     |
                                      Once per approved file ID
                                                     v
Drive / 06_MediaCP_Library/RayanFM_Synced
                  |
                  +---- tracked two-way mirror ---- Full MediaCP media root
                                                       |
                                        Staff-managed playlists/events
                                                       |
                                               Liquidsoap AutoDJ
                                                       |
                                             SHOUTcast audio stream
                                                       |
                                        Website and radio applications

Private Drive control area: .rayan-sync/
  checkpoints + pending transaction journal + recovery copies
```

An approved intake file is not a permanent third mirror source. Production moves and deletions are applied to the two production libraries; the consumed-ID ledger prevents an old Approved original from restoring the retired path.

## 4. Google Drive Folder Structure

The submission, review, approval, archive and document structure has been created. The production mirror and its control area extend it as follows:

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
    ├── 05_Documents_and_Schedules/
    └── 06_MediaCP_Library/
        ├── RayanFM_Synced/
        ├── Ziad RAHBANI/
        ├── intro/
        ├── ondemand/
        ├── Connection_Tests/
        ├── .rayan-sync-access
        └── .rayan-sync/
            ├── HEAD.json
            ├── checkpoints/
            ├── journals/
            └── recovery/
```

- **Submissions / Under Review:** Preparation and editorial review; no direct publication through the mirror.
- **Approved for Broadcast:** Finalized MP3/AAC intake. Restrict write permission. A file ID is consumed once; editing or renaming that already-consumed original does not re-ingest it. Use the production mirror for subsequent production changes. A deliberately new Approved copy has a new ID and can be submitted again.
- **Broadcast Archive:** Retained originals outside both active production roots.
- **Documents and Schedules:** Operating guides, inventory templates, approvals and the versioned setup package. The tracked-mirror handover consists of the setup ZIP, START_HERE.txt, VERSION.txt and this proposal. VERSION.txt identifies the committed source revision.
- **MediaCP Library:** The production mirror. New finalized audio can be added here or through MediaCP. Preserve the intended relative path.
- **Mirror control and access marker:** Automation-owned state and recovery data. Do not edit, rename, move or delete these objects. They are excluded from active audio mirroring.

Record file name, title, artist/program, category, duration, language, producer, approval date, rights, expiration date where applicable and intended playlist. File synchronization does not replace editorial approval or MediaCP metadata review.

## 5. MediaCP Folder Mapping

The Approved intake creates production paths under the existing **RayanFM_Synced** tree:

```text
RayanFM_Synced/
├── Music/{Morning,Daytime,Evening,Night}/
├── Recorded_Programs/{Interviews,Cultural_Programs,News}/
├── Jingles/
└── Advertisements/
```

The mirror covers the complete FTP root, including existing station folders. For example:

| Drive production path | MediaCP path |
|---|---|
| 06_MediaCP_Library/intro/Station_ID_v1.mp3 | intro/Station_ID_v1.mp3 |
| 06_MediaCP_Library/RayanFM_Synced/Music/Morning/Song.mp3 | RayanFM_Synced/Music/Morning/Song.mp3 |

Do not create an extra 06_MediaCP_Library directory inside MediaCP. Empty directories are tracked as well as directories containing managed audio. Unmanaged or unsupported files are preserved; a nonempty directory is not purged to force a directory deletion.

Staff can use MediaCP's existing Add Media and folder controls. Review playlist references before deliberately deleting or relocating a production recording, because the corresponding active copy will also change when the mirror applies.

## 6. Tracked Two-Way Synchronization

### 6.1 Hosting and scope

The job runs on GitHub-hosted Ubuntu through [Approved broadcast media copy](../../../.github/workflows/broadcast-sync.yml). It uses Node.js 24, pinned Rclone 1.73.1 and FFprobe. No studio workstation or new cloud VM is required. The older Linux timer is an alternative for the legacy Approved-only job and must not run alongside this mirror.

The mirror applies to eligible MP3/AAC recordings and their directory paths between **06_MediaCP_Library** and the full MediaCP media root. Submission, review, archive and document folders are not mirrored. The integration is implemented externally; it is not a native Google Drive button in MediaCP.

### 6.2 File-operation behavior after cutover

| Action in either production library | Mirrored result |
|---|---|
| Add new eligible audio | Create and hash-verify the corresponding file on the other side |
| Delete a managed recording | Save a verified recovery copy of the surviving counterpart, then remove that counterpart from the active library |
| Move a recording to another folder | Apply the corresponding path change on the other side; retain recovery data |
| Rename a recording | Apply the corresponding name change on the other side |
| Rename or move an ordinary folder | Mirror its managed file paths and reconcile empty directories |
| Update content on only one side | Validate the changed recording, retain the old counterpart in recovery, then apply the update |
| Make conflicting changes on both sides | Report a conflict and stop instead of overwriting a competing version |
| Remove or corrupt mirror state / access markers | Stop; never infer that all missing material should be deleted and never initialize automatically |

Case-only file-name changes use a guarded intermediate move. A case-only **parent-folder** name change is conservatively reported for review. Ambiguous identities or destination collisions also require review. The root containers and the automation's control area are protected; this is not a root-deletion or permanent-erasure service.

Unlike the former copy-only behavior, an intentional production deletion is remembered and is not undone by copying the remaining production file back. Existing Approved originals are also prevented from republishing retired production paths through the consumed-ID ledger.

### 6.3 Persistent state, recovery and interrupted runs

The job stores a scope-bound, checksummed checkpoint and a durable operation journal in private Drive **.rayan-sync/**. The journal is written before active changes and records progress so an interrupted transaction can resume with verified preconditions rather than interpreting its own partial work as new user edits.

Before deleting, moving or replacing an active counterpart, the job retains and verifies its content under **.rayan-sync/recovery/**. FTP removals therefore have a Drive recovery copy; Drive removals use Trash as well as the recovery mechanism. Recovery files are excluded from active mirroring and are retained for operator review. The job does not automatically purge recovery material or empty Trash.

A missing or corrupt checkpoint, inaccessible root, mismatched access marker, stale source or changed destination stops the run. Operators should preserve the control area and investigate the failed run; do not use initialization to erase history or bypass a conflict. Restoring recovery material to an active production path is an intentional new production change and will be mirrored on a subsequent accepted run.

### 6.4 Timing, storage and validation

- Recurring runs are configured every **15 minutes**; GitHub scheduling can be delayed. The five-minute alternative was discussed but has not been selected.
- New or changed source audio must be unchanged for at least **300 seconds** before transfer.
- Approved intake and mirror work share **20 affected recordings / 1 GB of selected recording bytes per run**, with **500 MB per recording**. Deferred work remains tracked for a later run.
- The whole FTP library, including legacy, hidden and non-audio files, counts toward the **10 GB** limit. The job keeps **1 GB reserved** and warns at **8 GB**. Drive free space must also accommodate new files and recovery copies.
- Staged audio is checked with FFprobe and exact size/MD5 validation; source identity and destination conditions are reread before active changes. FTP content hashes are calculated when needed and rechecked for destructive operations.
- A bounded download allowance accounts for Rclone retries and verification reads; it does not increase accepted recording size or the storage budget. Private staging is cleaned after success or failure.
- One GitHub concurrency group and a private transfer lock prevent overlapping automated writers. Current job deadlines and quotas remain enforced.

### 6.5 Private connections and gates

The four encrypted GitHub Actions secrets are:

| Secret name | Purpose |
|---|---|
| BROADCAST_DRIVE_SERVICE_ACCOUNT | Dedicated read-only Approved intake identity |
| BROADCAST_FTP_USERNAME | Existing service-332 transfer account |
| BROADCAST_FTP_PASSWORD | Existing private transfer password |
| BROADCAST_DRIVE_LIBRARY_OAUTH | Station-user OAuth connection for the production mirror and its control area |

No secret values belong in this proposal, the repository, shared guides, frontend variables or logs. The dedicated reader has no project IAM role or domain-wide delegation. The user OAuth provider grant is full Drive scope; runtime operations are restricted to the configured production root. The separate legacy combined Rclone secret must not be configured alongside the three split connection secrets.

| Repository variable | Operational purpose / accepted target |
|---|---|
| BROADCAST_LIBRARY_FOLDER_ID | 19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV |
| BROADCAST_LIBRARY_SYNC_ENABLED | true: provide the authorized library connection |
| BROADCAST_MEDIA_ROOT_VERIFIED | true: complete FTP root comparison accepted |
| BROADCAST_MIRROR_ENABLED | true: use the tracked engine instead of old copy queues |
| BROADCAST_MIRROR_REQUIRED | true: refuse accidental fallback to copy-only behavior |
| BROADCAST_MIRROR_INITIALIZE_ALLOWED | false: the accepted initial baseline is complete; reopen only for a separately controlled procedure |
| BROADCAST_SYNC_APPLY_ENABLED | true: apply accepted mirror operations; false blocks audio apply |
| BROADCAST_SYNC_ENABLED | true: recurring execution enabled after live and normal-mode idle acceptance |

All enabled gates require the exact value true. To pause automation after cutover, use the schedule/apply gates and wait for running jobs to finish; do not disable the mirror-required latch or switch back to the old copy engine.

Explicit FTPS uses **broadcast.shoutstream.co.uk:2121** with certificate and hostname verification. A reviewed official Let's Encrypt supplemental chain is applied only to FTP commands, while Drive retains normal system trust. No certificate-verification bypass is used. The listener port 8078 and management port 2020 are not file-transfer endpoints.

### 6.6 Controlled workflow modes

| Manual mode | Effect |
|---|---|
| dry-run | Read tracking state and inventories, then report planned changes without active remote mutations |
| initialize | Create the first verified baseline, directory alignment and access markers; requires the temporary initialization gate and does not delete active audio |
| apply | Execute the tracked plan with recovery and integrity checks; requires apply and root-verification gates |
| verify-mirror | Run the controlled live fixture tests under an isolated Connection_Tests prefix; requires mirror/apply/root gates and is never selected by cron |

Normal scheduled operation chooses apply or dry-run from the apply gate. It can never initialize a baseline or run fixture tests. Normal operation fails when a baseline is missing rather than silently resetting tracking.

To request a read-only plan from the repository:

```bash
gh workflow run broadcast-sync.yml --ref main -f mode=dry-run --repo moneersh/RayanRadio
```

Initialization is a one-time migration procedure, not a routine error-recovery command. The production switch is accepted only after the verified baseline, live changes in both directions, recovery checks, fixture cleanup and an idle repeat run all pass.

## 7. Creating and Managing MediaCP Playlists

The following is the remaining programming plan. The mirror does not create playlists or change General Rotation. The existing Night Songs playlist is preserved.

**Media folder:** Where audio files are stored.  
**Playlist:** Which tracks or folders MediaCP can select.  
**Schedule event:** When a particular playlist is used.

Open https://broadcast.shoutstream.co.uk:2020/controller/AudioPlaylist/332.

### Suggested playlists

| Playlist | Content | Intended use |
|---|---|---|
| Rayan FM — General Music | Approved general music | Default AutoDJ General Rotation |
| Rayan FM — Morning Music | `Music/Morning` folder | Morning music period |
| Rayan FM — Daytime Music | `Music/Daytime` folder | Daytime rotation |
| Rayan FM — Evening Music | `Music/Evening` folder | Evening rotation |
| Rayan FM — Night Songs | `Music/Night` folder | Overnight music |
| Rayan FM — Recorded Interviews | Approved interviews | Scheduled broadcast |
| Rayan FM — Cultural Programs | Approved cultural shows | Scheduled broadcast |
| Rayan FM — News Bulletin | Current approved news recording | Scheduled bulletin |
| Rayan FM — Station Jingles | Approved station IDs | Jingle/interval playback |
| Rayan FM — Commercial Breaks | Approved sponsors/ads | Advertising periods |

These prefixed names match the disabled playlist-mapping template. They have not been created and do not replace the existing unprefixed Night Songs playlist.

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

These are future operator procedures, separate from the 15-minute file-mirroring timer. No new on-air program event has been created by this integration.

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

The broadcasting dashboard remains future development. The proposed **Broadcasting → Google Drive Media & Scheduling** section at https://admin.rayanfm.net/ can display:

| Feature | Intended information |
|---|---|
| Intake and approval | New submissions, reviewer decisions and once-only Approved intake status |
| Mirror monitor | Checkpoint revision, pending actions, applied moves/deletions, conflicts and recovery references |
| Storage inventory | MediaCP usage, Drive free space and the reserved capacity |
| Playlist directory | Playlist types, referenced folders and missing recordings |
| Schedule calendar | Operator-approved on-air programs and recording windows |
| Current source and history | Supported MediaCP source/events and playback history |
| Alerts | Failed runs, conflicts, missing state and capacity problems |

Vue.js can provide the interface, Cloudflare Workers authenticated backend endpoints and D1 selected approval/audit metadata. The existing GitHub-hosted Node/Rclone mirror remains the file-operation engine. MediaCP remains the playback engine. Do not assume the hosted service exposes every desired management API before checking Shoutstream's supported endpoints and permissions.

## 13. Roles and Responsibilities

| Role | Responsibility |
|---|---|
| CEO | Direction, priorities and major expenditures |
| COO / Technical Operations | Continuity, mirror acceptance and controlled recovery |
| Program Producer | Recordings, metadata and proposed programs |
| Content Reviewer | Quality, rights, suitability and approval |
| Digital Platforms Developer | Mirror maintenance, private connections and future dashboard |
| Studio Operator | Daily playlists, live handovers and review of production moves/removals |

Production-folder edit access now includes the ability to initiate a mirrored change. Restrict it accordingly. Staff do not need streaming secrets or repository-secret values to prepare recordings.

## 14. Monitoring and Quality Assurance

Current monitoring is the GitHub workflow's status and aggregate job summary: operation counts, checkpoint revision, conflicts, transfer bytes, storage warnings and bounded failure diagnostics. Credentials and per-file paths are not printed. Private staging and local detailed reports are removed from the ephemeral runner; the durable checkpoint, pending journal and recovery copies remain in private Drive.

The future CMS can summarize these results and selected history. Automatic external notifications and a complete persistent per-recording dashboard have not been implemented by the current job. Operators should inspect failed workflow runs and use MediaCP Stream Events / Log Manager for broadcast diagnosis. A mirror failure must not disconnect the existing radio source.

## 15. Security and Broadcast Continuity

- Keep submission/review/archive/document areas outside the active production pair.
- Preserve the read-only Approved identity and the separate, explicitly authorized production OAuth connection.
- Keep private credentials in encrypted Actions secrets and private runtime files; never in frontend code or shared documents.
- Preserve checkpoints and access markers. Missing state or inaccessible roots stops synchronization.
- Retain verified recovery copies before active removal, replacement or relocation; do not automatically purge them.
- Recheck source and destination conditions before changes; conflicting edits require review.
- Keep a single automated writer and preserve the MediaCP quota reserve.
- Review playlist references when deliberately changing production paths. The file mirror does not rewrite program schedules or live-source priorities.
- Confirm rights and editorial suitability before material is aired.

## 16. Implementation Phases and Current Status

| Phase | Status |
|---|---|
| Production folder organization | Completed; submission, review, Approved, archive, documents and production mirror areas exist |
| Private connections and secure transport | Completed; the existing authorized credentials support the tracked mirror |
| Original copies and playback | Completed November 27; both directions, preview playback and zero-copy repeat verified |
| Tracked mirror implementation | Implemented with checkpoint, journal, recovery, once-only Approved intake and 116 accepted cloud mirror tests; the full suite now includes seven document-publisher checks |
| Initial mirror baseline | Accepted November 28 at checkpoint revision 1; one missing recording aligned to FTP, with no active deletions or moves |
| Isolated live acceptance | Passed November 28: 17 checks, verified recovery and fixture cleanup, zero-change internal idle repeat |
| Normal-mode idle acceptance | Passed November 28 at checkpoint revision 10; zero planned or applied changes, conflicts or warnings |
| Recurring mirror cutover | Enabled and read back November 28 at 13:06:15 UTC; configured interval remains 15 minutes; first post-activation cron run not yet observed |
| New playlists and on-air event tests | Future operator work; existing playlist/source preserved |
| Vue.js/Cloudflare broadcasting dashboard | Future development |

## 17. Acceptance Criteria

### File-mirror acceptance

- Both configured roots and access markers are verified and the initial common tree has a valid durable baseline.
- Additions, deletions, moves, renames and one-sided updates behave correctly in both directions within the managed scope.
- Old Approved IDs cannot restore production material that was removed or renamed.
- Conflicts and changed preconditions stop the affected operation rather than selecting a winner.
- Recovery copies are verified before removal and remain excluded from the active libraries.
- Interrupted transactions can resume safely; missing or corrupt state never triggers automatic reinitialization.
- Audio, quota, batch, private-staging and single-writer checks remain effective.
- Isolated live fixtures are cleaned up, an idle repeat makes no duplicate changes and all applicable tests pass.
- Recurring execution is enabled only after these live checks. Its cadence is configured rather than guaranteed to run at an exact second.

### Separate broadcast-programming acceptance

- The intended General Rotation and program playlists contain the correct recordings.
- A scheduled program is heard in an approved test window with the chosen timezone and source handover model.
- Morning Show, Online DJ and AutoDJ retain the agreed priority behavior.
- These program tests do not count as completed merely because a file mirror is operational.

## 18. Remaining Work and Operating Direction

The baseline, 17-check live mirror test and separate normal-mode idle run are accepted. The required-mirror latch, apply and recurring execution are enabled for the existing 15-minute workflow. Keep the initialization gate disabled in routine operation and review the first scheduled run after activation. Refresh the four-file Drive handover from a committed documentation revision using the manual **Refresh broadcast setup documents** workflow and its publish input. That publisher verifies uploaded sizes and MD5 hashes in the fixed Documents and Schedules folder through the existing encrypted station OAuth connection.

The next independent work is program playlist design, approved calendar events and a controlled live/AutoDJ handover test. Develop the CMS broadcasting view afterward using supported APIs and the established mirror reports. The existing stream, presenter connections and source priorities remain unchanged throughout this file-management project.

## 19. Historical Copy-Only Acceptance — November 27, 2026

These results establish the previous deployment and its pre-migration inventory. They do not prove the new deletion/move engine has passed live acceptance.

| Verification | Recorded result |
|---|---|
| [Full FTP-root comparison](https://github.com/moneersh/RayanRadio/actions/runs/46113723071) | Four known root folders, 17 legacy audio files and 85,667,457 bytes matched MediaCP's displayed baseline |
| [First Approved copy](https://github.com/moneersh/RayanRadio/actions/runs/46113869796) | One 7,435,412-byte recording uploaded; MediaCP indexed 03:52 and its preview advanced before being paused |
| [Full initial two-way copy](https://github.com/moneersh/RayanRadio/actions/runs/46116172035) | 18 Drive imports and one 5,683,575-byte FTP upload; newly created library copies MD5-verified |
| [Idle repeat](https://github.com/moneersh/RayanRadio/actions/runs/46117239599) | 21 audio files, 113,657,268 bytes, five media-root directories; zero planned or copied files and no reported conflicts/warnings |
| Browser readback | 17 Ziad RAHBANI recordings visible in Drive; both the Approved recording and separate connection-test recording played in MediaCP preview |
| Historical automated tests | 69 tests passed for the copy-only deployment |

The previous idle inventory did not establish fresh checksum equivalence for existing FTP paths because FTP provides no native content hashes. The tracked engine calculates the hashes it needs for its baseline and destructive-operation checks. The bounded retry allowance introduced in commit c39f9de remains in place without increasing accepted media or storage budgets.

The existing Night Songs playlist, its General Rotation settings and the on-air source were preserved. No new MediaCP program event or playlist was created. The [Documents and Schedules folder](https://drive.google.com/drive/folders/1W4Y6QFhKE1uco3gQQo6PDPdhbqNCTieM) is the fixed destination for the four-file mirror handover, including this proposal. Its publisher packages committed source, excludes credentials, preserves existing file identities and verifies each uploaded file. The latest upload receipt is recorded in implementation-status.json.

## 20. Tracked-Mirror Migration — November 28, 2026

The user requested mirroring of deletions, moves and renames. Scheduled copying and audio apply were initially paused to prevent the old copy queues from restoring paths during migration. The tracked planner, runtime, workflow gates and isolated verification harness were introduced in commit c5473c8, with subsequent validation fixes. **123 automated tests pass**, including seven checks for the separate document publisher.

| Verification | Confirmed result / current state |
|---|---|
| [Initial tracked baseline](https://github.com/moneersh/RayanRadio/actions/runs/46142562432) | Successful; checkpoint revision 1 and 21 audio files. One missing 7,435,412-byte recording was copied from Drive to FTP to align the initial union. No deletions, moves, conflicts or storage warnings. FTP usage is 113,657,437 bytes including the 169-byte access marker. |
| [Controlled live mirror verification](https://github.com/moneersh/RayanRadio/actions/runs/46145241662) | Successful at 13:02:16 UTC: 17 checks passed. Two copies, one in each direction; four moves including two same-folder renames; one deletion from Drive and one from FTP; six verified recovery copies; zero conflicts. Test fixtures were cleaned up. Checkpoint revision 10; FTP usage 113,657,437 bytes; no storage warning. |
| Live test's final idle repeat | Zero planned operations, deferred work or transfer bytes, with no retired material restored. |
| [Separate normal-mode idle verification](https://github.com/moneersh/RayanRadio/actions/runs/46147682071) | Successful at 13:05:14 UTC; all 116 cloud tests passed. Checkpoint revision 10; FTP usage 113,657,437 bytes. All copy, deletion, move, rename, recovery, Approved-ingest, planned, deferred and transfer-byte counts were zero, with no conflicts or storage warning. |
| Operational gates and recurring activation | Mirror enabled and required, library connection enabled, media root verified and apply enabled. Initialization is disabled. Recurring execution was enabled and all final variables read back at 13:06:15 UTC (06:06:15 America/Denver). The workflow is active with cron `*/15 * * * *`; its first post-activation scheduled run has not yet been observed. |

The tracked mirror has passed its live acceptance and is enabled for recurring operation. Refer to [implementation-status.json](../../../deployment/broadcast/implementation-status.json) for the recorded deployment evidence and [the operator guide](../../../deployment/broadcast/START_HERE.txt) for the operating gates.

## Technical References

- [MediaCP — Broadcasting with AutoDJ](https://www.mediacp.net/doc/audio-broadcaster-guide/broadcasting-with-autodj/)
- [MediaCP — Media Library](https://www.mediacp.net/doc/user-manual/audio/media-library/)
- [MediaCP — Playlists](https://www.mediacp.net/doc/user-manual/audio/playlists/)
- [MediaCP — Scheduling](https://www.mediacp.net/doc/user-manual/audio/playlists/scheduling/)
- [MediaCP — DJ Manager](https://www.mediacp.net/doc/user-manual/audio/dj-manager/)
- [Rclone — Google Drive](https://rclone.org/drive/)
- [Rclone — FTP and FTPS](https://rclone.org/ftp/)
