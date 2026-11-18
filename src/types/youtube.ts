export interface YouTubeChannel {
  id: string | null;
  handle: string;
  title: string | null;
  url: string;
}

export interface YouTubeCategory {
  id: string;
  title: string;
  videoCount: number;
}

export interface YouTubeCatalog {
  channel: YouTubeChannel;
  categories: YouTubeCategory[];
  totalVideos: number;
  syncedAt: string | null;
  status: 'ready' | 'syncing' | 'empty';
}

export interface YouTubeVideo {
  id: string;
  title: string;
  description: string;
  thumbnailUrl: string;
  publishedAt: string | null;
  durationSeconds: number | null;
  embeddable: boolean;
  liveBroadcastContent: 'none' | 'live' | 'upcoming';
  watchUrl: string;
}

export interface YouTubeVideoPage {
  videos: YouTubeVideo[];
  nextCursor: string | null;
  syncedAt: string | null;
}
