import { CmsError } from './errors.mjs';
import { ADMIN_EMAIL } from './auth.mjs';
import { assertNewsroomCategory, getNewsroomCategory, isNewsroomOwner } from './newsroom-access.mjs';
import { directBreakingApprovalSql, mayPublishBreakingDirectly } from './newsroom-publishing-policy.mjs';
import { currentMemberCapabilitySql, hasNewsroomCapability, roleCapabilitySql } from './newsroom-roles.mjs';

const CORE_FIELDS = ['title', 'slug', 'summary', 'body', 'imageUrl', 'author', 'facebookCaption', 'instagramCaption', 'channels', 'removeAt'];
const META_FIELDS = ['categoryId', 'reviewerEmail', 'requireOwnerApproval'];
const ACTIONS = ['submit', 'return', 'approve', 'schedule', 'publish', 'cancel', 'retry', 'expiry', 'retry-removal', 'delete', 'restore', 'unpublish', 'translate', 'request-edit', 'approve-edit', 'request-owner-approval', 'owner-approve'];
const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const fail = (code, status = 400) => { throw new CmsError(`newsroom_${code}`, status); };
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const statement = (env, sql, ...args) => env.CMS_DB.prepare(sql).bind(...args);
const rows = async (env, sql, ...args) => (await statement(env, sql, ...args).all()).results || [];
const checkRevision = value => { if (!Number.isSafeInteger(value) || value < 1) fail('revision_required'); };
const isOwner = isNewsroomOwner;
const has = (identity, capability) => hasNewsroomCapability(identity, `newsroom.posts.${capability}`);
const canReview = identity => has(identity, 'review');
const all = (...guards) => ({ sql: guards.map(guard => `(${guard.sql})`).join(' AND ') || '1', args: guards.flatMap(guard => guard.args || []) });
const any = (...guards) => ({ sql: guards.map(guard => `(${guard.sql})`).join(' OR ') || '0', args: guards.flatMap(guard => guard.args || []) });
const literal = (sql, ...args) => ({ sql, args });
const actorEmail = identity => {
  if (!identity || !hasNewsroomCapability(identity, 'newsroom.access')
    || identity.newsroomRole === 'owner' && !isOwner(identity)
    || typeof identity.email !== 'string' || !emailPattern.test(identity.email)) fail('access_denied', 403);
  return identity.email.toLowerCase();
};
const only = (input, fields) => {
  if (!object(input) || Object.keys(input).some(key => !fields.includes(key))) fail('invalid_input');
};
const feedbackText = (input, required = false) => {
  const value = input.feedback ?? '';
  if (typeof value !== 'string' || value.length > 2000 || [...value].some(char => {
    const code = char.charCodeAt(0); return code === 127 || code < 32 && ![9, 10, 13].includes(code);
  })
    || required && !value.trim()) fail('feedback_required');
  return value.trim();
};
const safe = async action => {
  try { return await action(); }
  catch (error) {
    if (error instanceof CmsError) throw error;
    if (/no such (?:table|column)|has no column named/i.test(String(error?.message))) fail('setup_required', 503);
    fail('storage_unavailable', 503);
  }
};

