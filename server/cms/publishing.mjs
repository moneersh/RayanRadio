import { CmsError } from './errors.mjs';

const CHANNELS = ['website', 'facebook', 'instagram'];
const FIELDS = ['title', 'slug', 'summary', 'body', 'imageUrl', 'author', 'facebookCaption', 'instagramCaption', 'channels'];
const DAY = 86400000;
const LEASE_MS = 120000;
const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fail = (code, status = 400) => { throw new CmsError(`publishing_${code}`, status); };
const iso = value => value === null || value === undefined ? null : new Date(value).toISOString();
const identifier = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,100}$/.test(value);
const validSlug = value => typeof value === 'string' && value.length <= 100 && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value);

function only(input, fields) {
  if (!object(input) || Object.keys(input).some(key => !fields.includes(key))) fail('invalid_input');
}

function revision(input) {
  if (!Number.isSafeInteger(input) || input < 1) fail('revision_required');
  return input;
}

function text(value, max, required = false, singleLine = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string' || value.length > max || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(value)
    || singleLine && /[\r\n\t]/.test(value)) fail('invalid_content');
  const result = value.trim();
  if (required && !result) fail('invalid_content');
  return result;
}

function content(input, updating) {
  only(input, [...FIELDS, ...(updating ? ['revision'] : [])]);
  if (updating) revision(input.revision);
  if (!validSlug(input.slug)) fail('invalid_slug');
  if (!Array.isArray(input.channels) || !input.channels.length || input.channels.length > CHANNELS.length
    || input.channels.some(channel => !CHANNELS.includes(channel)) || new Set(input.channels).size !== input.channels.length) fail('invalid_channels');
  const channels = CHANNELS.filter(channel => input.channels.includes(channel));
  const imageUrl = text(input.imageUrl, 300);
  if (imageUrl) {
    let url;
    try { url = new URL(imageUrl); } catch { fail('invalid_image'); }
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.search || url.hash
      || imageUrl.includes('?') || imageUrl.includes('#')
      || !['rayanfm.net', 'www.rayanfm.net', 'admin.rayanfm.net'].includes(url.hostname)
      || !/^\/media\/[A-Za-z0-9_-]{1,100}\.(?:jpe?g|png|webp)$/.test(url.pathname)) fail('invalid_image');
    if (channels.includes('instagram') && !/\.jpe?g$/.test(url.pathname)) fail('instagram_jpeg_required');
  } else if (channels.includes('instagram')) fail('instagram_image_required');
  return {
    title: text(input.title, 180, true, true), slug: input.slug,
    summary: text(input.summary, 320, false, true), body: text(input.body, 20000, true), imageUrl,
    author: text(input.author, 120, false, true), facebookCaption: text(input.facebookCaption, 5000),
    instagramCaption: text(input.instagramCaption, 2200), channels,
  };
}

function effectiveCaptions(row) {
  const channels = JSON.parse(row.channels_json);
  for (const [channel, maximum, explicit] of [['facebook', 5000, row.facebook_caption], ['instagram', 2200, row.instagram_caption]]) {
    if (channels.includes(channel) && (explicit || [row.title, row.summary || row.body].join('\n\n')).length > maximum) {
      fail(`${channel}_caption_too_long`);
    }
  }
}

function scheduleTime(value, now) {
  if (value === null || value === undefined) return now;
  if (typeof value !== 'string' || value.length > 40
    || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) fail('invalid_schedule');
  const time = Date.parse(value);
  const day = new Date(`${value.slice(0, 10)}T00:00:00Z`);
  if (!Number.isFinite(time) || !Number.isFinite(day.getTime()) || day.toISOString().slice(0, 10) !== value.slice(0, 10)
    || Number(value.slice(11, 13)) > 23 || Number(value.slice(14, 16)) > 59 || Number(value.slice(17, 19)) > 59
    || time < now - 60000 || time > now + 180 * DAY) fail('invalid_schedule');
  return Math.max(time, now);
}

