import { CmsError } from './errors.mjs';
import { articleMarkdownCodeRanges } from '../../shared/article-markdown.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const fields = {
  title: 160, titleEn: 160, description: 12000, descriptionEn: 12000,
  seoDescription: 500, seoDescriptionEn: 500, slug: 100, host: 300, hostEn: 300,
  schedule: 1000, scheduleEn: 1000, image: 600, category: 100,
  categoryLabel: 120, categoryLabelEn: 120, duration: 120, durationEn: 120,
  frequency: 120, frequencyEn: 120,
};
const pageFields = { title: 200, titleEn: 200, description: 3000, descriptionEn: 3000, note: 3000, noteEn: 3000 };
const playlistPattern = /^(?:PL|UU|UULF|UULP|OLAK5uy_)[A-Za-z0-9_-]{8,96}$/;

function text(value, maximum, required = false, markdown = false) {
  if (value === undefined && !required) return '';
  if (typeof value !== 'string') throw new CmsError('program_fields_invalid', 400);
  if (markdown && value.length > maximum) throw new CmsError('program_fields_invalid', 400);
  const result = markdown && articleMarkdownCodeRanges(value).blocks.length ? value : value.trim();
  // Long text uses the safe Markdown renderer; keep names and other fields plain.
  if (result.length > maximum || required && !result || /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(result)) throw new CmsError('program_fields_invalid', 400);
  return result;
}

export function programRevision(value) {
  if (!Number.isSafeInteger(value) || value < 1) throw new CmsError('revision_required', 400);
  return value;
}

export function normalizeProgramPlaylist(value) {
  const input = text(value, 600);
  if (!input) return '';
  if (playlistPattern.test(input)) return input;
  try {
    const url = new URL(input);
    const id = url.searchParams.get('list');
    if (url.protocol === 'https:' && !url.username && !url.password && !url.port
      && ['youtube.com', 'www.youtube.com', 'm.youtube.com'].includes(url.hostname)
      && ['/playlist', '/watch'].includes(url.pathname) && url.searchParams.getAll('list').length === 1
      && playlistPattern.test(id || '') && !/[\s\\]/.test(input)) return id;
  } catch { /* A malformed URL receives the same bounded public error. */ }
  throw new CmsError('program_playlist_invalid', 400);
}

function tags(value) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 20) throw new CmsError('program_tags_invalid', 400);
  return [...new Set(value.map(tag => text(tag, 80, true)))];
}

export function programInput(value, updating = false) {
  const allowed = new Set([...Object.keys(fields), 'tags', 'tagsEn', 'playlistId', 'sortOrder', 'isActive', ...(updating ? ['revision'] : [])]);
  if (!object(value) || Object.keys(value).some(key => !allowed.has(key))) throw new CmsError('unexpected_program_fields', 400);
  const input = Object.fromEntries(Object.entries(fields).map(([key, maximum]) => [key, text(value[key], maximum, ['title', 'slug'].includes(key), ['description', 'descriptionEn'].includes(key))]));
  if (!/\p{Script=Arabic}/u.test(input.title)) throw new CmsError('program_arabic_title_required', 400);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(input.slug)) throw new CmsError('program_slug_invalid', 400);
  const image = input.image;
  if (image && !/^\/?images\/programs\/[A-Za-z0-9_.-]+\.(?:webp|png|jpg|jpeg)$/i.test(image)
    && !/^\/media\/[A-Za-z0-9_-]{1,100}\.(?:webp|png|jpg|jpeg)$/.test(image)) throw new CmsError('uploaded_image_required', 400);
  const sortOrder = value.sortOrder ?? 0;
  if (!Number.isSafeInteger(sortOrder) || sortOrder < 0 || sortOrder > 1000) throw new CmsError('sort_order_invalid', 400);
  if (value.isActive !== undefined && typeof value.isActive !== 'boolean') throw new CmsError('program_status_invalid', 400);
  return { ...input, category: input.category || 'general', tags: tags(value.tags), tagsEn: tags(value.tagsEn),
    playlistId: normalizeProgramPlaylist(value.playlistId), sortOrder, isActive: value.isActive !== false,
    ...(updating ? { revision: programRevision(value.revision) } : {}) };
}

export function programsPageInput(value) {
  if (!object(value) || Object.keys(value).some(key => ![...Object.keys(pageFields), 'revision'].includes(key))) throw new CmsError('unexpected_program_fields', 400);
  const page = Object.fromEntries(Object.entries(pageFields).map(([key, maximum]) => [key, text(value[key], maximum, key === 'title', ['description', 'descriptionEn', 'note', 'noteEn'].includes(key))]));
  if (!/\p{Script=Arabic}/u.test(page.title)) throw new CmsError('program_arabic_title_required', 400);
  return { ...page, revision: programRevision(value.revision) };
}

const modified = value => Number.isFinite(Number(value)) && Number(value) > 0 ? new Date(Number(value)).toISOString() : undefined;
const program = row => ({ ...JSON.parse(row.content_json), id: row.id, slug: row.slug, isActive: row.active === 1, sortOrder: row.sort_order, revision: row.revision, updatedAt: modified(row.updated_at) });
const page = row => ({ ...JSON.parse(row.content_json), revision: row.revision, updatedAt: modified(row.updated_at) });
const content = input => Object.fromEntries(Object.entries(input).filter(([key]) => !['id', 'revision', 'sortOrder', 'isActive', 'slug'].includes(key)));

