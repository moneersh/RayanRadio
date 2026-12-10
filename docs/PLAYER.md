# Mobile radio playback and system media controls

The public website keeps one native `HTMLAudioElement` in the app-level player, outside the route view. Playback begins with the listener's Play/Listen action and continues across site navigation. Switching apps, hiding the tab or locking the display does not pause, replace or unload that element. Background visibility changes stop only the decorative sound bars. Audio is no longer routed through a Web Audio visualizer graph.

`src/data/shoutstream.ts` supplies the public audio, metadata, hosted player, provider website and referral destinations to their consumers and the link checker. The audio and hosted-player addresses come from `BroadcastingPlatforms.json`, also used by the visible listening links. Playback uses the provider's standard HTTPS proxy at `https://broadcast.shoutstream.co.uk/stream/8078`; metadata uses `https://broadcast.shoutstream.co.uk/json/stream/8078`. These endpoints avoid custom ports for listeners on restricted networks. The existing direct-port endpoints remain provider-supported, but are not needed by the website player. The hero, built-in listening card and fixed player all use the same native audio controller.

## Recovering interrupted streams

While a listener intends to listen, a five-second watchdog checks the native playback clock. Twenty seconds without playback progress triggers a fresh live connection on the same audio element. Brief buffering and a `stalled` event with audio still advancing do not reload the stream. Network errors and unexpected live-stream endings also reconnect, with retry delays of 1, 2, 4, 8, 16 and then 30 seconds. Sustained playback progress resets that backoff. A native play attempt has a twenty-second deadline so an unresolved browser promise cannot leave the player stuck indefinitely.

An offline signal slows retries; an online signal accelerates a pending retry. Returning to the foreground checks the actual media clock before deciding whether recovery is needed, preserving audio that continued while JavaScript timers were suspended. Metadata still refreshes every fifteen seconds with `cache: no-store` and no credentials, and refreshes immediately when the page becomes visible or connectivity returns. Audio is reloaded only to recover a failed or stuck connection; there is no periodic page reload or cookie reset.

Explicit Pause, ordinary headset/OS pauses and destruction cancel recovery. A positively identified Audio Session interruption preserves listening intent and suspends retries until audio focus returns. Browser autoplay rejection, an initial playback abort, or an initial online unsupported-format failure requires a new listener action. Browsers can also classify offline requests and failures of a previously working stream as unsupported media or aborted playback; those failures retain automatic retries. A failure that delivers pause before error also retains recovery intent. Internal reload events and obsolete promises cannot revive a stopped player. Recovery retains the listener's mute and volume settings and does not create additional audio elements. A phone that suspends the whole browser can delay recovery until it resumes; operating-system interruptions and upstream outages remain external limits.

Resuming after a pause opens a fresh live connection on the same audio element instead of relying on a stale, potentially closed connection. Explicit Play also checks native paused/error/ended state, even when delayed browser events have left the website showing Playing. Healthy uninterrupted listening has no periodic reload, cookie expiration or thirty-minute cutoff in the player; a provider-side listener limit or interruption needs separate real-stream verification.

## Live metadata artwork

The player normalizes incoming Shoutstream titles and uses `/assets/images/live-studio.webp` when the title contains `راديو الريان90.2 FM` or `مباشر الآن | LIVE NOW`. Matching is whitespace-insensitive, ignores Arabic diacritics and direction marks, and compares English text without case sensitivity. When neither marker is present, the player restores Shoutstream's current cover art. Offline or stale station status uses the official station logo. This artwork rule does not require MediaCP API access or change the title, artist, listener data, stream status or audio.

## Lock screen, Bluetooth and headset controls

`src/components/player/media-session.ts` integrates the existing audio controller with the browser's optional Media Session API. After playback actually starts, it supplies the broadcast title, artist or station name, Rayan FM 90.2 branding and an absolute square station-artwork URL. Provider cover art is included when available. The system title follows the visible player, including the public stream-status title fallback. Hiding the page suspends listener-count polling without clearing the last reported broadcast title from the media session.

