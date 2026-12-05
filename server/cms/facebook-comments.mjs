import { CmsError } from './errors.mjs';

const PAGE_ID = '160133870515753';
const VERSION = 'v27.0';
const DAY = 86400000;
const AGE = 90 * DAY;
const VALIDITY = 30 * 60000;
const ROTATION = 6 * 3600000;
const PAGE_URL = 'https://www.facebook.com/RayanFMRadio';
const postId = value => typeof value === 'string' && new RegExp(`^${PAGE_ID}_[1-9]\\d{0,29}$`).test(value);
const commentId = value => typeof value === 'string' && /^[1-9]\d{0,29}(?:_[1-9]\d{0,29})?$/.test(value);
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const unavailableNode = value => object(value) && (value.code === 803 || value.code === 100 && value.error_subcode === 33);
const error = (code, status = 502, detail = null) => Object.assign(new CmsError(`facebook_comments_${code}`, status), { detail });
const iso = value => value ? new Date(value).toISOString() : null;
const rows = result => result.results || [];
const changes = result => result.meta?.changes || 0;

function config(env) {
  if (env.META_PAGE_ID !== PAGE_ID || env.META_GRAPH_VERSION !== VERSION || typeof env.META_PAGE_ACCESS_TOKEN !== 'string'
    || !/^[\x21-\x7e]{8,8192}$/.test(env.META_PAGE_ACCESS_TOKEN)) throw error('not_configured', 503);
  return { token: env.META_PAGE_ACCESS_TOKEN };
}
function database(env) {
  if (!env.CMS_DB?.prepare) throw new CmsError('cms_storage_not_configured', 503);
  return env.CMS_DB;
}
function flag(reason) { return reason || null; }
function screening(text) {
  if (text.length < 3 || text.length > 1000) return 'length';
  const digits = text.replace(/[٠-٩۰-۹]/g, value => String('٠١٢٣٤٥٦٧٨٩'.includes(value) ? '٠١٢٣٤٥٦٧٨٩'.indexOf(value) : '۰۱۲۳۴۵۶۷۸۹'.indexOf(value)));
  if (/(?:https?:\/\/|www\.)/i.test(text)) return 'link';
  if (/[\w.+-]+@[\w.-]+\.[a-z]{2,}/i.test(text) || /(?:\+?\d[\s().-]*){8,}/.test(digits)) return 'contact_details';
  if (/\b(?:fuck|shit|cunt)\b/i.test(text)) return 'language';
  return null;
}
function normalizeComment(value, now) {
  if (!object(value) || !commentId(value.id) || typeof value.is_hidden !== 'boolean'
    || typeof value.is_private !== 'boolean' || typeof value.created_time !== 'string') throw error('invalid_response', 502, 'comment_fields');
  const created = Date.parse(value.created_time);
  if (!Number.isFinite(created) || created > now + 60000) throw error('invalid_response', 502, 'comment_created_time');
  // Page access may include private comments. Never retain their source text.
  if (value.is_private) return { id: value.id, text: '', created, hidden: value.is_hidden, reason: 'private' };
  if (typeof value.message !== 'string' || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value.message)) throw error('invalid_response', 502, 'comment_message');
  const fullText = value.message.trim();
  // Overlong source text is ineligible; retain only its source reference and flag.
  // It must not block the rest of the page or be truncated into a publishable quote.
  return { id: value.id, text: fullText.length > 5000 ? '' : fullText, created, hidden: value.is_hidden, reason: screening(fullText) };
}
function sourceUrl(value, id) {
  if (typeof value !== 'string') throw error('invalid_response');
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || !['www.facebook.com', 'facebook.com', 'm.facebook.com'].includes(url.hostname)
      || url.username || url.password || url.port) throw error('invalid_response');
    // Use a stable Page-owned source link rather than retaining tracking queries.
    return `https://www.facebook.com/${id}`;
  } catch { throw error('invalid_response'); }
}
function cursor(data) {
  if (!data.paging?.next) return null;
  const value = data.paging?.cursors?.after;
  if (typeof value !== 'string' || !/^[A-Za-z0-9_=-]{1,2048}$/.test(value)) throw error('invalid_response', 502, 'paging_cursor');
  return value;
}
function requireRevision(input) {
  if (!object(input) || !Number.isSafeInteger(input.revision) || input.revision < 1) throw error('revision_required', 400);
}
function adminComment(row) {
  return { id: row.id, text: row.text, postId: row.post_id, postUrl: row.post_url, createdAt: iso(row.created_at),
    status: row.status, pinned: Boolean(row.pinned), sourceHidden: Boolean(row.source_hidden), sourceDeleted: Boolean(row.source_deleted),
    screeningReason: row.screening_reason, verifiedAt: iso(row.verified_at), validUntil: iso(row.valid_until), revision: row.revision };
}
function safeCode(cause) {
  return cause instanceof CmsError && /^facebook_comments_[a-z_]+$/.test(cause.code) ? cause.code : 'facebook_comments_unavailable';
}

