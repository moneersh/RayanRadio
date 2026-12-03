import { CmsError } from './errors.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const columns = 'listeners_visible, revision, updated_at';

function database(env) {
  if (!env?.CMS_DB?.prepare) throw new CmsError('cms_storage_not_configured');
  return env.CMS_DB;
}

async function storage(operation) {
  try { return await operation(); }
  catch (error) {
    if (error instanceof CmsError) throw error;
    throw new CmsError('cms_storage_unavailable');
  }
}

function snapshot(row) {
  if (![0, 1].includes(row.listeners_visible) || !Number.isSafeInteger(row.revision) || row.revision < 1
    || row.updated_at !== null && (!Number.isSafeInteger(row.updated_at) || row.updated_at < 0)) {
    throw new Error('invalid_radio_visibility');
  }
  return {
    listenersVisible: row.listeners_visible === 1,
    revision: row.revision,
    updatedAt: row.updated_at === null ? null : new Date(row.updated_at).toISOString(),
  };
}

/** Public reads fail closed; managers must resolve unavailable settings before changing them. */
export function createRadioVisibility({ now = Date.now } = {}) {
  const status = env => storage(async () => {
    const row = await database(env).prepare(`SELECT ${columns} FROM cms_radio_visibility WHERE id=1`).first();
    if (!row) throw new CmsError('radio_visibility_seed_required');
    return snapshot(row);
  });

  const update = async (env, input, actor) => {
    if (!object(input) || Object.keys(input).some(key => !['listenersVisible', 'revision'].includes(key))
      || !Object.hasOwn(input, 'listenersVisible') || typeof input.listenersVisible !== 'boolean') {
      throw new CmsError('radio_visibility_invalid_settings', 400);
    }
    if (!Object.hasOwn(input, 'revision') || !Number.isSafeInteger(input.revision) || input.revision < 1) {
      throw new CmsError('revision_required', 400);
    }
    return storage(async () => {
      const row = await database(env).prepare(`UPDATE cms_radio_visibility SET listeners_visible=?, revision=revision+1,
        updated_at=?, updated_by=? WHERE id=1 AND revision=? RETURNING ${columns}`)
        .bind(Number(input.listenersVisible), now(), actor, input.revision).first();
      if (!row) throw new CmsError('revision_conflict', 409);
      return snapshot(row);
    });
  };

  const visible = async env => {
    try { return (await status(env)).listenersVisible; }
    catch { return false; }
  };

  return { status, update, visible };
}
