# Rayan FM 90.2 — Website Video Streaming & Studio Dashboard Proposal

**Project:** Rayan FM Live Video Broadcasting Platform  
**Official website:** https://rayanfm.net/  
**Proposed public player:** https://rayanfm.net/live  
**Proposed studio dashboard:** https://studio.rayanfm.net/  
**Proposed stack:** OBS Studio, Cloudflare Stream Live, Vue.js, Cloudflare Workers, Cloudflare D1, Cloudflare Access, Google sign-in  
**Document status:** Implementation proposal — November 26, 2026

> **Recommendation:** Use **OBS Studio → Cloudflare Stream Live (RTMPS) → Rayan FM's Vue.js website**, managed through a protected studio dashboard. Keep the existing SHOUTcast audio radio service separate and uninterrupted.

> **Account confirmation needed:** The latest request names `rayanfm92.2.studio@gmail.com`, while an earlier request used `rayanfm90.2.studio@gmail.com`. Confirm which Google account exists before adding it to the access policy. Do not assume these are the same account.

---

## 1. Executive Summary

Rayan FM proposes to add professional live **video** broadcasting to its existing website. An authorized studio operator will sign in with Google, prepare a live broadcast, view the OBS connection information, preview the incoming video, and make the broadcast available on Rayan FM's website.

When OBS begins transmitting and the video is confirmed ready, the homepage will automatically show a **LIVE VIDEO** section and `rayanfm.net/live` will play the stream. When broadcasting ends, the homepage section will disappear; the dedicated live page will remain accessible with an offline message. A manual **End Broadcast / Hide from Website** action will also be available.

Cloudflare will receive, encode, and distribute the video; the Vue.js website will embed the player. The Cloudflare Worker backend will manage sessions, permissions, stream state, webhooks, and reporting. **No changes to the existing SHOUTcast Online DJ, Morning Show, or AutoDJ priority system are required.**

## 2. Project Objectives

The implementation must:

1. Broadcast video directly from the station's OBS Studio to a player on `rayanfm.net`.
2. Give authorized studio personnel their own protected dashboard and Google sign-in.
3. Display the RTMPS server address, a protected OBS stream key, and a shareable public viewing link.
4. Allow staff to prepare, publish, monitor, hide, and end broadcasts without editing website code.
5. Make the homepage live-video section visible **only when an authorized stream is playable and published**.
6. Hide that section automatically after OBS disconnects and the broadcast is confirmed ended.
7. Keep `rayanfm.net/live` usable during offline periods instead of returning a broken link.
8. Work reliably on desktop and mobile, including temporary network interruptions.
9. Retain useful logs, program metadata, and available viewer/usage analytics.
10. Protect credentials and prevent unauthorized streaming or management operations.
11. Preserve Rayan FM's existing 24/7 audio radio broadcast independently of video.

## 3. Live Streaming Approaches Considered

| Approach | How it works | Advantages | Limitations | Recommendation |
|---|---|---|---|---|
| **Cloudflare Stream Live — RTMPS** | OBS publishes to Cloudflare; Cloudflare delivers video to the site's embedded player | Fits current Cloudflare deployment; managed encoding and CDN; API-driven; own website player | Usage-based delivery and storage fees | **Best option for phase 1** |
| Cloudflare Stream Live — SRT | OBS or another encoder publishes with SRT where supported | May perform better on unreliable network paths | More encoder and network setup | Optional future transport |
| Cloudflare WebRTC | WebRTC-based ingest/playback for interactive low-latency streaming | Very low latency | Different workflow and more complex browser/encoder integration | Later enhancement |
| YouTube Live | OBS sends video to YouTube; website embeds the YouTube player | Discovery, familiar platform, social reach | Third-party branding, policies, and player behavior | Useful secondary destination |
| Facebook Live | OBS sends to Facebook; site embeds or links to the broadcast | Reaches existing social followers | Platform-specific playback constraints and policies | Useful promotional destination |
| Mux Live | OBS publishes to Mux; Vue embeds playback | Mature developer APIs and video infrastructure | Another vendor, billing, and integration surface | Strong alternative |
| Amazon IVS | OBS sends video to AWS IVS | Good live-video and low-latency tooling | More AWS-specific setup and operations | Alternative if low latency dominates |
| Google Cloud Live Stream API | Cloud-managed encoding/output with storage/CDN components | Flexible enterprise workflows | Additional services and operational complexity | More complex than needed |
| Self-hosted RTMP / MediaMTX / Nginx-RTMP | Station operates its own video server | Maximum operational control | Transcoding, uptime, bandwidth, security, and scaling burdens | Not recommended initially |
| Multistreaming provider | OBS sends a feed to several destinations | Broadcast to website and social platforms together | Extra cost and operational dependencies | Optional phase 2 |

