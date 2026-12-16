import type { StaffData, StaffDepartment, StaffMember } from '../types/staff';
import { getAssetPath } from '../../../utils/assets';
import { STAFF_SOCIAL_PLATFORMS, emptyStaffSocialLinks, normalizeStaffSocialLink } from '../utils/staffSocialLinks';
import { assignStaffProfileSlugs, isStaffProfileSlug } from '../../../../shared/staff-profile.mjs';

export const STAFF_CMS_ORIGIN = 'https://admin.rayanfm.net';

/** Only the public CMS origin belongs in frontend configuration. */
export function resolveStaffApiOrigin(baseUrl: string | undefined, development = false): string | null {
  const configured = baseUrl?.trim();
  if (!configured) return development ? '' : STAFF_CMS_ORIGIN;
  if (!/^https?:\/\/[^/]+\/?$/i.test(configured) || /[\s\\@?#]/.test(configured)
    || [...configured].some(character => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) return null;
  try {
    const url = new URL(configured);
    const loopback = url.hostname === 'localhost' || url.hostname === '[::1]' || /^127\.\d+\.\d+\.\d+$/.test(url.hostname);
    if (url.username || url.password || url.pathname !== '/' || url.search || url.hash
      || (url.protocol !== 'https:' && !(development && url.protocol === 'http:' && loopback))) return null;
    return url.origin;
  } catch { return null; }
}

/** Accept station portraits and uploaded CMS media without rewriting absolute URLs. */
export function staffImageUrl(value: string, origin = resolveStaffApiOrigin(import.meta.env?.VITE_STAFF_API_BASE_URL, import.meta.env?.DEV), development = import.meta.env?.DEV): string {
  if (!value || value.length > 2048 || /[\\?#]/.test(value)) return '';
  if (/^\/?images\/staff\/[\w.-]+\.(?:webp|png|jpe?g)$/i.test(value)) return getAssetPath(value);
  if (/^\/media\/[\w.-]+\.(?:webp|png|jpe?g)$/i.test(value)) return origin === null ? '' : `${origin}${value}`;
  try {
    const url = new URL(value);
    const hosts = new Set(['rayanfm.net', 'www.rayanfm.net', 'admin.rayanfm.net']);
    if (origin) hosts.add(new URL(origin).host);
    const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
    if (url.username || url.password || !hosts.has(url.host) && !(development && loopback)
      || url.protocol !== 'https:' && !(development && loopback && url.protocol === 'http:')
      || !/\.(?:webp|png|jpe?g)$/i.test(url.pathname)) return '';
    return url.href;
  } catch { return ''; }
}

type Data = Record<string, unknown>;
const object = (value: unknown): value is Data => value !== null && typeof value === 'object' && !Array.isArray(value);
const text = (value: unknown, limit: number, empty = false): value is string => typeof value === 'string' && value.length <= limit && (empty || value.trim().length > 0);
const integer = (value: unknown): value is number => Number.isSafeInteger(value) && Number(value) >= 0;
const invalid = (): never => { throw new Error('invalid_staff_response'); };

/** Validate the complete public document before replacing the last readable roster. */
export function parseStaffData(value: unknown): StaffData {
  if (!object(value) || !object(value.teamInfo) || !object(value.metadata)
    || !Array.isArray(value.members) || value.members.length > 100
    || !Array.isArray(value.departments) || value.departments.length > 100) return invalid();
  const team = value.teamInfo;
  if (!text(team.titleAr, 200) || !text(team.titleEn, 200)
    || !text(team.descriptionAr, 6000, true) || !text(team.descriptionEn, 6000, true)) return invalid();
  const ids = new Set<string>();
  const members: StaffMember[] = value.members.map(member => {
    if (!object(member) || !text(member.id, 80) || !/^[A-Za-z0-9_-]{1,80}$/.test(member.id) || ids.has(member.id)
      || !text(member.nameAr, 120) || !text(member.nameEn, 120)
      || !text(member.positionAr, 1000) || !text(member.positionEn, 2560)
      || !text(member.image, 2048, true) || !object(member.bio)
      || !text(member.bio.ar, 5000, true) || !text(member.bio.en, 9600, true)
      || member.sortOrder !== undefined && (!integer(member.sortOrder) || member.sortOrder > 1000)
      || member.revision !== undefined && !integer(member.revision)
      || member.active !== undefined && typeof member.active !== 'boolean'
      || member.createdAt !== undefined && (!text(member.createdAt, 50) || !Number.isFinite(Date.parse(member.createdAt)))
      || member.updatedAt !== undefined && (!text(member.updatedAt, 50) || !Number.isFinite(Date.parse(member.updatedAt)))
      || member.profileSlug !== undefined && !isStaffProfileSlug(member.profileSlug)
      || member.profileAliases !== undefined && (!Array.isArray(member.profileAliases) || member.profileAliases.length > 1000 || !member.profileAliases.every(isStaffProfileSlug))
      || member.speciality !== undefined && !text(member.speciality, 200, true)
      || member.experience !== undefined && !text(member.experience, 200, true)
      || member.programs !== undefined && (!Array.isArray(member.programs) || member.programs.length > 100 || !member.programs.every(program => text(program, 200)))) return invalid();
    if (member.image && !staffImageUrl(member.image)) return invalid();
    const suppliedLinks = member.socialLinks === undefined ? {} : member.socialLinks;
    if (!object(suppliedLinks) || Object.keys(suppliedLinks).some(key => !STAFF_SOCIAL_PLATFORMS.includes(key as typeof STAFF_SOCIAL_PLATFORMS[number]))) return invalid();
    const socialLinks = emptyStaffSocialLinks();
    for (const platform of STAFF_SOCIAL_PLATFORMS) {
      const link = normalizeStaffSocialLink(platform, suppliedLinks[platform]);
      if (link === null) return invalid();
      socialLinks[platform] = link;
    }
    ids.add(member.id);
    return {
      id: member.id, nameAr: member.nameAr, nameEn: member.nameEn,
      positionAr: member.positionAr, positionEn: member.positionEn, image: member.image,
      bio: { ar: member.bio.ar, en: member.bio.en },
      socialLinks,
      ...(member.sortOrder !== undefined ? { sortOrder: member.sortOrder as number } : {}),
      ...(member.revision !== undefined ? { revision: member.revision as number } : {}),
      ...(member.active !== undefined ? { active: member.active as boolean } : {}),
      ...(member.createdAt !== undefined ? { createdAt: member.createdAt as string } : {}),
      ...(member.updatedAt !== undefined ? { updatedAt: member.updatedAt as string } : {}),
      ...(member.profileSlug !== undefined ? { profileSlug: member.profileSlug as string } : {}),
      ...(member.profileAliases !== undefined ? { profileAliases: member.profileAliases as string[] } : {}),
      ...(member.speciality !== undefined ? { speciality: member.speciality as string } : {}),
      ...(member.experience !== undefined ? { experience: member.experience as string } : {}),
      ...(member.programs !== undefined ? { programs: member.programs as string[] } : {}),
    };
  });
  const departments: StaffDepartment[] = value.departments.map(department => {
    if (!object(department) || !text(department.nameAr, 200) || !text(department.nameEn, 200)
      || !Array.isArray(department.memberIds) || !department.memberIds.every(id => text(id, 80))) return invalid();
    return { nameAr: department.nameAr, nameEn: department.nameEn, memberIds: department.memberIds as string[] };
  });
  const metadata = value.metadata;
  if (!integer(metadata.totalMembers) || metadata.totalMembers !== members.length
    || !integer(metadata.departments) || metadata.departments !== departments.length
    || !text(metadata.lastUpdated, 50) || !Number.isFinite(Date.parse(metadata.lastUpdated))
    || !text(metadata.version, 80)) return invalid();
  return {
    teamInfo: { titleAr: team.titleAr, titleEn: team.titleEn, descriptionAr: team.descriptionAr, descriptionEn: team.descriptionEn },
    members: assignStaffProfileSlugs(members), departments,
    metadata: { totalMembers: metadata.totalMembers, departments: metadata.departments, lastUpdated: metadata.lastUpdated, version: metadata.version },
  };
}

export async function fetchPublicStaff(signal?: AbortSignal): Promise<StaffData> {
  const origin = resolveStaffApiOrigin(import.meta.env?.VITE_STAFF_API_BASE_URL, import.meta.env?.DEV);
  if (origin === null) throw new Error('invalid_staff_configuration');
  const controller = new AbortController();
  const abort = () => controller.abort();
  if (signal?.aborted) abort();
  signal?.addEventListener('abort', abort, { once: true });
  const timeout = setTimeout(abort, 10000);
  try {
    const response = await fetch(`${origin}/api/staff`, {
      method: 'GET', headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', signal: controller.signal,
    });
    if (!response.ok) throw new Error('staff_unavailable');
    return parseStaffData(await response.json());
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abort);
  }
}
