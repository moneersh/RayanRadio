# Mobile website behavior

The public website supports its existing Arabic and English layouts in mobile browsers and when added to the home screen. The manifest keeps a stable `/` identity and allows portrait and landscape use; it does not lock the listener's device orientation.

The viewport uses `width=device-width, initial-scale=1.0` and keeps pinch zoom available. Keyboard resizing and focused-field scrolling use the browser's default behavior. The optional `interactive-widget` key is omitted because WebKit reports it as an unrecognized viewport argument; Chrome on Android uses its default visual-viewport resize behavior. See [Chrome's viewport and keyboard guidance](https://developer.chrome.com/blog/viewport-resize-behavior) and [MDN's viewport reference](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/meta/name/viewport).

Touchscreen text fields, text areas and selects use at least 16 CSS pixels, including contact and recruitment forms. Checkboxes, radio buttons, range sliders and file controls keep their component styles. The viewport does not disable user scaling or cap maximum zoom.

The page keeps the browser's default safe-area insetting. The player also has its existing home-indicator padding. Do not add `viewport-fit=cover` without checking the header, page content and dialogs against all four safe-area insets, especially in landscape. [WebKit describes the relationship between viewport fit and safe areas](https://webkit.org/blog/7929/designing-websites-for-iphone-x/).

The current radio stream uses native audio directly from the listener's Play action, without waiting for Shaka to initialize. The same element remains active across page navigation. Zero requested volume also applies native mute for devices that ignore media-volume writes, and unsupported optional Media Session features do not disable supported remote controls. See [player behavior](PLAYER.md) for engine selection, recovery limits and system integration.

News pages receive the same standard viewport, home-screen metadata and generated player engine as the main website.

## Automated verification

The upgrade passes the frontend unit suite, News rendering integration tests, type checks, production static build and generated SEO checks. Chromium emulation of iPhone 13 and Pixel 5 verified real AAC playback, pause and one-element playback continuity from Live to Programs, with no source requested before Play and no Shaka import for this stream. Portrait/landscape layout checks cover Home, Live, Contact and Careers in both languages. Touchscreen Contact fields compute to 16px while desktop fields retain their existing size.

These browser checks use Chromium even with an iPhone profile; they do not run iOS Safari or Android hardware.

## Device verification

Check Safari on an iPhone and Chrome on an Android phone, in both languages:

- Open Home, Live, News and Contact in portrait and landscape. Confirm the header, player and page controls remain reachable without sideways scrolling.
- Focus Contact and recruitment text fields. Confirm the keyboard leaves the focused field reachable, the text stays readable, and pinch zoom still works.
- Add the website to the home screen. Check the station name/icon and rotate the device; the website should follow the device's permitted orientation.
- Start live audio through the play control, navigate between pages, lock/unlock the phone, switch apps, interrupt audio with a call/camera, change networks, and exercise headset play/pause. Confirm intentional pause stays paused, and any request for a new user gesture is usable.

Browser emulation checks viewport layout and computed styles. It cannot establish real iOS/Android keyboard behavior, home-screen installation, background execution, interruption recovery or headset behavior; those require physical-device verification. The website does not cache the continuous live broadcast through a service worker.