**Decision:** Begin with **Cloudflare Stream Live via RTMPS**. This integrates best with Rayan FM's Cloudflare hosting, Vue.js frontend, and planned management dashboard. Public video playback will be hosted at Rayan FM's own website. YouTube and Facebook may be added later as additional destinations, without making them dependencies of the website player.

## 4. Recommended Architecture

### 4.1 Video delivery path

```text
Studio cameras + microphones
          |
          v
      OBS Studio
          |
     RTMPS upload
          |
          v
 Cloudflare Stream Live
    (encode + CDN)
          |
   HTTPS video playback
          |
          v
 Vue.js player on rayanfm.net/live
```

The website **does not relay raw video**. Cloudflare Stream handles video ingestion, transcoding, and viewer delivery. Vue.js controls presentation and embeds the playback source.

### 4.2 Dashboard and identity path

```text
Studio operator's Google account
               |
       Cloudflare Access
               |
               v
       studio.rayanfm.net
         (Vue.js UI)
               |
      Cloudflare Worker API
         /           \
  Cloudflare D1    Cloudflare Stream API
```

### 4.3 Automatic live-status path

```text
OBS connects / disconnects
               |
Cloudflare live-input webhook
               |
    Cloudflare Worker verifies
       and reconciles state
               |
         Cloudflare D1
               |
   GET /api/live/status (public)
               |
        Vue.js homepage
   Show / hide live-video section
```

Use verified webhook notifications **plus periodic API reconciliation**, not notifications alone. A connection event is not necessarily proof that playback is immediately available.

## 5. Public Website and Management URLs

| URL | Purpose | Access |
|---|---|---|
| `https://rayanfm.net/` | Main website and conditional live-video section | Public |
| `https://rayanfm.net/live` | Permanent link for the live video player or offline message | Public |
| `https://studio.rayanfm.net/` | Studio operations dashboard | Authorized studio operators |
| `https://admin.rayanfm.net/` | Existing Rayan FM CMS and management features | Existing authorized administrators |
| `/api/live/status` | Public live/offline state and safe playback metadata | Public, read only |
| `/api/studio/*` | Broadcast preparation, controls, and private connection data | Authorized users only |

A separate `studio.rayanfm.net` application is preferable for security isolation and clear responsibilities. It can still share Vue components and design conventions with the existing CMS.

## 6. Studio Access, Google Authentication, and Roles

### 6.1 Studio account

The latest requested account is **`rayanfm92.2.studio@gmail.com`**. **Verify this spelling** against the actual Google account before configuring access; previous conversations also mentioned `rayanfm90.2.studio@gmail.com`.

### 6.2 Sign-in sequence

1. Operator opens `https://studio.rayanfm.net/`.
2. Cloudflare Access redirects the operator to Google sign-in.
3. Google authenticates the person.
4. Cloudflare Access checks the exact email against a station-controlled allowlist.
5. The Worker backend validates the authenticated identity and role on **every privileged API request**.
6. The authorized operator opens the studio dashboard.

For sign-in, use a separate least-privilege Google identity configuration. **Do not reuse sensitive Gmail/Contacts OAuth scopes** from the existing Rayan FM Contact application; sending email and managing contacts are unrelated to studio login.

### 6.3 Permission matrix