Play, pause and stop commands from supported lock screens, notification controls and connected headsets use the same native audio element. Playback state follows confirmed audio events and rejected play attempts remain stopped. An established media session stays paused and resumable after a failed reconnect, so another lock-screen Play action can retry. A playback-state reset alone does not invalidate registered controls; session ownership still respects a newer player or replaced metadata. Because this is live radio, seek and previous/next-track actions are disabled and no duration or position is invented. Unsupported APIs or actions do not prevent ordinary playback. Cleanup removes only the session still owned by the radio. [Media Session guidance](https://web.dev/articles/media-session), [Media Session specification](https://w3c.github.io/mediasession/).

Where the browser exposes Audio Session, the player requests the `playback` category and observes `statechange`. An `interrupted` session retains the category and listening intent while stopping reconnect timers. It resumes automatically only when the session reports `active`; `inactive` alone does not grant audio focus. Healthy native resumption keeps its connection, while paused or failed media opens a fresh one. Explicit Pause during the interruption cancels automatic resumption, including delayed native resume events. Ordinary pauses, terminal failures and teardown restore the player's own unchanged category. Browsers without interruption-state reporting still honor native pauses and support explicit lock-screen Play retries. [WebKit Audio Session support](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/), [Audio Session specification](https://w3c.github.io/audio-session/).

## Phone behavior and limits

Start the stream with a tap while the website is open, then switch apps or lock the phone. Audio output follows the phone's selected route, including paired Bluetooth devices. The exact controls, artwork and metadata shown depend on the browser, operating system and Bluetooth receiver. Track names depend on what the station's stream provider supplies; otherwise the display identifies the station and live stream. Browsers can throttle metadata polling while backgrounded even when native audio continues.

Closing the tab or app, force-stopping the browser, OS memory or battery termination, network loss and system audio interruptions can still stop playback. Browser code cannot guarantee continued audio after those actions. No service worker or offline stream cache is needed for normal online listening. The manifest's old reference to an absent service worker has been removed; the existing icons and mobile home-screen metadata remain available. [Browser page lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api).

## Verification

Run `npm run radio:links:check` to check live audio, browser-readable station metadata, the hosted listening page, the player credit and the footer referral destination. It uses credential-free HTTPS GETs, limits response sizes and redirects, and cancels the continuous audio response after a small sample. `npm run test:radio-links` tests failure detection without external requests. The frontend deployment workflow runs both before publishing, so a provider failure or a broken configured destination stops that release. A passing check establishes availability at that time, not continuous third-party uptime.

Automated tests cover one-audio continuity across routes and languages, hidden-page playback, native pauses and resumes, play-promise races, optional Audio Session behavior, real metadata versus live fallback, headset actions, artwork, unsupported Media Session features and cleanup. Recovery tests additionally cover silent freezes, waiting/stalled events, EOF ordering, retry backoff, hung promises, connectivity changes, cancellation, call-event ordering, failed reconnects followed by remote Play, and 65-minute simulated sessions without unnecessary reloads. Browser mocks verify application behavior, not physical phone firmware or Bluetooth equipment.

Before marking hardware compatibility verified, perform these checks on an actual Android phone in Chrome and an actual iPhone in Safari:

| Check | Expected result |
| --- | --- |
| Tap Play, switch apps and listen for at least 90 seconds | Audio continues while the website remains open |
| Lock the screen | Audio continues; the phone offers media controls where supported |
| Read the playback card or Bluetooth display | Rayan FM 90.2, station artwork and the supplied broadcast title or live-stream fallback |
| Pause and resume from the lock screen or headset | Actual sound and the website's play state agree; only one stream plays |
| Change website page or Arabic/English language | Playback continues without creating another audio element |
| Interrupt with a call while using iPhone Chrome | Audio stays off during the call; it resumes after the browser returns Audio Session focus, or lock-screen Play opens a fresh connection |
| Press Pause during a call, then end the call | Playback stays paused until an explicit Play action |
| Listen for at least 65 minutes, including lock-screen listening and a network switch | Healthy audio is preserved; closed or failed streams reconnect without reopening the website |
| Open a station YouTube video | The radio stops through the existing shared player controller |

Physical Android/iPhone lock-screen and Bluetooth testing is not established by the automated suites.