/** Program content is stored independently of the YouTube catalog and its sync jobs. */
export class ProgramsStore {
  constructor(db, { now = Date.now } = {}) { this.db = db; this.now = now; }
  statement(sql, ...values) { return this.db.prepare(sql).bind(...values); }
  async safe(operation) {
    try { return await operation(); }
    catch (error) {
      if (error instanceof CmsError) throw error;
      const message = `${error?.message || ''} ${error?.cause?.message || ''}`;
      if (/UNIQUE constraint failed: cms_programs\.slug/i.test(message)) throw new CmsError('program_slug_exists', 409);
      if (message.includes('cms:program_capacity')) throw new CmsError('program_capacity', 409);
      throw new CmsError('cms_storage_unavailable');
    }
  }
  async data({ publicOnly = false, origin } = {}) {
    return this.safe(async () => {
      const [rows, settings, latest] = await Promise.all([
        this.statement(`SELECT * FROM cms_programs WHERE deleted=0${publicOnly ? ' AND active=1' : ''} ORDER BY sort_order,id`).all(),
        this.statement('SELECT * FROM cms_programs_page WHERE id=1').first(),
        this.statement('SELECT MAX(updated_at) AS updated_at FROM cms_programs').first(),
      ]);
      if (!settings) throw new CmsError('programs_seed_required');
      return { programs: rows.results.map(row => {
        const item = program(row);
        if (publicOnly && origin && item.image.startsWith('/media/')) item.image = `${origin}${item.image}`;
        return item;
      }), page: page(settings), updatedAt: modified(Math.max(Number(settings.updated_at) || 0, Number(latest?.updated_at) || 0)) };
    });
  }
  get(id) {
    return this.safe(async () => {
      const row = await this.statement('SELECT * FROM cms_programs WHERE id=? AND deleted=0', id).first();
      return row ? program(row) : null;
    });
  }
  create(input, actor) {
    return this.safe(async () => {
      const now = this.now();
      const row = await this.statement(`INSERT INTO cms_programs(id,slug,content_json,active,sort_order,created_at,updated_at,updated_by)
        VALUES(?,?,?,?,?,?,?,?) RETURNING *`, crypto.randomUUID(), input.slug, JSON.stringify(content(input)), input.isActive ? 1 : 0, input.sortOrder, now, now, actor).first();
      return program(row);
    });
  }
  update(id, input, actor) {
    return this.safe(async () => {
      const row = await this.statement(`UPDATE cms_programs SET slug=?,content_json=?,active=?,sort_order=?,revision=revision+1,updated_at=?,updated_by=?
        WHERE id=? AND deleted=0 AND revision=? RETURNING *`, input.slug, JSON.stringify(content(input)), input.isActive ? 1 : 0, input.sortOrder, this.now(), actor, id, input.revision).first();
      if (!row) throw new CmsError('revision_conflict', 409);
      return program(row);
    });
  }
  archive(id, revision, actor) {
    return this.safe(async () => {
      const row = await this.statement('UPDATE cms_programs SET deleted=1,active=0,revision=revision+1,updated_at=?,updated_by=? WHERE id=? AND deleted=0 AND revision=? RETURNING id', this.now(), actor, id, revision).first();
      if (!row) throw new CmsError('revision_conflict', 409);
    });
  }
  savePage(input, actor) {
    return this.safe(async () => {
      const { revision, ...copy } = input;
      const row = await this.statement('UPDATE cms_programs_page SET content_json=?,revision=revision+1,updated_at=?,updated_by=? WHERE id=1 AND revision=? RETURNING *', JSON.stringify(copy), this.now(), actor, revision).first();
      if (!row) throw new CmsError('revision_conflict', 409);
      return page(row);
    });
  }
}

export function createProgramPlaylists({ fetchImpl = globalThis.fetch } = {}) {
  return async (env = {}) => {
    try {
      // Same-account Workers use a service binding; public workers.dev fetches
      // can fail with 1042 from inside another Worker.
      // This Worker's compatibility date predates redirect:"error" support.
      // Reject the returned 3xx below instead of following it.
      const options = { headers: { Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(15000) };
      const response = typeof env.YOUTUBE_CATALOG?.fetch === 'function'
        ? await env.YOUTUBE_CATALOG.fetch(new Request('https://youtube-catalog.internal/api/programs', options))
        : await fetchImpl('https://rayan-fm-youtube-api.rayanfm902.workers.dev/api/programs', options);
      if (!response.ok) throw new Error('unavailable');
      const data = await response.json();
      if (!Array.isArray(data?.categories) || data.categories.length > 1000) throw new Error('invalid_catalog');
      const playlists = data.categories.map(item => {
        if (!object(item) || !playlistPattern.test(item.id) || typeof item.title !== 'string' || item.title.length > 500
          || !Number.isSafeInteger(item.videoCount) || item.videoCount < 0) throw new Error('invalid_playlist');
        return { id: item.id, title: item.title, videoCount: item.videoCount };
      });
      return { playlists: [...new Map(playlists.map(item => [item.id, item])).values()] };
    } catch { throw new CmsError('program_playlists_unavailable', 502); }
  };
}
