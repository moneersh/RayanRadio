import { CmsError } from './errors.mjs';
import { STAFF_SOCIAL_PLATFORMS, emptyStaffSocialLinks, normalizeStaffSocialLink } from '../../shared/staff-social-links.mjs';
import { allocateStaffProfileSlug, assignStaffProfileSlugs, isStaffProfileSlug } from '../../shared/staff-profile.mjs';

const socialLinks = value => {
  const links = JSON.parse(value || '{}');
  return Object.fromEntries(STAFF_SOCIAL_PLATFORMS.map(platform => [platform, normalizeStaffSocialLink(platform, links[platform] ?? '') || '']));
};

const member = row => {
  const extras = JSON.parse(row.extras_json || '{}');
  return ({
  id: row.id, nameEn: row.name_en, nameAr: row.name_ar,
  positionEn: row.position_en, positionAr: row.position_ar,
  bio: { en: row.bio_en, ar: row.bio_ar }, image: row.image,
  sortOrder: row.sort_order, revision: row.revision, active: row.active === 1,
  createdAt: new Date(row.created_at).toISOString(),
  updatedAt: new Date(row.updated_at).toISOString(),
  socialLinks: socialLinks(row.social_links_json),
  ...(isStaffProfileSlug(extras.profileSlug) ? { profileSlug: extras.profileSlug } : {}),
  profileAliases: Array.isArray(extras.profileAliases) ? extras.profileAliases.filter(isStaffProfileSlug) : [],
  ...Object.fromEntries(Object.entries(extras).filter(([key]) => ['speciality', 'experience', 'programs'].includes(key))),
  });
};
const slugConflict = error => String(error?.message || error?.cause?.message || '').includes('cms_staff_profile_slug');

const chairman = row => ({
  name_ar: row.name_ar, name_en: row.name_en, message_ar: row.message_ar, message_en: row.message_en,
  photo_url: row.photo_url, status: row.status, translation_status: row.translation_status, revision: row.revision,
  published_revision: row.published_revision, published_at: row.published_at === null ? null : new Date(row.published_at).toISOString(),
  created_at: row.created_at === null ? null : new Date(row.created_at).toISOString(),
  first_published_at: row.first_published_at === null ? null : new Date(row.first_published_at).toISOString(),
  last_published_at: row.last_published_at === null ? null : new Date(row.last_published_at).toISOString(),
  published_by: row.published_by,
  version: row.version,
  updated_at: new Date(row.updated_at).toISOString(),
});

