export interface NewsShareCopy {
  label: string;
  triggerLabel: string;
  dialogTitle: string;
  close: string;
  previewLabel: string;
  native: string;
  socialHeading: string;
  copyHeading: string;
  copyLink: string;
  copyHeadline: string;
  copyContent: string;
  copyFullContent: string;
  copyStream: string;
  qrTitle: string;
  qrLabel: string;
  qrFallback: string;
  linkCopied: string;
  headlineCopied: string;
  contentCopied: string;
  streamCopied: string;
  copyFailed: string;
  shareFailed: string;
  shareOn: string;
  attribution: string;
  types: Readonly<Record<string, string>>;
}

export declare const NEWS_SHARE_COPY: Readonly<Record<'ar' | 'en', NewsShareCopy>>;
