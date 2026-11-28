# Rayan FM 90.2

## Founder Proposal: 24/7 AutoDJ Programming and Syria-Time Broadcast Scheduling

**Decision memorandum | November 28, 2026**  
**Prepared for:** Tarek Abu Saleh — Founder and CEO; final decision-maker  
**Operational review:** Mazen Abu Hamdan — COO and broadcast operations lead  
**Presented by:** Moneer Al Halabi — Digital Platforms & Systems Developer  
**Station:** [rayanfm.net](https://rayanfm.net/)  
**MediaCP service:** 332 — SHOUTcast 2 on public port 8078  
**Scheduling timezone proposed:** `Asia/Damascus` (Syria local time)

> **Proposal at a glance:** Rayan FM's Google Drive ↔ MediaCP audio-library synchronization has been implemented and tested. The next decision is how to turn the approved library into a reliable, editorially controlled, **24/7 broadcast schedule**, while retaining the existing live DJ priority system and protecting the station from interruptions.

---

## 1. Executive decision requested

We request the founder's approval to launch a controlled broadcasting-programming phase, **without replacing any currently working station infrastructure**.

1. **Approve AutoDJ-first operation:** AutoDJ supplies the continuous schedule and background music; live DJs connect for approved live programs and override AutoDJ by priority.
2. **Approve Syria as the scheduling reference:** Use `Asia/Damascus` in MediaCP where permitted; verify existing events before changing timezone preferences.
3. **Approve a small playlist pilot:** Build a 24/7 General Rotation and three sample scheduled playlists, then validate each transition during an agreed test window.
4. **Assign approval and operating authority:** COO verifies technical changes; programming staff approve recordings and airtimes; the developer documents the setup and its monitoring.
5. **Authorize expansion only after acceptance:** Move from the pilot to a weekly station grid after evidence confirms uninterrupted playback and correct live handovers.

**Not requested:** A new streaming provider, a restart of the live service, a change to existing DJ passwords or ports, or a replacement of the current content-production process.

## 2. What is already working — and what is not yet configured

The existing system is a significant investment and a useful starting point. This proposal builds on the work already performed by Rayan FM's production and technical teams.

| Component | Current position | Next action |
|---|---|---|
| Shared Google Drive production folders | Established | Continue editorial review and approval |
| Two-way Drive ↔ MediaCP media mirror | Implemented; accepted live tests | Monitor scheduled executions and exceptions |
| Mirror safeguards | Checkpoints, recovery copies and conflict checks implemented | Preserve protective controls |
| GitHub Actions sync | Enabled on a 15-minute schedule in the Nov 28 deployment report | Confirm post-activation recurring-run evidence |
| Existing media | 21 audio files in the accepted mirror baseline, about 113.66 MB of managed audio | Curate suitable titles for on-air playlists |
| MediaCP storage | 10 GB contracted; 1 GB reserved by synchronization policy | Monitor growth and the 8 GB warning threshold |
| Live presenter sources | Morning Show, Online DJ and AutoDJ fallback already configured | Preserve known-working priority behavior |
| New 24/7 playlist architecture | **Not yet created** | Configure and test |
| Syria-time weekly schedule | **Not yet deployed** | Agree timezone and create recurring events |
| CMS broadcasting dashboard | Future development | Prioritize after stable scheduling |

**Evidence basis:** The November 28 implementation report records 123 automated tests, a 17-check controlled live mirror acceptance, and a successful normal-mode idle test. It says recurring execution was enabled, but the first subsequent scheduled run had not yet been observed at the recorded checkpoint. These are *reported implementation results*, not a new live health check performed for this proposal.

### Why the next phase matters

The audio files can now reach MediaCP automatically, but **files are not broadcasts**. A producer still needs to select which recordings belong in playlists, and the calendar still needs to say when those playlists should play. The next phase makes that final editorial-to-air step predictable and auditable.

## 3. Recommended 24/7 operating model

**Adopt AutoDJ as the normal on-air source for prerecorded scheduling.** Configure at least one all-day General Rotation playlist with enough approved music. Put specific programs on the Schedule calendar. Allow a live presenter to take over through the existing higher-priority DJ source when required.

```text
Approved content in Google Drive
        ↓  existing, tracked sync
MediaCP Media Tracks (approved production folders)
        ↓
24/7 General Rotation + timed playlist events
        ↓
Liquidsoap AutoDJ ──────────────┐
                                ├─→ SHOUTcast → website and radio apps
Morning Show / Online DJ ───────┘
   (live sources can take priority)
```

**Critical decision:** Today, Online DJ may remain connected continuously. If a live source is selected on air, a timed AutoDJ playlist **may not be audible** even though its scheduled event starts. The AutoDJ playlist **Interrupt** setting does not reliably override an active live DJ. Therefore:

- **Model A — recommended:** AutoDJ runs the normal timetable; Online DJ and Morning Show connect only for live segments. When they disconnect, AutoDJ resumes the relevant scheduled material or General Rotation.
- **Model B — alternative:** Keep Online DJ connected continuously, but use the operator to play timed programs or arrange handovers. The MediaCP AutoDJ calendar alone is not sufficient to guarantee those programs are heard.

The founder should approve one model before staff treat the calendar as the authoritative on-air plan.

## 4. Google Drive archive and production workflow

The station's **[Archive to Rayan folder](https://drive.google.com/drive/folders/1TF-29bBuvrMZYEJhtoaRJT62dzTkZ4gF)** can be an editorial source for future programs. Its individual recordings have **not been inventoried or approved** as part of this proposal; the examples below are placeholders, not claims about archive contents.

The established production root is **[06_MediaCP_Library](https://drive.google.com/drive/folders/19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV)**. The separate `03_Approved_for_Broadcast` intake is used for newly approved files: eligible new file IDs are ingested once into `06_MediaCP_Library/RayanFM_Synced/` and mirrored to MediaCP. Approved materials may also be managed in the production library according to the existing operational procedure.

**Editorial-to-air sequence:**

1. Producer identifies a recording in the archive or submissions area.
2. Authorized reviewer checks sound, duration, metadata, suitability and broadcast rights.
3. The final approved copy enters the established approved intake/production path.
4. The existing mirror transfers and verifies it in MediaCP; wait for indexing and check duration.
5. Programming staff add the recording or its folder to the correct MediaCP playlist.
6. The playlist enters General Rotation or a dated Schedule event.
7. Staff verify the on-air result and record any failure or necessary correction.

**Preserve the archive original.** The two-way production mirror intentionally propagates managed deletions, moves and renames, using recovery safeguards. Deleting or moving live production material can affect playlist references. Do not edit `.rayan-sync`, checkpoint files, recovery copies or access markers.

## 5. Proposed playlist design

Open **[MediaCP → Playlists](https://broadcast.shoutstream.co.uk:2020/controller/AudioPlaylist/332)**. Confirm the actual tracks after synchronization before publishing any playlist.

| Playlist | MediaCP content | Playback role | Initial settings |
|---|---|---|---|
| **Rayan FM — 24/7 General Music** | Curated approved general music | **Always-available fallback** | General Rotation, all-day play hours, shuffle, modest weight |
| **Morning Music** | `RayanFM_Synced/Music/Morning` | Scheduled morning block | Timed playlist; shuffle and loop if needed |
| **Daytime Music** | `RayanFM_Synced/Music/Daytime` | Scheduled daytime blocks | Timed playlist; shuffle and loop if needed |
| **Night Songs** | Existing playlist and approved night material | Overnight program | Preserve original playlist; inspect its current rotation settings |
| **News Bulletin** | Current approved bulletin only | Fixed-time spoken program | Timed playlist; no shuffle, no loop |
| **Cultural Program** | One approved program or a defined series | Recurring editorial show | Timed playlist; fixed order, no shuffle |
| **Recorded Interviews** | Selected approved interviews | Recurring interview block | Timed playlist; fixed selection/order |
| **Station Jingles / Ads** | Approved IDs and paid spots | Identity and sponsorship | Configure separately in MediaCP Jingles/interval controls |

**Avoid creating two accidentally competing all-day rotations.** MediaCP already contains a `Night Songs` playlist. Review whether it is General Rotation, scheduled, or both before enabling the new all-day playlist. Active General Rotation playlists can mix according to weight.

### First playlist: 24/7 General Music

1. In MediaCP **Playlists**, choose the control to create a playlist.
2. Name it `Rayan FM — 24/7 General Music`.
3. Enable **General Rotation**, covering all 24 hours (the interface may express this as `00:00–00:00`).
4. Save, then open the playlist **Tracks** manager.
5. Add multiple approved, playable songs or a curated music folder; check durations and avoid repeated empty tracks.
6. Use Shuffle and suitable repeat protection. Start with a simple rotation weight, such as `1`, while evaluating other active rotations.
7. Save and confirm the playlist is enabled and populated.
8. Do **not** restart AutoDJ solely to test this while a live program is on air; arrange a non-disruptive verification window.

A playlist is **not** a Drive folder. The mirror delivers audio into Media Tracks; staff still decide which MediaCP tracks/folders are referenced by the playlist.

## 6. Scheduling in Syria time

**Official proposal:** Use the IANA timezone `Asia/Damascus` for the station programming calendar. The MediaCP screens previously showed `Asia/Dubai`.

| Item | Timezone | Offset in November 2026 |
|---|---|---|
| Syria | `Asia/Damascus` | UTC+03:00 |
| Dubai | `Asia/Dubai` | UTC+04:00 |

**When using the Dubai display, add one hour to Syria airtimes.** For example, a 12:00 PM Syria news bulletin is entered/displayed as 1:00 PM Dubai. Verify this relationship again if timezone regulations change.

**Change procedure:** Open [MediaCP My Account](https://broadcast.shoutstream.co.uk:2020/page/account), check whether the account timezone can be changed to `Asia/Damascus`, and confirm the schedule calendar afterward. If the hosted panel does not permit this, request the timezone change from Shoutstream or maintain a clearly documented Dubai-to-Syria conversion. Review all existing events before applying account timezone changes; an altered display must not silently shift airtimes.

### Proposed example day — all times in Syria

This schedule is a *sample for approval*, not an already configured timetable.

| Syria time | Content | Execution |
|---|---|---|
| 00:00–06:00 | Night Songs | Scheduled AutoDJ playlist |
| 06:00–08:00 | Morning Show | Higher-priority live DJ; AutoDJ remains fallback |
| 08:00–12:00 | Morning Music | Scheduled AutoDJ playlist |
| 12:00–12:10 | News Bulletin | Scheduled prerecorded playlist |
| 12:10–15:00 | Daytime Music | Scheduled AutoDJ playlist |
| 15:00–16:00 | Cultural Program | Scheduled prerecorded playlist |
| 16:00–19:00 | Daytime Music | Scheduled AutoDJ playlist |
| 19:00–20:00 | Recorded Interviews | Scheduled prerecorded playlist |
| 20:00–24:00 | Night Songs | Scheduled AutoDJ playlist |

**General Rotation continues beneath the plan:** it fills unscheduled gaps and may resume when a non-looping scheduled recording finishes. For a show shorter than its booked slot, confirm the exact fallback behavior in a safe test.

### Create a timed event in MediaCP

1. Open **[Schedule](https://broadcast.shoutstream.co.uk:2020/controller/Event/332)**.
2. Select the date and time range or the available *Add Event* control.
3. Choose event type **Playlist**, then select the named playlist.
4. Enter the start/end time in the panel's verified timezone.
5. Set Daily, Weekly or the required recurrence.
6. For music blocks, use Shuffle/Loop only if appropriate; for news and ordered programs, normally set both **Off**.
7. Choose **Interrupt** when an event must begin at its exact time relative to other AutoDJ content; this is not a live-DJ override.
8. Save the event, verify the calendar entry and perform a controlled listening test.

**Sample recurring event:** `News Bulletin` — every day, **12:00–12:10 Syria**, Playlist event, no shuffle, no loop, Interrupt on *if* exact AutoDJ start is required. Review what happens if the supplied recording is shorter than ten minutes.

## 7. Pilot plan and acceptance gates

**Stage 1 — Preflight (programming + COO):** Approve the AutoDJ-first policy; verify the current DJ priority, `Night Songs` configuration, time zone, active shows, and populated media folders. Confirm the first recurring mirror executions from GitHub Actions. No listener-impacting settings are changed.

**Stage 2 — Controlled playlist build (programming):** Select a small set of broadcast-approved tracks. Build `Rayan FM — 24/7 General Music` and a sample `News Bulletin` and `Cultural Program` playlist. Confirm every track is indexed and playable in MediaCP.

**Stage 3 — Safe scheduled playback test (COO + studio):** In an approved quiet window, verify AutoDJ is on air, General Rotation is playing, and a short scheduled playlist interrupts *AutoDJ* and returns cleanly to background music. Verify Syrian airtimes and inspect Stream Events. Do not force an active live source off air.

**Stage 4 — Live handover test (COO):** Verify higher-priority Morning Show takes over, then returns to Online DJ when Online DJ is purposely active; separately verify AutoDJ returns after **all** live sources disconnect. These are distinct behaviors. Obtain approval for any deliberate disconnect.

**Stage 5 — Graduated rollout (CEO sign-off):** Publish a one-day program grid, observe it, then expand to an approved seven-day schedule. Record a repeatable operating procedure and an emergency return-to-General-Rotation plan.

### Measurable success criteria

- **Continuity:** No unplanned silence during pilot playback or event transitions.
- **Editorial control:** Every new scheduled recording is approved, documented and playable before airtime.
- **Timing:** Sample scheduled events start at the approved **Syria local time**, with no conversion errors.
- **Fallback:** General Rotation plays between events; live DJ priorities remain correct.
- **Reliability:** No mirror conflicts, unmanaged deletions or source restarts are introduced by playlist work.
- **Visibility:** A designated operator can identify upcoming events, the active source, and any missed or failed program.

## 8. Roles, governance and continuity

| Person / group | Responsibility |
|---|---|
| **Tarek Abu Saleh — Founder & CEO** | Final approval of operating model, weekly grid, priorities and phased launch |
| **Mazen Abu Hamdan — COO** | Technical review, on-air safety, live/AutoDJ handovers, go/no-go for tests |
| **Moneer Al Halabi — Digital Platforms & Systems Developer** | Technical proposal, playlist/schedule documentation, sync monitoring and future CMS design |
| **Program producers and editors** | Track selection, rights, recording approval, program titles and editorial calendar |
| **Studio operators** | Confirm on-air content, monitor scheduled transitions and report failures |

**Non-negotiable safeguards:** Preserve the working station, do not restart MediaCP/AutoDJ or disconnect broadcasters without prior approval, do not expose FTP/Drive/DJ credentials, do not change mirror checkpoints, and do not put unreviewed or unlicensed recordings on air.

### Value to the station

This phase converts already-produced audio into a **reliable, visible programming service**. It should reduce manual scheduling work, enable consistent publication of recorded shows, and produce clearer evidence of which programs were planned and aired. This can support later audience measurement, sponsor reporting, and revenue development. It is **not** a promise of immediate sponsorship or new income.

## 9. Resource implications and decisions

**Technology expenditure:** The pilot is designed around Rayan FM's existing Google Drive, GitHub Actions and 10 GB Shoutstream service. No new streaming server or license purchase is proposed at this stage. Team time, bandwidth, future storage growth and any provider-imposed limits should be reviewed before a larger rollout.

**Operational constraint:** File changes synchronize on a configured 15-minute cadence with a five-minute stability requirement, and GitHub scheduling can be delayed. A recording intended for an imminent broadcast must be submitted and verified well in advance. Synchronization does not create a playlist event automatically.

**Founder decisions to record:**

- [ ] Confirm **AutoDJ-first** as the standard operating model, or explicitly approve an operator-led alternative.
- [ ] Approve **Asia/Damascus** as the station's scheduling reference.
- [ ] Appoint editorial and technical approvers for playlists and timed events.
- [ ] Authorize a controlled pilot with **no unapproved live-broadcast interruption**.
- [ ] Review pilot evidence before expanding to a full weekly grid.

## 10. Final recommendation

Rayan FM should now focus on **programming the media library it has already built**, rather than rebuilding the technology that is functioning. Keep the Google Drive ↔ MediaCP mirror, existing live DJ priorities and SHOUTcast distribution intact. Establish an all-day General Rotation, create clear scheduled playlists, standardize Syria-time airtimes, and verify each transition before going live with a full weekly schedule.

This is an incremental plan that **respects the team's previous work and transforms it into better programming continuity, stronger editorial coordination and a credible foundation for future sponsorship and audience growth**.

### Founder approval record (complete after review)

| Decision | Record |
|---|---|
| Approved operating model | AutoDJ-first / Operator-led / Deferred |
| Syria-time scheduling standard | Approved / Revisions requested |
| Pilot scope and test window | To be agreed with COO and programming team |
| Content and broadcast approvers | Names to be confirmed |
| Founder decision and date | ______________________________ |
| COO technical review and date | ______________________________ |

**Next checkpoint:** COO and programming team provide a pilot report with the actual MediaCP event list, tested airtimes, the observed fallback path, and any unresolved issues before the CEO authorizes a full weekly schedule.

---

### Supporting station resources

- [Archive to Rayan — Google Drive](https://drive.google.com/drive/folders/1TF-29bBuvrMZYEJhtoaRJT62dzTkZ4gF)
- [Production media — Google Drive 06_MediaCP_Library](https://drive.google.com/drive/folders/19YcmdyL09FvQvPjIDuYDNc3j2LuNf5QV)
- [MediaCP Media Tracks](https://broadcast.shoutstream.co.uk:2020/controller/Media/332)
- [MediaCP Playlists](https://broadcast.shoutstream.co.uk:2020/controller/AudioPlaylist/332)
- [MediaCP Schedule](https://broadcast.shoutstream.co.uk:2020/controller/Event/332)
- [MediaCP Stream Events](https://broadcast.shoutstream.co.uk:2020/controller/EventLog/332)
- [MediaCP — AutoDJ documentation](https://www.mediacp.net/doc/audio-broadcaster-guide/broadcasting-with-autodj/)
- [MediaCP — Scheduling documentation](https://www.mediacp.net/doc/user-manual/audio/playlists/scheduling/)
- Implementation source: *Rayan FM 90.2 — Google Drive / MediaCP Mirror and Broadcast Scheduling Plan*, revised November 28, 2026 (user-provided operating record).