| Capability | Studio Operator | Station Administrator | Public Visitor |
|---|:---:|:---:|:---:|
| Sign in to studio dashboard | Yes | Yes | No |
| Prepare an event and edit its title | Yes | Yes | No |
| View OBS connection details | Yes | Yes | No |
| Reveal/copy protected stream key | Only if explicitly granted | Yes | No |
| Publish live video to website | Yes | Yes | No |
| Hide/end a broadcast | Yes | Yes | No |
| Manage Stream provider settings | No | Yes | No |
| Manage authorized studio accounts | No | Yes | No |
| Watch public live video | Yes | Yes | Yes |

Restrict dashboard pages with Cloudflare Access **and** enforce backend authorization independently. Frontend checks alone do not secure streaming credentials or administrative controls.

## 7. OBS Studio Setup

### 7.1 Create a Cloudflare live input

1. Open Cloudflare Dashboard → **Stream** → **Live Inputs**.
2. Enable Cloudflare Stream and confirm billing/plan access.
3. Create a live input named **Rayan FM Studio Live**.
4. Choose public playback settings appropriate for the station's website.
5. Set recording behavior deliberately; recordings should not be published automatically without editorial approval.
6. Save the input ID, RTMPS server URL, and private stream key in the backend's protected configuration.
7. Do not store the key in GitHub, the public website bundle, or a public API response.

### 7.2 Configure OBS

In OBS Studio, open **Settings → Stream → Service → Custom...**. Your screenshots show this option at the top of the service list. Do not select Facebook Live, YouTube, or another named destination for the direct Cloudflare stream.

| OBS setting | Recommended initial value |
|---|---|
| Service | **Custom...** |
| Server | Exact Cloudflare-provided **RTMPS** URL |
| Stream Key | Cloudflare-provided private key |
| Video codec | H.264 |
| Audio codec | AAC |
| Resolution | 1280 × 720 (720p) |
| Frame rate | 30 FPS |
| Video bitrate | Initially around 2,500–4,000 kbps; adapt to uplink and current provider guidance |
| Audio bitrate | Around 128 kbps |
| Bitrate control | CBR |
| Keyframe interval | Use Cloudflare's current recommended value; commonly 2–4 seconds depending on workflow |

Run an upload-speed test from the actual studio network and maintain a comfortable bandwidth margin above the configured total bitrate. Validate the current Cloudflare encoding requirements before production use.

### 7.3 Suggested OBS scenes

- **Studio Camera:** Presenter, microphones, station lower-third.
- **Interview:** Presenter and remote/on-site guest layout.
- **Program Opening:** Rayan FM branding and title sequence.
- **Screen Sharing:** Announcements, presentations, or visual material.
- **Break Screen:** Branded holding slate during a pause.
- **Ending Screen:** Closing message before stopping transmission.

Check audio monitoring, microphone synchronization, and echo before every program. Starting OBS streaming is the operator's action; the website dashboard does **not** remotely click OBS's Start Streaming button in the initial version.

## 8. Studio Dashboard: Functional Specification

**Dashboard title:** Rayan FM Studio — Live Video Control

| Component | Behavior |
|---|---|
| Operator identity | Display verified Google account and assigned role |
| Broadcast state | `OFFLINE`, `PREPARING`, `CONNECTING`, `LIVE`, `RECONNECTING`, `ENDED` |
| Program title | Enter/select show title and description |
| Presenter | Set presenter or team name |
| Server URL | Display Cloudflare's OBS RTMPS endpoint and Copy action |
| Stream key | Masked by default; authorized Reveal/Copy; log sensitive access |
| Public viewing link | Copy `https://rayanfm.net/live` |
| Preview player | Show incoming media for authorized staff when available |
| Prepare Broadcast | Create an authorized broadcast session |
| Publish Live | Publish only after confirmed playability; auto-publication may be configured |
| End Broadcast / Hide | Stop public display immediately; explain that OBS may still be sending data |
| Connection health | Show uptime, disconnects, and current ingest state |
| Viewer metrics | Show available live and historical streaming measurements |
| Activity log | Record who prepared/published/ended a broadcast and when |