export class CmsStore {
  constructor(db, { now = Date.now } = {}) { this.db = db; this.now = now; }
  statement(sql, ...values) { return this.db.prepare(sql).bind(...values); }
  async safe(operation) {
    try { return await operation(); }
    catch (error) {
      if (error instanceof CmsError) throw error;
      if (`${error?.message || ''} ${error?.cause?.message || ''}`.includes('cms:staff_capacity')) throw new CmsError('staff_capacity', 409);
      throw new CmsError('cms_storage_unavailable');
    }
  }
  list() { return this.safe(async () => assignStaffProfileSlugs((await this.statement('SELECT * FROM cms_staff ORDER BY sort_order, id').all()).results.map(member)).filter(item => item.active)); }
  async get(id) { return (await this.list()).find(item => item.id === id) || null; }
  async profileSlug(nameEn, id) {
    const rows = (await this.statement('SELECT id, name_en, active, extras_json FROM cms_staff').all()).results;
    const records = rows.map(row => {
      const extras = JSON.parse(row.extras_json || '{}');
      return { id: row.id, nameEn: row.name_en, active: row.active === 1,
        ...(isStaffProfileSlug(extras.profileSlug) ? { profileSlug: extras.profileSlug } : {}),
        profileAliases: Array.isArray(extras.profileAliases) ? extras.profileAliases.filter(isStaffProfileSlug) : [] };
    });
    const reserved = new Set([id, ...records.map(record => record.id)]);
    for (const record of records) if (record.id !== id) {
      if (record.profileSlug) reserved.add(record.profileSlug);
      for (const alias of record.profileAliases) reserved.add(alias);
    }
    for (const record of assignStaffProfileSlugs(records)) {
      if (record.id !== id) reserved.add(record.profileSlug);
    }
    return allocateStaffProfileSlug(nameEn, id, reserved);
  }
  media(key) { return this.safe(() => this.statement('SELECT content_type, bytes FROM cms_media WHERE key = ?', key).first()); }
  mediaExists(key) { return this.safe(async () => Boolean(await this.statement('SELECT key FROM cms_media WHERE key = ?', key).first())); }
  saveMedia(key, contentType, bytes, actor) { return this.safe(() => this.statement('INSERT INTO cms_media(key, content_type, bytes, created_at, created_by) VALUES(?, ?, ?, ?, ?)', key, contentType, bytes, this.now(), actor).run()); }
  chairmanDraft() {
    return this.safe(async () => {
      const row = await this.statement('SELECT * FROM cms_chairman_message WHERE id = 1').first();
      if (!row) throw new CmsError('chairman_seed_required');
      return chairman(row);
    });
  }
  publicChairman(origin) {
    return this.safe(async () => {
      const row = await this.statement('SELECT published_json FROM cms_chairman_message WHERE id = 1').first();
      if (!row?.published_json) return null;
      const published = JSON.parse(row.published_json);
      const publicMessage = { ...published };
      delete publicMessage.published_by;
      return { ...publicMessage, photo_url: `${origin}${publicMessage.photo_url}` };
    });
  }
  saveChairman(input, actor) {
    return this.safe(async () => {
      const row = await this.statement(`UPDATE cms_chairman_message SET name_ar=?, name_en=?, message_ar=?, message_en=?, photo_url=?,
        translation_status=?, status='draft', revision=revision+1, updated_at=?, updated_by=? WHERE id=1 AND revision=? RETURNING *`,
      input.name_ar, input.name_en, input.message_ar, input.message_en, input.photo_url, input.translation_status, this.now(), actor, input.revision).first();
      if (!row) throw new CmsError('revision_conflict', 409);
      return chairman(row);
    });
  }
  publishChairman(revision, actor) {
    return this.safe(async () => {
      const now = this.now();
      const iso = new Date(now).toISOString();
      const row = await this.statement(`UPDATE cms_chairman_message SET status='published', revision=revision+1, published_revision=revision+1,
        published_at=COALESCE(published_at, ?), first_published_at=COALESCE(first_published_at, ?),
        last_published_at=?, published_by=?, version=version+1, updated_at=?, updated_by=?,
        published_json=json_object('name_ar',name_ar,'name_en',name_en,'message_ar',message_ar,'message_en',message_en,
          'photo_url',photo_url,'status','published','published_at',COALESCE(json_extract(published_json,'$.published_at'),?),
          'first_published_at',COALESCE(json_extract(published_json,'$.first_published_at'),?),
          'last_published_at',?, 'updated_at',?, 'version',version+1, 'published_by',?)
        WHERE id=1 AND revision=? RETURNING *`,
      now, now, now, actor, now, actor, iso, iso, iso, iso, actor, revision).first();
      if (!row) throw new CmsError('revision_conflict', 409);
      return chairman(row);
    });
  }
  async publicData(origin) {
    return this.safe(async () => {
      const [settings, members, state] = await Promise.all([
        this.statement("SELECT key, value FROM cms_settings WHERE key IN ('teamInfo', 'departments')").all(),
        this.list(), this.statement('SELECT MAX(updated_at) AS updated_at, SUM(revision) AS revision FROM cms_staff').first(),
      ]);
      const values = Object.fromEntries(settings.results.map(row => [row.key, JSON.parse(row.value)]));
      if (!values.teamInfo || !Array.isArray(values.departments)) throw new CmsError('cms_seed_required');
      const ids = new Set(members.map(item => item.id));
      const departments = values.departments.map(item => ({ ...item, memberIds: item.memberIds.filter(id => ids.has(id)) }));
      return {
        teamInfo: values.teamInfo,
        members: members.map(item => ({ ...item, image: item.image.startsWith('/media/') ? `${origin}${item.image}` : item.image.startsWith('images/staff/') ? `https://rayanfm.net/${item.image}` : item.image })),
        departments,
        metadata: { totalMembers: members.length, departments: departments.length, lastUpdated: new Date(state.updated_at || this.now()).toISOString(), version: String(state.revision || 0) },
      };
    });
  }
  async consumeWriteRate(actor) {
    return this.safe(async () => {
      const now = this.now();
      const consume = (bucket, duration, limit) => this.statement(`INSERT INTO cms_rate_limits(actor, bucket, window_start, count) VALUES(?, ?, ?, 1)
        ON CONFLICT(actor, bucket, window_start) DO UPDATE SET count = count + 1 WHERE count < ? RETURNING count`, actor, bucket, Math.floor(now / duration) * duration, limit);
      const result = await this.db.batch([consume('minute', 60000, 30), consume('day', 86400000, 250), this.statement('DELETE FROM cms_rate_limits WHERE window_start < ?', now - 2 * 86400000)]);
      if (!result[0].results.length || !result[1].results.length) throw new CmsError('cms_write_rate_limited', 429);
    });
  }
  async create(input, actor) {
    return this.safe(async () => {
      const id = crypto.randomUUID();
      const now = this.now();
      for (let attempt = 0; attempt < 2; attempt++) {
        const profileSlug = await this.profileSlug(input.nameEn, id);
        try {
          const result = await this.statement(`INSERT INTO cms_staff(id, name_en, name_ar, position_en, position_ar, bio_en, bio_ar, image, sort_order, social_links_json, extras_json, created_at, updated_at, updated_by)
            VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`, id, input.nameEn, input.nameAr, input.positionEn, input.positionAr, input.bioEn, input.bioAr, input.image, input.sortOrder, JSON.stringify(input.socialLinks || emptyStaffSocialLinks()), JSON.stringify({ profileSlug, profileAliases: [] }), now, now, actor).first();
          return member(result);
        } catch (error) { if (!slugConflict(error) || attempt) throw error; }
      }
    });
  }
  async update(id, input, actor) {
    return this.safe(async () => {
      const current = await this.get(id);
      if (!current || current.revision !== input.revision) throw new CmsError('revision_conflict', 409);
      for (let attempt = 0; attempt < 2; attempt++) {
        const profileSlug = current.nameEn === input.nameEn ? current.profileSlug : await this.profileSlug(input.nameEn, id);
        const aliases = [...new Set([...(current.profileAliases || []), ...(current.profileSlug !== profileSlug ? [current.profileSlug] : [])])].filter(alias => alias !== profileSlug);
        try {
          const row = await this.statement(`UPDATE cms_staff SET name_en=?, name_ar=?, position_en=?, position_ar=?, bio_en=?, bio_ar=?, image=?, sort_order=?, social_links_json=COALESCE(?,social_links_json), extras_json=json_set(extras_json,'$.profileSlug',?,'$.profileAliases',json(?)), revision=revision+1, updated_at=?, updated_by=?
            WHERE id=? AND active=1 AND revision=? RETURNING *`, input.nameEn, input.nameAr, input.positionEn, input.positionAr, input.bioEn, input.bioAr, input.image, input.sortOrder, input.socialLinks === undefined ? null : JSON.stringify(input.socialLinks), profileSlug, JSON.stringify(aliases), this.now(), actor, id, input.revision).first();
          if (!row) throw new CmsError('revision_conflict', 409);
          return member(row);
        } catch (error) { if (!slugConflict(error) || attempt) throw error; }
      }
    });
  }
  async archive(id, revision, actor) {
    return this.safe(async () => {
      const current = await this.get(id);
      if (!current || current.revision !== revision) throw new CmsError('revision_conflict', 409);
      // A legacy URL may have been derived on read rather than saved previously.
      // Reserve it in the same revision-guarded write that archives the profile.
      const result = await this.statement(`UPDATE cms_staff SET active=0, extras_json=json_set(extras_json,'$.profileSlug',?,'$.profileAliases',json(?)),
        revision=revision+1, updated_at=?, updated_by=? WHERE id=? AND active=1 AND revision=? RETURNING id`,
      current.profileSlug, JSON.stringify(current.profileAliases || []), this.now(), actor, id, revision).first();
      if (!result) throw new CmsError('revision_conflict', 409);
    });
  }
}
