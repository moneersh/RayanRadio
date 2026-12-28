import { SHOUTSTREAM_LINKS } from "./shoutstream";
import { SITE_URL } from "../../../config/siteIdentity";
import { isLocalPublicApiPage } from "../../../services/publicApiOrigin";
import { resolveRadioStatusOrigin } from "../services/radio-status";

const metadataOrigin = resolveRadioStatusOrigin(import.meta.env.VITE_RADIO_API_BASE_URL, import.meta.env.DEV || isLocalPublicApiPage());
const metadataUrl = metadataOrigin === null ? "" : metadataOrigin === ""
  ? typeof window === "undefined" ? "" : `${window.location.origin}/api/radio/metadata`
  : `${metadataOrigin}/api/radio/metadata`;

export const radioConfig = Object.freeze({
  name: "Rayan FM 90.2",
  description: "استمع إلى البث المباشر لإذاعة ريان FM 90.2",
  website: SITE_URL,
  listenUrl: `${SITE_URL}/live/?play=1`,
  directUrl: `${SITE_URL}/stream`,
  streamUrl: import.meta.env.VITE_RADIO_STREAM_URL || SHOUTSTREAM_LINKS.stream,
  jsonUrl: import.meta.env.VITE_RADIO_JSON_URL || metadataUrl,
  scheduleEventsUrl: import.meta.env.VITE_RADIO_SCHEDULE_URL || "/api/radio/schedule",
  countriesUrl: "/api/radio/countries",
  artwork: import.meta.env.VITE_RADIO_ARTWORK_URL || `${SITE_URL}/assets/images/live-studio.webp`,
});