### 8.1 Typical operator workflow

**Before the show:** Sign in, confirm program details, click Prepare Broadcast, open OBS, check scenes/audio, and verify the saved server settings and stream key.

**Go live:** Click **Start Streaming** in OBS. When Cloudflare confirms playable video, publish automatically (if enabled) or have the operator choose **Publish Live**. The homepage video section then appears.

**During the show:** Monitor the stream preview and connection status; copy and share the public `/live` link.

**End the show:** Click **Stop Streaming** in OBS. The backend detects the disconnect, allows a short reconnection grace period if appropriate, then marks the broadcast ended and hides the homepage section. The operator can use **End Broadcast / Hide** if the website player must be removed immediately.

**Important distinction:** Hiding the video from the website is not identical to disconnecting OBS or terminating a provider-side live input. The dashboard must communicate this clearly.

## 9. Automatic Live/Offline State Machine

| State | Public website | Studio dashboard |
|---|---|---|
| `OFFLINE` | Hide homepage video; `/live` shows offline message | Ready for a new session |
| `PREPARING` | Hidden | Show preparation and OBS details |
| `CONNECTING` | Hidden until playback is confirmed ready | Waiting for ingest and preview |
| `LIVE` | Show homepage live-video section and player | Show LIVE badge, preview, duration |
| `RECONNECTING` | Optionally retain player briefly during grace window | Show a connection warning |
| `ENDED` | Hide homepage section; `/live` shows offline message | Session closed; show history |

### 9.1 Detecting the start

Cloudflare can issue a `live_input.connected` notification when an input connects. The Worker should then query the Cloudflare API, associate the event with the active authorized broadcast session, and confirm that playback is ready. Only then update D1 to mark the session `LIVE` and expose safe playback metadata to the public website.

### 9.2 Detecting the end

A `live_input.disconnected` event triggers verification of the input's current state. If the disconnect persists beyond a configurable grace period (initial suggestion: **30 seconds**), mark the session `ENDED`, remove its public visibility, and log the event.

A manually ended session must remain hidden until the operator explicitly prepares or publishes a new authorized session, even if the OBS input reconnects unexpectedly.

### 9.3 Reliability safeguards

- Use a unique session ID for every program to avoid stale webhooks affecting newer sessions.
- Process webhooks idempotently, rejecting duplicates and out-of-order transitions.
- Authenticate provider notifications when supported and reconcile state against Cloudflare's API.
- Poll/reconcile the provider state periodically if notifications are delayed or missed.
- Never publish simply because the operator clicked **Prepare Broadcast**.
- Keep the public status endpoint available when the private dashboard is unavailable.
- Avoid excessive homepage flicker during short interruptions.

## 10. Public Website Presentation

### While broadcasting

Display a responsive 16:9 video block titled **Rayan FM — LIVE VIDEO** with:

- The Cloudflare Stream player.
- Current program title and optional presenter information.
- A clear Live indicator and link to `rayanfm.net/live`.
- An optional share action and program schedule.

Use muted-by-default playback where browser autoplay policies require it. Avoid unexpectedly playing audio over the station's existing radio player; design explicit audio/video playback controls to prevent double audio.

### When offline

- **Homepage:** Completely remove or collapse the live-video section.
- **`/live`:** Keep the permanent URL; show an offline notice, the next announced broadcast if known, and a link to Rayan FM's audio radio player.
- **Archives:** Publish recordings only after authorized editorial review and applicable rights checks.

The standard audio radio service should continue whether video is live, reconnecting, or offline.

## 11. Backend API and Data Model

### 11.1 Proposed Cloudflare Worker endpoints