/** Page-owned, read-only provider access; all imported excerpts await CMS approval. */
export function createFacebookComments({ fetchImpl = globalThis.fetch, now = Date.now, logger = console } = {}) {
  async function graph(env, path, parameters = {}) {
    const { token } = config(env);
    if (!(path === 'me' || path === `${PAGE_ID}/published_posts` || postId(path?.replace(/\/comments$/, ''))
      || commentId(path) || path === '')) throw error('invalid_source', 400);
    const url = new URL(`https://graph.facebook.com/${VERSION}/${path}`);
    for (const [key, value] of Object.entries(parameters)) if (value !== null) url.searchParams.set(key, String(value));
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    try {
      const response = await fetchImpl(url.href, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' }, redirect: 'manual', signal: controller.signal });
      if (!response.headers.get('Content-Type')?.includes('application/json') || response.status >= 300 && response.status < 400) throw error('unavailable');
      const reader = response.body?.getReader();
      if (!reader) throw error('invalid_response');
      let size = 0, body = '';
      const decoder = new TextDecoder('utf-8', { fatal: true });
      try {
        while (true) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.byteLength;
          if (size > 1024 * 1024) { await reader.cancel(); throw error('invalid_response'); }
          body += decoder.decode(part.value, { stream: true });
        }
      } finally { reader.releaseLock(); }
      const data = JSON.parse(body + decoder.decode());
      if (!response.ok || data?.error) {
        const code = data?.error?.code;
        // Fixed operation names and numeric codes only: provider messages and URLs
        // can contain credentials or source text and must never enter logs.
        const operation = path === 'me' ? 'identity' : path === '' ? (parameters.fields?.includes('message') ? 'approved_comments' : 'approved_posts')
          : path.endsWith('/published_posts') ? 'discover_posts' : path.endsWith('/comments') ? 'scan_comments' : postId(path) ? 'verify_post' : 'verify_comment';
        const field = typeof data?.error?.message === 'string'
          ? /nonexist(?:ing|ent) field \((id|message|created_time|is_hidden|is_private|is_published|permalink_url)\)/i.exec(data.error.message)?.[1] || null : null;
        logger.error(JSON.stringify({ event: 'facebook_comments_provider_failed', operation, httpStatus: response.status,
          providerCode: Number.isSafeInteger(code) ? code : null,
          providerSubcode: Number.isSafeInteger(data?.error?.error_subcode) ? data.error.error_subcode : null, unsupportedField: field }));
        if ([190, 102].includes(code) || response.status === 401) throw error('reconnect_required', 401);
        if ([10, 200, 299].includes(code) || code >= 200 && code <= 299 || response.status === 403) throw error('permission_required', 403);
        if ([4, 17, 32, 613].includes(code) || response.status === 429) throw error('rate_limited', 429);
        if (unavailableNode(data.error)) throw error('source_unavailable', 404);
        if (code === 100) throw error('invalid_response', 502, 'provider_parameter');
        throw error('unavailable');
      }
      if (!object(data)) throw error('invalid_response');
      return data;
    } catch (cause) {
      if (cause instanceof CmsError) throw cause;
      throw error(controller.signal.aborted ? 'timeout' : 'unavailable', controller.signal.aborted ? 504 : 502);
    } finally { clearTimeout(timer); }
  }
  async function identity(env) {
    const me = await graph(env, 'me', { fields: 'id' });
    if (me.id !== PAGE_ID) throw error('page_mismatch', 403);
  }
  async function status(env) {
    let configured = true;
    try { config(env); } catch { configured = false; }
    const db = database(env);
    const state = await db.prepare('SELECT * FROM cms_facebook_comments_state WHERE id=1').first();
    return { configured, pageId: PAGE_ID, webhookConfigured: Boolean(env.META_APP_SECRET && env.META_WEBHOOK_VERIFY_TOKEN),
      status: state.last_error ? 'unavailable' : state.last_success_at ? 'ready' : 'awaiting_sync',
      lastAttemptAt: iso(state.last_attempt_at), lastSuccessAt: iso(state.last_success_at), lastError: state.last_error,
      hasMore: !state.posts_complete, probeCount: state.probe_count };
  }
  async function settings(env) {
    const row = await database(env).prepare('SELECT enabled,revision FROM cms_facebook_comments_settings WHERE id=1').first();
    return { enabled: Boolean(row.enabled), displayCount: 6, rotationHours: 6, maxAgeDays: 90, revision: row.revision };
  }
  async function list(env, query = {}) {
    const selected = query.status || 'all';
    if (!['all', 'pending', 'approved', 'hidden'].includes(selected) || query.cursor && !/^[0-9]{1,7}$/.test(query.cursor)) throw error('invalid_query', 400);
    const offset = Number(query.cursor || 0);
    const result = rows(await database(env).prepare(`SELECT * FROM cms_facebook_comments WHERE (?='all' OR status=?) ORDER BY created_at DESC,id LIMIT 31 OFFSET ?`).bind(selected, selected, offset).all());
    return { comments: result.slice(0, 30).map(adminComment), settings: await settings(env), sync: await status(env), nextCursor: result.length > 30 ? String(offset + 30) : null };
  }
  async function publicData(env) {
    const db = database(env), time = now(), selected = await settings(env);
    let pool = selected.enabled ? rows(await db.prepare(`SELECT id,text,post_url,verified_at,valid_until,pinned FROM cms_facebook_comments
      WHERE status='approved' AND source_hidden=0 AND source_deleted=0 AND screening_reason IS NULL AND valid_until>? AND created_at>=? ORDER BY id LIMIT 100`).bind(time, time - AGE).all()) : [];
    const seed = await db.prepare('SELECT rotation_seed FROM cms_facebook_comments_settings WHERE id=1').first();
    const bucket = Math.floor(time / ROTATION);
    const scored = await Promise.all(pool.map(async row => ({ ...row, score: Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${seed.rotation_seed}:${bucket}:${row.id}`))), byte => byte.toString(16).padStart(2, '0')).join('') })));
    pool = scored.sort((a, b) => b.pinned - a.pinned || a.score.localeCompare(b.score)).slice(0, 6);
    return { comments: pool.map(row => ({ id: row.id, text: row.text, postUrl: row.post_url })), source: 'facebook', pageUrl: PAGE_URL,
      updatedAt: pool.length ? iso(Math.min(...pool.map(row => row.verified_at))) : null,
      validUntil: pool.length ? iso(Math.min(...pool.map(row => row.valid_until))) : null,
      rotationExpiresAt: iso((bucket + 1) * ROTATION) };
  }
  const audit = (db, id, actor, action) => db.prepare('INSERT INTO cms_facebook_comments_audit(id,comment_id,actor,action,at) SELECT ?,?,?,?,? WHERE changes()=1').bind(crypto.randomUUID(), id, actor, action, now());
  async function updateSettings(env, input, actor) {
    requireRevision(input);
    if (Object.keys(input).some(key => !['enabled', 'revision'].includes(key)) || typeof input.enabled !== 'boolean') throw error('invalid_settings', 400);
    const db = database(env);
    const [result] = await db.batch([
      db.prepare('UPDATE cms_facebook_comments_settings SET enabled=?,revision=revision+1 WHERE id=1 AND revision=?').bind(Number(input.enabled), input.revision),
      audit(db, null, actor, input.enabled ? 'enable' : 'disable'),
    ]);
    if (!changes(result)) throw new CmsError('revision_conflict', 409);
    return { settings: await settings(env) };
  }
  async function moderate(env, id, input, actor) {
    requireRevision(input);
    if (!commentId(id) || Object.keys(input).some(key => !['action', 'revision'].includes(key)) || !['approve', 'hide', 'pin', 'unpin'].includes(input.action)) throw error('invalid_action', 400);
    const db = database(env), time = now();
    let row = await db.prepare('SELECT * FROM cms_facebook_comments WHERE id=?').bind(id).first();
    if (!row) throw error('not_found', 404);
    if (row.revision !== input.revision) throw new CmsError('revision_conflict', 409);
    if (['approve', 'pin'].includes(input.action) && row.valid_until <= time && !row.source_hidden && !row.source_deleted && !row.screening_reason) {
      await identity(env);
      try {
        await verifyPost(env, row.post_id);
        const fresh = normalizeComment(await graph(env, id, { fields: 'id,message,created_time,is_hidden,is_private' }), now());
        if (fresh.id !== id) throw error('invalid_response');
        await upsert(db, fresh, { id: row.post_id, post_url: row.post_url }, null, now()).run();
      } catch (cause) {
        if (cause?.code !== 'facebook_comments_source_unavailable') throw cause;
        await invalidate(db, [id]);
      }
      row = await db.prepare('SELECT * FROM cms_facebook_comments WHERE id=?').bind(id).first();
      if (row.revision !== input.revision) throw new CmsError('revision_conflict', 409);
    }
    if (['approve', 'pin'].includes(input.action) && (row.source_hidden || row.source_deleted || row.screening_reason || row.valid_until <= time || row.created_at < time - AGE)) throw error('not_eligible', 409);
    if (input.action === 'pin' && row.status !== 'approved') throw error('not_eligible', 409);
    if (input.action === 'approve' && row.status !== 'approved') {
      const count = await db.prepare("SELECT COUNT(*) AS n FROM cms_facebook_comments WHERE status='approved'").first();
      if (count.n >= 100) throw error('approval_limit', 409);
    }
    if (input.action === 'pin' && !row.pinned) {
      const count = await db.prepare("SELECT COUNT(*) AS n FROM cms_facebook_comments WHERE status='approved' AND pinned=1").first();
      if (count.n >= 6) throw error('pin_limit', 409);
    }
    const next = input.action === 'approve' ? 'approved' : input.action === 'hide' ? 'hidden' : row.status;
    const pin = input.action === 'pin' ? 1 : ['hide', 'unpin'].includes(input.action) ? 0 : row.pinned;
    const [result] = await db.batch([db.prepare(`UPDATE cms_facebook_comments SET status=?,pinned=?,revision=revision+1 WHERE id=? AND revision=?
      AND (? NOT IN ('approve','pin') OR (valid_until>? AND source_hidden=0 AND source_deleted=0 AND screening_reason IS NULL))
      AND (?<>'approve' OR status='approved' OR (SELECT COUNT(*) FROM cms_facebook_comments WHERE status='approved')<100)
      AND (?<>'pin' OR pinned=1 OR (SELECT COUNT(*) FROM cms_facebook_comments WHERE status='approved' AND pinned=1)<6)`)
      .bind(next, pin, id, input.revision, input.action, time, input.action, input.action), audit(db, id, actor, input.action)]);
    if (!changes(result)) throw new CmsError('revision_conflict', 409);
    return { comment: adminComment(await db.prepare('SELECT * FROM cms_facebook_comments WHERE id=?').bind(id).first()) };
  }
  function upsert(db, item, post, scan, time) {
    const changed = '(cms_facebook_comments.text<>excluded.text OR cms_facebook_comments.source_hidden<>excluded.source_hidden OR cms_facebook_comments.source_deleted<>0 OR cms_facebook_comments.screening_reason IS NOT excluded.screening_reason)';
    return db.prepare(`INSERT INTO cms_facebook_comments(id,post_id,post_url,text,created_at,source_hidden,screening_reason,verified_at,valid_until,last_scan_id)
      VALUES(?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET text=excluded.text,post_url=excluded.post_url,
      status=CASE WHEN ${changed} THEN 'pending' ELSE cms_facebook_comments.status END,
      pinned=CASE WHEN ${changed} THEN 0 ELSE cms_facebook_comments.pinned END,
      revision=cms_facebook_comments.revision+CASE WHEN ${changed} THEN 1 ELSE 0 END,
      source_hidden=excluded.source_hidden,source_deleted=0,screening_reason=excluded.screening_reason,
      verified_at=excluded.verified_at,valid_until=excluded.valid_until,last_scan_id=COALESCE(excluded.last_scan_id,cms_facebook_comments.last_scan_id)`)
      .bind(item.id, post.id, post.post_url, item.text, item.created, Number(item.hidden), flag(item.reason), time, item.hidden ? 0 : time + VALIDITY, scan);
  }
  async function invalidate(db, ids) {
    if (!ids.length) return;
    await db.batch(ids.map(id => db.prepare("UPDATE cms_facebook_comments SET source_deleted=1,valid_until=0,status='pending',pinned=0,revision=revision+1 WHERE id=? AND source_deleted=0").bind(id)));
  }
  async function readApprovedNodes(env, ids, fields, deadline) {
    if (now() + 4000 > deadline) throw error('timeout', 504, 'approved_source_deadline');
    try { return await graph(env, '', { ids: ids.join(','), fields }); }
    catch (cause) {
      // Some Page-owned nodes reject the multi-ID request with code 100 even
      // though their individual read is available. Reverify each node using the
      // same fields and validation; a parameter error never proves deletion.
      if (cause?.code !== 'facebook_comments_invalid_response' || cause.detail !== 'provider_parameter') throw cause;
      const result = {};
      for (let start = 0; start < ids.length; start += 3) {
        if (now() + 4000 > deadline) throw error('timeout', 504, 'approved_source_deadline');
        await Promise.all(ids.slice(start, start + 3).map(async id => {
          try { result[id] = await graph(env, id, { fields }); }
          catch (failure) {
            if (failure?.code !== 'facebook_comments_source_unavailable') throw failure;
            result[id] = { error: { code: 803 } };
          }
        }));
      }
      return result;
    }
  }
  async function validateApproved(env, deadline) {
    const db = database(env), time = now();
    const approved = rows(await db.prepare("SELECT * FROM cms_facebook_comments WHERE status='approved' AND created_at>=? ORDER BY id LIMIT 100").bind(time - AGE).all());
    if (!approved.length) return;
    const posts = [...new Set(approved.map(row => row.post_id))];
    const available = new Set();
    for (let start = 0; start < posts.length; start += 20) {
      const ids = posts.slice(start, start + 20);
      const data = await readApprovedNodes(env, ids, 'id,is_hidden,is_published', deadline);
      for (const id of ids) {
        const value = data[id];
        if (value?.error && !unavailableNode(value.error)) throw error(value.error.code === 100 ? 'invalid_response' : 'unavailable');
        if (!value || value.error) continue;
        if (value.id !== id || typeof value.is_hidden !== 'boolean' || typeof value.is_published !== 'boolean') throw error('invalid_response', 502, 'approved_post_fields');
        if (!value.is_hidden && value.is_published) available.add(id);
      }
    }
    await invalidate(db, approved.filter(row => !available.has(row.post_id)).map(row => row.id));
    const eligible = approved.filter(row => available.has(row.post_id));
    for (let start = 0; start < eligible.length; start += 20) {
      const group = eligible.slice(start, start + 20);
      const data = await readApprovedNodes(env, group.map(row => row.id), 'id,message,created_time,is_hidden,is_private', deadline);
      const writes = [], missing = [];
      for (const row of group) {
        if (data[row.id]?.error && !unavailableNode(data[row.id].error)) throw error(data[row.id].error.code === 100 ? 'invalid_response' : 'unavailable');
        if (!data[row.id] || data[row.id]?.error) missing.push(row.id);
        else {
          const item = normalizeComment(data[row.id], time);
          if (item.id !== row.id) throw error('invalid_response');
          writes.push(upsert(db, item, { id: row.post_id, post_url: row.post_url }, null, time));
        }
      }
      if (writes.length) await db.batch(writes);
      await invalidate(db, missing);
    }
  }
  async function discover(env, state) {
    const db = database(env), time = now();
    const after = state.posts_complete ? null : state.posts_cursor;
    const data = await graph(env, `${PAGE_ID}/published_posts`, { fields: 'id,permalink_url,created_time,is_hidden,is_published', since: Math.floor((time - AGE) / 1000), limit: 10, after });
    if (!Array.isArray(data.data) || data.data.length > 10) throw error('invalid_response');
    const writes = [];
    for (const item of data.data) {
      if (!postId(item.id) || !Number.isFinite(Date.parse(item.created_time))) throw error('invalid_response', 502, 'discovered_post_identity');
      if (typeof item.is_hidden !== 'boolean' || typeof item.is_published !== 'boolean') throw error('invalid_response', 502, 'discovered_post_fields');
      if (item.is_hidden || !item.is_published) continue;
      writes.push(db.prepare(`INSERT INTO cms_facebook_comment_posts(id,post_url,created_at) VALUES(?,?,?)
        ON CONFLICT(id) DO UPDATE SET post_url=excluded.post_url`).bind(item.id, sourceUrl(item.permalink_url, item.id), Date.parse(item.created_time)));
    }
    const next = cursor(data);
    if (next && next === after) throw error('invalid_response');
    writes.push(db.prepare('UPDATE cms_facebook_comments_state SET posts_cursor=?,posts_complete=? WHERE id=1').bind(next, Number(!next)));
    await db.batch(writes);
  }
  async function scanPost(env, post, probe) {
    const db = database(env), time = now();
    await verifyPost(env, post.id);
    const scan = post.scan_id || crypto.randomUUID();
    const data = await graph(env, `${post.id}/comments`, { fields: 'id,message,created_time,is_hidden,is_private', filter: 'toplevel', order: 'chronological', limit: probe ? 10 : 100, after: post.comment_cursor });
    if (!Array.isArray(data.data) || data.data.length > (probe ? 10 : 100)) throw error('invalid_response');
    const ids = new Set();
    const items = data.data.map(value => normalizeComment(value, time));
    if (items.some(item => ids.has(item.id) || !ids.add(item.id))) throw error('invalid_response');
    const next = cursor(data);
    if (next && next === post.comment_cursor) throw error('invalid_response');
    const writes = items.filter(item => item.created >= time - AGE).map(item => upsert(db, item, post, scan, time));
    if (!next) writes.push(db.prepare("UPDATE cms_facebook_comments SET source_deleted=1,valid_until=0,status='pending',pinned=0,revision=revision+1 WHERE post_id=? AND (last_scan_id IS NULL OR last_scan_id<>?) AND source_deleted=0").bind(post.id, scan));
    writes.push(db.prepare('UPDATE cms_facebook_comment_posts SET comment_cursor=?,scan_id=?,needs_scan=?,last_scan_at=? WHERE id=?').bind(next, next ? scan : null, Number(Boolean(next)), next ? post.last_scan_at : time, post.id));
    writes.push(db.prepare('UPDATE cms_facebook_comments_state SET probe_count=MAX(probe_count,?) WHERE id=1').bind(Math.min(10, items.length)));
    await db.batch(writes);
    return items.length;
  }
  async function verifyPost(env, id) {
    const value = await graph(env, id, { fields: 'id,is_hidden,is_published,created_time' });
    if (value.id !== id || typeof value.is_hidden !== 'boolean' || typeof value.is_published !== 'boolean') throw error('invalid_response', 502, 'verified_post_fields');
    if (value.is_hidden || !value.is_published || !Number.isFinite(Date.parse(value.created_time)) || Date.parse(value.created_time) < now() - AGE) throw error('source_unavailable', 404);
  }
  async function synchronize(env, { probe = false } = {}) {
    const db = database(env), time = now();
    const lease = crypto.randomUUID();
    const claim = await db.prepare('UPDATE cms_facebook_comments_state SET lease_until=?,lease_token=?,last_attempt_at=?,next_allowed_at=? WHERE id=1 AND lease_until<=? AND next_allowed_at<=?').bind(time + 300000, lease, time, time + 60000, time, time).run();
    if (!changes(claim)) throw error('sync_busy', 429);
    let phase = 'prune';
    try {
      await db.batch([
        db.prepare('DELETE FROM cms_facebook_comments WHERE created_at<?').bind(time - AGE),
        db.prepare('DELETE FROM cms_facebook_comment_posts WHERE created_at<?').bind(time - AGE),
        db.prepare('DELETE FROM cms_facebook_comments_audit WHERE at<?').bind(time - AGE),
      ]);
      phase = 'identity';
      await identity(env);
      phase = 'approved_sources';
      // Leave time for discovery/scans and release the five-minute lease even
      // when large approved pools need slower individual source verification.
      await validateApproved(env, time + 180000);
      const state = await db.prepare('SELECT * FROM cms_facebook_comments_state WHERE id=1').first();
      phase = 'discover_posts';
      await discover(env, state);
      const posts = rows(await db.prepare('SELECT * FROM cms_facebook_comment_posts ORDER BY needs_scan DESC,last_scan_at ASC,id LIMIT ?').bind(probe ? 1 : 3).all());
      for (const post of posts) {
        phase = 'scan_posts';
        try { await scanPost(env, post, probe); }
        catch (cause) {
          if (cause instanceof CmsError && cause.code === 'facebook_comments_source_unavailable') {
            await db.batch([db.prepare("UPDATE cms_facebook_comments SET source_deleted=1,valid_until=0,status='pending',pinned=0,revision=revision+1 WHERE post_id=?").bind(post.id), db.prepare('DELETE FROM cms_facebook_comment_posts WHERE id=?').bind(post.id)]);
          } else throw cause;
        }
      }
      await db.prepare('UPDATE cms_facebook_comments_state SET last_success_at=?,last_error=NULL WHERE id=1').bind(now()).run();
    } catch (cause) {
      await db.prepare('UPDATE cms_facebook_comments_state SET last_error=? WHERE id=1').bind(safeCode(cause)).run();
      logger.error(JSON.stringify({ event: 'facebook_comments_sync_failed', reason: safeCode(cause), phase,
        detail: cause instanceof CmsError ? cause.detail || null : null }));
      throw cause instanceof CmsError ? cause : error('unavailable');
    } finally { await db.prepare('UPDATE cms_facebook_comments_state SET lease_until=0,lease_token=NULL WHERE id=1 AND lease_token=?').bind(lease).run(); }
    return { sync: await status(env) };
  }
  function verifyWebhook(env, url) {
    if (typeof env.META_WEBHOOK_VERIFY_TOKEN !== 'string' || env.META_WEBHOOK_VERIFY_TOKEN.length < 32) throw error('webhook_not_configured', 503);
    if ([...url.searchParams.keys()].some(key => !['hub.mode', 'hub.verify_token', 'hub.challenge'].includes(key))
      || [...url.searchParams.keys()].some(key => url.searchParams.getAll(key).length !== 1)
      || url.searchParams.get('hub.mode') !== 'subscribe' || url.searchParams.get('hub.verify_token') !== env.META_WEBHOOK_VERIFY_TOKEN
      || !/^\d{1,128}$/.test(url.searchParams.get('hub.challenge') || '')) throw error('webhook_verification_failed', 403);
    return url.searchParams.get('hub.challenge');
  }
  async function receiveWebhook(env, bytes, signature) {
    if (typeof env.META_APP_SECRET !== 'string' || env.META_APP_SECRET.length < 16) throw error('webhook_not_configured', 503);
    if (typeof signature !== 'string' || !/^sha256=[a-f0-9]{64}$/.test(signature)) throw error('webhook_signature_invalid', 403);
    const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.META_APP_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
    const hash = Uint8Array.from(signature.slice(7).match(/../g), part => parseInt(part, 16));
    if (!await crypto.subtle.verify('HMAC', key, hash, bytes)) throw error('webhook_signature_invalid', 403);
    let payload;
    try { payload = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); } catch { throw error('invalid_webhook', 400); }
    if (!object(payload) || payload.object !== 'page' || !Array.isArray(payload.entry) || payload.entry.length > 100) throw error('invalid_webhook', 400);
    const db = database(env), writes = [];
    let eventCount = 0;
    for (const entry of payload.entry) {
      if (entry.id !== PAGE_ID || !Array.isArray(entry.changes) || entry.changes.length > 100) continue;
      for (const change of entry.changes) {
        if (++eventCount > 200) throw error('invalid_webhook', 400);
        const value = change.value;
        if (change.field !== 'feed' || !object(value) || !postId(value.post_id)) continue;
        if (value.item === 'comment' && commentId(value.comment_id)) {
          const removed = ['remove', 'delete'].includes(value.verb);
          writes.push(db.prepare("UPDATE cms_facebook_comments SET valid_until=0,source_deleted=?,status='pending',pinned=0,revision=revision+1 WHERE id=? AND post_id=?").bind(Number(removed), value.comment_id, value.post_id));
        } else if (value.item === 'post' && ['remove', 'delete', 'edited', 'edit', 'hide'].includes(value.verb)) {
          writes.push(db.prepare("UPDATE cms_facebook_comments SET valid_until=0,status='pending',pinned=0,revision=revision+1 WHERE post_id=?").bind(value.post_id));
        }
        // Provider payload text is never trusted as publishable content.
        writes.push(db.prepare('INSERT INTO cms_facebook_comment_posts(id,post_url,created_at,needs_scan) VALUES(?,?,?,1) ON CONFLICT(id) DO UPDATE SET needs_scan=1,last_scan_at=0').bind(value.post_id, `https://www.facebook.com/${value.post_id}`, now()));
      }
    }
    for (let start = 0; start < writes.length; start += 80) await db.batch(writes.slice(start, start + 80));
    return { received: true };
  }
  return { status, list, publicData, moderate, updateSettings, synchronize, verifyWebhook, receiveWebhook };
}
