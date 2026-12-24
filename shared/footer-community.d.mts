export type FooterChannelKey = 'facebook' | 'instagram' | 'youtube' | 'google' | 'x' | 'tiktok' | 'whatsappChannel' | 'linkedin' | 'telegram';
export interface FooterChannel {
  readonly key: FooterChannelKey;
  readonly name: string;
  readonly url: string;
  readonly path: string;
  readonly outline?: boolean;
}
export interface FooterCommunityCopy {
  readonly eyebrow: string;
  readonly title: string;
  readonly description: string;
  readonly more: string;
  readonly actions: Readonly<Record<FooterChannelKey, string>>;
  readonly sharing: FooterShareCopy;
}
export interface FooterShareCopy {
  readonly share: string;
  readonly shareAll: string;
  readonly shareChannel: string;
  readonly title: string;
  readonly copied: string;
  readonly copiedAll: string;
  readonly shared: string;
  readonly failed: string;
}
export declare const FOOTER_SHARE_ICON_PATH: string;
export declare const FOOTER_CHANNELS: readonly FooterChannel[];
export declare const FOOTER_PRIMARY_KEYS: readonly FooterChannelKey[];
export declare const FOOTER_SECONDARY_KEYS: readonly FooterChannelKey[];
export declare const FOOTER_TERTIARY_KEYS: readonly FooterChannelKey[];
export declare const FOOTER_COMMUNITY_COPY: Readonly<Record<'ar' | 'en', FooterCommunityCopy>>;
export declare const FOOTER_COMMUNITY_STYLES: string;
export declare function renderFooterCommunity(locale?: string, urls?: Readonly<Record<string, string | undefined>>): string;
