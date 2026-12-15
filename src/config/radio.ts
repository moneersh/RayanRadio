import { SHOUTSTREAM_LINKS } from "../data/shoutstream";
import { SITE_URL } from "../seo/site";

export const radioConfig = Object.freeze({
  name: "Rayan FM 90.2",
  description: "استمع إلى البث المباشر لإذاعة ريان FM 90.2",
  website: SITE_URL,
  listenUrl: `${SITE_URL}/live/?play=1`,
  directUrl: `${SITE_URL}/stream`,
  streamUrl: import.meta.env.VITE_RADIO_STREAM_URL || SHOUTSTREAM_LINKS.stream,
  artwork: import.meta.env.VITE_RADIO_ARTWORK_URL || `${SITE_URL}/assets/images/live-studio.webp`,
});
