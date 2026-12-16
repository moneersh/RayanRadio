import { randomUUID } from 'node:crypto';

export const DAY = 86400000;
export const RETENTION = 30 * DAY;
export const CHANNEL_HANDLE = 'RayanFMRadio';
const HOUR = 3600000;
const MANUAL_COOLDOWN = 300000;
const LEASE = 90000;
const liveLease = 'EXISTS(SELECT 1 FROM youtube_lock WHERE id=1 AND owner=? AND expires_at>?)';
const pacificDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Los_Angeles', year: 'numeric', month: '2-digit', day: '2-digit' });
const videoId = /^[A-Za-z0-9_-]{11}$/;
const playlistId = /^[A-Za-z0-9_-]{1,150}$/;

export class CatalogError extends Error {
  constructor(code, status = 503) { super(code); this.code = code; this.status = status; }
}

export function jobKey(job) { return JSON.stringify([job.kind, job.resourceId || '', job.pageToken || '', job.payload || {}]); }

export class YouTubeStore {
  constructor(db, { now = Date.now, dailyQuota = 10000 } = {}) { this.db = db; this.now = now; this.dailyQuota = Math.min(10000, dailyQuota); }
  stmt(sql, ...values) { return this.db.prepare(sql).bind(...values); }
  async safe(fn) { try { return await fn(); } catch (error) { if (error instanceof CatalogError) throw error; throw new CatalogError('storage_unavailable'); } }
  state() { return this.safe(() => this.stmt('SELECT * FROM youtube_state WHERE id=1').first()); }
  async acquire(owner) {
    return this.safe(async () => {
      const now = this.now();
      const results = await this.db.batch([
        this.stmt('UPDATE youtube_lock SET owner=?,expires_at=? WHERE id=1 AND (owner IS NULL OR expires_at<=?) RETURNING owner', owner, now + LEASE, now),
        this.stmt(`UPDATE youtube_jobs SET status='pending',owner=NULL WHERE status='processing' AND ${liveLease}`, owner, now),
      ]);
      return results[0].results?.length === 1;
    });
  }
  async renew(owner) { return this.safe(async () => (await this.stmt('UPDATE youtube_lock SET expires_at=? WHERE id=1 AND owner=? AND expires_at>?', this.now() + LEASE, owner, this.now()).run()).meta.changes === 1); }
  release(owner) { return this.safe(() => this.stmt('UPDATE youtube_lock SET owner=NULL,expires_at=0 WHERE id=1 AND owner=?', owner).run()); }
  async purge(owner) {
    const cutoff = this.now() - RETENTION;
    return this.safe(() => this.db.batch([
      this.stmt(`UPDATE youtube_state SET active_run_id=NULL,next_sync_at=0 WHERE id=1 AND ${liveLease}
        AND active_run_id IN(SELECT id FROM youtube_runs WHERE created_at<=?)`, owner, this.now(), cutoff),
      this.stmt(`DELETE FROM youtube_runs WHERE created_at<=? AND ${liveLease}`, cutoff, owner, this.now()),
      this.stmt(`UPDATE youtube_state SET channel_title=NULL,channel_fetched_at=NULL WHERE channel_fetched_at<=? AND ${liveLease}`, cutoff, owner, this.now()),
      this.stmt(`UPDATE youtube_state SET catalog_version=catalog_version+1 WHERE id=1 AND ${liveLease}
        AND (EXISTS(SELECT 1 FROM youtube_videos WHERE fetched_at<=?) OR EXISTS(SELECT 1 FROM youtube_playlists WHERE fetched_at<=?))`, owner, this.now(), cutoff, cutoff),
      this.stmt(`DELETE FROM youtube_videos WHERE fetched_at<=? AND ${liveLease}`, cutoff, owner, this.now()),
      this.stmt(`DELETE FROM youtube_playlists WHERE fetched_at<=? AND ${liveLease}`, cutoff, owner, this.now()),
      this.stmt(`DELETE FROM youtube_playlist_pages WHERE fetched_at<=? AND ${liveLease}`, cutoff, owner, this.now()),
      this.stmt(`DELETE FROM youtube_quota WHERE day<? AND ${liveLease}`, pacificDay.format(new Date(this.now() - 2 * DAY)), owner, this.now()),
      this.stmt(`DELETE FROM youtube_sync_errors WHERE occurred_at<=? AND ${liveLease}`, cutoff, owner, this.now()),
    ]));
  }
  rows(table, columns, rows, conflictColumns, updateColumns, owner) {
    const result = [];
    const size = Math.floor(98 / columns.length);
    for (let start = 0; start < rows.length; start += size) {
      const chunk = rows.slice(start, start + size);
      const placeholders = chunk.map(() => `(${columns.map(() => '?').join(',')})`).join(',');
      const conflict = updateColumns.length ? `DO UPDATE SET ${updateColumns.map(column => `${column}=excluded.${column}`).join(',')}` : 'DO NOTHING';
      result.push(this.stmt(`WITH incoming(${columns.join(',')}) AS (VALUES ${placeholders})
        INSERT INTO ${table}(${columns.join(',')}) SELECT incoming.* FROM incoming WHERE ${liveLease}
        ON CONFLICT(${conflictColumns.join(',')}) ${conflict}`, ...chunk.flat(), owner, this.now()));
    }
    return result;
  }
  jobRows(runId, jobs, owner) {
    return this.rows('youtube_jobs', ['run_id', 'kind', 'resource_id', 'page_token', 'payload', 'dedupe_key', 'available_at'],
      jobs.map(job => [runId, job.kind, job.resourceId || '', job.pageToken || '', JSON.stringify(job.payload || {}), jobKey(job), this.now()]), ['run_id', 'dedupe_key'], [], owner);
  }
  async start(owner) {
    return this.safe(async () => {
      const state = await this.state();
      if (state.active_run_id || state.next_sync_at > this.now()) return false;
      const runId = randomUUID();
      const mode = state.last_full_at === null || state.last_full_at <= this.now() - DAY ? 'full' : 'incremental';
      const job = mode === 'full' || !state.channel_id ? { kind: 'resolve' } : { kind: 'uploads', resourceId: state.uploads_playlist_id };
      const results = await this.db.batch([
        this.stmt(`INSERT INTO youtube_runs(id,mode,created_at) SELECT ?,?,? WHERE ${liveLease}`, runId, mode, this.now(), owner, this.now()),
        ...this.jobRows(runId, [job], owner),
        this.stmt(`UPDATE youtube_state SET active_run_id=?,next_sync_at=?,last_error=NULL WHERE id=1 AND ${liveLease}`, runId, this.now() + HOUR, owner, this.now()),
      ]);
      return results.at(-1).meta.changes === 1;
    });
  }
  async ready() {
    return this.safe(() => this.stmt(`SELECT j.*,r.mode FROM youtube_jobs j JOIN youtube_runs r ON r.id=j.run_id
      WHERE j.status IN ('pending','failed') AND j.available_at<=?
      AND (j.kind!='publish' OR NOT EXISTS(SELECT 1 FROM youtube_jobs other WHERE other.run_id=j.run_id AND other.kind!='publish' AND other.status!='done'))
      ORDER BY CASE WHEN j.kind='publish' THEN 1 ELSE 0 END,j.id LIMIT 1`, this.now()).first());
  }
  async hasReady() { return Boolean(await this.ready()); }
  async claim(job, owner) {
    return this.safe(async () => (await this.stmt(`UPDATE youtube_jobs SET status='processing',attempts=attempts+1,owner=?
      WHERE id=? AND status IN ('pending','failed') AND available_at<=? AND ${liveLease} RETURNING *`, owner, job.id, this.now(), owner, this.now()).all()).results?.[0] || null);
  }
  async reserveQuota(owner) {
    return this.safe(async () => {
      const result = await this.stmt(`INSERT INTO youtube_quota(day,units) SELECT ?,1 WHERE ${liveLease}
        ON CONFLICT(day) DO UPDATE SET units=units+1 WHERE units<? RETURNING units`,
      pacificDay.format(new Date(this.now())), owner, this.now(), this.dailyQuota).all();
      if (!result.results?.length) throw new CatalogError('quota_exhausted');
    });
  }
  async existing(ids, { runId, canonicalOnly = false } = {}) {
    if (!ids.length) return new Set();
    return this.safe(async () => {
      const sql = canonicalOnly ? 'SELECT video_id FROM youtube_videos WHERE video_id IN (SELECT value FROM json_each(?))'
        : `SELECT video_id FROM youtube_videos WHERE video_id IN (SELECT value FROM json_each(?))
          UNION SELECT video_id FROM youtube_seen_videos WHERE run_id=? AND video_id IN (SELECT value FROM json_each(?))`;
      const args = canonicalOnly ? [JSON.stringify(ids)] : [JSON.stringify(ids), runId, JSON.stringify(ids)];
      return new Set((await this.stmt(sql, ...args).all()).results.map(row => row.video_id));
    });
  }
  async seen(ids, runId) {
    if (!ids.length) return new Set();
    return this.safe(async () => new Set((await this.stmt('SELECT video_id FROM youtube_seen_videos WHERE run_id=? AND video_id IN(SELECT value FROM json_each(?))',runId,JSON.stringify(ids)).all()).results.map(row => row.video_id)));
  }
  jobExists(runId, job) { return this.safe(async () => Boolean(await this.stmt('SELECT 1 FROM youtube_jobs WHERE run_id=? AND kind=? AND resource_id=? AND page_token=?',runId,job.kind,job.resourceId || '',job.pageToken || '').first())); }
  async complete(job, owner, { jobs = [], videos = [], playlists = [], page = null, seen = [], channel = null } = {}) {
    return this.safe(async () => {
      const statements = [
        ...this.rows('youtube_stage_videos', ['run_id','video_id','data_json','published_at','published_ms','fetched_at'],
          videos.map(video => [job.run_id,video.id,JSON.stringify(video),video.publishedAt,Date.parse(video.publishedAt),this.now()]), ['run_id','video_id'], ['data_json','published_at','published_ms','fetched_at'], owner),
        ...this.rows('youtube_stage_playlists', ['run_id','playlist_id','title','fingerprint','fetched_at'],
          playlists.map(playlist => [job.run_id,playlist.id,playlist.title,playlist.fingerprint,this.now()]), ['run_id','playlist_id'], ['title','fingerprint','fetched_at'], owner),
        ...this.rows('youtube_seen_videos', ['run_id','video_id'], seen.map(id => [job.run_id,id]), ['run_id','video_id'], [], owner),
        ...this.jobRows(job.run_id, jobs, owner),
      ];
      if (page) statements.push(...this.rows('youtube_stage_pages', ['run_id','playlist_id','page_index','video_ids_json','fetched_at'],
        [[job.run_id,job.resource_id,page.index,JSON.stringify(page.ids),this.now()]], ['run_id','playlist_id','page_index'], ['video_ids_json','fetched_at'], owner));
      if (channel) statements.push(
        this.stmt(`UPDATE youtube_state SET channel_id=?,uploads_playlist_id=? WHERE id=1 AND ${liveLease}`,channel.id,channel.uploadsPlaylistId,owner,this.now()),
        this.stmt(`UPDATE youtube_runs SET channel_title=?,channel_fetched_at=? WHERE id=? AND ${liveLease}`,channel.title,this.now(),job.run_id,owner,this.now()),
      );
      statements.push(this.stmt(`UPDATE youtube_jobs SET status='done',owner=NULL,last_error=NULL WHERE id=? AND status='processing' AND owner=? AND ${liveLease}`, job.id, owner, owner, this.now()));
      const results = await this.db.batch(statements);
      return results.at(-1).meta.changes === 1;
    });
  }
  fail(job, owner, code, delay) {
    return this.safe(() => this.db.batch([
      this.stmt(`INSERT INTO youtube_sync_errors(occurred_at,kind,code,attempt)
        SELECT ?,kind,?,attempts FROM youtube_jobs WHERE id=? AND owner=? AND ${liveLease}`, this.now(),code,job.id,owner,owner,this.now()),
      this.stmt(`UPDATE youtube_jobs SET status='failed',owner=NULL,last_error=?,available_at=? WHERE id=? AND owner=? AND ${liveLease}`, code, this.now() + delay, job.id, owner, owner, this.now()),
      this.stmt(`UPDATE youtube_state SET last_error=? WHERE id=1 AND ${liveLease}`, code, owner, this.now()),
    ]));
  }
  async abortRun(job, owner, code) {
    return this.safe(async () => {
      const now = this.now();
      const ownsJob = "EXISTS(SELECT 1 FROM youtube_jobs WHERE id=? AND run_id=? AND status='processing' AND owner=?)";
      const results = await this.db.batch([
        this.stmt(`UPDATE youtube_state SET active_run_id=NULL,next_sync_at=?,last_error=?
          WHERE id=1 AND active_run_id=? AND ${liveLease} AND ${ownsJob}`,
        now + 300000,code,job.run_id,owner,now,job.id,job.run_id,owner),
        this.stmt(`INSERT INTO youtube_sync_errors(occurred_at,kind,code,attempt)
          SELECT ?,kind,?,attempts FROM youtube_jobs WHERE id=? AND owner=? AND ${liveLease}`,now,code,job.id,owner,owner,now),
        // Only temporary work is discarded. Published videos, categories,
        // memberships and successful-sync timestamps remain unchanged.
        this.stmt(`DELETE FROM youtube_runs WHERE id=? AND ${liveLease} AND ${ownsJob}`,
        job.run_id,owner,now,job.id,job.run_id,owner),
      ]);
      return results[0].meta.changes === 1;
    });
  }
  async publish(job, owner) {
    return this.safe(async () => {
      const now = this.now();
      const cutoff = now - RETENTION;
      const statements = [
        this.stmt(`INSERT INTO youtube_videos(video_id,data_json,published_at,published_ms,fetched_at)
          SELECT video_id,data_json,published_at,published_ms,fetched_at FROM youtube_stage_videos WHERE run_id=? AND fetched_at>? AND ${liveLease}
          ON CONFLICT(video_id) DO UPDATE SET data_json=excluded.data_json,published_at=excluded.published_at,published_ms=excluded.published_ms,fetched_at=excluded.fetched_at`, job.run_id, cutoff, owner, now),
        this.stmt(`INSERT INTO youtube_playlists(playlist_id,title,fingerprint,fetched_at)
          SELECT playlist_id,title,fingerprint,fetched_at FROM youtube_stage_playlists WHERE run_id=? AND fetched_at>? AND ${liveLease}
          ON CONFLICT(playlist_id) DO UPDATE SET title=excluded.title,fingerprint=excluded.fingerprint,fetched_at=excluded.fetched_at`, job.run_id, cutoff, owner, now),
      ];
      if (job.mode === 'full') statements.push(this.stmt(`DELETE FROM youtube_videos WHERE ${liveLease}
        AND NOT EXISTS(SELECT 1 FROM youtube_stage_videos s WHERE s.run_id=? AND s.video_id=youtube_videos.video_id AND s.fetched_at>?)`, owner, now, job.run_id, cutoff));
      // Every successful run fully scans public playlists and their membership
      // pages. Incremental runs alone retain uploads outside the recent prefix.
      statements.push(
        this.stmt(`DELETE FROM youtube_playlists WHERE ${liveLease} AND NOT EXISTS(SELECT 1 FROM youtube_stage_playlists s WHERE s.run_id=? AND s.playlist_id=youtube_playlists.playlist_id AND s.fetched_at>?)`, owner, now, job.run_id, cutoff),
        this.stmt(`DELETE FROM youtube_memberships WHERE ${liveLease} AND NOT EXISTS(
          SELECT 1 FROM youtube_stage_pages p JOIN json_each(p.video_ids_json) item
          WHERE p.run_id=? AND p.playlist_id=youtube_memberships.playlist_id AND item.value=youtube_memberships.video_id)`, owner, now, job.run_id),
        this.stmt(`INSERT INTO youtube_memberships(playlist_id,video_id)
          SELECT DISTINCT p.playlist_id,item.value FROM youtube_stage_pages p JOIN json_each(p.video_ids_json) item
          JOIN youtube_playlists c ON c.playlist_id=p.playlist_id JOIN youtube_videos v ON v.video_id=item.value
          WHERE p.run_id=? AND v.fetched_at>? AND ${liveLease} AND NOT EXISTS(
            SELECT 1 FROM youtube_memberships m WHERE m.playlist_id=p.playlist_id AND m.video_id=item.value)`, job.run_id, cutoff, owner, now),
        this.stmt(`DELETE FROM youtube_playlist_pages WHERE ${liveLease} AND NOT EXISTS(SELECT 1 FROM youtube_stage_pages s WHERE s.run_id=? AND s.playlist_id=youtube_playlist_pages.playlist_id AND s.page_index=youtube_playlist_pages.page_index)`, owner, now, job.run_id),
        this.stmt(`INSERT INTO youtube_playlist_pages(playlist_id,page_index,video_ids_json,fetched_at)
          SELECT p.playlist_id,p.page_index,p.video_ids_json,p.fetched_at FROM youtube_stage_pages p JOIN youtube_playlists c ON c.playlist_id=p.playlist_id WHERE p.run_id=? AND ${liveLease}
          ON CONFLICT(playlist_id,page_index) DO UPDATE SET video_ids_json=excluded.video_ids_json,fetched_at=excluded.fetched_at`, job.run_id, owner, now),
        this.stmt(`UPDATE youtube_state SET catalog_version=catalog_version+1,synced_at=?,last_full_at=CASE WHEN ?='full' THEN ? ELSE last_full_at END,
          channel_title=COALESCE((SELECT channel_title FROM youtube_runs WHERE id=?),channel_title),
          channel_fetched_at=COALESCE((SELECT channel_fetched_at FROM youtube_runs WHERE id=?),channel_fetched_at),
          active_run_id=NULL,next_sync_at=?,last_error=NULL WHERE id=1 AND active_run_id=? AND ${liveLease}`, now,job.mode,now,job.run_id,job.run_id,now + HOUR,job.run_id,owner,now),
        this.stmt(`DELETE FROM youtube_runs WHERE id=? AND ${liveLease}`, job.run_id, owner, now),
      );
      const results = await this.db.batch(statements);
      return results.at(-2).meta.changes === 1;
    });
  }
  async publicPrograms() {
    return this.safe(async () => {
      const cutoff = this.now() - RETENTION;
      const results = await this.db.batch([
        this.stmt('SELECT * FROM youtube_state WHERE id=1'),
        this.stmt('SELECT COUNT(*) AS total,MIN(fetched_at) AS oldest FROM youtube_videos WHERE fetched_at>?', cutoff),
        this.stmt(`SELECT p.playlist_id AS id,p.title,COUNT(v.video_id) AS videoCount FROM youtube_playlists p
          LEFT JOIN youtube_memberships m ON m.playlist_id=p.playlist_id LEFT JOIN youtube_videos v ON v.video_id=m.video_id AND v.fetched_at>?
          WHERE p.fetched_at>? GROUP BY p.playlist_id,p.title ORDER BY p.title COLLATE NOCASE,p.playlist_id`, cutoff, cutoff),
        this.stmt('SELECT MIN(fetched_at) AS oldest FROM youtube_playlists WHERE fetched_at>?', cutoff),
      ]);
      const state = results[0].results[0];
      const count = results[1].results[0];
      const oldest = Math.min(...[count.oldest,results[3].results[0].oldest,state.channel_fetched_at].filter(value => value !== null));
      return {
        data: { channel: { id: state.channel_id,handle: CHANNEL_HANDLE,title: state.channel_fetched_at > cutoff ? state.channel_title : null,url: `https://www.youtube.com/@${CHANNEL_HANDLE}` },
          categories: results[2].results,totalVideos: count.total,syncedAt: state.synced_at === null ? null : new Date(state.synced_at).toISOString(),
          status: state.active_run_id || state.synced_at === null ? 'syncing' : count.total ? 'ready' : 'empty' },
        expiresAt: Number.isFinite(oldest) ? oldest + RETENTION : this.now() + 300000,
      };
    });
  }
  async publicVideos({ limit = 18, category = '', cursor = null } = {}) {
    return this.safe(async () => {
      if (!Number.isInteger(limit) || limit < 1 || limit > 24 || (category && !playlistId.test(category))) throw new CatalogError('invalid_query', 400);
      const state = await this.state();
      let after = null;
      if (cursor) {
        try {
          if (typeof cursor !== 'string' || !/^[A-Za-z0-9_-]{1,1024}$/.test(cursor)) throw new Error();
          const json = Buffer.from(cursor, 'base64url').toString('utf8');
          if (Buffer.from(json).toString('base64url') !== cursor) throw new Error();
          after = JSON.parse(json);
          if (!after || Object.keys(after).sort().join(',') !== 'c,i,t,v' || after.c !== category || !Number.isSafeInteger(after.v) || after.v < 0
            || !Number.isSafeInteger(after.t) || after.t < 0 || typeof after.i !== 'string' || !videoId.test(after.i)) throw new Error();
        } catch { throw new CatalogError('invalid_cursor', 400); }
        if (after.v !== state.catalog_version) throw new CatalogError('catalog_changed',409);
      }
      const cutoff = this.now() - RETENTION;
      const filters = ['v.fetched_at>?'];
      const values = [cutoff];
      if (category) { filters.push('EXISTS(SELECT 1 FROM youtube_memberships m JOIN youtube_playlists p ON p.playlist_id=m.playlist_id WHERE m.video_id=v.video_id AND m.playlist_id=? AND p.fetched_at>?)'); values.push(category,cutoff); }
      if (after) { filters.push('(v.published_ms<? OR (v.published_ms=? AND v.video_id<?))'); values.push(after.t,after.t,after.i); }
      const rows = (await this.stmt(`SELECT v.* FROM youtube_videos v WHERE ${filters.join(' AND ')} ORDER BY v.published_ms DESC,v.video_id DESC LIMIT ?`, ...values, limit + 1).all()).results;
      const page = rows.slice(0,limit);
      const last = page.at(-1);
      const nextCursor = rows.length > limit ? Buffer.from(JSON.stringify({ v: state.catalog_version,c: category,t: last.published_ms,i: last.video_id })).toString('base64url') : null;
      const playlist = category ? await this.stmt('SELECT fetched_at FROM youtube_playlists WHERE playlist_id=?',category).first() : null;
      const dates = [...page.map(row => row.fetched_at),...(playlist ? [playlist.fetched_at] : [])];
      return { data: { videos: page.map(row => JSON.parse(row.data_json)),nextCursor,syncedAt: state.synced_at === null ? null : new Date(state.synced_at).toISOString() },
        expiresAt: dates.length ? Math.min(...dates) + RETENTION : this.now() + 300000 };
    });
  }
  async health() { return this.safe(async () => {
    const state = await this.state();
    return { status: 'ok',channelId: state.channel_id,hasCatalog: state.synced_at !== null && state.synced_at > this.now() - RETENTION,
      syncedAt: state.synced_at === null ? null : new Date(state.synced_at).toISOString(),
      lastFullAt: state.last_full_at === null ? null : new Date(state.last_full_at).toISOString(),
      activeSync: Boolean(state.active_run_id),lastErrorCode: state.last_error };
  }); }
  /** Admin-only, consistent snapshot; never calls Google. */
  async monitor() {
    return this.safe(async () => {
      const now = this.now(), day = pacificDay.format(new Date(now)), cutoff = now - RETENTION;
      const results = await this.db.batch([
        this.stmt('SELECT * FROM youtube_state WHERE id=1'),
        this.stmt('SELECT COUNT(*) AS total FROM youtube_videos WHERE fetched_at>?', cutoff),
        this.stmt('SELECT COUNT(*) AS total FROM youtube_playlists WHERE fetched_at>?', cutoff),
        this.stmt('SELECT units FROM youtube_quota WHERE day=?', day),
        this.stmt(`SELECT j.status,COUNT(*) AS total FROM youtube_jobs j JOIN youtube_state s ON s.active_run_id=j.run_id GROUP BY j.status`),
        this.stmt('SELECT r.mode,r.created_at FROM youtube_runs r JOIN youtube_state s ON s.active_run_id=r.id'),
        this.stmt('SELECT occurred_at,kind,code,attempt FROM youtube_sync_errors WHERE occurred_at>? ORDER BY id DESC LIMIT 30',cutoff),
      ]);
      const state = results[0].results[0], run = results[5].results[0], units = results[3].results[0]?.units || 0;
      const jobs = { pending: 0, processing: 0, done: 0, failed: 0 };
      for (const row of results[4].results) jobs[row.status] = row.total;
      return {
        checkedAt: now, syncedAt: state.synced_at, lastFullAt: state.last_full_at, nextSyncAt: state.next_sync_at,
        lastError: state.last_error, videoCount: results[1].results[0].total, playlistCount: results[2].results[0].total,
        phase: run ? 'running' : state.next_sync_at <= now ? 'queued' : state.last_error ? 'retrying' : 'idle',
        run: run ? { mode: run.mode, startedAt: run.created_at, jobs } : null,
        manualAvailableAt: state.last_manual_at === null ? 0 : state.last_manual_at + MANUAL_COOLDOWN,
        quota: { day, used: units, limit: this.dailyQuota },
        errors: results[6].results.map(row => ({ at: row.occurred_at, kind: row.kind, code: row.code, attempt: row.attempt })),
      };
    });
  }
  /** Atomically schedule one incremental/due full pass, without bypassing quota or active work. */
  async requestSync() {
    return this.safe(async () => {
      const now = this.now(), day = pacificDay.format(new Date(now));
      const updated = await this.stmt(`UPDATE youtube_state SET next_sync_at=?, last_manual_at=?
        WHERE id=1 AND active_run_id IS NULL AND next_sync_at>?
        AND (last_manual_at IS NULL OR last_manual_at<=?)
        AND COALESCE((SELECT units FROM youtube_quota WHERE day=?),0)<?`,
      now,now,now,now-MANUAL_COOLDOWN,day,this.dailyQuota).run();
      const status = await this.monitor();
      const outcome = updated.meta.changes === 1 ? 'accepted' : status.phase === 'running' || status.phase === 'queued' ? 'already_scheduled'
        : status.quota.used >= status.quota.limit ? 'quota_exhausted' : 'cooldown';
      return { outcome, status };
    });
  }
}
