import type { StaffData } from '../types/staff';
import type { PublishedChairmanMessage } from '../types/chairman';
import { parseStaffData, resolveStaffApiOrigin } from '../utils/staffApi';
import { parseChairmanMessage } from '../utils/chairmanApi';
import type { ProgramsDocument } from '../types/content';
import { parseProgramsDocument } from '../utils/programsApi';

export interface PrerenderContent {
  staff?: StaffData;
  chairman?: PublishedChairmanMessage | null;
  programs?: ProgramsDocument;
  warnings: string[];
}

/** Read only validated public, published content; never use a manager credential. */
export async function fetchPrerenderContent(origin: string, request: typeof fetch = fetch): Promise<PrerenderContent> {
  const publicOrigin = resolveStaffApiOrigin(origin, true);
  if (!publicOrigin) throw new Error('Invalid public CMS origin for prerendering');
  const read = async (pathname: string) => {
    const response = await request(`${publicOrigin}${pathname}`, {
      headers: { Accept: 'application/json' }, credentials: 'omit', cache: 'no-store', redirect: 'error',
      signal: AbortSignal.timeout(8000),
    });
    if (!response.ok) throw new Error('Public content unavailable');
    return response.json();
  };
  const [staff, chairman, programs] = await Promise.allSettled([
    read('/api/staff').then(parseStaffData),
    read('/api/public/chairman-message').then(parseChairmanMessage),
    read('/api/station-programs').then(parseProgramsDocument),
  ]);
  const content: PrerenderContent = { warnings: [] };
  if (staff.status === 'fulfilled') content.staff = staff.value;
  else content.warnings.push('Published staff unavailable; no staff profiles will be prerendered.');
  if (chairman.status === 'fulfilled') content.chairman = chairman.value;
  else content.warnings.push('Published chairman message unavailable; no statement will be prerendered.');
  if (programs.status === 'fulfilled') content.programs = programs.value;
  else content.warnings.push('Published programs unavailable; no program content will be prerendered.');
  return content;
}

/** A source/content timestamp is evidence; a rebuild or fetch time is not. */
export function latestContentDate(values: (string | undefined)[], now = Date.now()): string | undefined {
  const dates = values.flatMap(value => value && Number.isFinite(Date.parse(value)) && Date.parse(value) <= now ? [new Date(value).toISOString()] : []);
  return dates.sort().at(-1);
}