/** Category-scoped, revision-bound Newsroom operations around the delivery engine. */
export function createNewsroomEditorial({ center, now = Date.now } = {}) {
  if (!center) throw new Error('publishing_center_required');
  const readAuthority = (identity, alias = 'w') => {
    if (isOwner(identity)) return literal('1');
    return all(any(
      all(literal(`${alias}.author_email=?`, identity.email), roleCapabilitySql(identity, 'newsroom.posts.read')),
      all(literal(`${alias}.author_email<>?`, identity.email), roleCapabilitySql(identity, 'newsroom.posts.read-all'))),
    literal(`EXISTS(SELECT 1 FROM newsroom_memberships read_member WHERE read_member.email=? AND read_member.active=1
      AND (read_member.category_ids_json IS NULL OR EXISTS(SELECT 1 FROM json_each(read_member.category_ids_json) WHERE value=${alias}.category_id)))`, identity.email));
  };
  const historyFor = (env, id) => rows(env, `SELECT id,revision,actor,action,feedback,summary_json,at FROM newsroom_editorial_events
    WHERE post_id=? ORDER BY at DESC,id DESC LIMIT 50`, id);
  const workflow = async (env, id, identity = null) => {
    const access = identity ? readAuthority(identity) : literal('1');
    const value = await statement(env, `SELECT w.*,p.approved_revision,c.owner_approval,c.active AS category_active,c.revision AS category_revision,
      ${directBreakingApprovalSql('w', 'p')} AS breaking_direct_valid
      FROM newsroom_post_workflow w JOIN cms_publishing_posts p ON p.id=w.post_id
      JOIN newsroom_categories c ON c.id=w.category_id WHERE w.post_id=? AND (${access.sql})`, id, ...access.args).first();
    if (!value) fail(identity ? 'access_denied' : 'not_found', identity ? 403 : 404);
    return value;
  };
  const readScope = (identity, meta) => {
    const email = actorEmail(identity);
    assertNewsroomCategory(identity, meta.category_id);
    if (!has(identity, meta.author_email === email ? 'read' : 'read-all')) fail('access_denied', 403);
  };
  const hasOwnerApproval = meta => meta.approved_revision !== null && meta.owner_approved_revision === meta.approved_revision;
  const ownerRequired = meta => meta.owner_required === 1 || meta.owner_approval === 1;
  const ownerPending = meta => ownerRequired(meta) && !hasOwnerApproval(meta) && meta.breaking_direct_valid !== 1;
  const changeConsent = (identity, meta, revision) => has(identity, 'edit-direct')
    || meta.author_email === identity.email && has(identity, 'edit-own')
    || has(identity, 'edit-request') && meta.edit_requested_by === identity.email && meta.edit_approved_by === meta.author_email && meta.edit_approved_revision === revision;
  const requireDraftEdit = (identity, meta, revision) => {
    if (!changeConsent(identity, meta, revision)) fail('editor_approval_required', 403);
  };
  const validateReviewer = async (env, email, categoryId) => {
    if (email === null || email === undefined || email === '') return ADMIN_EMAIL;
    if (typeof email !== 'string' || email.length > 254 || !emailPattern.test(email)) fail('reviewer_invalid');
    const value = email.toLowerCase().trim();
    if (value === ADMIN_EMAIL) return value;
    const member = await statement(env, `SELECT email FROM newsroom_memberships WHERE email=? AND
      ${currentMemberCapabilitySql('newsroom_memberships.email', 'newsroom.posts.review', { categorySql: '?' })}`, value, categoryId).first();
    if (!member) fail('reviewer_invalid');
    return value;
  };
  const metadataInput = async (env, identity, input, current = null) => {
    const categoryId = input.categoryId ?? current?.category_id ?? 'general';
    if (typeof categoryId !== 'string') fail('category_invalid');
    assertNewsroomCategory(identity, categoryId);
    const category = await getNewsroomCategory(env, categoryId);
    const reviewerEmail = await validateReviewer(env,
      Object.hasOwn(input, 'reviewerEmail') ? input.reviewerEmail : current?.reviewer_email, categoryId);
    let required = input.requireOwnerApproval ?? Boolean(current?.owner_required);
    if (typeof required !== 'boolean') fail('invalid_input');
    if (current?.owner_required === 1 && !required && !isOwner(identity)) fail('owner_approval_required', 403);
    // Reclassification must not silently discard an existing category's owner
    // review requirement. Only an owner can explicitly lower that gate.
    if (current && current.category_id !== categoryId && current.owner_approval === 1 && !isOwner(identity)) required = true;
    return { categoryId, reviewerEmail, requireOwnerApproval: required, category };
  };
  const publishingAuthority = (identity, meta) => identity.newsroomCanPublish === true
    && (has(identity, 'publish') || has(identity, 'publish-unrestricted') && !ownerRequired(meta));
  const mayStop = (identity, meta) => has(identity, 'stop') && (has(identity, 'publish') || !ownerRequired(meta));
  const mayTranslate = (identity, value, meta) => changeConsent(identity, meta, value.revision)
    && (value.state === 'draft' || has(identity, 'edit-direct') && ['review', 'approved'].includes(value.state)
      || value.state === 'scheduled' && has(identity, 'edit-direct') && has(identity, 'publish') && mayStop(identity, meta)
        && (!ownerPending(meta) || isOwner(identity) || mayPublishBreakingDirectly(identity, meta)));
  const mayExecute = (identity, value, meta, action) => {
    if (action === 'update') return changeConsent(identity, meta, value.revision)
      && (value.state === 'draft' || has(identity, 'edit-direct') && ['review', 'approved'].includes(value.state));
    if (action === 'translate') return mayTranslate(identity, value, meta);
    if (action === 'submit') return has(identity, 'submit') && (meta.author_email === identity.email || canReview(identity));
    if (action === 'request-edit') return has(identity, 'edit-request') && !has(identity, 'edit-direct')
      && ['draft', 'review'].includes(value.state) && meta.author_email !== identity.email;
    if (action === 'approve-edit') return value.state === 'draft' && has(identity, 'edit-own')
      && meta.author_email === identity.email && Boolean(meta.edit_requested_by);
    if (action === 'owner-approve') return isOwner(identity);
    if (['publish', 'schedule', 'retry'].includes(action)) return publishingAuthority(identity, meta)
      && (action !== 'schedule' || has(identity, 'schedule')) && (action !== 'retry' || has(identity, 'stop'))
      && (!ownerPending(meta) || isOwner(identity) || mayPublishBreakingDirectly(identity, meta));
    if (['cancel', 'expiry', 'retry-removal', 'unpublish'].includes(action)) return mayStop(identity, meta);
    if (action === 'delete') return has(identity, 'delete') && (value.state !== 'scheduled' || mayStop(identity, meta));
    if (action === 'restore') return has(identity, 'restore');
    return canReview(identity);
  };
  const capabilityGuard = (identity, capability, meta, publishFlag = false) => roleCapabilitySql(identity,
    `newsroom.posts.${capability}`, { categoryId: meta.category_id ?? meta.categoryId, publishFlag });
  const categoryGuard = meta => literal(`EXISTS(SELECT 1 FROM newsroom_categories WHERE id=? AND active=1 AND revision=?)`,
    meta.category_id ?? meta.categoryId, meta.category_revision ?? meta.category?.revision);
  const reviewerGuard = meta => (meta.reviewerEmail ?? meta.reviewer_email) === ADMIN_EMAIL ? literal('1')
    : literal(currentMemberCapabilitySql('?', 'newsroom.posts.review', { categorySql: '?' }),
      meta.reviewerEmail ?? meta.reviewer_email, meta.categoryId ?? meta.category_id);
  const unrestrictedGuard = meta => literal(`EXISTS(SELECT 1 FROM newsroom_post_workflow guard_workflow
    JOIN newsroom_categories guard_category ON guard_category.id=guard_workflow.category_id
    WHERE guard_workflow.post_id=? AND guard_workflow.owner_required=0 AND guard_category.owner_approval=0 AND guard_category.active=1)`, meta.post_id);
  const publishingGuard = (identity, meta) => {
    const authority = any(capabilityGuard(identity, 'publish', meta, true),
      all(capabilityGuard(identity, 'publish-unrestricted', meta, true), unrestrictedGuard(meta)));
    if (isOwner(identity)) return authority;
    const direct = capabilityGuard(identity, 'breaking-direct', meta, 'breaking');
    return all(authority, literal(`EXISTS(SELECT 1 FROM newsroom_post_workflow guard_workflow
      JOIN newsroom_categories guard_category ON guard_category.id=guard_workflow.category_id
      JOIN cms_publishing_posts guard_post ON guard_post.id=guard_workflow.post_id
      WHERE guard_workflow.post_id=? AND ((guard_workflow.owner_required=0 AND guard_category.owner_approval=0)
        OR (guard_post.approved_revision IS NOT NULL AND guard_workflow.owner_approved_revision=guard_post.approved_revision)
        OR ${directBreakingApprovalSql('guard_workflow', 'guard_post')}
        OR (guard_workflow.category_id='breaking-news' AND guard_workflow.owner_required=0 AND (${direct.sql}))))`,
    meta.post_id, ...direct.args));
  };
  const stopGuard = (identity, meta) => all(capabilityGuard(identity, 'stop', meta, true),
    any(capabilityGuard(identity, 'publish', meta, true), unrestrictedGuard(meta)));
  const editGuard = (identity, meta, revision) => any(
    all(capabilityGuard(identity, 'edit-own', meta), literal('EXISTS(SELECT 1 FROM newsroom_post_workflow WHERE post_id=? AND author_email=?)', meta.post_id, identity.email)),
    capabilityGuard(identity, 'edit-direct', meta),
    all(capabilityGuard(identity, 'edit-request', meta), literal(`EXISTS(SELECT 1 FROM newsroom_post_workflow WHERE post_id=?
      AND edit_requested_by=? AND edit_approved_by=author_email AND edit_approved_revision=?)`, meta.post_id, identity.email, revision)));
  const writeGuard = (identity, meta, action, value, next = null) => {
    let authority;
    if (['update', 'translate'].includes(action)) {
      authority = editGuard(identity, meta, value.revision);
      if (value.state !== 'draft') authority = all(authority, capabilityGuard(identity, 'edit-direct', meta));
      if (value.state === 'scheduled') authority = all(authority, capabilityGuard(identity, 'publish', meta, true),
        stopGuard(identity, meta), publishingGuard(identity, meta));
    } else if (['publish', 'schedule', 'retry'].includes(action)) {
      authority = publishingGuard(identity, meta);
      if (action !== 'publish') authority = all(authority, capabilityGuard(identity, action === 'schedule' ? 'schedule' : 'stop', meta));
    } else if (['cancel', 'expiry', 'retry-removal', 'unpublish'].includes(action)) {
      authority = stopGuard(identity, meta);
    } else if (action === 'delete') {
      authority = capabilityGuard(identity, 'delete', meta);
      if (value.state === 'scheduled') authority = all(authority, stopGuard(identity, meta));
    } else if (action === 'owner-approve') authority = literal(isOwner(identity) ? '1' : '0');
    else if (action === 'approve-edit') authority = all(capabilityGuard(identity, 'edit-own', meta),
      literal('EXISTS(SELECT 1 FROM newsroom_post_workflow WHERE post_id=? AND author_email=? AND edit_requested_by IS NOT NULL)', meta.post_id, identity.email));
    else authority = capabilityGuard(identity, ({ submit: 'submit', 'request-edit': 'edit-request', restore: 'restore' })[action] || 'review', meta);
    if (action === 'submit' && meta.author_email !== identity.email) authority = all(authority, capabilityGuard(identity, 'review', meta));
    if (action === 'request-edit') {
      const direct = capabilityGuard(identity, 'edit-direct', meta);
      authority = all(authority, literal(`NOT (${direct.sql})`, ...direct.args));
    }
    return all(authority, capabilityGuard(identity, meta.author_email === identity.email ? 'read' : 'read-all', meta),
      categoryGuard(meta), ...(next ? [categoryGuard(next), reviewerGuard(next), roleCapabilitySql(identity,
      `newsroom.posts.${has(identity, 'edit-direct') ? 'edit-direct' : meta.author_email === identity.email ? 'edit-own' : 'edit-request'}`,
      { categoryId: next.categoryId })] : []));
  };
  const availableActions = (identity, value, meta) => {
    if (value.deletedAt) return mayExecute(identity, value, meta, 'restore') ? ['restore'] : [];
    const actions = [];
    if (value.state === 'draft') {
      actions.push('submit', 'update', 'request-edit');
      if (meta.edit_approved_revision !== value.revision) actions.push('approve-edit');
    }
    if (['review', 'approved'].includes(value.state)) {
      actions.push('return', 'update');
      if (value.state === 'review') actions.push('approve', 'request-owner-approval');
      if (value.state === 'review') actions.push('request-edit');
      if (ownerPending(meta)) actions.push('owner-approve');
      actions.push('publish');
      if (value.state === 'approved') actions.push('schedule');
    }
    if (['scheduled', 'cancelled'].includes(value.state)) actions.push('return');
    actions.push('translate');
    if (['scheduled', 'cancelled'].includes(value.state)) {
      actions.push('request-edit');
      if (meta.edit_approved_revision !== value.revision) actions.push('approve-edit');
    }
    if (value.state === 'scheduled') {
      actions.push('cancel', 'retry', 'expiry', 'retry-removal', 'unpublish');
      if (ownerPending(meta)) actions.push('owner-approve');
    }
    if (['scheduled', 'cancelled'].includes(value.state)) actions.push('delete');
    return [...new Set(actions)].filter(action => mayExecute(identity, value, meta, action));
  };
  const decorate = async (env, value, identity, meta = null, suppliedHistory = null) => {
    meta ||= await workflow(env, value.id, identity);
    readScope(identity, meta);
    const history = suppliedHistory ?? await historyFor(env, value.id);
    return { ...value, newsroom: {
      categoryId: meta.category_id, authorEmail: meta.author_email, reviewerEmail: meta.reviewer_email,
      requireOwnerApproval: meta.owner_required === 1, effectiveOwnerApproval: ownerRequired(meta), ownerApprovalPending: ownerPending(meta),
      editRequestedBy: meta.edit_requested_by, editApprovedBy: meta.edit_approved_by, editApprovedRevision: meta.edit_approved_revision,
      lastFeedback: meta.last_feedback,
      availableActions: availableActions(identity, value, meta),
      history: history.map(item => ({ id: item.id, revision: item.revision, actor: item.actor, action: item.action,
        feedback: item.feedback, summary: JSON.parse(item.summary_json), at: new Date(item.at).toISOString() })),
    } };
  };
  const recipientsForOwners = async () => [ADMIN_EMAIL];
  const effects = (env, identity, { metadata, event, feedback = '', changes = [], recipients = [], clearConsent = false,
    requestEdit = false, approveEdit = false, ownerApproval = false, breakingDirectApproval = false, clearOwnerApproval = false,
    publicationRequest = false, create = false } = {}) => async context => {
    const { id, token, at, revision, current, value } = context;
    const author = metadata.authorEmail ?? metadata.author_email ?? identity.email;
    const category = metadata.categoryId ?? metadata.category_id;
    const reviewer = metadata.reviewerEmail ?? metadata.reviewer_email ?? null;
    const required = metadata.requireOwnerApproval ?? Boolean(metadata.owner_required);
    const approvedRevision = context.action === 'publish' || context.action === 'approve' ? revision : current?.approved_revision ?? null;
    const invalidateOwner = clearOwnerApproval && (context.action !== 'translate' || context.translationChanged !== false);
    const ownerRevision = ownerApproval ? approvedRevision : invalidateOwner ? null : metadata.owner_approved_revision ?? null;
    const directRevision = breakingDirectApproval ? approvedRevision : invalidateOwner || ownerApproval ? null : metadata.breaking_direct_revision ?? null;
    const directBy = breakingDirectApproval ? identity.email : invalidateOwner || ownerApproval ? null : metadata.breaking_direct_by ?? null;
    const requested = requestEdit ? identity.email : clearConsent ? null : metadata.edit_requested_by ?? null;
    const approvedBy = approveEdit ? identity.email : clearConsent || requestEdit ? null : metadata.edit_approved_by ?? null;
    const editRevision = approveEdit ? revision : clearConsent || requestEdit ? null : metadata.edit_approved_revision ?? null;
    const lastFeedback = feedback || metadata.last_feedback || '';
    const publicationBy = publicationRequest || ['publish', 'schedule', 'retry'].includes(context.action) ? identity.email : metadata.publication_requested_by ?? null;
    const saved = create ? statement(env, `INSERT INTO newsroom_post_workflow
      (post_id,category_id,author_email,reviewer_email,owner_required,owner_approved_revision,breaking_direct_revision,breaking_direct_by,edit_requested_by,edit_approved_by,edit_approved_revision,last_feedback,publication_requested_by,mutation_token)
      SELECT id,?,?,?,?,?,?,?,?,?,?,?,?,? FROM cms_publishing_posts WHERE id=? AND mutation_token=?`,
    category, author, reviewer, required ? 1 : 0, ownerRevision, directRevision, directBy, requested, approvedBy, editRevision, lastFeedback, publicationBy, token, id, token)
      : statement(env, `UPDATE newsroom_post_workflow SET category_id=?,reviewer_email=?,owner_required=?,owner_approved_revision=?,breaking_direct_revision=?,breaking_direct_by=?,
        edit_requested_by=?,edit_approved_by=?,edit_approved_revision=?,last_feedback=?,publication_requested_by=?,mutation_token=?
        WHERE post_id=? AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`,
      category, reviewer, required ? 1 : 0, ownerRevision, directRevision, directBy, requested, approvedBy, editRevision, lastFeedback, publicationBy, token, id, id, token);
    const actualChanges = context.action === 'translate' && context.translationChanged === false ? [] : changes;
    const result = [saved, statement(env, `INSERT INTO newsroom_editorial_events(id,post_id,revision,actor,action,feedback,summary_json,at,mutation_token)
      SELECT ?,id,revision,?,?,?,?,?,? FROM cms_publishing_posts WHERE id=? AND mutation_token=?`,
    globalThis.crypto.randomUUID(), identity.email, event, feedback, JSON.stringify(actualChanges), at, token, id, token)];
    const payload = JSON.stringify({ postId: id, title: value?.title ?? current?.title ?? '', actor: identity.email,
      feedback, changes: actualChanges, revision, categoryId: category });
    const locale = (current?.source_language ?? (/\p{Script=Arabic}/u.test(value?.title || '') ? 'ar' : 'en')) === 'en' ? 'en' : 'ar';
    for (const recipient of [...new Set(recipients)].filter(email => typeof email === 'string' && emailPattern.test(email))) {
      result.push(statement(env, `INSERT INTO newsroom_notifications
        (id,dedupe_key,post_id,recipient,event,payload_json,locale,status,attempts,next_attempt_at,created_at,updated_at)
        SELECT ?,?,id,?,?,?,?, 'pending',0,?,?,? FROM cms_publishing_posts WHERE id=? AND mutation_token=?
        ON CONFLICT(dedupe_key) DO NOTHING`, globalThis.crypto.randomUUID(), `${id}:${revision}:${event}:${recipient}`,
      recipient, event, payload, locale, at, at, at, id, token));
    }
    return result;
  };
  const get = (env, id, identity) => safe(async () => {
    actorEmail(identity);
    const value = await center.get(env, id), history = await historyFor(env, id);
    const meta = await workflow(env, id, identity);
    readScope(identity, meta);
    return decorate(env, value, identity, meta, history);
  });
  const touch = async (env, value, identity, effect, authorization) => {
    const token = globalThis.crypto.randomUUID(), at = now();
    const statements = [statement(env, `UPDATE cms_publishing_posts SET revision=revision+1,updated_at=?,updated_by=?,mutation_token=?
      WHERE id=? AND revision=? AND state=? AND deleted_at IS NULL AND (${authorization.sql}) RETURNING id`,
    at, identity.email, token, value.id, value.revision, value.state, ...authorization.args),
    statement(env, `INSERT INTO cms_publishing_audit(id,post_id,revision,actor,action,at)
      SELECT ?,id,revision,?,?,? FROM cms_publishing_posts WHERE id=? AND mutation_token=?`,
    globalThis.crypto.randomUUID(), identity.email, 'newsroom_workflow', at, value.id, token),
    ...await effect({ id: value.id, token, at, revision: value.revision + 1, current: {
      title: value.title, source_language: value.sourceLanguage, approved_revision: (await workflow(env, value.id)).approved_revision,
    }, action: 'note' })];
    const result = await env.CMS_DB.batch(statements);
    if (!result[0]?.results?.length) fail('revision_conflict', 409);
    return get(env, value.id, identity);
  };
  return {
    status: (env, identity) => safe(async () => {
      actorEmail(identity);
      const status = await center.status(env);
      try {
        await statement(env, `SELECT w.post_id,e.id,n.id AS notification_id FROM newsroom_post_workflow w
          LEFT JOIN newsroom_editorial_events e ON e.post_id=w.post_id LEFT JOIN newsroom_notifications n ON n.post_id=w.post_id WHERE 0`).first();
        return { ...status, newsroom: { ready: true, reason: null } };
      } catch (error) {
        return { ...status, enabled: false, newsroom: { ready: false,
          reason: /no such (?:table|column)/i.test(String(error?.message)) ? 'migration_required' : 'unavailable' } };
      }
    }),
    get,
    list: (env, { offset = 0, deleted = false } = {}, identity) => safe(async () => {
      actorEmail(identity);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000 || typeof deleted !== 'boolean') fail('invalid_query');
      const categories = identity.newsroomCategories;
      if (categories !== null && !Array.isArray(categories)) fail('access_denied', 403);
      if (!has(identity, 'read') && !has(identity, 'read-all')) fail('access_denied', 403);
      const access = readAuthority(identity);
      const page = await center.list(env, { offset, deleted }, {
        where: `EXISTS(SELECT 1 FROM newsroom_post_workflow w WHERE w.post_id=cms_publishing_posts.id AND (${access.sql}))`, parameters: access.args,
      });
      if (!page.posts.length) return page;
      const ids = JSON.stringify(page.posts.map(item => item.id));
      const historyRows = await rows(env, `SELECT * FROM (SELECT id,post_id,revision,actor,action,feedback,summary_json,at,
        ROW_NUMBER() OVER(PARTITION BY post_id ORDER BY at DESC,id DESC) AS position FROM newsroom_editorial_events
        WHERE post_id IN(SELECT value FROM json_each(?))) WHERE position<=50 ORDER BY at DESC,id DESC`, ids);
      const metadata = new Map((await rows(env, `SELECT w.*,p.approved_revision,c.owner_approval,c.active AS category_active,c.revision AS category_revision,
        ${directBreakingApprovalSql('w', 'p')} AS breaking_direct_valid
        FROM newsroom_post_workflow w JOIN cms_publishing_posts p ON p.id=w.post_id JOIN newsroom_categories c ON c.id=w.category_id
        WHERE w.post_id IN(SELECT value FROM json_each(?)) AND (${access.sql})`, ids, ...access.args)).map(item => [item.post_id, item]));
      const history = new Map(page.posts.map(item => [item.id, []]));
      for (const item of historyRows) history.get(item.post_id)?.push(item);
      const posts = await Promise.all(page.posts.map(item => {
        const meta = metadata.get(item.id);
        if (!meta) fail('access_denied', 403);
        return decorate(env, item, identity, meta, history.get(item.id));
      }));
      return { ...page, posts };
    }),
    create: (env, input, identity) => safe(async () => {
      actorEmail(identity);
      if (!has(identity, 'create') || !has(identity, 'read')) fail('action_not_allowed', 403);
      only(input, [...CORE_FIELDS, ...META_FIELDS]);
      const meta = await metadataInput(env, identity, input);
      const core = Object.fromEntries(CORE_FIELDS.filter(key => Object.hasOwn(input, key)).map(key => [key, input[key]]));
      const created = await center.create(env, core, identity.email, { authorization: all(capabilityGuard(identity, 'create', meta),
        capabilityGuard(identity, 'read', meta), categoryGuard(meta), reviewerGuard(meta)), effects: effects(env, identity, {
        metadata: { ...meta, authorEmail: identity.email }, event: 'draft_created', create: true,
      }) });
      return get(env, created.id, identity);
    }),
    update: (env, id, input, identity) => safe(async () => {
      actorEmail(identity); only(input, [...CORE_FIELDS, ...META_FIELDS, 'revision', 'translation']); checkRevision(input.revision);
      const current = await center.get(env, id), meta = await workflow(env, id);
      readScope(identity, meta);
      if (current.revision !== input.revision) fail('revision_conflict', 409);
      if (!mayExecute(identity, current, meta, 'update')) fail('action_not_allowed', 403);
      const next = await metadataInput(env, identity, input, meta);
      const core = Object.fromEntries([...CORE_FIELDS, 'revision', 'translation'].filter(key => Object.hasOwn(input, key)).map(key => [key, input[key]]));
      const changes = [...CORE_FIELDS, ...META_FIELDS].filter(key => {
        const before = key === 'categoryId' ? meta.category_id : key === 'reviewerEmail' ? meta.reviewer_email
          : key === 'requireOwnerApproval' ? Boolean(meta.owner_required) : current[key];
        const after = key === 'categoryId' ? next.categoryId : key === 'reviewerEmail' ? next.reviewerEmail
          : key === 'requireOwnerApproval' ? next.requireOwnerApproval : input[key];
        return Object.hasOwn(input, key) && JSON.stringify(before) !== JSON.stringify(after);
      });
      if (Object.hasOwn(input, 'translation') && ['language', 'title', 'summary', 'body', 'author']
        .some(key => current.translation?.[key] !== input.translation?.[key])) changes.push('translation');
      const saved = await center.update(env, id, core, identity.email, {
        authorization: writeGuard(identity, meta, 'update', current, next), allowReviewEdit: has(identity, 'edit-direct'), effects: effects(env, identity, {
        metadata: { ...meta, ...next }, event: 'article_edited', changes, clearConsent: true, clearOwnerApproval: true,
        recipients: meta.author_email !== identity.email ? [meta.author_email] : [],
      }) });
      return get(env, saved.id, identity);
    }),
    command: (env, id, action, input, identity) => safe(async () => {
      actorEmail(identity);
      if (!ACTIONS.includes(action)) fail('invalid_action');
      only(input, ['revision', ...(action === 'schedule' ? ['scheduledAt'] : action === 'expiry' ? ['removeAt'] : []), 'feedback', 'reviewerEmail']);
      checkRevision(input.revision);
      const current = await center.get(env, id), meta = await workflow(env, id);
      readScope(identity, meta);
      if (current.revision !== input.revision) fail('revision_conflict', 409);
      const feedback = feedbackText(input, action === 'request-edit' || action === 'return' && ['review', 'approved'].includes(current.state));
      if (['publish', 'schedule'].includes(action) && publishingAuthority(identity, meta) && ownerPending(meta)
        && !isOwner(identity) && !mayPublishBreakingDirectly(identity, meta)) fail('owner_approval_required', 403);
      if (!mayExecute(identity, current, meta, action)) fail('action_not_allowed', 403);
      if (['publish', 'schedule', 'owner-approve', 'retry', 'cancel', 'expiry', 'retry-removal', 'unpublish'].includes(action)) {
        assertNewsroomCategory(identity, meta.category_id);
        await getNewsroomCategory(env, meta.category_id);
      }
      let event, recipients = [], effectiveAction = action;
      let authorization = writeGuard(identity, meta, action, current);
      let ownerApproval = false, breakingDirectApproval = false, clearOwnerApproval = false, clearConsent = false;
      const nextMeta = { ...meta };
      if (action === 'request-edit') {
        if (!['draft', 'review', 'scheduled', 'cancelled'].includes(current.state) || current.deletedAt) fail('invalid_transition', 409);
        recipients = [meta.author_email]; event = 'edit_approval_requested'; clearConsent = true;
        const opts = effects(env, identity, { metadata: nextMeta, event, feedback, recipients, clearConsent, requestEdit: true, clearOwnerApproval: current.state === 'review' });
        if (current.state === 'review') {
          const changed = await center.command(env, id, 'return', { revision: input.revision }, identity.email, { authorization, effects: opts });
          return get(env, changed.id, identity);
        }
        return touch(env, current, identity, opts, authorization);
      }
      if (action === 'approve-edit') {
        if (identity.email !== meta.author_email || !meta.edit_requested_by) fail('action_not_allowed', 403);
        if (!['draft', 'scheduled', 'cancelled'].includes(current.state) || current.deletedAt) fail('invalid_transition', 409);
        return touch(env, current, identity, effects(env, identity, { metadata: nextMeta, event: 'edit_approved', feedback,
          recipients: [meta.edit_requested_by], approveEdit: true }), authorization);
      }
      if (action === 'owner-approve' && current.state === 'scheduled') {
        if (!isOwner(identity)) fail('owner_approval_required', 403);
        return touch(env, current, identity, effects(env, identity, { metadata: nextMeta, event: 'article_approved', feedback,
          recipients: [meta.author_email, meta.reviewer_email], ownerApproval: true, publicationRequest: true }), authorization);
      }
      if (action === 'submit') {
        nextMeta.reviewer_email = await validateReviewer(env, Object.hasOwn(input, 'reviewerEmail') ? input.reviewerEmail : meta.reviewer_email, meta.category_id);
        authorization = all(authorization, reviewerGuard(nextMeta));
        event = meta.last_feedback ? 'revisions_submitted' : 'article_submitted'; recipients = [nextMeta.reviewer_email]; clearConsent = true; clearOwnerApproval = true;
      } else if (action === 'return') {
        event = ['review', 'approved'].includes(current.state) ? 'revisions_requested' : 'article_restored';
        nextMeta.reviewer_email = identity.email; recipients = [meta.author_email]; clearConsent = true; clearOwnerApproval = true;
      } else if (action === 'request-owner-approval') {
        effectiveAction = 'approve'; nextMeta.owner_required = 1; event = 'owner_approval_requested'; recipients = await recipientsForOwners(env);
      } else if (action === 'approve') {
        breakingDirectApproval = mayPublishBreakingDirectly(identity, meta);
        event = ownerRequired(meta) && !isOwner(identity) && !breakingDirectApproval ? 'owner_approval_requested' : 'article_approved';
        recipients = event === 'owner_approval_requested' ? await recipientsForOwners(env) : [meta.author_email];
        ownerApproval = isOwner(identity);
      } else if (['publish', 'owner-approve'].includes(action)) {
        effectiveAction = 'publish'; event = 'article_scheduled'; recipients = [meta.author_email, meta.reviewer_email]; ownerApproval = isOwner(identity);
        breakingDirectApproval = mayPublishBreakingDirectly(identity, meta);
      } else if (action === 'schedule') {
        event = 'article_scheduled'; recipients = [meta.author_email, meta.reviewer_email]; ownerApproval = isOwner(identity);
        breakingDirectApproval = mayPublishBreakingDirectly(identity, meta);
      } else if (action === 'translate') {
        requireDraftEdit(identity, meta, current.revision);
        event = 'article_edited'; recipients = [...(meta.author_email !== identity.email ? [meta.author_email] : []),
          ...(['review', 'approved'].includes(current.state) ? [meta.reviewer_email] : [])]; clearConsent = true; clearOwnerApproval = true;
      } else {
        event = { cancel: 'article_cancelled', delete: 'article_deleted', restore: 'article_restored', unpublish: 'article_unpublished' }[action] || 'article_approved';
        recipients = [meta.author_email];
      }
      const coreInput = { revision: input.revision,
        ...(effectiveAction === 'schedule' ? { scheduledAt: input.scheduledAt ?? null } : effectiveAction === 'expiry' ? { removeAt: input.removeAt } : {}) };
      const changed = await center.command(env, id, effectiveAction, coreInput, identity.email, { authorization, effects: effects(env, identity, {
        metadata: nextMeta, event, feedback, recipients, ownerApproval, breakingDirectApproval, clearOwnerApproval, clearConsent,
        changes: action === 'translate' ? ['translation'] : [],
      }) });
      return get(env, changed.id, identity);
    }),
  };
}
