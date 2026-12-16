import type { Program, ProgramsDocument, ProgramsPageContent } from '../types/programs';
import { getAssetPath } from '../../../utils/assets';
import { resolveStaffApiOrigin } from '../../staff/services/staffApi';

type Data = Record<string, unknown>;
const object = (value: unknown): value is Data => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, max = 20000): value is string => typeof value === 'string' && value.length <= max;
const timestamp = (value: unknown) => value === undefined || text(value, 50) && Number.isFinite(Date.parse(value));
const invalid = (): never => { throw new Error('invalid_programs_response'); };

export function programImageUrl(value: string): string {
  if (!value) return '';
  if (/^\/?images\/programs\/[\w.-]+\.(?:webp|png|jpe?g)$/i.test(value)) return getAssetPath(value);
  const origin = resolveStaffApiOrigin(import.meta.env?.VITE_STAFF_API_BASE_URL, import.meta.env?.DEV);
  if (/^\/media\/[\w.-]+\.(?:webp|png|jpe?g)$/i.test(value)) return origin === null ? '' : `${origin}${value}`;
  try {
    const url = new URL(value);
    if (url.protocol === 'https:' && !url.username && !url.password) return url.href;
  } catch { /* Invalid artwork uses the station logo. */ }
  return '';
}

/** Replace the visible directory only after the complete published feed validates. */
export function parseProgramsDocument(value: unknown): ProgramsDocument {
  if (!object(value) || !object(value.page) || !Array.isArray(value.programs) || value.programs.length > 1000) return invalid();
  const page = value.page;
  if (!['title', 'titleEn', 'description', 'descriptionEn', 'note', 'noteEn'].every(key => text(page[key]))
    || !Number.isSafeInteger(page.revision) || Number(page.revision) < 1 || !timestamp(page.updatedAt) || !timestamp(value.updatedAt)) return invalid();
  const ids = new Set<string>();
  const slugs = new Set<string>();
  const programs = value.programs.map((entry): Program => {
    if (!object(entry) || !text(entry.id, 100) || !entry.id || ids.has(entry.id)
      || !text(entry.slug, 160) || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.slug) || slugs.has(entry.slug)
      || !text(entry.title, 200) || !entry.title.trim() || typeof entry.isActive !== 'boolean'
      || !['description', 'host', 'schedule', 'category', 'image'].every(key => text(entry[key]))
      || ['titleEn', 'descriptionEn', 'hostEn', 'scheduleEn', 'categoryLabel', 'categoryLabelEn', 'duration', 'durationEn', 'frequency', 'frequencyEn', 'seoDescription', 'seoDescriptionEn'].some(key => entry[key] !== undefined && !text(entry[key]))
      || ['tags', 'tagsEn'].some(key => entry[key] !== undefined && (!Array.isArray(entry[key]) || entry[key].length > 30 || !entry[key].every(tag => text(tag, 100))))
      || entry.playlistId !== undefined && (!text(entry.playlistId, 160) || entry.playlistId !== '' && !/^[A-Za-z0-9_-]{10,150}$/.test(entry.playlistId))
      || entry.sortOrder !== undefined && (!Number.isSafeInteger(entry.sortOrder) || Number(entry.sortOrder) < 0)
      || entry.revision !== undefined && (!Number.isSafeInteger(entry.revision) || Number(entry.revision) < 1) || !timestamp(entry.updatedAt)) return invalid();
    ids.add(entry.id);
    slugs.add(entry.slug);
    return { ...entry } as unknown as Program;
  });
  return {
    programs: programs.filter(program => program.isActive).sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0)),
    page: { ...page } as unknown as ProgramsPageContent,
    ...(value.updatedAt !== undefined ? { updatedAt: value.updatedAt as string } : {}),
  };
}

export async function fetchPublicPrograms(signal?: AbortSignal): Promise<ProgramsDocument> {
  const origin = resolveStaffApiOrigin(import.meta.env?.VITE_STAFF_API_BASE_URL, import.meta.env?.DEV);
  if (origin === null) throw new Error('invalid_programs_configuration');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 10000);
  try {
    const response = await fetch(`${origin}/api/station-programs`, {
      method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', signal: controller.signal,
    });
    if (!response.ok) throw new Error('programs_unavailable');
    return parseProgramsDocument(await response.json());
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
