# Tracked Google Drive ↔ MediaCP mirror

For the private CMS queue, progress and recent results view, see [Transfer monitor](TRANSFER_MONITOR.md).

This deployment manages the Rayan FM service **332** audio library. The production pair is [06_MediaCP_Library](https://drive.google.com/drive/folders/19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV) in Google Drive and the complete MediaCP FTP media root. Relative paths are preserved. The reviewed root layout maps Drive `06_MediaCP_Library/Music/Fairuz/example.mp3` to MediaCP `Music/Fairuz/example.mp3`.

## Root layout migration completed December 3 2026

**Root migration complete; automatic mirroring resumed.** Root intake uses `destinationDirectory: ""`. Media Tracks **Home** contains exactly **Advertisements, Jingles, Music and Recorded_Programs**; the same four content branches exist at the Drive production root. All 13 regular playlists plus jingle rule 241 have verified links to their reviewed root folders. MediaCP indexes all **17** new-ID backup copies in `Music/General`, with **01:11:26** total duration and **85.67 MB** root storage displayed. Playlist **1818** was independently read back at `/Music/General`, with shuffled playback, weight **5** and General Rotation enabled. At **09:23:49 Asia/Damascus**, the interface showed **24/7 AutoDJ on air**, playing a restored Topic track, with 40 listeners. Four files not initially indexed were imported through MediaCP's normal interface. Scheduled synchronization is enabled again with `BROADCAST_SYNC_ENABLED=true`; the gate was read back after restoration. Retain the existing checkpoint, intake ledger, recovery data and access markers.

The first root apply copied **17 files / 85,667,457 bytes** without moves or deletions, then stopped at the concurrent-change check before publishing its checkpoint. The narrow convergence correction merged in [PR 3](https://github.com/moneersh/RayanRadio/pull/3) at `df679cd7c8e6b03007f4003342b6d42ca1cb9c7c`; all **133** broadcast tests passed locally and in CI. It accepts an already matching new-ID copy only when the exact Drive and FTP paths, sizes and MD5 hashes agree, while keeping unresolved rename/delete safeguards and journal validation. [Recovery apply 47280290666](https://github.com/moneersh/RayanRadio/actions/runs/47280290666) succeeded, finished the completed journal and saved **checkpoint 13**, with **zero active file operations and zero conflicts**. [Fresh full comparison 47280761382](https://github.com/moneersh/RayanRadio/actions/runs/47280761382) then succeeded at checkpoint **13**, with **zero planned operations, conflicts or deferred work** and verified FTP usage of **85,667,626 bytes** including the 169-byte access marker. It performed a full inventory; this was not a pending-journal early return.

The native bilingual operating guide and its 16-page PDF now describe the root folders and 17-track backup. The native weekly Sheet was checked against its original: exactly **six approved content edits**, with **zero unexpected content changes and zero formatting differences**. Eight archive folders were moved into the [new archive container](https://drive.google.com/drive/folders/1d4M9bbxevHHLem_m9JvpXJTLZQTRQn8-) under the requested [Broadcast_Archive](https://drive.google.com/drive/folders/1i7trrvZ9jHjQxq9vwu7Ka55kz_d-hpne), preserving their original folder IDs; the source is verified empty. Archive material remains outside the active mirror.

The target folders directly under Media Tracks **Home** are:

```text
Music/
  General/
  Fairuz/
  Lebanese_Variety/
  Mountain_Heritage/
  Modern_Tarab/
  Gulf/
  Classic_Tarab/
Recorded_Programs/
  Morning_Show/
  Legal_Current/
  Sawt_Al_Suwayda/
  Rababah_Abu_Talal/
  Anqeed_Nabati_UNCONFIRMED/
Advertisements/
Jingles/
  Station_IDs/
```

The existing music playlist IDs are General Rotation **1818**, Fairuz **1832**, Lebanese Variety **1833**, Mountain Heritage **1834**, Modern Tarab **1835**, Gulf **1836** and Classic Tarab **1837**. Recorded programme IDs **1838–1842** correspond in order to the five programme folders above. Advertisements is playlist **1843**; Station IDs is jingle rule **241**. Exact names, verified root paths and remaining content-activation status are in [playlist-mappings.csv](templates/playlist-mappings.csv).

The saved **5–11 December 2026** calendar uses **Asia/Damascus** and contains **147 occurrences** from 27 rules. Every occurrence is configured to select playlist **1818** as backup; the genre/programme labels are intended targets, not activated audio assignments. Reconnecting folders does not change those event selections. The restored General Rotation backup is verified as described above. Keep category/programme/ad playlists out of General Rotation until deliberately needed; use one-pass playback for recorded programmes and ads when activating their events.

The migration transaction is complete, the fresh comparison is clean and scheduled mirroring has resumed. Genre and programme folders are ready for approved audio but remain empty; their event assignments still use the verified General backup. A future direct move of a tracked Drive file after its old FTP copy was deleted can produce `delete_vs_rename`; recover by making verified new-ID copies at the intended root path and reviewing the resulting plan. Do not reinitialize tracking or purge retained recovery copies.

## Earlier operating checks — December 3, 2026

The live explicit-FTPS handshake on port **2121** passed with certificate and hostname verification enabled. The current server certificate is valid through **February 27, 2027**. An initial authenticated [dry run 47266895074](https://github.com/moneersh/RayanRadio/actions/runs/47266895074) read checkpoint revision **10** and found **13 planned operations** without conflicts or deferred work. The [diagnostic dry run 47267591864](https://github.com/moneersh/RayanRadio/actions/runs/47267591864) confirmed that all 13 were missing-folder creations, with zero file copies, removals, moves or directory removals.

[Checked apply 47267922847](https://github.com/moneersh/RayanRadio/actions/runs/47267922847) completed successfully at **04:48:27 UTC on December 4** (December 3 in America/Denver), synchronized the 13 missing directories and saved **checkpoint revision 11**. The job did not copy, remove or move audio files; FTP usage remained **113,657,437 bytes**, and no conflict or storage warning was reported. The run summary exposes fixed operation-type totals, the target side of pending file/folder removals and delete/rename/replace operation totals, while retaining private recording paths and credentials on the runner. All **125 broadcast tests** pass locally and in [cloud verification 47271427376](https://github.com/moneersh/RayanRadio/actions/runs/47271427376).

A subsequent [diagnostic comparison 47271434827](https://github.com/moneersh/RayanRadio/actions/runs/47271434827) found one Drive-initiated audio deletion and four folder removals waiting to propagate to FTP. The station's Drive session independently showed the four old music folders in Trash. [Checked apply 47271673848](https://github.com/moneersh/RayanRadio/actions/runs/47271673848) then succeeded at **05:13:19 UTC on December 4**, saved one verified recovery copy before removing the FTP recording, completed the folder cleanup and saved **checkpoint revision 12**. FTP usage was **106,222,025 bytes**, with no conflicts or storage warning.

[Final read-only comparison 47272321900](https://github.com/moneersh/RayanRadio/actions/runs/47272321900) passed at **05:15:31 UTC on December 4** (**22:15:31 America/Denver on December 3**), confirming checkpoint revision **12** with **zero pending operations, deferred work, planned transfer bytes or conflicts**. FTP usage remained **106,222,025 bytes**, with no storage warning. The authenticated apply verified an FTP-to-Drive recovery transfer before removal, and the follow-up comparison confirmed convergence.

At these earlier checks the workflow and mirror/apply gates were enabled, while initialization remained disabled. [Scheduled run 47110016134](https://github.com/moneersh/RayanRadio/actions/runs/47110016134) successfully completed normal apply on December 3 at 12:54 UTC with no pending operations at that observation. Scheduled-run history has been irregular despite the enabled 15-minute trigger. The configured cadence is offset to minutes **7, 22, 37 and 52** each hour to avoid the busiest shared scheduling times; GitHub still does not guarantee exact timing and can delay or drop queued scheduled jobs. Scheduled execution has resumed after the successful checkpoint-13 recovery and fresh comparison described above. [GitHub scheduling guidance](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

## Original activation evidence — November 28, 2026

The tracked baseline completed successfully in [run 46142562432](https://github.com/moneersh/RayanRadio/actions/runs/46142562432), saving **checkpoint revision 1**. Initialization aligned one missing FTP recording from Drive, copying **7,435,412 bytes**, with **no deletions**. The verified FTP tree held **21 audio files**, plus the **169-byte access marker**, for **113,657,437 bytes total (113.66 MB decimal)**. This is a recorded snapshot, not a live inventory.

The tracked mirror was activated for deletions, moves, renames and one-sided content updates. **Apply and the recurring 15-minute schedule were enabled; the initialization gate was closed.** All **123 automated tests** passed, including seven document-publisher policy checks. The activation variables were read back at **13:06:15 UTC on November 28, 2026 (06:06 America/Denver)**. Check [implementation-status.json](implementation-status.json) for the recorded activation evidence. At that checkpoint the first scheduled run had not yet been observed; later scheduled-run evidence is recorded above.

[Live verification run 46145241662](https://github.com/moneersh/RayanRadio/actions/runs/46145241662) passed **17 checks** at **13:02:16 UTC on November 28, 2026**. Generated test audio verified two copies (one each direction), four moves including two renames, one deletion initiated in each library, and six verified recovery copies. There were no conflicts. All active test fixtures were cleaned up, and the harness's final idle pass performed no actions or restoration. Existing station recordings were not disposable test material.

[Normal production apply run 46147682071](https://github.com/moneersh/RayanRadio/actions/runs/46147682071) then passed at **13:05:14 UTC**, confirming an idle library with **zero operations, planned transfers, deferred work or conflicts**. It retained **checkpoint revision 10**, FTP usage of **113,657,437 bytes** and no storage warning. The recurring gate was enabled after this confirmation.

The deployment retains the verified Google Drive reader, station-user OAuth and explicit FTPS connection. No new playlist, General Rotation setting, DJ priority or on-air program event is created by the mirror.

## What mirrors

| Change in either production library | Tracked result |
| --- | --- |
| Add a finalized MP3/AAC recording | Copy it to the corresponding missing path. |
| Edit the content at an existing path on one side | Preserve a recovery copy of the previous counterpart, then apply the changed recording. |
| Delete a tracked recording | Preserve the surviving counterpart in Drive recovery, then remove its active-library copy. |
| Move or rename a recording | Move the counterpart to the matching path, or copy the new path before retiring the old one when a stable identity is ambiguous. |
| Add or remove an empty directory | Create or remove the matching empty directory. Nonempty directories are not recursively purged. |
| Edit both sides differently, edit versus delete, or rename the same recording differently | Stop with a conflict; preserve the versions for review instead of choosing a winner. |

New or changed recordings must be unchanged for at least **five minutes**. The active workflow requests a run every **15 minutes**, subject to GitHub delays. No five-minute schedule has been enabled.

Normal folder moves and renames are reflected through their tracked contents and directory changes. Case-only file-name changes use a protected temporary hop. A case-only **parent directory** name change is currently held as a conflict for review, rather than risking duplicate or mismatched directory trees.

The managed scope is eligible MP3/AAC audio and its directory structure. Shortcuts, hidden/control paths, incomplete names and unsupported file types do not become production audio. Root containers, credentials, the control directory and access markers are outside user-content mirroring.

**A mirror deletion is not a purge of all retained copies.** Recovery copies and Approved originals remain available. The mirror does not update MediaCP playlist references automatically: moving or removing a recording used by a playlist can affect playback. Operators should review those references before changing used material.

## Approved is a one-time intake feed

The original [Approved folder](https://drive.google.com/drive/folders/1TsgzZ03eOBgsbxg1lh7rSvIP-Phgea5l) remains a separate editorial intake area. Its existing categories are unchanged.

A new eligible Approved Drive file ID is submitted once into the production pair at its reviewed category-relative path, for example `Music/Fairuz/episode.mp3`. The deployed `destinationDirectory: ""` selects this root layout; the legacy `RayanFM_Synced` value remains supported for older deployments. `mediaRoot`, remote identities and the paired Drive root are unchanged. The durable ledger remembers the file ID even after the production recording is moved, renamed or retired. The reader does not alter the original Approved file, and an old consumed original cannot recreate a production path that the mirror removed.

In root mode, new Approved audio must be under the exact schedule folders listed above, including `Jingles/Station_IDs`. Old `Music/Morning`, `Daytime`, `Evening`, `Night`, `Recorded_Programs/Interviews`, `Cultural_Programs`, `News` and broad `Jingles` paths are not new-intake targets and cannot recreate removed categories. Place a newly approved recording in its intended reviewed category. Existing consumed Approved IDs stay consumed; moving or editing an old original is not a resubmission.

At the first tracked baseline, **all existing eligible Approved IDs are marked consumed**, including items whose original target no longer exists. This avoids republishing material from before tracking existed. If an unpublished pre-cutover item should be introduced later, explicitly make a new Approved copy with a new Drive file ID, or add finalized material directly to 06_MediaCP_Library.

Editing or moving an already consumed Approved original is not a command to change the production library. Make ongoing production changes in the two-way area or MediaCP. Submissions, review, archive and document folders remain outside the mirror.

## Persistent tracking and recovery

The mirror needs its last common tree to distinguish a deletion from a new addition. Ephemeral GitHub runner files alone are insufficient.

- Drive 06_MediaCP_Library/.rayan-sync/ holds immutable checkpoint generations, transaction journals, a SHA-256-checked HEAD pointer and recovery data.
- The .rayan-sync-access marker exists at both paired roots. Its content binds the job to the intended service, folder, endpoint and media root.
- Each transaction journal is persisted and read back before mutations. Interrupted work resumes from that journal with source and destination preconditions checked again.
- A pending FTP filename rename can follow a later filename change in the same Drive folder only when one file has the original Drive ID, size and MD5, the source is stable, the original FTP file still matches, and both intended FTP destinations are absent. The amended plan is saved as a new verified journal generation before the move. Completed operations and prior generations stay intact; changed content, directory relocations, collisions and an already-moved FTP source stop the repair.
- Before removing, replacing or moving a production counterpart, its prior content is preserved and verified under .rayan-sync/recovery/<transaction>/<side>/<original-path> in Drive.
- When the exact expected bytes already exist in Drive, recovery uses a copy within that Drive library and verifies its hash and receipt. FTP content is still checked before and after backup and after a move. Other FTP recovery copies use verified local staging.
- Recovery copies are excluded from active mirroring and are not automatically purged. They consume the station's Google Drive quota, not the MediaCP 10 GB allowance.
- Missing markers, missing or damaged checkpoints, changed scope, inaccessible roots, unknown file hashes or conflicting edits stop the job. An unavailable source is not interpreted as an empty library.
- Initialization is a separate manual mode. Normal scheduled runs never silently reset the baseline or resynchronize from scratch.

Do not delete, move or rename .rayan-sync, .rayan-sync-access or their control files. Do not clear a pending journal to make an error disappear. Keep the saved generations and recovery copies while investigating.

The SHA-256 checks detect inconsistent/corrupted stored control data; they are not a claim of cryptographic authorization against a Drive owner who can rewrite both data and its pointer.

## Storage, batch and integrity limits

| Limit | Value |
| --- | --- |
| Contracted MediaCP ceiling | 10,000,000,000 bytes |
| Reserved MediaCP space | 1,000,000,000 bytes |
| Working upload allowance | 9,000,000,000 bytes |
| Storage warning | 8,000,000,000 bytes, including planned uploads |
| Maximum recording | 500,000,000 bytes |
| Shared copy and recovery allowance | 20 affected files and 1,000,000,000 bytes of active copies plus recovery copies per cloud run |
| File stability | 300 seconds |
| Requested recurring interval | 15 minutes |

All FTP files, including legacy and control files, count toward destination storage. Drive free space is checked before imports and recovery copies. Google Drive storage does not enlarge the Shoutstream allocation. Deferred work is reconsidered in a later run.

The 1 GB recording budget includes recovery copies for moves, deletions and replacements; repeated verification and retry reads have separate bounded allowances. Active-copy counts and bytes remain separate from recovery bytes in the Actions summary. Each staged download has a HARD accounting limit of four times the expected size plus 16 MiB, with multithreaded reads disabled. Private disk checks reserve the worst-case allowance plus verification space. A finished recording must still have its exact expected size, match its MD5, pass the restricted MP3/AAC FFprobe check and pass a fresh-source check.

Baseline initialization downloads FTP content hashes and verifies matching audio paths, sizes and MD5 before saving the common tree. A controlled initialization can first align eligible recordings that exist on only one side by copying them to an absent destination; it does not overwrite or delete existing recordings. Later runs can reuse an FTP hash only while its tracked size and modification time are unchanged; destructive victims are checked again before mutation. This is not a claim that every unchanged file is re-downloaded on every run.

One automated writer is allowed. The workflow concurrency group and private run lock prevent overlapping jobs, but do not make concurrent manual writes atomic with FTP renames. Source changes, restored deletions and changed destinations are checked again before destructive operations.

## Current cloud configuration

The workflow is [Approved broadcast media copy](../../.github/workflows/broadcast-sync.yml), running Node.js 24 on GitHub-hosted Ubuntu. It uses installed FFmpeg/FFprobe and unzip when available, with a bounded fallback to Ubuntu's official packages. APT update/install each have a 180-second timeout and 10-second kill grace. Rclone **1.73.1** still comes from its official HTTPS archive, pinned to SHA-256 e9bad0be2ed85128e0d977bf36c165dd474a705ea950d18e1005cef98119407b. Each download attempt has a 20-second connection timeout and 120-second total timeout, with at most two retries.

| Setting | Role / current state |
| --- | --- |
| BROADCAST_LIBRARY_FOLDER_ID | 19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV |
| BROADCAST_MEDIA_ROOT | Empty: the FTP account root is the entire media library |
| BROADCAST_MEDIA_ROOT_VERIFIED | true; required for mutation |
| BROADCAST_LIBRARY_SYNC_ENABLED | true; enables the paired library connection |
| BROADCAST_MIRROR_ENABLED | true; selects tracked mirroring instead of the old copy-only path |
| BROADCAST_MIRROR_REQUIRED | true; prevents falling back to the old copy-only behavior after migration |
| BROADCAST_MIRROR_INITIALIZE_ALLOWED | false; closed after successful baseline initialization |
| BROADCAST_SYNC_APPLY_ENABLED | true; permits checked manual and scheduled mutations |
| BROADCAST_SYNC_ENABLED | true, read back after successful checkpoint-13 recovery and fresh comparison; configured 15-minute trigger at minutes 7, 22, 37 and 52 |

The required-mode latch is intentional. If mirror mode or the library connection is missing while BROADCAST_MIRROR_REQUIRED is true, the cloud job fails before it can fall back to a copy-only queue and restore retired material.

Four encrypted Actions secrets hold the existing private connections:

| Secret | Content |
| --- | --- |
| BROADCAST_DRIVE_SERVICE_ACCOUNT | Dedicated Approved-reader JSON key |
| BROADCAST_FTP_USERNAME | Existing MediaCP FTP account |
| BROADCAST_FTP_PASSWORD | Existing raw FTP password |
| BROADCAST_DRIVE_LIBRARY_OAUTH | Station-user Desktop OAuth client and offline refresh-token JSON |

Do not print their values, put them in frontend variables or commit them. The legacy BROADCAST_RCLONE_CONFIG alternative must not be mixed with the separate reader/FTP secrets.

The service account remains Reader only on Approved, with no project roles or domain-wide delegation. The separately authorized station-user OAuth grant has full Drive scope, while runtime operations are restricted to the configured production folder and its private control/recovery area. OAuth consent is In production. [Google Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth), [Google service-account storage limitation](https://developers.google.com/workspace/drive/api/guides/handle-errors#storagequotaexceeded).

Private runtime configuration uses a 0700 directory and 0600 files and is removed after the job. Rclone password obscuring is not encryption. Credential tools use stdin rather than command-line password arguments.

## Transport and endpoint

MediaCP service 332 advertises **broadcast.shoutstream.co.uk:2121**, using explicit FTPS. Listener port 8078 and administration port 2020 are not transfer endpoints.

The server supplied an incomplete certificate chain. The bundled official Let's Encrypt YR2 → cross-signed Root YR → ISRG Root X1 chain is verified against the identical root in Node's built-in trust store before use. It is passed only to FTP processes; Google Drive retains normal system trust. Certificate and hostname verification remain enabled. See [public CA metadata](public-ca/chain-metadata.json).

Do not use plaintext FTP, no-check-certificate options, global custom-trust environment overrides or an unverified SFTP host key. If the provider changes the certificate issuer or account root, recheck transport and scope rather than bypassing validation.

## Initialization and live acceptance

The one-time initialization and live acceptance are complete. Only a manual main-branch dispatch with the temporary initialization gate may initialize tracking. Initialization refuses an existing baseline, verifies media hashes, copies eligible one-sided recordings only to absent destinations, prepares the shared directory tree and access markers, and saves the first durable checkpoint. Differing existing versions require review.

The completed cutover followed these steps:

1. Paused future scheduled runs and apply, then verified the library roots, inventories, secure transport, storage and private connections.
2. Temporarily permitted manual initialization. Run 46142562432 completed the baseline, access markers and checkpoint revision 1; the initialization gate was then closed.
3. Reviewed the dry-run plan and enabled controlled apply.
4. Ran verify-mirror in run 46145241662 using generated audio beneath a dedicated Connection_Tests/Mirror_Validation_<id> prefix. All 17 checks passed, including adds, deletions, moves, renames, recovery, active-fixture cleanup and a zero-action repeat in both directions.
5. Confirmed a separate normal production apply was idle in run 46147682071.
6. Enabled the recurring gate and read back the final variables at 13:06:15 UTC. Mirror-required and mirror-enabled remain true. The first scheduled execution had not been observed at that checkpoint; subsequent successful scheduled runs are now confirmed.

Manual CLI equivalents use the same checked workflow:

    gh workflow run broadcast-sync.yml --repo moneersh/RayanRadio --ref main -f mode=dry-run
    gh workflow run broadcast-sync.yml --repo moneersh/RayanRadio --ref main -f mode=apply

Choose initialize only during the controlled migration. A missing or damaged baseline after activation requires operator recovery, not a new initialize run.

GitHub requests the active recurring job every 15 minutes and may delay it. The copy schedule is not the MediaCP program calendar. After 25 minutes the mirror finishes its current operation group, retains its durable pending journal and returns `deferred-run-budget` before starting another group or the final checkpoint verification. The next apply resumes that journal before considering new work. A replacement's removal and copy stay in the same group. Initialization is separate and does not use this pause. The workflow's 50-minute timeout and each mirror invocation's 35-minute hard deadline still bound stalled jobs; a single slow operation can reach that deadline. Pushes and pull requests run isolated tests only and cannot start a media mutation.

Normal apply can take several minutes even for a batch of empty folders. Each operation rechecks access markers and source intent, then saves and reads back journal/checkpoint progress. These checks use fresh Rclone sessions. Detailed per-file progress stays private, so a quiet transfer step is not by itself evidence of failure; use the final aggregate result and a subsequent dry run to confirm convergence.

## Monitoring, conflicts and restoration

GitHub summaries contain aggregate operation counts, recovery counts, checkpoint revision, quota state and allowlisted failure categories. Credentials and individual recording paths are kept out of public logs. Cloud staging/report files are ephemeral; checkpoint generations, journals and recovery copies persist privately in Drive.

`mirror_file_changed_during_run` includes a bounded `mirrorFailurePrecondition` with the side and reason: `missing_file`, `not_file`, `size_mismatch`, `identity_mismatch`, `hash_mismatch` or `modification_time`. These checks preserve the original identity and bytes; they do not choose a new source version. A filename may have changed again while a journal was pending. Rerunning an older GitHub Actions run continues using its original commit, so source fixes require a new run after the updated code reaches main.

For a conflict or failed operation, pause future apply runs, retain the control data, inspect the failure category and compare the affected versions through an authorized operator session. Rerun only after the conflict or unavailable root is resolved. Do not force initialization, choose a blind newest-side winner or purge recovery data.

To restore a retired recording, an authorized operator can copy the wanted verified recovery file into its intended active-library path, then review a dry run and apply it. Recovery is outside active mirroring, so merely retaining a recovery copy does not republish it. Restore to a fresh versioned path if the original path is occupied.

New same-path edits are now eligible to propagate; versioned filenames remain useful for editorial history. Review and update MediaCP playlist references separately when moving or retiring active recordings. No email/SMS alert recipient or CMS synchronization dashboard is configured by this deployment.

The supplied Linux service/timer and standalone sync.mjs remain **legacy Approved copy-only tools**. Do not enable them alongside the tracked cloud mirror: they do not consult its one-time Approved ledger and could restore a retired path.

## Verification and handover

Run the isolated suite with:

    node --test tests/integration/broadcast/*.test.mjs

The mirror acceptance run passed **116 cloud tests**, covering checkpoint validation, three-way change planning, one-time Approved intake, deletion/move preconditions, integrity, recovery, durable journal replay, quotas, transport and private summaries. The [tracked baseline](https://github.com/moneersh/RayanRadio/actions/runs/46142562432), [17-check live mirror acceptance](https://github.com/moneersh/RayanRadio/actions/runs/46145241662) and [normal production idle confirmation](https://github.com/moneersh/RayanRadio/actions/runs/46147682071) passed before recurring mutations were enabled.

Historical copy-only evidence: [full original library copy](https://github.com/moneersh/RayanRadio/actions/runs/46116172035), [original zero-copy repeat](https://github.com/moneersh/RayanRadio/actions/runs/46117239599). The [operator handover folder](https://drive.google.com/drive/folders/1W4Y6QFhKE1uco3gQQo6PDPdhbqNCTieM) holds the deployment package; use the tracked-mirror version of these guides with the current implementation status.

To refresh that folder, manually run **Refresh broadcast setup documents** on main and select publish. It builds the setup ZIP, START_HERE.txt, VERSION.txt and the proposal from the selected committed revision, then verifies their uploaded sizes and MD5 hashes. Its destination is fixed to the handover folder, and its existing station OAuth connection remains in encrypted GitHub Actions secrets. VERSION.txt records the package's source commit. This publisher has a separate manual workflow and no recurring trigger.

The CSV files retain distinct roles: media-inventory.csv records editorial rights/review metadata; schedule-template.csv is a blank planning template; playlist-mappings.csv records the existing playlist/rule IDs, verified root paths and remaining content-activation state. The current saved programme calendar uses **Asia/Damascus** and all 147 occurrences still select backup playlist 1818. The root migration is complete and automatic mirroring has resumed; older activation evidence above remains historical. Transfer automation does not publish programme events.
