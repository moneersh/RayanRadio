# Rayan FM player source audit

Audited revision: `847b56a` (27 December 2026).

Follow-up: the implementation described at the end of this report now addresses the diagnostic access gaps and a subsequently reproduced playback-confirmation race. Source line references in the initial findings refer to the audited revision.

Scope: the native audio controller, stall recovery, source selection, optional Shaka engine, visualizer, Media Session bridge, Vue and News clients, and their unit tests. The reported 0.95–1.75 second low-amplitude intervals are user-supplied observations; this audit did not independently analyze a recording or fetch a live audio stream.

## Result

No confirmed buffer-management or audio-routing defect explains the reported intermittent cutoffs. The code does not periodically empty the native buffer, seek to live, change source, or reload a healthy connection. The principal confirmed problem is insufficient access to playback evidence during short gaps. That prevents attributing them to buffering, decoding, the broadcast source, or system output.

## Findings

### P2 — The supplied console monitor cannot inspect this player

`src/features/radio/services/shoutstream-player.ts:923–938` creates a detached `new Audio()` and retains it inside the controller. Neither that function nor `ShoutstreamPlayer.vue` inserts it into the document. The public controller exposes event history, but no media snapshot (`shoutstream-player.ts:43–51`, `1305–1314`).

Consequently, `document.querySelector('audio')` returns `null` for this player, or finds unrelated media if another feature adds an audio element. The suggested interval silently returns in the null case. An empty console from that probe does not demonstrate healthy playback.

Recommended correction: inspect the controller's actual element through an opt-in, read-only snapshot. Avoid adding a second audio element or changing its source to collect evidence.

### P2 — Existing telemetry cannot classify brief, eventless cutoffs

Native snapshots contain paused state, readiness, error code, optional Audio Session state and page visibility (`shoutstream-player.ts:291–300`). They omit playback time, time delta, network state and buffered ranges. Buffering records capture readiness and connectivity, without the duration or buffer/clock state (`988–1018`).

The watchdog runs every 5 seconds and schedules recovery after 20 seconds without observed media-clock progress (`95–103`, `736–752`, `885–901`). A 1–2 second clock freeze that recovers between observations can leave no record unless the browser emits an event. If the clock keeps advancing during an audible gap, the watchdog treats that as progress. It does not measure speaker output or establish whether a decoder is producing non-silent samples.

This is a diagnostic limitation, not evidence that the recovery timeout should be reduced. Reloading after every short gap could discard useful buffered audio and introduce a new connection delay.

### P3 — Moving waveform bars are not proof of audible playback

`shoutstream-player.ts:602–612` uses captured measurements when available and otherwise animates synthetic sine-wave bars. `stream-visualizer.ts:35–40` can return no measurements when capture is unavailable, its context is not running, or its tracks are not usable.

The waveform therefore cannot distinguish actual decoded audio from decorative animation. A future diagnostic snapshot should identify whether visualization is measured or synthetic; neither alone verifies physical speaker output.

## Reviewed behavior

| Path | Source evidence | Conclusion |
| --- | --- | --- |
| Current continuous AAC stream | `shaka-audio.ts:17–22`, `47–54` | Uses native media playback. Shaka MSE buffer settings do not control this stream. |
| Buffer management | `shaka-audio.ts:112–142`; controller retry and explicit Play paths | No manual native-buffer eviction, periodic seek, or routine healthy-stream reload found. |
| Stall recovery | `shoutstream-player.ts:852–901` | Bounded retries; progress can cancel pending recovery; retries preserve one audio element. |
| Source failover | `shoutstream-player.ts:1103–1118`; `config/shoutstream.ts` | Route changes occur on a failed-request retry, not on a routine metadata refresh. The proxy is another route to the same service. |
| Visualizer routing | `stream-visualizer.ts:8–42` | Captured stream connects only to an analyser, with no speaker destination or output gain node. No confirmed routing defect found. |
| Metadata | `shoutstream-player.ts:520–566` | Refresh/failure updates metadata and display state; does not directly pause, reload, or replace the audio source. |
| Media Session | `media-session.ts:102–114`, `162–167`; both clients | Confirmed native playback delegates Pause handling and playback-state mirroring to the browser. This does not establish physical call-resume behavior. |
| Player ownership | `stores/usePlayerStore.ts:62–74`; News continuity tests | Controller replacement destroys the obsolete controller; ordinary Vue navigation retains the active player. |

