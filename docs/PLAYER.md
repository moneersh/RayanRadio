# Mobile radio playback and system media controls

The public website keeps one native `HTMLAudioElement` in the app-level player, outside the route view. Playback begins with the listener's Play/Listen action and continues across site navigation. Switching apps, hiding the tab or locking the display does not pause, replace or unload that element. Background visibility changes stop only the decorative sound bars. Audio is no longer routed through a Web Audio visualizer graph.

## Live source artwork

The public radio-status endpoint gets the active source from the server-side MediaCP `serviceInfo?extra=1` API using the `MEDIACP_API_KEY` Worker secret. The CMS returns only `autodj`, `live-dj` or `null`; credentials and provider response data stay on the backend. A fresh live DJ source selects `/assets/images/live-studio.webp`, AutoDJ uses Shoutstream's current cover art, and offline, stale, unknown or unavailable source status uses the official station logo. Song title, artist, listener data and stream status continue to use their existing Shoutstream feeds. No source-control API is called.

## Lock screen, Bluetooth and headset controls

`src/components/player/media-session.ts` integrates the existing audio controller with the browser's optional Media Session API. After playback actually starts, it supplies the broadcast title, artist or station name, Rayan FM 90.2 branding and an absolute square station-artwork URL. Provider cover art is included when available. The system title follows the visible player, including the public stream-status title fallback. Hiding the page suspends listener-count polling without clearing the last reported broadcast title from the media session.

Play, pause and stop commands from supported lock screens, notification controls and connected headsets use the same native audio element. Playback state follows confirmed audio events and rejected play attempts remain stopped. Because this is live radio, seek and previous/next-track actions are disabled and no duration or position is invented. Unsupported APIs or actions do not prevent ordinary playback. Cleanup removes only the session still owned by the radio. [Media Session guidance](https://web.dev/articles/media-session), [Media Session specification](https://w3c.github.io/mediasession/).

Where the browser exposes Audio Session, the player requests the `playback` category and restores its own unchanged setting on pause, failure or teardown. Native pauses and interruptions update the UI and media controls; the page does not automatically override a phone call, headset pause or another app's interruption. [WebKit Audio Session support](https://webkit.org/blog/13966/webkit-features-in-safari-16-4/), [Audio Session specification](https://w3c.github.io/audio-session/).

## Phone behavior and limits

Start the stream with a tap while the website is open, then switch apps or lock the phone. Audio output follows the phone's selected route, including paired Bluetooth devices. The exact controls, artwork and metadata shown depend on the browser, operating system and Bluetooth receiver. Track names depend on what the station's stream provider supplies; otherwise the display identifies the station and live stream. Browsers can throttle metadata polling while backgrounded even when native audio continues.

Closing the tab or app, force-stopping the browser, OS memory or battery termination, network loss and system audio interruptions can still stop playback. Browser code cannot guarantee continued audio after those actions. No service worker or offline stream cache is needed for normal online listening. The manifest's old reference to an absent service worker has been removed; the existing icons and mobile home-screen metadata remain available. [Browser page lifecycle](https://developer.chrome.com/docs/web-platform/page-lifecycle-api).

## Verification

Automated tests cover one-audio continuity across routes and languages, hidden-page playback, native pauses and resumes, play-promise races, optional Audio Session behavior, real metadata versus live fallback, headset actions, artwork, unsupported Media Session features and cleanup. Browser mocks verify application behavior, not physical phone firmware or Bluetooth equipment.

Before marking hardware compatibility verified, perform these checks on an actual Android phone in Chrome and an actual iPhone in Safari:

| Check | Expected result |
| --- | --- |
| Tap Play, switch apps and listen for at least 90 seconds | Audio continues while the website remains open |
| Lock the screen | Audio continues; the phone offers media controls where supported |
| Read the playback card or Bluetooth display | Rayan FM 90.2, station artwork and the supplied broadcast title or live-stream fallback |
| Pause and resume from the lock screen or headset | Actual sound and the website's play state agree; only one stream plays |
| Change website page or Arabic/English language | Playback continues without creating another audio element |
| Interrupt with a call or system pause | The player reflects the interruption without forcing playback back on |
| Open a station YouTube video | The radio stops through the existing shared player controller |

Physical Android/iPhone lock-screen and Bluetooth testing is not established by the automated suites.
