# Approved Drive → MediaCP audio transfer

This directory contains a deployable transfer runner for **Rayan FM service 332**. It does not install a running service, grant Drive access, create Shoutstream credentials, or change broadcast playlists and schedules. The example configuration intentionally refuses to run until secure transport is verified and private host credentials are supplied.

The production library is the user-selected [Shoutstream Drive folder](https://drive.google.com/drive/folders/1z-Dc0XgGhJ21H9Hz4GPF5dbskKHkGyrs). The verified **03_Approved_for_Broadcast child** is `1TsgzZ03eOBgsbxg1lh7rSvIP-Phgea5l`; both configuration templates use this ID. The parent folder is not the transfer source. A recording's presence in the approved area is the editorial approval boundary; producers should submit work in `01_Submissions` and a designated reviewer should place approved copies into the approved categories.

## Storage and transfer policy

- The storage ceiling is **10,000,000,000 bytes** (10 GB decimal). **1,000,000,000 bytes stay reserved**, leaving at most 9 GB for current files plus planned copies. Existing legacy folders and non-audio files count toward usage. A larger Google Drive quota does not expand MediaCP storage.
- Plans and reports set `storageWarning` when current plus pending eligible files reach **8,000,000,000 bytes** (8 GB with the default reserve). This local warning appears before the 9 GB upload ceiling; it does not send an external message.
- Only `.mp3` and `.aac` files within the exact approved category structure are eligible. Extension case is ignored. Files must be unchanged for at least five minutes. Shortcuts, submission/review folders, incomplete file names, unsupported extensions, zero-byte files, duplicate names and ambiguous case/Unicode paths cannot become new broadcast copies.
- No remote `sync`, `delete`, `purge` or `move` command is issued. An existing destination path is skipped; a size/hash conflict is reported for operator review. Version an updated recording with a new name rather than replacing a track that may be on air.
- Default batches are limited to 20 files, 1 GB per run, and 500 MB per recording. If all pending eligible new files do not fit the 9 GB usable budget, the run stops before uploading. Oversized recordings are reported separately.
- Apply mode downloads one file to private local staging, checks its size and available Drive MD5, validates its audio container, streams and duration with FFprobe restricted to local-file input and MP3/AAC demuxers, rereads its Drive identity, then rereads **all** destination storage before uploading. Maximum local transfer size is bounded and local staging is removed on completion or failure.
- Uploads use Rclone's temporary upload names and final rename, with `--ignore-existing` and `--immutable`. Rclone 1.63+ and the destination's `PartialUploads` capability are required. Existing files are never intentionally replaced. The dedicated synchronized directory must have one transfer writer: a manual or second-host write during the final remote rename cannot be made atomic by FTP/SFTP. The 1 GB reserve and fresh inventories reduce competing-writer risk; MediaCP's contracted quota remains the provider's final limit. See [Rclone temporary uploads](https://rclone.org/docs/#inplace) and [immutable copies](https://rclone.org/docs/#immutable).

## Required verified inputs

| Input | Verification |
| --- | --- |
| Approved folder ID | Read back the `03_Approved_for_Broadcast` child created inside the supplied Drive folder. |
| Transfer hostname, port and protocol | MediaCP advertises `broadcast.shoutstream.co.uk:2121`. An authentication-free explicit FTPS check verified TLSv1.2, the certificate and hostname with the verified official CA chain. Authenticated transfer is still untested. Ports 8078 (listener) and 2020 (admin panel) are rejected. |
| Media root | List the transfer account's root and compare it with MediaCP's entire media inventory, including `Ziad RAHBANI`, `intro`, `ondemand` and other current folders. |
| Secure transport | Explicit FTPS with a valid certificate, or SFTP with a verified host key. Plain FTP and certificate/host-key bypasses are refused. |
| Persistent runner | An existing authorized Linux host with Node.js 24+, Rclone 1.63+, FFprobe and enough private staging space. Cloudflare Workers cannot run this Node/Rclone process. |
| Credentials | A private read-only Drive connection and the verified transfer account, configured on that runner. |

FTP does not support Rclone's `about` quota command, so this runner uses complete unfiltered file inventories rather than treating an unsupported free-space response as unlimited storage. [Rclone FTP limits](https://rclone.org/ftp/#limitations).

## Configure the runner

1. Place this checkout at `/opt/rayan-radio` on the chosen host. Install Node.js, Rclone and FFmpeg/FFprobe from the host's official package sources. Create a dedicated `rayan-broadcast` service user.
2. Create `/etc/rayan-broadcast` and `/var/lib/rayan-broadcast` owned by that user with mode `0700`.
3. Create a station-owned Google OAuth client for the transfer runner (or use a separately authorized service account). Configure its `client_id` and `client_secret` privately; do not use Rclone's shared client, which its documentation says is retiring during 2026. [Rclone Google Drive setup](https://rclone.org/drive/#configuration). Use `rclone config --config /etc/rayan-broadcast/rclone.conf` as the service user. Create `rayan-drive` with `type = drive`, `scope = drive.readonly`, and the verified approved child folder ID as `root_folder_id`. Complete the authorized Google sign-in. Root folder restriction limits this runner's traversal; a read-only OAuth scope still applies to files visible to that Google account. See [Rclone Drive configuration](https://rclone.org/drive/).
4. MediaCP shows `broadcast.shoutstream.co.uk:2121` as the FTP endpoint; both examples contain this nonsecret host and port. A default strict certificate check failed, while `node scripts/broadcast/check-ftps.mjs --with-official-chain` succeeded with certificate and hostname verification, sending no credentials. Copy `public-ca/letsencrypt-yr2-chain.pem` to `/etc/rayan-broadcast/shoutstream-ca.pem`, owned by root or the service user and not writable by group/others. The example's optional `destinationCaFile` points there. Before any transfer tool runs, the runner checks its three CA certificates, validity, signatures and exact trusted ISRG Root X1 anchor against Node's built-in roots. Rclone's `--ca-cert` replaces its roots, so this file is passed only to destination inventory, feature checks and uploads. Google Drive processes retain normal system trust. Configure the destination account using its private credentials. Keep `explicit_tls = true`, `tls = false` and `no_check_certificate = false`; this chain support does not bypass certificate validation. See the [official CA metadata](public-ca/chain-metadata.json).
5. For SFTP, remove `destinationCaFile`, set the destination to `type = sftp`, its verified port, `shell_type = none`, and an absolute `known_hosts_file`. Confirm the provider's host fingerprint independently before adding the key. Do not use `known_hosts_file = none`, an external `ssh` command, or automatic first-use pinning in this unattended job. Rclone otherwise does not validate SFTP host keys by default. [SFTP host-key verification](https://rclone.org/sftp/#host-key-validation).
6. Set `rclone.conf` mode `0600`, owned by the service user. It contains OAuth tokens and obscured transfer passwords; obscuring is not encryption. Keep it outside this repository. The runner validates its ownership and refuses permissive file permissions.
7. Copy `sync.example.json` to `/etc/rayan-broadcast/sync.json`; enter the approved child folder ID, matching remote name/host/port/protocol, and the verified full-library `mediaRoot`. Use the actual paths to the Rclone and FFprobe binaries. Leave `inventoryRootVerified` false until the transfer listing has been compared with MediaCP's full library and usage.
8. Configure only this one host as a writer to `RayanFM_Synced`. Keep manual uploads in other folders while the runner is active.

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
node --test tests/integration/broadcast/sync.test.mjs
```

The isolated tests exercise quota boundaries including legacy files, case-insensitive audio extensions, stable-source filtering, path collisions, secure transport checks, private credential permissions, lock exclusion, dry-run behavior, staging/audio validation, source/storage changes during a run, failure cleanup and no destructive remote command invocation. They use mocked transfer and audio tools. A real authenticated Drive/FTPS or SFTP transfer and MediaCP indexing must be verified on the selected runner before calling the service operational.

## Operator CSV templates

`templates/media-inventory.csv` is an empty inventory with explicit source ID, byte size, duration, language, rights, reviewer and approval fields. `templates/schedule-template.csv` has no event rows or invented broadcast times. Use the currently verified MediaCP timezone, **Asia/Dubai**, until station management explicitly changes it. `templates/playlist-mappings.csv` lists the ten proposed playlists and source/destination categories; every row is disabled, has no media, and is marked `planned_not_created`. These CSV files are operator input templates and do not publish playlists, approve recordings or create calendar entries.

## Optional GitHub Actions cloud runner

[The broadcast workflow](../../.github/workflows/broadcast-sync.yml) runs on GitHub-hosted Linux. The dedicated Drive reader and three encrypted Actions connection secrets are configured. An [authenticated inventory-only cloud test](https://github.com/moneersh/RayanRadio/actions/runs/46112933016) passed on November 27, 2026 (America/Denver): one eligible recording, 7,435,412 pending bytes, and 85,667,457 existing destination bytes. No audio was downloaded, probed or uploaded. Scheduled transfers, upload permission and the full-library root verification gate remain disabled; an actual copy and MediaCP playback still require verification. Use either this cloud runner or the Linux timer as the single writer, never both.

Pushes and pull requests that change the broadcasting source, configuration, tests or workflow run only the isolated Node tests. They cannot run a transfer or read the transfer secret. A transfer requires a manual dispatch on `main`, or the explicitly enabled schedule on `main`. The helper repeats these event and branch checks before reading remote media.

When the reviewed source configuration supplies `destinationCaFile`, the cloud helper verifies the bundled Let's Encrypt YR2 → Root YR → ISRG Root X1 chain against Node's existing trusted ISRG root, copies that public bundle into its private runtime, and updates the destination-only CA path. The transfer CLI applies it only to destination FTP commands; Google Drive keeps its normal trust roots. The workflow does not set `SSL_CERT_FILE`, disable certificate verification, or accept an arbitrary uploaded CA.

The runner installs FFprobe through Ubuntu's official package repositories and uses the official Rclone **v1.73.1 Linux amd64 archive**, pinned to SHA-256 `e9bad0be2ed85128e0d977bf36c165dd474a705ea950d18e1005cef98119407b`. The checksum was read from the [official release checksum file](https://downloads.rclone.org/v1.73.1/SHA256SUMS); an archive mismatch stops installation. This avoids relying on an older Ubuntu Rclone package. Review a dependency version and its official checksum together before updating either value.

Configure the repository's **Settings → Secrets and variables → Actions** with the three separate connection secrets below. Use a dedicated service account, `rayan-fm-broadcast-reader@rayan-fm-contact.iam.gserviceaccount.com`, in the existing `rayan-fm-contact` project. It needs no project IAM role and no domain-wide delegation or user impersonation. Share only the approved Drive child folder with that identity as **Reader**, and enable the Google Drive API in that project. Reader access at that folder is the provider-enforced boundary; the job also requests `drive.readonly` and restricts its root to the approved child. Rclone supports inline `service_account_credentials`, so no additional service-account file is required in the cloud job. [Rclone service-account support](https://rclone.org/drive/#service-account-support).

The raw FTP password goes directly into its encrypted repository secret. The job passes it to the pinned Rclone process through stdin for obscuring, builds one private config in memory, and writes it only inside the private ephemeral runner directory. Password values never become command arguments or log output. Saving connection secrets does not enable uploads or scheduled copying.

| Setting | Type | Initial value and purpose |
| --- | --- | --- |
| `BROADCAST_DRIVE_SERVICE_ACCOUNT` | Secret | Complete JSON key for the dedicated broadcast-reader service account. Store JSON contents, not a local filename. |
| `BROADCAST_FTP_USERNAME` | Secret | Existing FTP username shown by MediaCP service 332. |
| `BROADCAST_FTP_PASSWORD` | Secret | Existing raw FTP password shown by MediaCP; do not pre-obscure this separate secret. |
| `BROADCAST_RCLONE_CONFIG` | Secret, legacy alternative | A complete private Rclone config may be used instead of all three separate secrets. Do not configure both formats; mixed or incomplete inputs are rejected before transfer. |
| `BROADCAST_MEDIA_ROOT` | Variable | Verified FTP path containing the entire library; leave empty only when the FTP account's root has been verified as that complete library. |
| `BROADCAST_MEDIA_ROOT_VERIFIED` | Variable | Leave unset or `false` until the full-library inventory matches MediaCP. `true` is required for uploads. |
| `BROADCAST_SYNC_APPLY_ENABLED` | Variable | Leave unset or `false` initially. Exact `true` permits a manually requested apply run; it also selects apply mode for scheduled runs once the schedule is enabled. |
| `BROADCAST_SYNC_ENABLED` | Variable | Leave unset or `false` initially. Exact `true` enables the scheduled transfer job. This does not by itself permit uploads. |

An optional local helper, `scripts/broadcast/credentials.mjs`, can build a legacy combined config from an operator-provided service-account JSON and an FTP JSON object containing `username` and `password`. Both input files must be owned by the operator, mode `0600`, and outside the repository. Its optional output requires a private `0700` directory and is created as a new `0600` file; it never replaces an existing file. `--publish` uses GitHub CLI stdin to store only `BROADCAST_RCLONE_CONFIG`, without enabling any workflow variable. Use this alternative only when the three separate secrets are absent. Tool output confirms storage, not a successful connection; authenticated dry run is still required. Run `node scripts/broadcast/credentials.mjs --help` for its file-only input interface.

Run **Actions → Approved broadcast media copy → Run workflow → dry-run** first. The manual default reads inventories only. Review the aggregate usage and planned file counts in the run summary, and compare the full library using an authenticated operator session. Then, after the full-root check, explicitly enable the apply gate and manually run **apply** for the approved test recording. Verify playable, correctly indexed MediaCP audio before enabling the schedule. The CLI still enforces the 10 GB ceiling with a 1 GB reserve and all other checks.

The schedule is requested every 15 minutes; GitHub can delay scheduled jobs during load, and public-repository inactivity can disable schedules. It is not an exact-time broadcasting clock. The workflow has a 30-minute deadline and one concurrency group for service 332; its CLI has a 20-minute transfer deadline. See [GitHub schedule behavior](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows#schedule).

Credentials are passed only through the transfer step's environment, written to a private `0700` temporary directory and `0600` files, and removed afterward. They are never placed in shell arguments, printed, or uploaded as artifacts. The job also removes the workspace in an `always()` cleanup step. GitHub encrypts repository secrets, but log redaction is not a substitute for keeping credentials out of output. See [GitHub secrets](https://docs.github.com/en/actions/concepts/security/secrets).

GitHub logs and the job summary contain aggregate status, byte totals, counts and the storage warning. The warning starts at 8 GB of current plus pending media under the default budget; a failed preflight without an inventory reports this state as unavailable rather than clear. Detailed per-file reports, staging audio and local audit files are ephemeral and are deleted when the job finishes; this option does not provide a persistent private per-recording audit archive. The Linux timer retains those local reports when that is required. No credentials, media or private inventory artifacts are uploaded by this workflow, and no email or other third-party notification is sent.