const delivery = row => ({
  id: row.id, channel: row.channel, status: row.status, attempts: row.attempts,
  externalId: row.external_id, publicUrl: row.public_url, error: row.error_code, containerId: row.container_id,
});

const post = (row, deliveries) => ({
  id: row.id, revision: row.revision, title: row.title, slug: row.slug, summary: row.summary,
  body: row.body, imageUrl: row.image_url, author: row.author, facebookCaption: row.facebook_caption,
  instagramCaption: row.instagram_caption, channels: JSON.parse(row.channels_json), state: row.state,
  scheduledAt: iso(row.scheduled_at), createdAt: iso(row.created_at), updatedAt: iso(row.updated_at), deliveries,
});

const publicPost = row => ({
  id: row.id, title: row.title, slug: row.slug, summary: row.summary, body: row.body,
  imageUrl: row.image_url, author: row.author, publishedAt: iso(row.published_at),
  updatedAt: iso(row.published_at), publicUrl: `https://rayanfm.net/news/${row.slug}/`,
});

/** Revision-bound editorial approval and durable, independently tracked deliveries. */
export function createPublishingCenter({ now = Date.now, provider } = {}) {
  const database = env => {
    if (!env?.CMS_DB?.prepare || !env.CMS_DB.batch) fail('not_configured', 503);
    return env.CMS_DB;
  };
  const safe = async action => {
    try { return await action(); } catch (cause) {
      if (cause instanceof CmsError) throw cause;
      if (String(cause?.message || '').includes('cms_publishing_posts.slug')) fail('slug_conflict', 409);
      fail('storage_unavailable', 503);
    }
  };
  const statement = (env, sql, ...args) => database(env).prepare(sql).bind(...args);
  const rows = async (env, sql, ...args) => (await statement(env, sql, ...args).all()).results || [];
  const raw = async (env, id) => {
    if (!identifier(id)) fail('not_found', 404);
    const row = await statement(env, 'SELECT * FROM cms_publishing_posts WHERE id=?', id).first();
    if (!row) fail('not_found', 404);
    return row;
  };
  const get = (env, id) => safe(async () => {
    const row = await raw(env, id);
    return post(row, (await rows(env, 'SELECT * FROM cms_publishing_deliveries WHERE post_id=? ORDER BY CASE channel WHEN \'website\' THEN 0 WHEN \'facebook\' THEN 1 ELSE 2 END', id)).map(delivery));
  });
  const audit = (env, token, actor, action, at) => statement(env,
    `INSERT INTO cms_publishing_audit(id,post_id,revision,actor,action,at)
      SELECT ?,id,revision,?,?,? FROM cms_publishing_posts WHERE mutation_token=?`,
    crypto.randomUUID(), actor, action, at, token);
  const mutate = async (env, statements) => {
    const results = await database(env).batch(statements);
    if (!results[0]?.results?.length) fail('revision_conflict', 409);
  };
  const status = async env => {
    let current;
    try { current = provider?.status ? await provider.status(env) : null; } catch { current = null; }
    return {
      enabled: env?.CMS_PUBLISHING_ENABLED === 'true' && current?.enabled === true,
      channels: Object.fromEntries(CHANNELS.map(channel => [channel, {
        configured: Boolean(current?.channels?.[channel]?.configured && (channel !== 'website' || env?.CMS_DB)),
      }])),
    };
  };
  const create = (env, input, actor) => safe(async () => {
    const value = content(input, false), id = crypto.randomUUID(), token = crypto.randomUUID(), at = now();
    await mutate(env, [statement(env, `INSERT INTO cms_publishing_posts
      (id,title,slug,summary,body,image_url,author,facebook_caption,instagram_caption,channels_json,created_at,updated_at,updated_by,mutation_token)
      VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?) RETURNING id`, id, value.title, value.slug, value.summary, value.body, value.imageUrl,
    value.author, value.facebookCaption, value.instagramCaption, JSON.stringify(value.channels), at, at, actor, token), audit(env, token, actor, 'create', at)]);
    return get(env, id);
  });
  const update = (env, id, input, actor) => safe(async () => {
    const value = content(input, true), token = crypto.randomUUID(), at = now();
    const current = await raw(env, id);
    if (current.revision !== input.revision) fail('revision_conflict', 409);
    if (current.state !== 'draft') fail('draft_required', 409);
    await mutate(env, [statement(env, `UPDATE cms_publishing_posts SET title=?,slug=?,summary=?,body=?,image_url=?,author=?,
      facebook_caption=?,instagram_caption=?,channels_json=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=?
      WHERE id=? AND revision=? AND state='draft' RETURNING id`, value.title, value.slug, value.summary, value.body, value.imageUrl,
    value.author, value.facebookCaption, value.instagramCaption, JSON.stringify(value.channels), at, actor, token, id, input.revision), audit(env, token, actor, 'update', at)]);
    return get(env, id);
  });
  const command = (env, id, action, input, actor) => safe(async () => {
    if (!['submit', 'return', 'approve', 'schedule', 'cancel', 'retry'].includes(action)) fail('invalid_action');
    only(input, action === 'schedule' ? ['revision', 'scheduledAt'] : ['revision']);
    const expected = revision(input.revision), current = await raw(env, id), token = crypto.randomUUID(), at = now();
    if (current.revision !== expected) fail('revision_conflict', 409);
    let next, extra = '', args = [], guard = '';
    const after = [];
    if (action === 'submit' && current.state === 'draft') { effectiveCaptions(current); next = 'review'; }
    else if (action === 'return' && ['review', 'approved'].includes(current.state)) {
      next = 'draft'; extra = ',approved_revision=NULL,approved_at=NULL,approved_by=NULL';
    } else if (action === 'approve' && current.state === 'review') {
      next = 'approved'; extra = ',approved_revision=revision+1,approved_at=?,approved_by=?'; args = [at, actor];
    } else if (action === 'schedule' && current.state === 'approved') {
      if (current.approved_revision !== current.revision) fail('approval_required', 409);
      effectiveCaptions(current);
      const scheduledAt = scheduleTime(input.scheduledAt, at), readiness = await status(env);
      if (!readiness.enabled) fail('disabled', 409);
      const channels = JSON.parse(current.channels_json);
      if (channels.some(channel => !readiness.channels[channel].configured)) fail('channel_not_configured', 409);
      next = 'scheduled'; extra = ',scheduled_at=?'; args = [scheduledAt]; guard = ' AND approved_revision=revision';
      for (const channel of channels) after.push(statement(env, `INSERT INTO cms_publishing_deliveries
        (id,post_id,channel,next_attempt_at,created_at,updated_at,mutation_token)
        SELECT ?,id,?,?,?,?,? FROM cms_publishing_posts WHERE mutation_token=?`,
      crypto.randomUUID(), channel, scheduledAt, at, at, token, token));
    } else if (action === 'cancel' && current.state === 'scheduled') {
      next = 'cancelled';
      guard = ` AND NOT EXISTS(SELECT 1 FROM cms_publishing_deliveries WHERE post_id=cms_publishing_posts.id AND status IN ('processing','published','uncertain'))`;
      after.push(statement(env, `UPDATE cms_publishing_deliveries SET status='cancelled',updated_at=?,mutation_token=?
        WHERE post_id=? AND status IN ('queued','waiting','failed') AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`, at, token, id, id, token));
    } else if (action === 'retry' && current.state === 'scheduled') {
      next = 'scheduled';
      guard = ` AND EXISTS(SELECT 1 FROM cms_publishing_deliveries WHERE post_id=cms_publishing_posts.id AND status='failed')`;
      after.push(statement(env, `UPDATE cms_publishing_deliveries SET
        container_id=CASE WHEN channel='instagram' AND error_code IN ('publishing_container_rejected','publishing_container_not_ready') THEN NULL ELSE container_id END,
        attempts=CASE WHEN channel='instagram' AND error_code IN ('publishing_container_rejected','publishing_container_not_ready') THEN 0 ELSE attempts END,
        status='queued',error_code=NULL,next_attempt_at=?,updated_at=?,mutation_token=?
        WHERE post_id=? AND status='failed' AND EXISTS(SELECT 1 FROM cms_publishing_posts WHERE id=? AND mutation_token=?)`, at, at, token, id, id, token));
    } else fail('invalid_transition', 409);
    await mutate(env, [statement(env, `UPDATE cms_publishing_posts SET state=?,revision=revision+1,updated_at=?,updated_by=?,mutation_token=?${extra}
      WHERE id=? AND revision=? AND state=?${guard} RETURNING id`, next, at, actor, token, ...args, id, expected, current.state),
    audit(env, token, actor, action, at), ...after]);
    return get(env, id);
  });
  const finish = async (env, row, values) => {
    const token = crypto.randomUUID(), at = now();
    await database(env).batch([
      statement(env, `UPDATE cms_publishing_deliveries SET status=?,external_id=COALESCE(?,external_id),public_url=COALESCE(?,public_url),
        container_id=COALESCE(?,container_id),error_code=?,published_at=?,next_attempt_at=?,lease_token=NULL,lease_until=NULL,updated_at=?,mutation_token=?
        WHERE id=? AND status='processing' AND lease_token=? RETURNING id`, values.status, values.externalId || null, values.publicUrl || null,
      values.containerId || null, values.error || null, values.status === 'published' ? at : null, values.nextAttemptAt || at, at, token, row.id, row.lease_token),
      statement(env, `INSERT INTO cms_publishing_audit(id,post_id,delivery_id,revision,actor,action,code,at)
        SELECT ?,d.post_id,d.id,p.revision,'system',?,?,? FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id WHERE d.mutation_token=?`,
      crypto.randomUUID(), values.status, values.error || null, at, token),
    ]);
  };
  const tick = env => safe(async () => {
    if (!(await status(env)).enabled) return { processed: 0 };
    const expired = await rows(env, "SELECT * FROM cms_publishing_deliveries WHERE status='processing' AND lease_until<=? LIMIT 20", now());
    for (const row of expired) await finish(env, row, { status: 'uncertain', error: 'publishing_interrupted_delivery' });
    let processed = 0;
    for (let iteration = 0; iteration < 5; iteration++) {
      const item = await statement(env, `SELECT d.id FROM cms_publishing_deliveries d JOIN cms_publishing_posts p ON p.id=d.post_id
        WHERE p.state='scheduled' AND p.scheduled_at<=? AND d.status IN ('queued','waiting') AND d.next_attempt_at<=?
        AND (d.channel<>'facebook' OR NOT EXISTS(SELECT 1 FROM json_each(p.channels_json) WHERE value='website')
          OR EXISTS(SELECT 1 FROM cms_publishing_deliveries w WHERE w.post_id=p.id AND w.channel='website' AND w.status='published'))
        ORDER BY CASE d.channel WHEN 'website' THEN 0 WHEN 'facebook' THEN 1 ELSE 2 END,p.scheduled_at,d.id LIMIT 1`, now(), now()).first();
      if (!item) break;
      const token = crypto.randomUUID(), at = now();
      const row = await statement(env, `UPDATE cms_publishing_deliveries SET status='processing',attempts=attempts+1,lease_token=?,lease_until=?,updated_at=?
        WHERE id=? AND status IN ('queued','waiting') AND next_attempt_at<=?
        AND EXISTS(SELECT 1 FROM cms_publishing_posts p WHERE p.id=post_id AND p.state='scheduled' AND p.scheduled_at<=?
          AND (channel<>'facebook' OR NOT EXISTS(SELECT 1 FROM json_each(p.channels_json) WHERE value='website')
            OR EXISTS(SELECT 1 FROM cms_publishing_deliveries w WHERE w.post_id=p.id AND w.channel='website' AND w.status='published'))) RETURNING *`,
      token, at + LEASE_MS, at, item.id, at, at).first();
      if (!row) continue;
      processed++;
      try {
        const current = await get(env, row.post_id);
        const result = row.channel === 'website'
          ? { status: 'published', externalId: current.id, publicUrl: `https://rayanfm.net/news/${current.slug}/` }
          : await provider.deliver(env, current, delivery(row));
        if (!object(result) || !['published', 'waiting'].includes(result.status)
          || result.status === 'waiting' && (typeof result.containerId !== 'string' || !result.containerId || result.containerId.length > 250)
          || result.status === 'published' && row.channel !== 'website' && (typeof result.externalId !== 'string' || !result.externalId || result.externalId.length > 250)
          || result.publicUrl != null && (typeof result.publicUrl !== 'string' || result.publicUrl.length > 2048 || !result.publicUrl.startsWith('https://'))
          || result.delaySeconds != null && (!Number.isSafeInteger(result.delaySeconds) || result.delaySeconds < 1 || result.delaySeconds > 3600)) {
          const error = new CmsError('publishing_invalid_provider_result', 502); error.ambiguous = true; throw error;
        }
        await finish(env, row, { ...result, nextAttemptAt: now() + (result.delaySeconds || 30) * 1000 });
      } catch (cause) {
        const uncertain = !(cause instanceof CmsError) || cause.ambiguous === true;
        const error = cause instanceof CmsError && /^publishing_[a-z0-9_]{1,100}$/.test(cause.code) ? cause.code : 'publishing_provider_failed';
        await finish(env, row, { status: uncertain ? 'uncertain' : 'failed', error });
      }
    }
    return { processed };
  });
  return {
    status, get, create, update, command, tick,
    list: (env, { offset = 0 } = {}) => safe(async () => {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) fail('invalid_offset');
      const total = (await statement(env, 'SELECT COUNT(*) AS total FROM cms_publishing_posts').first()).total;
      const page = await rows(env, 'SELECT * FROM cms_publishing_posts ORDER BY updated_at DESC,id LIMIT 100 OFFSET ?', offset);
      // Freeze this page's IDs before reading its deliveries: a concurrent edit
      // can reorder the next page query, but must not attach another post's jobs.
      const jobs = page.length ? await rows(env, `SELECT d.* FROM cms_publishing_deliveries d
        JOIN (SELECT value AS id FROM json_each(?)) page ON page.id=d.post_id
        ORDER BY d.post_id,CASE d.channel WHEN 'website' THEN 0 WHEN 'facebook' THEN 1 ELSE 2 END`, JSON.stringify(page.map(row => row.id))) : [];
      const grouped = new Map(page.map(row => [row.id, []]));
      for (const job of jobs) grouped.get(job.post_id)?.push(delivery(job));
      return { posts: page.map(row => post(row, grouped.get(row.id))), total, nextOffset: offset + page.length < total ? offset + page.length : null };
    }),
    publicList: (env, { offset = 0 } = {}) => safe(async () => {
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 1000000) fail('invalid_offset');
      const total = (await statement(env, "SELECT COUNT(*) AS total FROM cms_publishing_deliveries WHERE channel='website' AND status='published'").first()).total;
      const posts = (await rows(env, `SELECT p.*,d.published_at FROM cms_publishing_posts p JOIN cms_publishing_deliveries d
        ON d.post_id=p.id AND d.channel='website' AND d.status='published' ORDER BY d.published_at DESC,p.id LIMIT 100 OFFSET ?`, offset)).map(publicPost);
      return { posts, total, nextOffset: offset + posts.length < total ? offset + posts.length : null };
    }),
    publicGet: (env, slug) => safe(async () => {
      if (!validSlug(slug)) fail('not_found', 404);
      const row = await statement(env, `SELECT p.*,d.published_at FROM cms_publishing_posts p JOIN cms_publishing_deliveries d
        ON d.post_id=p.id AND d.channel='website' AND d.status='published' WHERE p.slug=?`, slug).first();
      if (!row) fail('not_found', 404);
      return publicPost(row);
    }),
  };
}
