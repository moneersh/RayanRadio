# Google Drive ↔ MediaCP broadcast library

This directory contains the private cloud copy jobs for **Rayan FM service 332**: the approved-recording queue and a new two-way library queue. They copy audio files without changing broadcast playlists, General Rotation, live DJ settings or calendar events. Uploading a recording does not put it on air.

The production library is the user-selected [Shoutstream Drive folder](https://drive.google.com/drive/folders/1z-Dc0XgGhJ21H9Hz4GPF5dbskKHkGyrs). The verified **03_Approved_for_Broadcast child** is `1TsgzZ03eOBgsbxg1lh7rSvIP-Phgea5l`; both configuration templates use this ID. The parent folder is not the transfer source. A recording's presence in the approved area is the editorial approval boundary; producers should submit work in `01_Submissions` and a designated reviewer should place approved copies into the approved categories.

The primary two-way area is [**06_MediaCP_Library**](https://drive.google.com/drive/folders/19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV). It represents the **complete FTP media root**, preserving relative folders and names. For example, adding `Jingles/new-v1.mp3` there makes `Jingles/new-v1.mp3` eligible for MediaCP; adding `intro/new-v1.mp3` in MediaCP makes `intro/new-v1.mp3` eligible for this Drive folder. Existing `RayanFM_Synced` content appears under that same subfolder in the two-way area. Do not create another `06_MediaCP_Library` directory inside MediaCP or the Drive folder.

The Approved queue remains one way: Approved categories → MediaCP `RayanFM_Synced`. The library queue subsequently preserves those broadcast copies under Drive `06_MediaCP_Library/RayanFM_Synced`. It never promotes material from the library area into Approved. Files added to submissions, review, archive or documents folders do not become uploads through the two-way queue.

## Verified progress

The [full-root inventory comparison](https://github.com/moneersh/RayanRadio/actions/runs/46113723071) matched MediaCP's four top-level folders and 17 files totaling **85,667,457 bytes**. The [first approved apply run](https://github.com/moneersh/RayanRadio/actions/runs/46113869796) successfully uploaded one **7,435,412-byte** recording. MediaCP indexed it with duration **03:52**; preview playback advanced and was paused after verification, without changing the on-air source. The dedicated Desktop OAuth connection for the two-way folder is stored, and its consent configuration is **In production**.

The [two-way dry run](https://github.com/moneersh/RayanRadio/actions/runs/46114730306) passed with 18 eligible FTP-to-Drive imports totaling **93,102,869 bytes**, all four known roots present, and no storage warnings, conflicts or unavailable timestamps. Both directions were verified individually: [two FTP-to-Drive imports](https://github.com/moneersh/RayanRadio/actions/runs/46114911392) completed before a later failure in that run, and [one library-to-FTP test](https://github.com/moneersh/RayanRadio/actions/runs/46115271478) was hash-verified and indexed in MediaCP at **03:52**, with advancing preview playback that was then paused. An exit-8 transfer-limit failure exposed Rclone retry accounting; commit `c39f9de` adds a bounded read allowance while retaining exact recording-size and hash validation.

The [full initial library copy after that fix](https://github.com/moneersh/RayanRadio/actions/runs/46116172035) **succeeded**: 18 files were imported to Drive, including all 17 legacy recordings and the connection-test copy, and one **5,683,575-byte** user-added library recording was uploaded to MediaCP. All 19 planned copies completed without deferred files, conflicts, waiting files, unavailable timestamps, unsupported files or storage warnings. The Drive browser also showed all 17 legacy audio rows in the imported `Ziad RAHBANI` folder.

The [idle apply check](https://github.com/moneersh/RayanRadio/actions/runs/46117239599) also **passed**, with zero planned or copied files in either direction, zero deferrals/conflicts/skipped eligibility issues and no storage warnings. It measured **21 FTP files across five root directories, totaling 113,657,268 bytes (113.66 MB decimal)**. The 21 existing shared paths remain classified as unverified because FTP supplies no comparable hash; newly created copies were MD5-verified during their copy runs. No ongoing hash equivalence is claimed for those existing paths.

**Automatic copying is enabled.** The root-verification, apply, library and schedule gates are all `true`, the configured library folder is the verified `06_MediaCP_Library`, and the workflow is active. GitHub requests a run every 15 minutes; the first scheduled execution has not yet been observed and GitHub can delay it. Copying, MediaCP playback and the idle-repeat tests are complete. See [implementation-status.json](implementation-status.json) for the recorded evidence and current gates.

## Storage and transfer policy

- The storage ceiling is **10,000,000,000 bytes** (10 GB decimal). **1,000,000,000 bytes stay reserved**, leaving at most 9 GB for current files plus planned copies. Existing legacy folders and non-audio files count toward usage. A larger Google Drive quota does not expand MediaCP storage.
- Plans and reports set `storageWarning` when current plus pending eligible files reach **8,000,000,000 bytes** (8 GB with the default reserve). This local warning appears before the 9 GB upload ceiling; it does not send an external message.
- Only `.mp3` and `.aac` files are eligible. The Approved queue additionally requires its exact category structure; the two-way queue preserves paths throughout `06_MediaCP_Library` and the full FTP root. Extension case is ignored. Files must be unchanged for at least five minutes; a missing source modification time prevents copying. Shortcuts, hidden or incomplete file names, unsupported extensions, zero-byte files, duplicate names and ambiguous case/Unicode paths cannot become new copies.
- No remote `sync`, `delete`, `purge` or `move` command is issued. An existing destination path is skipped; a size/hash conflict is reported for operator review. Version an updated recording with a new name rather than replacing a track that may be on air.
- Both queues share a limit of **20 files and 1 GB of recordings selected for copying per cloud run**, with **500 MB per recording**. This budget counts selected recording bytes; retry and verification reads have a separate bounded allowance. Approved recordings run first, and the two-way queue receives the remaining file and byte allowance. If pending FTP uploads do not fit the 9 GB usable budget, or pending Drive imports exceed reported Drive free space, the library run stops before copying. Oversized recordings are reported separately; deferred work is reconsidered on a later run.
- Apply mode downloads one file to private local staging, checks its size and available Drive MD5, validates its audio container, streams and duration with FFprobe restricted to local-file input and MP3/AAC demuxers, rereads its Drive identity, then rereads **all** destination storage before uploading. Maximum local transfer size is bounded and local staging is removed on completion or failure.
- The two-way queue checks source size and modification time again, plus Drive identity and available hash; it refreshes both inventories and Drive free space before each copy. A new FTP upload is downloaded again and compared with the staged MD5. A new Drive import must expose the matching Drive MD5. Existing equal-size FTP paths without a comparable hash are reported as **unverified**, rather than claimed to be identical or counted as conflicts.
- Each source download and FTP verification download has a hard transfer-accounting ceiling of **four times the expected file size plus 16 MiB**, with `--cutoff-mode HARD` and `--multi-thread-streams 0`. Rclone can count retry/reread traffic beyond the final file size. Available staging space is checked against this worst-case allowance, plus the retained original for FTP readback and 64 MiB of headroom. The finished recording must still have its exact expected size, match available source MD5, pass audio validation and the fresh-source check; the larger read allowance does not admit a larger recording or increase the 1 GB copy budget.
- Uploads use Rclone's temporary upload names and final rename, with `--ignore-existing` and `--immutable`. Rclone 1.63+ and the destination's `PartialUploads` capability are required. Existing files are never intentionally replaced. The dedicated synchronized directory must have one transfer writer: a manual or second-host write during the final remote rename cannot be made atomic by FTP/SFTP. The 1 GB reserve and fresh inventories reduce competing-writer risk; MediaCP's contracted quota remains the provider's final limit. See [Rclone temporary uploads](https://rclone.org/docs/#inplace) and [immutable copies](https://rclone.org/docs/#immutable).

## Required verified inputs

| Input | Verification |
| --- | --- |
| Approved folder ID | Read back the `03_Approved_for_Broadcast` child created inside the supplied Drive folder. |
| Transfer hostname, port and protocol | MediaCP advertises `broadcast.shoutstream.co.uk:2121`. Strict explicit FTPS and the first authenticated audio upload passed. Ports 8078 (listener) and 2020 (admin panel) are rejected. |
| Media root | The account's empty FTP root matched MediaCP's entire inventory, including `RayanFM_Synced`, `Ziad RAHBANI`, `intro` and `ondemand`. Repeat this check after an account-root or provider change. |
| Two-way Drive root | `06_MediaCP_Library`, folder ID `19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV`; do not use the parent production library or Approved folder. |
| Secure transport | Explicit FTPS with a valid certificate, or SFTP with a verified host key. Plain FTP and certificate/host-key bypasses are refused. |
| Persistent runner | An existing authorized Linux host with Node.js 24+, Rclone 1.63+, FFprobe and enough private staging space. Cloudflare Workers cannot run this Node/Rclone process. |
| Credentials | The existing Approved-only reader and transfer login, plus separately authorized station-user OAuth for the two-way library. |

FTP does not support Rclone's `about` quota command, so this runner uses complete unfiltered file inventories rather than treating an unsupported free-space response as unlimited storage. [Rclone FTP limits](https://rclone.org/ftp/#limitations).

## Configure the runner

1. Place this checkout at `/opt/rayan-radio` on the chosen host. Install Node.js, Rclone and FFmpeg/FFprobe from the host's official package sources. Create a dedicated `rayan-broadcast` service user.
2. Create `/etc/rayan-broadcast` and `/var/lib/rayan-broadcast` owned by that user with mode `0700`.
3. Create a station-owned Google OAuth client for the transfer runner (or use a separately authorized service account). Configure its `client_id` and `client_secret` privately; do not use Rclone's shared client, which its documentation says is retiring during 2026. [Rclone Google Drive setup](https://rclone.org/drive/#configuration). Use `rclone config --config /etc/rayan-broadcast/rclone.conf` as the service user. Create `rayan-drive` with `type = drive`, `scope = drive.readonly`, and the verified approved child folder ID as `root_folder_id`. Complete the authorized Google sign-in. Root folder restriction limits this runner's traversal; a read-only OAuth scope still applies to files visible to that Google account. See [Rclone Drive configuration](https://rclone.org/drive/).
4. MediaCP shows `broadcast.shoutstream.co.uk:2121` as the FTP endpoint; both examples contain this nonsecret host and port. A default strict certificate check failed, while `node scripts/broadcast/check-ftps.mjs --with-official-chain` succeeded with certificate and hostname verification, sending no credentials. Copy `public-ca/letsencrypt-yr2-chain.pem` to `/etc/rayan-broadcast/shoutstream-ca.pem`, owned by root or the service user and not writable by group/others. The example's optional `destinationCaFile` points there. Before any transfer tool runs, the runner checks its three CA certificates, validity, signatures and exact trusted ISRG Root X1 anchor against Node's built-in roots. Rclone's `--ca-cert` replaces its roots, so this file is passed only to destination inventory, feature checks and uploads. Google Drive processes retain normal system trust. Configure the destination account using its private credentials. Keep `explicit_tls = true`, `tls = false` and `no_check_certificate = false`; this chain support does not bypass certificate validation. See the [official CA metadata](public-ca/chain-metadata.json).
5. For SFTP, remove `destinationCaFile`, set the destination to `type = sftp`, its verified port, `shell_type = none`, and an absolute `known_hosts_file`. Confirm the provider's host fingerprint independently before adding the key. Do not use `known_hosts_file = none`, an external `ssh` command, or automatic first-use pinning in this unattended job. Rclone otherwise does not validate SFTP host keys by default. [SFTP host-key verification](https://rclone.org/sftp/#host-key-validation).
6. Set `rclone.conf` mode `0600`, owned by the service user. It contains OAuth tokens and obscured transfer passwords; obscuring is not encryption. Keep it outside this repository. The runner validates its ownership and refuses permissive file permissions.
7. Copy `sync.example.json` to `/etc/rayan-broadcast/sync.json`; enter the approved child folder ID, matching remote name/host/port/protocol, and the verified full-library `mediaRoot`. Use the actual paths to the Rclone and FFprobe binaries. Leave `inventoryRootVerified` false until the transfer listing has been compared with MediaCP's full library and usage.
8. Configure only one automated writer. The Linux CLI/timer in this section runs the Approved queue only; the configured GitHub cloud workflow also integrates the two-way library module. Do not run the Linux timer concurrently with the cloud writer. Avoid concurrent manual uploads to the same destination path while any copy is active.

No token, password, or private key belongs in a `VITE_` variable, website asset, Git commit, or plain-text shared Drive document. The job also removes inherited `RCLONE_*`, proxy and global custom-trust environment overrides from its child process environment, so shell settings cannot silently alter its checked endpoint or TLS policy. It does not propagate `SSL_CERT_FILE`, `SSL_CERT_DIR` or `NODE_EXTRA_CA_CERTS` into transfer tools.

## Dry run, then one approved test

Run as the `rayan-broadcast` user:

```sh
node /opt/rayan-radio/scripts/broadcast/sync.mjs --config /etc/rayan-broadcast/sync.json
```

This is an inventory-only dry run. It does not download, probe or upload recordings. Review `/var/lib/rayan-broadcast/last-run.json`: selected paths, current usage, pending bytes, quota reserve, skipped conflicts and deferred files. Full-library usage must include the existing MediaCP library, not only `RayanFM_Synced`. Set `inventoryRootVerified` true only after that check.

Place one finalized, approved test recording in the appropriate Drive category; wait for its five-minute stability window, then run:

```sh
node /opt/rayan-radio/scripts/broadcast/sync.mjs --config /etc/rayan-broadcast/sync.json --apply
```

Read the report and verify the imported title, duration, playable audio and destination category in MediaCP. Transfer success means a media copy exists; it does not add it to General Rotation, play it on air or schedule an event. Those remain separate editorial operations in MediaCP.

## Run every 15 minutes

After the preceding test succeeds, install the supplied service and timer on the selected host:

```sh
sudo install -m 0644 deployment/broadcast/rayan-broadcast-sync.service /etc/systemd/system/
sudo install -m 0644 deployment/broadcast/rayan-broadcast-sync.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now rayan-broadcast-sync.timer
systemctl list-timers rayan-broadcast-sync.timer
```

The service explicitly opts into `--apply`; the CLI otherwise stays in dry-run mode. The timer waits 15 minutes after the previous run finishes and does not overlap its own service. The on-disk lock also rejects a second manual run. A 20-minute overall deadline aborts stalled child tools before the 30-minute systemd timeout. The templates assume `/opt/rayan-radio` and `/usr/bin/node`; adjust those paths to the actual host before installation.

Check actual execution, not just timer installation:

```sh
systemctl status rayan-broadcast-sync.service
journalctl -u rayan-broadcast-sync.service --since today
cat /var/lib/rayan-broadcast/last-run.json
```

Successful copies append a local `audit.ndjson` record with recording path, size, duration and timestamp. Reports and audit files use mode `0600`. Errors are sanitized; provider responses and credential values are not printed. No email/SMS alert recipient is configured by these files. Connect the host's existing monitoring to failed service runs and the report's `failed` status if alerting is required.

After an unclean shutdown, the lock can remain deliberately. Confirm the old transfer process is no longer running before removing `/var/lib/rayan-broadcast/run.lock` and retrying. Do not stop a DJ or AutoDJ to clear a transfer lock. A transfer failure has no dependency on stream playback.

When storage is low, retain source originals and archives in Drive. An operator must review playlist dependencies before manually removing selected MediaCP copies; this runner will not free space by deleting media or propagating Drive removals.

## Verification performed in the repository

```sh
node --test tests/integration/broadcast/*.test.mjs
```

All **69 isolated broadcasting tests** pass. They cover quota boundaries including legacy files, stable-source filtering, path collisions, secure transport, private credential handling, OAuth account/scope/PKCE checks, shared budgets and lock exclusion, both library directions, hash readback, bounded retry accounting, private failure diagnostics, failure cleanup and rejection of destructive remote commands. These tests use mocked media operations; OAuth loopback tests also bind a local listener. Live evidence separately establishes the root comparison, Approved upload, MediaCP preview, two-way dry run, individual copies in both directions, complete initial legacy import and successful zero-copy idle-repeat check described above. The recurring workflow is active and enabled; its first scheduled execution has not yet been observed.

## Operator CSV templates

`templates/media-inventory.csv` is an empty inventory with explicit source ID, byte size, duration, language, rights, reviewer and approval fields. `templates/schedule-template.csv` has no event rows or invented broadcast times. Use the currently verified MediaCP timezone, **Asia/Dubai**, until station management explicitly changes it. `templates/playlist-mappings.csv` lists the ten proposed playlists and source/destination categories; every row is disabled, has no media, and is marked `planned_not_created`. These CSV files are operator input templates and do not publish playlists, approve recordings or create calendar entries.

## Optional GitHub Actions cloud runner

[The broadcast workflow](../../.github/workflows/broadcast-sync.yml) runs on GitHub-hosted Linux. Four encrypted Actions secrets provide the Approved reader, FTP login and separately authorized two-way Drive connection. Root comparison, Approved copy/preview, the two-way dry run, copies in both directions, the complete initial legacy import and the zero-copy idle-repeat check succeeded. Automatic copying is enabled and the workflow is active; GitHub's first scheduled execution has not yet been observed. Use the cloud runner as the sole automated writer. The alternative Linux timer runs only the Approved queue.

Pushes and pull requests that change the broadcasting source, configuration, tests or workflow run only the isolated Node tests. They cannot run a transfer or read the transfer secret. A transfer requires a manual dispatch on `main`, or the explicitly enabled schedule on `main`. The helper repeats these event and branch checks before reading remote media.

When the reviewed source configuration supplies `destinationCaFile`, the cloud helper verifies the bundled Let's Encrypt YR2 → Root YR → ISRG Root X1 chain against Node's existing trusted ISRG root, copies that public bundle into its private runtime, and updates the destination-only CA path. The transfer CLI applies it only to destination FTP commands; Google Drive keeps its normal trust roots. The workflow does not set `SSL_CERT_FILE`, disable certificate verification, or accept an arbitrary uploaded CA.

The runner installs FFprobe through Ubuntu's official package repositories and uses the official Rclone **v1.73.1 Linux amd64 archive**, pinned to SHA-256 `e9bad0be2ed85128e0d977bf36c165dd474a705ea950d18e1005cef98119407b`. The checksum was read from the [official release checksum file](https://downloads.rclone.org/v1.73.1/SHA256SUMS); an archive mismatch stops installation. This avoids relying on an older Ubuntu Rclone package. Review a dependency version and its official checksum together before updating either value.

The repository's **Settings → Secrets and variables → Actions** contains the four separate connection secrets below. The dedicated `rayan-fm-broadcast-reader@rayan-fm-contact.iam.gserviceaccount.com` service account remains **Reader only on Approved**, with no project IAM role, domain-wide delegation or impersonation. Its provider-enforced folder sharing and `drive.readonly` scope remain unchanged. Rclone embeds its JSON in the private runtime configuration. [Rclone service-account support](https://rclone.org/drive/#service-account-support).

The two-way queue uses a separately approved Desktop OAuth client in `rayan-fm-contact` and normal browser consent by the station account. A service account cannot own files or use personal My Drive storage; upgrading the reader to Editor would not solve reverse uploads. [Google storage limitation](https://developers.google.com/workspace/drive/api/guides/handle-errors#storagequotaexceeded). The user OAuth grant uses full `drive` scope so manually added files are visible. That provider grant permits broad Drive operations; the application fixes its library root to `06_MediaCP_Library` and issues copy-only operations. `drive.file` alone would not cover arbitrary files added through the Drive website. [Google Drive scopes](https://developers.google.com/workspace/drive/api/guides/api-specific-auth).

The station owns its client; do not substitute Rclone's retiring shared client. The consent application is **In production**, avoiding the seven-day testing-mode token expiry. The `drive-oauth.mjs` helper checks the station account, uses loopback S256 PKCE and offline consent, and publishes credentials through GitHub CLI stdin. For reauthorization, authorize the full scope explicitly, provide the dedicated Desktop client privately to that helper, complete normal station-browser consent, then replace only `BROADCAST_DRIVE_LIBRARY_OAUTH`. Do not change the Approved reader. Refresh tokens remain private and are refreshed automatically during runs. To revoke access, remove this application's connection in the station's **Google Account → Security → Your connections to third-party apps and services**, and disable `BROADCAST_LIBRARY_SYNC_ENABLED`; reconnect before re-enabling it. [Google token handling](https://developers.google.com/identity/protocols/oauth2/).

The raw FTP password goes directly into its encrypted repository secret. The job passes it to the pinned Rclone process through stdin for obscuring, builds one private config in memory, and writes it only inside the private ephemeral runner directory. Password values never become command arguments or log output. Saving connection secrets does not enable uploads or scheduled copying.

| Setting | Type | Configured value and purpose |
| --- | --- | --- |
| `BROADCAST_DRIVE_SERVICE_ACCOUNT` | Secret | Complete JSON key for the dedicated broadcast-reader service account. Store JSON contents, not a local filename. |
| `BROADCAST_FTP_USERNAME` | Secret | Existing FTP username shown by MediaCP service 332. |
| `BROADCAST_FTP_PASSWORD` | Secret | Existing raw FTP password shown by MediaCP; do not pre-obscure this separate secret. |
| `BROADCAST_DRIVE_LIBRARY_OAUTH` | Secret | Dedicated station-user OAuth client credentials and refresh-token JSON for two-way library access. Stored privately by `drive-oauth.mjs`; never paste its value into source, logs or shared documents. |
| `BROADCAST_RCLONE_CONFIG` | Secret, legacy alternative | A complete private Rclone config may replace the three original reader/FTP secrets. Do not configure both formats; mixed or incomplete inputs are rejected before transfer. The separate library OAuth secret remains required for the two-way queue. |
| `BROADCAST_MEDIA_ROOT` | Variable | Empty: the FTP account's root is the verified complete library. |
| `BROADCAST_MEDIA_ROOT_VERIFIED` | Variable | **`true`**, after matching the full FTP inventory with MediaCP. Required for uploads. |
| `BROADCAST_SYNC_APPLY_ENABLED` | Variable | **`true`**, permitting manual apply and selecting apply mode for the enabled recurring job. Set `false` for inventory-only recurring runs. |
| `BROADCAST_SYNC_ENABLED` | Variable | **`true`**, enabling the recurring job. Set `false` to stop future scheduled copies. |
| `BROADCAST_LIBRARY_FOLDER_ID` | Variable | `19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV`, the verified `06_MediaCP_Library` folder. |
| `BROADCAST_LIBRARY_SYNC_ENABLED` | Variable | **`true`**, including the two-way queue in manual or scheduled runs. A manually selected dry-run still inventories only; copying requires the verified apply and root gates. |

An optional local helper, `scripts/broadcast/credentials.mjs`, can build a legacy combined config from an operator-provided service-account JSON and an FTP JSON object containing `username` and `password`. Both input files must be owned by the operator, mode `0600`, and outside the repository. Its optional output requires a private `0700` directory and is created as a new `0600` file; it never replaces an existing file. `--publish` uses GitHub CLI stdin to store only `BROADCAST_RCLONE_CONFIG`, without enabling any workflow variable. Use this alternative only when the three separate secrets are absent. Tool output confirms storage, not a successful connection; authenticated dry run is still required. Run `node scripts/broadcast/credentials.mjs --help` for its file-only input interface.

Run **Actions → Approved broadcast media copy → Run workflow → dry-run** first. With the library gate enabled, this reads Approved, the full FTP library and the two-way Drive folder, without downloading, probing or uploading recordings. Review the usage, planned counts, conflict counts and skipped-file reasons. After the root and apply gates are verified, manually run **apply** to copy new files. Check both imported Drive copies and correctly indexed, playable MediaCP audio, then repeat the run to confirm existing files are skipped. Only then enable `BROADCAST_SYNC_ENABLED` for recurring copies. The 10 GB ceiling and 1 GB reserve remain enforced.

For everyday use, add finalized MP3/AAC recordings to the relevant folder inside [**06_MediaCP_Library**](https://drive.google.com/drive/folders/19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV), or upload them through MediaCP. After five minutes of stability, the next 15-minute copy job copies missing paths to the other side; GitHub may delay that execution. Preserve the relative folder: Drive `06_MediaCP_Library/intro/new-v1.mp3` corresponds to MediaCP `intro/new-v1.mp3`. For an updated recording, use a new versioned name on either side; an existing path is never replaced. Deleting or renaming on one side does not remove the other copy; the remaining original can be copied back on a later run. Use the reports and an operator review when retiring a file, rather than treating this copy service as a deletion mirror.

The schedule is requested every 15 minutes when enabled; GitHub can delay scheduled jobs during load, and public-repository inactivity can disable schedules. It is not an exact-time broadcasting clock or a program schedule. The workflow has a 50-minute deadline and one concurrency group for service 332; each queue has a 20-minute transfer deadline and shares the local transfer lock. See [GitHub schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

Credentials are passed only through the transfer step's environment, written to a private `0700` temporary directory and `0600` files, and removed afterward. They are never placed in shell arguments, printed, or uploaded as artifacts. The job also removes the workspace in an `always()` cleanup step. GitHub encrypts repository secrets, but log redaction is not a substitute for keeping credentials out of output. See [GitHub secrets](https://docs.github.com/en/actions/concepts/security/secrets).

GitHub logs and the job summary contain aggregate status, byte totals, counts and the storage warning. The warning starts at 8 GB of current plus pending media under the default budget; a failed preflight without an inventory reports this state as unavailable rather than clear. Detailed per-file reports, staging audio and local audit files are ephemeral and are deleted when the job finishes; this option does not provide a persistent private per-recording audit archive. The Linux timer retains those local reports when that is required. No credentials, media or private inventory artifacts are uploaded by this workflow, and no email or other third-party notification is sent.
