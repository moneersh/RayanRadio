import type { StaffData } from '../features/staff/types/staff';
import type { PublishedChairmanMessage } from '../features/about/types/chairman';
import { parseStaffData, resolveStaffApiOrigin } from '../features/staff/services/staffApi';
import { parseChairmanMessage } from '../features/about/services/chairmanApi';
import type { ProgramsDocument } from '../features/programs/types/programs';
import { parseProgramsDocument } from '../features/programs/services/programsApi';
import type { CareersDocument } from '../features/careers/types/hr';
import { parseCareersDocument } from '../features/careers/services/careersApi';

export interface PrerenderContent {
  staff?: StaffData;
  chairman?: PublishedChairmanMessage | null;
  programs?: ProgramsDocument;
  careers?: CareersDocument;
  warnings: string[];
}

type ReadFailureCode = 'network' | 'timeout' | 'redirect' | 'invalid_response' | `HTTP ${number}`;
class PublicReadFailure extends Error {
  constructor(public code: ReadFailureCode, public retryable = false) { super('Public CMS content unavailable'); }
}
const timeoutFailure = (error: unknown, signal: AbortSignal) => signal.aborted
  || error instanceof Error && ['AbortError', 'TimeoutError'].includes(error.name);
const failureReason = (error: unknown) => error instanceof PublicReadFailure ? error.code : 'invalid_response';

/** Read only validated public, published content; never use a manager credential. */
export async function fetchPrerenderContent(origin: string, request: typeof fetch = fetch): Promise<PrerenderContent> {
  const publicOrigin = resolveStaffApiOrigin(origin, true);
  if (!publicOrigin) throw new Error('Invalid public CMS origin for prerendering');
  const nodeRuntime = Boolean((globalThis as { process?: { versions?: { node?: string } } }).process?.versions?.node);
  const read = async <T>(pathname: string, parse: (value: unknown) => T): Promise<T> => {
    for (let attempt = 0; attempt < 2; attempt++) {
      const signal = AbortSignal.timeout(8000);
      try {
        let response: Response;
        try {
          response = await request(`${publicOrigin}${pathname}`, {
            headers: { Accept: 'application/json', ...(nodeRuntime ? { 'User-Agent': 'RayanFM-Prerender/1.0' } : {}) },
            credentials: 'omit', cache: 'no-store', redirect: 'manual', signal,
          });
        } catch (error) {
          throw new PublicReadFailure(timeoutFailure(error, signal) ? 'timeout' : 'network', true);
        }
        if (!response.ok) {
          await response.body?.cancel().catch(() => {});
          if (response.status >= 300 && response.status < 400) throw new PublicReadFailure('redirect');
          throw new PublicReadFailure(`HTTP ${response.status}`, response.status === 429 || response.status >= 500);
        }
        let value: unknown;
        try { value = await response.json(); }
        catch (error) {
          if (timeoutFailure(error, signal)) throw new PublicReadFailure('timeout', true);
          throw new PublicReadFailure('invalid_response');
        }
        try { return parse(value); }
        catch { throw new PublicReadFailure('invalid_response'); }
      } catch (error) {
        if (attempt === 0 && error instanceof PublicReadFailure && error.retryable) continue;
        throw error;
      }
    }
    throw new PublicReadFailure('network');
  };
  const [staff, chairman, programs, careers] = await Promise.allSettled([
    read('/api/staff', parseStaffData),
    read('/api/public/chairman-message', parseChairmanMessage),
    read('/api/station-programs', parseProgramsDocument),
    read('/api/careers', parseCareersDocument),
  ]);
  const content: PrerenderContent = { warnings: [] };
  if (staff.status === 'fulfilled') content.staff = staff.value;
  else content.warnings.push(`Published staff unavailable (${failureReason(staff.reason)}); no staff profiles will be prerendered.`);
  if (chairman.status === 'fulfilled') content.chairman = chairman.value;
  else content.warnings.push(`Published chairman message unavailable (${failureReason(chairman.reason)}); no statement will be prerendered.`);
  if (programs.status === 'fulfilled') content.programs = programs.value;
  else content.warnings.push(`Published programs unavailable (${failureReason(programs.reason)}); no program content will be prerendered.`);
  if (careers.status === 'fulfilled') content.careers = careers.value;
  else content.warnings.push(`Published careers unavailable (${failureReason(careers.reason)}); no opportunity content will be prerendered.`);
  return content;
}

/** Profile pages must never silently disappear because the public roster failed. */
export function requirePublishedStaff(content: PrerenderContent): StaffData {
  if (!content.staff) throw new Error('Published staff content is unavailable; static deployment is blocked.');
  return content.staff;
}

export function requirePublishedCareers(content: PrerenderContent): CareersDocument {
  if (!content.careers) throw new Error('Published careers content is unavailable; static deployment is blocked.');
  return content.careers;
}

/** A valid empty directory is publishable; a failed CMS read is not. */
export function requirePublishedPrograms(content: PrerenderContent): ProgramsDocument {
  if (!content.programs) throw new Error('Published program content is unavailable; static deployment is blocked.');
  return content.programs;
}

/** A source/content timestamp is evidence; a rebuild or fetch time is not. */
export function latestContentDate(values: (string | undefined)[], now = Date.now()): string | undefined {
  const dates = values.flatMap(value => value && Number.isFinite(Date.parse(value)) && Date.parse(value) <= now ? [new Date(value).toISOString()] : []);
  return dates.sort().at(-1);
}
