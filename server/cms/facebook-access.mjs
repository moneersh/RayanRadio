import { ADMIN_EMAIL } from './auth.mjs';
import { CmsError } from './errors.mjs';

const modes = new Set(['owner_only', 'newsroom_viewers']);
const owner = identity => identity?.email === ADMIN_EMAIL;
const reader = identity => owner(identity) || identity?.newsroomPermissions instanceof Set
  && identity.newsroomPermissions.has('newsroom.access') && identity.newsroomPermissions.has('newsroom.analytics.facebook.read');

/** Only the verified owner can choose whether authorized report readers see money. */
export function createFacebookFinancialAccess({ now = Date.now } = {}) {
  async function visibility(env) {
    if (!env.CMS_DB) return 'owner_only';
    try {
      const row = await env.CMS_DB.prepare('SELECT visibility FROM cms_facebook_financial_settings WHERE id=1').first();
      if (row && !modes.has(row.visibility)) throw new Error('invalid_visibility');
      return row?.visibility || 'owner_only';
    } catch { throw new CmsError('facebook_financial_settings_unavailable'); }
  }
  async function read(env, identity) {
    if (!reader(identity)) throw new CmsError('access_denied', 403);
    const mode = await visibility(env);
    return { visibility: mode, canViewFinancials: owner(identity) || mode === 'newsroom_viewers', canManage: owner(identity) };
  }
  async function update(env, identity, input) {
    if (!owner(identity)) throw new CmsError('access_denied', 403);
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length !== 1 || !modes.has(input.visibility)) {
      throw new CmsError('facebook_financial_visibility_invalid', 400);
    }
    if (!env.CMS_DB) throw new CmsError('cms_storage_not_configured');
    try {
      await env.CMS_DB.prepare(`INSERT INTO cms_facebook_financial_settings(id,visibility,updated_at,updated_by) VALUES(1,?,?,?)
        ON CONFLICT(id) DO UPDATE SET visibility=excluded.visibility,updated_at=excluded.updated_at,updated_by=excluded.updated_by`)
        .bind(input.visibility, now(), identity.email).run();
    } catch { throw new CmsError('facebook_financial_settings_unavailable'); }
    return read(env, identity);
  }
  return { read, update };
}

const restrictedMetric = metric => ({
  status: 'unavailable', value: null, source: typeof metric?.source === 'string' ? metric.source : '',
  reason: 'financial_access_restricted', period: typeof metric?.period === 'string' ? metric.period : 'lifetime',
  asOf: null, currency: null, unit: null,
});

/** Project a fresh response, never modifying a full report shared by the cache. */
export function projectFacebookFinancials(report, access) {
  const result = structuredClone(report);
  // Unnormalized provider comparison values are restricted to the owner even
  // when newsroom viewers are allowed to see verified financial amounts.
  if (!access.canManage || !access.canViewFinancials) delete result.revenueVerification;
  if (!access.canViewFinancials) {
    if (result.revenue && typeof result.revenue === 'object') {
      result.revenue = Object.fromEntries(Object.entries(result.revenue).map(([key, value]) => [key, restrictedMetric(value)]));
    }
    if (Array.isArray(result.items)) {
      result.items = result.items.map(item => ({ ...item, estimatedEarnings: restrictedMetric(item.estimatedEarnings) }));
    }
  }
  result.financialAccess = { visibility: access.visibility, canViewFinancials: access.canViewFinancials, canManage: access.canManage };
  return result;
}
