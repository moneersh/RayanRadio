import { SHARE_PLATFORMS } from '../../../../shared/share-targets.mjs';
import { shareCopyText as rawShareCopyText } from '../../../../shared/share-targets.mjs';
import type { SharePlatformId } from '../../../../shared/share-targets.mjs';

export { buildShareLinks, normalizeSharePayload, shareHeadline, SHARE_PLATFORM_LABELS } from '../../../../shared/share-targets.mjs';
export type { SharePlatformId } from '../../../../shared/share-targets.mjs';
export type ShareContentType = 'news' | 'team' | 'program' | 'episode' | 'video' | 'live' | 'chairman-message' | 'page';

export type ShareCopyKind = 'link' | 'headline' | 'content' | 'stream';
export interface NormalizedSharePayload {
  url: string;
  title: string;
  description: string;
  content: string;
  image: string;
  streamUrl: string;
  type: string;
  id: string;
  attribution: string;
}
export interface SharePayloadInput {
  url?: string;
  title?: string;
  description?: string;
  content?: string;
  image?: string;
  streamUrl?: string;
  type?: string;
  id?: string;
  attribution?: string;
}

export function shareCopyText(kind: ShareCopyKind, input: SharePayloadInput): string {
  return rawShareCopyText(kind as never, input as never);
}
export { SHARE_PLATFORMS };

export const SHARE_PLATFORM_ICONS: Record<SharePlatformId, { paths: string[]; fill: boolean; viewBox?: string }> = {
  facebook: {
    fill: true,
    paths: ['M14 21v-8h3l.5-4H14V7c0-1 .3-1.5 1.6-1.5H18V2.2a26 26 0 0 0-3-.2c-3 0-5 1.8-5 5v2H7v4h3v8z'],
  },
  whatsapp: {
    fill: false,
    paths: ['m3 21 1.7-5A9 9 0 1 1 8 20z', 'M9 7c-3 3 5 11 8 8l-3-2-1 1-3-3 1-1z'],
  },
  telegram: {
    fill: true,
    paths: ['M21.5 4.4 2.9 11.6c-1 .4-1 1.7 0 2.1l4.3 1.4 1.6 5.1c.3.9 1.4 1 1.9.2l2.1-3 4.3 3.1c.7.5 1.7.1 1.9-.8l3.4-14.3c.2-1-.8-1.8-1.9-1.4ZM8.8 14.4l8.9-6.8-6.8 7.9-.2 3.3-1.9-4.4Z'],
  },
  x: {
    fill: true,
    paths: ['M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.64 7.584H.47l8.6-9.835L0 1.154h7.594l5.243 6.932zM17.61 20.644h2.039L6.486 3.24H4.298z'],
  },
  linkedin: {
    fill: true,
    paths: ['M4.98 3.5A2.5 2.5 0 1 1 0 3.5a2.5 2.5 0 0 1 4.98 0ZM.5 8h4v16h-4V8Zm7.5 0h3.8v2.2h.1c.5-1 1.8-2.4 3.9-2.4 4.1 0 4.8 2.7 4.8 6.2V24h-4v-8.5c0-2-.1-4.6-2.8-4.6-2.8 0-3.2 2.2-3.2 4.5V24h-4V8Z'],
  },
  email: {
    fill: false,
    paths: ['M3 6h18v12H3z', 'm3 7 9 6 9-6'],
  },
};