| Endpoint | Purpose | Access |
|---|---|---|
| `GET /api/live/status` | Safe public state, title, playback ID | Public, read-only |
| `GET /api/studio/session` | Current studio session and status | Authenticated studio |
| `POST /api/studio/broadcasts` | Prepare broadcast session | Authorized studio |
| `POST /api/studio/broadcasts/:id/publish` | Make verified playable stream public | Authorized studio |
| `POST /api/studio/broadcasts/:id/end` | Hide/end public session | Authorized studio |
| `GET /api/studio/connection` | Protected RTMPS configuration details | Authorized role |
| `GET /api/studio/analytics` | Available session statistics | Authorized role |
| `POST /api/webhooks/cloudflare-live` | Receive stream connectivity events | Verified provider delivery |

### 11.2 Suggested Cloudflare D1 tables

| Table | Suggested fields |
|---|---|
| `users` | `id`, `email`, `role`, `enabled`, `created_at`, `updated_at` |
| `broadcasts` | `id`, `title`, `presenter`, `live_input_id`, `status`, `prepared_at`, `started_at`, `ended_at`, `published` |
| `broadcast_events` | `id`, `broadcast_id`, `type`, `source`, `occurred_at`, safe `metadata` |
| `settings` | Public player options, reconnect grace period, safe UI preferences |

Protect Cloudflare API tokens and stream keys in **Cloudflare Worker secrets or other approved secret storage**; never include them in checked-in `.env` examples except as clearly empty placeholders.

## 12. Security, Editorial, and Operational Controls

1. Require Google sign-in through Cloudflare Access for the studio dashboard.
2. Validate Cloudflare Access identity/JWT and application role in the backend.
3. Give operators only permissions needed to run broadcasts.
4. Use tightly scoped Cloudflare API tokens and rotate credentials when appropriate.
5. Mask the OBS stream key and restrict reveal/copy actions.
6. Prevent public APIs from returning the stream key or private management identifiers unnecessarily.
7. Validate or authenticate stream webhooks and reconcile against the provider API.
8. Use HTTPS for management and RTMPS for OBS publication.
9. Log privileged broadcast state changes with operator identity and timestamps.
10. Add rate limits and CSRF defenses where relevant to management endpoints.
11. Train staff on the difference between **Hide from Website** and **Stop Streaming in OBS**.
12. Confirm licenses, guest permissions, privacy, and distribution rights for video, music, and recorded material.

## 13. Analytics and Monitoring

Include available metrics such as:

- Program start/end time and total live duration.
- Connection and reconnection events.
- Current viewers, when the provider exposes an appropriate metric.
- Delivered viewer-minutes and billable usage.
- History of video sessions and approved recordings.
- Website visits and engagement on `/live` through the station's existing GA4 implementation (subject to consent and privacy settings).

Connect this data to the existing **Rayan FM Unified Analytics** project in a later phase. The dashboard should distinguish analytics derived from Cloudflare Stream from website analytics derived from GA4.

## 14. Cloudflare Pricing and Example Budget

Cloudflare Stream published pricing, as described for this proposal, is approximately:

- **Delivered video:** **US$1 per 1,000 viewer-minutes**.
- **Stored video:** **US$5 per 1,000 minutes of stored capacity per month**.
- **Live ingest/encoding:** Generally included in the Stream pricing model rather than billed as a separate encoding service.

| Example | Viewer-minutes | Illustrative delivery charge |
|---|---:|---:|
| 1-hour show × 25 viewers watching throughout | 1,500 | $1.50 |
| 1-hour show × 100 viewers watching throughout | 6,000 | $6.00 |
| 2-hour show × 250 viewers watching throughout | 30,000 | $30.00 |

These calculations are examples, **not quotes**. Real usage depends on watch time, viewer counts, player behavior, retention, and Cloudflare's current plan and billing terms. Confirm pricing and minimum commitments before enabling production traffic.

## 15. Implementation Plan