Paths in the table are relative to `src/features/radio/` unless a test is named.

## Next evidence to collect

Use a foreground-only diagnostic session on the real detached element. Sample every 100–250 ms into a bounded in-memory history; avoid continuous console flooding. Record monotonic elapsed time, media time and delta, paused/ended state, readiness, network state, media error code, volume/mute, optional Audio Session state, and the buffered range that contains the current playback position. Associate native `waiting`, `playing`, `stalled`, `pause`, `error` and `timeupdate` events with the same timeline. Sampling timers may be suspended in the background.

Calculate buffered-ahead time from the range containing `currentTime`, with zero when no range contains it. Taking every range's end minus current time can count a later range across an unplayable gap and overstate the usable buffer.

Interpret a matched gap as follows:

| Observation during a reported cutoff | What it supports |
| --- | --- |
| Playback clock freezes, current buffered range is exhausted, and readiness drops | Consistent with data starvation/buffering; not proof of its network or server origin. |
| Playback clock freezes while a contiguous buffer remains | Investigate decoder, native playback, interruption and output state; buffer duration alone does not prove decoding is healthy. |
| Playback clock advances, with no mute/volume or interruption transition | A clock-based reconnect cannot identify the cause. Decoded silence, broadcast silence and system output issues remain possible. |
| Native pause, error, reload or source retry coincides with the cutoff | Follow that event's provenance and recovery timeline. |

Do not change buffer handling, retry thresholds, or source encoding solely from amplitude drops. Test real AAC decoding and actual iPhone output separately after capturing a correlated timeline.

## Validation and limits

The following targeted suites passed using mocked audio:

- `RadioRecovery.spec.ts`, `MediaSession.spec.ts`, `PlayerDiagnostics.spec.ts`, and `PlayerVisualizationLifecycle.spec.ts`: 91 tests.
- `ShakaAudio.spec.ts`, `PlayerVisualizationLifecycle.spec.ts`, `PlayerVolumeSynchronization.spec.ts`, `NewsRadio.spec.ts`, and `NewsPlayerContinuity.spec.ts`: 70 tests. The visualization suite appears in both runs.
- `RadioRecovery.spec.ts`, `RadioFailover.spec.ts`, `RadioInterruption.spec.ts`, and `ShakaAudio.spec.ts`: 105 tests. These overlap the preceding runs.

Two additional temporary probes passed: a 1.75-second frozen clock spanning a watchdog tick followed by 45 seconds of progress caused no reload, and 60 seconds of advancing clock without media events or amplitude evidence caused no recovery. These verify the detection limits above, not real audio behavior. The temporary probe file was removed after execution.

Existing recovery tests verify a stationary media clock, brief/prolonged `waiting` and `stalled` events, continued buffered playback, retry bounds, promise races and long simulated sessions. Visualizer tests verify lifecycle and sample handling with fake frequency data. Those tests do not exercise real AAC frames, actual device decoding, telephone/WhatsApp interruptions, or physical output amplitude.

## Follow-up implementation

After the initial audit, two focused regressions reproduced a playback-confirmation race: queued `playing` or residual `timeupdate` events could declare playback healthy while native readiness was only `HAVE_CURRENT_DATA` (`readyState: 2`). That could clear buffering and cancel a pending startup deadline. The shared confirmation function now requires current native readiness of at least `HAVE_FUTURE_DATA`, with unpaused, error-free, non-ended media. The tests verify that unready events retain buffering/recovery and do not report recovery success. This is a confirmed application bug; it is not proof that it caused the recorded amplitude drops.

The controller now exposes a read-only snapshot of its detached audio element. Native event diagnostics include clock, network and contiguous-buffer evidence. Opening with `?radioDebug=1` enables a bounded foreground trace with 250 ms samples and JSON export through `window.rayanRadioDebug.exportReport()`. No debug interval or global registry is installed without the opt-in. Snapshot reads do not mutate recovery state or trigger playback. See [Playback diagnostics](PLAYER.md#playback-diagnostics) for usage and limits.

The follow-up full frontend unit suite passes 1,047 tests, including the two confirmation regressions and tests for contiguous buffers, snapshot isolation, debug cleanup and bounded sampling. Type checking and lint checks pass. Buffer thresholds and ordinary stream-source selection remain unchanged. Actual iPhone cutoffs still require correlation with a trace from that device.
