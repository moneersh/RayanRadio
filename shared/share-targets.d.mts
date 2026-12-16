export type SharePlatformId = 'facebook' | 'whatsapp' | 'telegram' | 'x' | 'linkedin' | 'email';
export type ShareCopyKind = 'link' | 'headline' | 'content' | 'stream';
export type ShareContentType = 'news' | 'team' | 'program' | 'episode' | 'video' | 'live' | 'page';

export interface SharePayloadInput {
  url: string;
  title?: string;
  description?: string;
  content?: string;
  image?: string;
  streamUrl?: string;
  type?: ShareContentType | string;
  id?: string;
  attribution?: string;
}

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

export declare const SHARE_ORIGIN: 'https://rayanfm.net';
export declare const SHARE_PLATFORMS: readonly SharePlatformId[];
export declare const SHARE_PLATFORM_LABELS: Readonly<Record<SharePlatformId, string>>;
export declare function cleanShareText(value: unknown, maximum?: number): string;
export declare function normalizeShareUrl(value: unknown): string;
export declare function normalizeSharePayload(input?: Partial<SharePayloadInput>): NormalizedSharePayload;
export declare function shareHeadline(payload: Partial<SharePayloadInput>): string;
export declare function shareCopyText(kind: ShareCopyKind, input: Partial<SharePayloadInput>): string;
export declare function buildShareLinks(input: Partial<SharePayloadInput>): Record<SharePlatformId, string>;