| Phase | Scope | Deliverable |
|---|---|---|
| **1. Proof of concept** | Cloudflare Stream activation; live input; OBS connection; private preview | Working OBS-to-Cloudflare video |
| **2. Authentication** | Google identity integration; Cloudflare Access policy; backend role validation | Private studio sign-in |
| **3. Backend** | Worker API, D1 schema, secrets, audit records | Safe session management |
| **4. Public website** | Vue `/live` page and conditional homepage section | Responsive site video player |
| **5. Automatic lifecycle** | Webhooks, provider reconciliation, state machine, reconnect grace | Reliable show/hide automation |
| **6. Studio dashboard** | Preview, connection details, prepare/publish/end controls, links, history | Operator-ready workspace |
| **7. Production testing** | Security, desktop/mobile, disconnect/reconnect, user-role, failure testing | Verified launch checklist |
| **8. Monitoring & training** | Analytics, documentation, rehearsal, handover | Sustainable studio operations |

Start with **one reusable live input** for one studio. Add simultaneous studios, backup uplinks, and social multistreaming only after the initial workflow is dependable.

## 16. Production Acceptance Criteria

- [ ] Confirm the exact studio Google email and grant access only to approved users.
- [ ] Unauthorized Google accounts cannot access private pages or management APIs.
- [ ] OBS can publish H.264/AAC video to Cloudflare over RTMPS.
- [ ] An authorized operator can prepare a broadcast and see correct connection information.
- [ ] Stream keys are masked by default and never exposed in a public response or GitHub.
- [ ] Preview and provider status establish that the stream is playable before publication.
- [ ] The homepage displays the live player automatically when a session is LIVE.
- [ ] `rayanfm.net/live` works as a shareable permanent URL.
- [ ] The homepage player automatically disappears after a completed broadcast.
- [ ] Temporary disconnections are handled without uncontrolled state changes.
- [ ] A manual hide/end control works and is recorded in the activity log.
- [ ] Public pages work normally while video is offline.
- [ ] Video behaves correctly on mobile and desktop devices.
- [ ] Existing SHOUTcast audio remains online and operational.
- [ ] Usage monitoring and operational documentation are available.

## 17. Future Enhancements

- Connect the video dashboard to the station's program scheduling calendar.
- Create role-specific producer, presenter, and technician workspaces.
- Support multiple camera inputs and remote guests through OBS.
- Store recordings and publish an approved on-demand video archive.
- Add simultaneous YouTube and Facebook broadcasting.
- Explore WebRTC for ultra-low-latency, interactive programs.
- Offer captions, multilingual overlays, and accessible transcripts.
- Integrate analytics into the existing Unified Analytics dashboard.
- Send automated alerts on a scheduled show start, disconnection, or recovery.
- Add backup video publishing inputs and resilience procedures.

## 18. Final Recommendation

Implement **OBS Studio → Cloudflare Stream Live → Vue.js public website**, using **Cloudflare Workers + D1** for broadcast state, and **Cloudflare Access + Google authentication** for studio management.

The first release should support a reliable workflow: **Sign in → Prepare → Start OBS → Verify live → Publish on website → Share link → Stop OBS → Automatically hide the homepage player.**

This provides direct Rayan FM website video broadcasts, dedicated studio controls, automated visibility, and a managed video delivery service while keeping the existing 24/7 audio broadcast independent.

---

## Primary Technical References

- [Cloudflare Stream Live](https://developers.cloudflare.com/stream/stream-live/)
- [Start a Live Stream](https://developers.cloudflare.com/stream/stream-live/start-stream-live/)
- [Cloudflare Stream Live Webhooks](https://developers.cloudflare.com/stream/stream-live/webhooks/)
- [Watch a Live Stream](https://developers.cloudflare.com/stream/stream-live/watch-live-stream/)
- [Cloudflare Stream Pricing](https://developers.cloudflare.com/stream/pricing/)
- [Cloudflare Access: Google Identity Provider](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/google/)
- [Cloudflare Access: Validating Authentication](https://developers.cloudflare.com/cloudflare-one/access-controls/applications/http-apps/authorization-cookie/validating-json/)
- [OBS Studio](https://obsproject.com/)

**Document note:** This is an architecture and implementation proposal, not a record of a deployed system. Verify current Cloudflare feature availability, endpoint names, encoding requirements, and pricing at implementation time.
