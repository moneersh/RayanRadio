export interface NewsroomAnnouncement {
  announcementAr: string;
  announcementEn: string;
  announcementEnabled: boolean;
  liveNow: boolean;
  expiresAt?: string | null;
}
export declare const NEWSROOM_ANNOUNCEMENT_STYLES: string;
export declare function renderBreakingNewsText(text: string): string;
export declare function renderNewsroomAnnouncement(value: NewsroomAnnouncement, locale?: string): string;

export declare function liveStreamAnnouncementText(value: unknown): { streamUrl: string; announcementAr: string; announcementEn: string } | null;
