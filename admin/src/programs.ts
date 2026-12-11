export interface ProgramDraft {
  title: string;
  titleEn: string;
  slug: string;
  description: string;
  descriptionEn: string;
  seoDescription: string;
  seoDescriptionEn: string;
  host: string;
  hostEn: string;
  schedule: string;
  scheduleEn: string;
  image: string;
  isActive: boolean;
  category: string;
  categoryLabel: string;
  categoryLabelEn: string;
  duration: string;
  durationEn: string;
  frequency: string;
  frequencyEn: string;
  tags: string[];
  tagsEn: string[];
  playlistId: string;
  sortOrder: number;
}

export interface ManagedProgram extends ProgramDraft { id: string; revision: number }
export interface ProgramsPageDraft {
  title: string;
  titleEn: string;
  description: string;
  descriptionEn: string;
  note: string;
  noteEn: string;
}
export interface ProgramsPage extends ProgramsPageDraft { revision: number }
export interface ProgramPlaylist { id: string; title: string; videoCount: number }

export function emptyProgram(): ProgramDraft {
  return {
    title: '', titleEn: '', slug: '', description: '', descriptionEn: '', seoDescription: '', seoDescriptionEn: '',
    host: '', hostEn: '', schedule: '', scheduleEn: '', image: '', isActive: false, category: '', categoryLabel: '', categoryLabelEn: '',
    duration: '', durationEn: '', frequency: '', frequencyEn: '', tags: [], tagsEn: [], playlistId: '', sortOrder: 0,
  };
}

/** Only playlist identifiers or YouTube playlist links can become embedded media. */
export function playlistId(value: string): string | null {
  const input = value.trim();
  if (!input) return '';
  const pattern = /^(?:PL|UU|UULF|UULP|OLAK5uy_)[A-Za-z0-9_-]{8,96}$/;
  if (pattern.test(input)) return input;
  try {
    const url = new URL(input);
    const id = url.searchParams.get('list');
    return url.protocol === 'https:' && ['www.youtube.com', 'youtube.com', 'm.youtube.com'].includes(url.hostname)
      && !url.username && !url.password && !url.port && ['/playlist', '/watch'].includes(url.pathname)
      && url.searchParams.getAll('list').length === 1 && !/[\s\\]/.test(input) && id && pattern.test(id) ? id : null;
  } catch { return null; }
}

export function programImage(value: string): string {
  if (/^\/media\/[A-Za-z0-9_-]{1,100}\.(?:webp|png|jpg|jpeg)$/.test(value)) return value;
  if (/^\/?images\/programs\/[A-Za-z0-9_.-]+\.(?:webp|png|jpg|jpeg)$/i.test(value)) return `https://rayanfm.net/${value.replace(/^\//, '')}`;
  return '';
}
