import { ADMIN_EMAIL, createAccessAuthenticator } from './auth.mjs';
import { CmsError } from './errors.mjs';
const ALL = ['hr.access', 'hr.opportunities.read', 'hr.opportunities.create', 'hr.opportunities.update', 'hr.opportunities.publish', 'hr.opportunities.close', 'hr.applications.read', 'hr.applications.review', 'hr.applications.assign', 'hr.applications.hire', 'hr.applications.export', 'hr.applications.delete', 'hr.files.download', 'hr.settings.manage'];
export function hrPermissions(role) {
    return new Set(role === 'super_admin' ? ALL : role === 'hr_manager' ? ALL.filter(value => value !== 'hr.applications.delete')
        : role === 'hr_reviewer' ? ['hr.access', 'hr.opportunities.read', 'hr.applications.read', 'hr.applications.review', 'hr.files.download'] : []);
}
export async function hrIdentity(identity, env) {
    if (identity.email === ADMIN_EMAIL)
        return { ...identity, hrRole: 'super_admin', permissions: hrPermissions('super_admin'), cmsAccess: true };
    const member = await env.CMS_DB.prepare('SELECT role FROM hr_memberships WHERE email=? AND active=1').bind(identity.email).first();
    if (!member || !['hr_manager', 'hr_reviewer'].includes(member.role))
        throw new CmsError('access_denied', 403);
    return { ...identity, hrRole: member.role, permissions: hrPermissions(member.role), cmsAccess: false };
}
export const authenticateHrAccess = createAccessAuthenticator({ authorizeEmail: async (email, env) => email === ADMIN_EMAIL
        || Boolean(await env.CMS_DB.prepare('SELECT email FROM hr_memberships WHERE email=? AND active=1').bind(email).first()) });
export async function handleHrMemberships(request, env, identity) {
    const url = new URL(request.url);
    if (url.search)
        throw new CmsError('invalid_query', 400);
    const reviewers = url.pathname === '/api/admin/hr/reviewers';
    if (identity.hrRole !== 'super_admin' && !(reviewers && identity.hrRole === 'hr_manager'))
        throw new CmsError('access_denied', 403);
    const respond = (body, status = 200) => Response.json(body, { status, headers: { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow', 'X-Content-Type-Options': 'nosniff' } });
    if (request.method === 'GET') {
        const { results } = await env.CMS_DB.prepare(`SELECT email,role,active,revision,updated_at FROM hr_memberships${reviewers ? ' WHERE active=1' : ''} ORDER BY email`).all();
        return respond(reviewers ? { reviewers: [{ email: ADMIN_EMAIL, role: 'super_admin' }, ...results] } : { members: results.map(row => ({ ...row, active: row.active === 1 })), super_admin: ADMIN_EMAIL });
    }
    if (reviewers || !['PUT', 'DELETE'].includes(request.method))
        throw new CmsError('method_not_allowed', 405);
    if (request.headers.get('Content-Type')?.split(';')[0] !== 'application/json')
        throw new CmsError('json_required', 415);
    const raw = await request.text();
    if (raw.length > 2048)
        throw new CmsError('request_too_large', 413);
    let input;
    try {
        input = JSON.parse(raw);
    }
    catch {
        throw new CmsError('invalid_json', 400);
    }
    if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).some(key => !['email', 'role', 'active', 'revision'].includes(key))
        || typeof input.email !== 'string' || input.email.length > 254 || !/^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(input.email))
        throw new CmsError('hr_member_invalid', 400);
    const email = input.email.toLowerCase();
    if (email === ADMIN_EMAIL)
        throw new CmsError('super_admin_immutable', 403);
    const now = new Date().toISOString();
    const mutation = crypto.randomUUID();
    let operation;
    if (request.method === 'DELETE') {
        if (!Number.isSafeInteger(input.revision))
            throw new CmsError('revision_required', 400);
        operation = env.CMS_DB.prepare('UPDATE hr_memberships SET active=0,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE email=? AND revision=? RETURNING email').bind(now, identity.email, mutation, email, input.revision);
    }
    else {
        if (!['hr_manager', 'hr_reviewer'].includes(input.role) || typeof input.active !== 'boolean')
            throw new CmsError('hr_member_invalid', 400);
        const current = await env.CMS_DB.prepare('SELECT revision FROM hr_memberships WHERE email=?').bind(email).first();
        if (current && current.revision !== input.revision)
            throw new CmsError('revision_conflict', 409);
        operation = current ? env.CMS_DB.prepare('UPDATE hr_memberships SET role=?,active=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=? WHERE email=? AND revision=? RETURNING email').bind(input.role, input.active ? 1 : 0, now, identity.email, mutation, email, input.revision)
            : env.CMS_DB.prepare('INSERT INTO hr_memberships(email,role,active,updated_at,updated_by,mutation_token) VALUES(?,?,?,?,?,?) RETURNING email').bind(email, input.role, input.active ? 1 : 0, now, identity.email, mutation);
    }
    const saved = await env.CMS_DB.batch([operation, env.CMS_DB.prepare('INSERT INTO hr_audit(id,actor,action,entity_type,entity_id,at) SELECT ?,?,?,?,?,? WHERE EXISTS(SELECT 1 FROM hr_memberships WHERE email=? AND mutation_token=?)').bind(crypto.randomUUID(), identity.email, request.method === 'DELETE' ? 'membership_revoked' : 'membership_saved', 'membership', email, now, email, mutation)]);
    if (!saved[0].results.length)
        throw new CmsError('revision_conflict', 409);
    return respond({ success: true });
}
